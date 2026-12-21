// Meeting access options section of the popup: serialized per-profile saves,
// immutable state reconciliation with concurrent refreshes, and in-place DOM updates.

import type { PagesMessages } from '@/src/shared/i18n/pages';
import type { AccountStatus, ProfileSummary } from '@/src/shared/messages';
import { send } from '@/src/shared/send';
import { serial } from '@/src/shared/serial';
import type { AccessKey } from '@/src/tixeo/profile-options';
import { el, strokeIcon } from './dom';

const ICON_LOCK = 'M4.5 7.5h7a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 13V9a1.5 1.5 0 0 1 1.5-1.5zM5.5 7.5V5a2.5 2.5 0 0 1 5 0v2.5';

interface Choice {
  readonly server: string;
  readonly profile: ProfileSummary;
  readonly label: string;
}

interface ProfileOverride {
  selected: readonly AccessKey[];
  confirmed: readonly AccessKey[];
  pending: number;
  seq: number;
}

export interface OptionsControllerConfig {
  readonly section: HTMLElement;
  readonly pick: HTMLSelectElement;
  readonly list: HTMLUListElement;
  readonly texts: PagesMessages['popup'] | (() => PagesMessages['popup']);
  readonly lang: string | (() => string);
  readonly getAccounts: () => readonly AccountStatus[] | null;
  readonly onError: (message: string, detail?: string) => void;
  readonly onClearError: () => void;
}

export interface OptionsController {
  readonly currentSeq: () => number;
  reconcile(next: readonly AccountStatus[], startedAt: number): void;
  render(): void;
}

const keyOf = (choice: Choice): string => `${choice.server} ${choice.profile.id}`;
const profileKey = (server: string, profileId: string): string => `${server} ${profileId}`;

export function createOptionsController(config: OptionsControllerConfig): OptionsController {
  const { section, pick, list, getAccounts, onError, onClearError } = config;
  const getTexts = (): PagesMessages['popup'] => (typeof config.texts === 'function' ? config.texts() : config.texts);
  const getLang = (): string => (typeof config.lang === 'function' ? config.lang() : config.lang);
  const saveInTurn = serial();
  /** Local overrides for profiles being saved or just saved, so `profile.selected` is never mutated in place. */
  const overrides = new Map<string, ProfileOverride>();
  /** Monotonic counter bumped on save start and completion to reconcile concurrent `refresh()` answers. */
  let saveSeq = 0;
  /** The server and profile whose accesses are shown, as `server profileId`. */
  let shownChoice: string | null = null;
  /** Currently rendered choice in `list`: used by the in-place checkbox `change` handlers. */
  let activeChoice: Choice | null = null;

  function selectedFor(server: string, profile: ProfileSummary): readonly AccessKey[] {
    return overrides.get(profileKey(server, profile.id))?.selected ?? profile.selected;
  }

  function choices(): Choice[] {
    const withProfiles = (getAccounts() ?? []).filter(
      (account) => account.signedIn && account.server !== undefined && (account.profiles?.length ?? 0) > 0,
    );
    const severalAccounts = withProfiles.length > 1;
    return withProfiles.flatMap((account) => {
      const profiles = account.profiles ?? [];
      return profiles.map((profile) => {
        const name = profile.isDefault && profiles.length > 1 ? getTexts().defaultProfile(profile.name) : profile.name;
        const server = account.server ?? '';
        return { server, profile, label: !severalAccounts ? name : profiles.length > 1 ? `${server} · ${name}` : server };
      });
    });
  }

  function updateOptionRow(
    row: HTMLLIElement,
    option: ProfileSummary['options'][number],
    selected: ReadonlySet<AccessKey>,
    pinForcesWeb: boolean,
  ): void {
    const forced = option.key === 'web' && pinForcesWeb && option.available;
    const locked = !option.available;
    const wide = option.key === 'waitingRoomAutoApprove';
    row.classList.toggle('wide', wide);
    row.classList.toggle('forced', forced);
    row.classList.toggle('locked', locked);
    const label = row.querySelector('label') as HTMLLabelElement;
    const box = label.querySelector('input') as HTMLInputElement;
    const text = label.querySelector('.option-text') as HTMLSpanElement;
    const indicator = label.querySelector('.option-indicator') as HTMLSpanElement;
    box.checked = option.available && (selected.has(option.key) || forced);
    box.disabled = locked || forced;
    const texts = getTexts();
    if (forced) {
      text.replaceChildren(texts.access[option.key], el('small', 'below', texts.pinForcesWeb));
      indicator.className = 'option-indicator option-tag';
      indicator.replaceChildren();
      label.removeAttribute('title');
    } else if (locked) {
      text.replaceChildren(
        texts.access[option.key],
        el('small', wide ? 'inline' : 'below', wide ? ` · ${texts.notAllowed}` : texts.notAllowedShort),
      );
      indicator.className = 'option-indicator option-lock';
      indicator.replaceChildren(strokeIcon(ICON_LOCK, 11, 1.8));
      label.title = texts.notAllowed;
    } else {
      text.replaceChildren(texts.access[option.key]);
      indicator.className = 'option-indicator option-dot';
      indicator.replaceChildren();
      label.removeAttribute('title');
    }
  }

  function saveProfile(server: string, profile: ProfileSummary, keys: readonly AccessKey[]): Promise<void> {
    onClearError();
    const key = profileKey(server, profile.id);
    const seq = ++saveSeq;
    const entry: ProfileOverride = overrides.get(key) ?? {
      selected: profile.selected,
      confirmed: profile.selected,
      pending: 0,
      seq,
    };
    entry.selected = keys;
    entry.pending += 1;
    entry.seq = seq;
    overrides.set(key, entry);
    render();
    return saveInTurn(key, async () => {
      try {
        const answer = await send({ type: 'saveOptions', server, profileId: profile.id, options: [...keys] }, getLang());
        if (answer.ok) {
          entry.confirmed = keys;
          if (entry.selected === keys) onClearError();
        } else {
          if (entry.selected === keys) entry.selected = entry.confirmed;
          onError(getTexts().saveFailed, answer.message);
        }
      } catch {
        if (entry.selected === keys) entry.selected = entry.confirmed;
        onError(getTexts().saveFailed);
      } finally {
        entry.pending -= 1;
        entry.seq = ++saveSeq;
        render();
      }
    });
  }

  function drawBoxes(shown: Choice): void {
    activeChoice = shown;
    const { server, profile } = shown;
    const selected = new Set<AccessKey>(selectedFor(server, profile));
    const pinForcesWeb = selected.has('pinCode');
    const existing = [...list.children] as HTMLLIElement[];
    const sameKeys =
      existing.length === profile.options.length &&
      profile.options.every((option, index) => existing[index]?.dataset.key === option.key);
    if (sameKeys) {
      for (let index = 0; index < profile.options.length; index++) {
        updateOptionRow(existing[index] as HTMLLIElement, profile.options[index] as ProfileSummary['options'][number], selected, pinForcesWeb);
      }
      return;
    }
    const focusedKey =
      document.activeElement instanceof HTMLInputElement && list.contains(document.activeElement)
        ? document.activeElement.value
        : null;
    list.replaceChildren(
      ...profile.options.map((option) => {
        const row = el('li', 'option');
        row.dataset.key = option.key;
        const label = el('label');
        const box = el('input');
        box.type = 'checkbox';
        box.value = option.key;
        box.addEventListener('change', () => {
          if (activeChoice === null) return;
          const { server: currentServer, profile: currentProfile } = activeChoice;
          const next = new Set<AccessKey>(selectedFor(currentServer, currentProfile));
          if (box.checked) next.add(option.key);
          else next.delete(option.key);
          // A PIN code also grants web access (src/tixeo/profile-options.ts applyDependencies).
          if (next.has('pinCode') && currentProfile.options.some((item) => item.key === 'web' && item.available)) {
            next.add('web');
          }
          void saveProfile(currentServer, currentProfile, [...next]);
        });
        const text = el('span', 'option-text');
        const indicator = el('span', 'option-indicator');
        indicator.setAttribute('aria-hidden', 'true');
        label.append(box, text, indicator);
        row.append(label);
        updateOptionRow(row, option, selected, pinForcesWeb);
        return row;
      }),
    );
    if (focusedKey !== null) {
      const restored = [...list.querySelectorAll<HTMLInputElement>('input')].find((input) => input.value === focusedKey);
      if (restored !== undefined && !restored.disabled) restored.focus();
    }
  }

  function render(): void {
    const all = choices();
    section.hidden = all.length === 0;
    if (all.length === 0) {
      activeChoice = null;
      return;
    }
    const shown = all.find((choice) => keyOf(choice) === shownChoice) ?? (all[0] as Choice);
    shownChoice = keyOf(shown);

    pick.hidden = all.length === 1;
    const existingOptions = [...pick.options];
    const sameChoices =
      existingOptions.length === all.length &&
      all.every((choice, index) => existingOptions[index]?.value === keyOf(choice) && existingOptions[index]?.textContent === choice.label);
    if (!sameChoices) {
      pick.replaceChildren(
        ...all.map((choice) => {
          const option = el('option', undefined, choice.label);
          option.value = keyOf(choice);
          return option;
        }),
      );
    }
    pick.value = shownChoice;
    drawBoxes(shown);
  }

  pick.addEventListener('change', () => {
    shownChoice = pick.value;
    render();
  });

  return {
    currentSeq: () => saveSeq,
    reconcile(next: readonly AccountStatus[], startedAt: number): void {
      const present = new Set<string>();
      for (const account of next) {
        if (!account.signedIn || account.server === undefined) continue;
        for (const profile of account.profiles ?? []) present.add(profileKey(account.server, profile.id));
      }
      for (const [key, entry] of overrides) {
        if (entry.pending === 0 && (!present.has(key) || entry.seq <= startedAt)) overrides.delete(key);
      }
    },
    render,
  };
}

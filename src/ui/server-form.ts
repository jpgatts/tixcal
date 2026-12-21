// Shared "Add a server" form controller for the popup and welcome pages.

import type { AccountStatus } from '@/src/shared/messages';
import { addServerFromPage } from '@/src/shared/server-access';

export interface ServerFormElements {
  /** Container shown/hidden and listening for Escape (panel in popup, form in welcome). */
  readonly panel: HTMLElement;
  readonly form: HTMLFormElement;
  readonly toggle: HTMLButtonElement;
  readonly cancel: HTMLButtonElement;
  readonly input: HTMLInputElement;
  readonly error: HTMLElement;
  readonly lang: string | (() => string);
  readonly existingServers: () => readonly string[];
  readonly onAdded: (accounts: readonly AccountStatus[]) => void;
}

export interface ServerFormController {
  setOpen(open: boolean): void;
  isAdding(): boolean;
  showRefusal(server: string, message: string): void;
}

export function bindServerForm(options: ServerFormElements): ServerFormController {
  const { panel, form, toggle, cancel, input, error, lang, existingServers, onAdded } = options;
  const getLang = (): string => (typeof lang === 'function' ? lang() : lang);
  let adding = false;

  function setOpen(open: boolean): void {
    panel.hidden = !open;
    error.hidden = true;
    toggle.setAttribute('aria-expanded', String(open));
    toggle.hidden = open;
    if (open) {
      input.value = '';
      input.focus();
    }
  }

  async function submitServer(rawValue: string): Promise<void> {
    if (adding) return;
    adding = true;
    const buttons = form.querySelectorAll('button');
    for (const button of buttons) button.disabled = true;
    error.hidden = true;
    try {
      const choice = await addServerFromPage(rawValue, getLang(), existingServers());
      if (choice.ok) {
        onAdded(choice.accounts);
        setOpen(false);
      } else {
        // Right under the field, where the eyes are.
        error.textContent = choice.message;
        error.hidden = false;
        input.focus();
      }
    } finally {
      adding = false;
      for (const button of buttons) button.disabled = false;
    }
  }

  toggle.addEventListener('click', () => setOpen(true));
  cancel.addEventListener('click', () => {
    setOpen(false);
    toggle.focus();
  });
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (adding) return;
      setOpen(false);
      toggle.focus();
    }
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void submitServer(input.value);
  });

  return {
    setOpen,
    isAdding: () => adding,
    showRefusal(server: string, message: string): void {
      if (adding) return;
      const typed = panel.hidden ? '' : input.value.trim();
      if (typed !== '' && typed !== server) return;
      if (panel.hidden) setOpen(true);
      input.value = server;
      error.textContent = message;
      error.hidden = false;
    },
  };
}

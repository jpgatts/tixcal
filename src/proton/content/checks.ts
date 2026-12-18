import { readEventZones, readFrequencyModel } from '@/src/proton/frequency-reader';
import { PROBE_IDS, type ProbeId, type ProbeStatus, ProbeTracker, probe } from '@/src/proton/probes';
import { send } from '@/src/shared/send';
import { isAlive } from './lifecycle';
import { lang } from './page';

// Runs the probes of src/proton/probes.ts as the page changes, and tells the
// background when one starts or stops failing. Nothing else leaves the page:
// which probe, and whether it works.

let tracker = new ProbeTracker();
let again: number | undefined;

/** Called once per frame of page changes, after the menu and the editor were handled. */
export function runChecks(now = Date.now()): void {
  if (!isAlive()) return;
  const { changed, nextAt } = tracker.observe(probe(document, stateReadable), now);
  if (changed.size > 0) report(changed);
  // An occasion still settling with nothing changing on the page: look again then.
  if (nextAt !== null && again === undefined) {
    again = window.setTimeout(
      () => {
        again = undefined;
        if (isAlive()) runChecks();
      },
      Math.max(0, nextAt - now),
    );
  }
}

export function stopChecks(): void {
  if (again !== undefined) window.clearTimeout(again);
  again = undefined;
}

/** Resets probe tracking state (tests). */
export function resetChecks(): void {
  stopChecks();
  tracker = new ProbeTracker();
}

/** Proton's state for the editor: skipped once this editor already has a final verdict. */
function stateReadable(editor: HTMLElement): boolean {
  if (tracker.isDone('state', editor)) return true;
  return readEventZones(editor) !== null && readFrequencyModel(editor) !== null;
}

function report(changed: ReadonlyMap<ProbeId, ProbeStatus>): void {
  const checks = PROBE_IDS.filter((id) => changed.has(id)).map((id) => ({ id, ok: changed.get(id) === 'ok' }));
  void send({ type: 'protonChecks', checks }, lang());
}

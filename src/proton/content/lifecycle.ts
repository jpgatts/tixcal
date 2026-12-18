// The content script's lifetime: invalidated when the extension reloads or updates.
// Timers and in-flight async continuations check `isAlive()` before mutating the
// page or showing toasts after invalidation.

let current: AbortSignal | null = null;

/** Binds the content script's `ctx.signal` (or clears it in tests). */
export function bindLifecycle(signal: AbortSignal | null): void {
  current = signal;
}

/** True while the active content script context has not been invalidated. */
export function isAlive(): boolean {
  return current === null || !current.aborted;
}

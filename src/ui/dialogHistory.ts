import { useEffect, useRef } from 'react';

// One history entry represents the current modal stack. Back dismisses only its
// topmost surface, then reinstates the entry if a parent dialog is still open.
const dialogs = new Map<symbol, () => void>();
let pushed = false;
let timer: ReturnType<typeof setTimeout> | undefined;
export function consumeDialogHistory() {
  const wasPushed = pushed;
  pushed = false;
  clearTimeout(timer);
  return wasPushed;
}
function ensureEntry() {
  if (dialogs.size && !pushed) {
    history.pushState({ ...history.state, soundreaderDialog: true }, '');
    pushed = true;
  }
}
function back() {
  if (!pushed) return;
  pushed = false;
  [...dialogs.values()].at(-1)?.();
  clearTimeout(timer);
  timer = setTimeout(ensureEntry, 0);
}
export function useDialogHistory(open: boolean, close: () => void) {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!open) return;
    const id = Symbol();
    const first = !dialogs.size;
    dialogs.set(id, () => latest.current());
    if (first) window.addEventListener('popstate', back);
    clearTimeout(timer);
    ensureEntry();
    return () => {
      dialogs.delete(id);
      if (!dialogs.size) {
        window.removeEventListener('popstate', back);
        // Allow a replacement surface (e.g. menu → settings) to reuse the entry.
        timer = setTimeout(() => {
          if (!dialogs.size && pushed) {
            pushed = false;
            history.back();
          }
        }, 0);
      }
    };
  }, [open]);
}

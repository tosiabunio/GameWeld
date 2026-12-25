import { useLayoutEffect, useMemo, useState } from 'react';
import { useCurrentUser } from './session.tsx';

const prefix = 'gameweld:draft:1:';
const lifetime = 7 * 24 * 60 * 60 * 1000;

// Clean up even records that will never be opened again, e.g. after a demo reset.
export function pruneDrafts() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (!key?.startsWith(prefix)) continue;
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      try {
        if (JSON.parse(raw)?.expires > Date.now()) continue;
      } catch {
        /* Corrupt entry in our namespace. */
      }
      if (localStorage.getItem(key) === raw) localStorage.removeItem(key);
    }
  } catch {
    // The browser may have disabled storage.
  }
}

export interface DraftHandle {
  restored: boolean;
  saved: boolean;
  discard: () => void;
}

/** Never delete or overwrite a different revision saved by another open tab. */
export function draftSlot(key: string, enabled: boolean) {
  let previous: string | null = null;
  let initial: unknown = null;
  if (enabled) {
    try {
      previous = localStorage.getItem(key);
      if (previous) {
        const record = JSON.parse(previous);
        if (record.expires > Date.now()) initial = record.data;
      }
    } catch {
      // Invalid data and restricted storage must not prevent editing.
    }
  }

  let last = JSON.stringify(initial);
  function write(data: unknown): boolean {
    if (!enabled) return false;
    try {
      if (localStorage.getItem(key) !== previous) return false;
      const content = JSON.stringify(data);
      if (content === last && (data !== null || previous === null)) return true;
      const next = data === null ? null : JSON.stringify({ expires: Date.now() + lifetime, data });
      if (next === null) localStorage.removeItem(key);
      else localStorage.setItem(key, next);
      previous = next;
      last = content;
      return true;
    } catch {
      return false;
    }
  }
  return { initial, write, discard: () => write(null) };
}

/** Editors are keyed by record, and the shell by the signed-in user. */
export function useDraftSlot(scope: string, enabled: boolean) {
  const user = useCurrentUser();
  return useMemo(
    () => draftSlot(prefix + user.id + ':' + scope, enabled),
    [user.id, scope, enabled],
  );
}

export function useLocalSave(
  slot: ReturnType<typeof draftSlot>,
  data: unknown | null,
): DraftHandle {
  const [saved, setSaved] = useState(false);
  const [restored, setRestored] = useState(slot.initial != null);
  useLayoutEffect(() => {
    if (data === null) setRestored(false);
    setSaved(slot.write(data));
  }, [slot, data]);
  return useMemo(() => ({ saved, restored, discard: slot.discard }), [saved, restored, slot]);
}

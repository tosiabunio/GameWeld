import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { draftSlot, pruneDrafts } from '../src/localDraft.ts';

describe('browser drafts', () => {
  const key = 'gameweld:draft:1:user:task:abc';
  const entries = new Map<string, string>();
  beforeEach(() => {
    entries.clear();
    vi.useFakeTimers();
    vi.stubGlobal('localStorage', {
      get length() {
        return entries.size;
      },
      key: (i: number) => Array.from(entries.keys())[i],
      getItem: (k: string) => entries.get(k) ?? null,
      setItem: (k: string, v: string) => entries.set(k, v),
      removeItem: (k: string) => entries.delete(k),
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  it('does not replace or discard a newer draft from another tab', () => {
    const first = draftSlot(key, true);
    const second = draftSlot(key, true);
    expect(first.write('original')).toBe(true);
    expect(second.write('stale')).toBe(false);
    second.discard();
    expect(draftSlot(key, true).initial).toBe('original');
    first.discard();
    expect(entries.size).toBe(0);
  });
  it('expires a week after editing, even if reopened, without removing unrelated preferences', () => {
    entries.set('gameweld:lang', 'pl');
    entries.set(key + '-invalid', 'broken');
    draftSlot(key, true).write('text');
    vi.advanceTimersByTime(6 * 86400000);
    const reopened = draftSlot(key, true);
    expect(reopened.initial).toBe('text');
    reopened.write('text');
    vi.advanceTimersByTime(86400000);
    expect(draftSlot(key, true).initial).toBeNull();
    pruneDrafts();
    expect([...entries]).toEqual([['gameweld:lang', 'pl']]);
  });
  it('reports a full storage quota and retries when space is available again', () => {
    const slot = draftSlot(key, true);
    const write = vi.spyOn(localStorage, 'setItem').mockImplementationOnce(() => {
      throw new Error('QuotaExceededError');
    });
    expect(slot.write('draft')).toBe(false);
    expect(slot.write('draft')).toBe(true);
    expect(draftSlot(key, true).initial).toBe('draft');
    write.mockRestore();
  });
  it('read-only editors cannot read or remove a saved draft', () => {
    draftSlot(key, true).write('private');
    const reader = draftSlot(key, false);
    expect(reader.initial).toBeNull();
    reader.discard();
    expect(draftSlot(key, true).initial).toBe('private');
  });
});

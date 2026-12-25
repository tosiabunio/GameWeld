import { useCallback, useRef } from 'react';

/** A newer read supersedes both the result and the error of any earlier read. */
export function useLatestRequest() {
  const sequence = useRef(0);
  return useCallback(() => {
    const id = ++sequence.current;
    return () => sequence.current === id;
  }, []);
}

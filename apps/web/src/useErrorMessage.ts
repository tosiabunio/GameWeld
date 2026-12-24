import { useCallback, useState } from 'react';
import { ApiError } from './api.ts';
import { t } from './i18n/index.ts';

/** Translate local messages at render time. The server's own explanation stays verbatim. */
export function useErrorMessage() {
  const [message, setMessage] = useState<string | ApiError | null>(null);
  const setError = useCallback((key: string | null, cause?: unknown) => {
    setMessage(cause instanceof ApiError ? cause : key);
  }, []);
  return [message instanceof ApiError ? message.message : message && t(message), setError] as const;
}

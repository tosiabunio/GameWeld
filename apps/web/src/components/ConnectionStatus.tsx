import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { t } from '../i18n/index.ts';
import { getConnection, observeConnection } from '../live.ts';

/** Report the live stream, not whether an individual edit reached the server. */
export function ConnectionStatus({ inDialog = false }: { inDialog?: boolean }) {
  const state = useSyncExternalStore(observeConnection, getConnection);
  const lost = useRef(false);
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    if (state === 'offline' || state === 'reconnecting') lost.current = true;
    if (state === 'connected' && lost.current) {
      lost.current = false;
      setRestored(true);
      const timer = window.setTimeout(() => setRestored(false), 4000);
      return () => window.clearTimeout(timer);
    }
    setRestored(false);
  }, [state]);
  const label = {
    connecting: t('Connecting to live updates…'),
    connected: restored ? t('Live updates restored') : t('Live updates connected'),
    reconnecting: t('Reconnecting… Data may be out of date.'),
    offline: t('Offline. Data may be out of date.'),
  }[state];
  return (
    <div
      className={
        'connection-status' + (inDialog ? ' in-dialog' : '') + (restored ? ' restored' : '')
      }
      id={inDialog ? undefined : 'live-status'}
      role="status"
      data-connection={state}
      aria-live="polite"
      aria-atomic="true"
    >
      {label}
    </div>
  );
}

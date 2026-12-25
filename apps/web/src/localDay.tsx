import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

function localDay() {
  const now = new Date();
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');
}

const DayContext = createContext('');
export const useLocalDay = () => useContext(DayContext);

/** Share one timer across cards. Recalculate midnight after sleep or a clock change. */
export function LocalDayProvider({ children }: { children: ReactNode }) {
  const [day, setDay] = useState(localDay);
  useEffect(() => {
    let timer: number;
    function refresh() {
      window.clearTimeout(timer);
      setDay(localDay());
      const now = new Date();
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = window.setTimeout(refresh, midnight.getTime() - now.getTime());
    }
    refresh();
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  return <DayContext.Provider value={day}>{children}</DayContext.Provider>;
}

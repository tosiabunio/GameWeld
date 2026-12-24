import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App.tsx';
import { loadLanguage, LocaleContext, useAppLocale } from './i18n/index.ts';
import { SessionProvider } from './session.tsx';
import './styles.css';

await loadLanguage();

function LocalizedApp() {
  const locale = useAppLocale();
  return (
    <LocaleContext.Provider value={locale}>
      <App />
    </LocaleContext.Provider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <SessionProvider>
        <LocalizedApp />
      </SessionProvider>
    </BrowserRouter>
  </StrictMode>,
);

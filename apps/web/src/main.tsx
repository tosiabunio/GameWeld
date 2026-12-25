import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { LocalDayProvider } from './localDay.tsx';
import { pruneDrafts } from './localDraft.ts';
import { App } from './App.tsx';
import { loadLanguage, LocaleContext, useAppLocale } from './i18n/index.ts';
import { SessionProvider, useSession } from './session.tsx';
import './styles.css';

pruneDrafts();
await loadLanguage();

function LocalizedApp() {
  const locale = useAppLocale();
  const { session } = useSession();
  return (
    <LocaleContext.Provider value={locale}>
      <App key={session.state === 'signed-in' ? session.user.id : 'guest'} />
    </LocaleContext.Provider>
  );
}

// A data router handles blocked Back/Forward navigations as well as links.
// App still chooses the background routes when a task opens over a page.
const router = createBrowserRouter([
  {
    path: '*',
    element: (
      <SessionProvider>
        <LocalDayProvider>
          <LocalizedApp />
        </LocalDayProvider>
      </SessionProvider>
    ),
  },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);

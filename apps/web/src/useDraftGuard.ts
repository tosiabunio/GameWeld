import { useEffect } from 'react';
import { matchPath, useBlocker, useLocation, useParams } from 'react-router';
import { t } from './i18n/index.ts';
import type { TaskLinkState } from './taskLinks.ts';

/** Only guard navigation that would actually unmount the edited page. */
export function useDraftGuard(dirty: boolean, discard: () => void) {
  const { pathname } = useLocation();
  const { projectId } = useParams();
  const blocker = useBlocker(({ nextLocation }) => {
    if (!dirty || nextLocation.pathname === pathname) return false;
    const task = matchPath('/projects/:projectId/tasks/:taskId', nextLocation.pathname);
    const background = (nextLocation.state as TaskLinkState | null)?.background;
    return !(task && task.params.projectId === projectId && background?.pathname === pathname);
  });

  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (!dirty || window.confirm(t('Discard unsaved changes and leave this page?'))) {
      if (dirty) discard();
      blocker.proceed();
    } else blocker.reset();
  }, [blocker, dirty, discard]);

  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
}

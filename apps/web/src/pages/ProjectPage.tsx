import { useLatestRequest } from '../useLatestRequest.ts';
import { isObserver, type ProjectDetail } from '@gameweld/domain';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Navigate, NavLink, Outlet, useLocation, useParams } from 'react-router';
import { api, ApiError } from '../api.ts';
import { CardIcon } from '../components/CardIcon.tsx';
import { LoadError } from '../components/LoadError.tsx';
import { TaskModal, type OpenTask } from '../components/TaskModal.tsx';
import { t } from '../i18n/index.ts';
import { isForeignChange, subscribeLive } from '../live.ts';
import { Shell } from './Shell.tsx';

interface ProjectContextValue {
  project: ProjectDetail;
  reload: () => Promise<void>;
  /**
   * Counts changes to the project's data that a page may not have seen: made in a task's window
   * open over it, or by someone else (live updates). Pages load again when it moves.
   */
  dataVersion: number;
  backlogVersion: number;
  notifyChanged: () => void;
}

const ProjectContext = createContext<ProjectContextValue | null>(null);

export function useProject(): ProjectContextValue {
  const value = useContext(ProjectContext);
  if (!value) throw new Error('useProject must be used inside ProjectPage');
  return value;
}

/**
 * Layout for everything under /projects/:projectId: loads the project and offers section
 * navigation. A task opens in a window over whichever section is showing.
 */
export function ProjectPage({ openTask }: { openTask: OpenTask | null }) {
  const { projectId } = useParams<{ projectId: string }>();
  const location = useLocation();
  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [error, setError] = useState<'gone' | 'unavailable' | null>(null);

  const startRequest = useLatestRequest();
  const reload = useCallback(async () => {
    const current = startRequest();
    try {
      const result = await api.project(projectId!);
      if (!current()) return;
      setProject(result);
      setError(null);
    } catch (e) {
      if (!current()) return;
      setError(e instanceof ApiError && e.status === 404 ? 'gone' : 'unavailable');
    }
  }, [projectId, startRequest]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const [dataVersion, setDataVersion] = useState(0);
  const [backlogVersion, setBacklogVersion] = useState(0);
  const notifyChanged = useCallback(() => {
    setDataVersion((version) => version + 1);
    setBacklogVersion((version) => version + 1);
  }, []);

  // Live updates: someone else changed something in this project. A burst of events, as one
  // action often causes, is one reload. Membership and settings belong to the project itself.
  useEffect(() => {
    let timer: number | undefined;
    let projectToo = false;
    let backlogToo = false;
    const unsubscribe = subscribeLive((event) => {
      if (!isForeignChange(event, projectId!)) return;
      // A burst can contain both a card change and an unrelated comment.
      backlogToo ||=
        event.resync === true ||
        !event.a ||
        !/^(comment\.|link\.|dependency\.|checklist\.|column\.|request\.|invitation\.|label\.|task\.moved$)/.test(
          event.a,
        );
      // Labels are part of the project too: pickers and filters list them.
      projectToo ||=
        event.resync === true ||
        event.t === 'project' ||
        event.t === 'user' ||
        event.t === 'invitation' ||
        event.t === 'label';
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (projectToo) void reload();
        projectToo = false;
        if (backlogToo) notifyChanged();
        else setDataVersion((version) => version + 1);
        backlogToo = false;
      }, 200);
    });
    return () => {
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, [projectId, reload, notifyChanged]);

  // A project that is gone, or no longer the viewer's, takes the page. Any other failed load
  // does so only while there is nothing to show: once the project is on screen, a reload that
  // fails (the network, a restart of the server) leaves it there, with whatever is being
  // written in it, and the next reload tries again.
  if (error && (error === 'gone' || !project || project.id !== projectId)) {
    return (
      <Shell>
        {error === 'gone' ? (
          <p className="error">{t('Project not found, or you are not a member.')}</p>
        ) : (
          <LoadError message={t('Could not load the project')} retry={() => void reload()} />
        )}
      </Shell>
    );
  }
  if (!project || project.id !== projectId) {
    return (
      <Shell>
        <p>{t('Loading…')}</p>
      </Shell>
    );
  }

  // An Observer reads the Backlog, the Workboard, and the Overview, and opens items and tasks
  // from them; the other pages are not theirs.
  const observer = isObserver(project.roles);
  if (observer && /\/(settings|my-tasks|breakdown)\/?$/.test(location.pathname))
    return <Navigate to={`/projects/${project.id}/backlog`} replace />;

  return (
    <Shell
      title={project.name}
      titleAction={
        !observer && (
          <NavLink
            to="settings"
            className={({ isActive }) => `settings-link${isActive ? ' active' : ''}`}
            aria-label={t('Project settings')}
            title={t('Project settings')}
          >
            <svg
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </NavLink>
        )
      }
      nav={
        <nav className="tabs" aria-label={t('Project sections')}>
          {!observer && (
            <NavLink to="my-tasks" className={({ isActive }) => `tab${isActive ? ' active' : ''}`}>
              <CardIcon name="checklist" size={16} />
              {t('My tasks')}
            </NavLink>
          )}
          <NavLink to="backlog" className={({ isActive }) => `tab${isActive ? ' active' : ''}`}>
            <CardIcon name="list" size={16} />
            {t('Backlog')}
          </NavLink>
          {!observer && (
            <NavLink to="breakdown" className={({ isActive }) => `tab${isActive ? ' active' : ''}`}>
              <CardIcon name="parent" size={16} />
              {t('Breakdown')}
            </NavLink>
          )}
          <NavLink to="board" className={({ isActive }) => `tab${isActive ? ' active' : ''}`}>
            <CardIcon name="board" size={16} />
            {t('Workboard')}
          </NavLink>
          <NavLink to="overview" className={({ isActive }) => `tab${isActive ? ' active' : ''}`}>
            <CardIcon name="overview" size={16} />
            {t('Overview')}
          </NavLink>
        </nav>
      }
    >
      <ProjectContext.Provider
        value={{ project, reload, dataVersion, backlogVersion, notifyChanged }}
      >
        <Outlet />
        {openTask && <TaskModal key={openTask.taskId} {...openTask} />}
      </ProjectContext.Provider>
    </Shell>
  );
}

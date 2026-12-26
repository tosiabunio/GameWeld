import type { ProjectSummary } from '@gameweld/domain';
import { ROLE_LABELS } from '@gameweld/domain';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api.ts';
import { initialsFor, projectColour } from '../components/Brand.tsx';
import { CardIcon } from '../components/CardIcon.tsx';
import { LoadError } from '../components/LoadError.tsx';
import { useSession } from '../session.tsx';
import { t, tp } from '../i18n/index.ts';
import { Shell } from './Shell.tsx';

export function ProjectsPage() {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const { session } = useSession();
  const mayCreate = session.state === 'signed-in' && session.user.mayCreateProjects;

  const [loadFailed, setLoadFailed] = useState(false);
  // Counts the loads, so that an answer that comes late, after the list was switched between
  // active and archived, is not shown as the other list.
  const asked = useRef(0);

  const load = useCallback(async () => {
    const mine = ++asked.current;
    setProjects(null);
    setLoadFailed(false);
    try {
      const list = await api.projects(showArchived);
      if (mine === asked.current) setProjects(list);
    } catch {
      if (mine === asked.current) setLoadFailed(true);
    }
  }, [showArchived]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Shell>
      <div className="row between page-head projects-head">
        <h2>
          {showArchived ? t('Archived projects') : t('Projects')}
          {projects && <span className="project-count">{projects.length}</span>}
        </h2>
        <div className="row">
          <button type="button" className="link" onClick={() => setShowArchived((v) => !v)}>
            <CardIcon name={showArchived ? 'list' : 'archive'} size={15} />
            {showArchived ? t('Show active') : t('Show archived')}
          </button>
          {mayCreate && (
            <Link className="button primary" to="/projects/new">
              <CardIcon name="add" size={16} />
              {t('New project')}
            </Link>
          )}
        </div>
      </div>
      {projects === null ? (
        loadFailed ? (
          <LoadError message={t('Could not load the projects')} retry={() => void load()} />
        ) : (
          <p>{t('Loading…')}</p>
        )
      ) : projects.length === 0 ? (
        <p className="muted">
          {showArchived
            ? t('No archived projects.')
            : mayCreate
              ? t(
                  'You are not a member of any project yet. Create one to become its Game Director.',
                )
              : t(
                  'You are not a member of any project yet. Your Game Director adds you to your team’s project.',
                )}
        </p>
      ) : (
        <ul className="card-list project-grid">
          {projects.map((p) => (
            <li
              key={p.id}
              className="project-card"
              data-testid="project-card"
              style={{ ['--tone' as string]: projectColour(p.id) }}
            >
              <h3>
                <span className="project-icon" aria-hidden="true">
                  {initialsFor(p.name)}
                </span>
                <Link to={`/projects/${p.id}`}>{p.name}</Link>
                <CardIcon name="arrow" size={18} />
              </h3>
              {p.description && <p className="project-desc">{p.description}</p>}
              {p.doneRestricted && (
                <p className="project-restriction">
                  <CardIcon name="lock" size={13} />
                  {t('Done restricted to Testers')}
                </p>
              )}
              <p className="project-roles">
                <CardIcon name="person" />
                {p.roles.length === 0 ? (
                  t('Admin access: you are not a member')
                ) : (
                  <>
                    <span>{t('Your roles:')}</span>{' '}
                    {p.roles.map((role) => (
                      <b key={role}>{t(ROLE_LABELS[role])}</b>
                    ))}
                  </>
                )}
              </p>
              <p className="stats">
                <span>
                  <CardIcon name="parent" size={15} />
                  {t('Backlog')} <strong>{p.itemCount}</strong>
                  <span className="sr-only"> {tp(p.itemCount, 'item')}</span>
                </span>
                <span>
                  <CardIcon name="board" size={15} />
                  {t('scope limit')} <strong>{p.scopeLimit}</strong>
                </span>
              </p>
            </li>
          ))}
        </ul>
      )}
    </Shell>
  );
}

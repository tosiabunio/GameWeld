import { useState, type SubmitEvent } from 'react';
import { useNavigate } from 'react-router';
import { Avatar } from '../components/Brand.tsx';
import { CardIcon } from '../components/CardIcon.tsx';
import { useDraft } from '../components/Draft.tsx';
import { DraftStatus } from '../components/DraftStatus.tsx';
import { api } from '../api.ts';
import { t } from '../i18n/index.ts';
import { useErrorMessage } from '../useErrorMessage.ts';
import { useCurrentUser } from '../session.tsx';
import { Shell } from './Shell.tsx';

const descriptionLimit = 5000;
const defaults = { name: '', description: '', scopeLimit: 5, doneRestricted: false };

export function NewProjectPage() {
  const navigate = useNavigate();
  const {
    values: { name, description, scopeLimit, doneRestricted },
    dirty,
    change,
    reset,
    local,
  } = useDraft('new-project', false, defaults, {
    name: t('Project name'),
    description: t('Description'),
    scopeLimit: t('Workboard scope limit'),
    doneRestricted: t('Restrict moving tasks into Done to Testers'),
  });
  const [directorEmail, setDirectorEmail] = useState('');
  const [created, setCreated] = useState<{ project: string; email: string } | null>(null);
  const user = useCurrentUser();
  const persona = user.provider === 'mock';
  // An admin may start a project for its Game Director, without joining it.
  const forSomeoneElse = user.isAdmin && !persona;
  const [error, setError] = useErrorMessage();
  const [busy, setBusy] = useState(false);

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setCreated(null);
    const director = directorEmail.trim();
    try {
      const project = await api.createProject({
        name,
        description,
        scopeLimit,
        doneRestricted,
        ...(director ? { directorEmail: director } : {}),
      });
      local.discard();
      reset();
      if (!director) return navigate(`/projects/${project.id}/settings`);
      setCreated({ project: project.name, email: director });
      setDirectorEmail('');
      setBusy(false);
    } catch (err) {
      setError('Could not create the project', err);
      setBusy(false);
    }
  }

  return (
    <Shell titleIcon="add" title={t('New project')}>
      <h1>{t('New project')}</h1>
      {persona && (
        <p className="project-demo-notice">
          <CardIcon name="warning" size={16} />
          {t('This is a demo project. The next demo reset will remove it.')}
        </p>
      )}
      <form className="form new-project" onSubmit={submit}>
        <section className="panel project-details">
          <h2>
            <CardIcon name="folder" size={18} />
            {t('Project details')}
          </h2>
          <label>
            {t('Project name')}
            <input
              value={name}
              placeholder={t('e.g. Northern Trail')}
              onChange={(e) => change('name', e.target.value)}
              required
              maxLength={200}
              autoFocus
            />
          </label>
          <label className="project-description">
            <span className="field-title">
              {t('Description')}
              <span className="optional">{t('Optional')}</span>
            </span>
            <textarea
              value={description}
              onChange={(e) => change('description', e.target.value)}
              placeholder={t('Briefly describe the game and the goal of the project.')}
              rows={5}
              maxLength={descriptionLimit}
              aria-describedby="description-count"
            />
          </label>
          <span id="description-count" className="description-count muted">
            {description.length} / {descriptionLimit}
          </span>
        </section>

        <div className="project-options">
          <section className="panel project-director">
            <h2>
              <CardIcon name="person" size={18} />
              {t('Game Director')}
            </h2>
            {forSomeoneElse ? (
              <>
                <label>
                  <span className="field-title">
                    {t('Game Director’s email')}
                    <span className="optional">{t('Optional')}</span>
                  </span>
                  <input
                    type="email"
                    value={directorEmail}
                    onChange={(e) => setDirectorEmail(e.target.value)}
                    placeholder={t('name@example.com')}
                    aria-describedby="director-hint"
                    data-testid="director-email"
                  />
                </label>
                <p id="director-hint" className="muted">
                  {t(
                    'Leave this blank to lead the project. If you enter an address, we’ll add or invite that person and you won’t join the project.',
                  )}
                </p>
              </>
            ) : (
              <div className="project-owner">
                <Avatar name={user.displayName} url={user.avatarUrl} size={34} />
                <strong>{user.displayName}</strong>
                <span className="owner-tag">{t('You')}</span>
              </div>
            )}
          </section>
          <section className="panel project-board-options">
            <h2>
              <CardIcon name="board" size={18} />
              {t('Workboard settings')}
            </h2>
            <label className="project-scope">
              {t('Workboard scope limit')}
              <input
                type="number"
                min={1}
                max={1000}
                value={scopeLimit}
                aria-describedby="scope-hint"
                onChange={(e) => change('scopeLimit', Number(e.target.value))}
              />
            </label>
            <span className="hint" id="scope-hint">
              {t("Maximum number of backlog items included in the active Workboard's scope.")}
            </span>
            <label className="check">
              <input
                type="checkbox"
                checked={doneRestricted}
                onChange={(e) => change('doneRestricted', e.target.checked)}
              />
              {t('Restrict moving tasks into Done to Testers')}
            </label>
            <p className="project-info muted">
              <CardIcon name="info" size={15} />
              {t('You can change these settings later.')}
            </p>
          </section>
        </div>

        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {created && (
          <p role="status" data-testid="project-created" className="hint ok">
            {t('{project} is created, with {email} as its Game Director.', created)}
          </p>
        )}
        <div className="project-actions">
          {dirty && (
            <div className="project-draft">
              <CardIcon name={local.saved ? 'complete' : 'warning'} size={16} />
              <DraftStatus draft={local} />
              {forSomeoneElse && local.saved && (directorEmail.trim() !== '' || local.restored) && (
                <small className="muted">
                  {t('The draft doesn’t include the director’s email address.')}
                </small>
              )}
            </div>
          )}
          <div className="row">
            <button
              type="button"
              onClick={() => {
                local.discard();
                void navigate('/');
              }}
            >
              {t('Cancel')}
            </button>
            <button type="submit" className="primary" disabled={busy || name.trim() === ''}>
              <CardIcon name="add" size={16} />
              {t('Create project')}
            </button>
          </div>
        </div>
      </form>
    </Shell>
  );
}

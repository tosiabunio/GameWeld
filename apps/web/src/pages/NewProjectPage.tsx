import { useState, type SubmitEvent } from 'react';
import { useNavigate } from 'react-router';
import { useDraft } from '../components/Draft.tsx';
import { DraftStatus } from '../components/DraftStatus.tsx';
import { api } from '../api.ts';
import { t } from '../i18n/index.ts';
import { useErrorMessage } from '../useErrorMessage.ts';
import { useSession } from '../session.tsx';
import { Shell } from './Shell.tsx';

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
    name: t('Name'),
    description: t('Description'),
    scopeLimit: t('Workboard scope limit'),
    doneRestricted: t('Restrict moving tasks into Done to Testers'),
  });
  const [directorEmail, setDirectorEmail] = useState('');
  const [created, setCreated] = useState<{ project: string; email: string } | null>(null);
  const { session } = useSession();
  const user = session.state === 'signed-in' ? session.user : null;
  const persona = user?.provider === 'mock';
  // An admin may start a project for its Game Director, without joining it.
  const forSomeoneElse = !!user?.isAdmin && !persona;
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
    <Shell title={t('New project')}>
      <h2>{t('New project')}</h2>
      <p className="muted">
        {forSomeoneElse
          ? t(
              'Name its Game Director to create it for them: they are added, or invited if they have not signed in yet, and you do not join it. Leave it empty to lead it yourself.',
            )
          : t("You become the project's Game Director. Settings can be changed later.")}
      </p>
      {persona && (
        <p className="muted">
          {t('As a persona you make a demo project, which the demo’s next reset removes.')}
        </p>
      )}
      <form className="form" onSubmit={submit}>
        <label>
          {t('Name')}
          <input
            value={name}
            onChange={(e) => change('name', e.target.value)}
            required
            maxLength={200}
            autoFocus
          />
        </label>
        {forSomeoneElse && (
          <label>
            {t('Game Director’s e-mail')}
            <input
              type="email"
              value={directorEmail}
              onChange={(e) => setDirectorEmail(e.target.value)}
              data-testid="director-email"
            />
          </label>
        )}
        <label>
          {t('Description')}
          <textarea
            value={description}
            onChange={(e) => change('description', e.target.value)}
            rows={3}
            maxLength={5000}
          />
        </label>
        <label>
          {t('Workboard scope limit')}
          <input
            type="number"
            min={1}
            max={1000}
            value={scopeLimit}
            onChange={(e) => change('scopeLimit', Number(e.target.value))}
          />
          <span className="hint">
            {t("Maximum number of backlog items included in the active Workboard's scope.")}
          </span>
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={doneRestricted}
            onChange={(e) => change('doneRestricted', e.target.checked)}
          />
          {t('Restrict moving tasks into Done to Testers')}
        </label>
        {dirty && <DraftStatus draft={local} />}
        {error && <p className="error">{error}</p>}
        {created && (
          <p role="status" data-testid="project-created">
            {t('{project} is created, with {email} as its Game Director.', created)}
          </p>
        )}
        <div className="row">
          <button type="submit" className="primary" disabled={busy || name.trim() === ''}>
            {t('Create project')}
          </button>
          <button
            type="button"
            onClick={() => {
              local.discard();
              void navigate('/');
            }}
          >
            {t('Cancel')}
          </button>
        </div>
      </form>
    </Shell>
  );
}

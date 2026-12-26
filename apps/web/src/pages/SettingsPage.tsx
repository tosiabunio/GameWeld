import { useDraftGuard } from '../useDraftGuard.ts';
import type { ProjectInvitation, ProjectMember, ProjectRole, UserSummary } from '@gameweld/domain';
import { PROJECT_ROLES, ROLE_LABELS, toggleRole } from '@gameweld/domain';
import { useEffect, useState, type SubmitEvent } from 'react';
import { useNavigate } from 'react-router';
import { api, ApiError } from '../api.ts';
import { Avatar } from '../components/Brand.tsx';
import { CardIcon } from '../components/CardIcon.tsx';
import { DraftStatus } from '../components/DraftStatus.tsx';
import { DraftConflicts, useDraft } from '../components/Draft.tsx';
import { ScrollableTable } from '../components/ScrollableTable.tsx';
import { TransferPanel } from '../components/TransferPanel.tsx';
import { t } from '../i18n/index.ts';
import { useErrorMessage } from '../useErrorMessage.ts';
import { useCurrentUser } from '../session.tsx';
import { useProject } from './ProjectPage.tsx';

export function SettingsPage() {
  const { project } = useProject();
  const canEdit = project.permissions['project.settings'];
  return (
    <>
      <h1>{t('Project settings')}</h1>
      <div className="settings-grid">
        <section className="panel settings-general" aria-labelledby="settings-heading">
          <h2 id="settings-heading">
            <CardIcon name="tune" size={17} />
            {t('General')}
          </h2>
          {!canEdit && <p className="muted">{t('Only a Game Director can change settings.')}</p>}
          <SettingsForm key={project.id} readOnly={!canEdit} />
        </section>
        <section className="panel settings-team" aria-labelledby="members-heading">
          <h2 id="members-heading">
            <CardIcon name="team" size={17} />
            {t('Team')}
            <span className="tally">{project.members.length}</span>
          </h2>
          <MembersTable readOnly={!project.permissions['members.manage']} />
          {project.invitations.length > 0 && (
            <InvitationsTable readOnly={!project.permissions['members.manage']} />
          )}
          {project.permissions['members.manage'] && <AddMemberForm />}
        </section>
        {canEdit && <TransferPanel />}
        {canEdit && <DangerZone />}
      </div>
    </>
  );
}

function SettingsForm({ readOnly }: { readOnly: boolean }) {
  const { project, reload } = useProject();
  const {
    values: { name, description, scopeLimit, doneRestricted },
    patch,
    dirty,
    change,
    conflicts,
    local,
    reset,
  } = useDraft(
    'settings:' + project.id,
    readOnly,
    {
      name: project.name,
      description: project.description,
      scopeLimit: project.scopeLimit,
      doneRestricted: project.doneRestricted,
    },
    {
      name: t('Name'),
      description: t('Description'),
      scopeLimit: t('Workboard scope limit'),
      doneRestricted: t('Restrict moving tasks into Done to Testers'),
    },
  );
  useDraftGuard(dirty, local.discard);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useErrorMessage();
  const [saving, setSaving] = useState(false);

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (readOnly || !dirty || saving || conflicts.length) return;
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      await api.updateProject(project.id, { version: project.version, ...patch });
      await reload();
      reset();
      setSaved(true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        await reload();
        setError('Your draft is still here. Review the current values before saving again.');
      } else {
        setError('Could not save', err);
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="form" onSubmit={submit}>
      <label>
        {t('Name')}
        <input
          value={name}
          onChange={(e) => change('name', e.target.value)}
          required
          maxLength={200}
          readOnly={readOnly || saving}
        />
      </label>
      <label>
        {t('Description')}
        <textarea
          value={description}
          onChange={(e) => change('description', e.target.value)}
          rows={2}
          readOnly={readOnly || saving}
        />
      </label>
      <label className="limit">
        {t('Workboard scope limit')}
        <input
          type="number"
          min={1}
          max={1000}
          value={scopeLimit}
          onChange={(e) => change('scopeLimit', Number(e.target.value))}
          readOnly={readOnly || saving}
        />
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={doneRestricted}
          onChange={(e) => change('doneRestricted', e.target.checked)}
          disabled={readOnly || saving}
          data-testid="done-restricted"
        />
        {t('Restrict moving tasks into Done to Testers')}
      </label>
      {dirty && !readOnly && <DraftStatus draft={local} />}
      <DraftConflicts conflicts={conflicts} />
      {error && <p className="error">{error}</p>}
      {saved && !dirty && <p className="ok">{t('Settings saved.')}</p>}
      {!readOnly && (
        <div className="row">
          <button
            type="submit"
            className="primary"
            disabled={!dirty || saving || conflicts.length > 0}
          >
            <CardIcon name="done" size={15} />
            {t('Save settings')}
          </button>
          {dirty && (
            <button type="button" disabled={saving} onClick={reset}>
              {t('Discard draft')}
            </button>
          )}
        </div>
      )}
    </form>
  );
}

function MembersTable({ readOnly }: { readOnly: boolean }) {
  const { project, reload } = useProject();
  const me = useCurrentUser();
  const [error, setError] = useErrorMessage();

  async function update(
    member: ProjectMember,
    patch: { roles?: ProjectRole[]; canAccept?: boolean },
  ) {
    setError(null);
    if (patch.roles && patch.roles.length === 0) {
      setError('A member needs at least one role. Remove the member instead.');
      return;
    }
    try {
      await api.updateMember(project.id, member.userId, patch);
      await reload();
    } catch (err) {
      setError('Could not update the member', err);
    }
  }

  async function remove(member: ProjectMember) {
    setError(null);
    try {
      await api.removeMember(project.id, member.userId);
      await reload();
    } catch (err) {
      setError('Could not remove the member', err);
    }
  }

  return (
    <>
      {error && <p className="error">{error}</p>}
      <ScrollableTable
        className="table members-table"
        label={t('Team')}
        data-testid="members-table"
      >
        <thead>
          <tr>
            <th>{t('Person')}</th>
            {PROJECT_ROLES.map((r) => (
              <th key={r}>{t(ROLE_LABELS[r])}</th>
            ))}
            <th className="member-approval">{t('Item approval')}</th>
            {!readOnly && <th />}
          </tr>
        </thead>
        <tbody>
          {project.members.map((m) => (
            <tr key={m.userId} data-testid={`member-${m.email ?? m.userId}`}>
              <td>
                <div className="member-info">
                  <Avatar name={m.displayName} url={m.avatarUrl} size={32} />
                  <div>
                    <strong>{m.displayName}</strong>
                    {m.userId === me.id && (
                      <>
                        {' '}
                        <span className="role-badge">{t('You')}</span>
                      </>
                    )}
                    {m.email && <div className="muted">{m.email}</div>}
                  </div>
                </div>
              </td>
              {PROJECT_ROLES.map((r) => (
                <td key={r}>
                  <label>
                    <input
                      type="checkbox"
                      aria-label={t('{name} is {role}', {
                        name: m.displayName,
                        role: t(ROLE_LABELS[r]),
                      })}
                      checked={m.roles.includes(r)}
                      disabled={readOnly}
                      onChange={(e) =>
                        void update(m, {
                          roles: toggleRole(m.roles, r, e.target.checked),
                        })
                      }
                    />
                    <span>{t(ROLE_LABELS[r])}</span>
                  </label>
                </td>
              ))}
              <td className="member-approval">
                <label>
                  <input
                    type="checkbox"
                    aria-label={t('{name} may accept items', { name: m.displayName })}
                    checked={m.canAccept}
                    disabled={readOnly || m.roles.includes('director')}
                    title={
                      m.roles.includes('director')
                        ? t('Game Directors always may accept')
                        : undefined
                    }
                    onChange={(e) => void update(m, { canAccept: e.target.checked })}
                  />
                  <span>{t('May accept items')}</span>
                </label>
              </td>
              {!readOnly && (
                <td>
                  <button
                    type="button"
                    onClick={() => void remove(m)}
                    aria-label={t('Remove {name}', { name: m.displayName })}
                  >
                    {t('Remove')}
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </ScrollableTable>
    </>
  );
}

function InvitationsTable({ readOnly }: { readOnly: boolean }) {
  const { project, reload } = useProject();
  const [error, setError] = useErrorMessage();

  async function cancel(invitation: ProjectInvitation) {
    setError(null);
    try {
      await api.cancelInvitation(project.id, invitation.id);
      await reload();
    } catch (err) {
      setError('Could not cancel the invitation', err);
    }
  }

  return (
    <>
      <h3>
        <CardIcon name="mail" size={16} />
        {t('Pending invitations')}
        <span className="tally">{project.invitations.length}</span>
      </h3>
      {error && <p className="error">{error}</p>}
      <ScrollableTable
        className="table invitations-table"
        label={t('Pending invitations')}
        data-testid="invitations-table"
      >
        <thead>
          <tr>
            <th>{t('Email')}</th>
            <th>{t('Roles')}</th>
            <th>{t('Invited by')}</th>
            {!readOnly && <th />}
          </tr>
        </thead>
        <tbody>
          {project.invitations.map((i) => (
            <tr key={i.id} data-testid={`invitation-${i.email}`}>
              <td>{i.email}</td>
              <td>
                {i.roles.map((r) => (
                  <span className="role-badge" key={r}>
                    {t(ROLE_LABELS[r])}
                  </span>
                ))}
              </td>
              <td>
                <span className="invited-by">{t('Invited by')} </span>
                {i.invitedBy ?? t('System')}
              </td>
              {!readOnly && (
                <td>
                  <button
                    type="button"
                    onClick={() => void cancel(i)}
                    aria-label={t('Cancel the invitation for {email}', { email: i.email })}
                  >
                    {t('Cancel invitation')}
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </ScrollableTable>
    </>
  );
}

function AddMemberForm() {
  const { project, reload } = useProject();
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [email, setEmail] = useState('');
  const [roles, setRoles] = useState<ProjectRole[]>(['developer']);
  const [error, setError] = useErrorMessage();
  const [invited, setInvited] = useState<string | null>(null);

  useEffect(() => {
    api.users().then(setUsers);
  }, [project.members]);

  const candidates = users.filter(
    (u) => u.email && !project.members.some((m) => m.userId === u.id),
  );

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    setError(null);
    setInvited(null);
    try {
      const added = await api.addMember(project.id, { email, roles });
      if (!('userId' in added)) setInvited(added.email);
      setEmail('');
      setRoles(['developer']);
      await reload();
    } catch (err) {
      setError('Could not add the member', err);
    }
  }

  return (
    <form className="form inline" onSubmit={submit} aria-label={t('Add member')}>
      <h3>
        <CardIcon name="add" size={16} />
        {t('Add member')}
      </h3>
      <label>
        {t('Email')}
        <input
          type="email"
          list="known-users"
          aria-describedby="member-email-hint"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={t('name@example.com')}
          required
        />
        <datalist id="known-users">
          {candidates.map((u) => (
            <option key={u.id} value={u.email!}>
              {u.displayName}
            </option>
          ))}
        </datalist>
      </label>
      <span id="member-email-hint" className="hint">
        {t(
          'A Google account is required. For mailboxes outside Gmail or Google Workspace, ask the instance administrator to send a confirmation code.',
        )}
      </span>
      <fieldset className="roles">
        <legend>{t('Roles')}</legend>
        {PROJECT_ROLES.map((r) => (
          <label key={r} className="check">
            <input
              type="checkbox"
              checked={roles.includes(r)}
              onChange={(e) => setRoles(toggleRole(roles, r, e.target.checked))}
            />
            {t(ROLE_LABELS[r])}
          </label>
        ))}
      </fieldset>
      {error && <p className="error">{error}</p>}
      {invited && (
        <p className="hint ok" role="status">
          {t(
            '{email} is invited. GameWeld sends no e-mail: tell them to sign in at {address} with that address.',
            { email: invited, address: window.location.origin },
          )}
        </p>
      )}
      <button
        type="submit"
        className="primary"
        disabled={roles.length === 0 || email.trim() === ''}
      >
        <CardIcon name="add" size={15} />
        {t('Add member')}
      </button>
    </form>
  );
}

function DangerZone() {
  const { project, reload } = useProject();
  const navigate = useNavigate();
  const [error, setError] = useErrorMessage();

  async function toggleArchive() {
    setError(null);
    try {
      await api.updateProject(project.id, {
        version: project.version,
        archived: !project.archived,
      });
      if (!project.archived) navigate('/');
      else await reload();
    } catch (err) {
      setError('Could not change the archive state', err);
    }
  }

  return (
    <section className="panel settings-archive" aria-labelledby="archive-heading">
      <h2 id="archive-heading">
        <CardIcon name="archive" size={17} />
        {project.archived ? t('Archived project') : t('Archive', undefined, 'heading')}
      </h2>
      <p className="muted">
        {project.archived
          ? t('This project is archived and hidden from the active list. Nothing was deleted.')
          : t(
              'The project will disappear from the active list. You can restore it with all its data at any time.',
            )}
      </p>
      {error && <p className="error">{error}</p>}
      <button type="button" onClick={() => void toggleArchive()}>
        <CardIcon name={project.archived ? 'reset' : 'archive'} size={15} />
        {project.archived ? t('Restore project') : t('Archive project')}
      </button>
    </section>
  );
}

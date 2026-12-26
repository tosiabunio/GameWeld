import {
  ROLE_LABELS,
  type InstancePeople,
  type InstancePerson,
  type InstanceRole,
  type InviteResult,
  type ProjectRole,
} from '@gameweld/domain';
import { useCallback, useEffect, useState, type SubmitEvent } from 'react';
import { Navigate } from 'react-router';
import { api } from '../api.ts';
import { Avatar } from '../components/Brand.tsx';
import { CardIcon } from '../components/CardIcon.tsx';
import { ScrollableTable } from '../components/ScrollableTable.tsx';
import { t } from '../i18n/index.ts';
import { useErrorMessage } from '../useErrorMessage.ts';
import { useSession } from '../session.tsx';
import { Shell } from './Shell.tsx';

/**
 * The instance's people, for its admins: who is admin, who may create projects (the instance's
 * Game Directors), who observes which projects (teachers following students' work, say), and
 * invitations for people who have not signed in yet. An admin also sees and manages every
 * project, from the projects list.
 */
export function AdminPage() {
  const { session } = useSession();
  const me = session.state === 'signed-in' ? session.user : null;
  const [data, setData] = useState<InstancePeople | null>(null);
  const [error, setError] = useErrorMessage();
  const [email, setEmail] = useState('');
  const [as, setAs] = useState<InstanceRole>('director');
  const [projectIds, setProjectIds] = useState<string[]>([]);
  const [notice, setNotice] = useState<{ result: InviteResult; email: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api.instancePeople());
    } catch (e) {
      setError('Something went wrong', e);
    }
  }, []);
  useEffect(() => {
    if (me?.isAdmin) void load();
  }, [me?.isAdmin, load]);

  if (!me?.isAdmin) return <Navigate to="/" replace />;

  async function run(action: () => Promise<unknown>) {
    setError(null);
    setNotice(null);
    try {
      await action();
      await load();
    } catch (e) {
      setError('Something went wrong', e);
    }
  }

  async function invite(e: SubmitEvent) {
    e.preventDefault();
    const address = email.trim();
    await run(async () => {
      const res = await api.inviteToInstance({
        email: address,
        as,
        ...(as === 'observer' ? { projectIds } : {}),
      });
      setEmail('');
      setProjectIds([]);
      setNotice({ result: res, email: address });
    });
  }

  const toggle = (p: InstancePerson, change: { isAdmin?: boolean; canCreateProjects?: boolean }) =>
    run(() => api.updateInstancePerson(p.id, change));

  const pending = data ? data.projectInvitations.length + data.invitations.length : 0;

  return (
    <Shell titleIcon="shield" title={t('Administration')}>
      <h1>{t('Administration')}</h1>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <div className="admin-grid">
        <div className="admin-column">
          <section className="panel admin-invite">
            <h2>
              <CardIcon name="invite" size={18} />
              {t('Invite a person')}
            </h2>
            <form className="form" onSubmit={invite} aria-label={t('Invite')}>
              <label>
                {t('Email')}
                <input
                  type="email"
                  placeholder={t('name@example.com')}
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  data-testid="instance-invite-email"
                />
              </label>
              <label>
                {t('Role')}
                <select value={as} onChange={(e) => setAs(e.target.value as InstanceRole)}>
                  <option value="director">{t('Game Director')}</option>
                  <option value="observer">{t('Observer')}</option>
                  <option value="admin">{t('Admin')}</option>
                </select>
              </label>
              {as === 'observer' && (
                <fieldset className="roles" data-testid="observer-projects">
                  <legend>{t('Projects to observe')}</legend>
                  {data?.projects.length === 0 && (
                    <p className="muted">{t('There are no team projects yet.')}</p>
                  )}
                  {data?.projects.map((p) => (
                    <label key={p.id} className="check">
                      <input
                        type="checkbox"
                        checked={projectIds.includes(p.id)}
                        onChange={(e) =>
                          setProjectIds(
                            e.target.checked
                              ? [...projectIds, p.id]
                              : projectIds.filter((id) => id !== p.id),
                          )
                        }
                      />
                      {p.name}
                    </label>
                  ))}
                </fieldset>
              )}
              <button
                type="submit"
                className="primary"
                disabled={email.trim() === '' || (as === 'observer' && projectIds.length === 0)}
              >
                <CardIcon name="invite" size={16} /> {t('Invite')}
              </button>
              {notice && (
                <p className="hint ok" role="status">
                  {describe(notice.result, notice.email)}
                </p>
              )}
            </form>
            {!notice && (
              <p className="muted admin-notice">
                <CardIcon name="info" size={16} />
                {t(
                  'GameWeld doesn’t send email. Ask the person to sign in with this Google account.',
                )}
              </p>
            )}
          </section>
          <section className="panel admin-permissions">
            <h2>
              <CardIcon name="shield" size={18} />
              {t('Permissions')}
            </h2>
            <dl>
              <dt>
                <RoleBadge role="admin" />
              </dt>
              <dd className="muted">
                {t('Manages all projects, including those they haven’t joined.')}
              </dd>
              <dt>
                <RoleBadge role="director" />
              </dt>
              <dd className="muted">{t('Can create and lead projects.')}</dd>
              <dt>
                <RoleBadge role="observer" />
              </dt>
              <dd className="muted">{t('Has read-only access to selected projects.')}</dd>
            </dl>
          </section>
        </div>
        <div className="admin-column">
          {data === null ? (
            <p>{t('Loading…')}</p>
          ) : (
            <>
              <section className="panel admin-people">
                <h2>
                  <CardIcon name="team" size={18} />
                  {t('People')}
                  <span className="tally">{data.people.length}</span>
                  <small className="muted">{t('Demo accounts are hidden.')}</small>
                </h2>
                <ScrollableTable label={t('People')} data-testid="instance-people">
                  <thead>
                    <tr>
                      <th>{t('Person')}</th>
                      <th>{t('Admin')}</th>
                      <th>{t('Create projects')}</th>
                      <th>{t('Projects')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.people.map((p) => (
                      <tr key={p.id} data-testid={`person-${p.email ?? p.id}`}>
                        <td>
                          <div className="member-info">
                            <Avatar name={p.displayName} url={p.avatarUrl} size={34} />
                            <div>
                              <strong>
                                {p.displayName}
                                {p.id === me.id && (
                                  <span className="admin-badge role-director">{t('You')}</span>
                                )}
                              </strong>
                              <span className="muted">{p.email}</span>
                            </div>
                          </div>
                        </td>
                        <td>
                          <label className="admin-permission">
                            <input
                              type="checkbox"
                              aria-label={t('{name} is admin', { name: p.displayName })}
                              checked={p.isAdmin}
                              onChange={(e) => void toggle(p, { isAdmin: e.target.checked })}
                            />
                            <span>{t('Admin')}</span>
                          </label>
                        </td>
                        <td>
                          <label className="admin-permission">
                            <input
                              type="checkbox"
                              aria-label={t('{name} may create projects', { name: p.displayName })}
                              checked={p.canCreateProjects || p.isAdmin}
                              disabled={p.isAdmin}
                              onChange={(e) =>
                                void toggle(p, { canCreateProjects: e.target.checked })
                              }
                            />
                            <span>{t('Create projects')}</span>
                          </label>
                        </td>
                        <td>
                          {p.memberships.length === 0 && <span className="muted">—</span>}
                          <ul className="plain-list">
                            {p.memberships.map((m) => (
                              <li key={m.projectId}>
                                <span className="membership-name">{m.projectName}</span>
                                {m.roles.map((role) => (
                                  <RoleBadge key={role} role={role} />
                                ))}
                                {m.roles.includes('observer') && (
                                  <button
                                    type="button"
                                    className="link"
                                    aria-label={t('Stop {name} observing {project}', {
                                      name: p.displayName,
                                      project: m.projectName,
                                    })}
                                    onClick={() =>
                                      void run(() => api.removeMember(m.projectId, p.id))
                                    }
                                  >
                                    {t('Remove')}
                                  </button>
                                )}
                              </li>
                            ))}
                          </ul>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </ScrollableTable>
              </section>
              {pending > 0 && (
                <section className="panel admin-pending">
                  <h2>
                    <CardIcon name="mail" size={18} />
                    {t('Pending invitations')}
                    <span className="tally">{pending}</span>
                  </h2>
                  <ScrollableTable label={t('Pending invitations')}>
                    <thead>
                      <tr>
                        <th>{t('Email')}</th>
                        <th>{t('Access to')}</th>
                        <th>{t('Role')}</th>
                        <th>
                          <span className="sr-only">{t('Cancel invitation')}</span>
                        </th>
                      </tr>
                    </thead>
                    {data.projectInvitations.length > 0 && (
                      <tbody data-testid="project-invitations">
                        {data.projectInvitations.map((i) => (
                          <InvitationRow
                            key={i.id}
                            email={i.email}
                            scope={i.projectName}
                            roles={i.roles}
                            onCancel={() => void run(() => api.cancelInvitation(i.projectId, i.id))}
                          />
                        ))}
                      </tbody>
                    )}
                    {data.invitations.length > 0 && (
                      <tbody data-testid="instance-invitations">
                        {data.invitations.map((i) => (
                          <InvitationRow
                            key={i.id}
                            email={i.email}
                            scope={t('GameWeld account')}
                            roles={[i.isAdmin ? 'admin' : 'director']}
                            onCancel={() => void run(() => api.cancelInstanceInvitation(i.id))}
                          />
                        ))}
                      </tbody>
                    )}
                  </ScrollableTable>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </Shell>
  );
}

type AccessRole = ProjectRole | InstanceRole;

function RoleBadge({ role }: { role: AccessRole }) {
  return (
    <span className={`admin-badge role-${role}`}>
      {role === 'admin' ? t('Admin') : t(ROLE_LABELS[role])}
    </span>
  );
}

function InvitationRow({
  email,
  scope,
  roles,
  onCancel,
}: {
  email: string;
  scope: string;
  roles: AccessRole[];
  onCancel: () => void;
}) {
  return (
    <tr>
      <td>{email}</td>
      <td>{scope}</td>
      <td>
        <div className="admin-roles">
          {roles.map((role) => (
            <RoleBadge key={role} role={role} />
          ))}
        </div>
      </td>
      <td>
        <button type="button" className="link" onClick={onCancel}>
          {t('Cancel invitation')}
        </button>
      </td>
    </tr>
  );
}

/** What an invitation did, in a sentence for the admin. */
function describe(res: InviteResult, email: string): string {
  const skipped = res.skipped.length
    ? ' ' +
      t('Left alone, as they were already there: {projects}.', {
        projects: res.skipped.join(', '),
      })
    : '';
  if (res.person) return t('{email} has it now.', { email }) + skipped;
  if (res.invitation || res.projectInvitations.length)
    return (
      t(
        '{email} is invited. GameWeld sends no e-mail: tell them to sign in at {address} with that Google account.',
        { email, address: window.location.origin },
      ) + skipped
    );
  return t('Nothing to do: {email} was already there.', { email });
}

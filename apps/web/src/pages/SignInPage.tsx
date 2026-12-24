import type { AuthProviders, SignInError } from '@gameweld/domain';
import { ROLE_LABELS } from '@gameweld/domain';
import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { AppVersion, Avatar, Logo, SOURCE_URL } from '../components/Brand.tsx';
import { LanguageSwitcher } from '../components/LanguageSwitcher.tsx';
import { formatDateTime, t, tp } from '../i18n/index.ts';
import { useSession } from '../session.tsx';
import { useErrorMessage } from '../useErrorMessage.ts';

/**
 * A provider sign-in that did not get in comes back as `?auth_error=` (and the address it used).
 * Read once, then taken out of the address bar so a reload does not show it again.
 */
function takeReturnedError() {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('auth_error') as SignInError | null;
  if (!code) return null;
  const email = params.get('email');
  window.history.replaceState(null, '', window.location.pathname);
  return { code, email };
}

function returnedError(code: SignInError, email: string | null) {
  switch (code) {
    case 'not_invited':
      return email
        ? t(
            '{email} has not been invited. Ask a Game Director of your project to invite this address, or sign in with the account that was invited.',
            { email },
          )
        : t(
            'This account has not been invited. Ask a Game Director of your project to invite you.',
          );
    case 'email_unverified':
      return t(
        'Your provider has not verified this account’s e-mail address, so it cannot be matched to an invitation.',
      );
    case 'account_conflict':
      return t(
        'This address belongs to a different account. Use the original account or contact the instance administrator.',
      );
    case 'mailbox_required':
      return t(
        'To confirm this mailbox, ask the instance administrator to send a new code to your address. Enter it below and sign in again.',
      );
    case 'expired':
      return t('The sign-in took too long or was started in another browser. Please try again.');
    case 'unavailable':
      return t('The sign-in provider cannot be reached right now. Please try again in a moment.');
    default:
      return t('Sign-in failed');
  }
}

export function SignInPage() {
  const { refresh } = useSession();
  const [providers, setProviders] = useState<AuthProviders | null>(null);
  const [returned, setReturned] = useState(takeReturnedError);
  const [error, setError] = useErrorMessage();
  const [code, setCode] = useState('');

  useEffect(() => {
    api.providers().then(setProviders, (e: unknown) => setError('Could not reach GameWeld.', e));
  }, [setError]);

  async function pick(persona: string) {
    setReturned(null);
    setError(null);
    try {
      await api.mockSignIn(persona);
      await refresh();
    } catch (e) {
      setError('Sign-in failed', e);
    }
  }

  return (
    <main className="auth">
      <div className="auth-card">
        <div className="auth-brand">
          <Logo size={44} />
          <h1>GameWeld</h1>
          <p className="muted">{t('Production Management System')}</p>
          <div className="auth-tools">
            <LanguageSwitcher />
            <AppVersion />
          </div>
        </div>
        {(error || returned) && (
          <p className="error" role="alert">
            {error ?? (returned && returnedError(returned.code, returned.email))}
          </p>
        )}
        {providers && providers.oidc.length > 0 && (
          <section aria-label={t('Sign in')} className="provider-list">
            {providers.oidc.map((p) => (
              <a
                key={p.id}
                className="button primary"
                href={`/api/auth/${p.id}/start`}
                data-testid={`sign-in-${p.id}`}
              >
                {t('Sign in with {provider}', { provider: p.label })}
              </a>
            ))}
            <p className="muted">
              {t('GameWeld is by invitation. Use the address you were invited with.')}
            </p>
            <details>
              <summary>{t('I have a mailbox confirmation code')}</summary>
              <form
                className="form"
                onSubmit={async (event) => {
                  event.preventDefault();
                  try {
                    const { url } = await api.signInWithCode('google', code.trim());
                    window.location.assign(url);
                  } catch {
                    setError('Could not start sign-in. Check the code and try again.');
                  }
                }}
              >
                <label>
                  {t('Mailbox confirmation code')}
                  <input
                    required
                    autoComplete="one-time-code"
                    value={code}
                    onChange={(event) => setCode(event.target.value)}
                  />
                </label>
                <button className="primary" type="submit">
                  {t('Confirm and sign in with Google')}
                </button>
              </form>
            </details>
          </section>
        )}
        {providers?.mock.enabled ? (
          <section aria-labelledby="persona-heading">
            <h2 id="persona-heading">{t('Sign in as')}</h2>
            <p className="muted">
              {providers.oidc.length > 0
                ? t('Or try the demo as one of its personas. Anyone can, so enter nothing private.')
                : t('Mock sign-in is enabled for local development. Pick a persona.')}
            </p>
            <ul className="persona-list">
              {providers.mock.personas.map((p) => (
                <li key={p.key}>
                  <button
                    type="button"
                    onClick={() => pick(p.key)}
                    data-testid={`persona-${p.key}`}
                  >
                    <Avatar name={p.displayName} size={36} />
                    <span className="persona-text">
                      <strong>{p.displayName}</strong>
                      <span className="muted">
                        {p.roles.map((r) => t(ROLE_LABELS[r])).join(', ')}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : providers && providers.oidc.length === 0 ? (
          <p>{t('No sign-in provider is configured for this instance.')}</p>
        ) : providers ? null : (
          <p>{t('Loading…')}</p>
        )}
        {providers?.demoReset && (
          <p className="muted" data-testid="demo-reset">
            {t(
              'This is a demonstration. Everything here goes back to the sample data every {count} {hours}; next at {time}.',
              {
                count: providers.demoReset.everyHours,
                hours: tp(providers.demoReset.everyHours, 'hour'),
                time: formatDateTime(providers.demoReset.nextAt),
              },
            )}
          </p>
        )}
        <p className="auth-foot">
          <a href="/method">{t('How GameWeld works: the method')}</a>
          {' · '}
          <a href={SOURCE_URL} target="_blank" rel="noreferrer" data-testid="source-link">
            {t('Source code on GitHub')}
          </a>
        </p>
      </div>
    </main>
  );
}

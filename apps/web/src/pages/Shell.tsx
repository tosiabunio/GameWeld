import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { ConnectionStatus } from '../components/ConnectionStatus.tsx';
import { Avatar, BrandLink } from '../components/Brand.tsx';
import { CommandPalette } from '../components/CommandPalette.tsx';
import { LanguageSwitcher } from '../components/LanguageSwitcher.tsx';
import { NotificationsBell } from '../components/NotificationsBell.tsx';
import { ProfileDialog } from '../components/ProfileDialog.tsx';
import { t } from '../i18n/index.ts';
import { useCurrentUser, useSession } from '../session.tsx';

/**
 * Common page chrome: brand link, section navigation, current user, and sign-out. `titleAction`
 * sits beside the title it belongs to, such as a project's settings beside the project's name.
 */
export function Shell({
  children,
  title,
  nav,
  titleAction,
}: {
  children: ReactNode;
  title?: ReactNode;
  nav?: ReactNode;
  titleAction?: ReactNode;
}) {
  const user = useCurrentUser();
  const leaveLabel = user.provider === 'mock' ? t('Switch persona') : t('Sign out');
  const { signOut } = useSession();
  const [profileOpen, setProfileOpen] = useState(false);
  const navigate = useNavigate();

  // Whoever signs in next starts from the projects list, not from a page of the last one's
  // project, which they may not belong to.
  async function leave() {
    await navigate('/', { replace: true });
    await signOut();
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <BrandLink live />
          {title && <span className="crumb">{title}</span>}
          {titleAction}
        </div>
        {nav}
        <div className="user">
          <LanguageSwitcher compact />
          {user.isAdmin && (
            <Link to="/admin" className="method-link" data-testid="admin-link">
              {t('Administration')}
            </Link>
          )}
          <Link to="/method" className="method-link" title={t('How GameWeld works: the method')}>
            {t('Method')}
          </Link>
          <CommandPalette />
          <NotificationsBell />
          <button
            type="button"
            className="me"
            title={t('Your profile and picture')}
            aria-haspopup="dialog"
            onClick={() => setProfileOpen(true)}
          >
            <Avatar name={user.displayName} url={user.avatarUrl} />
            <span data-testid="current-user">{user.displayName}</span>
          </button>
          <button
            type="button"
            className="quiet leave"
            aria-label={leaveLabel}
            title={leaveLabel}
            onClick={() => void leave()}
          >
            <span>{leaveLabel}</span>
            <svg
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M7 2H3a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h4M6 8h8m-3-3 3 3-3 3" />
            </svg>
          </button>
        </div>
        <ConnectionStatus />
      </header>
      <main className="page">{children}</main>
      {profileOpen && <ProfileDialog onClose={() => setProfileOpen(false)} />}
    </div>
  );
}

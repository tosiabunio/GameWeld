import type { AvatarCrop, MyAvatar } from '@gameweld/domain';
import { PREVIEW_IMAGE_TYPES } from '@gameweld/domain';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api.ts';
import { t } from '../i18n/index.ts';
import { useErrorMessage } from '../useErrorMessage.ts';
import { useCurrentUser, useSession } from '../session.tsx';
import { ApiTokens } from './ApiTokens.tsx';
import { AvatarCropper } from './AvatarCropper.tsx';
import { Avatar } from './Brand.tsx';
import { CardIcon } from './CardIcon.tsx';
import { LanguageSwitcher } from './LanguageSwitcher.tsx';

type Editing = { src: string; file: File } | { src: string; initial: AvatarCrop };

/**
 * The signed-in user's own settings: the picture shown for them everywhere, the language of the
 * interface, which is this browser's rather than the account's, and their API tokens. A modal
 * dialog over whatever page it was opened from, so closing it leaves the viewer where they were.
 */
export function ProfileDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const user = useCurrentUser();
  const { refresh } = useSession();
  const [avatar, setAvatar] = useState<MyAvatar | null | undefined>(undefined);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useErrorMessage();
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    api.myAvatar().then(setAvatar);
  }, []);

  // Like a task's window: focus stays inside, the page under it is inert and does not scroll.
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    document.documentElement.classList.add('modal-open');
    return () => {
      document.documentElement.classList.remove('modal-open');
      element.close();
    };
  }, []);

  // A picture chosen from disk is shown from memory until it is saved or dropped.
  useEffect(() => {
    if (!editing || !('file' in editing)) return;
    return () => URL.revokeObjectURL(editing.src);
  }, [editing]);

  function choose(file: File | undefined) {
    setError(null);
    setStatus(null);
    if (!file) return;
    if (!PREVIEW_IMAGE_TYPES.has(file.type)) {
      setError('Choose a PNG, JPEG, GIF, or WebP picture.');
      return;
    }
    setEditing({ src: URL.createObjectURL(file), file });
  }

  async function run(action: () => Promise<MyAvatar | null>, done: string) {
    setBusy(true);
    setError(null);
    try {
      setAvatar(await action());
      setEditing(null);
      await refresh();
      setStatus(done);
    } catch (e) {
      setError('Something went wrong', e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      className="modal profile-modal"
      aria-labelledby="profile-heading"
      // Escape while choosing a circle drops that choice; otherwise it closes the window.
      onCancel={(e) => {
        e.preventDefault();
        if (editing) setEditing(null);
        else onClose();
      }}
      // Only the backdrop is the dialog itself. While a circle is being chosen, a drag that ends
      // outside the window would land here too, so it does not close then.
      onClick={(e) => e.target === e.currentTarget && !editing && onClose()}
    >
      <header className="modal-head">
        <h2 id="profile-heading">{t('Your profile')}</h2>
        <button
          type="button"
          className="quiet modal-close"
          aria-label={t('Close profile')}
          title={t('Close')}
          onClick={onClose}
        >
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
            <path
              d="m3.5 3.5 9 9m0-9-9 9"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </header>

      <section className="panel profile-picture" aria-labelledby="picture-heading">
        <h2 id="picture-heading">
          <CardIcon name="picture" size={17} />
          {t('Profile picture')}
        </h2>
        <div className="profile-card">
          <Avatar name={user.displayName} url={user.avatarUrl} size={60} />
          <div className="profile-identity">
            <strong>{user.displayName}</strong>
            {user.email && <p className="muted small">{user.email}</p>}
          </div>
          {!editing && (
            <div className="row">
              <label className="button primary">
                <CardIcon name="upload" size={15} />
                {avatar ? t('Upload a new picture') : t('Upload a picture')}
                <input
                  type="file"
                  className="sr-only"
                  accept={[...PREVIEW_IMAGE_TYPES].join(',')}
                  onChange={(e) => {
                    choose(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </label>
              {avatar && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      // The source keeps its URL, so ask past the cache for the current one.
                      setEditing({
                        src: `${avatar.sourceUrl}?v=${encodeURIComponent(avatar.avatarUrl)}`,
                        initial: avatar.crop,
                      })
                    }
                  >
                    {t('Change the circle')}
                  </button>
                  <button
                    type="button"
                    className="quiet"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await api.deleteAvatar();
                        return null;
                      }, 'Picture removed; your initials are shown instead.')
                    }
                  >
                    {t('Remove picture')}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
        <p className="muted small">
          {t('Your picture or initials appear in the top bar and on task cards.')}
        </p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {status && !editing && (
          <p className="ok" role="status">
            {t(status)}
          </p>
        )}
        {editing && (
          <AvatarCropper
            key={editing.src}
            src={editing.src}
            initial={'initial' in editing ? editing.initial : undefined}
            busy={busy}
            onCancel={() => setEditing(null)}
            onSave={(crop) =>
              void run(
                () =>
                  'file' in editing ? api.uploadAvatar(editing.file, crop) : api.cropAvatar(crop),
                'Picture saved.',
              )
            }
          />
        )}
      </section>
      <section className="panel profile-language" aria-labelledby="language-heading">
        <h2 id="language-heading">
          <CardIcon name="globe" size={17} />
          {t('App language')}
        </h2>
        <LanguageSwitcher />
        <p className="muted small">
          {t('Auto follows your browser language and clears your saved choice.')}
        </p>
      </section>
      <ApiTokens />
    </dialog>
  );
}

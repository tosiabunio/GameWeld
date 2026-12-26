import type { ItemLink } from '@gameweld/domain';
import { useId, useRef, useState, type SubmitEvent } from 'react';
import { ConfirmationDialog } from './ConfirmationDialog.tsx';
import { CardIcon } from './CardIcon.tsx';
import { t } from '../i18n/index.ts';
import { useErrorMessage } from '../useErrorMessage.ts';

const URL_LIMIT = 2000;
const LABEL_LIMIT = 200;
type AddLink = (url: string, label: string) => Promise<void>;

// Mirror the API's HTTP(S) rule without fetching the submitted address.
function linkHost(address: string) {
  if (address.length > URL_LIMIT || !/^https?:\/\//i.test(address)) return '';
  try {
    return new URL(address).host;
  } catch {
    return '';
  }
}

/** External links on an item or task. Adding and removing is wired by the parent. */
export function LinksList({
  owner,
  ownerTitle,
  links,
  canEdit,
  onAdd,
  onRemove,
}: {
  owner: 'task' | 'item';
  ownerTitle: string;
  links: ItemLink[];
  canEdit: boolean;
  onAdd: AddLink;
  onRemove: (linkId: string) => Promise<void>;
}) {
  const [removeId, setRemoveId] = useState<string | null>(null);
  const selected = canEdit && links.find((link) => link.id === removeId);

  return (
    <>
      {links.length === 0 ? (
        !canEdit && <p className="muted small">{t('No links yet.')}</p>
      ) : (
        <ul className="links">
          {links.map((l) => (
            <li key={l.id}>
              <a href={l.url} target="_blank" rel="noreferrer" aria-label={l.label || l.url}>
                <CardIcon name="globe" size={17} />
                <span>
                  <strong dir="auto">{l.label || l.url}</strong>
                  {l.label && <span dir="ltr">{linkHost(l.url)}</span>}
                </span>
                <CardIcon name="external" size={14} />
              </a>
              {canEdit && (
                <button
                  type="button"
                  className="quiet resource-remove"
                  title={t('Remove')}
                  aria-haspopup="dialog"
                  onClick={() => setRemoveId(l.id)}
                  aria-label={t('Remove link {name}', { name: l.label || l.url })}
                >
                  <CardIcon name="trash" size={15} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && <LinkForm onAdd={onAdd} />}
      {selected && (
        <RemoveLinkDialog
          key={selected.id}
          link={selected}
          subject={`${owner === 'task' ? t('Task') : t('Backlog')} · ${ownerTitle}`}
          notice={
            owner === 'task'
              ? t('The link will be removed only from this task.')
              : t('The link will be removed only from this backlog item.')
          }
          onConfirm={() => onRemove(selected.id)}
          onDismiss={() => setRemoveId(null)}
        />
      )}
    </>
  );
}

function RemoveLinkDialog({
  link,
  subject,
  notice,
  onConfirm,
  onDismiss,
}: {
  link: ItemLink;
  subject: string;
  notice: string;
  onConfirm: () => Promise<void>;
  onDismiss: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useErrorMessage();
  const host = linkHost(link.url);

  async function confirm() {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await onConfirm();
      onDismiss();
    } catch (e) {
      setError('Couldn’t remove the link. Please try again.', e);
      setSaving(false);
    }
  }

  return (
    <ConfirmationDialog
      className="link-delete-dialog resource-delete-dialog deletion"
      title={t('Remove link?')}
      icon="trash"
      subject={subject}
      label={t('Remove link {name}', { name: link.label || link.url })}
      saving={saving}
      onDismiss={onDismiss}
      action={
        <button type="button" className="primary" disabled={saving} onClick={() => void confirm()}>
          <CardIcon name="trash" size={15} />
          {saving ? t('Removing…') : t('Remove link')}
        </button>
      }
    >
      <div className="delete-quote">
        <div className="link-ident">
          <span className="site-symbol">
            <CardIcon name="globe" size={19} />
          </span>
          <div>
            <strong dir="auto">{link.label || host}</strong>
            {link.label && <span dir="ltr">{host}</span>}
          </div>
        </div>
        <div className="link-address">
          <CardIcon name="link" size={15} />
          <bdi dir="ltr">{link.url}</bdi>
        </div>
      </div>
      <div className="delete-caution">
        <CardIcon name="warning" size={16} />
        <span>
          <strong>{notice}</strong>
          {t('The linked page will stay intact.')}
        </span>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </ConfirmationDialog>
  );
}

function LinkForm({ onAdd }: { onAdd: AddLink }) {
  const [url, setUrl] = useState('');
  const [label, setLabel] = useState('');
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useErrorMessage();
  const submitting = useRef(false);
  const problemId = useId();
  const address = url.trim();
  const name = label.trim();
  const host = linkHost(address);
  const invalid = touched && !!address && !host;

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (submitting.current || !host) return;
    submitting.current = true;
    setSaving(true);
    setError(null);
    try {
      await onAdd(address, name);
      setUrl('');
      setLabel('');
      setTouched(false);
    } catch (e) {
      setError('Couldn’t add the link. Please try again.', e);
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  return (
    <form
      className="form new-link"
      aria-label={t('Add link')}
      noValidate
      onSubmit={submit}
      onChange={() => {
        if (error) setError(null);
      }}
    >
      <label>
        <span className="field-caption">{t('URL')}</span>
        <span className="new-link-field">
          <CardIcon name="link" size={16} />
          <input
            type="url"
            required
            placeholder="https://"
            value={url}
            readOnly={saving}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? problemId : undefined}
            onChange={(e) => setUrl(e.target.value)}
            onBlur={() => setTouched(true)}
          />
        </span>
      </label>
      {invalid && (
        <p id={problemId} role="alert" className="link-alert">
          <CardIcon name="warning" size={15} />
          <span>
            {address.length > URL_LIMIT
              ? t('Shorten the URL to 2,000 characters or fewer.')
              : t('Enter a full URL starting with https:// or http://.')}
          </span>
        </p>
      )}
      <label>
        <span className="field-caption">
          {t('Link name')} <span className="link-optional">{t('optional')}</span>
          {label && (
            <span className="link-length" aria-hidden="true">
              {label.length} / {LABEL_LIMIT}
            </span>
          )}
        </span>
        <span className="new-link-field">
          <CardIcon name="tag" size={16} />
          <input
            value={label}
            readOnly={saving}
            onChange={(e) => setLabel(e.target.value)}
            placeholder={t('e.g. Documentation')}
            maxLength={LABEL_LIMIT}
          />
        </span>
      </label>
      {host && (
        <div className="link-preview">
          <span className="link-site">
            <CardIcon name="globe" size={17} />
          </span>
          <div>
            {name && <strong>{name}</strong>}
            <span dir="ltr">{host}</span>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="link-alert">
          <CardIcon name="warning" size={15} />
          <span>{error}</span>
        </p>
      )}
      <button type="submit" className="primary" disabled={!host || saving}>
        <CardIcon name={saving ? 'reset' : 'add'} size={16} />
        {saving ? t('Adding…') : t('Add link')}
      </button>
    </form>
  );
}

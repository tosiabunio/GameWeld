import { can, type Attachment } from '@gameweld/domain';
import { useState } from 'react';
import { Avatar } from './Brand.tsx';
import { ConfirmationDialog } from './ConfirmationDialog.tsx';
import { CardIcon } from './CardIcon.tsx';
import { api } from '../api.ts';
import { formatDate, t } from '../i18n/index.ts';
import { useErrorMessage } from '../useErrorMessage.ts';
import { useProject } from '../pages/ProjectPage.tsx';
import { useCurrentUser } from '../session.tsx';

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

type UploadProgress = { name: string; size: number; index: number; total: number };

function AttachmentDropZone({
  progress,
  onFiles,
}: {
  progress: UploadProgress | null;
  onFiles: (files: FileList) => void;
}) {
  const [active, setActive] = useState(false);
  if (progress) {
    return (
      <div
        className="file-progress"
        role="status"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => e.preventDefault()}
      >
        <div className="upload-title">
          <CardIcon name="upload" size={16} />
          <strong>{t('Uploading')}</strong>
          <span>{t('{count} of {total}', { count: progress.index, total: progress.total })}</span>
        </div>
        <div className="file-current">{progress.name}</div>
        <div className="file-size">{formatSize(progress.size)}</div>
        <progress
          aria-label={t('Files uploaded')}
          max={progress.total}
          value={progress.total > 1 ? progress.index - 1 : undefined}
        />
      </div>
    );
  }
  return (
    <label
      className={active ? 'file-drop over' : 'file-drop'}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setActive(true);
      }}
      onDragLeave={() => setActive(false)}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setActive(false);
        onFiles(e.dataTransfer.files);
      }}
    >
      <input
        type="file"
        multiple
        aria-label={t('Choose files') + ' – ' + t('Add attachment')}
        onChange={(e) => {
          if (e.currentTarget.files) onFiles(e.currentTarget.files);
        }}
      />
      <span className="file-symbol">
        <CardIcon name={active ? 'done' : 'upload'} size={21} />
      </span>
      <strong className="file-caption">
        {active ? t('Drop files here') : t('Drag files here')}
      </strong>
      <span className="file-hint">{t('You can add multiple files at once.')}</span>
      <span className="file-choice">
        <CardIcon name="folder" size={16} />
        {t('Choose files')}
      </span>
    </label>
  );
}

/** Attachments on an item or a task (T2). Download is authorized on the server. */
export function Attachments({
  owner,
  ownerTitle,
  attachments,
  canWork,
  coverId,
  onSetCover,
  canPickCover = false,
  onChanged,
}: {
  owner: { itemId: string } | { taskId: string };
  ownerTitle: string;
  attachments: Attachment[];
  canWork: boolean;
  /** The current cover attachment, and a setter for those allowed to pick another. */
  coverId?: string | null;
  onSetCover?: (attachmentId: string | null) => Promise<unknown>;
  canPickCover?: boolean;
  onChanged: () => Promise<void>;
}) {
  const { project } = useProject();
  const me = useCurrentUser();
  const canDirect = project.permissions['backlog.manage'];
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [failedFile, setFailedFile] = useState<string | null>(null);
  const [error, setError] = useErrorMessage();
  const [uploadError, setUploadError] = useErrorMessage();

  async function upload(files: FileList) {
    if (progress || !files.length) return;
    // A dropped FileList is only readable during the drop event.
    const queue = Array.from(files);
    setError(null);
    setUploadError(null);
    setFailedFile(null);
    let completed = 0;
    try {
      for (const file of queue) {
        setProgress({
          name: file.name,
          size: file.size,
          index: completed + 1,
          total: queue.length,
        });
        try {
          await api.uploadAttachment(project.id, owner, file);
          completed++;
        } catch (e) {
          setFailedFile(file.name);
          setUploadError('Upload failed', e);
          break;
        }
      }
      // Show successful uploads even if a later file failed.
      if (completed) await onChanged();
    } catch (e) {
      setError('Could not refresh the attachments', e);
    } finally {
      setProgress(null);
    }
  }

  const [deleteId, setDeleteId] = useState<string | null>(null);
  const selected = deleteId && attachments.find((a) => a.id === deleteId && canDelete(a));
  const task = 'taskId' in owner;

  function canDelete(file: Attachment) {
    return canWork && (file.uploadedBy.id === me.id || canDirect);
  }

  // Match coverWithLatestImage on the server. Only backlog editors' images qualify on an item.
  function canReplaceCover(file: Attachment) {
    if (!file.isImage || file.id === coverId) return false;
    if (task) return true;
    const uploader = project.members.find((m) => m.userId === file.uploadedBy.id);
    return can(uploader ?? null, 'backlog.manage', project);
  }

  function coverChange() {
    if (attachments.some(canReplaceCover)) {
      return task
        ? t('The most recent remaining image will become the cover.')
        : t('The most recent eligible image will become the cover.');
    }
    return task
      ? t('The task will no longer have a cover.')
      : t('The Backlog item will no longer have a cover.');
  }

  return (
    <div data-testid="attachments">
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {attachments.length === 0 ? (
        !canWork && <p className="muted small">{t('No attachments yet.')}</p>
      ) : (
        <ul className="attachment-list">
          {attachments.map((a) => (
            <li key={a.id} data-testid="attachment">
              {a.isImage && (
                <a href={api.attachmentUrl(project.id, a.id)} download={a.fileName}>
                  <img
                    src={api.attachmentUrl(project.id, a.id, true)}
                    alt={a.fileName}
                    className="thumb"
                  />
                </a>
              )}
              <div className="attachment-meta">
                <a href={api.attachmentUrl(project.id, a.id)} download={a.fileName}>
                  {a.fileName}
                </a>
                <span className="muted small">
                  {formatSize(a.sizeBytes)} · {a.uploadedBy.displayName} · {formatDate(a.createdAt)}
                  {coverId === a.id && ` · ${t('cover')}`}
                </span>
              </div>
              <div className="row">
                {onSetCover && canPickCover && a.isImage && (
                  <button
                    type="button"
                    className="link"
                    onClick={() => void onSetCover(coverId === a.id ? null : a.id)}
                  >
                    {coverId === a.id ? t('Remove cover') : t('Use as cover')}
                  </button>
                )}
                {canDelete(a) && (
                  <button
                    type="button"
                    className="link"
                    aria-haspopup="dialog"
                    onClick={() => {
                      setError(null);
                      setDeleteId(a.id);
                    }}
                    aria-label={t('Delete attachment {name}', { name: a.fileName })}
                  >
                    {t('Delete')}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {canWork && (
        <div className="attachment-uploader">
          {uploadError && (
            <div role="alert" className="file-error">
              <CardIcon name="warning" size={16} />
              <div>
                <strong>{uploadError}</strong>
                <span>{failedFile}</span>
              </div>
            </div>
          )}
          <AttachmentDropZone progress={progress} onFiles={(files) => void upload(files)} />
        </div>
      )}
      {selected && (
        <DeleteAttachmentDialog
          key={selected.id}
          file={selected}
          subject={`${task ? t('Task') : t('Backlog')} · ${ownerTitle}`}
          coverNotice={selected.id === coverId ? coverChange() : null}
          onDismiss={() => setDeleteId(null)}
          onDeleted={() => {
            setDeleteId(null);
            void onChanged().catch((e) => setError('Could not refresh the attachments', e));
          }}
        />
      )}
    </div>
  );
}

function DeleteAttachmentDialog({
  file,
  subject,
  coverNotice,
  onDismiss,
  onDeleted,
}: {
  file: Attachment;
  subject: string;
  coverNotice: string | null;
  onDismiss: () => void;
  onDeleted: () => void;
}) {
  const { project } = useProject();
  const me = useCurrentUser();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useErrorMessage();
  const [imageFailed, setImageFailed] = useState(false);
  const extension = /\.([a-z0-9]{1,5})$/i.exec(file.fileName)?.[1]?.toUpperCase();

  async function confirm() {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await api.deleteAttachment(project.id, file.id);
    } catch (e) {
      setError('Couldn’t delete this attachment. Please try again.', e);
      setSaving(false);
      return;
    }
    onDeleted();
  }

  return (
    <ConfirmationDialog
      className="attachment-delete-dialog resource-delete-dialog deletion"
      title={t('Delete attachment?')}
      icon="trash"
      subject={subject}
      label={t('Delete attachment {name}', { name: file.fileName })}
      saving={saving}
      onDismiss={onDismiss}
      action={
        <button type="button" className="primary" disabled={saving} onClick={() => void confirm()}>
          <CardIcon name="trash" size={15} />
          {saving ? t('Deleting…') : t('Delete attachment')}
        </button>
      }
    >
      <div className="delete-quote file-summary">
        <div className="file-top">
          {file.isImage && !imageFailed ? (
            <img
              className="delete-thumb"
              alt=""
              src={api.attachmentUrl(project.id, file.id, true)}
              onError={() => setImageFailed(true)}
            />
          ) : (
            <span className="delete-doc" aria-hidden="true">
              <svg width="32" height="36" viewBox="0 0 32 36">
                <path
                  d="M7 2h12l8 8v22a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z M19 2v7a1 1 0 0 0 1 1h7"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinejoin="round"
                />
              </svg>
              {extension && <span>{extension}</span>}
            </span>
          )}
          <div className="file-details">
            <strong>
              <bdi>{file.fileName}</bdi>
            </strong>
            <span>
              {formatSize(file.sizeBytes)}
              {coverNotice && <span className="current-cover">{t('Cover')}</span>}
            </span>
          </div>
        </div>
        <div className="attachment-by">
          <Avatar
            name={file.uploadedBy.displayName}
            size={22}
            url={project.members.find((m) => m.userId === file.uploadedBy.id)?.avatarUrl ?? null}
          />
          <span>{file.uploadedBy.displayName}</span>
          <time dateTime={file.createdAt}>
            {formatDate(file.createdAt, { day: 'numeric', month: 'short', year: 'numeric' })}
          </time>
        </div>
      </div>
      {coverNotice && (
        <div className="cover-notice">
          <CardIcon name="picture" size={16} />
          <span>{coverNotice}</span>
        </div>
      )}
      <div className="delete-caution">
        <CardIcon name="warning" size={16} />
        <span>
          {file.uploadedBy.id !== me.id && (
            <strong>{t('You’re deleting a file uploaded by someone else.')}</strong>
          )}
          {t('This cannot be undone.')}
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

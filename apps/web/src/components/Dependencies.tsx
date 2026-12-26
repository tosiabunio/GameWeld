import type { BacklogItemDetail, Dependency } from '@gameweld/domain';
import { CATEGORY_LABELS, STATE_LABELS } from '@gameweld/domain';
import { useId, useState, type SubmitEvent } from 'react';
import { Link } from 'react-router';
import { api } from '../api.ts';
import { t } from '../i18n/index.ts';
import { useErrorMessage } from '../useErrorMessage.ts';
import { useProject } from '../pages/ProjectPage.tsx';
import { CardIcon } from './CardIcon.tsx';
import { ConfirmationDialog } from './ConfirmationDialog.tsx';
import { LoadError } from './LoadError.tsx';

export type DependencyOptions = Dependency[] | 'loading' | 'error';

/** D9: informational item-to-item dependencies with the referenced item's state. Never blocking. */
export function Dependencies({
  item,
  backlog,
  onChanged,
}: {
  item: BacklogItemDetail;
  backlog: DependencyOptions;
  onChanged: () => Promise<void>;
}) {
  const { project } = useProject();
  const canDirect = project.permissions['backlog.manage'];
  const { dependsOn, dependents } = item;
  const [removeId, setRemoveId] = useState<string | null>(null);
  const selected = canDirect && dependsOn.find((d) => d.id === removeId);

  const renderRow = (d: Dependency) => (
    <>
      <Link to={`/projects/${project.id}/breakdown/${d.id}`}>{d.title}</Link>
      <DependencyBadges target={d} />
    </>
  );

  return (
    <div data-testid="dependencies">
      {(!canDirect || dependsOn.length > 0) && <h4>{t('Depends on')}</h4>}
      {dependsOn.length === 0 ? (
        !canDirect && (
          <p className="muted small">
            {t('Nothing. Dependencies are informational: they never block work.')}
          </p>
        )
      ) : (
        <ul className="dep-list">
          {dependsOn.map((d) => (
            <li className={'group-' + d.category} key={d.id} data-testid="depends-on">
              {renderRow(d)}
              {canDirect && (
                <button
                  type="button"
                  className="quiet resource-remove"
                  title={t('Remove')}
                  aria-haspopup="dialog"
                  onClick={() => setRemoveId(d.id)}
                  aria-label={t('Remove dependency on {title}', { title: d.title })}
                >
                  <CardIcon name="trash" size={15} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canDirect &&
        (backlog === 'error' ? (
          <LoadError
            small
            message={t('Could not load the Backlog')}
            retry={() => void onChanged()}
          />
        ) : backlog === 'loading' ? (
          <p className="muted small">{t('Loading…')}</p>
        ) : (
          <DependencyForm item={item} items={backlog} onChanged={onChanged} />
        ))}
      {selected && (
        <RemoveDependencyDialog
          key={selected.id}
          item={item}
          target={selected}
          onDismiss={() => setRemoveId(null)}
          onChanged={onChanged}
        />
      )}
      {dependents.length > 0 && (
        <>
          <h4>{t('Needed by')}</h4>
          <ul className="dep-list">
            {dependents.map((d) => (
              <li className={'group-' + d.category} key={d.id}>
                {renderRow(d)}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function DependencySource({ title }: { title: string }) {
  return (
    <>
      <div className="dep-source">
        <span>
          <CardIcon name="parent" size={16} />
        </span>
        <strong>{title}</strong>
      </div>
      <div className="dep-relation">
        <CardIcon name="arrowDown" size={14} />
        {t('Depends on')}
      </div>
    </>
  );
}

function RemoveDependencyDialog({
  item,
  target,
  onDismiss,
  onChanged,
}: {
  item: BacklogItemDetail;
  target: Dependency;
  onDismiss: () => void;
  onChanged: () => Promise<void>;
}) {
  const { project } = useProject();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useErrorMessage();

  async function confirm() {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await api.removeDependency(project.id, item.id, target.id);
    } catch (e) {
      setError('Couldn’t remove the dependency. Please try again.', e);
      setSaving(false);
      return;
    }
    onDismiss();
    await onChanged();
  }

  return (
    <ConfirmationDialog
      className="dependency-delete-dialog resource-delete-dialog deletion"
      title={t('Remove dependency?')}
      icon="trash"
      subject={`${t('Backlog')} · ${project.name}`}
      label={t('Remove dependency on {title}', { title: target.title })}
      saving={saving}
      onDismiss={onDismiss}
      action={
        <button type="button" className="primary" disabled={saving} onClick={() => void confirm()}>
          <CardIcon name="trash" size={15} />
          {saving ? t('Removing…') : t('Remove dependency')}
        </button>
      }
    >
      <div className="delete-quote new-dependency">
        <DependencySource title={item.title} />
        <div className={'dep-picker group-' + target.category}>
          <div className="dep-target">
            <DependencyPreview target={target} />
          </div>
        </div>
      </div>
      <div className="delete-caution">
        <CardIcon name="warning" size={16} />
        <span>
          <strong>{t('Only the dependency will be removed.')}</strong>
          {t('Both items will stay in the backlog.')}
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

function DependencyForm({
  item,
  items,
  onChanged,
}: {
  item: BacklogItemDetail;
  items: Dependency[];
  onChanged: () => Promise<void>;
}) {
  const { project } = useProject();
  const [target, setTarget] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useErrorMessage();
  const stateId = useId();
  const excluded = new Set(item.dependsOn.map((d) => d.id));
  excluded.add(item.id);
  const candidates = items.filter((i) => !excluded.has(i.id));
  const selected = candidates.find((i) => i.id === target);
  const placeholder = candidates.length ? t('Select a backlog item') : t('No items available');

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!selected || saving) return;
    setSaving(true);
    setError(null);
    try {
      await api.addDependency(project.id, item.id, selected.id);
      setTarget('');
      await onChanged();
    } catch (e) {
      setError('Couldn’t add the dependency. Please try again.', e);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="form new-dependency" aria-label={t('Add dependency')} onSubmit={submit}>
      <DependencySource title={item.title} />
      <div className={selected ? 'dep-picker group-' + selected.category : 'dep-picker'}>
        <select
          aria-label={t('Item this one depends on')}
          aria-describedby={selected ? stateId : undefined}
          value={selected?.id ?? ''}
          disabled={saving || !candidates.length}
          onChange={(e) => {
            setTarget(e.target.value);
            setError(null);
          }}
        >
          <option value="">{placeholder}</option>
          {candidates.map((i) => (
            <option key={i.id} value={i.id}>
              {i.title} ({t(CATEGORY_LABELS[i.category])})
            </option>
          ))}
        </select>
        <div aria-hidden="true" className="dep-target">
          {selected ? (
            <DependencyPreview target={selected} stateId={stateId} />
          ) : (
            <span>{placeholder}</span>
          )}
          <CardIcon name="down" size={16} />
        </div>
      </div>
      <div className="dep-note">
        <CardIcon name="info" size={14} />
        <span>
          {candidates.length
            ? t('This dependency won’t block work.')
            : t('There are no other items to link.')}
        </span>
      </div>
      {error && (
        <div role="alert" className="dep-alert">
          <CardIcon name="warning" size={15} />
          <span>{error}</span>
        </div>
      )}
      <button type="submit" className="primary" disabled={!selected || saving}>
        <CardIcon name={saving ? 'reset' : 'add'} size={16} />
        {saving ? t('Adding…') : t('Add dependency')}
      </button>
    </form>
  );
}

function DependencyPreview({ target, stateId }: { target: Dependency; stateId?: string }) {
  const { title } = target;
  return (
    <div>
      <strong>{title}</strong>
      <DependencyBadges target={target} stateId={stateId} />
    </div>
  );
}

function DependencyBadges({
  target,
  stateId,
}: {
  target: Dependency;
  stateId?: string | undefined;
}) {
  const { category, state } = target;
  return (
    <div className="item-status">
      <span className={'badge group-' + category}>
        <CardIcon name="priority" size={12} />
        {t(CATEGORY_LABELS[category])}
      </span>
      <span id={stateId} className={'badge group-' + state}>
        <CardIcon
          name={state === 'done' ? 'complete' : state === 'ready_for_review' ? 'review' : 'todo'}
          size={12}
        />
        {t(STATE_LABELS[state])}
      </span>
    </div>
  );
}

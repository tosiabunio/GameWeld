import type { BoardView, ScopeItem } from '@gameweld/domain';
import { CATEGORY_LABELS, STATE_LABELS } from '@gameweld/domain';
import { useRef } from 'react';
import { Link } from 'react-router';
import { formatDate, t, tj } from '../i18n/index.ts';
import { ActionMenu, type ActionMenuHandle } from './ActionMenu.tsx';
import { CardIcon } from './CardIcon.tsx';

export function ScopeMenu({
  board,
  onRemove,
}: {
  board: BoardView;
  onRemove: ((id: string) => void) | undefined;
}) {
  const { scope, counts, scopeLimit, nextEligible, projectId } = board;
  const active = board.state === 'active';
  const menu = useRef<ActionMenuHandle>(null);
  const full = counts.scopeItems >= scopeLimit;
  const toReview = scope.filter((s) => s.state === 'ready_for_review').length;

  return (
    <ActionMenu
      ref={menu}
      label={
        t('{n}/{limit} items in scope', {
          n: counts.scopeItems,
          limit: scopeLimit,
        }) + (toReview ? t(', {n} ready for review', { n: toReview }) : '')
      }
      triggerClassName={`scope-pill${toReview > 0 ? ' review' : ''}`}
      popoverClassName="scope-popover"
      align="start"
      triggerContent={
        <>
          {active ? (
            <span>
              {tj(
                '<1>{n}</1>/{limit} items in scope',
                { n: counts.scopeItems, limit: scopeLimit },
                { 1: (s) => <strong>{s}</strong> },
              )}
            </span>
          ) : (
            <>
              <CardIcon name="parent" size={15} />
              {t('Scope')}{' '}
              <strong>
                {counts.scopeItems}/{scopeLimit}
              </strong>
            </>
          )}
          {/* An item waiting for acceptance is the one thing about the scope worth a glance. */}
          {toReview > 0 && <span className="dot review" aria-hidden="true" />}
          <CardIcon name="down" size={11} />
        </>
      }
    >
      <section
        className={'scope-panel' + (full && active ? ' is-full' : '')}
        aria-labelledby="scope-heading"
        data-testid="scope"
      >
        <header className="scope-panel-top">
          <div className="scope-panel-head">
            <CardIcon name="parent" size={19} />
            <div className="scope-panel-head-text">
              <h3 id="scope-heading">{t('Workboard scope')}</h3>
              <span>{board.name}</span>
            </div>
            <strong className="scope-panel-total">
              {counts.scopeItems}/{scopeLimit}
            </strong>
            <button
              type="button"
              className="scope-panel-close"
              aria-label={t('Close')}
              data-close-menu
            >
              <CardIcon name="close" size={16} />
            </button>
          </div>
          <div className="scope-panel-meter" aria-hidden="true">
            {scopeLimit <= 20 ? (
              Array.from({ length: scopeLimit }, (_, i) => (
                <span key={i} className={i < counts.scopeItems ? 'filled' : ''} />
              ))
            ) : (
              <div className="scope-panel-rail">
                <div
                  style={{ width: Math.min(100, (100 * counts.scopeItems) / scopeLimit) + '%' }}
                />
              </div>
            )}
          </div>
        </header>
        {scope.length ? (
          <ul className="scope-panel-list">
            {scope.map((item) => (
              <ScopeCard
                key={item.id}
                item={item}
                projectId={projectId}
                onRemove={
                  onRemove
                    ? () => {
                        menu.current?.close();
                        onRemove(item.id);
                      }
                    : undefined
                }
              />
            ))}
          </ul>
        ) : (
          <div className="scope-panel-empty">
            <CardIcon name="inbox" size={28} />
            <strong>{t('No items in scope')}</strong>
            {active && onRemove && <span>{t('Choose “To Workboard” on a Backlog card.')}</span>}
          </div>
        )}
        {active && (
          <footer className="scope-panel-foot">
            <CardIcon name={full ? 'warning' : nextEligible ? 'priority' : 'info'} size={16} />
            <div className="scope-panel-caption">
              {full ? (
                <>
                  <strong>{t('Scope is full')}</strong>
                  {onRemove && <span>{t('Remove an item from scope to make room.')}</span>}
                </>
              ) : nextEligible ? (
                <>
                  <span>{t('Next in priority')}</span>
                  <strong>{nextEligible.title}</strong>
                </>
              ) : (
                <span>{t('There are no more eligible items in the Backlog.')}</span>
              )}
            </div>
            {!full && (
              <Link className="scope-panel-backlog" to={'/projects/' + projectId + '/backlog'}>
                {t('Backlog')}
                <CardIcon name="arrow" size={15} />
              </Link>
            )}
          </footer>
        )}
      </section>
    </ActionMenu>
  );
}

function ScopeCard({
  item,
  projectId,
  onRemove,
}: {
  item: ScopeItem;
  projectId: string;
  onRemove: (() => void) | undefined;
}) {
  const {
    category,
    accepted,
    taskCounts: { total, completed },
  } = item;
  const review = item.state === 'ready_for_review' && !accepted;
  const date = formatDate(item.addedAt, { day: 'numeric', month: 'short', year: 'numeric' });
  const label = t(CATEGORY_LABELS[category]);
  return (
    <li className={'scope-panel-item ' + category} data-testid="scope-item">
      <div className="scope-panel-title">
        <span className="scope-panel-stamp" title={label} aria-hidden="true">
          {category[0]?.toUpperCase()}
        </span>
        <span className="sr-only">{label}</span>
        <Link
          to={'/projects/' + projectId + '/breakdown/' + item.id}
          className="scope-panel-name"
          title={t('Open in Breakdown')}
        >
          {item.title}
        </Link>
        <span className={'scope-panel-state' + (accepted ? ' accepted' : review ? ' review' : '')}>
          {(accepted || review) && <CardIcon name={accepted ? 'complete' : 'review'} size={13} />}
          {accepted ? t('Accepted') : t(STATE_LABELS[item.state], undefined, 'scope')}
        </span>
      </div>
      <div className="scope-panel-progress">
        <div className="scope-panel-rail" aria-hidden="true">
          <div
            className={accepted ? 'accepted' : ''}
            style={{ width: (total ? (100 * completed) / total : 0) + '%' }}
          />
        </div>
        <span>
          {total ? t('{completed}/{total} tasks', { completed, total }) : t('No tasks yet')}
        </span>
      </div>
      <div className="scope-panel-bottom">
        <time
          dateTime={item.addedAt}
          className="scope-panel-date"
          title={t('Added {date}', { date })}
        >
          <CardIcon name="calendar" size={13} />
          <span className="wide-date">{t('Added {date}', { date })}</span>
          <span className="short-date">{date}</span>
        </time>
        {onRemove && (
          <button
            className="scope-panel-remove"
            type="button"
            aria-haspopup="dialog"
            onClick={onRemove}
            aria-label={t('Remove {title} from scope', { title: item.title })}
          >
            <CardIcon name="leave" size={15} />
            {t('Remove from scope')}
          </button>
        )}
      </div>
    </li>
  );
}

import {
  DndContext,
  DragOverlay,
  closestCenter,
  type CollisionDetection,
  type DragEndEvent,
  type KeyboardCoordinateGetter,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, rectSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { MyTask } from '@gameweld/domain';
import { TASK_CATEGORY_LABELS } from '@gameweld/domain';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '../api.ts';
import { ActionMenu, type ActionMenuHandle } from '../components/ActionMenu.tsx';
import { BoardActionHeader, BoardChoice } from '../components/BoardActions.tsx';
import { CardIcon } from '../components/CardIcon.tsx';
import { ChecklistProgress } from '../components/Checklist.tsx';
import { DisplayMenu } from '../components/DisplayMenu.tsx';
import { LabelChips, TaskFlags } from '../components/TaskBadges.tsx';
import { CardStatus } from '../components/TaskStatus.tsx';
import { useCardSensors } from '../dragSensors.ts';
import { dragAccessibility } from '../dragAnnouncements.ts';
import { t, tp } from '../i18n/index.ts';
import { useErrorMessage } from '../useErrorMessage.ts';
import { isCardClick, useTaskLinks } from '../taskLinks.ts';
import { useProject } from './ProjectPage.tsx';

/**
 * The viewer's unfinished tasks in this project as one free board: cards run left to right, then
 * down, in the order the viewer gave them. The order is the viewer's own priority list; it moves
 * no task on the Workboard and nobody else sees it.
 */
export function MyTasksPage() {
  const { project, dataVersion } = useProject();
  const taskLinks = useTaskLinks(project.id);
  const [tasks, setTasks] = useState<MyTask[] | null>(null);
  const [error, setError] = useErrorMessage();
  const [activeId, setActiveId] = useState<string | null>(null);

  const canOrder = project.permissions['task.work'];
  const [saving, setSaving] = useState(false);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    try {
      const current = await api.myTasks(project.id);
      if (request === latest.current) setTasks(current);
    } catch (e) {
      if (request === latest.current) setError('Could not load your tasks', e);
    }
  }, [project.id]);

  // Also after a task's window, open over the board, changed something.
  useEffect(() => {
    void reload();
  }, [reload, dataVersion]);

  // The keyboard sensor keeps the options it had when the drag began, so the coordinate getter
  // reads the order through a ref rather than from a stale closure.
  const order = useRef<string[]>([]);
  useLayoutEffect(() => {
    order.current = (tasks ?? []).map((t) => t.id);
  });
  /** Where the last keyboard step aimed; the collision detection honours it exactly. */
  const keyboardTarget = useRef<string | null>(null);

  /**
   * Keyboard moves that follow the reading order. dnd-kit's sortable getter picks the nearest
   * card "to the right" by comparing left edges, and the card below can sit a subpixel to the
   * right of the dragged one, so Right moved cards down instead. Here Left and Right step one
   * place in the order, and Up and Down step one row, which is as many places as a row has cards.
   */
  const gridKeyboardCoordinates: KeyboardCoordinateGetter = useCallback((event, { context }) => {
    const { active, over, droppableRects } = context;
    if (!active || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.code))
      return undefined;
    event.preventDefault();
    const ids = order.current;
    const top = (id: string | undefined) => (id ? droppableRects.get(id)?.top : undefined);
    const firstTop = top(ids[0]);
    const perRow = ids.filter((id) => Math.abs((top(id) ?? NaN) - (firstTop ?? 0)) < 1).length;
    // The card's slot is the card it is over; the cards only reorder in state on drop.
    const at = ids.indexOf(String(over?.id ?? active.id));
    if (at === -1 || perRow === 0) return undefined;
    const last = ids.length - 1;
    let next =
      at + { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -perRow, ArrowDown: perRow }[event.code]!;
    // Down from above a short last row lands on that row's last card.
    if (next > last && Math.floor(last / perRow) > Math.floor(at / perRow)) next = last;
    const rect = droppableRects.get(ids[next] ?? '');
    if (!rect) return undefined;
    keyboardTarget.current = ids[next]!;
    return { x: rect.left, y: rect.top };
  }, []);

  /** dnd-kit's closest centre, except that a keyboard step lands exactly where the getter aimed. */
  const collide: CollisionDetection = useCallback((args) => {
    const id = keyboardTarget.current;
    const container = id && args.droppableContainers.find((c) => c.id === id);
    return container
      ? [{ id, data: { droppableContainer: container, value: 0 } }]
      : closestCenter(args);
  }, []);

  const sensors = useCardSensors(gridKeyboardCoordinates);

  function onDragEnd({ active, over }: DragEndEvent) {
    keyboardTarget.current = null;
    setActiveId(null);
    if (!tasks || !over || over.id === active.id) return;
    void move(
      String(active.id),
      tasks.findIndex((t) => t.id === over.id),
    );
  }

  // Dragging and the two menu actions persist the same private ordering.
  async function move(id: string, to: number) {
    if (!tasks || saving || !canOrder || to < 0 || to >= tasks.length) return;
    const from = tasks.findIndex((task) => task.id === id);
    if (from === -1 || from === to) return;
    const moved = arrayMove(tasks, from, to);
    const request = ++latest.current;
    setTasks(moved);
    setSaving(true);
    setError(null);
    try {
      const updated = await api.moveMyTask(project.id, id, {
        afterId: moved[to - 1]?.id ?? null,
        beforeId: moved[to + 1]?.id ?? null,
      });
      if (request === latest.current) setTasks(updated);
      else await reload();
    } catch (e) {
      setError('Something went wrong', e);
      await reload();
    } finally {
      setSaving(false);
    }
  }

  async function complete(task: MyTask) {
    if (saving || task.placement || !project.permissions['task.complete']) return;
    setSaving(true);
    setError(null);
    try {
      await api.completeTask(project.id, task.id);
    } catch (e) {
      setError('Could not complete the task', e);
    } finally {
      await reload();
      setSaving(false);
    }
  }

  if (tasks === null) return error ? <p className="error">{error}</p> : <p>{t('Loading…')}</p>;

  const active = activeId ? tasks.find((t) => t.id === activeId) : undefined;
  const card = (task: MyTask, index: number, overlay = false) => (
    <>
      <div className="my-task-heading">
        <span
          className="my-task-order"
          aria-label={t('Priority {place} of {total}', { place: index + 1, total: tasks.length })}
        >
          {index + 1}
        </span>
        <span className={`category-label cat-${task.category}`}>
          <CardIcon name={task.category} />
          {t(TASK_CATEGORY_LABELS[task.category])}
        </span>
      </div>
      {task.coverAttachmentId && (
        <img
          className="cover"
          src={api.coverUrl(project.id, task.coverAttachmentId)}
          alt=""
          loading="lazy"
          decoding="async"
          onError={(e) => (e.currentTarget.style.display = 'none')}
        />
      )}
      <div className="card-head">
        <Link {...taskLinks.link(task.id)} className="card-title">
          {task.title}
        </Link>
        {!overlay && (
          <MyTaskActions
            task={task}
            index={index}
            total={tasks.length}
            saving={saving}
            canOrder={canOrder}
            canComplete={project.permissions['task.complete']}
            onShift={(delta) => void move(task.id, index + delta)}
            onOpen={() => void taskLinks.open(task.id)}
            onComplete={() => void complete(task)}
          />
        )}
      </div>
      <span className="card-parent muted">
        <CardIcon name="parent" />
        {task.itemTitle}
      </span>
      <div className="my-task-details">
        <div className="card-meta">
          <TaskFlags task={task} />
          <ChecklistProgress checklist={task.checklist} />
        </div>
        <LabelChips labels={task.labels} />
      </div>
      <div className="card-bottom">
        <CardStatus task={task} />
      </div>
    </>
  );

  return (
    <div className="my-tasks" data-testid="my-tasks">
      <header className="section-head">
        <div className="section-head-title">
          <h1>
            {t('My tasks')}
            {tasks.length > 0 && (
              <span className="my-task-count">
                {tasks.length}
                <span className="sr-only"> {tp(tasks.length, 'unfinished task')}</span>
              </span>
            )}
          </h1>
          <p className="muted small">
            {tasks.length === 0
              ? t('No unfinished tasks are assigned to you in this project.')
              : canOrder
                ? t('Drag cards or use the card menu to set your own order. Only you can see it.')
                : t('Only you can see this order.')}
          </p>
        </div>
        <div className="row page-controls">
          <DisplayMenu lanes={false} />
        </div>
      </header>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <DndContext
        sensors={sensors}
        collisionDetection={collide}
        accessibility={dragAccessibility((id) => tasks.find((task) => task.id === id)?.title)}
        onDragStart={(e) => {
          keyboardTarget.current = null;
          setActiveId(String(e.active.id));
        }}
        onDragEnd={onDragEnd}
        onDragCancel={() => {
          keyboardTarget.current = null;
          setActiveId(null);
        }}
      >
        <SortableContext items={tasks.map((t) => t.id)} strategy={rectSortingStrategy}>
          <ol className="free-board" aria-label={t('My tasks, in my order')}>
            {tasks.map((task, index) => (
              <SortableCard
                key={task.id}
                id={task.id}
                category={task.category}
                disabled={!canOrder || tasks.length < 2}
                saving={saving}
                onOpen={() => void taskLinks.open(task.id)}
              >
                {card(task, index)}
              </SortableCard>
            ))}
          </ol>
        </SortableContext>
        <DragOverlay dropAnimation={null}>
          {active ? (
            <div className={`card my-task hue-${active.category} overlay`}>
              {card(active, tasks.indexOf(active), true)}
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </div>
  );
}

function MyTaskActions({
  task,
  index,
  total,
  saving,
  canOrder,
  canComplete,
  onShift,
  onOpen,
  onComplete,
}: {
  task: MyTask;
  index: number;
  total: number;
  saving: boolean;
  canOrder: boolean;
  canComplete: boolean;
  onShift: (delta: -1 | 1) => void;
  onOpen: () => void;
  onComplete: () => void;
}) {
  const menu = useRef<ActionMenuHandle>(null);
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const { placement, projectId, title } = task;
  function select(action: () => void) {
    menu.current?.close();
    action();
  }
  return (
    <ActionMenu
      ref={menu}
      label={t('{title} actions', { title })}
      popoverClassName="options-popover board-actions personal-menu"
      onOpen={() => setOpen(true)}
      onClose={() => setOpen(false)}
    >
      {open && (
        <>
          <BoardActionHeader icon={task.category} title={t('Task actions')}>
            <span className="task-name">{title}</span>
          </BoardActionHeader>
          {canOrder && (
            <div className="priority-controls">
              <div className="priority-label">
                {t('My order')}
                <span className="priority-count">
                  {t('{position} of {total}', { position: index + 1, total })}
                </span>
              </div>
              <div className="priority-buttons">
                <button
                  type="button"
                  className="shift"
                  disabled={saving || index === 0}
                  aria-label={t('Move {title} up', { title })}
                  onClick={() => select(() => onShift(-1))}
                >
                  <span className="symbol">
                    <CardIcon name="up" size={16} />
                  </span>
                  {t('Move up', undefined, 'priority')}
                </button>
                <button
                  type="button"
                  className="shift"
                  disabled={saving || index === total - 1}
                  aria-label={t('Move {title} down', { title })}
                  onClick={() => select(() => onShift(1))}
                >
                  <span className="symbol">
                    <CardIcon name="arrowDown" size={16} />
                  </span>
                  {t('Move down', undefined, 'priority')}
                </button>
              </div>
              <div className="priority-note">
                <CardIcon name="person" />
                {t('Only you can see this order.')}
              </div>
            </div>
          )}
          <div className="actions-body">
            <BoardChoice
              icon="details"
              autoFocus
              label={t('Open details')}
              description={t('Description, checklist and comments.')}
              onClick={() => select(onOpen)}
            />
            <BoardChoice
              icon="breakdown"
              label={t('Open in the Breakdown')}
              description={task.itemTitle}
              onClick={() =>
                select(() => void navigate(`/projects/${projectId}/breakdown/${task.itemId}`))
              }
            />
            {placement ? (
              <BoardChoice
                icon="board"
                label={t('Open Workboard')}
                description={`${placement.boardName} · ${placement.columnName}`}
                onClick={() =>
                  select(() => void navigate(`/projects/${projectId}/board/${placement.boardId}`))
                }
              />
            ) : (
              canComplete && (
                <BoardChoice
                  icon="complete"
                  label={t('Mark complete')}
                  description={t('This task will leave your list.')}
                  disabled={saving}
                  showNext={false}
                  onClick={() => select(onComplete)}
                />
              )
            )}
          </div>
        </>
      )}
    </ActionMenu>
  );
}

function SortableCard({
  id,
  category,
  disabled,
  saving,
  onOpen,
  children,
}: {
  id: string;
  category: MyTask['category'];
  disabled: boolean;
  saving: boolean;
  onOpen: () => void;
  children: ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, disabled: disabled || saving });
  // The card itself is the drag handle, as in the lanes, so keys pressed on the link inside it
  // stay the link's own.
  const ref = (node: HTMLLIElement | null) => {
    setNodeRef(node);
    setActivatorNodeRef(node);
  };
  return (
    <li
      ref={ref}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`card my-task hue-${category} clickable${isDragging ? ' dragging' : ''}${disabled ? '' : ' draggable'}`}
      data-testid="my-task-card"
      onClick={(e) => isCardClick(e) && onOpen()}
      {...(disabled ? {} : { ...attributes, ...listeners })}
    >
      {children}
    </li>
  );
}

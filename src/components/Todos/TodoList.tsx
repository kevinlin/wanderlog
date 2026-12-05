import { ChevronDownIcon, ChevronUpIcon, PlusIcon } from '@heroicons/react/24/outline';
import { type ReactElement, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ConfirmDialog } from '@/components/Layout/ConfirmDialog';
import { useToast } from '@/components/Layout/Toast';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useDeleteTodo, useSetTodoDone } from '@/hooks/useTodoMutations';
import type { Todo, TripData } from '@/types/trip';
import { groupTodos } from '@/utils/todoUtils';
import { TodoFormModal } from './TodoFormModal';
import { TodoRow } from './TodoRow';
import { resolveTodoLink, tickCompletesActiveTodos } from './todoSelectors';

interface TodoListProps {
  // Tells a host that owns Escape (the sheet) to stay out of the way while the
  // form or the confirm sits over it.
  onCoveredChange?: (covered: boolean) => void;
  // From useTripToday, so the list, the tab count and the card chips always judge the same day.
  today: string;
  tripData: TripData;
  // The route id, not tripData.trip_id: that field is optional, and an empty one
  // would aim every write at the wrong query key.
  tripId: string;
}

type FormState = { mode: 'create' } | { mode: 'edit'; todo: Todo };

const CELEBRATION = 'All booked. Now the fun part. 🎉';

const ADD_BUTTON =
  'flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-alpine-teal/40 bg-alpine-teal/10 px-3 font-medium text-alpine-teal-deep text-sm transition-colors hover:bg-alpine-teal/20 disabled:cursor-not-allowed disabled:opacity-50';

// Matches the activities panel's "Add activity" button, so adding looks the same on every tab.
const ADD_TO_DO_BUTTON =
  'flex min-h-11 w-full touch-manipulation items-center justify-center gap-2 rounded-lg border border-alpine-teal/30 border-dashed bg-alpine-teal/10 px-4 py-2 font-medium text-alpine-teal-deep text-sm transition-all duration-200 hover:bg-alpine-teal/20 disabled:cursor-not-allowed disabled:opacity-50';

export function TodoList({ onCoveredChange, today, tripData, tripId }: TodoListProps): ReactElement {
  const isOnline = useOnlineStatus();
  const { showToast } = useToast();
  const setDone = useSetTodoDone(tripId);
  const deleteMutation = useDeleteTodo(tripId);

  const [form, setForm] = useState<FormState | null>(null);
  const [deleting, setDeleting] = useState<Todo | null>(null);
  const [isDoneOpen, setIsDoneOpen] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const readyId = useId();
  const upcomingId = useId();
  const doneId = useId();

  const todos = tripData.todos ?? [];
  const groups = groupTodos(todos, today);

  const isCovered = form !== null || deleting !== null;
  useEffect(() => {
    onCoveredChange?.(isCovered);
  }, [isCovered, onCoveredChange]);

  // Whatever opened the form or the dialog is gone once it closes, so put focus
  // back on the list rather than leaving it on the page behind.
  const returnToList = () => rootRef.current?.focus();

  const closeForm = () => {
    setForm(null);
    returnToList();
  };

  const handleToggle = (todo: Todo, done: boolean) => {
    // Judged on the list as it stands, before the optimistic write lands. Only
    // ticking can celebrate, and only the tick that empties the active list.
    if (done && tickCompletesActiveTodos(todos, todo.todo_id, today, tripData.end_date)) {
      showToast({ message: CELEBRATION, type: 'success' });
    }
    setDone.mutate({ todoId: todo.todo_id, done });
  };

  const handleConfirmDelete = () => {
    if (deleting) {
      deleteMutation.mutate({ todoId: deleting.todo_id });
    }
    setDeleting(null);
    returnToList();
  };

  const renderRows = (list: Todo[]) => (
    <ul className="space-y-3">
      {list.map((todo) => (
        <TodoRow
          disabled={!isOnline}
          key={todo.todo_id}
          link={resolveTodoLink(todo, tripData)}
          onDelete={setDeleting}
          onEdit={(target) => setForm({ mode: 'edit', todo: target })}
          onToggle={handleToggle}
          today={today}
          todo={todo}
        />
      ))}
    </ul>
  );

  return (
    <div className="space-y-3 outline-hidden" ref={rootRef} tabIndex={-1}>
      {!isOnline && <p className="text-gray-700 text-xs">Offline: the list is here to read. Ticking and editing wait for a connection.</p>}

      {todos.length === 0 ? (
        <div className="rounded-lg bg-white px-4 py-8 text-center shadow-md">
          <p aria-hidden="true" className="text-3xl">
            🎟️
          </p>
          <p className="mt-2 font-semibold text-base text-gray-900">Nothing to book yet.</p>
          <p className="mx-auto mt-1 max-w-xs text-gray-600 text-sm">
            Add the tickets, tables and trains you'll need to lock in, and Wanderlog keeps count of what's ready.
          </p>
          <button className={`${ADD_BUTTON} mx-auto mt-4`} disabled={!isOnline} onClick={() => setForm({ mode: 'create' })} type="button">
            <PlusIcon aria-hidden="true" className="h-4 w-4" />
            Add the first one
          </button>
        </div>
      ) : (
        <>
          {/* Disabled rather than hidden offline: the note above says why. */}
          <button className={ADD_TO_DO_BUTTON} disabled={!isOnline} onClick={() => setForm({ mode: 'create' })} type="button">
            <PlusIcon aria-hidden="true" className="h-4 w-4" />
            Add to do
          </button>

          <section aria-labelledby={readyId}>
            <h3 className="mb-2 font-semibold text-gray-900 text-sm" id={readyId}>
              Ready now ({groups.ready.length})
            </h3>
            {groups.ready.length > 0 ? (
              renderRows(groups.ready)
            ) : (
              <p className="rounded-lg bg-white px-3 py-3 text-gray-700 text-sm shadow-md">Nothing to book right now.</p>
            )}
          </section>

          {groups.upcoming.length > 0 && (
            <section aria-labelledby={upcomingId}>
              <h3 className="mb-2 font-semibold text-gray-900 text-sm" id={upcomingId}>
                Coming up ({groups.upcoming.length})
              </h3>
              {renderRows(groups.upcoming)}
            </section>
          )}

          {groups.done.length > 0 && (
            <section aria-labelledby={doneId}>
              <h3 id={doneId}>
                <button
                  aria-expanded={isDoneOpen}
                  className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/20 px-4 font-medium text-emerald-800 text-sm transition-colors hover:bg-emerald-500/30"
                  onClick={() => setIsDoneOpen((open) => !open)}
                  type="button"
                >
                  Done ({groups.done.length})
                  {isDoneOpen ? (
                    <ChevronUpIcon aria-hidden="true" className="h-4 w-4" />
                  ) : (
                    <ChevronDownIcon aria-hidden="true" className="h-4 w-4" />
                  )}
                </button>
              </h3>
              {isDoneOpen && <div className="mt-3">{renderRows(groups.done)}</div>}
            </section>
          )}
        </>
      )}

      {/* Portaled: both hosts (the activities panel and the sheet) use backdrop-blur,
          which makes them the containing block for fixed descendants, so these
          overlays would be clipped to the host. */}
      {form &&
        createPortal(
          <TodoFormModal
            isOpen
            key={form.mode === 'edit' ? form.todo.todo_id : 'new'}
            onClose={closeForm}
            todo={form.mode === 'edit' ? form.todo : undefined}
            tripData={tripData}
            tripId={tripId}
          />,
          document.body
        )}

      {deleting &&
        createPortal(
          <ConfirmDialog
            confirmLabel="Delete"
            message={`Delete "${deleting.title}"? This cannot be undone.`}
            onCancel={() => {
              setDeleting(null);
              returnToList();
            }}
            onConfirm={handleConfirmDelete}
            title="Delete to-do"
          />,
          document.body
        )}
    </div>
  );
}

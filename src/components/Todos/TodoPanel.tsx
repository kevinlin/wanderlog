import { XMarkIcon } from '@heroicons/react/24/outline';
import { type ReactElement, useEffect, useId, useRef, useState } from 'react';
import type { TripData } from '@/types/trip';
import { TodoList } from './TodoList';

interface TodoPanelProps {
  onClose: () => void;
  // From useTripToday, so the panel and the badge always judge the same day.
  today: string;
  tripData: TripData;
  tripId: string;
}

export function TodoPanel({ onClose, today, tripData, tripId }: TodoPanelProps): ReactElement {
  const [covered, setCovered] = useState(false);

  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  // Focus moves in on open. The panel is the target rather than its first
  // control: that way a screen reader starts at the title.
  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  // Escape belongs to whatever is on top. The form and the confirm dialog sit
  // over the panel and have no Escape handling of their own, so while either is
  // open this listener must stay out of the way.
  useEffect(() => {
    if (covered) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [covered, onClose]);

  return (
    <>
      {/* Phone only: a tap outside the sheet closes it. On desktop the panel is
          anchored under the buttons and the map stays usable behind it. */}
      <div aria-hidden="true" className="fixed inset-0 z-20 bg-black/30 sm:hidden" data-testid="todo-backdrop" onClick={onClose} />

      <div
        aria-labelledby={titleId}
        className="fixed right-0 bottom-0 left-0 z-20 flex max-h-[75vh] flex-col rounded-t-xl border-white/30 border-t bg-white/90 shadow-lg outline-hidden backdrop-blur-md max-sm:motion-safe:starting:translate-y-full max-sm:motion-safe:transition-transform max-sm:motion-safe:duration-300 max-sm:motion-safe:ease-out sm:top-16 sm:right-4 sm:bottom-auto sm:left-auto sm:max-h-[calc(100vh-5rem)] sm:w-96 sm:rounded-xl sm:border"
        ref={panelRef}
        role="dialog"
        tabIndex={-1}
      >
        <div className="flex shrink-0 items-center gap-2 px-4 pt-2 pb-2">
          <h2 className="flex-1 font-bold text-gray-900 text-xl" id={titleId}>
            To do
          </h2>
          <button
            aria-label="Close"
            className="flex h-11 w-11 items-center justify-center rounded-lg text-gray-600 transition-colors hover:bg-gray-100"
            onClick={onClose}
            type="button"
          >
            <XMarkIcon aria-hidden="true" className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <TodoList onCoveredChange={setCovered} today={today} tripData={tripData} tripId={tripId} />
        </div>
      </div>
    </>
  );
}

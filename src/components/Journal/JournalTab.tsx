import { BookOpenIcon } from '@heroicons/react/24/outline';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { ActivityTodo } from '@/components/Todos/todoSelectors';
import { useTripToday } from '@/hooks/useTripToday';
import type { Accommodation, Activity, JournalEntry, JournalMedia, TripData } from '@/types';
import type { ScenicWaypoint } from '@/types/map';
import { buildJournalDays, dayAnchor } from '@/utils/journalUtils';
import { JournalDaySection } from './JournalDaySection';
import { JournalNotice } from './JournalNotice';
import { useMediaSigning } from './useMediaSigning';

interface JournalTabProps {
  accommodation?: Accommodation;
  // Items just ticked in the Plan, which land in their day with a greeting
  arrivedIds?: string[];
  onDeleteActivity?: (activity: Activity) => void;
  onDeleteWaypoint?: (waypoint: ScenicWaypoint) => void;
  onEditActivity?: (activity: Activity) => void;
  onEditWaypoint?: (waypoint: ScenicWaypoint) => void;
  onItemDone: (itemId: string) => void;
  onSelect: (itemId: string) => void;
  // T5 wires this. Without it an entry is plain text, not a button.
  onSelectEntry?: (entryId: string) => void;
  renderEntryActions?: (entry: JournalEntry) => ReactNode;
  renderMediaActions?: (media: JournalMedia) => ReactNode;
  selectedActivityId?: string | null;
  selectedEntryId?: string | null;
  stopId: string;
  todoByActivity?: Record<string, ActivityTodo>;
  trip: TripData;
  tripId: string;
}

export const JournalTab = ({
  stopId,
  trip,
  accommodation,
  arrivedIds,
  onDeleteActivity,
  onDeleteWaypoint,
  onEditActivity,
  onEditWaypoint,
  onItemDone,
  onSelect,
  onSelectEntry,
  renderEntryActions,
  renderMediaActions,
  selectedActivityId,
  selectedEntryId,
  todoByActivity,
  tripId,
}: JournalTabProps) => {
  const today = useTripToday(trip.timezone);
  const containerRef = useRef<HTMLDivElement>(null);
  // Kept from when the tab opened: the panel clears its list once the Journal shows, and the greeting plays once.
  const [arrived] = useState(() => new Set(arrivedIds));
  // The entry the full journal left selected. One tapped in here is already in view.
  const [openedAtEntry] = useState(selectedEntryId);

  const days = useMemo(() => buildJournalDays(trip, { stopId }), [trip, stopId]);

  const signing = useMediaSigning(days);

  // Once per stop and day, when today's heading first exists: opening the
  // Journal lands on today. Trip-local, never the device's date. What was just
  // ticked in the Plan comes first, since that is what the user came to see;
  // the rail runs in time order, so the last one is the newest.
  const scrolledFor = useRef<string | null>(null);
  const hasToday = days.some((day) => day.date === today);
  useEffect(() => {
    const key = `${stopId}|${today}`;
    if (scrolledFor.current === key) {
      return;
    }
    const arrival = [...(containerRef.current?.querySelectorAll('[data-arrived]') ?? [])].at(-1);
    const lastRead = arrival ?? containerRef.current?.querySelector(`[data-event-key="entry:${openedAtEntry}"]`);
    const target = lastRead ?? (hasToday ? containerRef.current?.querySelector(`[data-journal-day="${today}"]`) : null);
    if (!target) {
      return;
    }
    scrolledFor.current = key;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView?.({ behavior: reduceMotion ? 'auto' : 'smooth', block: lastRead ? 'center' : 'start' });
  }, [hasToday, openedAtEntry, stopId, today]);

  const hasContent = days.some((day) => day.events.length > 0 || day.loose.length > 0);
  // The full journal opens where this tab is: at today, or at the stop's first day.
  const startDay = days.find((day) => day.date === today) ?? days[0];

  return (
    <div ref={containerRef}>
      {/* Desktop only: a phone has no room for the text and the map side by side. */}
      <Link
        className="mb-3 hidden min-h-11 items-center justify-center gap-2 rounded-lg border border-alpine-teal/40 bg-white/70 px-4 py-2 font-medium text-alpine-teal-deep text-sm transition-colors hover:bg-white focus-visible:outline-2 focus-visible:outline-alpine-teal lg:flex"
        to={{ hash: startDay && dayAnchor(startDay), pathname: `/trips/${tripId}/journal` }}
      >
        <BookOpenIcon aria-hidden="true" className="h-4 w-4" />
        Read the whole trip
      </Link>
      <JournalNotice isEmpty={!hasContent} trip={trip} />
      {days.map((day) => (
        <JournalDaySection
          accommodation={accommodation}
          arrivedIds={arrived}
          day={day}
          key={day.date ?? 'undated'}
          onDeleteActivity={onDeleteActivity}
          onDeleteWaypoint={onDeleteWaypoint}
          onEditActivity={onEditActivity}
          onEditWaypoint={onEditWaypoint}
          onItemDone={onItemDone}
          onSelect={onSelect}
          onSelectEntry={onSelectEntry}
          renderEntryActions={renderEntryActions}
          renderMediaActions={renderMediaActions}
          selectedActivityId={selectedActivityId}
          signing={signing}
          todoByActivity={todoByActivity}
          trip={trip}
          tripId={tripId}
        />
      ))}
    </div>
  );
};

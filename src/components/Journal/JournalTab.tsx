import { useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import type { ActivityTodo } from '@/components/Todos/todoSelectors';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useSignedMediaUrls } from '@/hooks/useSignedMediaUrls';
import { useTripToday } from '@/hooks/useTripToday';
import { mediaKeys } from '@/lib/queryClient';
import type { Accommodation, Activity, JournalEntry, JournalMedia, TripData } from '@/types';
import type { ScenicWaypoint } from '@/types/map';
import { buildJournalDays } from '@/utils/journalUtils';
import { JournalDaySection } from './JournalDaySection';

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
  todoByActivity,
  tripId,
}: JournalTabProps) => {
  const online = useOnlineStatus();
  const today = useTripToday(trip.timezone);
  const queryClient = useQueryClient();
  const containerRef = useRef<HTMLDivElement>(null);
  // Kept from when the tab opened: the panel clears its list once the Journal shows, and the greeting plays once.
  const [arrived] = useState(() => new Set(arrivedIds));

  const days = useMemo(() => buildJournalDays(trip, { stopId }), [trip, stopId]);

  // One signed-URL query for every display copy this stop shows, so one refresh
  // serves every thumbnail. Previews are signed by the viewer when it opens.
  const paths = useMemo(() => {
    const seen = new Set<string>();
    for (const day of days) {
      for (const event of day.events) {
        for (const item of event.media) {
          seen.add(item.display_path);
        }
      }
      for (const item of day.loose) {
        seen.add(item.display_path);
      }
    }
    return [...seen];
  }, [days]);
  const { urls, reportFailure, exhausted } = useSignedMediaUrls(paths);
  // While the first signing is in flight every URL is missing; that is waiting,
  // not failure, and must not spend the one refresh.
  const loading = paths.length > 0 && queryClient.getQueryState(mediaKeys.signed(paths))?.status === 'pending';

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
    const target = arrival ?? (hasToday ? containerRef.current?.querySelector(`[data-journal-day="${today}"]`) : null);
    if (!target) {
      return;
    }
    scrolledFor.current = key;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView?.({ behavior: reduceMotion ? 'auto' : 'smooth', block: arrival ? 'center' : 'start' });
  }, [hasToday, stopId, today]);

  const hasContent = days.some((day) => day.events.length > 0 || day.loose.length > 0);
  // No journal_entries key at all means the journal never loaded (a cache from
  // 3.2.1), which is not the same as a journal with nothing in it.
  const notLoaded = trip.journal_entries === undefined;

  return (
    <div ref={containerRef}>
      {notLoaded && (
        <p className="mb-3 rounded-lg bg-white/70 p-3 text-gray-700 text-sm">
          <span aria-hidden="true">☁️</span> Hermes's entries and photos will appear once the app is back online.
        </p>
      )}
      {!(hasContent || notLoaded) && (
        <p className="rounded-lg bg-white/70 p-4 text-center text-gray-700 text-sm">
          <span aria-hidden="true">📓</span> Nothing here yet. Tell Hermes how the day went.
        </p>
      )}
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
          signing={{ exhausted, loading, online, reportFailure, urls }}
          todoByActivity={todoByActivity}
          trip={trip}
          tripId={tripId}
        />
      ))}
    </div>
  );
};

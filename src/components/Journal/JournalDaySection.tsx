import { CheckIcon } from '@heroicons/react/24/solid';
import type { ReactNode } from 'react';
import { ActivityListItem } from '@/components/Activities/ActivityListItem';
import { WaypointListItem } from '@/components/Activities/WaypointListItem';
import type { ActivityTodo } from '@/components/Todos/todoSelectors';
import type { Accommodation, Activity, JournalEntry, JournalMedia, TripData } from '@/types';
import type { ScenicWaypoint } from '@/types/map';
import { eventKey, type JournalDay, type RailEvent } from '@/utils/journalUtils';
import { formatVisitDay } from '@/utils/tripUtils';
import { JournalEntryCard } from './JournalEntryCard';
import { type MediaSigning, MediaStrip } from './MediaStrip';

export interface JournalDaySectionProps {
  accommodation?: Accommodation;
  arrivedIds?: ReadonlySet<string>;
  day: JournalDay;
  onDeleteActivity?: (activity: Activity) => void;
  onDeleteWaypoint?: (waypoint: ScenicWaypoint) => void;
  onEditActivity?: (activity: Activity) => void;
  onEditWaypoint?: (waypoint: ScenicWaypoint) => void;
  onItemDone: (itemId: string) => void;
  onSelect: (itemId: string) => void;
  onSelectEntry?: (entryId: string) => void;
  renderEntryActions?: (entry: JournalEntry) => ReactNode;
  renderMediaActions?: (media: JournalMedia) => ReactNode;
  selectedActivityId?: string | null;
  signing: MediaSigning;
  todoByActivity?: Record<string, ActivityTodo>;
  trip: TripData;
  tripId: string;
}

// Shape and glyph carry the meaning, colour only backs it up: a visit is a
// filled node with a check, an entry is an open ring.
const NODE = 'absolute top-3 left-0 flex h-6 w-6 items-center justify-center rounded-full';

export const VisitNode = () => (
  <span aria-label="Visit" className={`${NODE} bg-emerald-600 text-white`} role="img">
    <CheckIcon aria-hidden="true" className="h-4 w-4" />
  </span>
);

export const EntryNode = () => (
  <span aria-label="Journal entry" className={`${NODE} border-[3px] border-alpine-teal bg-white`} role="img" />
);

const dayTitle = (date: string | null): string => (date ? formatVisitDay(date) : 'No date');

export const JournalDaySection = ({
  day,
  accommodation,
  arrivedIds,
  selectedActivityId,
  todoByActivity,
  trip,
  tripId,
  signing,
  onSelect,
  onItemDone,
  onEditActivity,
  onDeleteActivity,
  onEditWaypoint,
  onDeleteWaypoint,
  onSelectEntry,
  renderEntryActions,
  renderMediaActions,
}: JournalDaySectionProps) => {
  const title = dayTitle(day.date);

  const renderEvent = (event: RailEvent) => {
    if (event.kind === 'entry') {
      return (
        <>
          <EntryNode />
          <JournalEntryCard actions={renderEntryActions?.(event.entry)} entry={event.entry} onSelect={onSelectEntry}>
            <MediaStrip {...signing} media={event.media} renderActions={renderMediaActions} title={event.entry.title} />
          </JournalEntryCard>
        </>
      );
    }
    const item = event.item;
    return (
      <>
        <VisitNode />
        {/* Chronology owns this order, so nothing here is draggable (Req 3.4). The
            cards are the planned lists' own, so a visit can still be unticked,
            edited and re-noted. */}
        {event.itemKind === 'activity' ? (
          <ActivityListItem
            accommodation={accommodation}
            activity={item as Activity}
            isDraggable={false}
            isSelected={selectedActivityId === item.activity_id}
            linkedTodo={todoByActivity?.[item.activity_id]}
            onDelete={onDeleteActivity}
            onDone={onItemDone}
            onEdit={onEditActivity}
            onSelect={onSelect}
            trip={trip}
            tripId={tripId}
          />
        ) : (
          <WaypointListItem
            accommodation={accommodation}
            isSelected={selectedActivityId === item.activity_id}
            onDelete={onDeleteWaypoint}
            onDone={onItemDone}
            onEdit={onEditWaypoint}
            onSelect={onSelect}
            trip={trip}
            tripId={tripId}
            waypoint={item as ScenicWaypoint}
          />
        )}
        {event.media.length > 0 && (
          <div className="mt-2">
            <MediaStrip {...signing} media={event.media} renderActions={renderMediaActions} title={item.activity_name} />
          </div>
        )}
      </>
    );
  };

  return (
    <section className="pb-4">
      <h3 className="mb-2 font-semibold text-base text-gray-900" data-journal-day={day.date ?? 'none'}>
        {title}
      </h3>
      {day.events.length > 0 && (
        <ol className="space-y-3">
          {day.events.map((event) => {
            // Just ticked in the Plan: the rail draws down to it and its node stamps done (.journal-arrive in index.css)
            const arrived = event.kind !== 'entry' && (arrivedIds?.has(event.item.activity_id) ?? false);
            return (
              // Each event draws the line down to the next node (its own 12px offset plus the 12px gap),
              // and the last draws none, so the rail ends at the day's final event instead of trailing past it.
              <li
                className={`relative pl-9 before:absolute before:top-3 before:-bottom-6 before:left-[11px] before:w-0.5 before:bg-gray-300 last:before:hidden ${arrived ? 'journal-arrive' : ''}`}
                data-arrived={arrived || undefined}
                data-event-key={eventKey(event)}
                key={eventKey(event)}
              >
                {renderEvent(event)}
              </li>
            );
          })}
        </ol>
      )}
      {day.loose.length > 0 && (
        <div className={day.events.length > 0 ? 'mt-4' : ''}>
          <h4 className="mb-2 font-semibold text-gray-900 text-sm">More from the day</h4>
          <MediaStrip {...signing} media={day.loose} renderActions={renderMediaActions} title={title} />
        </div>
      )}
    </section>
  );
};

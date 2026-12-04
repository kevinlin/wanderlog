import type { MediaMove } from '@/services/supabaseService';
import type { JournalMedia, TripData } from '@/types/trip';
import { buildJournalDays, type JournalDay, type RailEvent } from '@/utils/journalUtils';
import { formatVisitDay } from '@/utils/tripUtils';

export interface MoveOption {
  label: string;
  move: MediaMove;
  value: string;
}

export interface MoveGroup {
  date: string | null;
  label: string;
  options: MoveOption[];
}

// A bad stored range must not be able to freeze the browser.
const MAX_RANGE_DAYS = 400;
const MS_PER_DAY = 86_400_000;
const NO_DATE_LABEL = 'No date';

// Pure string maths on YYYY-MM-DD: UTC, so no device timezone can shift a day.
const datesBetween = (from: string, to: string): string[] => {
  const result: string[] = [];
  const end = Date.parse(`${to}T00:00:00Z`);
  let cursor = Date.parse(`${from}T00:00:00Z`);
  if (Number.isNaN(cursor) || Number.isNaN(end)) {
    return result;
  }
  while (cursor <= end && result.length < MAX_RANGE_DAYS) {
    result.push(new Date(cursor).toISOString().slice(0, 10));
    cursor += MS_PER_DAY;
  }
  return result;
};

const tripRange = (trip: TripData): string[] => {
  const froms = trip.stops.map((s) => s.date.from).sort();
  const tos = trip.stops.map((s) => s.date.to).sort();
  const from = trip.start_date ?? froms[0];
  const to = trip.end_date ?? tos.at(-1);
  return from && to ? datesBetween(from, to) : [];
};

const eventOption = (event: RailEvent, takenOn: string): MoveOption => {
  if (event.kind === 'entry') {
    return { value: `entry:${event.entry.entry_id}`, label: event.entry.title, move: { entryId: event.entry.entry_id, takenOn } };
  }
  const id = event.item.activity_id;
  return {
    value: `${event.itemKind}:${id}`,
    label: event.item.activity_name,
    move: event.itemKind === 'activity' ? { activityId: id, takenOn } : { waypointId: id, takenOn },
  };
};

const isCurrentParent = (option: MoveOption, media: JournalMedia): boolean =>
  (option.move.entryId !== undefined && option.move.entryId === media.entry_id) ||
  (option.move.activityId !== undefined && option.move.activityId === media.activity_id) ||
  (option.move.waypointId !== undefined && option.move.waypointId === media.waypoint_id);

const groupFor = (day: JournalDay | undefined, date: string | null, media: JournalMedia): MoveGroup => {
  const events = day?.events ?? [];
  // A dated target takes the target's date. An undated visit has none to give,
  // so the photo keeps its own.
  const takenOn = date ?? media.date;
  const options = events.filter((e) => date !== null || e.kind === 'visit').map((e) => eventOption(e, takenOn));
  if (date !== null) {
    options.push({ value: `day:${date}`, label: 'Just this day', move: { takenOn: date } });
  }
  const hasParent = Boolean(media.entry_id || media.activity_id || media.waypoint_id);
  return {
    date,
    label: date ? formatVisitDay(date) : NO_DATE_LABEL,
    // A day photo is already "just this day" on its own date.
    options: options.filter(
      (option) => !(isCurrentParent(option, media) || (!hasParent && date === media.date && option.value === `day:${date}`))
    ),
  };
};

// Every place a photo can go: all the rail's groups, so a day outside the trip
// or the "No date" group is reachable, merged with every day of the trip, so an
// empty day is too. Groups can end up with no options (the only one was the
// current parent); the form leaves those out.
export const buildMoveOptions = (trip: TripData, media: JournalMedia): MoveGroup[] => {
  const days = buildJournalDays(trip, 'trip');
  const byDate = new Map<string | null, JournalDay>(days.map((day) => [day.date, day]));
  const dated = new Set<string>([...tripRange(trip), ...days.flatMap((day) => (day.date ? [day.date] : []))]);

  const groups = [...dated].sort().map((date) => groupFor(byDate.get(date), date, media));
  const undated = byDate.get(null);
  if (undated) {
    groups.push(groupFor(undated, null, media));
  }
  return groups;
};

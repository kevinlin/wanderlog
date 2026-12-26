import type { ScenicWaypoint } from '@/types/map';
import type { Activity, JournalEntry, JournalMedia, TripBase, TripData } from '@/types/trip';

// Pure, and loaded by scripts/ under tsx as well as by the Journal tab, so it
// keeps to the invariant-5 import rules: type-only @/ imports, nothing else.
// Every date is compared as a YYYY-MM-DD string and never parsed into a Date,
// so a Shanghai trip groups the same on a Zurich laptop at 23:30.

export type RailEvent =
  | {
      kind: 'visit';
      itemKind: 'activity' | 'waypoint';
      item: Activity | ScenicWaypoint;
      stopId: string;
      date: string | null;
      time?: string;
      media: JournalMedia[];
    }
  | { kind: 'entry'; entry: JournalEntry; date: string; time?: string; media: JournalMedia[] };

export interface JournalDay {
  date: string | null; // null = the "No date" group, last
  events: RailEvent[];
  loose: JournalMedia[]; // "More from the day"
  stopIds: string[]; // stops whose range covers the date
}

export type JournalScope = { stopId: string } | 'trip';

export const eventKey = (event: RailEvent): string => {
  if (event.kind === 'entry') {
    return `entry:${event.entry.entry_id}`;
  }
  return `${event.itemKind}:${event.item.activity_id}`;
};

// Where an event happened. 0 is how an unknown location is stored.
export const eventPlace = (event: RailEvent): { lat: number; lng: number } | undefined => {
  const { lat, lng } = (event.kind === 'entry' ? event.entry.place : event.item.location) ?? {};
  return lat && lng ? { lat, lng } : undefined;
};

// Up to three placed events around a row of the page, in page order: the nearest before, the row itself, the nearest after.
export const keysAround = (rows: Iterable<[string, RailEvent | undefined]>, key: string): string[] => {
  const list = [...rows];
  const at = list.findIndex(([row]) => row === key);
  if (at < 0) {
    return [];
  }
  const placed = (part: typeof list) => part.filter(([, event]) => event && eventPlace(event)).map(([row]) => row);
  return [...placed(list.slice(0, at)).slice(-1), ...placed([list[at]]), ...placed(list.slice(at + 1)).slice(0, 1)];
};

const compareText = (a: string, b: string): number => {
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
};

// Code-unit order, not localeCompare: the export and the tab must agree on any machine.
const compareEvents = (a: RailEvent, b: RailEvent): number => {
  const timedA = Boolean(a.time);
  const timedB = Boolean(b.time);
  if (timedA !== timedB) {
    return timedA ? -1 : 1;
  }
  if (a.time && b.time && a.time !== b.time) {
    return compareText(a.time, b.time);
  }
  if (a.kind !== b.kind) {
    return a.kind === 'visit' ? -1 : 1;
  }
  if (a.kind === 'visit' && b.kind === 'visit') {
    // The two tables number order independently, so kind comes before it.
    if (a.itemKind !== b.itemKind) {
      return a.itemKind === 'activity' ? -1 : 1;
    }
    return (a.item.order ?? 0) - (b.item.order ?? 0) || compareText(a.item.activity_id, b.item.activity_id);
  }
  if (a.kind === 'entry' && b.kind === 'entry') {
    return compareText(a.entry.created_at, b.entry.created_at) || compareText(a.entry.entry_id, b.entry.entry_id);
  }
  return 0;
};

const compareMedia = (a: JournalMedia, b: JournalMedia): number => {
  if (a.taken_at !== b.taken_at) {
    if (!a.taken_at) {
      return 1;
    }
    if (!b.taken_at) {
      return -1;
    }
    return compareText(a.taken_at, b.taken_at);
  }
  return compareText(a.created_at, b.created_at) || compareText(a.media_id, b.media_id);
};

const DATE_LENGTH = 10;
const TIME_START = 11;
const TIME_END = 16;

const visitDate = (item: { visited_at?: string }): string | null => (item.visited_at ? item.visited_at.slice(0, DATE_LENGTH) : null);
const visitTime = (item: { visited_at?: string }): string | undefined => item.visited_at?.slice(TIME_START, TIME_END) || undefined;

const isDone = (item: { status?: { done: boolean } }): boolean => item.status?.done ?? false;

const stopsCovering = (stops: TripBase[], date: string): TripBase[] => stops.filter((s) => s.date.from <= date && date <= s.date.to);

// A date no stop covers belongs to the earlier stop: the one that ended last
// before it, or, before every stop, the one that starts first. That is the
// first stop for a date before the trip, the last for one after, and the
// earlier stop of a gap.
const nearestStop = (stops: TripBase[], date: string): TripBase | undefined => {
  let before: TripBase | undefined;
  let first: TripBase | undefined;
  for (const s of stops) {
    if (s.date.to < date && (!before || s.date.to > before.date.to)) {
      before = s;
    }
    if (!first || s.date.from < first.date.from) {
      first = s;
    }
  }
  return before ?? first;
};

// The stops that show something dated `date` and linked (or not) to `stopId`.
const memberStopIds = (stops: TripBase[], stopId: string | undefined, date: string): string[] => {
  if (stopId && stops.some((s) => s.stop_id === stopId)) {
    return [stopId];
  }
  const covering = stopsCovering(stops, date);
  if (covering.length > 0) {
    return covering.map((s) => s.stop_id);
  }
  const nearest = nearestStop(stops, date);
  return nearest ? [nearest.stop_id] : [];
};

interface Visit {
  item: Activity | ScenicWaypoint;
  itemKind: 'activity' | 'waypoint';
  stopId: string;
}

const collectVisits = (stops: TripBase[]): Visit[] => {
  const visits: Visit[] = [];
  for (const stop of stops) {
    for (const item of stop.activities) {
      visits.push({ itemKind: 'activity', stopId: stop.stop_id, item });
    }
    for (const item of stop.scenic_waypoints ?? []) {
      visits.push({ itemKind: 'waypoint', stopId: stop.stop_id, item });
    }
  }
  return visits;
};

export const buildJournalDays = (trip: TripData, scope: JournalScope): JournalDay[] => {
  const stops = trip.stops;
  const inScope = (ids: string[]): boolean => scope === 'trip' || ids.includes(scope.stopId);
  const stopIdsFor = (date: string | null): string[] => (date ? stopsCovering(stops, date).map((s) => s.stop_id) : []);

  const days = new Map<string | null, JournalDay>();
  const dayFor = (date: string | null): JournalDay => {
    let day = days.get(date);
    if (!day) {
      day = { date, events: [], loose: [], stopIds: stopIdsFor(date) };
      days.set(date, day);
    }
    return day;
  };

  // Events keyed by the id a media item's parent link resolves to, so attached
  // media can join them. A parent that is gone, unticked or in another trip is
  // simply not in these maps, and its media falls through to loose.
  const entryEvents = new Map<string, RailEvent>();
  const activityEvents = new Map<string, RailEvent>();
  const waypointEvents = new Map<string, RailEvent>();
  const rendered = new Set<RailEvent>();

  for (const visit of collectVisits(stops)) {
    if (!isDone(visit.item)) {
      continue;
    }
    const event: RailEvent = {
      kind: 'visit',
      itemKind: visit.itemKind,
      item: visit.item,
      stopId: visit.stopId,
      date: visitDate(visit.item),
      time: visitTime(visit.item),
      media: [],
    };
    (visit.itemKind === 'activity' ? activityEvents : waypointEvents).set(visit.item.activity_id, event);
    if (inScope([visit.stopId])) {
      dayFor(event.date).events.push(event);
      rendered.add(event);
    }
  }

  for (const entry of trip.journal_entries ?? []) {
    const event: RailEvent = { kind: 'entry', entry, date: entry.date, time: entry.time || undefined, media: [] };
    entryEvents.set(entry.entry_id, event);
    if (inScope(memberStopIds(stops, entry.stop_id, entry.date))) {
      dayFor(entry.date).events.push(event);
      rendered.add(event);
    }
  }

  for (const item of trip.journal_media ?? []) {
    const parent =
      (item.entry_id ? entryEvents.get(item.entry_id) : undefined) ??
      (item.activity_id ? activityEvents.get(item.activity_id) : undefined) ??
      (item.waypoint_id ? waypointEvents.get(item.waypoint_id) : undefined);
    if (parent) {
      // Shown only where its parent is: another stop's entry photos stay out.
      if (rendered.has(parent)) {
        parent.media.push(item);
      }
    } else if (inScope(memberStopIds(stops, item.stop_id, item.date))) {
      dayFor(item.date).loose.push(item);
    }
  }

  return [...days.values()]
    .map((day) => ({
      ...day,
      events: day.events.sort(compareEvents).map((event) => ({ ...event, media: [...event.media].sort(compareMedia) })),
      loose: day.loose.sort(compareMedia),
    }))
    .sort((a, b) => {
      if (a.date === b.date) {
        return 0;
      }
      if (a.date === null) {
        return 1;
      }
      if (b.date === null) {
        return -1;
      }
      return compareText(a.date, b.date);
    });
};

export const countStopEvents = (trip: TripData, stopId: string): number =>
  buildJournalDays(trip, { stopId }).reduce((sum, day) => sum + day.events.length, 0);

// The day's place in an address: /trips/:tripId/journal#2026-12-15.
export const dayAnchor = (day: JournalDay): string => day.date ?? 'undated';

export interface JournalChapter {
  days: JournalDay[];
  stop?: TripBase; // absent for the "No date" group
}

// A day two stops share goes to the one that starts last: where that night was
// spent. By date, because an import can store its stops in any order.
const homeStopId = (stops: TripBase[], stopId: string | undefined, date: string): string | undefined => {
  const ids = memberStopIds(stops, stopId, date);
  let home: TripBase | undefined;
  for (const stop of stops) {
    if (ids.includes(stop.stop_id) && (!home || stop.date.from >= home.date.from)) {
      home = stop;
    }
  }
  return home?.stop_id;
};

export const eventStopId = (stops: TripBase[], event: RailEvent): string | undefined =>
  event.kind === 'visit' ? event.stopId : homeStopId(stops, event.entry.stop_id, event.entry.date);

// The whole trip for reading: consecutive days filed under one stop. A stop owns
// two chapters when another stop's dates sit inside its own.
export const buildChapters = (trip: TripData): JournalChapter[] => {
  const chapters: JournalChapter[] = [];
  for (const day of buildJournalDays(trip, 'trip')) {
    const stopId = day.date ? homeStopId(trip.stops, undefined, day.date) : undefined;
    const current = chapters.at(-1);
    if (current && current.stop?.stop_id === stopId) {
      current.days.push(day);
    } else {
      chapters.push({ days: [day], stop: trip.stops.find((s) => s.stop_id === stopId) });
    }
  }
  return chapters;
};

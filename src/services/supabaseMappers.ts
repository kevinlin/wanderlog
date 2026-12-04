import type { JournalEntry, JournalMedia } from '@/types';
import type { ScenicWaypoint } from '@/types/map';
import type { Accommodation, Activity, Todo, TodoWindow, TripBase, TripData, TripSummary } from '@/types/trip';

export const TRIP_SELECT = '*, stops(*, accommodations(*), activities(*), scenic_waypoints(*))';

export const TRIP_SUMMARY_SELECT = 'id, name, description, destination, start_date, end_date, timezone, created_at, updated_at';

// Browser-only: api/ keeps the two selects above, so the agent prefetch and
// get_trip/list_trips output gain no todos key. The mappers below map todos
// only when the row carries them.
export const TRIP_DETAIL_SELECT = `${TRIP_SELECT}, todos(*)`;

export const TRIP_LIBRARY_SELECT = `${TRIP_SUMMARY_SELECT}, todos(opens_on, is_done)`;

export interface TripRow {
  created_at: string;
  description: string | null;
  destination: string | null;
  end_date: string;
  id: string;
  name: string;
  start_date: string;
  timezone: string;
  updated_at: string;
}

export interface StopRow {
  created_at: string;
  date_from: string;
  date_to: string;
  duration_days: number | null;
  id: string;
  lat: number;
  lng: number;
  name: string;
  sort_order: number;
  travel_time_from_previous: string | null;
  trip_id: string;
  updated_at: string;
}

export interface AccommodationRow {
  address: string | null;
  check_in: string | null;
  check_out: string | null;
  confirmation: string | null;
  created_at: string;
  google_place_id: string | null;
  id: string;
  lat: number | null;
  lng: number | null;
  name: string;
  remarks: string | null;
  stop_id: string;
  thumbnail_url: string | null;
  updated_at: string;
  url: string | null;
}

export interface ActivityRow {
  address: string | null;
  created_at: string;
  duration: string | null;
  google_place_id: string | null;
  id: string;
  is_done: boolean;
  lat: number | null;
  lng: number | null;
  name: string;
  remarks: string | null;
  sort_order: number;
  stop_id: string;
  thumbnail_url: string | null;
  travel_time_from_accommodation: string | null;
  type: string | null;
  updated_at: string;
  url: string | null;
  visit_duration_minutes: number | null;
  visited_at: string | null;
}

export type ScenicWaypointRow = Omit<ActivityRow, 'type' | 'travel_time_from_accommodation'>;

export interface StopRowNested extends StopRow {
  accommodations: AccommodationRow[] | AccommodationRow | null;
  activities: ActivityRow[];
  scenic_waypoints: ScenicWaypointRow[];
}

export interface TodoRow {
  activity_id: string | null;
  created_at: string;
  due_on: string | null;
  id: string;
  is_done: boolean;
  notes: string | null;
  opens_on: string | null;
  stop_id: string | null;
  title: string;
  trip_id: string;
  updated_at: string;
  url: string | null;
}

// One field per column of journal_entries / journal_media (migration
// 20261205120000_timeline_rail.sql).
export interface JournalEntryRow {
  created_at: string;
  duration_minutes: number | null;
  id: string;
  lat: number | null;
  lng: number | null;
  note: string | null;
  occurred_on: string;
  occurred_time: string | null;
  place_name: string | null;
  source: string | null;
  stop_id: string | null;
  title: string;
  trip_id: string;
  updated_at: string;
}

export interface JournalMediaRow {
  activity_id: string | null;
  bytes: number | null;
  caption: string | null;
  created_at: string;
  display_path: string;
  duration_seconds: number | null;
  entry_id: string | null;
  height: number | null;
  id: string;
  kind: 'photo' | 'video';
  lat: number | null;
  lng: number | null;
  mime_type: string;
  path: string;
  preview_path: string | null;
  source: string | null;
  stop_id: string | null;
  taken_at: string | null;
  taken_on: string;
  trip_id: string;
  updated_at: string;
  waypoint_id: string | null;
  width: number | null;
}

export interface TripRowNested extends TripRow {
  stops: StopRowNested[];
  todos?: TodoRow[];
}

export interface TripSummaryRow {
  created_at: string;
  description: string | null;
  destination: string | null;
  end_date: string;
  id: string;
  name: string;
  start_date: string;
  timezone: string;
  todos?: Pick<TodoRow, 'opens_on' | 'is_done'>[];
  updated_at: string;
}

export function toTripSummary(row: TripSummaryRow): TripSummary {
  return {
    trip_id: row.id,
    trip_name: row.name,
    description: row.description,
    destination: row.destination,
    start_date: row.start_date,
    end_date: row.end_date,
    timezone: row.timezone,
    created_at: row.created_at,
    updated_at: row.updated_at,
    // Spread only when the row carries them: the agent's summary select does
    // not, and its output must not gain a key.
    ...(row.todos ? { todos: row.todos.map(toTodoWindow) } : {}),
  };
}

export interface RowBundle {
  accommodations: AccommodationRow[];
  activities: ActivityRow[];
  scenicWaypoints: ScenicWaypointRow[];
  stops: StopRow[];
  trip: TripRow;
}

// Loose == null checks: rows fetched before a schema migration is applied can
// lack columns entirely (undefined, not null). Emitting { lat: undefined }
// crashes Google Maps ("not a LatLng or LatLngLiteral").
const toLocation = (row: { lat: number | null; lng: number | null; address: string | null }) => {
  if (row.lat == null && row.lng == null && row.address == null) {
    return;
  }
  return {
    ...(row.lat == null ? {} : { lat: row.lat }),
    ...(row.lng == null ? {} : { lng: row.lng }),
    ...(row.address == null ? {} : { address: row.address }),
  };
};

const orNothing = <T>(value: T | null): T | undefined => (value === null ? undefined : value);

const toActivity = (row: ActivityRow): Activity => ({
  activity_id: row.id,
  activity_name: row.name,
  activity_type: orNothing(row.type) as Activity['activity_type'],
  location: toLocation(row),
  duration: orNothing(row.duration),
  travel_time_from_accommodation: orNothing(row.travel_time_from_accommodation),
  url: orNothing(row.url),
  remarks: orNothing(row.remarks),
  thumbnail_url: orNothing(row.thumbnail_url),
  google_place_id: orNothing(row.google_place_id),
  order: row.sort_order,
  status: { done: row.is_done },
  visited_at: orNothing(row.visited_at),
  visit_duration_minutes: orNothing(row.visit_duration_minutes),
});

export const toTodo = (row: TodoRow): Todo => ({
  todo_id: row.id,
  title: row.title,
  notes: orNothing(row.notes),
  url: orNothing(row.url),
  opens_on: orNothing(row.opens_on),
  due_on: orNothing(row.due_on),
  stop_id: orNothing(row.stop_id),
  activity_id: orNothing(row.activity_id),
  done: row.is_done,
});

export const toTodoWindow = (row: Pick<TodoRow, 'opens_on' | 'is_done'>): TodoWindow => ({
  opens_on: orNothing(row.opens_on),
  done: row.is_done,
});

// Loose == null for the place: a row read before a migration can lack columns.
const toJournalPlace = (row: Pick<JournalEntryRow, 'place_name' | 'lat' | 'lng'>): JournalEntry['place'] => {
  if (row.place_name == null && row.lat == null && row.lng == null) {
    return;
  }
  return {
    ...(row.place_name == null ? {} : { name: row.place_name }),
    ...(row.lat == null ? {} : { lat: row.lat }),
    ...(row.lng == null ? {} : { lng: row.lng }),
  };
};

export const toJournalEntry = (row: JournalEntryRow): JournalEntry => ({
  entry_id: row.id,
  date: row.occurred_on,
  time: orNothing(row.occurred_time),
  duration_minutes: orNothing(row.duration_minutes),
  stop_id: orNothing(row.stop_id),
  title: row.title,
  note: orNothing(row.note),
  place: toJournalPlace(row),
  source: orNothing(row.source),
  created_at: row.created_at,
});

export const toJournalMedia = (row: JournalMediaRow): JournalMedia => ({
  media_id: row.id,
  date: row.taken_on,
  entry_id: orNothing(row.entry_id),
  activity_id: orNothing(row.activity_id),
  waypoint_id: orNothing(row.waypoint_id),
  stop_id: orNothing(row.stop_id),
  kind: row.kind,
  path: row.path,
  display_path: row.display_path,
  preview_path: orNothing(row.preview_path),
  mime_type: row.mime_type,
  bytes: orNothing(row.bytes),
  width: orNothing(row.width),
  height: orNothing(row.height),
  duration_seconds: orNothing(row.duration_seconds),
  taken_at: orNothing(row.taken_at),
  caption: orNothing(row.caption),
  lat: orNothing(row.lat),
  lng: orNothing(row.lng),
  source: orNothing(row.source),
  created_at: row.created_at,
});

const toScenicWaypoint = (row: ScenicWaypointRow): ScenicWaypoint => ({
  activity_id: row.id,
  activity_name: row.name,
  location: toLocation(row) ?? {},
  duration: orNothing(row.duration),
  url: orNothing(row.url),
  remarks: orNothing(row.remarks),
  thumbnail_url: orNothing(row.thumbnail_url),
  google_place_id: orNothing(row.google_place_id),
  order: row.sort_order,
  status: { done: row.is_done },
  visited_at: orNothing(row.visited_at),
  visit_duration_minutes: orNothing(row.visit_duration_minutes),
});

const toAccommodation = (row: AccommodationRow): Accommodation => ({
  name: row.name,
  address: row.address ?? '',
  check_in: row.check_in ?? '',
  check_out: row.check_out ?? '',
  confirmation: orNothing(row.confirmation),
  url: orNothing(row.url),
  remarks: orNothing(row.remarks),
  location: row.lat != null && row.lng != null ? { lat: row.lat, lng: row.lng } : undefined,
  thumbnail_url: orNothing(row.thumbnail_url),
  google_place_id: orNothing(row.google_place_id),
});

const bySortOrder = <T extends { sort_order: number }>(a: T, b: T) => a.sort_order - b.sort_order;

const singleAccommodation = (value: AccommodationRow[] | AccommodationRow | null): AccommodationRow | undefined => {
  if (value === null) {
    return;
  }
  return Array.isArray(value) ? value[0] : value;
};

const toTripBase = (row: StopRowNested): TripBase => {
  const accommodationRow = singleAccommodation(row.accommodations);
  return {
    stop_id: row.id,
    name: row.name,
    date: { from: row.date_from, to: row.date_to },
    location: { lat: row.lat, lng: row.lng },
    duration_days: row.duration_days ?? 0,
    travel_time_from_previous: orNothing(row.travel_time_from_previous),
    accommodation: accommodationRow ? toAccommodation(accommodationRow) : undefined,
    activities: [...row.activities].sort(bySortOrder).map(toActivity),
    scenic_waypoints: [...row.scenic_waypoints].sort(bySortOrder).map(toScenicWaypoint),
  };
};

export const toTripData = (row: TripRowNested): TripData => ({
  trip_id: row.id,
  trip_name: row.name,
  timezone: row.timezone,
  // Carried so the visit stamp rule has a source that does not depend on the
  // trip library being cached (Phase 4 Req 1.5).
  start_date: row.start_date,
  end_date: row.end_date,
  stops: [...row.stops].sort(bySortOrder).map(toTripBase),
  created_at: row.created_at,
  updated_at: row.updated_at,
  // Spread only when the row carries them: the agent's TRIP_SELECT does not,
  // and get_trip's output must not gain a key.
  ...(row.todos ? { todos: row.todos.map(toTodo) } : {}),
});

export const buildRows = (trip: TripData, tripId: string): RowBundle => {
  const now = new Date().toISOString();
  const stops: StopRow[] = [];
  const accommodations: AccommodationRow[] = [];
  const activities: ActivityRow[] = [];
  const scenicWaypoints: ScenicWaypointRow[] = [];

  trip.stops.forEach((stop, stopIndex) => {
    stops.push({
      id: stop.stop_id,
      trip_id: tripId,
      name: stop.name,
      date_from: stop.date.from,
      date_to: stop.date.to,
      lat: stop.location.lat,
      lng: stop.location.lng,
      duration_days: stop.duration_days ?? null,
      travel_time_from_previous: stop.travel_time_from_previous ?? null,
      sort_order: stopIndex,
      created_at: now,
      updated_at: now,
    });
    // Legacy JSON can carry a degenerate empty accommodation object; a row
    // without a name is meaningless and violates the schema's NOT NULL.
    if (stop.accommodation?.name) {
      accommodations.push({
        id: `${stop.stop_id}_accommodation`,
        stop_id: stop.stop_id,
        name: stop.accommodation.name,
        address: stop.accommodation.address ?? null,
        check_in: stop.accommodation.check_in ?? null,
        check_out: stop.accommodation.check_out ?? null,
        confirmation: stop.accommodation.confirmation ?? null,
        url: stop.accommodation.url ?? null,
        remarks: stop.accommodation.remarks ?? null,
        lat: stop.accommodation.location?.lat ?? null,
        lng: stop.accommodation.location?.lng ?? null,
        thumbnail_url: stop.accommodation.thumbnail_url ?? null,
        google_place_id: stop.accommodation.google_place_id ?? null,
        created_at: now,
        updated_at: now,
      });
    }
    stop.activities.forEach((activity, index) => {
      activities.push({
        id: activity.activity_id,
        stop_id: stop.stop_id,
        name: activity.activity_name,
        type: activity.activity_type ?? null,
        lat: activity.location?.lat ?? null,
        lng: activity.location?.lng ?? null,
        address: activity.location?.address ?? null,
        duration: activity.duration ?? null,
        travel_time_from_accommodation: activity.travel_time_from_accommodation ?? null,
        url: activity.url ?? null,
        remarks: activity.remarks ?? null,
        thumbnail_url: activity.thumbnail_url ?? null,
        google_place_id: activity.google_place_id ?? null,
        sort_order: activity.order ?? index,
        is_done: activity.status?.done ?? false,
        visited_at: activity.visited_at ?? null,
        visit_duration_minutes: activity.visit_duration_minutes ?? null,
        created_at: now,
        updated_at: now,
      });
    });
    (stop.scenic_waypoints ?? []).forEach((waypoint, index) => {
      scenicWaypoints.push({
        id: waypoint.activity_id,
        stop_id: stop.stop_id,
        name: waypoint.activity_name,
        lat: waypoint.location?.lat ?? null,
        lng: waypoint.location?.lng ?? null,
        address: waypoint.location?.address ?? null,
        duration: waypoint.duration ?? null,
        url: waypoint.url ?? null,
        remarks: waypoint.remarks ?? null,
        thumbnail_url: waypoint.thumbnail_url ?? null,
        google_place_id: waypoint.google_place_id ?? null,
        sort_order: index,
        is_done: waypoint.status?.done ?? false,
        visited_at: waypoint.visited_at ?? null,
        visit_duration_minutes: waypoint.visit_duration_minutes ?? null,
        created_at: now,
        updated_at: now,
      });
    });
  });

  const allFrom = trip.stops.map((s) => s.date.from).sort();
  const allTo = trip.stops.map((s) => s.date.to).sort();

  return {
    trip: {
      id: tripId,
      name: trip.trip_name,
      description: null,
      destination: null,
      start_date: allFrom[0],
      end_date: allTo.at(-1) ?? allFrom[0],
      timezone: trip.timezone,
      created_at: trip.created_at ?? now,
      updated_at: trip.updated_at ?? now,
    },
    stops,
    accommodations,
    activities,
    scenicWaypoints,
  };
};

import type { SupabaseClient } from '@supabase/supabase-js';
// Explicit .js extension: reachable from api/ (Node ESM runtime).
import {
  ACCOMMODATION_COLUMNS,
  ACTIVITY_COLUMNS,
  accommodationId,
  CREATE_DEFAULTS,
  denseRow,
  JOURNAL_ENTRY_COLUMNS,
  nightsBetween,
  patchRow,
  STOP_COLUMNS,
  TODO_COLUMNS,
  TODO_DONE_COLUMN,
  TRIP_METADATA_COLUMNS,
  WAYPOINT_COLUMNS,
} from './entityRows.js';

// Deep, client-injected write module shared by the browser service and the
// api/ agent tools (mirroring tripBundleInsert): no @/config import, the two
// adapters bind their own SupabaseClient. Consumes entityRows for column
// mapping; callers pick dense (full-form) or sparse (patch) semantics.

export interface ActivityInput {
  address?: string;
  duration?: string;
  googlePlaceId?: string;
  lat?: number;
  lng?: number;
  name: string;
  remarks?: string;
  thumbnailUrl?: string;
  type?: string;
  url?: string;
}

// ActivityInput minus type/travel-time; scenic_waypoints has no such columns.
export interface WaypointInput {
  address?: string;
  duration?: string;
  googlePlaceId?: string;
  lat?: number;
  lng?: number;
  name: string;
  remarks?: string;
  thumbnailUrl?: string;
  url?: string;
}

export interface AccommodationInput {
  address?: string;
  checkIn?: string; // 'YYYY-MM-DD HH:mm'
  checkOut?: string;
  confirmation?: string;
  googlePlaceId?: string;
  lat?: number;
  lng?: number;
  name: string;
  remarks?: string;
  url?: string;
}

export interface TodoInput {
  activityId?: string;
  dueOn?: string; // YYYY-MM-DD, trip timezone
  notes?: string;
  opensOn?: string; // YYYY-MM-DD, trip timezone
  stopId?: string;
  title: string;
  url?: string;
}

export interface JournalEntryInput {
  date: string; // YYYY-MM-DD, trip timezone
  durationMinutes?: number;
  lat?: number;
  lng?: number;
  note?: string;
  placeName?: string;
  stopId?: string;
  time?: string; // HH:mm, trip-local
  title: string;
}

// At most one parent is set; none makes a day photo on takenOn.
export interface MediaMove {
  activityId?: string;
  entryId?: string;
  takenOn: string; // YYYY-MM-DD
  waypointId?: string;
}

export interface StopInput {
  dateFrom: string; // YYYY-MM-DD
  dateTo: string;
  lat: number;
  lng: number;
  name: string;
}

export interface StopStructureRow {
  date_from: string;
  date_to: string;
  id: string;
  sort_order: number;
}

export interface TripMetadataPatch {
  description?: string | null;
  endDate?: string;
  name?: string;
  startDate?: string;
  timezone?: string;
}

export async function updateById(client: SupabaseClient, table: string, id: string, row: Record<string, unknown>): Promise<void> {
  const { error } = await client.from(table).update(row).eq('id', id);
  if (error) {
    throw new Error(error.message);
  }
}

export async function deleteById(client: SupabaseClient, table: string, id: string): Promise<void> {
  const { error } = await client.from(table).delete().eq('id', id);
  if (error) {
    throw new Error(error.message);
  }
}

async function insertRow(client: SupabaseClient, table: string, row: Record<string, unknown>): Promise<void> {
  const { error } = await client.from(table).insert(row);
  if (error) {
    throw new Error(error.message);
  }
}

export interface VisitFields {
  is_done?: boolean;
  remarks?: string | null;
  visit_duration_minutes?: number | null;
  visited_at?: string | null;
}

// One write for both gestures: the checkbox sends is_done + visited_at, the
// details form sends the three detail fields. Absent keys are left alone, so
// this never touches a column the caller did not name.
//
// Unlike the other writes this one confirms a row came back. An update that
// matches nothing - a row deleted meanwhile, or one RLS hides - is a silent
// 204 from PostgREST, and this write is the one that can be replayed hours
// later from a queue, where a silent no-op reads as a visit that vanished.
export async function writeVisitFields(
  client: SupabaseClient,
  table: 'activities' | 'scenic_waypoints',
  id: string,
  fields: VisitFields
): Promise<void> {
  const { data, error } = await client
    .from(table)
    .update(fields as Record<string, unknown>)
    .eq('id', id)
    .select('id');
  if (error) {
    throw new Error(error.message);
  }
  if (!(data as unknown[] | null)?.length) {
    throw new Error(`Visit write matched no row in ${table}`);
  }
}

// Per-row updates are fine at family scale (a stop has under 20 activities);
// a batch RPC is deliberate YAGNI.
export async function reorderActivities(client: SupabaseClient, orderedActivityIds: string[]): Promise<void> {
  await Promise.all(orderedActivityIds.map((id, index) => updateById(client, 'activities', id, { sort_order: index })));
}

export async function createActivity(client: SupabaseClient, stopId: string, sortOrder: number, input: ActivityInput): Promise<string> {
  const id = crypto.randomUUID();
  await insertRow(client, 'activities', {
    id,
    stop_id: stopId,
    sort_order: sortOrder,
    ...CREATE_DEFAULTS,
    ...denseRow(ACTIVITY_COLUMNS, input),
  });
  return id;
}

export const updateActivity = (client: SupabaseClient, activityId: string, input: ActivityInput): Promise<void> =>
  updateById(client, 'activities', activityId, denseRow(ACTIVITY_COLUMNS, input));

export async function createWaypoint(client: SupabaseClient, stopId: string, sortOrder: number, input: WaypointInput): Promise<string> {
  const id = crypto.randomUUID();
  await insertRow(client, 'scenic_waypoints', {
    id,
    stop_id: stopId,
    sort_order: sortOrder,
    ...CREATE_DEFAULTS,
    ...denseRow(WAYPOINT_COLUMNS, input),
  });
  return id;
}

export const updateWaypoint = (client: SupabaseClient, waypointId: string, input: WaypointInput): Promise<void> =>
  updateById(client, 'scenic_waypoints', waypointId, denseRow(WAYPOINT_COLUMNS, input));

// The caller supplies the id, unlike the other creates: the app generates its
// own uuid so the optimistic row and the stored row share it and nothing
// flickers on settle. Deletion goes through deleteById(client, 'todos', id).
export const createTodo = (client: SupabaseClient, tripId: string, id: string, input: TodoInput): Promise<void> =>
  insertRow(client, 'todos', { id, trip_id: tripId, ...CREATE_DEFAULTS, ...denseRow(TODO_COLUMNS, input) });

export const updateTodo = (client: SupabaseClient, id: string, input: TodoInput): Promise<void> =>
  updateById(client, 'todos', id, denseRow(TODO_COLUMNS, input));

export const setTodoDone = (client: SupabaseClient, id: string, done: boolean): Promise<void> =>
  updateById(client, 'todos', id, patchRow([TODO_DONE_COLUMN], { done }));

// Deletion goes through deleteById(client, 'journal_entries' | 'journal_media', id).
export const updateJournalEntry = (client: SupabaseClient, id: string, input: JournalEntryInput): Promise<void> =>
  updateById(client, 'journal_entries', id, denseRow(JOURNAL_ENTRY_COLUMNS, input));

export const updateMediaCaption = (client: SupabaseClient, id: string, caption: string | undefined): Promise<void> =>
  updateById(client, 'journal_media', id, { caption: caption ?? null });

// Writes all three parent columns so a move off one parent clears it, and
// stop_id null so the date rule places a day photo.
export const moveMedia = (client: SupabaseClient, id: string, move: MediaMove): Promise<void> =>
  updateById(client, 'journal_media', id, {
    entry_id: move.entryId ?? null,
    activity_id: move.activityId ?? null,
    waypoint_id: move.waypointId ?? null,
    taken_on: move.takenOn,
    stop_id: null,
  });

// Upsert (not update) because a stop may have no accommodation yet - the same
// edit modal covers add and edit. The id is deterministic, matching the
// migration script convention.
export async function upsertAccommodation(client: SupabaseClient, stopId: string, input: AccommodationInput): Promise<void> {
  const { error } = await client
    .from('accommodations')
    .upsert({ id: accommodationId(stopId), stop_id: stopId, ...denseRow(ACCOMMODATION_COLUMNS, input) }, { onConflict: 'id' });
  if (error) {
    throw new Error(error.message);
  }
}

export async function createStop(client: SupabaseClient, tripId: string, sortOrder: number, input: StopInput): Promise<string> {
  const id = crypto.randomUUID();
  const row = denseRow(STOP_COLUMNS, input);
  await insertRow(client, 'stops', {
    id,
    trip_id: tripId,
    sort_order: sortOrder,
    ...row,
    duration_days: nightsBetween(row.date_from as string, row.date_to as string),
  });
  return id;
}

export const updateStop = (client: SupabaseClient, stopId: string, patch: Partial<StopInput>): Promise<void> =>
  updateById(client, 'stops', stopId, patchRow(STOP_COLUMNS, patch));

// Batches a restructure: per-row order/date updates, then the trip's date
// span. When stops exist, restructuring recomputes the trip span; direct
// metadata date edits set the trip dates but never move stops. Last write
// wins between the two, by design.
export async function applyStopStructure(
  client: SupabaseClient,
  tripId: string,
  rows: StopStructureRow[],
  tripStartDate: string,
  tripEndDate: string
): Promise<void> {
  await Promise.all(
    rows.map((row) =>
      updateById(client, 'stops', row.id, {
        sort_order: row.sort_order,
        date_from: row.date_from,
        date_to: row.date_to,
        duration_days: nightsBetween(row.date_from, row.date_to),
      })
    )
  );
  await updateById(client, 'trips', tripId, { start_date: tripStartDate, end_date: tripEndDate });
}

export const updateTripMetadata = (client: SupabaseClient, tripId: string, patch: TripMetadataPatch): Promise<void> =>
  updateById(client, 'trips', tripId, patchRow(TRIP_METADATA_COLUMNS, patch));

export interface CreateTripInput {
  description?: string;
  endDate: string; // YYYY-MM-DD
  name: string;
  startDate: string; // YYYY-MM-DD
  timezone: string;
}

// Dates are required: the trips schema declares start_date/end_date NOT NULL,
// and a stop-less trip has no stops to derive them from (unlike insertTripBundle).
export async function createTrip(client: SupabaseClient, input: CreateTripInput): Promise<string> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await insertRow(client, 'trips', {
    id,
    name: input.name,
    description: input.description ?? null,
    destination: null,
    start_date: input.startDate,
    end_date: input.endDate,
    timezone: input.timezone,
    created_at: now,
    updated_at: now,
  });
  return id;
}

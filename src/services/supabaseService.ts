import { getSupabase } from '@/config/supabase';
import type { JournalMedia, TripData, TripSummary } from '@/types/trip';
import { fetchJournalRows } from './journalRead';
import {
  TRIP_DETAIL_SELECT,
  TRIP_LIBRARY_SELECT,
  type TripRowNested,
  type TripSummaryRow,
  toJournalEntry,
  toJournalMedia,
  toTripData,
  toTripSummary,
} from './supabaseMappers';
import { insertTripBundle } from './tripBundleInsert';
import * as writes from './tripWrites';

export { TRIP_SELECT } from './supabaseMappers';
export type {
  AccommodationInput,
  ActivityInput,
  CreateTripInput,
  JournalEntryInput,
  MediaMove,
  StopInput,
  StopStructureRow,
  TodoInput,
  TripMetadataPatch,
  WaypointInput,
} from './tripWrites';

// Thin browser adapter: binds the browser's singleton client to the shared,
// client-injected write module (tripWrites), keeping the browser-facing
// signatures that hooks and their tests depend on.

async function readTripTree(tripId: string): Promise<TripRowNested | null> {
  const { data, error } = await getSupabase().from('trips').select(TRIP_DETAIL_SELECT).eq('id', tripId).maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  return data ? (data as TripRowNested) : null;
}

// The journal is read apart from the tree (see journalRead) and merged here, so
// every write stays on the one cached TripData. A failed journal page rejects
// the whole call: the query never caches a trip with a half-read journal, and a
// screen already showing cached data keeps showing it.
export async function fetchTripById(tripId: string): Promise<TripData | null> {
  const [row, journal] = await Promise.all([readTripTree(tripId), fetchJournalRows(getSupabase(), tripId)]);
  if (!row) {
    return null;
  }
  return {
    ...toTripData(row),
    journal_entries: journal.entries.map(toJournalEntry),
    journal_media: journal.media.map(toJournalMedia),
  };
}

const JOURNAL_BUCKET = 'journal';
const SIGNED_URL_TTL_SECONDS = 3600;

export async function signMediaPaths(paths: string[], expiresIn = SIGNED_URL_TTL_SECONDS): Promise<Record<string, string>> {
  if (paths.length === 0) {
    return {};
  }
  const { data, error } = await getSupabase().storage.from(JOURNAL_BUCKET).createSignedUrls(paths, expiresIn);
  if (error) {
    throw new Error(error.message);
  }
  const urls: Record<string, string> = {};
  for (const item of data ?? []) {
    if (item.path && item.signedUrl && !item.error) {
      urls[item.path] = item.signedUrl;
    }
  }
  return urls;
}

export async function fetchTripSummaries(): Promise<TripSummary[]> {
  const { data, error } = await getSupabase().from('trips').select(TRIP_LIBRARY_SELECT).order('start_date', { ascending: false });
  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []).map((row) => toTripSummary(row as TripSummaryRow));
}

export const importTrip = (tripData: TripData): Promise<string> => insertTripBundle(getSupabase(), tripData);

export const createTrip = (input: writes.CreateTripInput): Promise<string> => writes.createTrip(getSupabase(), input);

type MediaPaths = Pick<JournalMedia, 'path' | 'display_path'> & { preview_path?: string | null };

// Paths are canonical per media id (<trip>/<media>/original.<ext>, display.jpg,
// and preview.mp4 for a video), so a row's paths are the committed ones.
const mediaPaths = (media: MediaPaths): string[] =>
  [media.path, media.display_path, media.preview_path].filter((path): path is string => !!path);

const REMOVE_CHUNK_SIZE = 100;

// Runs after the row is gone, so a failure here only leaves an orphan file for
// the sweep. It must never fail the write it follows: the row is already deleted.
export async function removeMediaFiles(paths: string[]): Promise<void> {
  for (let start = 0; start < paths.length; start += REMOVE_CHUNK_SIZE) {
    try {
      const { error } = await getSupabase()
        .storage.from(JOURNAL_BUCKET)
        .remove(paths.slice(start, start + REMOVE_CHUNK_SIZE));
      if (error) {
        console.warn('Could not remove journal files', error.message);
      }
    } catch (error) {
      console.warn('Could not remove journal files', error);
    }
  }
}

// The DB cascade (M1 schema `on delete cascade`) removes stops, accommodations,
// activities, waypoints and the journal rows - no client-side fan-out needed.
// The files are not in the database, so the committed media rows are read first
// and their files removed only once the row delete has succeeded. A file
// uploaded between that read and the delete is left for the sweep.
export async function deleteTrip(tripId: string): Promise<void> {
  const { media } = await fetchJournalRows(getSupabase(), tripId);
  await writes.deleteById(getSupabase(), 'trips', tripId);
  await removeMediaFiles(media.flatMap((row) => mediaPaths(row)));
}

export const updateJournalEntry = (id: string, input: writes.JournalEntryInput): Promise<void> =>
  writes.updateJournalEntry(getSupabase(), id, input);

export const deleteJournalEntry = (id: string): Promise<void> => writes.deleteById(getSupabase(), 'journal_entries', id);

export const updateMediaCaption = (id: string, caption: string | undefined): Promise<void> =>
  writes.updateMediaCaption(getSupabase(), id, caption);

export const moveMedia = (id: string, move: writes.MediaMove): Promise<void> => writes.moveMedia(getSupabase(), id, move);

export async function deleteMedia(media: Pick<JournalMedia, 'media_id' | 'path' | 'display_path' | 'preview_path'>): Promise<void> {
  await writes.deleteById(getSupabase(), 'journal_media', media.media_id);
  await removeMediaFiles(mediaPaths(media));
}

export const writeVisitFields = (table: 'activities' | 'scenic_waypoints', id: string, fields: writes.VisitFields): Promise<void> =>
  writes.writeVisitFields(getSupabase(), table, id, fields);

export const reorderActivities = (orderedActivityIds: string[]): Promise<void> =>
  writes.reorderActivities(getSupabase(), orderedActivityIds);

export const createActivity = (stopId: string, sortOrder: number, input: writes.ActivityInput): Promise<string> =>
  writes.createActivity(getSupabase(), stopId, sortOrder, input);

export const updateActivity = (activityId: string, input: writes.ActivityInput): Promise<void> =>
  writes.updateActivity(getSupabase(), activityId, input);

export const deleteActivity = (activityId: string): Promise<void> => writes.deleteById(getSupabase(), 'activities', activityId);

export const createWaypoint = (stopId: string, sortOrder: number, input: writes.WaypointInput): Promise<string> =>
  writes.createWaypoint(getSupabase(), stopId, sortOrder, input);

export const updateWaypoint = (waypointId: string, input: writes.WaypointInput): Promise<void> =>
  writes.updateWaypoint(getSupabase(), waypointId, input);

export const deleteWaypoint = (waypointId: string): Promise<void> => writes.deleteById(getSupabase(), 'scenic_waypoints', waypointId);

export const upsertAccommodation = (stopId: string, input: writes.AccommodationInput): Promise<void> =>
  writes.upsertAccommodation(getSupabase(), stopId, input);

export const createTodo = (tripId: string, id: string, input: writes.TodoInput): Promise<void> =>
  writes.createTodo(getSupabase(), tripId, id, input);

export const updateTodo = (id: string, input: writes.TodoInput): Promise<void> => writes.updateTodo(getSupabase(), id, input);

export const setTodoDone = (id: string, done: boolean): Promise<void> => writes.setTodoDone(getSupabase(), id, done);

export const deleteTodo = (id: string): Promise<void> => writes.deleteById(getSupabase(), 'todos', id);

export const createStop = (tripId: string, sortOrder: number, input: writes.StopInput): Promise<string> =>
  writes.createStop(getSupabase(), tripId, sortOrder, input);

export const updateStop = (stopId: string, patch: Partial<writes.StopInput>): Promise<void> =>
  writes.updateStop(getSupabase(), stopId, patch);

// DB cascade removes the stop's accommodation, activities and waypoints.
export const deleteStop = (stopId: string): Promise<void> => writes.deleteById(getSupabase(), 'stops', stopId);

export const applyStopStructure = (
  tripId: string,
  rows: writes.StopStructureRow[],
  tripStartDate: string,
  tripEndDate: string
): Promise<void> => writes.applyStopStructure(getSupabase(), tripId, rows, tripStartDate, tripEndDate);

export const updateTripMetadata = (tripId: string, patch: writes.TripMetadataPatch): Promise<void> =>
  writes.updateTripMetadata(getSupabase(), tripId, patch);

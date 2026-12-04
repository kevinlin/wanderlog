import {
  deleteJournalEntry,
  deleteMedia,
  type JournalEntryInput,
  type MediaMove,
  moveMedia,
  updateJournalEntry,
  updateMediaCaption,
} from '@/services/supabaseService';
import type { JournalEntry, JournalMedia, TripData } from '@/types/trip';
import { useTripCacheMutation } from './useTripCacheMutation';

// An absent key and one holding undefined are the same here: the mappers leave a
// null column absent and the patches clear a field by setting it undefined.
const deepEqual = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) {
    return true;
  }
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) {
    return false;
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) {
    if (!deepEqual(left[key], right[key])) {
      return false;
    }
  }
  return true;
};

// For each field the patch changed, takes the previous value back, but only
// where current still holds what the patch wrote. A field a later write (or a
// visit tick) changed keeps its newer value, so one write failing never erases
// another's edit of the same record.
export function revertPatchedFields<T extends object>(current: T, previous: T, patched: T): T {
  const result = { ...current } as Record<string, unknown>;
  const cur = current as Record<string, unknown>;
  const prev = previous as Record<string, unknown>;
  const pat = patched as Record<string, unknown>;
  for (const key of new Set([...Object.keys(prev), ...Object.keys(pat)])) {
    if (deepEqual(pat[key], prev[key]) || !deepEqual(cur[key], pat[key])) {
      continue;
    }
    if (prev[key] === undefined) {
      delete result[key];
    } else {
      result[key] = prev[key];
    }
  }
  return result as T;
}

// Reverts the one record (by id) in a list. A record the patch removed is put
// back where it was; one a later write removed, or that the patch never removed
// and is gone now, stays gone.
function revertRecord<T extends object>(list: T[], previousList: T[], patchedList: T[], idOf: (record: T) => string, id: string): T[] {
  const previousIndex = previousList.findIndex((record) => idOf(record) === id);
  if (previousIndex < 0) {
    return list;
  }
  const previous = previousList[previousIndex];
  const patched = patchedList.find((record) => idOf(record) === id);
  const currentIndex = list.findIndex((record) => idOf(record) === id);
  if (currentIndex < 0) {
    if (patched) {
      return list;
    }
    const restored = [...list];
    restored.splice(Math.min(previousIndex, restored.length), 0, previous);
    return restored;
  }
  if (!patched) {
    return list;
  }
  return list.map((record, index) => (index === currentIndex ? revertPatchedFields(record, previous, patched) : record));
}

const revertEntry = (next: TripData, previous: TripData, patched: TripData, entryId: string) => {
  next.journal_entries = revertRecord(
    next.journal_entries ?? [],
    previous.journal_entries ?? [],
    patched.journal_entries ?? [],
    (entry) => entry.entry_id,
    entryId
  );
};

const revertMedia = (next: TripData, previous: TripData, patched: TripData, mediaId: string) => {
  next.journal_media = revertRecord(
    next.journal_media ?? [],
    previous.journal_media ?? [],
    patched.journal_media ?? [],
    (item) => item.media_id,
    mediaId
  );
};

interface JournalWrite<TVars> {
  errorMessage: string;
  mutationFn: (vars: TVars) => Promise<void>;
  patch: (trip: TripData, vars: TVars) => TripData;
  // Reverts, on a clone of the current cache, the records the patch touched.
  revert: (next: TripData, previous: TripData, patched: TripData, vars: TVars) => void;
}

// Every journal write shares this configuration.
//
// networkMode 'always' and no mutation key: the same reasons as the todo writes
// (useTodoMutations). A paused write would be persisted and could not run again
// after a reload, so an offline attempt runs, fails, rolls back and offers a
// retry; a Retry tapped offline does the same.
//
// scope: writes to one trip run in order. A write already queued behind another
// when the connection drops runs when its turn comes, fails and rolls back.
//
// rollback: reverts only the fields this write's patch changed, so a caption
// that fails after a queued move of the same item keeps the move.
function useJournalWrite<TVars>(tripId: string, { errorMessage, mutationFn, patch, revert }: JournalWrite<TVars>) {
  return useTripCacheMutation<TVars>({
    tripId,
    networkMode: 'always',
    scope: { id: `journal:${tripId}` },
    mutationFn,
    patch,
    errorMessage,
    rollback: (current, previous, vars) => {
      const patched = patch(structuredClone(previous), vars);
      const next = structuredClone(current);
      revert(next, previous, patched, vars);
      return next;
    },
  });
}

const toPlace = (input: JournalEntryInput): JournalEntry['place'] => {
  if (input.placeName === undefined && input.lat === undefined && input.lng === undefined) {
    return;
  }
  return {
    ...(input.placeName === undefined ? {} : { name: input.placeName }),
    ...(input.lat === undefined ? {} : { lat: input.lat }),
    ...(input.lng === undefined ? {} : { lng: input.lng }),
  };
};

// The form writes densely, so a field it leaves out clears. created_at and
// source are not part of the form.
const applyEntryInput = (entry: JournalEntry, input: JournalEntryInput): JournalEntry => ({
  ...entry,
  title: input.title,
  date: input.date,
  time: input.time,
  duration_minutes: input.durationMinutes,
  note: input.note,
  place: toPlace(input),
  stop_id: input.stopId,
});

interface UpdateJournalEntryVariables {
  entryId: string;
  input: JournalEntryInput;
}

export function useUpdateJournalEntry(tripId: string) {
  return useJournalWrite(tripId, {
    mutationFn: ({ entryId, input }: UpdateJournalEntryVariables) => updateJournalEntry(entryId, input),
    patch: (trip, { entryId, input }) => {
      trip.journal_entries = (trip.journal_entries ?? []).map((entry) =>
        entry.entry_id === entryId ? applyEntryInput(entry, input) : entry
      );
      return trip;
    },
    revert: (next, previous, patched, { entryId }) => revertEntry(next, previous, patched, entryId),
    errorMessage: 'Could not save the entry',
  });
}

export function useDeleteJournalEntry(tripId: string) {
  return useJournalWrite(tripId, {
    mutationFn: ({ entryId }: { entryId: string }) => deleteJournalEntry(entryId),
    // The foreign key sets entry_id null on the entry's media, so the cache does too.
    patch: (trip, { entryId }) => {
      trip.journal_entries = (trip.journal_entries ?? []).filter((entry) => entry.entry_id !== entryId);
      trip.journal_media = (trip.journal_media ?? []).map((item) => (item.entry_id === entryId ? { ...item, entry_id: undefined } : item));
      return trip;
    },
    revert: (next, previous, patched, { entryId }) => {
      revertEntry(next, previous, patched, entryId);
      for (const item of previous.journal_media ?? []) {
        if (item.entry_id === entryId) {
          revertMedia(next, previous, patched, item.media_id);
        }
      }
    },
    errorMessage: 'Could not delete the entry',
  });
}

const patchMedia = (trip: TripData, mediaId: string, change: (item: JournalMedia) => JournalMedia): TripData => {
  trip.journal_media = (trip.journal_media ?? []).map((item) => (item.media_id === mediaId ? change(item) : item));
  return trip;
};

export function useUpdateMediaCaption(tripId: string) {
  return useJournalWrite(tripId, {
    mutationFn: ({ mediaId, caption }: { mediaId: string; caption?: string }) => updateMediaCaption(mediaId, caption),
    patch: (trip, { mediaId, caption }) => patchMedia(trip, mediaId, (item) => ({ ...item, caption })),
    revert: (next, previous, patched, { mediaId }) => revertMedia(next, previous, patched, mediaId),
    errorMessage: 'Could not save the caption',
  });
}

export function useMoveMedia(tripId: string) {
  return useJournalWrite(tripId, {
    mutationFn: ({ mediaId, move }: { mediaId: string; move: MediaMove }) => moveMedia(mediaId, move),
    patch: (trip, { mediaId, move }) =>
      patchMedia(trip, mediaId, (item) => ({
        ...item,
        entry_id: move.entryId,
        activity_id: move.activityId,
        waypoint_id: move.waypointId,
        date: move.takenOn,
        stop_id: undefined,
      })),
    revert: (next, previous, patched, { mediaId }) => revertMedia(next, previous, patched, mediaId),
    errorMessage: 'Could not move the photo',
  });
}

export function useDeleteMedia(tripId: string) {
  return useJournalWrite(tripId, {
    // deleteMedia removes the files after the row and never throws for them, so a
    // failed file removal is not a failed write and nothing rolls back.
    mutationFn: ({ media }: { media: JournalMedia }) => deleteMedia(media),
    patch: (trip, { media }) => {
      trip.journal_media = (trip.journal_media ?? []).filter((item) => item.media_id !== media.media_id);
      return trip;
    },
    revert: (next, previous, patched, { media }) => revertMedia(next, previous, patched, media.media_id),
    errorMessage: 'Could not delete the photo',
  });
}

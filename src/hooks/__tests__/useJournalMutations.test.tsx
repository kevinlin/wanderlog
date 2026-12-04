import { dehydrate, onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  updateJournalEntry: vi.fn(),
  deleteJournalEntry: vi.fn(),
  updateMediaCaption: vi.fn(),
  moveMedia: vi.fn(),
  deleteMedia: vi.fn(),
  storageRemove: vi.fn(),
  rowDelete: vi.fn(),
}));

vi.mock('@/services/supabaseService', () => ({
  updateJournalEntry: (...args: unknown[]) => mocks.updateJournalEntry(...args),
  deleteJournalEntry: (...args: unknown[]) => mocks.deleteJournalEntry(...args),
  updateMediaCaption: (...args: unknown[]) => mocks.updateMediaCaption(...args),
  moveMedia: (...args: unknown[]) => mocks.moveMedia(...args),
  deleteMedia: (...args: unknown[]) => mocks.deleteMedia(...args),
}));

// Only the "file removal failure" test reaches the real service, through this fake.
vi.mock('@/config/supabase', () => ({
  getSupabase: () => ({
    from: () => ({ delete: () => ({ eq: mocks.rowDelete }) }),
    storage: { from: () => ({ remove: mocks.storageRemove }) },
  }),
}));

import { ToastProvider } from '@/components/Layout/Toast';
import { shouldPersistMutation } from '@/lib/mutationDefaults';
import { tripKeys } from '@/lib/queryClient';
import type { JournalEntry, JournalMedia, TripData } from '@/types/trip';
import {
  revertPatchedFields,
  useDeleteJournalEntry,
  useDeleteMedia,
  useMoveMedia,
  useUpdateJournalEntry,
  useUpdateMediaCaption,
} from '../useJournalMutations';

const entry = (id: string, extra: Partial<JournalEntry> = {}): JournalEntry => ({
  entry_id: id,
  date: '2026-12-12',
  title: `Entry ${id}`,
  created_at: '2026-12-12T10:00:00Z',
  ...extra,
});

const media = (id: string, extra: Partial<JournalMedia> = {}): JournalMedia => ({
  media_id: id,
  date: '2026-12-12',
  kind: 'photo',
  path: `t1/${id}/original.heic`,
  display_path: `t1/${id}/display.jpg`,
  mime_type: 'image/heic',
  created_at: '2026-12-12T10:00:00Z',
  ...extra,
});

const seedTrip: TripData = {
  trip_id: 't1',
  trip_name: 'Trip',
  timezone: 'Asia/Shanghai',
  stops: [
    {
      stop_id: 's1',
      name: 'Chongqing',
      date: { from: '2026-12-11', to: '2026-12-15' },
      duration_days: 4,
      location: { lat: 29.5, lng: 106.5 },
      activities: [{ activity_id: 'act-1', activity_name: 'Hongyadong', status: { done: false } }],
    },
  ],
  journal_entries: [
    entry('e1', {
      title: 'Drone show',
      time: '20:15',
      duration_minutes: 40,
      note: 'Over the river',
      stop_id: 's1',
      source: 'Hermes',
      place: { name: 'Hongyadong', lat: 29.56, lng: 106.57 },
    }),
    entry('e2'),
  ],
  journal_media: [
    media('m1', { entry_id: 'e1', caption: 'Lanterns' }),
    media('m2', { entry_id: 'e1' }),
    media('m3', { stop_id: 's1' }),
    media('m4', { entry_id: 'e2', kind: 'video', preview_path: 't1/m4/preview.mp4' }),
  ],
};

const tripWithoutJournal = (): TripData => {
  const { journal_entries: _entries, journal_media: _media, ...rest } = seedTrip;
  return rest;
};

const setup = (trip: TripData = seedTrip) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  client.setQueryData(tripKeys.detail('t1'), structuredClone(trip));
  client.setQueryData(tripKeys.all, []);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
  const { result } = renderHook(
    () => ({
      updateEntry: useUpdateJournalEntry('t1'),
      deleteEntry: useDeleteJournalEntry('t1'),
      caption: useUpdateMediaCaption('t1'),
      move: useMoveMedia('t1'),
      deleteMedia: useDeleteMedia('t1'),
    }),
    { wrapper }
  );
  return { client, result };
};

type Hooks = ReturnType<typeof setup>['result']['current'];

const cached = (client: QueryClient) => client.getQueryData<TripData>(tripKeys.detail('t1'));
const entryOf = (client: QueryClient, id: string) => cached(client)?.journal_entries?.find((item) => item.entry_id === id);
const mediaOf = (client: QueryClient, id: string) => cached(client)?.journal_media?.find((item) => item.media_id === id);
const entryIds = (client: QueryClient) => cached(client)?.journal_entries?.map((item) => item.entry_id);
const mediaIds = (client: QueryClient) => cached(client)?.journal_media?.map((item) => item.media_id);
const isInvalidated = (client: QueryClient) => client.getQueryState(tripKeys.detail('t1'))?.isInvalidated;
const pausedMutations = (client: QueryClient) =>
  client
    .getMutationCache()
    .getAll()
    .filter((mutation) => mutation.state.isPaused);
const never = () => new Promise<void>(() => undefined);
const settleQuietly = () => new Promise((resolve) => setTimeout(resolve, 20));

const deferred = () => {
  let resolve: () => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  onlineManager.setOnline(true);
});

describe('revertPatchedFields', () => {
  it('takes the previous value for a field the patch changed, where current still holds the patched value', () => {
    const previous = { a: 1, b: 'x' };
    const patched = { a: 2, b: 'x' };
    expect(revertPatchedFields({ a: 2, b: 'x' }, previous, patched)).toEqual({ a: 1, b: 'x' });
  });

  it('keeps the current value of a field a later write changed', () => {
    const previous = { a: 1, b: 'x' };
    const patched = { a: 2, b: 'x' };
    expect(revertPatchedFields({ a: 3, b: 'x' }, previous, patched)).toEqual({ a: 3, b: 'x' });
  });

  it('leaves fields the patch did not touch as they are now', () => {
    const previous = { a: 1, b: 'x' };
    const patched = { a: 2, b: 'x' };
    expect(revertPatchedFields({ a: 2, b: 'newer' }, previous, patched)).toEqual({ a: 1, b: 'newer' });
  });

  it('compares nested values deeply', () => {
    const previous = { place: { name: 'A', lat: 1 } };
    const patched = { place: { name: 'B', lat: 1 } };
    expect(revertPatchedFields({ place: { lat: 1, name: 'B' } }, previous, patched)).toEqual({ place: { name: 'A', lat: 1 } });
    expect(revertPatchedFields({ place: { name: 'C', lat: 1 } }, previous, patched)).toEqual({ place: { name: 'C', lat: 1 } });
  });

  it('removes a field the previous record did not have', () => {
    const previous: { a: number; caption?: string } = { a: 1 };
    const patched: { a: number; caption?: string } = { a: 1, caption: 'New' };
    const reverted = revertPatchedFields({ a: 1, caption: 'New' }, previous, patched);
    expect(reverted).toEqual({ a: 1 });
    expect('caption' in reverted).toBe(false);
  });

  it('restores a field the patch cleared', () => {
    const previous: { a: number; caption?: string } = { a: 1, caption: 'Old' };
    const patched: { a: number; caption?: string } = { a: 1, caption: undefined };
    expect(revertPatchedFields({ a: 1 }, previous, patched)).toEqual({ a: 1, caption: 'Old' });
  });

  it('does not mutate its inputs', () => {
    const current = { a: 2 };
    revertPatchedFields(current, { a: 1 }, { a: 2 });
    expect(current).toEqual({ a: 2 });
  });
});

describe('useUpdateJournalEntry', () => {
  it('optimistically replaces the entry from the form, clearing what the form left out and keeping created_at and source', async () => {
    mocks.updateJournalEntry.mockReturnValue(never());
    const { client, result } = setup();

    result.current.updateEntry.mutate({
      entryId: 'e1',
      input: { title: 'Drone show, take two', date: '2026-12-13', note: 'Better view', placeName: 'Raffles', lat: 29.57, lng: 106.58 },
    });

    await waitFor(() => expect(entryOf(client, 'e1')?.title).toBe('Drone show, take two'));
    expect(entryOf(client, 'e1')).toEqual({
      entry_id: 'e1',
      date: '2026-12-13',
      title: 'Drone show, take two',
      note: 'Better view',
      place: { name: 'Raffles', lat: 29.57, lng: 106.58 },
      source: 'Hermes',
      created_at: '2026-12-12T10:00:00Z',
    });
    expect(entryOf(client, 'e2')).toEqual(seedTrip.journal_entries?.[1]);
    expect(mocks.updateJournalEntry).toHaveBeenCalledWith('e1', expect.objectContaining({ title: 'Drone show, take two' }));
  });

  it('drops the place when the form clears name and coordinates', async () => {
    mocks.updateJournalEntry.mockReturnValue(never());
    const { client, result } = setup();

    result.current.updateEntry.mutate({ entryId: 'e1', input: { title: 'Drone show', date: '2026-12-12' } });

    await waitFor(() => expect(entryOf(client, 'e1')?.place).toBeUndefined());
  });

  it('rolls back the edit and offers a retry when the write fails', async () => {
    mocks.updateJournalEntry.mockRejectedValue(new Error('denied'));
    const { client, result } = setup();

    result.current.updateEntry.mutate({ entryId: 'e1', input: { title: 'Renamed', date: '2026-12-14' } });

    await waitFor(() => expect(result.current.updateEntry.isError).toBe(true));
    expect(entryOf(client, 'e1')).toEqual(seedTrip.journal_entries?.[0]);
    expect(await screen.findByText('Could not save the entry')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => expect(mocks.updateJournalEntry).toHaveBeenCalledTimes(2));
    expect(mocks.updateJournalEntry).toHaveBeenLastCalledWith('e1', expect.objectContaining({ title: 'Renamed' }));
  });
});

describe('useDeleteJournalEntry', () => {
  it('optimistically removes the entry and leaves its media in the cache without entry_id', async () => {
    mocks.deleteJournalEntry.mockReturnValue(never());
    const { client, result } = setup();

    result.current.deleteEntry.mutate({ entryId: 'e1' });

    await waitFor(() => expect(entryIds(client)).toEqual(['e2']));
    expect(mediaIds(client)).toEqual(['m1', 'm2', 'm3', 'm4']);
    expect(mediaOf(client, 'm1')?.entry_id).toBeUndefined();
    expect(mediaOf(client, 'm2')?.entry_id).toBeUndefined();
    expect(mediaOf(client, 'm1')?.caption).toBe('Lanterns');
    expect(mediaOf(client, 'm4')?.entry_id).toBe('e2');
    expect(mocks.deleteJournalEntry).toHaveBeenCalledWith('e1');
  });

  it('restores the entry in its place and its media parents, and offers a retry, when the delete fails', async () => {
    mocks.deleteJournalEntry.mockRejectedValue(new Error('denied'));
    const { client, result } = setup();

    result.current.deleteEntry.mutate({ entryId: 'e1' });

    await waitFor(() => expect(result.current.deleteEntry.isError).toBe(true));
    expect(cached(client)?.journal_entries).toEqual(seedTrip.journal_entries);
    expect(cached(client)?.journal_media).toEqual(seedTrip.journal_media);
    expect(await screen.findByText('Could not delete the entry')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('keeps a parent a later move gave the media while it restores the others', async () => {
    const pending = deferred();
    mocks.deleteJournalEntry.mockReturnValue(pending.promise);
    mocks.moveMedia.mockReturnValue(never());
    const { client, result } = setup();

    result.current.deleteEntry.mutate({ entryId: 'e1' });
    await waitFor(() => expect(entryIds(client)).toEqual(['e2']));
    result.current.move.mutate({ mediaId: 'm1', move: { entryId: 'e2', takenOn: '2026-12-12' } });
    await waitFor(() => expect(mediaOf(client, 'm1')?.entry_id).toBe('e2'));

    pending.reject(new Error('denied'));

    await waitFor(() => expect(entryIds(client)).toEqual(['e1', 'e2']));
    expect(mediaOf(client, 'm1')?.entry_id).toBe('e2');
    expect(mediaOf(client, 'm2')?.entry_id).toBe('e1');
  });
});

describe('useUpdateMediaCaption', () => {
  it('optimistically sets the caption and changes nothing else', async () => {
    mocks.updateMediaCaption.mockReturnValue(never());
    const { client, result } = setup();

    result.current.caption.mutate({ mediaId: 'm2', caption: 'River' });

    await waitFor(() => expect(mediaOf(client, 'm2')?.caption).toBe('River'));
    expect(mediaOf(client, 'm2')).toEqual({ ...seedTrip.journal_media?.[1], caption: 'River' });
    expect(mediaOf(client, 'm1')).toEqual(seedTrip.journal_media?.[0]);
    expect(mocks.updateMediaCaption).toHaveBeenCalledWith('m2', 'River');
  });

  it('clears the caption when none is given', async () => {
    mocks.updateMediaCaption.mockReturnValue(never());
    const { client, result } = setup();

    result.current.caption.mutate({ mediaId: 'm1' });

    await waitFor(() => expect(mediaOf(client, 'm1')?.caption).toBeUndefined());
    expect(mocks.updateMediaCaption).toHaveBeenCalledWith('m1', undefined);
  });

  it('rolls back the caption and offers a retry when the write fails', async () => {
    mocks.updateMediaCaption.mockRejectedValue(new Error('denied'));
    const { client, result } = setup();

    result.current.caption.mutate({ mediaId: 'm1', caption: 'Sunset' });

    await waitFor(() => expect(result.current.caption.isError).toBe(true));
    expect(mediaOf(client, 'm1')).toEqual(seedTrip.journal_media?.[0]);
    expect(await screen.findByText('Could not save the caption')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => expect(mocks.updateMediaCaption).toHaveBeenCalledTimes(2));
    expect(mocks.updateMediaCaption).toHaveBeenLastCalledWith('m1', 'Sunset');
  });

  it('keeps a visit tick that landed in the cache while the write was in flight', async () => {
    const pending = deferred();
    mocks.updateMediaCaption.mockReturnValue(pending.promise);
    const { client, result } = setup();

    result.current.caption.mutate({ mediaId: 'm1', caption: 'Sunset' });
    await waitFor(() => expect(mediaOf(client, 'm1')?.caption).toBe('Sunset'));
    client.setQueryData<TripData>(tripKeys.detail('t1'), (old) => {
      const next = structuredClone(old as TripData);
      next.stops[0].activities[0].status.done = true;
      return next;
    });

    pending.reject(new Error('denied'));

    await waitFor(() => expect(mediaOf(client, 'm1')?.caption).toBe('Lanterns'));
    expect(cached(client)?.stops[0].activities[0].status.done).toBe(true);
  });
});

describe('useMoveMedia', () => {
  it('optimistically sets the parent and the date, and clears the other parents and stop_id', async () => {
    mocks.moveMedia.mockReturnValue(never());
    const { client, result } = setup();

    result.current.move.mutate({ mediaId: 'm3', move: { activityId: 'act-1', takenOn: '2026-12-13' } });

    await waitFor(() => expect(mediaOf(client, 'm3')?.activity_id).toBe('act-1'));
    expect(mediaOf(client, 'm3')).toEqual({ ...seedTrip.journal_media?.[2], activity_id: 'act-1', date: '2026-12-13', stop_id: undefined });
    expect(mocks.moveMedia).toHaveBeenCalledWith('m3', { activityId: 'act-1', takenOn: '2026-12-13' });
  });

  it('moving off an entry clears entry_id', async () => {
    mocks.moveMedia.mockReturnValue(never());
    const { client, result } = setup();

    result.current.move.mutate({ mediaId: 'm1', move: { waypointId: 'wp-1', takenOn: '2026-12-12' } });

    await waitFor(() => expect(mediaOf(client, 'm1')?.waypoint_id).toBe('wp-1'));
    expect(mediaOf(client, 'm1')?.entry_id).toBeUndefined();
  });

  it('restores the previous parent, date and stop and offers a retry when the write fails on a foreign key', async () => {
    mocks.moveMedia.mockRejectedValue(new Error('insert or update on table "journal_media" violates foreign key constraint'));
    const { client, result } = setup();

    result.current.move.mutate({ mediaId: 'm1', move: { entryId: 'gone', takenOn: '2026-12-20' } });

    await waitFor(() => expect(result.current.move.isError).toBe(true));
    expect(mediaOf(client, 'm1')).toEqual(seedTrip.journal_media?.[0]);
    expect(mediaOf(client, 'm1')?.entry_id).toBe('e1');
    expect(await screen.findByText('Could not move the photo')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('restores the stop of a day photo when the move fails', async () => {
    mocks.moveMedia.mockRejectedValue(new Error('denied'));
    const { client, result } = setup();

    result.current.move.mutate({ mediaId: 'm3', move: { entryId: 'e1', takenOn: '2026-12-12' } });

    await waitFor(() => expect(result.current.move.isError).toBe(true));
    expect(mediaOf(client, 'm3')).toEqual(seedTrip.journal_media?.[2]);
  });
});

describe('useDeleteMedia', () => {
  it('optimistically removes the item', async () => {
    mocks.deleteMedia.mockReturnValue(never());
    const { client, result } = setup();
    const target = seedTrip.journal_media?.[3] as JournalMedia;

    result.current.deleteMedia.mutate({ media: target });

    await waitFor(() => expect(mediaIds(client)).toEqual(['m1', 'm2', 'm3']));
    expect(mocks.deleteMedia).toHaveBeenCalledWith(target);
  });

  it('restores the item in its place and offers a retry when the delete fails', async () => {
    mocks.deleteMedia.mockRejectedValue(new Error('denied'));
    const { client, result } = setup();

    result.current.deleteMedia.mutate({ media: seedTrip.journal_media?.[1] as JournalMedia });

    await waitFor(() => expect(result.current.deleteMedia.isError).toBe(true));
    expect(cached(client)?.journal_media).toEqual(seedTrip.journal_media);
    expect(await screen.findByText('Could not delete the photo')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('does not roll back when only the file removal fails', async () => {
    const actual = await vi.importActual<typeof import('@/services/supabaseService')>('@/services/supabaseService');
    mocks.deleteMedia.mockImplementation(actual.deleteMedia);
    mocks.rowDelete.mockResolvedValue({ error: null });
    mocks.storageRemove.mockRejectedValue(new Error('storage down'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { client, result } = setup();

    result.current.deleteMedia.mutate({ media: seedTrip.journal_media?.[3] as JournalMedia });

    await waitFor(() => expect(result.current.deleteMedia.isSuccess).toBe(true));
    expect(mocks.storageRemove).toHaveBeenCalledWith(['t1/m4/original.heic', 't1/m4/display.jpg', 't1/m4/preview.mp4']);
    expect(mediaIds(client)).toEqual(['m1', 'm2', 'm3']);
    expect(screen.queryByText('Could not delete the photo')).not.toBeInTheDocument();
    warn.mockRestore();
  });
});

describe('writes to the same record', () => {
  it('keeps a queued move of the item when a caption write ahead of it fails, and loses only the caption', async () => {
    const caption = deferred();
    mocks.updateMediaCaption.mockReturnValue(caption.promise);
    mocks.moveMedia.mockResolvedValue(undefined);
    const { client, result } = setup();

    result.current.caption.mutate({ mediaId: 'm1', caption: 'Sunset' });
    await waitFor(() => expect(mediaOf(client, 'm1')?.caption).toBe('Sunset'));
    result.current.move.mutate({ mediaId: 'm1', move: { activityId: 'act-1', takenOn: '2026-12-13' } });
    await waitFor(() => expect(mediaOf(client, 'm1')?.activity_id).toBe('act-1'));
    expect(mocks.moveMedia).not.toHaveBeenCalled();

    caption.reject(new Error('denied'));

    await waitFor(() => expect(mocks.moveMedia).toHaveBeenCalledWith('m1', { activityId: 'act-1', takenOn: '2026-12-13' }));
    expect(mediaOf(client, 'm1')).toEqual({
      ...seedTrip.journal_media?.[0],
      activity_id: 'act-1',
      entry_id: undefined,
      date: '2026-12-13',
      stop_id: undefined,
      caption: 'Lanterns',
    });
  });

  it('keeps a caption edit queued behind a failed move of the same item', async () => {
    const move = deferred();
    mocks.moveMedia.mockReturnValue(move.promise);
    mocks.updateMediaCaption.mockResolvedValue(undefined);
    const { client, result } = setup();

    result.current.move.mutate({ mediaId: 'm1', move: { activityId: 'act-1', takenOn: '2026-12-13' } });
    await waitFor(() => expect(mediaOf(client, 'm1')?.activity_id).toBe('act-1'));
    result.current.caption.mutate({ mediaId: 'm1', caption: 'Sunset' });
    await waitFor(() => expect(mediaOf(client, 'm1')?.caption).toBe('Sunset'));

    move.reject(new Error('denied'));

    await waitFor(() => expect(mocks.updateMediaCaption).toHaveBeenCalledWith('m1', 'Sunset'));
    expect(mediaOf(client, 'm1')).toEqual({ ...seedTrip.journal_media?.[0], caption: 'Sunset' });
  });

  it('keeps an entry edit queued behind a failed edit of the same entry when they changed different fields', async () => {
    const first = deferred();
    mocks.updateJournalEntry.mockReturnValueOnce(first.promise).mockResolvedValue(undefined);
    const { client, result } = setup();
    const base = { title: 'Drone show', date: '2026-12-12', time: '20:15', durationMinutes: 40, note: 'Over the river', stopId: 's1' };
    const place = { placeName: 'Hongyadong', lat: 29.56, lng: 106.57 };

    result.current.updateEntry.mutate({ entryId: 'e1', input: { ...base, ...place, title: 'First title' } });
    await waitFor(() => expect(entryOf(client, 'e1')?.title).toBe('First title'));
    result.current.updateEntry.mutate({ entryId: 'e1', input: { ...base, ...place, title: 'First title', note: 'New note' } });
    await waitFor(() => expect(entryOf(client, 'e1')?.note).toBe('New note'));

    first.reject(new Error('denied'));

    await waitFor(() => expect(mocks.updateJournalEntry).toHaveBeenCalledTimes(2));
    expect(entryOf(client, 'e1')?.title).toBe('Drone show');
    expect(entryOf(client, 'e1')?.note).toBe('New note');
  });
});

describe('invalidation on settle', () => {
  it('with two writes in one scope, the first settling does not invalidate the trip query and the second does', async () => {
    const first = deferred();
    const second = deferred();
    mocks.updateMediaCaption.mockReturnValueOnce(first.promise);
    mocks.moveMedia.mockReturnValueOnce(second.promise);
    const { client, result } = setup();

    result.current.caption.mutate({ mediaId: 'm1', caption: 'Sunset' });
    await waitFor(() => expect(mocks.updateMediaCaption).toHaveBeenCalledTimes(1));
    result.current.move.mutate({ mediaId: 'm2', move: { takenOn: '2026-12-13' } });
    await waitFor(() => expect(mediaOf(client, 'm2')?.date).toBe('2026-12-13'));

    first.resolve();
    await waitFor(() => expect(mocks.moveMedia).toHaveBeenCalledTimes(1));
    await settleQuietly();
    expect(isInvalidated(client)).toBe(false);

    second.resolve();

    await waitFor(() => expect(isInvalidated(client)).toBe(true));
  });

  it('a lone write invalidates the trip query and not the library list', async () => {
    mocks.updateMediaCaption.mockResolvedValue(undefined);
    const { client, result } = setup();

    result.current.caption.mutate({ mediaId: 'm1', caption: 'Sunset' });

    await waitFor(() => expect(isInvalidated(client)).toBe(true));
    expect(client.getQueryState(tripKeys.all)?.isInvalidated).toBe(false);
  });

  it('writes to another trip do not hold back the refetch', async () => {
    const mine = deferred();
    mocks.updateMediaCaption.mockReturnValueOnce(mine.promise);
    mocks.moveMedia.mockReturnValue(never());
    const { client, result } = setup();
    const other = renderHook(() => useMoveMedia('t2'), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>
          <ToastProvider>{children}</ToastProvider>
        </QueryClientProvider>
      ),
    });

    other.result.current.mutate({ mediaId: 'mx', move: { takenOn: '2026-12-13' } });
    await waitFor(() => expect(mocks.moveMedia).toHaveBeenCalledTimes(1));
    result.current.caption.mutate({ mediaId: 'm1', caption: 'Sunset' });
    await waitFor(() => expect(mocks.updateMediaCaption).toHaveBeenCalledTimes(1));

    mine.resolve();

    await waitFor(() => expect(isInvalidated(client)).toBe(true));
  });
});

const WRITES: Array<{
  name: string;
  mock: () => ReturnType<typeof vi.fn>;
  run: (hooks: Hooks) => void;
  failed: (hooks: Hooks) => boolean;
}> = [
  {
    name: 'updateEntry',
    mock: () => mocks.updateJournalEntry,
    run: (hooks) => hooks.updateEntry.mutate({ entryId: 'e1', input: { title: 'Renamed', date: '2026-12-14' } }),
    failed: (hooks) => hooks.updateEntry.isError,
  },
  {
    name: 'deleteEntry',
    mock: () => mocks.deleteJournalEntry,
    run: (hooks) => hooks.deleteEntry.mutate({ entryId: 'e1' }),
    failed: (hooks) => hooks.deleteEntry.isError,
  },
  {
    name: 'caption',
    mock: () => mocks.updateMediaCaption,
    run: (hooks) => hooks.caption.mutate({ mediaId: 'm1', caption: 'Sunset' }),
    failed: (hooks) => hooks.caption.isError,
  },
  {
    name: 'move',
    mock: () => mocks.moveMedia,
    run: (hooks) => hooks.move.mutate({ mediaId: 'm1', move: { activityId: 'act-1', takenOn: '2026-12-13' } }),
    failed: (hooks) => hooks.move.isError,
  },
  {
    name: 'deleteMedia',
    mock: () => mocks.deleteMedia,
    run: (hooks) => hooks.deleteMedia.mutate({ media: seedTrip.journal_media?.[0] as JournalMedia }),
    failed: (hooks) => hooks.deleteMedia.isError,
  },
];

describe('offline', () => {
  it.each(WRITES)('$name still calls its function, rolls back, and leaves nothing paused', async ({ mock, run, failed }) => {
    onlineManager.setOnline(false);
    mock().mockRejectedValue(new Error('Failed to fetch'));
    const { client, result } = setup();

    run(result.current);

    await waitFor(() => expect(failed(result.current)).toBe(true));
    expect(mock()).toHaveBeenCalledTimes(1);
    expect(cached(client)?.journal_entries).toEqual(seedTrip.journal_entries);
    expect(cached(client)?.journal_media).toEqual(seedTrip.journal_media);
    expect(pausedMutations(client)).toHaveLength(0);
    expect(
      client
        .getMutationCache()
        .getAll()
        .every((mutation) => mutation.state.status === 'error')
    ).toBe(true);
  });

  it('a Retry tapped offline runs, fails fast and rolls back', async () => {
    mocks.moveMedia.mockRejectedValue(new Error('denied'));
    const { client, result } = setup();

    result.current.move.mutate({ mediaId: 'm1', move: { activityId: 'act-1', takenOn: '2026-12-13' } });
    expect(await screen.findByText('Could not move the photo')).toBeInTheDocument();
    onlineManager.setOnline(false);
    mocks.moveMedia.mockRejectedValue(new Error('Failed to fetch'));

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => expect(mocks.moveMedia).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(mediaOf(client, 'm1')).toEqual(seedTrip.journal_media?.[0]));
    await waitFor(() => expect(result.current.move.isError).toBe(true));
    expect(pausedMutations(client)).toHaveLength(0);
  });

  it('runs two writes in one scope in order, and the first failing does not erase the second', async () => {
    onlineManager.setOnline(false);
    const first = deferred();
    mocks.updateMediaCaption.mockReturnValue(first.promise);
    mocks.moveMedia.mockResolvedValue(undefined);
    const { client, result } = setup();

    result.current.caption.mutate({ mediaId: 'm1', caption: 'Sunset' });
    await waitFor(() => expect(mocks.updateMediaCaption).toHaveBeenCalledTimes(1));
    result.current.move.mutate({ mediaId: 'm1', move: { activityId: 'act-1', takenOn: '2026-12-13' } });
    await waitFor(() => expect(mediaOf(client, 'm1')?.activity_id).toBe('act-1'));
    await settleQuietly();
    expect(mocks.moveMedia).not.toHaveBeenCalled();

    first.reject(new Error('Failed to fetch'));

    await waitFor(() => expect(mocks.moveMedia).toHaveBeenCalledTimes(1));
    expect(mocks.updateMediaCaption.mock.invocationCallOrder[0]).toBeLessThan(mocks.moveMedia.mock.invocationCallOrder[0]);
    expect(mediaOf(client, 'm1')).toMatchObject({ caption: 'Lanterns', activity_id: 'act-1', date: '2026-12-13' });
    await waitFor(() => expect(result.current.move.isSuccess).toBe(true));
    expect(pausedMutations(client)).toHaveLength(0);
  });

  it('a write waiting behind another when the connection drops runs after it, fails, rolls back, and leaves nothing paused', async () => {
    const first = deferred();
    mocks.updateMediaCaption.mockReturnValue(first.promise);
    mocks.moveMedia.mockRejectedValue(new Error('Failed to fetch'));
    const { client, result } = setup();

    result.current.caption.mutate({ mediaId: 'm1', caption: 'Sunset' });
    await waitFor(() => expect(mocks.updateMediaCaption).toHaveBeenCalledTimes(1));
    result.current.move.mutate({ mediaId: 'm2', move: { takenOn: '2026-12-13' } });
    await waitFor(() => expect(mediaOf(client, 'm2')?.date).toBe('2026-12-13'));

    onlineManager.setOnline(false);
    first.resolve();

    await waitFor(() => expect(mocks.moveMedia).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.move.isError).toBe(true));
    expect(mediaOf(client, 'm2')).toEqual(seedTrip.journal_media?.[1]);
    expect(mediaOf(client, 'm1')?.caption).toBe('Sunset');
    expect(pausedMutations(client)).toHaveLength(0);
    expect(
      client
        .getMutationCache()
        .getAll()
        .filter((mutation) => mutation.state.status === 'pending')
    ).toHaveLength(0);
  });

  it('shouldPersistMutation is false for a journal write waiting behind another', async () => {
    const first = deferred();
    mocks.updateMediaCaption.mockReturnValue(first.promise);
    mocks.moveMedia.mockResolvedValue(undefined);
    const { client, result } = setup();

    result.current.caption.mutate({ mediaId: 'm1', caption: 'Sunset' });
    await waitFor(() => expect(mocks.updateMediaCaption).toHaveBeenCalledTimes(1));
    result.current.move.mutate({ mediaId: 'm2', move: { takenOn: '2026-12-13' } });
    await waitFor(() => expect(pausedMutations(client)).toHaveLength(1));

    expect(dehydrate(client).mutations).toHaveLength(1);
    expect(dehydrate(client, { shouldDehydrateMutation: shouldPersistMutation }).mutations).toHaveLength(0);

    first.resolve();
    await waitFor(() => expect(result.current.move.isSuccess).toBe(true));
  });
});

describe('a cache with no journal arrays', () => {
  it.each(WRITES)('$name patches without throwing and rolls back without throwing', async ({ mock, run, failed }) => {
    mock().mockRejectedValue(new Error('denied'));
    const { client, result } = setup(tripWithoutJournal());

    expect(() => run(result.current)).not.toThrow();

    await waitFor(() => expect(failed(result.current)).toBe(true));
    expect(mock()).toHaveBeenCalledTimes(1);
    expect(cached(client)?.stops).toEqual(seedTrip.stops);
    expect(cached(client)?.journal_entries ?? []).toEqual([]);
    expect(cached(client)?.journal_media ?? []).toEqual([]);
  });
});

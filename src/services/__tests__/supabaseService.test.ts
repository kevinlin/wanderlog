import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockMaybeSingle = vi.fn();
const mockOrder = vi.fn();
const chain = {
  select: vi.fn(() => chain),
  eq: vi.fn(() => chain),
  order: mockOrder,
  maybeSingle: mockMaybeSingle,
};
const mockUpdateEq = vi.fn();
const mockUpdate = vi.fn(() => ({ eq: mockUpdateEq }));
// update().eq() is awaited directly by most writes and carries .select() for
// writeVisitFields, so the stub answers to both.
const updateResult = (value: { data?: unknown; error: { message: string } | null }) => ({
  select: () => Promise.resolve(value),
  // biome-ignore lint/suspicious/noThenProperty: deliberately thenable, mirroring supabase-js query builders
  then: (onFulfilled?: (v: unknown) => unknown, onRejected?: (r: unknown) => unknown) =>
    Promise.resolve(value).then(onFulfilled, onRejected),
});
const mockInsert = vi.fn();
const mockUpsert = vi.fn();
const mockDeleteEq = vi.fn();
const fromSpy = vi.fn(() => ({
  ...chain,
  update: mockUpdate,
  insert: mockInsert,
  upsert: mockUpsert,
  delete: vi.fn(() => ({ eq: mockDeleteEq })),
}));
const mockCreateSignedUrls = vi.fn();
const mockRemove = vi.fn();
const storageFrom = vi.fn(() => ({ createSignedUrls: mockCreateSignedUrls, remove: mockRemove }));
vi.mock('@/config/supabase', () => ({
  getSupabase: () => ({ from: fromSpy, storage: { from: storageFrom } }),
}));

const mockFetchJournalRows = vi.hoisted(() => vi.fn());
vi.mock('../journalRead', () => ({ fetchJournalRows: mockFetchJournalRows }));

import type { TripData } from '@/types/trip';
import {
  applyStopStructure,
  createActivity,
  createStop,
  createTodo,
  createWaypoint,
  deleteActivity,
  deleteJournalEntry,
  deleteMedia,
  deleteStop,
  deleteTodo,
  deleteTrip,
  deleteWaypoint,
  fetchTripById,
  fetchTripSummaries,
  importTrip,
  moveMedia,
  removeMediaFiles,
  reorderActivities,
  setTodoDone,
  signMediaPaths,
  updateActivity,
  updateJournalEntry,
  updateMediaCaption,
  updateStop,
  updateTodo,
  updateTripMetadata,
  updateWaypoint,
  upsertAccommodation,
  writeVisitFields,
} from '../supabaseService';

const importableTrip: TripData = {
  trip_id: 'fresh-uuid',
  trip_name: 'Imported',
  timezone: 'UTC',
  stops: [
    {
      stop_id: 's1',
      name: 'Stop 1',
      date: { from: '2027-01-01', to: '2027-01-02' },
      location: { lat: 1, lng: 2 },
      duration_days: 1,
      accommodation: { name: 'Hotel', address: '', check_in: '', check_out: '' },
      activities: [{ activity_id: 'a1', activity_name: 'Thing', status: { done: false } }],
      scenic_waypoints: [],
    },
  ],
};

describe('supabaseService reads', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetchJournalRows.mockResolvedValue({ entries: [], media: [] });
  });

  it('fetchTripById returns mapped TripData', async () => {
    mockMaybeSingle.mockResolvedValue({
      data: {
        id: '202512_NZ',
        name: 'NZ',
        description: null,
        destination: null,
        start_date: '2025-12-13',
        end_date: '2025-12-29',
        timezone: 'Pacific/Auckland',
        created_at: 'x',
        updated_at: 'x',
        stops: [],
      },
      error: null,
    });
    const trip = await fetchTripById('202512_NZ');
    expect(trip?.trip_name).toBe('NZ');
    expect(chain.select).toHaveBeenCalledWith(expect.stringContaining('scenic_waypoints(*)'));
  });

  it('fetchTripById returns null for a missing trip', async () => {
    mockMaybeSingle.mockResolvedValue({ data: null, error: null });
    expect(await fetchTripById('nope')).toBeNull();
  });

  it('fetchTripById throws on a supabase error', async () => {
    mockMaybeSingle.mockResolvedValue({ data: null, error: { message: 'boom' } });
    await expect(fetchTripById('202512_NZ')).rejects.toThrow('boom');
  });

  it('fetchTripSummaries maps rows to TripSummary', async () => {
    mockOrder.mockResolvedValue({
      data: [
        {
          id: 't1',
          name: 'Trip 1',
          description: 'Family holiday',
          destination: 'NZ',
          start_date: '2025-12-13',
          end_date: '2025-12-29',
          timezone: 'UTC',
          created_at: 'c',
          updated_at: 'u',
        },
      ],
      error: null,
    });
    const trips = await fetchTripSummaries();
    expect(trips[0]).toEqual({
      trip_id: 't1',
      trip_name: 'Trip 1',
      description: 'Family holiday',
      destination: 'NZ',
      start_date: '2025-12-13',
      end_date: '2025-12-29',
      timezone: 'UTC',
      created_at: 'c',
      updated_at: 'u',
    });
    expect(chain.select).toHaveBeenCalledWith(
      'id, name, description, destination, start_date, end_date, timezone, created_at, updated_at, todos(opens_on, is_done)'
    );
  });

  it('fetchTripSummaries maps the embedded todo windows', async () => {
    mockOrder.mockResolvedValue({
      data: [
        {
          id: 't1',
          name: 'Trip 1',
          description: null,
          destination: null,
          start_date: '2026-12-10',
          end_date: '2026-12-18',
          timezone: 'Asia/Shanghai',
          created_at: 'c',
          updated_at: 'u',
          todos: [
            { opens_on: null, is_done: false },
            { opens_on: '2026-12-02', is_done: true },
          ],
        },
      ],
      error: null,
    });
    const trips = await fetchTripSummaries();
    expect(trips[0].todos).toEqual([{ done: false }, { opens_on: '2026-12-02', done: true }]);
  });

  it('fetchTripById selects the todos alongside the trip tree and maps them', async () => {
    mockMaybeSingle.mockResolvedValue({
      data: {
        id: 't1',
        name: 'Chengdu',
        description: null,
        destination: null,
        start_date: '2026-12-10',
        end_date: '2026-12-18',
        timezone: 'Asia/Shanghai',
        created_at: 'x',
        updated_at: 'x',
        stops: [],
        todos: [
          {
            id: 'todo-1',
            trip_id: 't1',
            stop_id: null,
            activity_id: null,
            title: 'Book the train',
            notes: null,
            url: null,
            opens_on: '2026-12-01',
            due_on: null,
            is_done: false,
            created_at: 'x',
            updated_at: 'x',
          },
        ],
      },
      error: null,
    });
    const trip = await fetchTripById('t1');
    expect(chain.select).toHaveBeenCalledWith('*, stops(*, accommodations(*), activities(*), scenic_waypoints(*)), todos(*)');
    expect(trip?.todos).toEqual([{ todo_id: 'todo-1', title: 'Book the train', opens_on: '2026-12-01', done: false }]);
  });
});

describe('supabaseService writes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateEq.mockReturnValue(updateResult({ data: [{ id: 'row-1' }], error: null }));
  });

  it('writeVisitFields updates is_done by id on either table', async () => {
    await writeVisitFields('activities', 'act-1', { is_done: true });
    expect(mockUpdate).toHaveBeenCalledWith({ is_done: true });
    expect(mockUpdateEq).toHaveBeenCalledWith('id', 'act-1');

    await writeVisitFields('scenic_waypoints', 'wp-1', { is_done: false });
    expect(mockUpdate).toHaveBeenCalledWith({ is_done: false });
    expect(mockUpdateEq).toHaveBeenCalledWith('id', 'wp-1');
  });

  it('writeVisitFields writes only the keys it is given', async () => {
    await writeVisitFields('activities', 'act-1', { visited_at: '2026-07-15 14:32', visit_duration_minutes: 80 });
    expect(mockUpdate).toHaveBeenCalledWith({ visited_at: '2026-07-15 14:32', visit_duration_minutes: 80 });
  });

  it('writeVisitFields passes an explicit null through to clear a column', async () => {
    await writeVisitFields('activities', 'act-1', { is_done: false, visited_at: null });
    expect(mockUpdate).toHaveBeenCalledWith({ is_done: false, visited_at: null });
  });

  it('reorderActivities writes sequential sort_order for each id', async () => {
    await reorderActivities(['b', 'a', 'c']);
    expect(mockUpdate).toHaveBeenNthCalledWith(1, { sort_order: 0 });
    expect(mockUpdateEq).toHaveBeenNthCalledWith(1, 'id', 'b');
    expect(mockUpdateEq).toHaveBeenNthCalledWith(3, 'id', 'c');
  });

  it('writeVisitFields throws on error', async () => {
    mockUpdateEq.mockReturnValueOnce(updateResult({ error: { message: 'denied' } }));
    await expect(writeVisitFields('activities', 'act-1', { is_done: true })).rejects.toThrow('denied');
  });

  it('writeVisitFields throws when no row came back, rather than settling as a silent no-op', async () => {
    mockUpdateEq.mockReturnValueOnce(updateResult({ data: [], error: null }));
    await expect(writeVisitFields('activities', 'act-1', { is_done: true })).rejects.toThrow(/matched no row/);
  });
});

describe('supabaseService activity crud', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsert.mockResolvedValue({ error: null });
    mockUpdateEq.mockResolvedValue({ error: null });
    mockDeleteEq.mockResolvedValue({ error: null });
  });

  it('createActivity inserts with generated uuid, stop_id and sort_order', async () => {
    const id = await createActivity('stop-1', 5, { name: 'Kayaking', type: 'outdoor', lat: -45, lng: 168 });
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        id,
        stop_id: 'stop-1',
        sort_order: 5,
        name: 'Kayaking',
        type: 'outdoor',
        lat: -45,
        lng: 168,
        is_done: false,
      })
    );
  });

  it('createActivity throws on error', async () => {
    mockInsert.mockResolvedValueOnce({ error: { message: 'denied' } });
    await expect(createActivity('stop-1', 0, { name: 'Kayaking' })).rejects.toThrow('denied');
  });

  it('updateActivity patches the row by id, mapping undefined to null', async () => {
    await updateActivity('act-1', { name: 'Renamed', remarks: undefined });
    expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({ name: 'Renamed', remarks: null }));
    expect(mockUpdateEq).toHaveBeenCalledWith('id', 'act-1');
  });

  it('deleteActivity deletes by id', async () => {
    await deleteActivity('act-1');
    expect(mockDeleteEq).toHaveBeenCalledWith('id', 'act-1');
  });

  it('deleteActivity throws on error', async () => {
    mockDeleteEq.mockResolvedValueOnce({ error: { message: 'denied' } });
    await expect(deleteActivity('act-1')).rejects.toThrow('denied');
  });
});

describe('supabaseService waypoint crud', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsert.mockResolvedValue({ error: null });
    mockUpdateEq.mockResolvedValue({ error: null });
    mockDeleteEq.mockResolvedValue({ error: null });
  });

  it('createWaypoint inserts with generated uuid, stop_id and sort_order', async () => {
    const id = await createWaypoint('stop-1', 2, { name: 'Devils Punchbowl', lat: -42.94, lng: 171.56 });
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(fromSpy).toHaveBeenCalledWith('scenic_waypoints');
    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        id,
        stop_id: 'stop-1',
        sort_order: 2,
        name: 'Devils Punchbowl',
        lat: -42.94,
        lng: 171.56,
        is_done: false,
      })
    );
    expect(mockInsert.mock.calls[0][0]).not.toHaveProperty('type');
  });

  it('createWaypoint throws on error', async () => {
    mockInsert.mockResolvedValueOnce({ error: { message: 'denied' } });
    await expect(createWaypoint('stop-1', 0, { name: 'Falls' })).rejects.toThrow('denied');
  });

  it('updateWaypoint patches the row by id, mapping undefined to null', async () => {
    await updateWaypoint('wp-1', { name: 'Renamed Falls', remarks: undefined });
    expect(fromSpy).toHaveBeenCalledWith('scenic_waypoints');
    expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({ name: 'Renamed Falls', remarks: null }));
    expect(mockUpdateEq).toHaveBeenCalledWith('id', 'wp-1');
  });

  it('deleteWaypoint deletes by id', async () => {
    await deleteWaypoint('wp-1');
    expect(fromSpy).toHaveBeenCalledWith('scenic_waypoints');
    expect(mockDeleteEq).toHaveBeenCalledWith('id', 'wp-1');
  });

  it('deleteWaypoint throws on error', async () => {
    mockDeleteEq.mockResolvedValueOnce({ error: { message: 'denied' } });
    await expect(deleteWaypoint('wp-1')).rejects.toThrow('denied');
  });
});

describe('supabaseService accommodation + trip metadata', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpsert.mockResolvedValue({ error: null });
    mockUpdateEq.mockResolvedValue({ error: null });
  });

  it('upsertAccommodation writes a deterministic id and null-safe columns', async () => {
    await upsertAccommodation('queenstown', {
      name: 'Lakeview Motel',
      address: '1 Lake Rd',
      checkIn: '2025-12-13 15:00',
      lat: -45.03,
      lng: 168.66,
    });
    expect(fromSpy).toHaveBeenCalledWith('accommodations');
    expect(mockUpsert).toHaveBeenCalledWith(
      {
        id: 'queenstown_accommodation',
        stop_id: 'queenstown',
        name: 'Lakeview Motel',
        address: '1 Lake Rd',
        check_in: '2025-12-13 15:00',
        check_out: null,
        remarks: null,
        url: null,
        confirmation: null,
        lat: -45.03,
        lng: 168.66,
        google_place_id: null,
      },
      { onConflict: 'id' }
    );
  });

  it('upsertAccommodation throws on error', async () => {
    mockUpsert.mockResolvedValueOnce({ error: { message: 'denied' } });
    await expect(upsertAccommodation('s1', { name: 'X' })).rejects.toThrow('denied');
  });

  it('updateTripMetadata patches only the provided fields', async () => {
    await updateTripMetadata('t1', { name: 'Renamed', endDate: '2026-01-05' });
    expect(fromSpy).toHaveBeenCalledWith('trips');
    expect(mockUpdate).toHaveBeenCalledWith({ name: 'Renamed', end_date: '2026-01-05' });
    expect(mockUpdateEq).toHaveBeenCalledWith('id', 't1');
  });

  it('updateTripMetadata maps description and startDate columns', async () => {
    await updateTripMetadata('t1', { description: 'Family trip', startDate: '2026-01-01' });
    expect(mockUpdate).toHaveBeenCalledWith({ description: 'Family trip', start_date: '2026-01-01' });
  });

  it('updateTripMetadata throws on error', async () => {
    mockUpdateEq.mockResolvedValueOnce({ error: { message: 'denied' } });
    await expect(updateTripMetadata('t1', { name: 'X' })).rejects.toThrow('denied');
  });
});

describe('supabaseService stop crud + structure', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsert.mockResolvedValue({ error: null });
    mockUpdateEq.mockResolvedValue({ error: null });
    mockDeleteEq.mockResolvedValue({ error: null });
  });

  it('createStop inserts with generated uuid, trip_id and sort_order', async () => {
    const id = await createStop('t1', 3, { name: 'Fairlie', lat: -44.1, lng: 170.8, dateFrom: '2026-01-01', dateTo: '2026-01-02' });
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(fromSpy).toHaveBeenCalledWith('stops');
    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        id,
        trip_id: 't1',
        sort_order: 3,
        name: 'Fairlie',
        lat: -44.1,
        lng: 170.8,
        date_from: '2026-01-01',
        date_to: '2026-01-02',
        duration_days: 1,
      })
    );
  });

  it('createStop throws on error', async () => {
    mockInsert.mockResolvedValueOnce({ error: { message: 'denied' } });
    await expect(createStop('t1', 0, { name: 'X', lat: 0, lng: 0, dateFrom: '2026-01-01', dateTo: '2026-01-02' })).rejects.toThrow(
      'denied'
    );
  });

  it('updateStop patches only the provided fields, mapping to columns', async () => {
    await updateStop('s1', { name: 'Renamed', dateTo: '2026-01-05' });
    expect(mockUpdate).toHaveBeenCalledWith({ name: 'Renamed', date_to: '2026-01-05' });
    expect(mockUpdateEq).toHaveBeenCalledWith('id', 's1');
  });

  it('deleteStop deletes by id', async () => {
    await deleteStop('s1');
    expect(fromSpy).toHaveBeenCalledWith('stops');
    expect(mockDeleteEq).toHaveBeenCalledWith('id', 's1');
  });

  it('applyStopStructure updates each stop row then the trip date span', async () => {
    await applyStopStructure(
      't1',
      [
        { id: 'b', sort_order: 0, date_from: '2025-12-13', date_to: '2025-12-15' },
        { id: 'a', sort_order: 1, date_from: '2025-12-15', date_to: '2025-12-18' },
      ],
      '2025-12-13',
      '2025-12-18'
    );
    expect(mockUpdate).toHaveBeenCalledWith({ sort_order: 0, date_from: '2025-12-13', date_to: '2025-12-15', duration_days: 2 });
    expect(mockUpdate).toHaveBeenCalledWith({ sort_order: 1, date_from: '2025-12-15', date_to: '2025-12-18', duration_days: 3 });
    expect(mockUpdate).toHaveBeenCalledWith({ start_date: '2025-12-13', end_date: '2025-12-18' });
    expect(mockUpdateEq).toHaveBeenCalledWith('id', 't1');
  });

  it('applyStopStructure throws when a row update fails', async () => {
    mockUpdateEq.mockResolvedValueOnce({ error: { message: 'denied' } });
    await expect(
      applyStopStructure('t1', [{ id: 'a', sort_order: 0, date_from: '2025-12-13', date_to: '2025-12-15' }], '2025-12-13', '2025-12-15')
    ).rejects.toThrow('denied');
  });
});

describe('supabaseService todo crud', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsert.mockResolvedValue({ error: null });
    mockUpdateEq.mockResolvedValue({ error: null });
    mockDeleteEq.mockResolvedValue({ error: null });
  });

  it('createTodo inserts under the given id and trip id', async () => {
    await createTodo('trip-1', 'todo-1', { title: 'Book the train', dueOn: '2026-12-10', stopId: 'chongqing' });
    expect(fromSpy).toHaveBeenCalledWith('todos');
    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'todo-1',
        trip_id: 'trip-1',
        title: 'Book the train',
        due_on: '2026-12-10',
        stop_id: 'chongqing',
        opens_on: null,
        is_done: false,
      })
    );
  });

  it('createTodo throws on error', async () => {
    mockInsert.mockResolvedValueOnce({ error: { message: 'denied' } });
    await expect(createTodo('trip-1', 'todo-1', { title: 'X' })).rejects.toThrow('denied');
  });

  it('updateTodo patches the row by id, mapping undefined to null', async () => {
    await updateTodo('todo-1', { title: 'Renamed', notes: undefined });
    expect(fromSpy).toHaveBeenCalledWith('todos');
    expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({ title: 'Renamed', notes: null, due_on: null }));
    expect(mockUpdateEq).toHaveBeenCalledWith('id', 'todo-1');
  });

  it('setTodoDone writes only is_done, by id', async () => {
    await setTodoDone('todo-1', true);
    expect(fromSpy).toHaveBeenCalledWith('todos');
    expect(mockUpdate).toHaveBeenCalledWith({ is_done: true });
    expect(mockUpdateEq).toHaveBeenCalledWith('id', 'todo-1');
  });

  it('deleteTodo deletes by id', async () => {
    await deleteTodo('todo-1');
    expect(fromSpy).toHaveBeenCalledWith('todos');
    expect(mockDeleteEq).toHaveBeenCalledWith('id', 'todo-1');
  });

  it('deleteTodo throws on error', async () => {
    mockDeleteEq.mockResolvedValueOnce({ error: { message: 'denied' } });
    await expect(deleteTodo('todo-1')).rejects.toThrow('denied');
  });
});

const photoRow = (id: string) => ({
  id,
  path: `t1/${id}/original.heic`,
  display_path: `t1/${id}/display.jpg`,
  preview_path: null,
});
const videoRow = (id: string) => ({ ...photoRow(id), path: `t1/${id}/original.mov`, preview_path: `t1/${id}/preview.mp4` });

describe('supabaseService trip delete', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDeleteEq.mockResolvedValue({ error: null });
    mockRemove.mockResolvedValue({ data: [], error: null });
    mockFetchJournalRows.mockResolvedValue({ entries: [], media: [] });
  });

  it('deleteTrip deletes by id', async () => {
    await deleteTrip('t1');
    expect(mockDeleteEq).toHaveBeenCalledWith('id', 't1');
  });

  it('deleteTrip reads the media rows, deletes the trip row, then removes the files', async () => {
    mockFetchJournalRows.mockResolvedValue({ entries: [], media: [photoRow('m1'), videoRow('m2')] });

    await deleteTrip('t1');

    expect(mockFetchJournalRows).toHaveBeenCalledWith(expect.anything(), 't1');
    expect(mockRemove).toHaveBeenCalledWith([
      't1/m1/original.heic',
      't1/m1/display.jpg',
      't1/m2/original.mov',
      't1/m2/display.jpg',
      't1/m2/preview.mp4',
    ]);
    expect(mockFetchJournalRows.mock.invocationCallOrder[0]).toBeLessThan(mockDeleteEq.mock.invocationCallOrder[0]);
    expect(mockDeleteEq.mock.invocationCallOrder[0]).toBeLessThan(mockRemove.mock.invocationCallOrder[0]);
  });

  it('deleteTrip with no media removes no files', async () => {
    await deleteTrip('t1');
    expect(mockRemove).not.toHaveBeenCalled();
  });

  it('deleteTrip throws and removes nothing when the row delete fails', async () => {
    mockFetchJournalRows.mockResolvedValue({ entries: [], media: [photoRow('m1')] });
    mockDeleteEq.mockResolvedValueOnce({ error: { message: 'denied' } });

    await expect(deleteTrip('t1')).rejects.toThrow('denied');

    expect(mockRemove).not.toHaveBeenCalled();
  });

  it('deleteTrip deletes nothing when the media rows cannot be read', async () => {
    mockFetchJournalRows.mockRejectedValue(new Error('read failed'));

    await expect(deleteTrip('t1')).rejects.toThrow('read failed');

    expect(mockDeleteEq).not.toHaveBeenCalled();
    expect(mockRemove).not.toHaveBeenCalled();
  });

  it('deleteTrip still resolves when the file removal fails after the row is gone', async () => {
    mockFetchJournalRows.mockResolvedValue({ entries: [], media: [photoRow('m1')] });
    mockRemove.mockRejectedValue(new Error('storage down'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(deleteTrip('t1')).resolves.toBeUndefined();

    warn.mockRestore();
  });
});

describe('supabaseService journal writes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateEq.mockResolvedValue({ error: null });
    mockDeleteEq.mockResolvedValue({ error: null });
    mockRemove.mockResolvedValue({ data: [], error: null });
  });

  it('updateJournalEntry updates journal_entries by id with the dense row', async () => {
    await updateJournalEntry('e1', { title: 'Drone show', date: '2026-12-12' });
    expect(fromSpy).toHaveBeenCalledWith('journal_entries');
    expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({ title: 'Drone show', occurred_on: '2026-12-12', note: null }));
    expect(mockUpdateEq).toHaveBeenCalledWith('id', 'e1');
  });

  it('deleteJournalEntry deletes from journal_entries by id', async () => {
    await deleteJournalEntry('e1');
    expect(fromSpy).toHaveBeenCalledWith('journal_entries');
    expect(mockDeleteEq).toHaveBeenCalledWith('id', 'e1');
  });

  it('updateMediaCaption updates journal_media by id', async () => {
    await updateMediaCaption('m1', 'Lanterns');
    expect(fromSpy).toHaveBeenCalledWith('journal_media');
    expect(mockUpdate).toHaveBeenCalledWith({ caption: 'Lanterns' });
    expect(mockUpdateEq).toHaveBeenCalledWith('id', 'm1');
  });

  it('moveMedia writes the parents, the date and a null stop', async () => {
    await moveMedia('m1', { activityId: 'a1', takenOn: '2026-12-12' });
    expect(mockUpdate).toHaveBeenCalledWith({
      entry_id: null,
      activity_id: 'a1',
      waypoint_id: null,
      taken_on: '2026-12-12',
      stop_id: null,
    });
    expect(mockUpdateEq).toHaveBeenCalledWith('id', 'm1');
  });

  it('deleteMedia deletes the row before it removes exactly the two canonical paths of a photo', async () => {
    await deleteMedia({ media_id: 'm1', path: 't1/m1/original.heic', display_path: 't1/m1/display.jpg' });

    expect(fromSpy).toHaveBeenCalledWith('journal_media');
    expect(mockDeleteEq).toHaveBeenCalledWith('id', 'm1');
    expect(storageFrom).toHaveBeenCalledWith('journal');
    expect(mockRemove).toHaveBeenCalledTimes(1);
    expect(mockRemove).toHaveBeenCalledWith(['t1/m1/original.heic', 't1/m1/display.jpg']);
    expect(mockDeleteEq.mock.invocationCallOrder[0]).toBeLessThan(mockRemove.mock.invocationCallOrder[0]);
  });

  it('deleteMedia removes the three canonical paths of a video', async () => {
    await deleteMedia({
      media_id: 'm2',
      path: 't1/m2/original.mov',
      display_path: 't1/m2/display.jpg',
      preview_path: 't1/m2/preview.mp4',
    });
    expect(mockRemove).toHaveBeenCalledWith(['t1/m2/original.mov', 't1/m2/display.jpg', 't1/m2/preview.mp4']);
  });

  it('deleteMedia throws and removes no file when the row delete fails', async () => {
    mockDeleteEq.mockResolvedValueOnce({ error: { message: 'denied' } });

    await expect(deleteMedia({ media_id: 'm1', path: 't1/m1/original.heic', display_path: 't1/m1/display.jpg' })).rejects.toThrow('denied');

    expect(mockRemove).not.toHaveBeenCalled();
  });

  it('deleteMedia still resolves when remove rejects', async () => {
    mockRemove.mockRejectedValue(new Error('storage down'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(deleteMedia({ media_id: 'm1', path: 't1/m1/original.heic', display_path: 't1/m1/display.jpg' })).resolves.toBeUndefined();

    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('supabaseService removeMediaFiles', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRemove.mockResolvedValue({ data: [], error: null });
  });

  it('removes in chunks of 100', async () => {
    const paths = Array.from({ length: 250 }, (_, index) => `t1/m${index}/original.jpg`);

    await removeMediaFiles(paths);

    expect(mockRemove.mock.calls.map(([chunk]) => chunk.length)).toEqual([100, 100, 50]);
    expect(mockRemove.mock.calls.flatMap(([chunk]) => chunk)).toEqual(paths);
  });

  it('does nothing for no paths', async () => {
    await removeMediaFiles([]);
    expect(mockRemove).not.toHaveBeenCalled();
  });

  it('warns and resolves when storage reports an error, then carries on with the next chunk', async () => {
    mockRemove.mockResolvedValueOnce({ data: null, error: { message: 'nope' } });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const paths = Array.from({ length: 101 }, (_, index) => `p${index}`);

    await expect(removeMediaFiles(paths)).resolves.toBeUndefined();

    expect(warn).toHaveBeenCalledTimes(1);
    expect(mockRemove).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it('warns and resolves when remove rejects', async () => {
    mockRemove.mockRejectedValue(new Error('offline'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(removeMediaFiles(['p1'])).resolves.toBeUndefined();

    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('supabaseService importTrip', () => {
  beforeEach(() => vi.clearAllMocks());

  it('importTrip inserts the full bundle in FK order', async () => {
    mockInsert.mockResolvedValue({ error: null });
    const tripId = await importTrip(importableTrip);
    expect(tripId).toBe(importableTrip.trip_id);
    const tables = fromSpy.mock.calls.map(([table]) => table);
    expect(tables).toEqual(['trips', 'stops', 'accommodations', 'activities']);
    // scenic_waypoints empty → no insert call for it
  });

  it('importTrip deletes the trip row and rethrows when a child insert fails', async () => {
    mockInsert
      .mockResolvedValueOnce({ error: null }) // trips
      .mockResolvedValueOnce({ error: { message: 'stops boom' } }); // stops
    mockDeleteEq.mockResolvedValue({ error: null });
    await expect(importTrip(importableTrip)).rejects.toThrow('stops boom');
    expect(mockDeleteEq).toHaveBeenCalledWith('id', importableTrip.trip_id);
  });
});

const treeRow = {
  id: 't1',
  name: 'China',
  description: null,
  destination: null,
  start_date: '2026-12-11',
  end_date: '2026-12-20',
  timezone: 'Asia/Shanghai',
  created_at: 'x',
  updated_at: 'x',
  stops: [],
};

describe('fetchTripById journal merge', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetchJournalRows.mockResolvedValue({ entries: [], media: [] });
  });

  it('merges the mapped journal rows into TripData', async () => {
    mockMaybeSingle.mockResolvedValue({ data: treeRow, error: null });
    mockFetchJournalRows.mockResolvedValue({
      entries: [
        {
          id: 'e1',
          trip_id: 't1',
          stop_id: null,
          occurred_on: '2026-12-12',
          occurred_time: '09:00',
          duration_minutes: null,
          title: 'Breakfast',
          note: null,
          place_name: null,
          lat: null,
          lng: null,
          source: 'hermes',
          created_at: 'c',
          updated_at: 'u',
        },
      ],
      media: [
        {
          id: 'm1',
          trip_id: 't1',
          taken_on: '2026-12-12',
          entry_id: 'e1',
          activity_id: null,
          waypoint_id: null,
          stop_id: null,
          kind: 'photo',
          path: 't1/m1/original.jpg',
          display_path: 't1/m1/display.jpg',
          preview_path: null,
          mime_type: 'image/jpeg',
          bytes: null,
          width: null,
          height: null,
          duration_seconds: null,
          taken_at: null,
          caption: null,
          lat: null,
          lng: null,
          source: null,
          created_at: 'c',
          updated_at: 'u',
        },
      ],
    });

    const trip = await fetchTripById('t1');

    expect(mockFetchJournalRows).toHaveBeenCalledWith(expect.anything(), 't1');
    expect(trip?.trip_name).toBe('China');
    expect(trip?.journal_entries).toEqual([
      { entry_id: 'e1', date: '2026-12-12', time: '09:00', title: 'Breakfast', source: 'hermes', created_at: 'c' },
    ]);
    expect(trip?.journal_media).toEqual([
      {
        media_id: 'm1',
        date: '2026-12-12',
        entry_id: 'e1',
        kind: 'photo',
        path: 't1/m1/original.jpg',
        display_path: 't1/m1/display.jpg',
        mime_type: 'image/jpeg',
        created_at: 'c',
      },
    ]);
  });

  it('carries empty arrays for a trip with no journal, not undefined', async () => {
    mockMaybeSingle.mockResolvedValue({ data: treeRow, error: null });
    const trip = await fetchTripById('t1');
    expect(trip?.journal_entries).toEqual([]);
    expect(trip?.journal_media).toEqual([]);
  });

  it('still returns null for a missing trip', async () => {
    mockMaybeSingle.mockResolvedValue({ data: null, error: null });
    expect(await fetchTripById('nope')).toBeNull();
  });

  it('rejects when the journal read fails', async () => {
    mockMaybeSingle.mockResolvedValue({ data: treeRow, error: null });
    mockFetchJournalRows.mockRejectedValue(new Error('journal_media page failed'));
    await expect(fetchTripById('t1')).rejects.toThrow('journal_media page failed');
  });

  it('starts the journal read without waiting for the tree read', async () => {
    let releaseTree: (value: unknown) => void = () => undefined;
    mockMaybeSingle.mockReturnValue(new Promise((resolve) => (releaseTree = resolve)));
    const pending = fetchTripById('t1');
    await Promise.resolve();
    expect(mockFetchJournalRows).toHaveBeenCalledTimes(1);
    releaseTree({ data: treeRow, error: null });
    await pending;
  });
});

describe('signMediaPaths', () => {
  beforeEach(() => vi.clearAllMocks());

  it('maps each path to its signed URL from the journal bucket, one hour by default', async () => {
    mockCreateSignedUrls.mockResolvedValue({
      data: [
        { path: 'a', signedUrl: 'https://s/a', error: null },
        { path: 'b', signedUrl: 'https://s/b', error: null },
      ],
      error: null,
    });
    expect(await signMediaPaths(['a', 'b'])).toEqual({ a: 'https://s/a', b: 'https://s/b' });
    expect(storageFrom).toHaveBeenCalledWith('journal');
    expect(mockCreateSignedUrls).toHaveBeenCalledWith(['a', 'b'], 3600);
  });

  it('leaves out paths that failed to sign', async () => {
    mockCreateSignedUrls.mockResolvedValue({
      data: [
        { path: 'a', signedUrl: 'https://s/a', error: null },
        { path: 'b', signedUrl: null, error: 'Object not found' },
      ],
      error: null,
    });
    expect(await signMediaPaths(['a', 'b'], 60)).toEqual({ a: 'https://s/a' });
    expect(mockCreateSignedUrls).toHaveBeenCalledWith(['a', 'b'], 60);
  });

  it('throws when the whole call fails', async () => {
    mockCreateSignedUrls.mockResolvedValue({ data: null, error: { message: 'denied' } });
    await expect(signMediaPaths(['a'])).rejects.toThrow('denied');
  });

  it('does not call storage for an empty list', async () => {
    expect(await signMediaPaths([])).toEqual({});
    expect(mockCreateSignedUrls).not.toHaveBeenCalled();
  });
});

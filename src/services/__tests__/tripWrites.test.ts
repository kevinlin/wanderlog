import { describe, expect, it } from 'vitest';
import { createFakeClient } from '../../../api/_lib/__tests__/fakeSupabaseClient';
import {
  applyStopStructure,
  createActivity,
  createStop,
  createTodo,
  createWaypoint,
  deleteById,
  moveMedia,
  reorderActivities,
  setTodoDone,
  updateActivity,
  updateJournalEntry,
  updateMediaCaption,
  updateStop,
  updateTodo,
  updateTripMetadata,
  upsertAccommodation,
  writeVisitFields,
} from '../tripWrites';

const UUID_RE = /^[0-9a-f-]{36}$/;

describe('activity writes', () => {
  it('createActivity inserts the full dense row with a fresh uuid and is_done false', async () => {
    const { calls, client } = createFakeClient([{ table: 'activities', method: 'insert' }]);
    const id = await createActivity(client, 'stop-1', 5, {
      name: 'Kayaking',
      type: 'outdoor',
      thumbnailUrl: 't.jpg',
      googlePlaceId: 'pid',
    });
    expect(id).toMatch(UUID_RE);
    expect(calls[0].payload).toEqual({
      id,
      stop_id: 'stop-1',
      sort_order: 5,
      is_done: false,
      name: 'Kayaking',
      type: 'outdoor',
      lat: null,
      lng: null,
      address: null,
      duration: null,
      url: null,
      remarks: null,
      thumbnail_url: 't.jpg',
      google_place_id: 'pid',
    });
  });

  it('createActivity throws the normalized supabase error', async () => {
    const { client } = createFakeClient([{ table: 'activities', method: 'insert', error: { message: 'denied' } }]);
    await expect(createActivity(client, 'stop-1', 0, { name: 'X' })).rejects.toThrow('denied');
  });

  it('updateActivity writes a dense row, nulling absent fields', async () => {
    const { calls, client } = createFakeClient([{ table: 'activities', method: 'update' }]);
    await updateActivity(client, 'act-1', { name: 'Renamed' });
    expect(calls[0].payload).toMatchObject({ name: 'Renamed', remarks: null, thumbnail_url: null, google_place_id: null });
  });

  it('writeVisitFields patches is_done on either table', async () => {
    const { calls, client } = createFakeClient([
      { table: 'activities', method: 'update', data: [{ id: 'act-1' }] },
      { table: 'scenic_waypoints', method: 'update', data: [{ id: 'wp-1' }] },
    ]);
    await writeVisitFields(client, 'activities', 'act-1', { is_done: true });
    await writeVisitFields(client, 'scenic_waypoints', 'wp-1', { is_done: false });
    expect(calls[0]).toMatchObject({ table: 'activities', payload: { is_done: true } });
    expect(calls[1]).toMatchObject({ table: 'scenic_waypoints', payload: { is_done: false } });
  });

  it('writeVisitFields sends only the named columns, so a visit save never clears the plan', async () => {
    const { calls, client } = createFakeClient([{ table: 'activities', method: 'update', data: [{ id: 'act-1' }] }]);
    await writeVisitFields(client, 'activities', 'act-1', { visited_at: '2026-07-15 14:32', visit_duration_minutes: 80 });
    expect(calls[0].payload).toEqual({ visited_at: '2026-07-15 14:32', visit_duration_minutes: 80 });
  });

  // A queued write can replay hours later against a row that is gone or no
  // longer visible. PostgREST answers that with no error and no rows, which
  // would otherwise settle as success and drop the visit without a trace.
  it('writeVisitFields throws when the update matched no row', async () => {
    const { client } = createFakeClient([{ table: 'activities', method: 'update', data: [] }]);
    await expect(writeVisitFields(client, 'activities', 'act-1', { is_done: true })).rejects.toThrow(/matched no row/);
  });

  it('reorderActivities writes sequential sort_order per id', async () => {
    const { calls, client } = createFakeClient([]);
    await reorderActivities(client, ['b', 'a', 'c']);
    expect(calls.map((c) => c.payload)).toEqual([{ sort_order: 0 }, { sort_order: 1 }, { sort_order: 2 }]);
  });
});

describe('waypoint writes', () => {
  it('createWaypoint writes to scenic_waypoints without a type column', async () => {
    const { calls, client } = createFakeClient([{ table: 'scenic_waypoints', method: 'insert' }]);
    const id = await createWaypoint(client, 'stop-1', 2, { name: 'Lookout' });
    expect(id).toMatch(UUID_RE);
    expect(calls[0].table).toBe('scenic_waypoints');
    expect(calls[0].payload).not.toHaveProperty('type');
    expect(calls[0].payload).toMatchObject({ stop_id: 'stop-1', sort_order: 2, is_done: false, name: 'Lookout' });
  });
});

describe('accommodation writes', () => {
  it('upsertAccommodation writes the deterministic id and the full column set', async () => {
    const { calls, client } = createFakeClient([{ table: 'accommodations', method: 'upsert' }]);
    await upsertAccommodation(client, 'queenstown', { name: 'Lakeview Motel', checkIn: '2025-12-13 15:00', googlePlaceId: 'pid' });
    expect(calls[0].payload).toEqual({
      id: 'queenstown_accommodation',
      stop_id: 'queenstown',
      name: 'Lakeview Motel',
      address: null,
      check_in: '2025-12-13 15:00',
      check_out: null,
      remarks: null,
      url: null,
      confirmation: null,
      lat: null,
      lng: null,
      google_place_id: 'pid',
    });
  });
});

describe('stop writes', () => {
  it('createStop computes duration_days from the date range', async () => {
    const { calls, client } = createFakeClient([{ table: 'stops', method: 'insert' }]);
    await createStop(client, 't1', 3, { name: 'Fairlie', lat: -44.1, lng: 170.8, dateFrom: '2026-01-01', dateTo: '2026-01-03' });
    expect(calls[0].payload).toMatchObject({
      trip_id: 't1',
      sort_order: 3,
      date_from: '2026-01-01',
      date_to: '2026-01-03',
      duration_days: 2,
    });
  });

  it('updateStop patches only the provided fields', async () => {
    const { calls, client } = createFakeClient([{ table: 'stops', method: 'update' }]);
    await updateStop(client, 's1', { name: 'Renamed', dateTo: '2026-01-05' });
    expect(calls[0].payload).toEqual({ name: 'Renamed', date_to: '2026-01-05' });
  });

  it('applyStopStructure updates each stop row then the trip date span', async () => {
    const { calls, client } = createFakeClient([]);
    await applyStopStructure(
      client,
      't1',
      [
        { id: 'b', sort_order: 0, date_from: '2025-12-13', date_to: '2025-12-15' },
        { id: 'a', sort_order: 1, date_from: '2025-12-15', date_to: '2025-12-18' },
      ],
      '2025-12-13',
      '2025-12-18'
    );
    const stopUpdates = calls.filter((c) => c.table === 'stops').map((c) => c.payload);
    expect(stopUpdates).toContainEqual({ sort_order: 0, date_from: '2025-12-13', date_to: '2025-12-15', duration_days: 2 });
    expect(stopUpdates).toContainEqual({ sort_order: 1, date_from: '2025-12-15', date_to: '2025-12-18', duration_days: 3 });
    expect(calls.at(-1)).toMatchObject({ table: 'trips', payload: { start_date: '2025-12-13', end_date: '2025-12-18' } });
  });
});

describe('todo writes', () => {
  // The hook generates the id so the optimistic row and the stored row share it.
  it('createTodo inserts the dense row under the given id and trip id, with is_done false', async () => {
    const { calls, client } = createFakeClient([{ table: 'todos', method: 'insert' }]);
    await createTodo(client, 'trip-1', 'todo-1', {
      title: 'Book 12/16 panda base tickets',
      notes: 'Go early',
      opensOn: '2026-12-02',
      dueOn: '2026-12-15',
      stopId: 'chengdu',
      activityId: 'panda-base',
    });
    expect(calls[0]).toMatchObject({ table: 'todos', method: 'insert' });
    expect(calls[0].payload).toEqual({
      id: 'todo-1',
      trip_id: 'trip-1',
      is_done: false,
      title: 'Book 12/16 panda base tickets',
      notes: 'Go early',
      url: null,
      opens_on: '2026-12-02',
      due_on: '2026-12-15',
      stop_id: 'chengdu',
      activity_id: 'panda-base',
    });
  });

  it('createTodo nulls the optional columns it was not given', async () => {
    const { calls, client } = createFakeClient([{ table: 'todos', method: 'insert' }]);
    await createTodo(client, 'trip-1', 'todo-1', { title: 'Check the drone show' });
    expect(calls[0].payload).toEqual({
      id: 'todo-1',
      trip_id: 'trip-1',
      is_done: false,
      title: 'Check the drone show',
      notes: null,
      url: null,
      opens_on: null,
      due_on: null,
      stop_id: null,
      activity_id: null,
    });
  });

  it('createTodo throws the normalized supabase error', async () => {
    const { client } = createFakeClient([{ table: 'todos', method: 'insert', error: { message: 'violates check constraint' } }]);
    await expect(createTodo(client, 'trip-1', 'todo-1', { title: 'X' })).rejects.toThrow('violates check constraint');
  });

  it('updateTodo writes a dense row, clearing every absent field, and never names is_done', async () => {
    const { calls, client } = createFakeClient([{ table: 'todos', method: 'update' }]);
    await updateTodo(client, 'todo-1', { title: 'Renamed' });
    expect(calls[0]).toMatchObject({ table: 'todos', method: 'update' });
    expect(calls[0].payload).toEqual({
      title: 'Renamed',
      notes: null,
      url: null,
      opens_on: null,
      due_on: null,
      stop_id: null,
      activity_id: null,
    });
  });

  it('updateTodo treats a zero-row update as success, like every other entity', async () => {
    const { client } = createFakeClient([{ table: 'todos', method: 'update', data: [] }]);
    await expect(updateTodo(client, 'gone', { title: 'X' })).resolves.toBeUndefined();
  });

  it('updateTodo throws the normalized supabase error', async () => {
    const { client } = createFakeClient([{ table: 'todos', method: 'update', error: { message: 'todos_window' } }]);
    await expect(updateTodo(client, 'todo-1', { title: 'X' })).rejects.toThrow('todos_window');
  });

  it('setTodoDone writes only is_done', async () => {
    const { calls, client } = createFakeClient([
      { table: 'todos', method: 'update' },
      { table: 'todos', method: 'update' },
    ]);
    await setTodoDone(client, 'todo-1', true);
    await setTodoDone(client, 'todo-1', false);
    expect(calls[0]).toMatchObject({ table: 'todos', method: 'update', payload: { is_done: true } });
    expect(calls[1].payload).toEqual({ is_done: false });
  });

  it('setTodoDone throws the normalized supabase error', async () => {
    const { client } = createFakeClient([{ table: 'todos', method: 'update', error: { message: 'denied' } }]);
    await expect(setTodoDone(client, 'todo-1', true)).rejects.toThrow('denied');
  });

  it('deletes a todo through the shared deleteById', async () => {
    const { calls, client } = createFakeClient([{ table: 'todos', method: 'delete' }]);
    await deleteById(client, 'todos', 'todo-1');
    expect(calls[0]).toMatchObject({ table: 'todos', method: 'delete' });
  });
});

describe('trip metadata and deletes', () => {
  it('updateTripMetadata maps camelCase keys sparsely', async () => {
    const { calls, client } = createFakeClient([{ table: 'trips', method: 'update' }]);
    await updateTripMetadata(client, 't1', { name: 'Renamed', startDate: '2026-01-01' });
    expect(calls[0].payload).toEqual({ name: 'Renamed', start_date: '2026-01-01' });
  });

  it('deleteById deletes by id and normalizes errors', async () => {
    const { calls, client } = createFakeClient([{ table: 'stops', method: 'delete' }]);
    await deleteById(client, 'stops', 's1');
    expect(calls[0]).toMatchObject({ table: 'stops', method: 'delete' });
    const failing = createFakeClient([{ table: 'stops', method: 'delete', error: { message: 'denied' } }]);
    await expect(deleteById(failing.client, 'stops', 's1')).rejects.toThrow('denied');
  });
});

describe('journal writes', () => {
  it('updateJournalEntry writes a dense row, clearing what the input leaves out', async () => {
    const { calls, client } = createFakeClient([{ table: 'journal_entries', method: 'update' }]);
    await updateJournalEntry(client, 'e1', { title: 'Drone show', date: '2026-12-12', time: '20:15' });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ table: 'journal_entries', method: 'update' });
    expect(calls[0].payload).toEqual({
      title: 'Drone show',
      note: null,
      occurred_on: '2026-12-12',
      occurred_time: '20:15',
      duration_minutes: null,
      place_name: null,
      lat: null,
      lng: null,
      stop_id: null,
    });
  });

  it('updateJournalEntry throws the normalized supabase error', async () => {
    const { client } = createFakeClient([{ table: 'journal_entries', method: 'update', error: { message: 'denied' } }]);
    await expect(updateJournalEntry(client, 'e1', { title: 'X', date: '2026-12-12' })).rejects.toThrow('denied');
  });

  it('updateMediaCaption writes the caption, and null for an absent one', async () => {
    const { calls, client } = createFakeClient([
      { table: 'journal_media', method: 'update' },
      { table: 'journal_media', method: 'update' },
    ]);
    await updateMediaCaption(client, 'm1', 'Lanterns');
    await updateMediaCaption(client, 'm1', undefined);
    expect(calls.map((call) => call.payload)).toEqual([{ caption: 'Lanterns' }, { caption: null }]);
  });

  it('moveMedia to an activity writes all three parent columns, the date, and clears stop_id', async () => {
    const { calls, client } = createFakeClient([{ table: 'journal_media', method: 'update' }]);
    await moveMedia(client, 'm1', { activityId: 'a1', takenOn: '2026-12-12' });
    expect(calls[0]).toMatchObject({ table: 'journal_media', method: 'update' });
    expect(calls[0].payload).toEqual({
      entry_id: null,
      activity_id: 'a1',
      waypoint_id: null,
      taken_on: '2026-12-12',
      stop_id: null,
    });
  });

  it('moveMedia with no parent makes it a day photo', async () => {
    const { calls, client } = createFakeClient([{ table: 'journal_media', method: 'update' }]);
    await moveMedia(client, 'm1', { takenOn: '2026-12-13' });
    expect(calls[0].payload).toEqual({ entry_id: null, activity_id: null, waypoint_id: null, taken_on: '2026-12-13', stop_id: null });
  });

  it('moveMedia throws the normalized supabase error', async () => {
    const { client } = createFakeClient([{ table: 'journal_media', method: 'update', error: { message: 'foreign key' } }]);
    await expect(moveMedia(client, 'm1', { entryId: 'gone', takenOn: '2026-12-12' })).rejects.toThrow('foreign key');
  });
});

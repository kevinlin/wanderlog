import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { onlineManager, QueryClient } from '@tanstack/react-query';
import { persistQueryClientRestore, persistQueryClientSave } from '@tanstack/react-query-persist-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerMutationDefaults, shouldPersistMutation } from '../mutationDefaults';
import { PERSIST_MAX_AGE_MS, shouldPersistQuery, tripKeys } from '../queryClient';
import { VISIT_MUTATION_KEY, type VisitVariables } from '../visitMutation';

const writeVisitFields = vi.hoisted(() => vi.fn());
vi.mock('@/services/supabaseService', () => ({ writeVisitFields }));

const tickVars: VisitVariables = { tripId: 't1', itemId: 'act-1', isWaypoint: false, isDone: true, visitedAt: '2026-07-15 14:32' };
const noteVars: VisitVariables = { tripId: 't1', itemId: 'act-1', isWaypoint: false, remarks: 'great views', visitDurationMinutes: 80 };

const trip = () => ({
  trip_name: 'Japan',
  timezone: 'Asia/Tokyo',
  stops: [
    {
      stop_id: 's1',
      name: 'Tokyo',
      date: { from: '2026-07-12', to: '2026-07-15' },
      duration_days: 3,
      location: { lat: 1, lng: 2 },
      activities: [{ activity_id: 'act-1', activity_name: 'Museum', status: { done: false } }],
    },
  ],
});

const memoryPersister = () => {
  const store = new Map<string, unknown>();
  return createAsyncStoragePersister({
    storage: {
      getItem: (key) => Promise.resolve(store.get(key) ?? null),
      setItem: (key, value) => {
        store.set(key, value);
        return Promise.resolve();
      },
      removeItem: (key) => {
        store.delete(key);
        return Promise.resolve();
      },
    },
    throttleTime: 0,
  });
};

const clientWithTrip = () => {
  const client = new QueryClient();
  registerMutationDefaults(client);
  client.setQueryData(tripKeys.detail('t1'), trip());
  return client;
};

// The real queue: mutate through the same per-item scope the hook uses.
const queue = (client: QueryClient, vars: VisitVariables) =>
  client
    .getMutationCache()
    .build(client, { mutationKey: [...VISIT_MUTATION_KEY], scope: { id: `visit-${vars.itemId}` } })
    .execute(vars)
    .catch(() => undefined);

describe('two writes queued offline for one item', () => {
  beforeEach(() => {
    writeVisitFields.mockReset();
    writeVisitFields.mockResolvedValue(undefined);
  });

  afterEach(() => {
    onlineManager.setOnline(true);
  });

  it('both survive a persist/restore cycle and run in order', async () => {
    onlineManager.setOnline(false);
    const source = clientWithTrip();
    const persister = memoryPersister();

    queue(source, tickVars);
    queue(source, noteVars);
    await vi.waitFor(() =>
      expect(
        source
          .getMutationCache()
          .getAll()
          .filter((m) => m.state.isPaused)
      ).toHaveLength(2)
    );

    await persistQueryClientSave({ queryClient: source, persister });

    const restored = clientWithTrip();
    await persistQueryClientRestore({ queryClient: restored, persister });

    expect(restored.getMutationCache().getAll()).toHaveLength(2);

    onlineManager.setOnline(true);
    await restored.resumePausedMutations();

    expect(writeVisitFields.mock.calls).toEqual([
      ['activities', 'act-1', { is_done: true, visited_at: '2026-07-15 14:32' }],
      ['activities', 'act-1', { visit_duration_minutes: 80, remarks: 'great views' }],
    ]);
  });

  // Req 5.5: the rollback of an earlier write must not undo a later one.
  it('does not restore over the later edit when the first write fails', async () => {
    onlineManager.setOnline(false);
    const client = clientWithTrip();

    queue(client, tickVars);
    queue(client, noteVars);
    await vi.waitFor(() =>
      expect(
        client
          .getMutationCache()
          .getAll()
          .filter((m) => m.state.isPaused)
      ).toHaveLength(2)
    );

    writeVisitFields.mockRejectedValueOnce(new Error('offline'));
    onlineManager.setOnline(true);
    await client.resumePausedMutations();

    const item = client.getQueryData<ReturnType<typeof trip>>(tripKeys.detail('t1'))?.stops[0].activities[0];
    expect(item?.remarks).toBe('great views');
    expect(item?.visit_duration_minutes).toBe(80);
  });
});

// A device that ran 3.2.1 holds a persisted client with no journal arrays and
// visit writes still waiting for a connection. Phase 6 keeps the buster, so the
// restore must keep both.
describe('upgrade replay from 3.2.1', () => {
  const BUSTER = 'phase5-v1';
  const phase5Options = { shouldDehydrateMutation: shouldPersistMutation };
  const phase6Options = { shouldDehydrateMutation: shouldPersistMutation, shouldDehydrateQuery: shouldPersistQuery };

  beforeEach(() => {
    writeVisitFields.mockReset();
    writeVisitFields.mockResolvedValue(undefined);
  });

  afterEach(() => {
    onlineManager.setOnline(true);
  });

  const pausedCount = (client: QueryClient) =>
    client
      .getMutationCache()
      .getAll()
      .filter((m) => m.state.isPaused).length;

  it('restores the trip without journal arrays while offline, then replays both writes in order', async () => {
    onlineManager.setOnline(false);
    const shipped = clientWithTrip();
    const persister = memoryPersister();
    queue(shipped, tickVars);
    queue(shipped, noteVars);
    await vi.waitFor(() => expect(pausedCount(shipped)).toBe(2));
    await persistQueryClientSave({ queryClient: shipped, persister, buster: BUSTER, dehydrateOptions: phase5Options });

    const restored = new QueryClient();
    registerMutationDefaults(restored);
    await persistQueryClientRestore({ queryClient: restored, persister, buster: BUSTER, maxAge: PERSIST_MAX_AGE_MS });

    const cached = restored.getQueryData<ReturnType<typeof trip> & { journal_entries?: unknown; journal_media?: unknown }>(
      tripKeys.detail('t1')
    );
    expect(cached?.trip_name).toBe('Japan');
    expect(cached?.journal_entries).toBeUndefined();
    expect(cached?.journal_media).toBeUndefined();
    expect(pausedCount(restored)).toBe(2);
    expect(writeVisitFields).not.toHaveBeenCalled();

    // What the provider does next: save again, now with the Phase 6 options.
    await persistQueryClientSave({ queryClient: restored, persister, buster: BUSTER, dehydrateOptions: phase6Options });
    const upgraded = new QueryClient();
    registerMutationDefaults(upgraded);
    await persistQueryClientRestore({ queryClient: upgraded, persister, buster: BUSTER, maxAge: PERSIST_MAX_AGE_MS });
    expect(upgraded.getQueryData(tripKeys.detail('t1'))).toBeDefined();
    expect(pausedCount(upgraded)).toBe(2);

    onlineManager.setOnline(true);
    await upgraded.resumePausedMutations();

    expect(writeVisitFields.mock.calls).toEqual([
      ['activities', 'act-1', { is_done: true, visited_at: '2026-07-15 14:32' }],
      ['activities', 'act-1', { visit_duration_minutes: 80, remarks: 'great views' }],
    ]);
  });
});

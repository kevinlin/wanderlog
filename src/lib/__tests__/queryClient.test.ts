import { dehydrate, hydrate, QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { mediaKeys, queryClient, shouldPersistQuery, tripKeys, weatherKeys } from '../queryClient';

const trip = () => ({
  trip_id: 't1',
  trip_name: 'China',
  timezone: 'Asia/Shanghai',
  stops: [],
  journal_entries: [{ entry_id: 'e1', date: '2026-12-12', title: 'Breakfast', created_at: 'c' }],
});

const find = (client: QueryClient, key: readonly unknown[]) => {
  const query = client.getQueryCache().find({ queryKey: key });
  if (!query) {
    throw new Error('query not in cache');
  }
  return query;
};

const failedRefetch = async (client: QueryClient, key: readonly unknown[]) => {
  await client
    .fetchQuery({ queryKey: key, queryFn: () => Promise.reject(new Error('journal page failed')), retry: false, staleTime: 0 })
    .catch(() => undefined);
};

describe('mediaKeys', () => {
  it('prefixes every signed query with the shared root', () => {
    expect(mediaKeys.all).toEqual(['media-urls']);
    expect(mediaKeys.signed(['a', 'b'])).toEqual(['media-urls', 'a', 'b']);
    expect(mediaKeys.signed([])).toEqual(['media-urls']);
  });
});

describe('shouldPersistQuery', () => {
  it('is false for a successful mediaKeys query', () => {
    const client = new QueryClient();
    client.setQueryData(mediaKeys.signed(['a']), { a: 'https://signed' });
    expect(find(client, mediaKeys.signed(['a'])).state.status).toBe('success');
    expect(shouldPersistQuery(find(client, mediaKeys.signed(['a'])))).toBe(false);
  });

  it('is false for a mediaKeys query in error with data', async () => {
    const client = new QueryClient();
    client.setQueryData(mediaKeys.signed(['a']), { a: 'https://signed' });
    await failedRefetch(client, mediaKeys.signed(['a']));
    const query = find(client, mediaKeys.signed(['a']));
    expect(query.state.status).toBe('error');
    expect(shouldPersistQuery(query)).toBe(false);
  });

  it('is true for a successful tripKeys.detail query', () => {
    const client = new QueryClient();
    client.setQueryData(tripKeys.detail('t1'), trip());
    expect(shouldPersistQuery(find(client, tripKeys.detail('t1')))).toBe(true);
  });

  it('is true for other successful queries', () => {
    const client = new QueryClient();
    client.setQueryData(tripKeys.all, []);
    client.setQueryData(weatherKeys.base('b1'), {});
    expect(shouldPersistQuery(find(client, tripKeys.all))).toBe(true);
    expect(shouldPersistQuery(find(client, weatherKeys.base('b1')))).toBe(true);
  });

  it('is true for a tripKeys.detail query in error that still has data', async () => {
    const client = new QueryClient();
    client.setQueryData(tripKeys.detail('t1'), trip());
    await failedRefetch(client, tripKeys.detail('t1'));
    const query = find(client, tripKeys.detail('t1'));
    expect(query.state.status).toBe('error');
    expect(query.state.data).toBeDefined();
    expect(shouldPersistQuery(query)).toBe(true);
  });

  it('is false for a tripKeys.detail query in error without data', async () => {
    const client = new QueryClient();
    await failedRefetch(client, tripKeys.detail('t1'));
    const query = find(client, tripKeys.detail('t1'));
    expect(query.state.status).toBe('error');
    expect(query.state.data).toBeUndefined();
    expect(shouldPersistQuery(query)).toBe(false);
  });

  it('is false for a pending query', () => {
    const client = new QueryClient();
    client.prefetchQuery({ queryKey: tripKeys.detail('t1'), queryFn: () => new Promise(() => undefined) });
    expect(shouldPersistQuery(find(client, tripKeys.detail('t1')))).toBe(false);
  });
});

describe('persisting a trip whose journal refetch failed', () => {
  // The persister writes JSON, so the snapshot goes through a real round trip.
  const roundTrip = (source: QueryClient) => {
    const snapshot = JSON.parse(JSON.stringify(dehydrate(source, { shouldDehydrateQuery: shouldPersistQuery })));
    const restored = new QueryClient();
    hydrate(restored, snapshot);
    return { snapshot, restored };
  };

  it('restores the last good trip from an error-state query', async () => {
    const source = new QueryClient();
    source.setQueryData(tripKeys.detail('t1'), trip());
    await failedRefetch(source, tripKeys.detail('t1'));
    expect(find(source, tripKeys.detail('t1')).state.status).toBe('error');

    const { snapshot, restored } = roundTrip(source);

    expect(snapshot.queries).toHaveLength(1);
    expect(restored.getQueryData(tripKeys.detail('t1'))).toEqual(trip());
  });

  it('leaves signed URLs out of the snapshot', () => {
    const source = new QueryClient();
    source.setQueryData(tripKeys.detail('t1'), trip());
    source.setQueryData(mediaKeys.signed(['t1/m1/display.jpg']), { urls: { 't1/m1/display.jpg': 'https://signed' } });

    const { snapshot, restored } = roundTrip(source);

    expect(snapshot.queries.map((q: { queryKey: unknown[] }) => q.queryKey)).toEqual([tripKeys.detail('t1')]);
    expect(restored.getQueryData(mediaKeys.signed(['t1/m1/display.jpg']))).toBeUndefined();
  });

  it('would have dropped the trip under the default rule', async () => {
    const source = new QueryClient();
    source.setQueryData(tripKeys.detail('t1'), trip());
    await failedRefetch(source, tripKeys.detail('t1'));

    expect(dehydrate(source).queries).toHaveLength(0);
  });
});

describe('restoring into the app defaults', () => {
  // A gcTime above setTimeout's 2^31-1 ms ceiling overflows and fires at once,
  // so a restored query with no observer yet was collected before the page
  // subscribed, and a start without a reachable backend showed no trip.
  it('keeps a restored query that has no observer yet', async () => {
    const source = new QueryClient();
    source.setQueryData(tripKeys.detail('t1'), trip());
    const restored = new QueryClient({ defaultOptions: queryClient.getDefaultOptions() });
    hydrate(restored, JSON.parse(JSON.stringify(dehydrate(source))));

    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(restored.getQueryData(tripKeys.detail('t1'))).toEqual(trip());
  });
});

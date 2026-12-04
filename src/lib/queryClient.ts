import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { defaultShouldDehydrateQuery, type Query, QueryClient } from '@tanstack/react-query';
import { del, get, set } from 'idb-keyval';

const FIVE_MINUTES_MS = 5 * 60 * 1000;
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: FIVE_MINUTES_MS,
      // Must be >= persister maxAge or the cache is dropped on restore. Not
      // THIRTY_DAYS_MS: past setTimeout's 2^31-1 ms ceiling the GC timer fires
      // at once and drops every restored query before the page observes it.
      gcTime: Number.POSITIVE_INFINITY,
      retry: 1,
    },
  },
});

const PERSIST_KEY = 'wanderlog-query-cache';

export const persister = createAsyncStoragePersister({
  storage: { getItem: get, setItem: set, removeItem: del },
  key: PERSIST_KEY,
});

export const clearPersistedCache = (): Promise<void> => del(PERSIST_KEY);

export const PERSIST_MAX_AGE_MS = THIRTY_DAYS_MS;

export const tripKeys = {
  all: ['trips'] as const,
  detail: (tripId: string) => ['trip', tripId] as const,
};
export const weatherKeys = {
  base: (baseId: string) => ['weather', baseId] as const,
};

export const mediaKeys = {
  all: ['media-urls'] as const,
  signed: (paths: string[]) => ['media-urls', ...paths] as const,
};

// Signed URLs are bearer links that expire in an hour, so a persisted one would
// be dead on restore: mediaKeys is never saved. That also exempts it from the
// gcTime floor in invariant 3, which exists only for persisted queries.
//
// A trip detail whose journal refetch failed sits in `error` with its last good
// data (fetchTripById fails whole). The default rule saves `success` only, so
// the next offline start would lose the trip while keeping its queued ticks.
// Hydration keeps that data (status stays `error`; a refetch on mount clears it).
export const shouldPersistQuery = (query: Query): boolean => {
  if (query.queryKey[0] === mediaKeys.all[0]) {
    return false;
  }
  return defaultShouldDehydrateQuery(query) || (query.state.status === 'error' && query.state.data !== undefined);
};

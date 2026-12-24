import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { mediaKeys } from '@/lib/queryClient';
import { signMediaPaths } from '@/services/supabaseService';

const FIFTY_MINUTES_MS = 50 * 60 * 1000;
const SIXTY_MINUTES_MS = 60 * 60 * 1000;
const NO_URLS: Record<string, string> = {};

interface UseSignedMediaUrlsReturn {
  exhausted: boolean;
  reportFailure: () => void;
  urls: Record<string, string>;
}

// `refresh` records whether the fetch behind the data was the one refresh a
// failure report buys, so a later fetch that was not (reconnect, new paths)
// can be told apart and give the budget back.
interface Signed {
  refresh: boolean;
  urls: Record<string, string>;
}

// One query for a whole strip. Any thumbnail that has no URL or fails to load
// calls reportFailure; the first call refetches the query for everyone and the
// rest are ignored, so a strip of broken thumbnails costs one refresh, not one
// each, and never a loop.
export function useSignedMediaUrls(paths: string[]): UseSignedMediaUrlsReturn {
  const { session } = useAuth();
  const key = mediaKeys.signed(paths);
  const keyHash = JSON.stringify(key);
  const refreshNext = useRef(false);
  // The key whose single refresh has been spent. A ref so two reports in one
  // tick see it at once; state mirrors it for rendering.
  const spentFor = useRef<string | null>(null);
  const [exhaustedFor, setExhaustedFor] = useState<string | null>(null);

  const query = useQuery({
    queryKey: key,
    queryFn: async (): Promise<Signed> => {
      const refresh = refreshNext.current;
      refreshNext.current = false;
      return { refresh, urls: await signMediaPaths(paths) };
    },
    staleTime: FIFTY_MINUTES_MS,
    gcTime: SIXTY_MINUTES_MS,
    refetchOnWindowFocus: false,
    // A partial result can still be fresh, and paths that failed to sign while
    // offline need a new try as soon as the connection is back.
    refetchOnReconnect: 'always',
    enabled: Boolean(session) && paths.length > 0,
  });

  const { data, dataUpdatedAt, isStale, refetch } = query;

  // A fetch the report did not trigger that succeeded: the budget is back.
  useEffect(() => {
    if (data && !data.refresh) {
      spentFor.current = null;
      setExhaustedFor(null);
    }
  }, [data]);

  // URLs go stale shortly before they expire. A failure from then on is a new one,
  // so a page left open for hours gets another refresh. By age, because a failed
  // refetch marks the data stale too, and that must not start a loop.
  useEffect(() => {
    if (isStale && Date.now() - dataUpdatedAt >= FIFTY_MINUTES_MS) {
      spentFor.current = null;
      setExhaustedFor(null);
    }
  }, [isStale, dataUpdatedAt]);

  const reportFailure = useCallback(() => {
    if (paths.length === 0 || spentFor.current === keyHash) {
      return;
    }
    spentFor.current = keyHash;
    refreshNext.current = true;
    // A failed refresh counts as run: offline, retrying on every broken image
    // would be the loop this exists to prevent.
    refetch()
      .catch(() => undefined)
      .finally(() => setExhaustedFor(keyHash));
  }, [keyHash, paths.length, refetch]);

  return { urls: data?.urls ?? NO_URLS, reportFailure, exhausted: exhaustedFor === keyHash };
}

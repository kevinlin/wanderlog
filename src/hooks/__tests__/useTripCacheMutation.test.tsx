import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/Layout/Toast';
import { tripKeys } from '@/lib/queryClient';
import type { TripData } from '@/types/trip';
import { useTripCacheMutation } from '../useTripCacheMutation';

const mutationFn = vi.fn();

const seedTrip: TripData = { trip_id: 't1', trip_name: 'Trip', timezone: 'UTC', stops: [] };

const setup = (extra: Partial<Parameters<typeof useTripCacheMutation<void, void>>[0]> = {}) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  client.setQueryData(tripKeys.detail('t1'), structuredClone(seedTrip));
  client.setQueryData(tripKeys.all, []);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
  const view = renderHook(
    () => useTripCacheMutation<void, void>({ tripId: 't1', mutationFn, patch: (trip) => trip, errorMessage: 'Could not save', ...extra }),
    { wrapper }
  );
  return { client, ...view };
};

const isInvalidated = (client: QueryClient, key: readonly unknown[]) => client.getQueryState(key)?.isInvalidated;

describe('useTripCacheMutation options', () => {
  beforeEach(() => {
    mutationFn.mockReset();
  });

  afterEach(() => {
    onlineManager.setOnline(true);
  });

  describe('invalidateLibrary', () => {
    it('is off by default: only the trip detail is invalidated on settle', async () => {
      mutationFn.mockResolvedValue(undefined);
      const { client, result } = setup();

      result.current.mutate();

      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      expect(isInvalidated(client, tripKeys.detail('t1'))).toBe(true);
      expect(isInvalidated(client, tripKeys.all)).toBe(false);
    });

    it('also invalidates the library list when set', async () => {
      mutationFn.mockResolvedValue(undefined);
      const { client, result } = setup({ invalidateLibrary: true });

      result.current.mutate();

      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      expect(isInvalidated(client, tripKeys.detail('t1'))).toBe(true);
      expect(isInvalidated(client, tripKeys.all)).toBe(true);
    });

    it('invalidates the library list after a failed write too', async () => {
      mutationFn.mockRejectedValue(new Error('boom'));
      const { client, result } = setup({ invalidateLibrary: true });

      result.current.mutate();

      await waitFor(() => expect(result.current.isError).toBe(true));
      expect(isInvalidated(client, tripKeys.all)).toBe(true);
    });
  });

  describe('networkMode', () => {
    it('is the TanStack default when unset: an offline write is paused and its function waits', async () => {
      onlineManager.setOnline(false);
      mutationFn.mockResolvedValue(undefined);
      const { client, result } = setup();

      result.current.mutate();

      await waitFor(() => expect(result.current.isPaused).toBe(true));
      expect(mutationFn).not.toHaveBeenCalled();
      client.getMutationCache().clear();
    });

    it('runs an offline write straight away when set to always', async () => {
      onlineManager.setOnline(false);
      mutationFn.mockResolvedValue(undefined);
      const { result } = setup({ networkMode: 'always' });

      result.current.mutate();

      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      expect(mutationFn).toHaveBeenCalledTimes(1);
      expect(result.current.isPaused).toBe(false);
    });
  });

  describe('scope', () => {
    const release: Array<() => void> = [];
    const hold = () =>
      new Promise<void>((resolve) => {
        release.push(resolve);
      });

    beforeEach(() => {
      release.length = 0;
    });

    it('is unset by default: two writes run concurrently', async () => {
      mutationFn.mockImplementation(hold);
      const { result } = setup();

      result.current.mutate();
      result.current.mutate();

      await waitFor(() => expect(mutationFn).toHaveBeenCalledTimes(2));
      for (const resolve of release) {
        resolve();
      }
    });

    it('queues a second write behind the first when both share a scope', async () => {
      mutationFn.mockImplementation(hold);
      const { result } = setup({ scope: { id: 'todos:t1' } });

      result.current.mutate();
      result.current.mutate();

      await waitFor(() => expect(mutationFn).toHaveBeenCalledTimes(1));
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(mutationFn).toHaveBeenCalledTimes(1);

      release[0]();

      await waitFor(() => expect(mutationFn).toHaveBeenCalledTimes(2));
      release[1]();
    });
  });
});

interface FieldVars {
  name?: string;
  timezone?: string;
}

const setupFields = (extra: Partial<Parameters<typeof useTripCacheMutation<FieldVars, void>>[0]> = {}) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  client.setQueryData(tripKeys.detail('t1'), structuredClone(seedTrip));
  client.setQueryData(tripKeys.all, []);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
  const view = renderHook(
    () =>
      useTripCacheMutation<FieldVars, void>({
        tripId: 't1',
        mutationFn,
        patch: (trip, vars) => ({ ...trip, trip_name: vars.name ?? trip.trip_name, timezone: vars.timezone ?? trip.timezone }),
        errorMessage: 'Could not save',
        ...extra,
      }),
    { wrapper }
  );
  const cached = () => client.getQueryData<TripData>(tripKeys.detail('t1'));
  return { client, cached, ...view };
};

describe('useTripCacheMutation rollback', () => {
  const deferred = () => {
    let reject: (error: Error) => void = () => undefined;
    let resolve: () => void = () => undefined;
    const promise = new Promise<void>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, reject, resolve };
  };

  beforeEach(() => {
    mutationFn.mockReset();
  });

  it('without rollback, an error restores the whole snapshot taken before the write', async () => {
    mutationFn.mockRejectedValue(new Error('boom'));
    const { cached, result } = setupFields();

    result.current.mutate({ name: 'Renamed' });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(cached()?.trip_name).toBe('Trip');
  });

  it('without rollback, a write that failed erases a change made while it was in flight', async () => {
    const first = deferred();
    mutationFn.mockReturnValueOnce(first.promise).mockReturnValue(new Promise(() => undefined));
    const { cached, result } = setupFields();

    result.current.mutate({ name: 'Renamed' });
    await waitFor(() => expect(cached()?.trip_name).toBe('Renamed'));
    result.current.mutate({ timezone: 'Asia/Shanghai' });
    await waitFor(() => expect(cached()?.timezone).toBe('Asia/Shanghai'));

    first.reject(new Error('boom'));

    await waitFor(() => expect(cached()?.trip_name).toBe('Trip'));
    expect(cached()?.timezone).toBe('UTC');
  });

  it('with rollback, write A failing after write B patched the cache keeps B', async () => {
    const first = deferred();
    mutationFn.mockReturnValueOnce(first.promise).mockReturnValue(new Promise(() => undefined));
    const rollback = vi.fn((current: TripData, previous: TripData, vars: FieldVars) => ({
      ...current,
      trip_name: vars.name === undefined ? current.trip_name : previous.trip_name,
    }));
    const { cached, result } = setupFields({ rollback });

    result.current.mutate({ name: 'Renamed' });
    await waitFor(() => expect(cached()?.trip_name).toBe('Renamed'));
    result.current.mutate({ timezone: 'Asia/Shanghai' });
    await waitFor(() => expect(cached()?.timezone).toBe('Asia/Shanghai'));

    first.reject(new Error('boom'));

    await waitFor(() => expect(cached()?.trip_name).toBe('Trip'));
    expect(cached()?.timezone).toBe('Asia/Shanghai');
    expect(rollback).toHaveBeenCalledTimes(1);
    const [current, previous, vars] = rollback.mock.calls[0];
    expect(current.timezone).toBe('Asia/Shanghai');
    expect(previous).toEqual(seedTrip);
    expect(vars).toEqual({ name: 'Renamed' });
  });

  it('with rollback, still shows the retry toast', async () => {
    mutationFn.mockRejectedValue(new Error('boom'));
    const { result } = setupFields({ rollback: (current) => current });

    result.current.mutate({ name: 'Renamed' });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(await screen.findByText('Could not save')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});

describe('useTripCacheMutation scoped settle', () => {
  const release: Array<{ resolve: () => void; reject: (error: Error) => void }> = [];
  const hold = () =>
    new Promise<void>((resolve, reject) => {
      release.push({ resolve, reject });
    });
  const settleQuietly = () => new Promise((resolve) => setTimeout(resolve, 20));

  beforeEach(() => {
    mutationFn.mockReset();
    release.length = 0;
  });

  it('with two writes in one scope, the first settling leaves the trip query alone and the second invalidates it', async () => {
    mutationFn.mockImplementation(hold);
    const { client, result } = setupFields({ scope: { id: 'journal:t1' } });

    result.current.mutate({ name: 'One' });
    result.current.mutate({ name: 'Two' });
    await waitFor(() => expect(mutationFn).toHaveBeenCalledTimes(1));

    release[0].resolve();
    await waitFor(() => expect(mutationFn).toHaveBeenCalledTimes(2));
    await settleQuietly();
    expect(isInvalidated(client, tripKeys.detail('t1'))).toBe(false);

    release[1].resolve();
    await waitFor(() => expect(isInvalidated(client, tripKeys.detail('t1'))).toBe(true));
  });

  it('skips the invalidation after a failed first write too', async () => {
    mutationFn.mockImplementation(hold);
    const { client, result } = setupFields({ scope: { id: 'journal:t1' } });

    result.current.mutate({ name: 'One' });
    result.current.mutate({ name: 'Two' });
    await waitFor(() => expect(mutationFn).toHaveBeenCalledTimes(1));

    release[0].reject(new Error('boom'));
    await waitFor(() => expect(mutationFn).toHaveBeenCalledTimes(2));
    await settleQuietly();
    expect(isInvalidated(client, tripKeys.detail('t1'))).toBe(false);

    release[1].reject(new Error('boom'));
    await waitFor(() => expect(isInvalidated(client, tripKeys.detail('t1'))).toBe(true));
  });

  it('counts itself while its own onSettled runs, so a lone scoped write still invalidates', async () => {
    mutationFn.mockResolvedValue(undefined);
    const { client, result } = setupFields({ scope: { id: 'journal:t1' } });

    result.current.mutate({ name: 'One' });

    await waitFor(() => expect(isInvalidated(client, tripKeys.detail('t1'))).toBe(true));
  });

  it('ignores pending writes in another scope', async () => {
    mutationFn.mockImplementation(hold);
    const { client, result } = setupFields({ scope: { id: 'journal:t1' } });
    const other = renderHook(
      () =>
        useTripCacheMutation<FieldVars, void>({
          tripId: 't2',
          mutationFn,
          patch: (trip) => trip,
          errorMessage: 'x',
          scope: { id: 'journal:t2' },
        }),
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={client}>
            <ToastProvider>{children}</ToastProvider>
          </QueryClientProvider>
        ),
      }
    );

    other.result.current.mutate({});
    result.current.mutate({ name: 'One' });
    await waitFor(() => expect(mutationFn).toHaveBeenCalledTimes(2));

    release[1].resolve();

    await waitFor(() => expect(isInvalidated(client, tripKeys.detail('t1'))).toBe(true));
    release[0].resolve();
  });

  it('without a scope, every write invalidates on settle even while another is in flight', async () => {
    mutationFn.mockImplementation(hold);
    const { client, result } = setupFields();

    result.current.mutate({ name: 'One' });
    result.current.mutate({ name: 'Two' });
    await waitFor(() => expect(mutationFn).toHaveBeenCalledTimes(2));

    release[0].resolve();

    await waitFor(() => expect(isInvalidated(client, tripKeys.detail('t1'))).toBe(true));
    release[1].resolve();
  });
});

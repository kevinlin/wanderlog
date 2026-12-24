import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const signMediaPaths = vi.hoisted(() => vi.fn());
vi.mock('@/services/supabaseService', () => ({ signMediaPaths }));
const auth = vi.hoisted(() => ({ session: { access_token: 'test' } as object | null }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ session: auth.session }) }));

import { mediaKeys } from '@/lib/queryClient';
import { useSignedMediaUrls } from '../useSignedMediaUrls';

const A = 't1/m1/display.jpg';
const B = 't1/m2/display.jpg';

const setup = (initialPaths: string[]) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const hook = renderHook(({ paths }: { paths: string[] }) => useSignedMediaUrls(paths), {
    wrapper,
    initialProps: { paths: initialPaths },
  });
  return { client, ...hook };
};

describe('useSignedMediaUrls', () => {
  beforeEach(() => {
    signMediaPaths.mockReset();
    auth.session = { access_token: 'test' };
  });

  afterEach(() => {
    onlineManager.setOnline(true);
  });

  it('signs a list of paths with one call', async () => {
    signMediaPaths.mockResolvedValue({ [A]: 'https://signed/a', [B]: 'https://signed/b' });

    const { result } = setup([A, B]);

    await waitFor(() => expect(result.current.urls).toEqual({ [A]: 'https://signed/a', [B]: 'https://signed/b' }));
    expect(signMediaPaths).toHaveBeenCalledTimes(1);
    expect(signMediaPaths).toHaveBeenCalledWith([A, B]);
    expect(result.current.exhausted).toBe(false);
  });

  it('signs nothing without a session', async () => {
    auth.session = null;
    const { result } = setup(['t1/m1/display.jpg']);

    await act(async () => {
      await Promise.resolve();
    });

    expect(signMediaPaths).not.toHaveBeenCalled();
    expect(result.current.urls).toEqual({});
  });

  it('does not call for an empty list', async () => {
    const { result } = setup([]);

    await act(async () => {
      result.current.reportFailure();
    });

    expect(signMediaPaths).not.toHaveBeenCalled();
    expect(result.current.urls).toEqual({});
    expect(result.current.exhausted).toBe(false);
  });

  it('keys the query under mediaKeys so it is never persisted', async () => {
    signMediaPaths.mockResolvedValue({ [A]: 'https://signed/a' });

    const { client, result } = setup([A]);

    await waitFor(() => expect(result.current.urls[A]).toBeDefined());
    expect(client.getQueryData(mediaKeys.signed([A]))).toBeDefined();
  });

  it('refetches once for two failure reports, then is exhausted and ignores more', async () => {
    signMediaPaths.mockResolvedValue({ [A]: 'https://signed/a' });
    const { result } = setup([A, B]);
    await waitFor(() => expect(result.current.urls[A]).toBeDefined());
    expect(signMediaPaths).toHaveBeenCalledTimes(1);

    await act(async () => {
      result.current.reportFailure();
      result.current.reportFailure();
    });

    await waitFor(() => expect(result.current.exhausted).toBe(true));
    expect(signMediaPaths).toHaveBeenCalledTimes(2);

    await act(async () => {
      result.current.reportFailure();
    });
    expect(signMediaPaths).toHaveBeenCalledTimes(2);
    expect(result.current.exhausted).toBe(true);
  });

  it('ignores reports while the refresh is still in flight', async () => {
    signMediaPaths.mockResolvedValueOnce({ [A]: 'https://signed/a' });
    const { result } = setup([A, B]);
    await waitFor(() => expect(result.current.urls[A]).toBeDefined());

    let finish: (urls: Record<string, string>) => void = () => undefined;
    signMediaPaths.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    act(() => {
      result.current.reportFailure();
    });
    await waitFor(() => expect(signMediaPaths).toHaveBeenCalledTimes(2));
    expect(result.current.exhausted).toBe(false);

    act(() => {
      result.current.reportFailure();
    });
    expect(signMediaPaths).toHaveBeenCalledTimes(2);

    await act(async () => {
      finish({ [A]: 'https://signed/a', [B]: 'https://signed/b' });
    });
    await waitFor(() => expect(result.current.exhausted).toBe(true));
    expect(result.current.urls[B]).toBe('https://signed/b');
    expect(signMediaPaths).toHaveBeenCalledTimes(2);
  });

  it('counts a refresh that failed, so a failing network cannot loop', async () => {
    signMediaPaths.mockResolvedValueOnce({ [A]: 'https://signed/a' });
    const { result } = setup([A, B]);
    await waitFor(() => expect(result.current.urls[A]).toBeDefined());

    signMediaPaths.mockRejectedValueOnce(new Error('offline'));
    await act(async () => {
      result.current.reportFailure();
    });
    await waitFor(() => expect(result.current.exhausted).toBe(true));

    await act(async () => {
      result.current.reportFailure();
    });
    expect(signMediaPaths).toHaveBeenCalledTimes(2);
    expect(result.current.urls[A]).toBe('https://signed/a');
  });

  it('refetches on reconnect while the partial result is still fresh, and restores the budget', async () => {
    signMediaPaths.mockResolvedValue({ [A]: 'https://signed/a' });
    const { result } = setup([A, B]);
    await waitFor(() => expect(result.current.urls[A]).toBeDefined());

    await act(async () => {
      result.current.reportFailure();
    });
    await waitFor(() => expect(result.current.exhausted).toBe(true));
    expect(signMediaPaths).toHaveBeenCalledTimes(2);

    signMediaPaths.mockResolvedValue({ [A]: 'https://signed/a', [B]: 'https://signed/b' });
    act(() => {
      onlineManager.setOnline(false);
    });
    await act(async () => {
      onlineManager.setOnline(true);
    });

    await waitFor(() => expect(result.current.urls[B]).toBe('https://signed/b'));
    expect(signMediaPaths).toHaveBeenCalledTimes(3);
    await waitFor(() => expect(result.current.exhausted).toBe(false));

    signMediaPaths.mockResolvedValue({ [A]: 'https://signed/a2', [B]: 'https://signed/b2' });
    await act(async () => {
      result.current.reportFailure();
    });
    await waitFor(() => expect(signMediaPaths).toHaveBeenCalledTimes(4));
    await waitFor(() => expect(result.current.exhausted).toBe(true));
  });

  it('gives the budget back once the URLs are old enough to expire', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    signMediaPaths.mockResolvedValue({ [A]: 'https://signed/a' });
    const { result } = setup([A, B]);
    await waitFor(() => expect(result.current.urls).toEqual({ [A]: 'https://signed/a' }));
    act(() => result.current.reportFailure());
    await waitFor(() => expect(result.current.exhausted).toBe(true));
    expect(signMediaPaths).toHaveBeenCalledTimes(2);

    await act(() => vi.advanceTimersByTimeAsync(50 * 60 * 1000));
    expect(result.current.exhausted).toBe(false);
    act(() => {
      result.current.reportFailure();
      result.current.reportFailure();
    });
    await waitFor(() => expect(result.current.exhausted).toBe(true));
    expect(signMediaPaths).toHaveBeenCalledTimes(3);
    vi.useRealTimers();
  });

  it('gives new paths their own budget', async () => {
    signMediaPaths.mockResolvedValue({ [A]: 'https://signed/a' });
    const { result, rerender } = setup([A, B]);
    await waitFor(() => expect(result.current.urls[A]).toBeDefined());
    await act(async () => {
      result.current.reportFailure();
    });
    await waitFor(() => expect(result.current.exhausted).toBe(true));

    rerender({ paths: [A] });
    await waitFor(() => expect(signMediaPaths).toHaveBeenLastCalledWith([A]));
    expect(result.current.exhausted).toBe(false);

    signMediaPaths.mockClear();
    await act(async () => {
      result.current.reportFailure();
    });
    await waitFor(() => expect(signMediaPaths).toHaveBeenCalledTimes(1));
  });
});

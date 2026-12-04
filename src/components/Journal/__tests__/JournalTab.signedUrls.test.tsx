import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { JournalTab } from '../JournalTab';
import { journalTrip, makeClient, withClient } from './fixtures';

// The real useSignedMediaUrls runs here; only the network call under it is faked.
const signMediaPaths = vi.hoisted(() => vi.fn());
vi.mock('@/services/supabaseService', () => ({ signMediaPaths, writeVisitFields: vi.fn() }));
// The signed-URL query waits for a session, like every read hook.
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ session: { access_token: 'test' } }) }));
vi.mock('@/components/Editing/VisitDetailsModal', () => ({ VisitDetailsModal: () => null }));

const PATHS = ['t1/m1/display.jpg', 't1/m2/display.jpg', 't1/m3/display.jpg'];

const signAll = (round: number, leave: string[] = []): Record<string, string> =>
  Object.fromEntries(PATHS.filter((p) => !leave.includes(p)).map((p) => [p, `https://signed.test/${round}/${p}`]));

const renderTab = () => {
  const trip = journalTrip();
  return render(<JournalTab onItemDone={vi.fn()} onSelect={vi.fn()} selectedActivityId={null} stopId="s1" trip={trip} tripId="t1" />, {
    wrapper: withClient(makeClient(trip)),
  });
};

const thumb = (name: string) => screen.getByRole('button', { name });
const FIRST = 'Photo 1 of Drone show over the river';

beforeEach(() => {
  signMediaPaths.mockReset();
  Element.prototype.scrollIntoView = vi.fn();
});

describe('JournalTab with the real signed-URL query', () => {
  it('asks for nothing more while the first signing is still in flight', async () => {
    let resolve: (urls: Record<string, string>) => void = () => undefined;
    signMediaPaths.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    renderTab();

    await waitFor(() => expect(signMediaPaths).toHaveBeenCalledTimes(1));
    expect(signMediaPaths).toHaveBeenCalledWith(PATHS);
    expect(within(thumb(FIRST)).getByTestId('media-placeholder')).toBeInTheDocument();

    await act(async () => resolve(signAll(1)));

    await waitFor(() => expect(thumb(FIRST).querySelector('img')).not.toBeNull());
    expect(signMediaPaths).toHaveBeenCalledTimes(1);
  });

  it('refreshes once for a path missing from the result, then settles on a placeholder', async () => {
    signMediaPaths.mockResolvedValueOnce(signAll(1, [PATHS[0]]));
    signMediaPaths.mockResolvedValueOnce(signAll(2, [PATHS[0]]));
    renderTab();

    await waitFor(() => expect(signMediaPaths).toHaveBeenCalledTimes(2));
    await act(async () => new Promise((r) => setTimeout(r, 50)));

    expect(signMediaPaths).toHaveBeenCalledTimes(2);
    expect(within(thumb(FIRST)).getByTestId('media-placeholder')).toBeInTheDocument();
    expect(thumb('The finale, video, 1:15').querySelector('img')).not.toBeNull();
  });

  it('refreshes once for an image that fails to load, and never loops when it fails again', async () => {
    signMediaPaths.mockResolvedValueOnce(signAll(1));
    signMediaPaths.mockResolvedValueOnce(signAll(2));
    renderTab();
    await waitFor(() => expect(thumb(FIRST).querySelector('img')).not.toBeNull());

    fireEvent.error(thumb(FIRST).querySelector('img') as HTMLImageElement);

    await waitFor(() => expect(signMediaPaths).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(thumb(FIRST).querySelector('img')?.getAttribute('src')).toBe(`https://signed.test/2/${PATHS[0]}`));

    fireEvent.error(thumb(FIRST).querySelector('img') as HTMLImageElement);
    await act(async () => new Promise((r) => setTimeout(r, 50)));

    expect(signMediaPaths).toHaveBeenCalledTimes(2);
    expect(within(thumb(FIRST)).getByTestId('media-placeholder')).toBeInTheDocument();
  });
});

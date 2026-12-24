import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  updateMediaCaption: vi.fn(),
  moveMedia: vi.fn(),
  deleteMedia: vi.fn(),
  signMediaPaths: vi.fn(),
}));

vi.mock('@/services/supabaseService', () => ({
  updateMediaCaption: (...args: unknown[]) => mocks.updateMediaCaption(...args),
  moveMedia: (...args: unknown[]) => mocks.moveMedia(...args),
  deleteMedia: (...args: unknown[]) => mocks.deleteMedia(...args),
  signMediaPaths: (...args: unknown[]) => mocks.signMediaPaths(...args),
}));
vi.mock('@/hooks/useSignedMediaUrls', () => ({
  useSignedMediaUrls: (paths: string[]) => ({
    urls: Object.fromEntries(paths.map((p) => [p, `https://signed.test/${p}`])),
    reportFailure: vi.fn(),
    exhausted: false,
  }),
}));

import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/components/Layout/Toast';
import { tripKeys } from '@/lib/queryClient';
import type { JournalMedia, TripData } from '@/types/trip';
import { JournalTab } from '../JournalTab';
import { JournalMediaActions, MediaFormModal } from '../MediaFormModal';
import { activity, entry, makeClient, media, stop, tripOf, video } from './fixtures';

const photo = media('m1', '2026-12-12', { entry_id: 'e1', caption: 'Lanterns', taken_at: '2026-12-12 19:35' });

const baseTrip = (extraMedia: JournalMedia[] = [photo]): TripData => ({
  ...tripOf(
    [
      stop({
        date: { from: '2026-12-12', to: '2026-12-13' },
        activities: [
          activity('a1', { activity_name: 'Bund walk', status: { done: true }, visited_at: '2026-12-12 10:00' }),
          activity('a3', { activity_name: 'Forgot to log the time', status: { done: true } }),
        ],
      }),
    ],
    {
      entries: [
        entry('e1', '2026-12-12', { title: 'Drone show', time: '19:30' }),
        entry('e2', '2026-12-13', { title: 'Slow morning' }),
        entry('early', '2026-12-09', { title: 'Airport' }),
      ],
      media: extraMedia,
    }
  ),
  start_date: '2026-12-11',
  end_date: '2026-12-14',
});

const renderWith = (ui: ReactNode, trip: TripData) => {
  const client = makeClient(trip);
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <ToastProvider>{ui}</ToastProvider>
      </QueryClientProvider>
    </MemoryRouter>
  );
};

const form = (props: Partial<React.ComponentProps<typeof MediaFormModal>> = {}, trip: TripData = baseTrip()) => {
  const onClose = vi.fn();
  renderWith(<MediaFormModal isOpen media={photo} onClose={onClose} trip={trip} tripId="t1" {...props} />, trip);
  return { onClose };
};

beforeEach(() => {
  mocks.updateMediaCaption.mockReset().mockResolvedValue(undefined);
  mocks.moveMedia.mockReset().mockResolvedValue(undefined);
  mocks.deleteMedia.mockReset().mockResolvedValue(undefined);
  mocks.signMediaPaths.mockReset().mockResolvedValue({});
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const moveSelect = () => screen.getByLabelText('Move to');
const optionLabels = (select: HTMLElement) =>
  within(select)
    .getAllByRole('option')
    .map((o) => o.textContent);

describe('MediaFormModal', () => {
  it('names a photo and a video in its title', () => {
    form();
    expect(screen.getByRole('heading', { name: 'Edit photo' })).toBeInTheDocument();
    cleanup();

    const clip = video('v1', '2026-12-12');
    form({ media: clip }, baseTrip([clip]));
    expect(screen.getByRole('heading', { name: 'Edit video' })).toBeInTheDocument();
  });

  it('opens on the caption, prefilled', () => {
    form();

    expect(screen.getByLabelText('Caption')).toHaveValue('Lanterns');
    expect(screen.getByLabelText('Caption')).toHaveFocus();
    expect(moveSelect()).toHaveValue('');
  });

  it('groups "Move to" by day with out-of-range days and No date, and leaves out the current parent', () => {
    form();

    const groups = within(moveSelect())
      .getAllByRole('group')
      .map((g) => g.getAttribute('label'));
    expect(groups).toEqual(['Wed 9 Dec', 'Fri 11 Dec', 'Sat 12 Dec', 'Sun 13 Dec', 'Mon 14 Dec', 'No date']);

    const day = within(moveSelect()).getByRole('group', { name: 'Sat 12 Dec' });
    expect(
      within(day)
        .getAllByRole('option')
        .map((o) => o.textContent)
    ).toEqual(['Bund walk', 'Just this day']);
    const early = within(moveSelect()).getByRole('group', { name: 'Wed 9 Dec' });
    expect(
      within(early)
        .getAllByRole('option')
        .map((o) => o.textContent)
    ).toEqual(['Airport', 'Just this day']);
    const undated = within(moveSelect()).getByRole('group', { name: 'No date' });
    expect(
      within(undated)
        .getAllByRole('option')
        .map((o) => o.textContent)
    ).toEqual(['Forgot to log the time']);
    expect(optionLabels(moveSelect())).not.toContain('Drone show');
    expect(optionLabels(moveSelect())[0]).toBe('Keep it where it is');
  });

  it('leaves out a group that has nothing to offer', () => {
    const loose = media('m9', '2026-12-14');
    form({ media: loose }, baseTrip([loose]));

    const groups = within(moveSelect())
      .getAllByRole('group')
      .map((g) => g.getAttribute('label'));
    expect(groups).not.toContain('Mon 14 Dec');
    expect(groups).toContain('Sun 13 Dec');
  });

  it('writes nothing and closes when nothing changed', async () => {
    const user = userEvent.setup();
    const { onClose } = form();

    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mocks.updateMediaCaption).not.toHaveBeenCalled();
    expect(mocks.moveMedia).not.toHaveBeenCalled();
  });

  it('saves a changed caption on its own, trimmed', async () => {
    const user = userEvent.setup();
    const { onClose } = form();

    fireEvent.change(screen.getByLabelText('Caption'), { target: { value: '  Paper lanterns  ' } });
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mocks.updateMediaCaption).toHaveBeenCalledWith('m1', 'Paper lanterns');
    expect(mocks.moveMedia).not.toHaveBeenCalled();
  });

  it('clears the caption when it is emptied', async () => {
    const user = userEvent.setup();
    form();

    fireEvent.change(screen.getByLabelText('Caption'), { target: { value: '   ' } });
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(mocks.updateMediaCaption).toHaveBeenCalledWith('m1', undefined));
  });

  it('moves to an entry on its own day', async () => {
    const user = userEvent.setup();
    const { onClose } = form();

    await user.selectOptions(moveSelect(), 'Slow morning');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mocks.moveMedia).toHaveBeenCalledWith('m1', { entryId: 'e2', takenOn: '2026-12-13' });
    expect(mocks.updateMediaCaption).not.toHaveBeenCalled();
  });

  it('moves to a visit', async () => {
    const user = userEvent.setup();
    form();

    await user.selectOptions(moveSelect(), 'Bund walk');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(mocks.moveMedia).toHaveBeenCalledWith('m1', { activityId: 'a1', takenOn: '2026-12-12' }));
  });

  it('moves to a day with nothing attached, as a day photo', async () => {
    const user = userEvent.setup();
    form();

    const day = within(moveSelect()).getByRole('group', { name: 'Mon 14 Dec' });
    await user.selectOptions(moveSelect(), within(day).getByRole('option', { name: 'Just this day' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(mocks.moveMedia).toHaveBeenCalledWith('m1', { takenOn: '2026-12-14' }));
  });

  it('moves to a day outside the trip', async () => {
    const user = userEvent.setup();
    form();

    await user.selectOptions(moveSelect(), 'Airport');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(mocks.moveMedia).toHaveBeenCalledWith('m1', { entryId: 'early', takenOn: '2026-12-09' }));
  });

  it('moves to an undated visit and keeps the photo\u2019s own date', async () => {
    const user = userEvent.setup();
    form();

    await user.selectOptions(moveSelect(), 'Forgot to log the time');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(mocks.moveMedia).toHaveBeenCalledWith('m1', { activityId: 'a3', takenOn: '2026-12-12' }));
  });

  it('saves the caption first, then the move', async () => {
    const user = userEvent.setup();
    const order: string[] = [];
    mocks.updateMediaCaption.mockImplementation(async () => {
      order.push('caption');
    });
    mocks.moveMedia.mockImplementation(async () => {
      order.push('move');
    });
    const { onClose } = form();

    fireEvent.change(screen.getByLabelText('Caption'), { target: { value: 'Lanterns at dusk' } });
    await user.selectOptions(moveSelect(), 'Slow morning');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(order).toEqual(['caption', 'move']);
  });

  it('stays open, and does not move, when the caption fails', async () => {
    const user = userEvent.setup();
    mocks.updateMediaCaption.mockRejectedValue(new Error('row-level security'));
    const { onClose } = form();

    fireEvent.change(screen.getByLabelText('Caption'), { target: { value: 'New' } });
    await user.selectOptions(moveSelect(), 'Slow morning');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.getByText('row-level security')).toBeInTheDocument());
    expect(mocks.moveMedia).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('disables Save offline and says why', () => {
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    form();

    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByText(/offline/i)).toBeInTheDocument();
  });

  it('closes on Escape', async () => {
    const user = userEvent.setup();
    const { onClose } = form();

    await user.keyboard('{Escape}');

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

// The tab as the panel wires it, reading the trip back from the cache so the
// optimistic writes show up the way they do in the app.
const Live = () => {
  const { data } = useQuery<TripData>({
    queryKey: tripKeys.detail('t1'),
    queryFn: () => Promise.reject(new Error('cache only')),
    enabled: false,
  });
  if (!data) {
    return null;
  }
  return (
    <JournalTab
      onItemDone={vi.fn()}
      onSelect={vi.fn()}
      renderMediaActions={(m) => <JournalMediaActions key={m.media_id} media={m} trip={data} tripId="t1" />}
      stopId="s1"
      trip={data}
      tripId="t1"
    />
  );
};

const two = [
  media('m1', '2026-12-12', { entry_id: 'e1', taken_at: '2026-12-12 19:35' }),
  media('m2', '2026-12-12', { entry_id: 'e1', taken_at: '2026-12-12 19:40' }),
];

const renderLive = (items: JournalMedia[] = two) => renderWith(<Live />, baseTrip(items));
const openViewer = async (user: ReturnType<typeof userEvent.setup>, name = 'Photo 1 of Drone show') => {
  await user.click(screen.getByRole('button', { name }));
  return screen.getByRole('dialog', { name: 'Drone show' });
};

describe('JournalMediaActions in the viewer', () => {
  it('opens the form from Edit', async () => {
    const user = userEvent.setup();
    renderLive();
    await openViewer(user);

    await user.click(screen.getByRole('button', { name: 'Edit photo' }));

    expect(screen.getByRole('heading', { name: 'Edit photo' })).toBeInTheDocument();
    expect(screen.getByLabelText('Caption')).toHaveFocus();
  });

  it('closes only the form on Escape, and puts focus back on Edit inside the viewer', async () => {
    const user = userEvent.setup();
    renderLive();
    const viewer = await openViewer(user);

    await user.click(screen.getByRole('button', { name: 'Edit photo' }));
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('heading', { name: 'Edit photo' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Drone show' })).toBeInTheDocument();
    const edit = screen.getByRole('button', { name: 'Edit photo' });
    expect(edit).toHaveFocus();
    expect(viewer.contains(document.activeElement)).toBe(true);

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Drone show' })).not.toBeInTheDocument();
  });

  it('keeps arrow keys typed in the form from stepping the viewer', async () => {
    const user = userEvent.setup();
    renderLive();
    await openViewer(user);

    await user.click(screen.getByRole('button', { name: 'Edit photo' }));
    await user.keyboard('{ArrowRight}');

    expect(screen.getByText('1 of 2')).toBeInTheDocument();
  });

  it('returns focus inside the viewer after Cancel', async () => {
    const user = userEvent.setup();
    renderLive();
    const viewer = await openViewer(user);

    await user.click(screen.getByRole('button', { name: 'Edit photo' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.getByRole('button', { name: 'Edit photo' })).toHaveFocus();
    expect(viewer.contains(document.activeElement)).toBe(true);
  });

  it('asks for the photo copy, writes nothing until confirmed, then deletes the item', async () => {
    const user = userEvent.setup();
    renderLive();
    await openViewer(user);

    await user.click(screen.getByRole('button', { name: 'Delete photo' }));
    expect(screen.getByText("Delete this photo? This can't be undone.")).toBeInTheDocument();
    expect(mocks.deleteMedia).not.toHaveBeenCalled();

    const dialog = screen.getByText("Delete this photo? This can't be undone.").closest('div') as HTMLElement;
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(mocks.deleteMedia).toHaveBeenCalledWith(expect.objectContaining({ media_id: 'm1' })));
    expect(screen.queryByText("Delete this photo? This can't be undone.")).not.toBeInTheDocument();
    expect(screen.getByText('1 of 1')).toBeInTheDocument();
  });

  it('asks for the video copy on a video', async () => {
    const user = userEvent.setup();
    const clip = video('v1', '2026-12-12', { entry_id: 'e1', taken_at: '2026-12-12 19:00' });
    renderLive([clip, media('m2', '2026-12-12', { entry_id: 'e1', taken_at: '2026-12-12 20:00' })]);
    await user.click(screen.getByRole('button', { name: 'Video 1 of Drone show, 1:15' }));

    await user.click(screen.getByRole('button', { name: 'Delete video' }));

    expect(screen.getByText("Delete this video? This can't be undone.")).toBeInTheDocument();
  });

  it('writes nothing when the confirm is cancelled, and focus goes back to Delete', async () => {
    const user = userEvent.setup();
    renderLive();
    const viewer = await openViewer(user);

    await user.click(screen.getByRole('button', { name: 'Delete photo' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(mocks.deleteMedia).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Delete photo' })).toHaveFocus();
    expect(viewer.contains(document.activeElement)).toBe(true);
  });

  it('closes only the confirm on Escape', async () => {
    const user = userEvent.setup();
    renderLive();
    await openViewer(user);

    await user.click(screen.getByRole('button', { name: 'Delete photo' }));
    await user.keyboard('{Escape}');

    expect(screen.queryByText("Delete this photo? This can't be undone.")).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Drone show' })).toBeInTheDocument();
    expect(mocks.deleteMedia).not.toHaveBeenCalled();
  });

  it('closes the viewer when the last item is deleted', async () => {
    const user = userEvent.setup();
    renderLive([two[0]]);
    await openViewer(user);

    await user.click(screen.getByRole('button', { name: 'Delete photo' }));
    const dialog = screen.getByText("Delete this photo? This can't be undone.").closest('div') as HTMLElement;
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Drone show' })).not.toBeInTheDocument());
    expect(document.body.style.overflow).not.toBe('hidden');
  });

  it('steps back to the item before when the last of several is deleted', async () => {
    const user = userEvent.setup();
    renderLive();
    await openViewer(user, 'Photo 2 of Drone show');

    await user.click(screen.getByRole('button', { name: 'Delete photo' }));
    const dialog = screen.getByText("Delete this photo? This can't be undone.").closest('div') as HTMLElement;
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(screen.getByText('1 of 1')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Edit photo' })).toBeInTheDocument();
  });

  it('moves the shown photo and lets the viewer carry on with its neighbour', async () => {
    const user = userEvent.setup();
    renderLive();
    await openViewer(user);

    await user.click(screen.getByRole('button', { name: 'Edit photo' }));
    await user.selectOptions(moveSelect(), 'Slow morning');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(mocks.moveMedia).toHaveBeenCalledWith('m1', { entryId: 'e2', takenOn: '2026-12-13' }));
    await waitFor(() => expect(screen.getByText('1 of 1')).toBeInTheDocument());
  });

  it('starts every item with closed controls', async () => {
    const user = userEvent.setup();
    renderLive();
    await openViewer(user);

    await user.click(screen.getByRole('button', { name: 'Delete photo' }));
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Next' }));

    expect(screen.queryByText("Delete this photo? This can't be undone.")).not.toBeInTheDocument();
  });

  it('disables Edit and Delete offline', async () => {
    const user = userEvent.setup();
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    renderLive();
    await openViewer(user);

    expect(screen.getByRole('button', { name: 'Edit photo' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Delete photo' })).toBeDisabled();
  });

  it('drops an open confirm when the connection goes, and writes nothing', async () => {
    const user = userEvent.setup();
    renderLive();
    await openViewer(user);

    await user.click(screen.getByRole('button', { name: 'Delete photo' }));
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));

    await waitFor(() => expect(screen.queryByText("Delete this photo? This can't be undone.")).not.toBeInTheDocument());
    expect(mocks.deleteMedia).not.toHaveBeenCalled();
  });
});

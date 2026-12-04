import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  updateJournalEntry: vi.fn(),
  deleteJournalEntry: vi.fn(),
}));

vi.mock('@/services/supabaseService', () => ({
  updateJournalEntry: (...args: unknown[]) => mocks.updateJournalEntry(...args),
  deleteJournalEntry: (...args: unknown[]) => mocks.deleteJournalEntry(...args),
}));

import { ToastProvider } from '@/components/Layout/Toast';
import type { JournalEntry, TripData } from '@/types/trip';
import { JournalEntryActions, JournalEntryFormModal } from '../JournalEntryFormModal';
import { entry, journalTrip, makeClient, media, stop, tripOf } from './fixtures';

const full: JournalEntry = entry('e1', '2026-12-12', {
  title: 'Drone show over the river',
  time: '19:30',
  duration_minutes: 90,
  note: 'Best night so far.',
  place: { name: 'The Bund', lat: 31.24, lng: 121.49 },
  stop_id: 's1',
});

const renderWith = (ui: ReactNode, trip: TripData = journalTrip()) => {
  const client = makeClient(trip);
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>{ui}</ToastProvider>
    </QueryClientProvider>
  );
};

const form = (props: Partial<React.ComponentProps<typeof JournalEntryFormModal>> = {}, trip: TripData = journalTrip()) => {
  const onClose = vi.fn();
  renderWith(<JournalEntryFormModal entry={full} isOpen onClose={onClose} trip={trip} tripId="t1" {...props} />, trip);
  return { onClose };
};

beforeEach(() => {
  mocks.updateJournalEntry.mockReset().mockResolvedValue(undefined);
  mocks.deleteJournalEntry.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('JournalEntryFormModal', () => {
  it('opens prefilled from the entry', () => {
    form();

    expect(screen.getByLabelText('Title')).toHaveValue('Drone show over the river');
    expect(screen.getByLabelText('Date')).toHaveValue('2026-12-12');
    expect(screen.getByLabelText('Time')).toHaveValue('19:30');
    expect(screen.getByLabelText('Hours')).toHaveValue(1);
    expect(screen.getByLabelText('Minutes')).toHaveValue(30);
    expect(screen.getByLabelText('Note')).toHaveValue('Best night so far.');
    expect(screen.getByLabelText('Place name')).toHaveValue('The Bund');
    expect(screen.getByLabelText('Stop')).toHaveValue('s1');
  });

  it.each(['', '   '])('rejects a blank title (%j) inline and writes nothing', async (value) => {
    const user = userEvent.setup();
    const { onClose } = form();

    fireEvent.change(screen.getByLabelText('Title'), { target: { value } });
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Give this entry a title.');
    expect(screen.getByLabelText('Title')).toBeInvalid();
    expect(mocks.updateJournalEntry).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('clears the inline error once the title is fixed', async () => {
    const user = userEvent.setup();
    form();

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: ' ' } });
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.type(screen.getByLabelText('Title'), 'Fireworks');

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('rejects an emptied date inline', async () => {
    const user = userEvent.setup();
    form();

    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '' } });
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Pick the day it happened.');
    expect(mocks.updateJournalEntry).not.toHaveBeenCalled();
  });

  it('has no native min or max on the date and time inputs', () => {
    form();

    for (const label of ['Date', 'Time']) {
      expect(screen.getByLabelText(label)).not.toHaveAttribute('min');
      expect(screen.getByLabelText(label)).not.toHaveAttribute('max');
    }
  });

  it('lets a date outside the trip through', async () => {
    const user = userEvent.setup();
    form();

    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-02' } });
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(mocks.updateJournalEntry).toHaveBeenCalled());
    expect(mocks.updateJournalEntry.mock.calls[0][1]).toMatchObject({ date: '2026-12-02' });
  });

  it('saves a dense input and closes', async () => {
    const user = userEvent.setup();
    const { onClose } = form();

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: '  Drone show  ' } });
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mocks.updateJournalEntry).toHaveBeenCalledWith('e1', {
      title: 'Drone show',
      date: '2026-12-12',
      time: '19:30',
      durationMinutes: 90,
      note: 'Best night so far.',
      placeName: 'The Bund',
      lat: 31.24,
      lng: 121.49,
      stopId: 's1',
    });
  });

  it('sends every key, with undefined for what the form left blank', async () => {
    const user = userEvent.setup();
    form({ entry: entry('e2', '2026-12-13', { title: 'Slow morning' }) });

    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(mocks.updateJournalEntry).toHaveBeenCalled());
    const input = mocks.updateJournalEntry.mock.calls[0][1];
    expect(Object.keys(input).sort()).toEqual(
      ['date', 'durationMinutes', 'lat', 'lng', 'note', 'placeName', 'stopId', 'time', 'title'].sort()
    );
    expect(input).toMatchObject({ title: 'Slow morning', date: '2026-12-13' });
    for (const key of ['time', 'durationMinutes', 'note', 'placeName', 'lat', 'lng', 'stopId']) {
      expect(input[key]).toBeUndefined();
    }
  });

  it('clears time, duration, note and stop when they are emptied', async () => {
    const user = userEvent.setup();
    form();

    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Hours'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Minutes'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: '  ' } });
    fireEvent.change(screen.getByLabelText('Stop'), { target: { value: '' } });
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(mocks.updateJournalEntry).toHaveBeenCalled());
    const input = mocks.updateJournalEntry.mock.calls[0][1];
    expect(input.time).toBeUndefined();
    expect(input.durationMinutes).toBeUndefined();
    expect(input.note).toBeUndefined();
    expect(input.stopId).toBeUndefined();
  });

  it('offers every stop and "No stop"', () => {
    const trip = tripOf([stop(), stop({ stop_id: 's2', name: 'Hangzhou' })], { entries: [full] });
    form({}, trip);

    const options = within(screen.getByLabelText('Stop')).getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['No stop', 'Shanghai', 'Hangzhou']);
  });

  it('"Clear place" empties the name and the coordinates together', async () => {
    const user = userEvent.setup();
    form();

    await user.click(screen.getByRole('button', { name: 'Clear place' }));
    expect(screen.getByLabelText('Place name')).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(mocks.updateJournalEntry).toHaveBeenCalled());
    const input = mocks.updateJournalEntry.mock.calls[0][1];
    expect(input.placeName).toBeUndefined();
    expect(input.lat).toBeUndefined();
    expect(input.lng).toBeUndefined();
  });

  it('keeps the coordinates when only the place name is retyped', async () => {
    const user = userEvent.setup();
    form();

    fireEvent.change(screen.getByLabelText('Place name'), { target: { value: 'Waibaidu Bridge' } });
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(mocks.updateJournalEntry).toHaveBeenCalled());
    expect(mocks.updateJournalEntry.mock.calls[0][1]).toMatchObject({ placeName: 'Waibaidu Bridge', lat: 31.24, lng: 121.49 });
  });

  it('stays open and says so when the save fails', async () => {
    const user = userEvent.setup();
    mocks.updateJournalEntry.mockRejectedValue(new Error('row-level security'));
    const { onClose } = form();

    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.getByText('row-level security')).toBeInTheDocument());
    expect(onClose).not.toHaveBeenCalled();
  });

  it('disables Save offline and says why', () => {
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    form();

    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByText(/offline/i)).toBeInTheDocument();
  });

  it('renders nothing while closed', () => {
    form({ isOpen: false });

    expect(screen.queryByLabelText('Title')).not.toBeInTheDocument();
  });
});

const actions = (target: JournalEntry, trip: TripData) => renderWith(<JournalEntryActions entry={target} trip={trip} tripId="t1" />, trip);

const entryWithPhotos = (dates: string[]) => {
  const target = entry('e1', '2026-12-12', { title: 'Drone show' });
  return {
    target,
    trip: tripOf([stop()], {
      entries: [target],
      media: dates.map((date, i) => media(`m${i}`, date, { entry_id: 'e1' })),
    }),
  };
};

describe('JournalEntryActions', () => {
  it('opens the form from Edit and returns focus to Edit when it closes', async () => {
    const user = userEvent.setup();
    const { target, trip } = entryWithPhotos([]);
    actions(target, trip);

    await user.click(screen.getByRole('button', { name: 'Edit Drone show' }));
    expect(screen.getByRole('heading', { name: 'Edit entry' })).toBeInTheDocument();
    expect(screen.getByLabelText('Title')).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('Title')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit Drone show' })).toHaveFocus();
  });

  it('says where the photos stay when they share a day (plural)', async () => {
    const user = userEvent.setup();
    const { target, trip } = entryWithPhotos(['2026-12-12', '2026-12-12', '2026-12-12', '2026-12-12']);
    actions(target, trip);

    await user.click(screen.getByRole('button', { name: 'Delete Drone show' }));

    expect(screen.getByText('Delete this entry? Its 4 photos stay on Sat 12 Dec.')).toBeInTheDocument();
  });

  it('says where the photo stays when there is one', async () => {
    const user = userEvent.setup();
    const { target, trip } = entryWithPhotos(['2026-12-12']);
    actions(target, trip);

    await user.click(screen.getByRole('button', { name: 'Delete Drone show' }));

    expect(screen.getByText('Delete this entry? Its 1 photo stays on Sat 12 Dec.')).toBeInTheDocument();
  });

  it('says the photos stay on their own days when the dates differ', async () => {
    const user = userEvent.setup();
    const { target, trip } = entryWithPhotos(['2026-12-12', '2026-12-13']);
    actions(target, trip);

    await user.click(screen.getByRole('button', { name: 'Delete Drone show' }));

    expect(screen.getByText('Delete this entry? Its 2 photos stay on their own days.')).toBeInTheDocument();
  });

  it('asks the bare question when there are no photos', async () => {
    const user = userEvent.setup();
    const { target, trip } = entryWithPhotos([]);
    actions(target, trip);

    await user.click(screen.getByRole('button', { name: 'Delete Drone show' }));

    expect(screen.getByText('Delete this entry?')).toBeInTheDocument();
  });

  it('counts only this entry\u2019s media', async () => {
    const user = userEvent.setup();
    const target = entry('e1', '2026-12-12', { title: 'Drone show' });
    const trip = tripOf([stop()], {
      entries: [target, entry('e2', '2026-12-12')],
      media: [media('m1', '2026-12-12', { entry_id: 'e1' }), media('m2', '2026-12-12', { entry_id: 'e2' }), media('m3', '2026-12-12')],
    });
    actions(target, trip);

    await user.click(screen.getByRole('button', { name: 'Delete Drone show' }));

    expect(screen.getByText('Delete this entry? Its 1 photo stays on Sat 12 Dec.')).toBeInTheDocument();
  });

  it('names videos as videos, and a mix as photos and videos', async () => {
    const user = userEvent.setup();
    const target = entry('e1', '2026-12-12', { title: 'Drone show' });
    const trip = tripOf([stop()], {
      entries: [target],
      media: [media('m1', '2026-12-12', { entry_id: 'e1', kind: 'video' }), media('m2', '2026-12-12', { entry_id: 'e1', kind: 'video' })],
    });
    actions(target, trip);

    await user.click(screen.getByRole('button', { name: 'Delete Drone show' }));
    expect(screen.getByText('Delete this entry? Its 2 videos stay on Sat 12 Dec.')).toBeInTheDocument();
    cleanup();

    const mixed = tripOf([stop()], {
      entries: [target],
      media: [media('m1', '2026-12-12', { entry_id: 'e1' }), media('m2', '2026-12-12', { entry_id: 'e1', kind: 'video' })],
    });
    actions(target, mixed);
    await user.click(screen.getByRole('button', { name: 'Delete Drone show' }));
    expect(screen.getByText('Delete this entry? Its 2 photos and videos stay on Sat 12 Dec.')).toBeInTheDocument();
  });

  it('deletes the entry only after Delete is confirmed', async () => {
    const user = userEvent.setup();
    const { target, trip } = entryWithPhotos([]);
    actions(target, trip);

    await user.click(screen.getByRole('button', { name: 'Delete Drone show' }));
    expect(mocks.deleteJournalEntry).not.toHaveBeenCalled();
    const dialog = screen.getByText('Delete this entry?').closest('div') as HTMLElement;
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(mocks.deleteJournalEntry).toHaveBeenCalledWith('e1'));
    expect(screen.queryByText('Delete this entry?')).not.toBeInTheDocument();
  });

  it('writes nothing when the confirm is cancelled', async () => {
    const user = userEvent.setup();
    const { target, trip } = entryWithPhotos([]);
    actions(target, trip);

    await user.click(screen.getByRole('button', { name: 'Delete Drone show' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(mocks.deleteJournalEntry).not.toHaveBeenCalled();
    expect(screen.queryByText('Delete this entry?')).not.toBeInTheDocument();
  });

  it('disables Edit and Delete offline', () => {
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    const { target, trip } = entryWithPhotos([]);
    actions(target, trip);

    expect(screen.getByRole('button', { name: 'Edit Drone show' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Delete Drone show' })).toBeDisabled();
  });

  it('drops an open confirm while offline so Delete cannot be pressed', async () => {
    const user = userEvent.setup();
    const { target, trip } = entryWithPhotos([]);
    actions(target, trip);

    await user.click(screen.getByRole('button', { name: 'Delete Drone show' }));
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));

    await waitFor(() => expect(screen.queryByText('Delete this entry?')).not.toBeInTheDocument());
    expect(mocks.deleteJournalEntry).not.toHaveBeenCalled();
  });
});

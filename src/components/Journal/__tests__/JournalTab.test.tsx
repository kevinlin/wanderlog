import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActivityTodo } from '@/components/Todos/todoSelectors';
import type { TripData } from '@/types/trip';
import { JournalTab } from '../JournalTab';
import { activity, entry, journalTrip, makeClient, media, NOTE, signedUrls, stop, tripOf, video, waypoint, withClient } from './fixtures';

const useSigned = vi.hoisted(() => vi.fn());
const writeVisitFields = vi.hoisted(() => vi.fn());
const signMediaPaths = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/useSignedMediaUrls', () => ({ useSignedMediaUrls: useSigned }));
vi.mock('@/services/supabaseService', () => ({ signMediaPaths, writeVisitFields }));
// The visit form loads nothing from Places, but it is not under test here.
vi.mock('@/components/Editing/VisitDetailsModal', () => ({ VisitDetailsModal: () => null }));

const reportFailure = vi.fn();

const dumplingsTodo: ActivityTodo = {
  today: '2026-12-12',
  todo: { todo_id: 'td1', title: 'Book the table', done: false, activity_id: 'a2' },
};
const bridgeTodo: ActivityTodo = {
  today: '2026-12-12',
  todo: { todo_id: 'td2', title: 'Not shown', done: false, activity_id: 'w1' },
};

const handlers = () => ({
  onDeleteActivity: vi.fn(),
  onDeleteWaypoint: vi.fn(),
  onEditActivity: vi.fn(),
  onEditWaypoint: vi.fn(),
});

const renderTab = (trip: TripData = journalTrip(), props: Partial<React.ComponentProps<typeof JournalTab>> = {}) => {
  const client = makeClient(trip);
  const all = {
    ...handlers(),
    onItemDone: vi.fn(),
    onSelect: vi.fn(),
    selectedActivityId: null,
    stopId: 's1',
    todoByActivity: { a2: dumplingsTodo, w1: bridgeTodo },
    trip,
    tripId: 't1',
    ...props,
  };
  const view = render(<JournalTab {...all} />, { wrapper: withClient(client) });
  return { ...all, container: view.container };
};

const eventKeys = (container: HTMLElement) =>
  [...container.querySelectorAll('[data-event-key]')].map((el) => el.getAttribute('data-event-key'));

const originalTZ = process.env.TZ;

beforeEach(() => {
  reportFailure.mockReset();
  writeVisitFields.mockReset();
  useSigned.mockReset();
  signMediaPaths.mockReset();
  signMediaPaths.mockResolvedValue({ 't1/m2/preview.mp4': 'https://signed.test/t1/m2/preview.mp4' });
  // jsdom does not implement media playback.
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  useSigned.mockReturnValue({ urls: signedUrls(journalTrip()), reportFailure, exhausted: false });
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  // Unmount while pause is still stubbed: jsdom's own would complain.
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  if (originalTZ === undefined) {
    Reflect.deleteProperty(process.env, 'TZ');
  } else {
    process.env.TZ = originalTZ;
  }
});

describe('JournalTab rail', () => {
  it('renders one heading per day, with the events in rail order', () => {
    const { container } = renderTab();

    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Sat 12 Dec', 'Sun 13 Dec']);
    expect(eventKeys(container)).toEqual(['activity:a1', 'activity:a2', 'waypoint:w1', 'entry:e1', 'entry:e2']);
  });

  it('leaves planned items out of the rail', () => {
    renderTab();

    expect(screen.queryByText('Tea house')).not.toBeInTheDocument();
  });

  it('shows an entry with its time, duration, place, source and the whole note', () => {
    renderTab();

    expect(screen.getByRole('heading', { name: 'Drone show over the river' })).toBeInTheDocument();
    expect(screen.getByText(/19:30/)).toBeInTheDocument();
    expect(screen.getByText(/1h 30m/)).toBeInTheDocument();
    expect(screen.getByText(/The Bund/)).toBeInTheDocument();
    expect(screen.getByText('from Hermes')).toBeInTheDocument();
    // As written: never truncated, never restyled into meta.
    const note = screen.getByText(NOTE);
    expect(note.className).not.toMatch(/line-clamp|truncate/);
  });

  it('puts media that has no parent under "More from the day"', () => {
    renderTab();

    const heading = screen.getByRole('heading', { name: 'More from the day' });
    const strip = heading.parentElement as HTMLElement;
    expect(within(strip).getAllByRole('button')).toHaveLength(1);
  });

  it('marks a visit with a check and an entry with a ring, in words as well as shape', () => {
    renderTab();

    expect(screen.getAllByRole('img', { name: 'Visit' })).toHaveLength(3);
    expect(screen.getAllByRole('img', { name: 'Journal entry' })).toHaveLength(2);
  });

  it('draws entries as plain text without onSelectEntry', () => {
    renderTab();

    expect(screen.getByRole('heading', { name: 'Drone show over the river' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Drone show over the river' })).not.toBeInTheDocument();
  });

  it('turns an entry into a button when onSelectEntry is given, and reports its id', async () => {
    const onSelectEntry = vi.fn();
    renderTab(journalTrip(), { onSelectEntry });

    await userEvent.setup().click(screen.getByRole('button', { name: 'Drone show over the river' }));

    expect(onSelectEntry).toHaveBeenCalledWith('e1');
  });

  it('renders the actions slot for an entry and for its media', async () => {
    renderTab(journalTrip(), {
      renderEntryActions: (e) => <button type="button">Tidy {e.entry_id}</button>,
      renderMediaActions: (m) => <button type="button">Tidy photo {m.media_id}</button>,
    });

    expect(screen.getByRole('button', { name: 'Tidy e1' })).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'The finale, video, 1:15' }));
    expect(screen.getByRole('button', { name: 'Tidy photo m2' })).toBeInTheDocument();
    await waitFor(() => expect(document.querySelector('video')).not.toBeNull());
  });
});

describe('JournalTab visit parity', () => {
  it('gives a done activity the controls Visited gave it', async () => {
    const user = userEvent.setup();
    const props = renderTab();
    const card = screen.getByLabelText('Dumplings, done');

    expect(within(card).getByLabelText('Mark "Dumplings" done')).toBeChecked();
    expect(within(card).getByLabelText('Log visit details')).toBeInTheDocument();

    await user.click(within(card).getByLabelText('Edit activity'));
    expect(props.onEditActivity).toHaveBeenCalledWith(expect.objectContaining({ activity_id: 'a2' }));

    await user.click(within(card).getByLabelText('Delete activity'));
    expect(props.onDeleteActivity).toHaveBeenCalledWith(expect.objectContaining({ activity_id: 'a2' }));

    await user.click(within(card).getByLabelText('Mark "Dumplings" done'));
    await waitFor(() => expect(writeVisitFields).toHaveBeenCalled());
  });

  it('gives a done waypoint the same controls', async () => {
    const user = userEvent.setup();
    const props = renderTab();
    const card = screen.getByLabelText('Old bridge, scenic waypoint, done');

    expect(within(card).getByLabelText('Mark "Old bridge" done')).toBeChecked();
    expect(within(card).getByLabelText('Log visit details')).toBeInTheDocument();

    await user.click(within(card).getByLabelText('Edit waypoint'));
    expect(props.onEditWaypoint).toHaveBeenCalledWith(expect.objectContaining({ activity_id: 'w1' }));

    await user.click(within(card).getByLabelText('Delete waypoint'));
    expect(props.onDeleteWaypoint).toHaveBeenCalledWith(expect.objectContaining({ activity_id: 'w1' }));
  });

  it('chips the linked activity only, never a waypoint', () => {
    renderTab();

    // Both a2 and w1 have a todo in the map; only the activity draws it.
    expect(screen.getAllByText('Ready now')).toHaveLength(1);
    expect(within(screen.getByLabelText('Dumplings, done')).getByText('Ready now')).toBeInTheDocument();
    expect(within(screen.getByLabelText('Old bridge, scenic waypoint, done')).queryByText(/Ready|Overdue|Opens/)).not.toBeInTheDocument();
  });

  it('hides edit and delete when the handlers are undefined, as they are offline', () => {
    renderTab(journalTrip(), {
      onDeleteActivity: undefined,
      onDeleteWaypoint: undefined,
      onEditActivity: undefined,
      onEditWaypoint: undefined,
    });

    expect(screen.queryByLabelText('Edit activity')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Delete activity')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Edit waypoint')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Delete waypoint')).not.toBeInTheDocument();
    // Untick and the visit form still work offline.
    expect(screen.getAllByLabelText('Log visit details')).toHaveLength(3);
  });

  it('selects a visit through onSelect and marks the selected one', async () => {
    const props = renderTab(journalTrip(), { selectedActivityId: 'a1' });

    expect(screen.getByLabelText('Bund walk, done, selected')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByLabelText('Dumplings, done'));
    expect(props.onSelect).toHaveBeenCalledWith('a2');
  });
});

describe('JournalTab thumbnails', () => {
  it('names a thumbnail by its caption, or by its place in the event', () => {
    const trip = tripOf([stop()], {
      entries: [entry('e1', '2026-12-12', { title: 'Drone show over the river' })],
      media: [
        media('m1', '2026-12-12', { entry_id: 'e1', caption: 'Lanterns', taken_at: '2026-12-12 19:00' }),
        media('m2', '2026-12-12', { entry_id: 'e1', taken_at: '2026-12-12 19:10' }),
      ],
    });
    useSigned.mockReturnValue({ urls: signedUrls(trip), reportFailure, exhausted: false });
    renderTab(trip);

    expect(screen.getByRole('button', { name: 'Lanterns' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Photo 2 of Drone show over the river' })).toBeInTheDocument();
  });

  it('labels a video thumbnail with its length as m:ss', () => {
    renderTab();

    const thumb = screen.getByRole('button', { name: 'The finale, video, 1:15' });
    expect(within(thumb).getByText('1:15')).toBeInTheDocument();
  });

  it('draws a captioned or plain photo from its signed display copy, lazily', () => {
    renderTab();

    const img = screen.getByRole('button', { name: 'Photo 1 of Drone show over the river' }).querySelector('img');
    expect(img).not.toBeNull();
    expect(img).toHaveAttribute('src', 'https://signed.test/t1/m1/display.jpg');
    expect(img).toHaveAttribute('loading', 'lazy');
    expect(img).toHaveAttribute('decoding', 'async');
  });

  it('asks for one refresh when a path is missing from the signed result', () => {
    const urls = signedUrls(journalTrip());
    delete urls['t1/m1/display.jpg'];
    useSigned.mockReturnValue({ urls, reportFailure, exhausted: false });
    renderTab();

    expect(reportFailure).toHaveBeenCalled();
    const thumb = screen.getByRole('button', { name: 'Photo 1 of Drone show over the river' });
    expect(within(thumb).getByTestId('media-placeholder')).toBeInTheDocument();
  });

  it('asks for a refresh when an image fails to load, and shows the placeholder meanwhile', () => {
    renderTab();
    expect(reportFailure).not.toHaveBeenCalled();

    const thumb = screen.getByRole('button', { name: 'Photo 1 of Drone show over the river' });
    fireEvent.error(thumb.querySelector('img') as HTMLImageElement);

    expect(reportFailure).toHaveBeenCalled();
    expect(within(thumb).getByTestId('media-placeholder')).toBeInTheDocument();
  });

  it('shows placeholders and calls nothing more once the refresh is spent', () => {
    const urls = signedUrls(journalTrip());
    delete urls['t1/m1/display.jpg'];
    useSigned.mockReturnValue({ urls, reportFailure, exhausted: true });
    renderTab();

    const missing = screen.getByRole('button', { name: 'Photo 1 of Drone show over the river' });
    expect(within(missing).getByTestId('media-placeholder')).toBeInTheDocument();

    const other = screen.getByRole('button', { name: 'Photo 1 of Sat 12 Dec' });
    fireEvent.error(other.querySelector('img') as HTMLImageElement);
    expect(within(other).getByTestId('media-placeholder')).toBeInTheDocument();

    expect(reportFailure).not.toHaveBeenCalled();
  });

  it('shows placeholders offline when nothing was signed, without asking for a refresh', () => {
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    useSigned.mockReturnValue({ urls: {}, reportFailure, exhausted: false });
    renderTab();

    expect(screen.getAllByTestId('media-placeholder')).toHaveLength(3);
    expect(reportFailure).not.toHaveBeenCalled();
  });

  it('asks the one shared hook for every display path of the stop, and nothing else', () => {
    renderTab();

    expect(useSigned).toHaveBeenCalledWith(['t1/m1/display.jpg', 't1/m2/display.jpg', 't1/m3/display.jpg']);
  });
});

describe('JournalTab scroll to today', () => {
  const reduceMotion = (matches: boolean) => {
    window.matchMedia = vi.fn().mockReturnValue({ matches }) as unknown as typeof window.matchMedia;
  };

  afterEach(() => {
    Reflect.deleteProperty(window, 'matchMedia');
  });

  it('scrolls the trip-local today heading into view, whatever the device zone says', () => {
    // 16:30Z is still 12 Dec in Zurich and already 13 Dec in Shanghai.
    process.env.TZ = 'Europe/Zurich';
    vi.setSystemTime(new Date('2026-12-12T16:30:00Z'));
    reduceMotion(false);
    renderTab();

    const scroll = Element.prototype.scrollIntoView as ReturnType<typeof vi.fn>;
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.contexts[0]).toBe(screen.getByRole('heading', { name: 'Sun 13 Dec' }));
    expect(scroll).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
  });

  it('jumps without animating under reduced motion', () => {
    vi.setSystemTime(new Date('2026-12-12T16:30:00Z'));
    reduceMotion(true);
    renderTab();

    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto', block: 'start' });
  });

  it('scrolls to what was just ticked instead, and greets only that', () => {
    vi.setSystemTime(new Date('2026-12-12T16:30:00Z'));
    reduceMotion(false);
    const { container } = renderTab(journalTrip(), { arrivedIds: ['a2'] });

    const scroll = Element.prototype.scrollIntoView as ReturnType<typeof vi.fn>;
    const arrived = container.querySelector('[data-event-key="activity:a2"]');
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.contexts[0]).toBe(arrived);
    expect(scroll).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
    expect([...container.querySelectorAll('.journal-arrive')]).toEqual([arrived]);
  });

  it('opens at the entry the full journal left selected, before today', () => {
    vi.setSystemTime(new Date('2026-12-12T16:30:00Z'));
    renderTab(journalTrip(), { selectedEntryId: 'e1' });

    const scroll = vi.mocked(Element.prototype.scrollIntoView);
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.contexts[0]).toHaveAttribute('data-event-key', 'entry:e1');
  });

  it('does not scroll when today is not in this stop', () => {
    vi.setSystemTime(new Date('2026-12-30T12:00:00Z'));
    renderTab();

    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  });
});

describe('JournalTab states', () => {
  it('shows the empty state only when there are no events and no loose media', () => {
    renderTab(tripOf([stop()], { entries: [], media: [] }));

    expect(screen.getByText(/Nothing here yet/)).toBeInTheDocument();
    expect(screen.getByText(/Tell Hermes how the day went/)).toBeInTheDocument();
  });

  it('renders a stop with only loose media as a rail, not as empty', () => {
    const trip = tripOf([stop()], { entries: [], media: [media('m1', '2026-12-13'), video('m2', '2026-12-13')] });
    useSigned.mockReturnValue({ urls: signedUrls(trip), reportFailure, exhausted: false });
    renderTab(trip);

    expect(screen.queryByText(/Nothing here yet/)).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Sun 13 Dec' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'More from the day' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /of Sun 13 Dec/ })).toHaveLength(2);
  });

  it('shows visits and a "not loaded yet" line when the journal has never loaded', () => {
    const trip = journalTrip();
    trip.journal_entries = undefined;
    trip.journal_media = undefined;
    useSigned.mockReturnValue({ urls: {}, reportFailure, exhausted: false });
    renderTab(trip);

    expect(screen.getByLabelText('Dumplings, done')).toBeInTheDocument();
    expect(screen.getByText("Hermes's entries and photos will appear once the app is back online.")).toBeInTheDocument();
    expect(screen.queryByText(/Nothing here yet/)).not.toBeInTheDocument();
  });

  it('never calls the empty state "not loaded" once entries exist, even with none', () => {
    renderTab(tripOf([stop()], { entries: [], media: [] }));

    expect(screen.queryByText(/appear once the app is back online/)).not.toBeInTheDocument();
  });

  it('shows only the not-loaded line for a never-loaded stop with no visits', () => {
    const trip = tripOf([stop()]);
    useSigned.mockReturnValue({ urls: {}, reportFailure, exhausted: false });
    renderTab(trip);

    expect(screen.getByText(/appear once the app is back online/)).toBeInTheDocument();
    expect(screen.queryByText(/Nothing here yet/)).not.toBeInTheDocument();
  });

  it('keeps an activity and a waypoint with the same id apart', () => {
    const trip = tripOf([
      stop({
        activities: [activity('x1', { activity_name: 'Museum', status: { done: true }, visited_at: '2026-12-12 10:00' })],
        scenic_waypoints: [waypoint('x1', { activity_name: 'Lookout', status: { done: true }, visited_at: '2026-12-12 10:00' })],
      }),
    ]);
    useSigned.mockReturnValue({ urls: {}, reportFailure, exhausted: false });
    const { container } = renderTab(trip);

    expect(screen.getByLabelText('Museum, done')).toBeInTheDocument();
    expect(screen.getByLabelText('Lookout, scenic waypoint, done')).toBeInTheDocument();
    expect(eventKeys(container)).toEqual(['activity:x1', 'waypoint:x1']);
  });

  it('lists undated visits last under "No date"', () => {
    const trip = tripOf(
      [
        stop({
          activities: [
            activity('a1', { activity_name: 'Museum', status: { done: true } }),
            activity('a2', { activity_name: 'Ramen', order: 1, status: { done: true }, visited_at: '2026-12-12 10:00' }),
          ],
        }),
      ],
      { entries: [], media: [] }
    );
    useSigned.mockReturnValue({ urls: {}, reportFailure, exhausted: false });
    renderTab(trip);

    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Sat 12 Dec', 'No date']);
  });
});

describe('JournalTab link to the full journal', () => {
  const href = () => screen.getByRole('link', { name: 'Read the whole trip' }).getAttribute('href');

  it('opens at the first day of the stop, or at today when the stop holds it', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-30T12:00:00Z'));
    renderTab();
    expect(href()).toBe('/trips/t1/journal#2026-12-12');
    cleanup();

    vi.setSystemTime(new Date('2026-12-13T04:00:00Z'));
    renderTab();
    expect(href()).toBe('/trips/t1/journal#2026-12-13');
  });

  it('opens at the undated group when the stop has nothing else', () => {
    renderTab(tripOf([stop({ activities: [activity('a1', { status: { done: true } })] })], { entries: [], media: [] }));
    expect(href()).toBe('/trips/t1/journal#undated');
  });

  it('names no day when the stop has nothing yet', () => {
    renderTab(tripOf([stop()], { entries: [], media: [] }));
    expect(href()).toBe('/trips/t1/journal');
  });
});

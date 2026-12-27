import { QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createRef, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/Layout/Toast';
import type { AppState } from '@/contexts/AppStateContext';
import type { TripData } from '@/types/trip';
import { JournalStory, type JournalStoryHandle } from '../JournalStory';
import { activity, entry, makeClient, media, NOTE, stop, tripOf, video } from './fixtures';

const useSigned = vi.hoisted(() => vi.fn());
const online = vi.hoisted(() => ({ value: true }));
const today = vi.hoisted(() => ({ value: '' }));
const app = vi.hoisted(() => ({ dispatch: vi.fn(), state: {} as Partial<AppState> }));
vi.mock('@/hooks/useSignedMediaUrls', () => ({ useSignedMediaUrls: useSigned }));
vi.mock('@/hooks/useTripToday', () => ({ useTripToday: () => today.value }));
vi.mock('@/hooks/useOnlineStatus', () => ({ useOnlineStatus: () => online.value }));
vi.mock('@/contexts/AppStateContext', () => ({ useAppStateContext: () => app }));
vi.mock('@/services/supabaseService', () => ({ signMediaPaths: vi.fn().mockResolvedValue({}) }));

// jsdom has no layout, so the test says which row a scroll brings to the reading line:
// the rows before it end above the line, and it and the rest below.
let atLine: string | null = null;
const cross = (key: string) =>
  act(() => {
    atLine = key;
    window.dispatchEvent(new Event('scroll'));
  });
const settle = (ms = 200) => act(() => vi.advanceTimersByTime(ms));

// Chongqing 11-14, Chengdu 14-16. The 14th is shared: a morning visit in the first, an evening entry in the second.
const storyTrip = (): TripData =>
  tripOf(
    [
      stop({
        activities: [
          activity('a1', {
            activity_name: 'Hongya Cave',
            location: { address: '88 Jialing Rd', lat: 29.56, lng: 106.58 },
            remarks: NOTE,
            status: { done: true },
            visit_duration_minutes: 90,
            visited_at: '2026-12-11 09:40',
          }),
          activity('a2', {
            activity_name: 'Hotpot',
            location: { lat: 29.5, lng: 106.5 },
            status: { done: true },
            visited_at: '2026-12-14 08:00',
          }),
          activity('a3', { activity_name: 'Never went' }),
          activity('a4', { activity_name: 'Some museum', status: { done: true } }),
        ],
        date: { from: '2026-12-11', to: '2026-12-14' },
        name: 'Chongqing',
        stop_id: 's1',
      }),
      stop({ date: { from: '2026-12-14', to: '2026-12-16' }, name: 'Chengdu', stop_id: 's2' }),
    ],
    {
      entries: [
        entry('e1', '2026-12-14', {
          place: { lat: 30.6, lng: 104, name: 'Tianfu Square' },
          source: 'hermes',
          time: '20:00',
          title: 'Drone show',
        }),
        entry('e2', '2026-12-15', { title: 'Slow morning' }),
      ],
      media: [
        media('m1', '2026-12-14', { caption: 'The finale', entry_id: 'e1', height: 1000, width: 2000 }),
        video('m2', '2026-12-14', { entry_id: 'e1' }),
        media('m3', '2026-12-15'),
      ],
    }
  );

const handle = createRef<JournalStoryHandle>();
const onEndChange = vi.fn();
const onFollow = vi.fn();
const ui = (trip: TripData, path: string) => (
  <MemoryRouter initialEntries={[path]}>
    <JournalStory onEndChange={onEndChange} onFollow={onFollow} ref={handle} trip={trip} tripId="t1" />
  </MemoryRouter>
);
const renderStory = (trip = storyTrip(), path = '/trips/t1/journal') => {
  const client = makeClient(trip);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
  const view = render(ui(trip, path), { wrapper });
  return { ...view, refetch: () => view.rerender(ui(structuredClone(trip), path)) };
};

const scrollIntoView = vi.fn();
const days = () => screen.getByRole('navigation', { name: 'Days' });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  atLine = null;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const keys = [...document.querySelectorAll('[data-story-key]')].map((row) => row.getAttribute('data-story-key'));
    return { bottom: keys.indexOf(this.getAttribute('data-story-key')) < keys.indexOf(atLine) ? 0 : 9999 } as DOMRect;
  });
  Element.prototype.scrollIntoView = scrollIntoView;
  scrollIntoView.mockClear();
  app.dispatch.mockClear();
  onEndChange.mockClear();
  onFollow.mockClear();
  app.state = { currentBase: 's1', selectedActivity: null, selectedJournalEntry: null };
  online.value = true;
  today.value = '2026-12-24';
  useSigned.mockReset();
  useSigned.mockImplementation((paths: string[]) => ({
    exhausted: false,
    reportFailure: vi.fn(),
    urls: Object.fromEntries(paths.map((path) => [path, `https://signed.test/${path}`])),
  }));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('JournalStory reading', () => {
  it('shows every stop in order, each event once, and nothing that did not happen', () => {
    const { container } = renderStory();

    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Chongqing',
      'Chengdu',
      'And that was the trip.',
    ]);
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'Fri 11 Dec',
      'Mon 14 DecChongqing to Chengdu',
      'Tue 15 Dec',
      'No date',
    ]);
    expect([...container.querySelectorAll('[data-story-key]')].map((row) => row.getAttribute('data-story-key'))).toEqual([
      'activity:a1',
      'activity:a2',
      'entry:e1',
      'entry:e2',
      'loose:2026-12-15',
      'activity:a4',
      'end',
    ]);
    expect(screen.queryByText('Never went')).not.toBeInTheDocument();
  });

  it('heads the page with the trip, its dates and what it holds', () => {
    renderStory();
    expect(screen.getByRole('heading', { level: 1, name: 'China' })).toBeInTheDocument();
    expect(screen.getByText('11 - 20 Dec 2026 · 5 moments · 2 photos · 1 video')).toBeInTheDocument();
  });

  it('gives a visit and an entry their time, duration, whole note, place and source', () => {
    renderStory();
    const visit = screen.getByRole('button', { name: 'Hongya Cave' }).closest('li') as HTMLElement;
    expect(within(visit).getByText('09:40 · 1h 30m')).toBeInTheDocument();
    expect(within(visit).getByText(NOTE)).toBeInTheDocument();
    expect(within(visit).getByText(/88 Jialing Rd/)).toBeInTheDocument();
    expect(within(visit).getByRole('img', { name: 'Visit' })).toBeInTheDocument();

    const show = screen.getByRole('button', { name: 'Drone show' }).closest('li') as HTMLElement;
    expect(within(show).getByText('from Hermes')).toBeInTheDocument();
    expect(within(show).getByRole('img', { name: 'Journal entry' })).toBeInTheDocument();
  });

  it('keeps the shape of a photo, falls back to 4:3, and shows the caption', () => {
    renderStory();
    const wide = screen.getByRole('button', { name: 'The finale' });
    expect(wide).toHaveStyle({ aspectRatio: '2' });
    expect(wide.closest('figure')).toHaveStyle({ maxWidth: '960px' });
    expect(within(wide.closest('figure') as HTMLElement).getByText('The finale')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Video 2 of Drone show/ }).closest('figure')).toHaveStyle({ maxWidth: '640px' });
  });

  it('signs each day on its own', () => {
    renderStory();
    const signed = new Set(useSigned.mock.calls.map(([paths]) => paths.join()));
    expect(signed).toEqual(new Set(['', 't1/m1/display.jpg,t1/m2/display.jpg', 't1/m3/display.jpg']));
  });

  it('says so when the trip has no journal, or has not loaded it', () => {
    renderStory(tripOf([stop()], { entries: [], media: [] }));
    expect(screen.getByText(/Nothing here yet/)).toBeInTheDocument();
    cleanup();
    renderStory(tripOf([stop()]));
    expect(screen.getByText(/once the app is back online/)).toBeInTheDocument();
  });

  it('offers the tidy controls on entries only, and disables them offline', () => {
    renderStory();
    expect(screen.getByRole('button', { name: 'Edit Drone show' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /Edit Hongya/ })).not.toBeInTheDocument();
    cleanup();
    online.value = false;
    renderStory();
    expect(screen.getByRole('button', { name: 'Edit Drone show' })).toBeDisabled();
  });
});

describe('JournalStory days', () => {
  it('lists the days under their stops and links back to the map', () => {
    renderStory();
    expect(within(days()).getByRole('link', { name: 'Back to map' })).toHaveAttribute('href', '/trips/t1');
    expect(
      within(days())
        .getAllByRole('link')
        .slice(1)
        .map((link) => link.getAttribute('href'))
    ).toEqual(['#2026-12-11', '#2026-12-14', '#2026-12-15', '#undated'].map((hash) => `/trips/t1/journal${hash}`));
  });

  it('opens at the day in the address, with focus there', () => {
    renderStory(storyTrip(), '/trips/t1/journal#2026-12-14');
    const day = screen.getByRole('region', { name: /Mon 14 Dec/ });
    expect(day).toHaveFocus();
    expect(scrollIntoView.mock.contexts).toContain(day);
  });

  it('jumps again when the same day is picked twice', () => {
    renderStory();
    const jumps = () => scrollIntoView.mock.contexts.filter((el) => (el as Element).id === '2026-12-15').length;
    fireEvent.click(within(days()).getByRole('link', { name: 'Tue 15 Dec' }));
    fireEvent.click(within(days()).getByRole('link', { name: 'Tue 15 Dec' }));
    expect(jumps()).toBe(2);
  });

  it('marks the day being read, starting with the first', () => {
    renderStory();
    const current = () =>
      within(days())
        .getAllByRole('link', { current: true })
        .map((link) => link.textContent);
    expect(current()).toEqual(['Fri 11 Dec']);
    cross('loose:2026-12-15');
    expect(current()).toEqual(['Tue 15 Dec']);
  });
});

describe('JournalStory anniversary', () => {
  const link = () => screen.queryByRole('link', { name: /ago today/ });

  it('leads to the day the trip had on this date, a year or more ago', () => {
    today.value = '2027-12-15';
    const { unmount } = renderStory();
    expect(link()).toHaveTextContent('A year ago today, the trip was in Chengdu.');
    expect(link()).toHaveAttribute('href', '/trips/t1/journal#2026-12-15');
    unmount();
    today.value = '2029-12-11';
    renderStory();
    expect(link()).toHaveTextContent('3 years ago today, the trip was in Chongqing.');
  });

  it.each(['2026-12-15', '2027-12-12', '2027-01-15'])('says nothing on %s', (date) => {
    today.value = date;
    renderStory();
    expect(link()).not.toBeInTheDocument();
  });

  it('does not place the trip anywhere on a day outside its stops', () => {
    today.value = '2027-12-20';
    renderStory(tripOf([stop({ date: { from: '2026-12-11', to: '2026-12-14' } })], { entries: [entry('e1', '2026-12-20')], media: [] }));
    expect(link()).not.toBeInTheDocument();
  });
});

describe('JournalStory ending', () => {
  it('signs off once the trip is over, and leads back to the first day', () => {
    renderStory();
    const end = screen.getByRole('region', { name: 'And that was the trip.' });
    expect(end).toHaveTextContent('There it is on the map, Chongqing to Chengdu.');
    expect(within(end).getByRole('link', { name: 'Read it again from the start' })).toHaveAttribute('href', '/trips/t1/journal#2026-12-11');
  });

  it('does not call a trip finished while it is running', () => {
    today.value = '2026-12-16';
    renderStory();
    expect(screen.getByRole('region', { name: "That's the trip so far." })).toBeInTheDocument();
  });

  it('has no sign-off on an empty journal', () => {
    renderStory(tripOf([stop()], { entries: [], media: [] }));
    expect(screen.queryByText(/the trip/)).not.toBeInTheDocument();
  });

  it('asks for the whole trip only when the reader stops there, and keeps the last place selected', () => {
    renderStory();
    settle();
    app.dispatch.mockClear();
    cross('end');
    expect(onEndChange).not.toHaveBeenCalledWith(true);
    settle();
    expect(onEndChange).toHaveBeenLastCalledWith(true);
    expect(app.dispatch).not.toHaveBeenCalled();
    expect(within(days()).getByRole('link', { current: true })).toHaveTextContent('No date');

    cross('entry:e1');
    settle();
    expect(onEndChange).toHaveBeenLastCalledWith(false);
  });

  it('gives the map back when the reader leaves from the end', () => {
    const { unmount } = renderStory();
    cross('end');
    settle();
    unmount();
    expect(onEndChange).toHaveBeenLastCalledWith(false);
  });
});

describe('JournalStory and the map', () => {
  const calls = () => app.dispatch.mock.calls.map(([action]) => [action.type, action.payload]);
  // Past the first event, which counts as read from the start.
  const renderSettled = (trip?: TripData) => {
    const view = renderStory(trip);
    settle();
    app.dispatch.mockClear();
    return view;
  };

  it('starts at the first event', () => {
    renderStory();
    settle();
    expect(calls()).toEqual([['SELECT_ACTIVITY', 'a1']]);
  });

  it('waits for the page to be still, however long one event takes to scroll past', () => {
    renderSettled();
    cross('activity:a2');
    for (let i = 0; i < 5; i++) {
      settle(150);
      act(() => {
        window.dispatchEvent(new Event('scroll'));
      });
    }
    expect(app.dispatch).not.toHaveBeenCalled();
    settle();
    expect(calls()).toEqual([['SELECT_ACTIVITY', 'a2']]);
  });

  it('moves to the stop of the event first, since that clears the selection', () => {
    renderSettled();
    cross('entry:e1');
    settle();
    expect(calls()).toEqual([
      ['SELECT_BASE', 's2'],
      ['SELECT_JOURNAL_ENTRY', 'e1'],
    ]);
  });

  it('clears the selection on something with no place', () => {
    app.state = { ...app.state, currentBase: 's2' };
    renderSettled();
    cross('loose:2026-12-15');
    settle();
    cross('entry:e2');
    settle();
    expect(calls()).toEqual([
      ['SELECT_JOURNAL_ENTRY', null],
      ['SELECT_JOURNAL_ENTRY', null],
    ]);
  });

  it('lets a click win over a follow that is still waiting', () => {
    renderSettled();
    cross('entry:e1');
    settle(100);
    fireEvent.click(screen.getByRole('button', { name: 'Hotpot' }));
    settle(1000);
    expect(calls()).toEqual([['SELECT_ACTIVITY', 'a2']]);

    cross('entry:e2');
    settle();
    expect(calls()).toContainEqual(['SELECT_BASE', 's2']);
  });

  it('marks the selected place, and a refetch leaves it alone', () => {
    const { refetch } = renderSettled();
    fireEvent.click(screen.getByRole('button', { name: 'Hotpot' }));
    app.state = { ...app.state, selectedActivity: 'a2' };
    app.dispatch.mockClear();
    refetch();
    settle(1000);
    expect(app.dispatch).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Hotpot' }).closest('li')).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('button', { name: 'Hongya Cave' }).closest('li')).not.toHaveAttribute('aria-current');
  });

  it('brings the event of a marker to the reader, and keeps it when the line lands beside it', () => {
    renderSettled();
    let found: boolean | undefined;
    act(() => {
      found = handle.current?.showItem('a2');
    });
    cross('entry:e1');
    settle(1000);
    expect(found).toBe(true);
    expect(scrollIntoView.mock.contexts.at(-1)).toHaveAttribute('data-story-key', 'activity:a2');
    expect(calls()).toEqual([['SELECT_ACTIVITY', 'a2']]);
    expect(handle.current?.showItem('a3')).toBe(false);
  });

  it('takes a stop marker to the first event of that stop, not to its chapter', () => {
    renderSettled();
    act(() => {
      handle.current?.showStop('s2');
    });
    expect(scrollIntoView.mock.contexts.at(-1)).toHaveAttribute('data-story-key', 'entry:e1');
    expect(calls()).toEqual([
      ['SELECT_BASE', 's2'],
      ['SELECT_JOURNAL_ENTRY', 'e1'],
    ]);
    expect(handle.current?.showStop('nowhere')).toBe(false);
  });

  it('keeps the address on the day being read, and names none at the top', () => {
    vi.stubGlobal('scrollY', 500);
    renderSettled();
    cross('entry:e2');
    settle();
    expect(window.location.hash).toBe('#2026-12-15');

    vi.stubGlobal('scrollY', 0);
    cross('activity:a1');
    settle();
    expect(window.location.hash).toBe('');
  });

  // The 15th is short: at the top of the window it all sits above the reading line.
  it('stays on a day it jumped to, even when the line is already on the next one', () => {
    vi.stubGlobal('scrollY', 500);
    renderSettled();
    fireEvent.click(within(days()).getByRole('link', { name: 'Tue 15 Dec' }));
    cross('activity:a4');
    settle(1000);
    expect(within(days()).getByRole('link', { current: true })).toHaveTextContent('Tue 15 Dec');
    expect(window.location.hash).toBe('#2026-12-15');
    expect(calls().at(-1)).toEqual(['SELECT_JOURNAL_ENTRY', null]);

    cross('activity:a4');
    settle();
    expect(within(days()).getByRole('link', { current: true })).toHaveTextContent('No date');
  });

  // On a reload the trip page picks its own starting stop in the same commit, which clears a selection made then.
  it('selects the first event of the day in the address, after the page has set its stop', () => {
    renderStory(storyTrip(), '/trips/t1/journal#2026-12-15');
    expect(app.dispatch).not.toHaveBeenCalled();
    app.state = { ...app.state, currentBase: 's1' };
    settle();
    expect(calls()).toEqual([
      ['SELECT_BASE', 's2'],
      ['SELECT_JOURNAL_ENTRY', null],
    ]);
  });

  it('selects the day again when it is picked after an unvisited marker', () => {
    renderSettled();
    act(() => {
      handle.current?.showItem('a3');
    });
    settle();
    fireEvent.click(within(days()).getByRole('link', { name: 'Fri 11 Dec' }));
    settle();
    expect(calls()).toEqual([['SELECT_ACTIVITY', 'a1']]);
  });

  it('drops a waiting follow when a marker has nothing in the journal', () => {
    renderSettled();
    cross('entry:e1');
    settle(100);
    act(() => {
      handle.current?.showItem('a3');
    });
    settle(1000);
    expect(app.dispatch).not.toHaveBeenCalled();
  });

  it('selects again when an edit moves the event being read to another stop', () => {
    const trip = storyTrip();
    const { rerender } = renderSettled(trip);
    cross('entry:e1');
    settle();
    app.state = { ...app.state, currentBase: 's2', selectedJournalEntry: 'e1' };
    app.dispatch.mockClear();
    const edited = structuredClone(trip);
    edited.journal_entries = edited.journal_entries?.map((e) => (e.entry_id === 'e1' ? { ...e, stop_id: 's1' } : e));
    rerender(ui(edited, '/trips/t1/journal'));
    settle();
    expect(calls()).toEqual([
      ['SELECT_BASE', 's1'],
      ['SELECT_JOURNAL_ENTRY', 'e1'],
    ]);
  });

  it('keeps the other days of a chapter mounted when its first day empties', () => {
    const trip = storyTrip();
    trip.journal_entries = [...(trip.journal_entries ?? []), entry('e0', '2026-12-10')];
    const { rerender } = renderStory(trip);
    const day = document.getElementById('2026-12-11');
    rerender(ui(storyTrip(), '/trips/t1/journal'));
    expect(document.getElementById('2026-12-10')).toBeNull();
    expect(document.getElementById('2026-12-11')).toBe(day);
  });

  it('hands the map the placed events before, at and after the one being read', () => {
    renderStory();
    settle();
    expect(onFollow.mock.calls).toEqual([[['activity:a1', 'activity:a2']]]);
    cross('activity:a2');
    settle();
    expect(onFollow).toHaveBeenLastCalledWith(['activity:a1', 'activity:a2', 'entry:e1']);
    cross('loose:2026-12-15');
    settle();
    expect(onFollow).toHaveBeenLastCalledWith(['entry:e1']);
    expect(onFollow).toHaveBeenCalledTimes(3);
  });

  it('lets go of the map for a marker with nothing in the journal, and on leaving', () => {
    const { unmount } = renderSettled();
    act(() => {
      handle.current?.showItem('a3');
    });
    expect(onFollow).toHaveBeenLastCalledWith(null);
    onFollow.mockClear();
    unmount();
    expect(onFollow.mock.calls).toEqual([[null]]);
  });

  it('follows once more when an edit changes a neighbour, and not when it changes nothing on the map', () => {
    const trip = storyTrip();
    const { rerender } = renderSettled(trip);
    cross('activity:a2');
    settle();
    onFollow.mockClear();
    const renamed = structuredClone(trip);
    renamed.journal_entries = renamed.journal_entries?.map((e) => ({ ...e, note: 'Edited' }));
    rerender(ui(renamed, '/trips/t1/journal'));
    settle(1000);
    expect(onFollow).not.toHaveBeenCalled();

    rerender(ui({ ...trip, journal_entries: trip.journal_entries?.filter((e) => e.entry_id !== 'e1') }, '/trips/t1/journal'));
    settle(1000);
    expect(onFollow.mock.calls).toEqual([[['activity:a1', 'activity:a2']]]);
  });

  it('shows the event of an entry marker', () => {
    renderSettled();
    act(() => {
      handle.current?.showItem('e1');
    });
    expect(calls()).toEqual([
      ['SELECT_BASE', 's2'],
      ['SELECT_JOURNAL_ENTRY', 'e1'],
    ]);
  });

  describe('when the width changes', () => {
    let resize: () => void;
    let width: number;
    const scrollBy = vi.fn((_x: number, y: number) => {
      vi.stubGlobal('scrollY', window.scrollY + y);
      window.dispatchEvent(new Event('scroll'));
    });
    // The first photo of the show, and everything else out of the way above the line.
    const photo = { bottom: 0, height: 0, top: 0 };
    const isPhoto = (el: Element) => el.tagName === 'FIGURE' && Boolean(el.querySelector('[data-media-thumb="m1"]'));
    const narrowTo = (next: number, box: typeof photo) =>
      act(() => {
        width = next;
        Object.assign(photo, box);
        resize();
      });

    beforeEach(() => {
      width = 900;
      scrollBy.mockClear();
      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(callback: () => void) {
            resize = callback;
          }
          observe() {}
          disconnect() {}
        }
      );
      vi.stubGlobal('scrollBy', scrollBy);
      vi.stubGlobal('innerHeight', 1000);
      vi.stubGlobal('scrollY', 5000);
      vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(() => width);
      app.state = { ...app.state, currentBase: 's2' };
      renderSettled();
      cross('entry:e1');
      // The line is at 350px: 400px into a photo 800px high, which is half of it.
      Object.assign(photo, { bottom: 750, height: 800, top: -50 });
      const row = vi.mocked(Element.prototype.getBoundingClientRect).getMockImplementation() as () => DOMRect;
      vi.mocked(Element.prototype.getBoundingClientRect).mockImplementation(function (this: Element) {
        if (this.hasAttribute('data-story-key')) {
          return row.call(this);
        }
        return (isPhoto(this) ? photo : { bottom: 0, height: 20, top: -20 }) as DOMRect;
      });
      act(() => {
        window.dispatchEvent(new Event('scroll'));
      });
      settle();
      onFollow.mockClear();
    });

    it('keeps the point of the photo on the reading line, and the reading with it', () => {
      narrowTo(900, photo);
      expect(scrollBy).not.toHaveBeenCalled();
      // Half of 600 is 300px in, and the line is 650px in.
      narrowTo(700, { bottom: 300, height: 600, top: -300 });
      expect(scrollBy).toHaveBeenCalledWith(0, -350);
      settle(1000);
      expect(onFollow).not.toHaveBeenCalled();
    });

    it('reads on at once when the reader scrolls straight after', () => {
      narrowTo(700, { bottom: 300, height: 600, top: -300 });
      vi.stubGlobal('scrollY', 9000);
      cross('activity:a4');
      settle();
      expect(within(days()).getByRole('link', { current: true })).toHaveTextContent('No date');
    });

    it('stays at the top of the page', () => {
      vi.stubGlobal('scrollY', 0);
      narrowTo(700, { bottom: 300, height: 600, top: -300 });
      expect(scrollBy).not.toHaveBeenCalled();
    });
  });

  it('gives the sign-off back too when a marker has nothing in the journal', () => {
    renderSettled();
    cross('end');
    settle();
    act(() => {
      handle.current?.showItem('a3');
    });
    expect(onEndChange).toHaveBeenLastCalledWith(false);
  });

  it('leaves the title of an event with no place as plain text', () => {
    renderStory();
    expect(screen.queryByRole('button', { name: 'Slow morning' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 4, name: 'Slow morning' })).toBeInTheDocument();
  });
});

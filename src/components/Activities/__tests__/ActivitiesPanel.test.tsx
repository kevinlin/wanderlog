import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/Layout/Toast';
import { registerMutationDefaults } from '@/lib/mutationDefaults';
import { tripKeys } from '@/lib/queryClient';
import { signMediaPaths } from '@/services/supabaseService';
import type { ScenicWaypoint } from '@/types/map';
import type { Activity, Todo, TripData } from '@/types/trip';
import { ActivitiesPanel } from '../ActivitiesPanel';

vi.mock('@/services/supabaseService', () => ({ signMediaPaths: vi.fn(), writeVisitFields: vi.fn() }));
// The signed-URL query waits for a session, like every read hook.
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ session: { access_token: 'test' } }) }));
vi.mock('@/hooks/useWeather', () => ({
  useWeather: () => ({ weather: null, isStale: false, updatedAt: null }),
  // WeatherCard renders inside the expanded activities section and calls this.
  useWeatherDisplay: () => ({ description: 'Weather unavailable', icon: '🌤️', temperature: null, precipitation: null }),
}));
vi.mock('@/hooks/useScreenSize', () => ({ useScreenSize: () => ({ isMobile: false }) }));
vi.mock('@/hooks/useTripMutations', () => ({
  useCreateActivity: () => ({ mutate: vi.fn() }),
  useDeleteActivity: () => ({ mutate: vi.fn() }),
  useDeleteWaypoint: () => ({ mutate: vi.fn() }),
}));
vi.mock('@/services/placesService', () => ({
  PlacesService: { getInstance: () => ({ textSearchWithLocationBias: vi.fn().mockResolvedValue([]) }) },
}));
const dispatch = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/AppStateContext', () => ({
  useAppStateContext: () => ({
    state: { poiSearch: { query: '', results: [], loading: false, error: null } },
    dispatch,
  }),
}));
// The item editors load a Places search; none of them is under test here.
vi.mock('@/components/Editing/ActivityFormModal', () => ({ ActivityFormModal: () => null }));
vi.mock('@/components/Editing/AccommodationFormModal', () => ({ AccommodationFormModal: () => null }));
vi.mock('@/components/Editing/WaypointFormModal', () => ({ WaypointFormModal: () => null }));

const trip: TripData = {
  trip_id: 't1',
  trip_name: 'Japan',
  timezone: 'Asia/Tokyo',
  start_date: '2026-07-12',
  end_date: '2026-07-19',
  stops: [],
};

const act = (name: string, over: Partial<Activity> = {}): Activity => ({
  activity_id: name,
  activity_name: name,
  order: 0,
  ...over,
});

const wp = (name: string, over: Partial<ScenicWaypoint> = {}): ScenicWaypoint => ({
  activity_id: name,
  activity_name: name,
  location: {},
  order: 0,
  ...over,
});

const baseProps = {
  activities: [] as Activity[],
  baseId: 's1',
  baseLocation: { lat: 1, lng: 2 },
  onActivitySelect: vi.fn(),
  onItemDone: vi.fn(),
  onReorder: vi.fn(),
  scenicWaypoints: [] as ScenicWaypoint[],
  selectedActivityId: null,
  stopName: 'Tokyo',
  tripData: trip,
};

// The Journal reads the stop's items off the trip, the Plan off the props. In the
// app the props are the trip's stop, so the tests keep the two in step the same way.
const propsFor = (overrides: Partial<typeof baseProps>) => {
  const merged = { ...baseProps, ...overrides };
  const stop = {
    stop_id: 's1',
    name: 'Tokyo',
    date: { from: '2026-07-12', to: '2026-07-19' },
    duration_days: 7,
    location: { lat: 1, lng: 2 },
    activities: merged.activities,
    scenic_waypoints: merged.scenicWaypoints,
  };
  return {
    ...merged,
    tripData: { ...merged.tripData, journal_entries: merged.tripData.journal_entries ?? [], journal_media: [], stops: [stop] },
  };
};

const renderPanel = (overrides: Partial<typeof baseProps> = {}) => {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  registerMutationDefaults(client);
  client.setQueryData(tripKeys.detail('t1'), structuredClone(trip));
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
  const { rerender } = render(<ActivitiesPanel {...propsFor(overrides)} />, { wrapper });
  return {
    // RTL re-applies the wrapper on rerender, so the bare element goes in here:
    // wrapping it again would change the element type at that position and
    // remount the panel, throwing away the expand state a test just set.
    rerender: (next: Partial<typeof baseProps>) => rerender(<ActivitiesPanel {...propsFor({ ...overrides, ...next })} />),
  };
};

const openJournal = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('tab', { name: /^Journal/ }));

// Card titles sit in the same element as a type icon, so the emoji is part of
// their text content. The card's own aria-label is the clean handle: 'Ramen',
// 'Ramen, done', 'Lake, scenic waypoint, done'. The checkbox label is
// `Mark "Ramen" done`, which the comma in this pattern excludes.
const cardLabels = () => screen.getAllByLabelText(/, done$/).map((element) => element.getAttribute('aria-label'));

describe('ActivitiesPanel tabs', () => {
  it('has a tablist with Plan selected first and the Journal count in its name', () => {
    renderPanel({ activities: [act('Ramen'), act('Museum', { status: { done: true } })] });

    expect(screen.getByRole('tablist')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Plan' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Journal (1)' })).toHaveAttribute('aria-selected', 'false');
  });

  it('moves between the tabs with the arrow keys, wrapping at the ends', async () => {
    const user = userEvent.setup();
    renderPanel();
    const plan = screen.getByRole('tab', { name: 'Plan' });
    const journal = screen.getByRole('tab', { name: 'Journal (0)' });

    plan.focus();
    await user.keyboard('{ArrowRight}');
    expect(journal).toHaveFocus();
    expect(journal).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', journal.id);

    await user.keyboard('{ArrowRight}');
    expect(plan).toHaveFocus();
    expect(plan).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{ArrowLeft}');
    expect(journal).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{Home}');
    expect(plan).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{End}');
    expect(journal).toHaveAttribute('aria-selected', 'true');
  });

  it('keeps only the selected tab in the tab order', () => {
    renderPanel();

    expect(screen.getByRole('tab', { name: 'Plan' })).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('tab', { name: 'Journal (0)' })).toHaveAttribute('tabindex', '-1');
  });

  it('makes each tab at least 44px tall', () => {
    renderPanel();

    for (const tab of screen.getAllByRole('tab')) {
      expect(tab.className).toMatch(/min-h-\[44px\]/);
    }
  });

  it('keeps the chosen tab when the stop changes', async () => {
    const user = userEvent.setup();
    const { rerender } = renderPanel();

    await openJournal(user);
    rerender({ baseId: 's1', stopName: 'Osaka' });

    expect(screen.getByRole('tab', { name: /^Journal/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('has no Visited section in the Plan', () => {
    renderPanel({ activities: [act('Ramen'), act('Museum', { status: { done: true }, visited_at: '2026-07-15 09:00' })] });

    expect(screen.queryByRole('button', { name: /Visited/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/, done$/)).not.toBeInTheDocument();
  });

  it('opens the Journal tab showing the visited items', async () => {
    const user = userEvent.setup();
    renderPanel({ activities: [act('Museum', { status: { done: true }, visited_at: '2026-07-15 09:00' })] });

    await openJournal(user);

    expect(screen.getByLabelText('Museum, done')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Activities \(/ })).not.toBeInTheDocument();
  });

  it('hides edit and delete for visits in the Journal while offline', async () => {
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    const user = userEvent.setup();
    renderPanel({ activities: [act('Museum', { status: { done: true }, visited_at: '2026-07-15 09:00' })] });

    await openJournal(user);

    expect(screen.getByLabelText('Museum, done')).toBeInTheDocument();
    expect(screen.queryByLabelText('Edit activity')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Delete activity')).not.toBeInTheDocument();
    vi.restoreAllMocks();
  });

  it('offers edit and delete for visits in the Journal while online', async () => {
    const user = userEvent.setup();
    renderPanel({ activities: [act('Museum', { status: { done: true }, visited_at: '2026-07-15 09:00' })] });

    await openJournal(user);

    expect(screen.getByLabelText('Edit activity')).toBeInTheDocument();
    expect(screen.getByLabelText('Delete activity')).toBeInTheDocument();
  });
});

describe('ActivitiesPanel planned/journal split', () => {
  it('counts and lists only planned waypoints in the scenic group', async () => {
    const user = userEvent.setup();
    renderPanel({
      scenicWaypoints: [wp('Lake'), wp('Bridge', { status: { done: true }, visited_at: '2026-07-15 09:00' })],
    });

    await user.click(screen.getByRole('button', { name: /Scenic Waypoints \(1\)/ }));

    expect(screen.getByLabelText('Lake, scenic waypoint')).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Bridge/)).not.toBeInTheDocument();
  });

  it('counts and lists only planned activities in the activities section', async () => {
    const user = userEvent.setup();
    renderPanel({
      activities: [act('Ramen'), act('Museum', { order: 1, status: { done: true }, visited_at: '2026-07-15 09:00' })],
    });

    await user.click(screen.getByRole('button', { name: /Activities \(1\)/ }));

    expect(screen.getByLabelText('Ramen')).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Museum/)).not.toBeInTheDocument();
  });

  it('groups visited activities and waypoints by day in visit order, in the Journal', async () => {
    const user = userEvent.setup();
    renderPanel({
      activities: [
        act('Museum', { order: 0, status: { done: true }, visited_at: '2026-07-15 09:10' }),
        act('Ramen', { order: 1, status: { done: true }, visited_at: '2026-07-16 12:00' }),
      ],
      scenicWaypoints: [wp('Lake', { order: 0, status: { done: true }, visited_at: '2026-07-15 14:00' })],
    });

    await openJournal(user);

    expect(screen.getByRole('heading', { name: 'Wed 15 Jul' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Thu 16 Jul' })).toBeInTheDocument();
    expect(cardLabels()).toEqual(['Museum, done', 'Lake, scenic waypoint, done', 'Ramen, done']);
  });

  it('puts undated visited items in a final "No date" group', async () => {
    const user = userEvent.setup();
    renderPanel({
      activities: [
        act('Museum', { order: 0, status: { done: true }, visited_at: '2026-07-15 09:10' }),
        act('Ramen', { order: 1, status: { done: true } }),
      ],
    });

    await openJournal(user);

    expect(screen.getByRole('heading', { name: 'No date' })).toBeInTheDocument();
    expect(cardLabels()).toEqual(['Museum, done', 'Ramen, done']);
  });

  it('offers drag handles in the planned list and none in the Journal', async () => {
    const user = userEvent.setup();
    renderPanel({
      activities: [
        act('Ramen'),
        act('Museum', { order: 1, status: { done: true }, visited_at: '2026-07-15 09:10' }),
        act('Shrine', { order: 2, status: { done: true }, visited_at: '2026-07-15 11:00' }),
      ],
    });

    await user.click(screen.getByRole('button', { name: /Activities \(1\)/ }));
    expect(screen.getAllByLabelText('Drag to reorder activity')).toHaveLength(1);
    expect(screen.queryByLabelText(/, done$/)).not.toBeInTheDocument();

    await openJournal(user);
    expect(screen.queryByLabelText('Drag to reorder activity')).not.toBeInTheDocument();
    expect(cardLabels()).toHaveLength(2);
  });

  it('moves an item from the Plan to the Journal when it becomes done', async () => {
    const user = userEvent.setup();
    const { rerender } = renderPanel({ activities: [act('Ramen')] });

    await user.click(screen.getByRole('button', { name: /Activities \(1\)/ }));
    expect(screen.getByRole('tab', { name: 'Journal (0)' })).toBeInTheDocument();

    rerender({ activities: [act('Ramen', { status: { done: true }, visited_at: '2026-07-15 09:10' })] });

    // Expanded, the count lives in the section's h3 rather than the toggle.
    expect(screen.getByRole('heading', { name: /Activities \(0\)/ })).toBeInTheDocument();
    expect(screen.getByText('Everything here is ticked off. Find it in the Journal.')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Journal (1)' })).toBeInTheDocument();
  });

  it('shows and announces where a ticked item went, only on a tick', async () => {
    const user = userEvent.setup();
    const { rerender } = renderPanel({ activities: [act('Ramen'), act('Sushi', { status: { done: true } })] });

    const region = () => document.querySelector('[aria-live="polite"]') as HTMLElement;
    // The region is mounted from the start, so a first announcement is read.
    expect(region()).toBeEmptyDOMElement();
    expect(within(screen.getByRole('tab', { name: 'Journal (1)' })).getByText('1')).not.toHaveClass('visited-count-tick');

    await user.click(screen.getByRole('button', { name: /Activities \(1\)/ }));
    await user.click(screen.getByLabelText('Mark "Ramen" done'));
    rerender({ activities: [act('Ramen', { status: { done: true } }), act('Sushi', { status: { done: true } })] });

    expect(within(screen.getByRole('tab', { name: 'Journal (2)' })).getByText('2')).toHaveClass('visited-count-tick');
    expect(region()).toHaveTextContent('Moved to Journal, 2 so far');
    expect(screen.getByRole('tab', { name: 'Journal (2)' })).toBeInTheDocument();
  });
});

describe('ActivitiesPanel journal entry on the map', () => {
  const entryTrip: TripData = {
    ...trip,
    journal_entries: [
      {
        entry_id: 'e1',
        date: '2026-07-15',
        title: 'Lantern night',
        created_at: '2026-07-15T10:00:00Z',
        place: { name: 'Canal', lat: 35.7, lng: 139.7 },
      },
      { entry_id: 'e2', date: '2026-07-15', title: 'Slow morning', created_at: '2026-07-15T11:00:00Z', place: { name: 'Hotel' } },
    ],
  };

  beforeEach(() => {
    dispatch.mockClear();
  });

  it('dispatches SELECT_JOURNAL_ENTRY when an entry with coordinates is tapped', async () => {
    const user = userEvent.setup();
    renderPanel({ tripData: entryTrip });
    await openJournal(user);

    await user.click(screen.getByRole('button', { name: 'Lantern night' }));

    expect(dispatch).toHaveBeenCalledWith({ type: 'SELECT_JOURNAL_ENTRY', payload: 'e1' });
  });

  it('selects no entry when the tapped one has no coordinates, so an old marker does not linger', async () => {
    const user = userEvent.setup();
    renderPanel({ tripData: entryTrip });
    await openJournal(user);

    await user.click(screen.getByRole('button', { name: 'Slow morning' }));

    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith({ type: 'SELECT_JOURNAL_ENTRY', payload: null });
  });
});

describe('ActivitiesPanel todo chips', () => {
  // 12:00 on 5 Dec in Asia/Tokyo, the trip's timezone.
  beforeEach(() => {
    vi.setSystemTime(new Date('2026-12-05T03:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const todo = (id: string, over: Partial<Todo> = {}): Todo => ({ todo_id: id, title: id, done: false, activity_id: 'Ramen', ...over });
  const withTodos = (todos: Todo[]): TripData => ({ ...trip, todos });

  const openActivities = (user: ReturnType<typeof userEvent.setup>) =>
    user.click(screen.getByRole('button', { name: /Activities \(\d+\)/ }));

  it('shows the most urgent linked todo on the card: overdue before ready before upcoming', async () => {
    const user = userEvent.setup();
    renderPanel({
      activities: [act('Ramen')],
      tripData: withTodos([todo('soon', { opens_on: '2026-12-09' }), todo('open'), todo('late', { due_on: '2026-12-01' })]),
    });

    await openActivities(user);

    expect(screen.getByText('Overdue · was due 1 Dec')).toBeInTheDocument();
    expect(screen.queryByText('Ready now')).not.toBeInTheDocument();
    expect(screen.queryByText(/^Opens/)).not.toBeInTheDocument();
  });

  it('prefers a ready todo to an upcoming one', async () => {
    const user = userEvent.setup();
    renderPanel({
      activities: [act('Ramen')],
      tripData: withTodos([todo('soon', { opens_on: '2026-12-09' }), todo('open', { due_on: '2026-12-20' })]),
    });

    await openActivities(user);

    expect(screen.getByText('Ready · by 20 Dec')).toBeInTheDocument();
    expect(screen.queryByText(/^Opens/)).not.toBeInTheDocument();
  });

  it('shows no chip when every linked todo is done', async () => {
    const user = userEvent.setup();
    renderPanel({
      activities: [act('Ramen')],
      tripData: withTodos([todo('a', { done: true }), todo('b', { done: true, due_on: '2026-12-01' })]),
    });

    await openActivities(user);

    expect(screen.getByLabelText('Ramen')).toBeInTheDocument();
    expect(screen.queryByText(/Ready|Overdue|^Opens/)).not.toBeInTheDocument();
  });

  it('chips only the activity the todo is linked to', async () => {
    const user = userEvent.setup();
    renderPanel({
      activities: [act('Ramen'), act('Museum', { order: 1 })],
      tripData: withTodos([todo('open')]),
    });

    await openActivities(user);

    expect(screen.getAllByText('Ready now')).toHaveLength(1);
  });

  it('keeps the chip on a visited activity whose todo is still open', async () => {
    const user = userEvent.setup();
    renderPanel({
      activities: [act('Ramen', { status: { done: true }, visited_at: '2026-12-05 11:00' })],
      tripData: withTodos([todo('open')]),
    });

    await openJournal(user);

    expect(screen.getByText('Ready now')).toBeInTheDocument();
  });
});

describe('ActivitiesPanel journal tidy controls', () => {
  const tidyTrip: TripData = {
    ...trip,
    journal_entries: [{ entry_id: 'e1', title: 'Noodles', date: '2026-07-15', created_at: '2026-07-15T08:00:00Z' }],
    journal_media: [
      {
        media_id: 'm1',
        entry_id: 'e1',
        date: '2026-07-15',
        kind: 'photo',
        path: 't1/m1/original.jpg',
        display_path: 't1/m1/display.jpg',
        mime_type: 'image/jpeg',
        created_at: '2026-07-15T08:00:00Z',
      },
    ],
    stops: [
      {
        stop_id: 's1',
        name: 'Tokyo',
        date: { from: '2026-07-12', to: '2026-07-19' },
        duration_days: 7,
        location: { lat: 1, lng: 2 },
        activities: [],
        scenic_waypoints: [],
      },
    ],
  };

  const renderTidy = () => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    registerMutationDefaults(client);
    client.setQueryData(tripKeys.detail('t1'), structuredClone(tidyTrip));
    return render(
      <QueryClientProvider client={client}>
        <ToastProvider>
          <ActivitiesPanel {...baseProps} tripData={tidyTrip} />
        </ToastProvider>
      </QueryClientProvider>
    );
  };

  beforeEach(() => {
    vi.mocked(signMediaPaths).mockResolvedValue({});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('puts Edit and Delete on a journal entry', async () => {
    const user = userEvent.setup();
    renderTidy();
    await openJournal(user);

    expect(screen.getByRole('button', { name: 'Edit Noodles' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Delete Noodles' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Edit Noodles' }));
    expect(screen.getByRole('heading', { name: 'Edit entry' })).toBeInTheDocument();
  });

  it('puts Edit and Delete in the photo viewer', async () => {
    const user = userEvent.setup();
    renderTidy();
    await openJournal(user);

    await user.click(screen.getByRole('button', { name: 'Photo 1 of Noodles' }));

    expect(screen.getByRole('button', { name: 'Edit photo' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Delete photo' })).toBeEnabled();
  });

  it('keeps the tidy controls visible but disabled while offline', async () => {
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    const user = userEvent.setup();
    renderTidy();
    await openJournal(user);

    expect(screen.getByRole('button', { name: 'Edit Noodles' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Delete Noodles' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Photo 1 of Noodles' }));
    expect(screen.getByRole('button', { name: 'Edit photo' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Delete photo' })).toBeDisabled();
  });
});

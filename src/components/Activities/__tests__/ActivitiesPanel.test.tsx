import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, act as rtlAct, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/Layout/Toast';
import { registerMutationDefaults } from '@/lib/mutationDefaults';
import { tripKeys } from '@/lib/queryClient';
import { signMediaPaths } from '@/services/supabaseService';
import type { ScenicWaypoint } from '@/types/map';
import type { Activity, Todo, TripData } from '@/types/trip';
import { todo as makeTodo, makeTrip, renderWithTrip } from '../../Todos/__tests__/harness';
import { ActivitiesPanel } from '../ActivitiesPanel';

const mockSetTodoDone = vi.hoisted(() => vi.fn());
vi.mock('@/services/supabaseService', () => ({
  signMediaPaths: vi.fn(),
  writeVisitFields: vi.fn(),
  createTodo: vi.fn(),
  updateTodo: vi.fn(),
  setTodoDone: (...args: unknown[]) => mockSetTodoDone(...args),
  deleteTodo: vi.fn(),
}));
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
const appState = vi.hoisted(() => ({ query: '' }));
vi.mock('@/contexts/AppStateContext', () => ({
  useAppStateContext: () => ({
    state: { poiSearch: { query: appState.query, results: [], loading: false, error: null } },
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
  initialTab: 'plan' as 'plan' | 'journal',
  baseLocation: { lat: 1, lng: 2 },
  onActivitySelect: vi.fn(),
  onItemDone: vi.fn(),
  onReorder: vi.fn(),
  scenicWaypoints: [] as ScenicWaypoint[],
  selectedActivityId: null,
  stopName: 'Tokyo',
  tripData: trip,
  tripId: 't1',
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
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <ToastProvider>{children}</ToastProvider>
      </QueryClientProvider>
    </MemoryRouter>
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

  it('has three tabs in order: Plan, Journal (n), To do', () => {
    renderPanel({ activities: [act('Museum', { status: { done: true } })] });

    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(3);
    expect(tabs[0]).toBe(screen.getByRole('tab', { name: 'Plan' }));
    expect(tabs[1]).toBe(screen.getByRole('tab', { name: 'Journal (1)' }));
    expect(tabs[2]).toBe(screen.getByRole('tab', { name: 'To do' }));
  });

  it('moves between the tabs with the arrow keys, wrapping at the ends', async () => {
    const user = userEvent.setup();
    renderPanel();
    const plan = screen.getByRole('tab', { name: 'Plan' });
    const journal = screen.getByRole('tab', { name: 'Journal (0)' });
    const todo = screen.getByRole('tab', { name: 'To do' });

    plan.focus();
    await user.keyboard('{ArrowRight}');
    expect(journal).toHaveFocus();
    expect(journal).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', journal.id);

    await user.keyboard('{ArrowRight}');
    expect(todo).toHaveFocus();
    expect(todo).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', todo.id);

    await user.keyboard('{ArrowRight}');
    expect(plan).toHaveFocus();
    expect(plan).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{ArrowLeft}');
    expect(todo).toHaveFocus();
    expect(todo).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowLeft}');
    expect(journal).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{Home}');
    expect(plan).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{End}');
    expect(todo).toHaveAttribute('aria-selected', 'true');
  });

  it('keeps only the selected tab in the tab order', () => {
    renderPanel();

    expect(screen.getByRole('tab', { name: 'Plan' })).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('tab', { name: 'Journal (0)' })).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('tab', { name: 'To do' })).toHaveAttribute('tabindex', '-1');
  });

  it('marks the selected tab with an underline, and leaves the others plain', async () => {
    const user = userEvent.setup();
    renderPanel();
    const plan = screen.getByRole('tab', { name: 'Plan' });
    const journal = screen.getByRole('tab', { name: 'Journal (0)' });

    expect(plan).toHaveClass('font-semibold');
    expect(plan.querySelector('span[aria-hidden="true"]')).toHaveClass('bg-alpine-teal-deep');
    expect(journal).toHaveClass('font-medium');
    expect(journal.querySelector('span[aria-hidden="true"]')).toBeNull();

    await user.click(journal);

    expect(journal.querySelector('span[aria-hidden="true"]')).toHaveClass('bg-alpine-teal-deep');
    expect(plan.querySelector('span[aria-hidden="true"]')).toBeNull();
  });

  it('shows the Journal count as a pill, and none while the Journal is empty', () => {
    const { rerender } = renderPanel();
    expect(within(screen.getByRole('tab', { name: 'Journal (0)' })).queryByText('0')).not.toBeInTheDocument();

    rerender({ activities: [act('Museum', { status: { done: true } })] });

    expect(within(screen.getByRole('tab', { name: 'Journal (1)' })).getByText('1')).toHaveClass('rounded-full');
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

describe('ActivitiesPanel To do tab', () => {
  // 12:00 on 14 Jul in Asia/Tokyo, inside the trip's dates.
  beforeEach(() => {
    vi.setSystemTime(new Date('2026-07-14T03:00:00Z'));
    mockSetTodoDone.mockReset();
    mockSetTodoDone.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const withTodos = (todos: Todo[], over: Partial<TripData> = {}): TripData => ({ ...trip, todos, ...over });
  const ready = (id: string, over: Partial<Todo> = {}): Todo => ({ todo_id: id, title: id, done: false, ...over });

  // Through the query cache, like the page: ticking has to move the tab's name without a rerender.
  const renderLive = (todos: Todo[], over: Partial<TripData> = {}) =>
    renderWithTrip(makeTrip(todos, over), (live) => (
      <ActivitiesPanel {...baseProps} activities={live.stops[0].activities} baseId="s1" tripData={live} />
    ));

  it('names itself with the number of todos that are ready', () => {
    renderPanel({ tripData: withTodos([ready('a'), ready('b'), ready('c', { done: true }), ready('d', { opens_on: '2026-07-20' })]) });

    expect(screen.getByRole('tab', { name: 'To do, 2 ready' })).toBeInTheDocument();
  });

  it('shows the count as an amber pill', () => {
    renderPanel({ tripData: withTodos([ready('a'), ready('b')]) });

    expect(within(screen.getByRole('tab', { name: 'To do, 2 ready' })).getByText('2')).toHaveClass('rounded-full', 'bg-amber-500');
  });

  it('shows no pill and a plain name when nothing is ready', () => {
    renderPanel({ tripData: withTodos([ready('a', { done: true }), ready('b', { opens_on: '2026-07-20' })]) });

    const tab = screen.getByRole('tab', { name: 'To do' });
    expect(tab).toHaveTextContent(/^To do$/);
  });

  it('shows no number for a trip that has ended, whatever its todos', () => {
    renderPanel({ tripData: withTodos([ready('a')], { end_date: '2026-07-10' }) });

    expect(screen.getByRole('tab', { name: 'To do' })).toBeInTheDocument();
  });

  it('renders the Ready now group when the tab is opened', async () => {
    const user = userEvent.setup();
    renderLive([makeTodo('a', 'Book the train'), makeTodo('b', 'Book the hotel')]);

    await user.click(screen.getByRole('tab', { name: 'To do, 2 ready' }));

    expect(screen.getByRole('heading', { name: 'Ready now (2)' })).toBeInTheDocument();
    expect(screen.getByRole('tabpanel')).toContainElement(screen.getByRole('heading', { name: 'Ready now (2)' }));
  });

  it('updates the tab name at once when a todo is ticked, through the query cache', async () => {
    const user = userEvent.setup();
    renderLive([makeTodo('a', 'Book the train'), makeTodo('b', 'Book the hotel')]);

    await user.click(screen.getByRole('tab', { name: 'To do, 2 ready' }));
    await user.click(screen.getByRole('checkbox', { name: 'Mark "Book the train" done' }));

    expect(mockSetTodoDone).toHaveBeenCalledWith('a', true);
    expect(screen.getByRole('tab', { name: 'To do, 1 ready' })).toBeInTheDocument();
  });

  it('writes to the route trip id when the trip carries none of its own', async () => {
    const user = userEvent.setup();
    renderLive([makeTodo('a', 'Book the train'), makeTodo('b', 'Book the hotel')], { trip_id: undefined });

    await user.click(screen.getByRole('tab', { name: 'To do, 2 ready' }));
    await user.click(screen.getByRole('checkbox', { name: 'Mark "Book the train" done' }));

    expect(screen.getByRole('tab', { name: 'To do, 1 ready' })).toBeInTheDocument();
  });

  it('keeps an open form, and the title typed into it, when the tab changes', async () => {
    const user = userEvent.setup();
    renderLive([makeTodo('a', 'Book the train')]);

    await user.click(screen.getByRole('tab', { name: 'To do, 1 ready' }));
    await user.click(screen.getByRole('button', { name: 'Add to do' }));
    await user.type(screen.getByLabelText('Title'), 'Book the ferry');
    await user.click(screen.getByRole('tab', { name: 'Plan' }));

    expect(screen.getByRole('tab', { name: 'Plan' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { name: 'Add to-do' })).toBeInTheDocument();
    expect(screen.getByLabelText('Title')).toHaveValue('Book the ferry');
  });

  describe('across trip-local midnight', () => {
    // 15:59:30Z is 23:59:30 on 5 Dec in Asia/Shanghai, the harness trip's zone. useTripToday checks once a minute.
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: new Date('2026-12-05T15:59:30Z') });
    });

    it('picks up a todo that opens at midnight, without a refetch', () => {
      renderLive([makeTodo('opens-tomorrow', 'Panda base tickets', { opens_on: '2026-12-06' })]);
      expect(screen.getByRole('tab', { name: 'To do' })).toBeInTheDocument();

      rtlAct(() => {
        vi.advanceTimersByTime(60_000);
      });

      expect(screen.getByRole('tab', { name: 'To do, 1 ready' })).toBeInTheDocument();
    });

    it('does not change before the date rolls over', () => {
      renderLive([makeTodo('opens-tomorrow', 'Panda base tickets', { opens_on: '2026-12-06' })]);

      rtlAct(() => {
        vi.advanceTimersByTime(20_000);
      });

      expect(screen.getByRole('tab', { name: 'To do' })).toBeInTheDocument();
    });
  });
});

describe('ActivitiesPanel desktop height', () => {
  const panelRoot = () => screen.getByRole('tablist').closest('.fixed');

  it('shrinks to its content on the Plan tab while both sections are collapsed', () => {
    renderPanel();

    expect(panelRoot()).toHaveClass('h-auto');
    expect(panelRoot()).not.toHaveClass('h-[calc(100vh-4rem)]');
  });

  it.each([
    ['Journal', /^Journal/],
    ['To do', /^To do/],
  ])('takes the full height on the %s tab, so a long list scrolls inside the panel', async (_name, tabName) => {
    const user = userEvent.setup();
    renderPanel();

    await user.click(screen.getByRole('tab', { name: tabName }));

    expect(panelRoot()).toHaveClass('h-[calc(100vh-4rem)]', 'sm:h-[calc(100vh-5rem)]');
    expect(panelRoot()).not.toHaveClass('h-auto');
  });

  it('goes back to its content height when the Plan tab returns with both sections collapsed', async () => {
    const user = userEvent.setup();
    renderPanel();

    await user.click(screen.getByRole('tab', { name: /^To do/ }));
    await user.click(screen.getByRole('tab', { name: 'Plan' }));

    expect(panelRoot()).toHaveClass('h-auto');
  });
});

describe('ActivitiesPanel footer', () => {
  it('keeps the search and download controls at 44px, with an input that does not zoom iOS', async () => {
    const user = userEvent.setup();
    renderPanel();
    const input = screen.getByPlaceholderText('Search nearby places...');

    expect(input).toHaveClass('h-11', 'text-base', 'pr-11');
    expect(screen.getByRole('button', { name: 'Search' })).toHaveClass('h-11', 'w-11');
    expect(screen.getByRole('button', { name: 'Download trip data' })).toHaveClass('h-11', 'w-11');

    await user.type(input, 'ramen');

    expect(screen.getByRole('button', { name: 'Clear search' })).toHaveClass('w-11');
  });

  // Search adds places to the plan and the export is the plan's file, so neither belongs on the other tabs.
  it('shows search and download on the Plan tab only', async () => {
    const user = userEvent.setup();
    renderPanel();
    const footerShown = () => ({
      search: screen.queryByPlaceholderText('Search nearby places...') !== null,
      download: screen.queryByRole('button', { name: 'Download trip data' }) !== null,
    });

    expect(footerShown()).toEqual({ search: true, download: true });

    await user.click(screen.getByRole('tab', { name: /^Journal/ }));
    expect(footerShown()).toEqual({ search: false, download: false });

    await user.click(screen.getByRole('tab', { name: /^To do/ }));
    expect(footerShown()).toEqual({ search: false, download: false });

    await user.click(screen.getByRole('tab', { name: 'Plan' }));
    expect(footerShown()).toEqual({ search: true, download: true });
  });
});

describe('ActivitiesPanel activities toggle', () => {
  // The toggle and the collapse button replace each other, so without a hand-off focus falls to the page.
  it('hands focus between the toggle and the collapse button', async () => {
    const user = userEvent.setup();
    renderPanel({ activities: [act('Ramen')] });

    await user.click(screen.getByRole('button', { name: /Activities \(1\)/ }));
    expect(screen.getByRole('button', { name: 'Collapse activities panel' })).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: /Activities \(1\)/ })).toHaveFocus();
  });

  it('leaves focus alone when a selection on the map expands the list', () => {
    const ramen = act('Ramen');
    const { rerender } = renderPanel({ activities: [ramen] });

    rerender({ selectedActivityId: ramen.activity_id });

    expect(screen.getByRole('button', { name: 'Collapse activities panel' })).not.toHaveFocus();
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

describe('ActivitiesPanel Plan to Journal handoff', () => {
  it('holds a ticked card in the Plan while it folds away, then greets it once in the Journal', async () => {
    const user = userEvent.setup();
    const { rerender } = renderPanel({ activities: [act('Ramen'), act('Sushi', { order: 1 })] });

    await user.click(screen.getByRole('button', { name: /Activities \(2\)/ }));
    await user.click(screen.getByLabelText('Mark "Ramen" done'));
    rerender({ activities: [act('Ramen', { status: { done: true }, visited_at: '2026-07-15 09:10' }), act('Sushi', { order: 1 })] });

    // Still listed, ticked, so the check lands before the card goes.
    expect(screen.getByLabelText('Ramen, done')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByLabelText('Ramen, done')).not.toBeInTheDocument());
    expect(screen.getByLabelText('Sushi')).toBeInTheDocument();

    await openJournal(user);
    expect(document.querySelector('[data-event-key="activity:Ramen"]')).toHaveClass('journal-arrive');

    await user.click(screen.getByRole('tab', { name: 'Plan' }));
    await openJournal(user);
    expect(document.querySelector('.journal-arrive')).toBeNull();
  });

  it('flies the check to the Journal tab, and the count goes up as it lands', async () => {
    let finishFlight = () => {};
    const animate = vi.fn(() => ({ finished: new Promise<void>((resolve) => (finishFlight = resolve)) }));
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    HTMLElement.prototype.animate = animate as unknown as HTMLElement['animate'];
    try {
      const user = userEvent.setup();
      const { rerender } = renderPanel({ activities: [act('Ramen'), act('Sushi', { status: { done: true } })] });

      await user.click(screen.getByRole('button', { name: /Activities \(1\)/ }));
      await user.click(screen.getByLabelText('Mark "Ramen" done'));
      rerender({ activities: [act('Ramen', { status: { done: true } }), act('Sushi', { status: { done: true } })] });

      // The label already says 2; the pill keeps 1 until the check arrives.
      const journal = screen.getByRole('tab', { name: 'Journal (2)' });
      expect(within(journal).getByText('1')).toBeInTheDocument();
      await waitFor(() => expect(animate).toHaveBeenCalled());
      expect(document.querySelector('body > [aria-hidden="true"]')).not.toBeNull();

      await waitFor(() => expect(within(journal).getByText('2')).toHaveClass('visited-count-tick'), { timeout: 2000 });
      rtlAct(() => finishFlight());
      await waitFor(() => expect(document.querySelector('body > [aria-hidden="true"]')).toBeNull());
    } finally {
      vi.unstubAllGlobals();
      Reflect.deleteProperty(HTMLElement.prototype, 'animate');
    }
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

  // The To do tab stays mounted, hidden, and lists the same todos with the same chips,
  // so a chip is looked for on its card rather than anywhere in the panel.
  const onCard = (label: string) => within(screen.getByLabelText(label));

  it('shows the most urgent linked todo on the card: overdue before ready before upcoming', async () => {
    const user = userEvent.setup();
    renderPanel({
      activities: [act('Ramen')],
      tripData: withTodos([todo('soon', { opens_on: '2026-12-09' }), todo('open'), todo('late', { due_on: '2026-12-01' })]),
    });

    await openActivities(user);

    expect(onCard('Ramen').getByText('Overdue · was due 1 Dec')).toBeInTheDocument();
    expect(onCard('Ramen').queryByText('Ready now')).not.toBeInTheDocument();
    expect(onCard('Ramen').queryByText(/^Opens/)).not.toBeInTheDocument();
  });

  it('prefers a ready todo to an upcoming one', async () => {
    const user = userEvent.setup();
    renderPanel({
      activities: [act('Ramen')],
      tripData: withTodos([todo('soon', { opens_on: '2026-12-09' }), todo('open', { due_on: '2026-12-20' })]),
    });

    await openActivities(user);

    expect(onCard('Ramen').getByText('Ready · by 20 Dec')).toBeInTheDocument();
    expect(onCard('Ramen').queryByText(/^Opens/)).not.toBeInTheDocument();
  });

  it('shows no chip when every linked todo is done', async () => {
    const user = userEvent.setup();
    renderPanel({
      activities: [act('Ramen')],
      tripData: withTodos([todo('a', { done: true }), todo('b', { done: true, due_on: '2026-12-01' })]),
    });

    await openActivities(user);

    expect(onCard('Ramen').queryByText(/Ready|Overdue|^Opens/)).not.toBeInTheDocument();
  });

  it('chips only the activity the todo is linked to', async () => {
    const user = userEvent.setup();
    renderPanel({
      activities: [act('Ramen'), act('Museum', { order: 1 })],
      tripData: withTodos([todo('open')]),
    });

    await openActivities(user);

    expect(onCard('Ramen').getByText('Ready now')).toBeInTheDocument();
    expect(onCard('Museum').queryByText('Ready now')).not.toBeInTheDocument();
  });

  it('keeps the chip on a visited activity whose todo is still open', async () => {
    const user = userEvent.setup();
    renderPanel({
      activities: [act('Ramen', { status: { done: true }, visited_at: '2026-12-05 11:00' })],
      tripData: withTodos([todo('open')]),
    });

    await openJournal(user);

    expect(onCard('Ramen, done').getByText('Ready now')).toBeInTheDocument();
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
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <ToastProvider>
            <ActivitiesPanel {...baseProps} tripData={tidyTrip} />
          </ToastProvider>
        </QueryClientProvider>
      </MemoryRouter>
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

describe('ActivitiesPanel after the full journal', () => {
  it('opens on the tab it is given, with the words of a search that still shows results', () => {
    appState.query = 'noodles';
    renderPanel({ initialTab: 'journal' });
    expect(screen.getByRole('tab', { name: /^Journal/ })).toHaveAttribute('aria-selected', 'true');
    cleanup();

    renderPanel();
    expect(screen.getByRole('tab', { name: 'Plan' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByDisplayValue('noodles')).toBeInTheDocument();
    appState.query = '';
  });
});

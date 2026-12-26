import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockUseTripData = vi.fn();
vi.mock('@/hooks/useTripData', () => ({
  useTripData: () => mockUseTripData(),
}));
vi.mock('@/hooks/useTrips', () => ({
  useTrips: () => ({ trips: [], isLoading: false, error: null, refetch: vi.fn() }),
}));
vi.mock('@/hooks/useTripMutations', () => ({
  useReorderActivities: () => ({ mutate: vi.fn() }),
}));
const screenWidth = vi.hoisted(() => ({ value: 1440 }));
vi.mock('@/hooks/useScreenSize', () => ({
  useScreenSize: () => ({ isMobile: false, width: screenWidth.value }),
}));
const dispatch = vi.hoisted(() => vi.fn());
const appState = vi.hoisted(() => ({ currentBase: null as string | null, selectedActivity: null as string | null }));
vi.mock('@/contexts/AppStateContext', () => ({
  useAppStateContext: () => ({
    state: appState,
    dispatch,
  }),
}));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ session: { user: { email: 'kev@example.com' } }, isLoading: false, signOut: vi.fn() }),
}));
const mapMounts = vi.hoisted(() => vi.fn());
vi.mock('@/components/Map/MapContainer', async () => {
  const { useEffect } = await import('react');
  return {
    MapContainer: ({ onActivitySelect, onBaseSelect }: { onActivitySelect: (id: string) => void; onBaseSelect: (id: string) => void }) => {
      useEffect(() => mapMounts(), []);
      return (
        <div data-testid="map">
          <button onClick={() => onActivitySelect('a1')} type="button">
            activity marker
          </button>
          <button onClick={() => onBaseSelect('s1')} type="button">
            stop marker
          </button>
        </div>
      );
    },
  };
});
// The main view's own children are not under test here; the stubs also keep the
// agent modal and the sync indicator out of a test that has no QueryClient.
vi.mock('@/components/Agent', () => ({
  AgentModal: () => null,
}));
vi.mock('@/components/Timeline/TimelineStrip', () => ({ TimelineStrip: () => <div data-testid="strip" /> }));
vi.mock('@/components/Activities/ActivitiesPanel', () => ({
  ActivitiesPanel: ({ initialTab }: { initialTab: string }) => <div data-testid="panel">{initialTab}</div>,
}));
const story = vi.hoisted(() => ({ showItem: vi.fn(), showStop: vi.fn() }));
vi.mock('@/components/Journal', async () => {
  const { useImperativeHandle } = await import('react');
  return {
    JournalStory: ({ ref }: { ref: React.Ref<typeof story> }) => {
      useImperativeHandle(ref, () => story);
      return <div data-testid="story" />;
    },
  };
});
vi.mock('@/components/Layout/SyncIndicator', () => ({ SyncIndicator: () => null }));

import { TripPage } from '../TripPage';

const renderTripPage = () =>
  render(
    <MemoryRouter initialEntries={['/trips/some-trip']}>
      <Routes>
        <Route element={<TripPage />} path="/trips/:tripId" />
        <Route element={<div>trip library</div>} path="/trips" />
      </Routes>
    </MemoryRouter>
  );

describe('TripPage', () => {
  beforeEach(() => vi.clearAllMocks());

  it('renders a not-found state with a library link when the trip does not exist', () => {
    mockUseTripData.mockReturnValue({ tripData: null, isLoading: false, error: null, refetch: vi.fn() });
    renderTripPage();
    expect(screen.getByText(/this trip no longer exists/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /trips/i })).toHaveAttribute('href', '/trips');
  });

  it('renders an empty-trip state instead of crashing when the trip has no stops', () => {
    mockUseTripData.mockReturnValue({
      tripData: { trip_id: 'empty', trip_name: 'Japan Spring 2027', timezone: 'Asia/Tokyo', stops: [] },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    renderTripPage();
    expect(screen.getByText('Japan Spring 2027')).toBeInTheDocument();
    expect(screen.getByText(/no stops yet/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /trips/i })).toHaveAttribute('href', '/trips');
  });

  // Trip-level todos don't need stops, so the button can't depend on them.
  it('shows the To do button, with its count, when the trip has no stops', () => {
    mockUseTripData.mockReturnValue({
      tripData: {
        trip_id: 'empty',
        trip_name: 'Japan Spring 2027',
        timezone: 'Asia/Tokyo',
        stops: [],
        todos: [
          { todo_id: 'a', title: 'Book the train', done: false },
          { todo_id: 'b', title: 'Book the hotel', done: false },
          { todo_id: 'c', title: 'Already booked', done: true },
        ],
      },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    renderTripPage();
    expect(screen.getByRole('button', { name: 'To do, 2 ready' })).toBeInTheDocument();
  });

  it('shows a plain To do button in the no-stops view when there are no todos', () => {
    mockUseTripData.mockReturnValue({
      tripData: { trip_id: 'empty', trip_name: 'Japan Spring 2027', timezone: 'Asia/Tokyo', stops: [] },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    renderTripPage();
    expect(screen.getByRole('button', { name: 'To do' })).toBeInTheDocument();
  });

  it('leaves the corner to the user menu in the main view: To do lives in the panel, the agent in the menu', async () => {
    mockUseTripData.mockReturnValue({
      tripData: {
        trip_id: 'full',
        trip_name: 'Japan Spring 2027',
        timezone: 'Asia/Tokyo',
        stops: [
          {
            stop_id: 's1',
            name: 'Tokyo',
            date: { from: '2027-04-01', to: '2027-04-04' },
            duration_days: 3,
            location: { lat: 1, lng: 2 },
            activities: [],
          },
        ],
        todos: [{ todo_id: 'a', title: 'Book the train', done: false }],
      },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    renderTripPage();

    // The panel is mocked here, so any To do button on the page would be the corner one.
    expect(screen.queryByRole('button', { name: /^To do/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /agent/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'User menu' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'User menu' }));
    expect(screen.getByRole('button', { name: /ask the agent/i })).toBeInTheDocument();
  });

  // Every failed visit write invalidates the trip, so the refetch that follows
  // fails on the same dead connection. Showing its error full-screen would take
  // the trip away and bury the rollback toast the failure just raised.
  it('keeps the cached trip on screen when a background refetch fails', () => {
    mockUseTripData.mockReturnValue({
      tripData: { trip_id: 'cached', trip_name: 'Japan Spring 2027', timezone: 'Asia/Tokyo', stops: [] },
      isLoading: false,
      error: 'TypeError: Failed to fetch',
      refetch: vi.fn(),
    });
    renderTripPage();
    expect(screen.getByText('Japan Spring 2027')).toBeInTheDocument();
    expect(screen.queryByText(/adventure data unavailable/i)).not.toBeInTheDocument();
  });

  it('still shows the error state when the refetch fails with nothing cached', () => {
    mockUseTripData.mockReturnValue({ tripData: null, isLoading: false, error: 'TypeError: Failed to fetch', refetch: vi.fn() });
    renderTripPage();
    expect(screen.getByText(/adventure data unavailable/i)).toBeInTheDocument();
  });
});

describe('TripPage full journal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    appState.currentBase = 's1';
    mockUseTripData.mockReturnValue({
      tripData: {
        trip_id: 'full',
        trip_name: 'Japan Spring 2027',
        timezone: 'Asia/Tokyo',
        stops: [
          {
            stop_id: 's1',
            name: 'Tokyo',
            date: { from: '2027-04-01', to: '2027-04-04' },
            duration_days: 3,
            location: { lat: 1, lng: 2 },
            activities: [{ activity_id: 'a1', activity_name: 'Ramen', status: { done: true } }],
          },
        ],
      },
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
  });

  afterEach(() => {
    appState.currentBase = null;
    appState.selectedActivity = null;
  });

  const renderAt = (path: string) =>
    render(
      <MemoryRouter initialEntries={[path]}>
        <Link to="/trips/full/journal">open</Link>
        <Link to="/trips/full">close</Link>
        <Routes>
          <Route element={<TripPage />} path="/trips/:tripId/journal?" />
        </Routes>
      </MemoryRouter>
    );

  it('swaps the strip and the panel for the story and keeps the one map', async () => {
    renderAt('/trips/full');
    expect(screen.getByTestId('panel')).toHaveTextContent('plan');
    expect(screen.queryByTestId('story')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('link', { name: 'open' }));
    expect(screen.getByTestId('story')).toBeInTheDocument();
    expect(screen.queryByTestId('panel')).not.toBeInTheDocument();
    expect(screen.queryByTestId('strip')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('link', { name: 'close' }));
    expect(screen.getByTestId('panel')).toHaveTextContent('journal');
    expect(mapMounts).toHaveBeenCalledTimes(1);
  });

  it('hands marker clicks to the story, which selects what it holds', async () => {
    story.showItem.mockReturnValue(true);
    story.showStop.mockReturnValue(true);
    renderAt('/trips/full/journal');
    dispatch.mockClear();
    await userEvent.click(screen.getByRole('button', { name: 'activity marker' }));
    await userEvent.click(screen.getByRole('button', { name: 'stop marker' }));

    expect(story.showItem).toHaveBeenCalledWith('a1');
    expect(story.showStop).toHaveBeenCalledWith('s1');
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('selects a marker as usual when the story does not hold it', async () => {
    story.showItem.mockReturnValue(false);
    renderAt('/trips/full/journal');
    await userEvent.click(screen.getByRole('button', { name: 'activity marker' }));

    expect(dispatch).toHaveBeenLastCalledWith({ type: 'SELECT_ACTIVITY', payload: 'a1' });
  });

  it('changes the stop at once when a stop marker has nothing in the journal', async () => {
    story.showStop.mockReturnValue(false);
    appState.currentBase = 's2';
    renderAt('/trips/full/journal');
    dispatch.mockClear();
    await userEvent.click(screen.getByRole('button', { name: 'stop marker' }));

    expect(dispatch.mock.calls).toEqual([[{ type: 'SELECT_BASE', payload: 's1' }]]);
  });

  it('gives the map 40% of the window, lets the reader change it, and remembers it', () => {
    localStorage.removeItem('wanderlog_journal_map_share');
    const { unmount } = renderAt('/trips/full/journal');
    const handle = screen.getByRole('separator', { name: 'Map width' });
    expect(handle).toHaveAttribute('aria-valuenow', '40');
    fireEvent.keyDown(handle, { key: 'ArrowLeft' });
    expect(handle).toHaveAttribute('aria-valuenow', '42');
    unmount();

    renderAt('/trips/full/journal');
    expect(screen.getByRole('separator')).toHaveAttribute('aria-valuenow', '42');
  });

  it('keeps room for the text in a narrow window without forgetting the width', () => {
    localStorage.setItem('wanderlog_journal_map_share', '60');
    screenWidth.value = 1024;
    const { unmount } = renderAt('/trips/full/journal');
    expect(screen.getByRole('separator')).toHaveAttribute('aria-valuenow', '53');
    expect(screen.getByRole('separator')).toHaveAttribute('aria-valuemax', '53');
    unmount();

    screenWidth.value = 1440;
    renderAt('/trips/full/journal');
    expect(screen.getByRole('separator')).toHaveAttribute('aria-valuenow', '60');
    localStorage.removeItem('wanderlog_journal_map_share');
  });

  it('has no divider on the trip page', () => {
    renderAt('/trips/full');
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
  });

  it('still toggles a marker on the trip page', async () => {
    appState.selectedActivity = 'a1';
    renderAt('/trips/full');
    await userEvent.click(screen.getByRole('button', { name: 'activity marker' }));

    expect(story.showItem).not.toHaveBeenCalled();
    expect(dispatch).toHaveBeenLastCalledWith({ type: 'SELECT_ACTIVITY', payload: null });
  });
});

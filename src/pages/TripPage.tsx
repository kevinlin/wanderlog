import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useMatch, useParams } from 'react-router';
import { ActivitiesPanel } from '@/components/Activities/ActivitiesPanel';
import { UserMenu } from '@/components/Auth/UserMenu';
import { StopsEditor } from '@/components/Editing/StopsEditor';
import { TripMetadataFormModal } from '@/components/Editing/TripMetadataFormModal';
import { JournalStory, type JournalStoryHandle } from '@/components/Journal';
import { ErrorBoundary } from '@/components/Layout/ErrorBoundary';
import { ErrorMessage } from '@/components/Layout/ErrorMessage';
import { LoadingSpinner } from '@/components/Layout/LoadingSpinner';
import { OfflineIndicator } from '@/components/Layout/OfflineIndicator';
import { SplitHandle } from '@/components/Layout/SplitHandle';
import { SyncIndicator } from '@/components/Layout/SyncIndicator';
import { Toast, type ToastState } from '@/components/Layout/Toast';
import { MapContainer } from '@/components/Map/MapContainer';
import { TimelineStrip } from '@/components/Timeline/TimelineStrip';
import { TodoControls } from '@/components/Todos';
import { useAppStateContext } from '@/contexts/AppStateContext';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useScreenSize } from '@/hooks/useScreenSize';
import { useTripData } from '@/hooks/useTripData';
import { useReorderActivities } from '@/hooks/useTripMutations';
import { useTrips } from '@/hooks/useTrips';
import {
  getJournalMapShare,
  getLastViewedBase,
  JOURNAL_MAP_SHARE,
  setCurrentTripId,
  setJournalMapShare,
  setLastViewedBase,
} from '@/services/viewStateStorage';
import { celebrateStopComplete, celebrateTripComplete } from '@/utils/celebrate';
import { getCurrentStop } from '@/utils/dateUtils';
import { runStopTransition } from '@/utils/stopTransition';
import { applyPlannedOrder, sortActivitiesByOrder } from '@/utils/tripUtils';

export const TripPage = () => {
  const { tripId: tripIdParam } = useParams<{ tripId: string }>();
  const tripId = tripIdParam ?? '';
  const isJournalOpen = Boolean(useMatch('/trips/:tripId/journal'));
  const storyRef = useRef<JournalStoryHandle>(null);
  const [isAtJournalEnd, setIsAtJournalEnd] = useState(false);
  const [storyKeys, setStoryKeys] = useState<string[] | null>(null);
  const [mapShare, setMapShare] = useState(getJournalMapShare);
  // The panel is unmounted while the full journal is open, and comes back on the tab the reader left it from.
  const panelTabRef = useRef<'plan' | 'journal'>('plan');
  if (isJournalOpen) {
    panelTabRef.current = 'journal';
  }
  const { tripData, isLoading, error, refetch } = useTripData({ tripId });
  const { trips } = useTrips();
  const { state, dispatch } = useAppStateContext();
  const { isMobile, width } = useScreenSize();
  // The text keeps about 480px. The reader's own share comes back in a wider window.
  const maxMapShare = Math.min(JOURNAL_MAP_SHARE.max, Math.floor(100 - 48_000 / width));
  const shownMapShare = Math.min(mapShare, maxMapShare);
  const isOnline = useOnlineStatus();
  const reorderMutation = useReorderActivities(tripId);
  const [toast, setToast] = useState<ToastState>({ message: '', type: 'info', show: false });
  const [isActivitiesPanelVisible, setIsActivitiesPanelVisible] = useState(false);
  const [isEditTripModalOpen, setIsEditTripModalOpen] = useState(false);
  const [isStopsEditorOpen, setIsStopsEditorOpen] = useState(false);

  // TripData doesn't carry description/dates at the top level; the library
  // summary does, and the trips query is cached from the library visit.
  const tripSummary = trips?.find((trip) => trip.trip_id === tripId);

  // Set initial panel visibility based on screen size
  useEffect(() => {
    setIsActivitiesPanelVisible(!isMobile);
  }, [isMobile]);

  // Remember the trip for the / redirect on the next visit
  useEffect(() => {
    if (tripId) {
      setCurrentTripId(tripId);
    }
  }, [tripId]);

  // Track the current trip in UI state
  useEffect(() => {
    dispatch({ type: 'SET_CURRENT_TRIP_ID', payload: tripId });
  }, [dispatch, tripId]);

  // Initialize current base when trip data is available
  useEffect(() => {
    if (tripData && !state.currentBase) {
      const currentStop = getCurrentStop(tripData.stops);
      const lastViewedBase = getLastViewedBase(tripId);
      const initialBase =
        lastViewedBase && tripData.stops.find((s) => s.stop_id === lastViewedBase)
          ? lastViewedBase
          : currentStop?.stop_id || tripData.stops[0]?.stop_id;

      if (initialBase) {
        dispatch({ type: 'SELECT_BASE', payload: initialBase });
      }
    }
  }, [tripData, state.currentBase, dispatch, tripId]);

  // Done-status map derived from trip data (status.done is canonical since Supabase)
  const activityStatus = useMemo(() => {
    const status: Record<string, boolean> = {};
    for (const stop of tripData?.stops ?? []) {
      for (const activity of stop.activities) {
        status[activity.activity_id] = activity.status?.done ?? false;
      }
      for (const waypoint of stop.scenic_waypoints ?? []) {
        status[waypoint.activity_id] = waypoint.status?.done ?? false;
      }
    }
    return status;
  }, [tripData]);

  // Per-stop done/total so the timeline can visibly fill in as items are checked off
  const stopProgress = useMemo(() => {
    const map: Record<string, { done: number; total: number }> = {};
    for (const stop of tripData?.stops ?? []) {
      const items = [...stop.activities, ...(stop.scenic_waypoints ?? [])];
      const done = items.filter((item) => activityStatus[item.activity_id]).length;
      map[stop.stop_id] = { done, total: items.length };
    }
    return map;
  }, [tripData, activityStatus]);

  if (isLoading) {
    return <LoadingSpinner fullScreen message="Loading your adventure..." size="lg" variant="adventure" />;
  }

  // Only when there is nothing to show. A background refetch fails on every
  // offline visit write - the mutation invalidates the trip and the refetch
  // hits the same dead connection - and swapping a cached trip for a full-screen
  // error there would bury the rollback toast the failure just raised.
  if (error && !tripData) {
    return <ErrorMessage details={error} fullScreen message={error} onRetry={refetch} title="Adventure Data Unavailable" type="data" />;
  }

  // fetchTripById resolved null: the remembered trip was deleted or never existed
  if (!tripData) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-linear-to-br from-sandy-beige to-white p-4">
        <div className="max-w-md rounded-xl border border-gray-200 bg-white p-8 text-center shadow-xs">
          <h1 className="font-bold text-gray-900 text-xl">This trip no longer exists</h1>
          <p className="mt-2 text-gray-600 text-sm">It may have been deleted. Head back to the library to pick another one.</p>
          <Link
            className="mt-6 inline-block rounded-xl bg-alpine-teal-deep px-4 py-2 font-medium text-white transition-colors hover:bg-alpine-teal-deep/90"
            to="/trips"
          >
            Back to trips
          </Link>
        </div>
      </div>
    );
  }

  // A newly created trip has no stops; the regular UI assumes stops[0] exists
  if (tripData.stops.length === 0) {
    return (
      <ErrorBoundary>
        <div className="relative min-h-screen bg-gray-50">
          <div className="h-screen w-full">
            <MapContainer
              activityStatus={{}}
              currentBaseId={null}
              onActivitySelect={() => undefined}
              onBaseSelect={() => undefined}
              selectedActivityId={null}
              tripData={tripData}
            />
          </div>
          <UserMenu tripId={tripId} />
          {/* Trip-level todos (a train, a sale date) don't need a stop, so the list is reachable here too */}
          <TodoControls tripData={tripData} tripId={tripId} />
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
            <div className="threshold-enter pointer-events-auto max-w-md rounded-xl border border-gray-200 bg-white/95 p-8 text-center shadow-lg backdrop-blur-xs">
              <h1 className="font-bold text-gray-900 text-xl">{tripData.trip_name}</h1>
              <p className="mt-2 text-gray-600 text-sm">No stops yet. Add the first place you're staying and the plan comes to life.</p>
              <div className="mt-6 flex justify-center gap-3">
                <Link
                  className="inline-block rounded-xl border border-gray-300 bg-white px-4 py-2 font-medium text-gray-700 transition-colors hover:bg-gray-50"
                  to="/trips"
                >
                  Back to trips
                </Link>
                {isOnline && (
                  <button
                    className="rounded-xl bg-alpine-teal-deep px-4 py-2 font-medium text-white transition-colors hover:bg-alpine-teal-deep/90 active:bg-alpine-teal-deep"
                    onClick={() => setIsStopsEditorOpen(true)}
                    type="button"
                  >
                    Add your first stop
                  </button>
                )}
              </div>
            </div>
          </div>
          {isStopsEditorOpen && <StopsEditor onClose={() => setIsStopsEditorOpen(false)} tripData={tripData} />}
        </div>
      </ErrorBoundary>
    );
  }

  const currentStop = tripData.stops.find((stop) => stop.stop_id === state.currentBase);

  // The mapper writes `order` onto each activity, so no custom order map is needed
  const sortedActivities = currentStop ? sortActivitiesByOrder(currentStop.activities) : [];

  // The write itself belongs to the per-item container, which owns the mutation
  // scope. This is only the celebration, which needs whole-trip knowledge.
  const handleItemDone = (activityId: string) => {
    const stop = tripData.stops.find(
      (s) => s.activities.some((a) => a.activity_id === activityId) || (s.scenic_waypoints ?? []).some((w) => w.activity_id === activityId)
    );

    // Celebrate only the moment a stop crosses into fully-done on a check (never an uncheck).
    // activityStatus is the pre-toggle snapshot, so override the item we just checked.
    if (!stop) return;
    const isDoneAfter = (id: string) => (id === activityId ? true : activityStatus[id]);
    const stopItems = [...stop.activities, ...(stop.scenic_waypoints ?? [])];
    const stopComplete = stopItems.length > 0 && stopItems.every((item) => isDoneAfter(item.activity_id));
    if (!stopComplete) return;

    const tripComplete = tripData.stops.every((s) => {
      const items = [...s.activities, ...(s.scenic_waypoints ?? [])];
      return items.length === 0 || items.every((item) => isDoneAfter(item.activity_id));
    });

    if (tripComplete) {
      celebrateTripComplete();
      showToast('Every last stop, done. What a trip. 🌍', 'success');
    } else {
      celebrateStopComplete();
      showToast(`That's all of ${stop.name} ticked off. Onward! 🎉`, 'success');
    }
  };

  const handleActivitySelect = (activityId: string) => {
    // In the full journal a visited marker brings its event to the reader and stays selected.
    if (storyRef.current?.showItem(activityId)) {
      return;
    }
    const newSelection = state.selectedActivity === activityId ? null : activityId;
    dispatch({ type: 'SELECT_ACTIVITY', payload: newSelection });
  };

  const handleStopSelect = (stopId: string) => {
    if (storyRef.current?.showStop(stopId)) {
      return;
    }
    // At once: the page-turn is the panel's, and it would change the stop a commit after the story let go of the map.
    if (isJournalOpen) {
      dispatch({ type: 'SELECT_BASE', payload: stopId });
      return;
    }

    setLastViewedBase(tripId, stopId);

    // Re-selecting the current stop only needs the panel back, no page-turn
    if (stopId === state.currentBase) {
      setIsActivitiesPanelVisible(true);
      return;
    }

    const fromIndex = tripData.stops.findIndex((stop) => stop.stop_id === state.currentBase);
    const toIndex = tripData.stops.findIndex((stop) => stop.stop_id === stopId);
    const direction = fromIndex !== -1 && toIndex < fromIndex ? 'backward' : 'forward';

    runStopTransition(direction, () => {
      dispatch({ type: 'SELECT_BASE', payload: stopId });
      // Auto-show activities panel on mobile when stop is selected
      setIsActivitiesPanelVisible(true);
    });
  };

  const handleMapShareChange = (share: number) => {
    setMapShare(share);
    setJournalMapShare(share);
  };

  const handleHideActivitiesPanel = () => {
    setIsActivitiesPanelVisible(false);
  };

  const handleActivityReorder = (orderedPlannedIds: string[]) => {
    if (!state.currentBase) {
      return;
    }
    const previousIds = sortedActivities.map((activity) => activity.activity_id);
    // Drag covers the planned half only. Substituting into the slots those items
    // already held leaves every visited item's sort_order alone, so unticking
    // one returns it to its original position.
    const orderedIds = applyPlannedOrder(previousIds, orderedPlannedIds);
    if (orderedIds.every((id, index) => id === previousIds[index])) {
      return;
    }
    const stopId = state.currentBase;
    reorderMutation.mutate({ stopId, orderedActivityIds: orderedIds });
    setToast({
      message: 'Activities reordered',
      type: 'info',
      show: true,
      action: {
        label: 'Undo',
        onClick: () => reorderMutation.mutate({ stopId, orderedActivityIds: previousIds }),
      },
    });
  };

  const showToast = (message: string, type: ToastState['type'] = 'info') => {
    setToast({ message, type, show: true });
  };

  const handleToastClose = () => {
    setToast((prev) => ({ ...prev, show: false }));
  };

  const handleExportSuccess = () => {
    showToast('Trip data exported successfully! 🎉', 'success');
  };

  return (
    <ErrorBoundary>
      <div className="relative min-h-screen bg-gray-50" style={{ '--map-width': `${shownMapShare}%` } as React.CSSProperties}>
        {/* Full Screen Map. The same element in both views, so the full journal keeps the running map.
            Invisible rather than hidden on a small screen: it keeps its size, and its covered markers leave the tab order. */}
        <div className={`h-screen w-full ${isJournalOpen ? 'invisible fixed inset-y-0 right-0 lg:visible lg:w-(--map-width)' : ''}`}>
          <MapContainer
            activityStatus={activityStatus}
            currentBaseId={state.currentBase}
            // Both end with the address, not a commit later with the journal's own cleanup
            isWholeTrip={isJournalOpen && isAtJournalEnd}
            onActivitySelect={handleActivitySelect}
            onBaseSelect={handleStopSelect}
            selectedActivityId={state.selectedActivity}
            storyKeys={isJournalOpen ? storyKeys : null}
            tripData={tripData}
          />
        </div>

        {isJournalOpen && (
          <>
            <JournalStory onEndChange={setIsAtJournalEnd} onFollow={setStoryKeys} ref={storyRef} trip={tripData} tripId={tripId} />
            <SplitHandle
              label="Map width"
              max={maxMapShare}
              min={JOURNAL_MAP_SHARE.min}
              onChange={handleMapShareChange}
              value={shownMapShare}
            />
          </>
        )}

        {/* Floating Timeline Strip */}
        {!isJournalOpen && (
          <TimelineStrip
            currentStopId={state.currentBase}
            onStopSelect={handleStopSelect}
            stopProgress={stopProgress}
            stops={tripData.stops}
          />
        )}

        {/* Floating User Menu - pinned to the top-right corner */}
        <UserMenu
          onEditStops={isOnline ? () => setIsStopsEditorOpen(true) : undefined}
          onEditTrip={isOnline && tripSummary ? () => setIsEditTripModalOpen(true) : undefined}
          tripId={tripId}
        />

        {isEditTripModalOpen && tripSummary && (
          <TripMetadataFormModal isOpen onClose={() => setIsEditTripModalOpen(false)} trip={tripSummary} />
        )}

        {isStopsEditorOpen && <StopsEditor onClose={() => setIsStopsEditorOpen(false)} tripData={tripData} />}

        {/* Responsive Activities Panel */}
        {!isJournalOpen && currentStop && state.currentBase && (
          <ActivitiesPanel
            accommodation={currentStop.accommodation}
            activities={sortedActivities}
            baseId={state.currentBase}
            baseLocation={currentStop.location}
            initialTab={panelTabRef.current}
            isVisible={isActivitiesPanelVisible}
            onActivitySelect={handleActivitySelect}
            onExportSuccess={handleExportSuccess}
            onHide={handleHideActivitiesPanel}
            onItemDone={handleItemDone}
            onReorder={handleActivityReorder}
            scenicWaypoints={currentStop.scenic_waypoints || []}
            selectedActivityId={state.selectedActivity}
            stopName={currentStop.name}
            tripData={tripData}
            tripId={tripId}
          />
        )}

        {/* Toast Notifications */}
        {toast.show && (
          <Toast action={toast.action} message={toast.message} onClose={handleToastClose} show={toast.show} type={toast.type} />
        )}

        {/* Offline Indicator */}
        <OfflineIndicator />

        {/* Sync status for shared-plan trust. Over the map, so in the full journal it moves clear of the day list. */}
        <SyncIndicator className={isJournalOpen ? 'lg:top-4 lg:left-[calc(100%-var(--map-width)+1rem)]' : ''} />
      </div>
    </ErrorBoundary>
  );
};

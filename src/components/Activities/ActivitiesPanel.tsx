import { ArrowDownTrayIcon, ChevronDownIcon, ChevronUpIcon, MagnifyingGlassIcon, PlusIcon, XMarkIcon } from '@heroicons/react/24/outline';
import type React from 'react';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { WaypointListItem } from '@/components/Activities/WaypointListItem';
import { AccommodationCard } from '@/components/Cards/AccommodationCard';
import { POISearchResultCard } from '@/components/Cards/POISearchResultCard';
import { WeatherCard } from '@/components/Cards/WeatherCard';
import { AccommodationFormModal } from '@/components/Editing/AccommodationFormModal';
import { ActivityFormModal } from '@/components/Editing/ActivityFormModal';
import { WaypointFormModal } from '@/components/Editing/WaypointFormModal';
import { JournalEntryActions, JournalMediaActions, JournalTab } from '@/components/Journal';
import { ConfirmDialog } from '@/components/Layout/ConfirmDialog';
import { buildActivityTodoMap, TodoList } from '@/components/Todos';
import { useAppStateContext } from '@/contexts/AppStateContext';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useScreenSize } from '@/hooks/useScreenSize';
import { useCreateActivity, useDeleteActivity, useDeleteWaypoint } from '@/hooks/useTripMutations';
import { useTripToday } from '@/hooks/useTripToday';
import { useWeather } from '@/hooks/useWeather';
import { ExportService } from '@/services/exportService';
import { PlacesService } from '@/services/placesService';
import type { Accommodation, Activity, TripData } from '@/types';
import type { Coordinates, ScenicWaypoint } from '@/types/map';
import type { POIDetails } from '@/types/poi';
import { inferActivityType } from '@/utils/activityUtils';
import { flyTickToJournal } from '@/utils/celebrate';
import { countStopEvents } from '@/utils/journalUtils';
import { countActiveTodos } from '@/utils/todoUtils';
import { partitionByVisit } from '@/utils/tripUtils';
import { DraggableActivitiesList } from './DraggableActivity';

// Constants for mobile panel resize
const MOBILE_MIN_PANEL_HEIGHT = 40; // Just the handle visible
// On a phone the expanded strip sits at top-2 beside the avatar and ends near
// 78px, plus an 8px gap. A taller sheet would slide its drag handle under the
// strip, out of reach.
const MOBILE_TIMELINE_HEIGHT = 88;
const MOBILE_DEFAULT_PANEL_RATIO = 0.5; // Default to 50% of available height
const LEAVE_MS = 720;
// The count-tick's 80ms delay and 320ms rise (index.css), with a little to spare.
const COUNT_TICK_MS = 480;

type PanelTab = 'plan' | 'journal' | 'todo';
const PANEL_TABS: PanelTab[] = ['plan', 'journal', 'todo'];

interface ActivitiesPanelProps {
  accommodation?: Accommodation;
  activities: Activity[];
  baseId: string;
  baseLocation: Coordinates;
  className?: string;
  initialTab?: PanelTab;
  isVisible?: boolean; // New prop for mobile visibility control
  onActivitySelect: (activityId: string) => void;
  onExportSuccess?: () => void;
  onHide?: () => void; // Legacy prop for mobile panel hiding (deprecated, kept for compatibility)
  onItemDone: (itemId: string) => void;
  onReorder: (orderedActivityIds: string[]) => void;
  scenicWaypoints?: ScenicWaypoint[];
  selectedActivityId?: string | null;
  stopName: string;
  tripData: TripData;
  // The route id, not tripData.trip_id: that field is optional, and an empty one
  // would aim every write at the wrong query key.
  tripId: string;
}

export const ActivitiesPanel: React.FC<ActivitiesPanelProps> = ({
  accommodation,
  activities,
  scenicWaypoints = [],
  stopName,
  baseId,
  baseLocation,
  selectedActivityId,
  tripData,
  tripId,
  isVisible = true,
  initialTab = 'plan',
  onActivitySelect,
  onItemDone,
  onReorder,
  onExportSuccess,
  onHide: _onHide, // Kept for backward compatibility but no longer used
  className = '',
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isScenicWaypointsExpanded, setIsScenicWaypointsExpanded] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // POI Search state from global context
  const { state, dispatch } = useAppStateContext();
  const { poiSearch } = state;
  // The results outlive the panel, so the words that found them have to as well.
  const [searchInputValue, setSearchInputValue] = useState(poiSearch.query);

  // Editing state (M4): pencil/add open the form modal, trash opens a confirm
  const isOnline = useOnlineStatus();

  // Built once here and handed down, so every card, the To do tab and its list
  // judge their todos against the same trip-local day.
  const today = useTripToday(tripData.timezone);
  const readyCount = countActiveTodos(tripData.todos, today, tripData.end_date);
  const todoByActivity = useMemo(() => buildActivityTodoMap(tripData.todos, today), [tripData.todos, today]);
  const createActivityMutation = useCreateActivity(tripId);
  const deleteActivityMutation = useDeleteActivity(tripId);
  const deleteWaypointMutation = useDeleteWaypoint(tripId);
  const [activityModal, setActivityModal] = useState<{ mode: 'create' } | { mode: 'edit'; activity: Activity } | null>(null);
  const [deletingActivity, setDeletingActivity] = useState<Activity | null>(null);
  const [isAccommodationModalOpen, setIsAccommodationModalOpen] = useState(false);
  const [waypointModal, setWaypointModal] = useState<{ mode: 'create' } | { mode: 'edit'; waypoint: ScenicWaypoint } | null>(null);
  const [deletingWaypoint, setDeletingWaypoint] = useState<ScenicWaypoint | null>(null);

  // A ticked item vanishes from the cache's planned list at once. It stays listed
  // for LEAVE_MS so its card can hold for the check, then fold out (.plan-list in
  // index.css, same 720ms). A timer, not animationend, ends it: under reduced
  // motion no animation runs, and a stale id would misfire on the next stop.
  const [leaving, setLeaving] = useState<string[]>([]);
  // Ticked in the Plan since the Journal last showed them; the Journal greets them once.
  const [unseen, setUnseen] = useState<string[]>([]);
  // Ticks whose check is still flying to the Journal tab. The count waits for them,
  // so it goes up as the check lands, not before it leaves.
  const [flying, setFlying] = useState<string[]>([]);
  // The count-tick plays on the Journal pill for its own short while: from the tap,
  // or from the landing when a check flies. A class added to a mounted pill would
  // replay it on the old number, so it is never switched on mid-flight.
  const [countTicks, setCountTicks] = useState(0);

  // Done items leave both planned lists and reappear in the Journal tab, ordered
  // by when they happened (Req 3.1). The full arrays stay untouched for the map,
  // the timeline, and the sort orders new items are appended with.
  const { planned, plannedWaypoints } = partitionByVisit(activities, scenicWaypoints, leaving);

  // Plan is the default, and the choice rides out stop changes: this component
  // outlives them. Not persisted. Back from the full journal it opens on Journal.
  const [tab, setTab] = useState<PanelTab>(initialTab);
  const tabIds = useId();
  const tabRefs = useRef<Record<PanelTab, HTMLButtonElement | null>>({ plan: null, journal: null, todo: null });
  const journalCount = useMemo(() => countStopEvents(tripData, baseId), [tripData, baseId]);
  // Only flights the cache already counts: the optimistic patch lands a beat after
  // the tap, and a rollback or a stop change drops the item from this list.
  const shownJournalCount =
    journalCount - [...activities, ...scenicWaypoints].filter((item) => item.status?.done && flying.includes(item.activity_id)).length;
  const journalPillRef = useRef<HTMLSpanElement>(null);

  const handleTabKeyDown = (event: React.KeyboardEvent) => {
    const last = PANEL_TABS.length - 1;
    const at = PANEL_TABS.indexOf(tab);
    const next =
      event.key === 'ArrowRight'
        ? (at + 1) % PANEL_TABS.length
        : event.key === 'ArrowLeft'
          ? (at - 1 + PANEL_TABS.length) % PANEL_TABS.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null;
    if (next === null) {
      return;
    }
    event.preventDefault();
    setTab(PANEL_TABS[next]);
    tabRefs.current[PANEL_TABS[next]]?.focus();
  };

  // While a card leaves, the live region says where it went.
  const journalArrived = leaving.length > 0;
  const tickCount = () => {
    setCountTicks((n) => n + 1);
    setTimeout(() => setCountTicks((n) => n - 1), COUNT_TICK_MS);
  };
  const handleItemDone = (itemId: string) => {
    setLeaving((ids) => [...ids, itemId]);
    setUnseen((ids) => [...ids, itemId]);
    setTimeout(() => setLeaving((ids) => ids.filter((id) => id !== itemId)), LEAVE_MS);
    const card = [...document.querySelectorAll<HTMLElement>('.plan-list [data-activity-id]')].find(
      (el) => el.dataset.activityId === itemId
    );
    const box = card?.querySelector<HTMLElement>('input[type="checkbox"] + span');
    const land = () => {
      setFlying((ids) => ids.filter((id) => id !== itemId));
      tickCount();
    };
    if (box && flyTickToJournal(box, () => journalPillRef.current ?? tabRefs.current.journal, land)) {
      setFlying((ids) => [...ids, itemId]);
    } else {
      tickCount();
    }
    onItemDone(itemId);
  };
  // JournalTab keeps its own copy from when it opened, so clearing here doesn't cut the greeting short.
  useEffect(() => {
    if (tab === 'journal') {
      setUnseen([]);
    }
  }, [tab]);

  // Screen size detection
  const { isMobile } = useScreenSize();

  // Mobile panel height state and drag tracking
  const [mobilePanelHeight, setMobilePanelHeight] = useState<number | null>(null);
  const isDraggingRef = useRef(false);
  const dragStartYRef = useRef(0);
  const dragStartHeightRef = useRef(0);

  // Calculate max panel height (viewport - timeline)
  const getMaxPanelHeight = useCallback(() => {
    if (typeof window === 'undefined') return 500;
    return window.innerHeight - MOBILE_TIMELINE_HEIGHT;
  }, []);

  // Initialize mobile panel height on first render
  useEffect(() => {
    if (isMobile && mobilePanelHeight === null) {
      const maxHeight = getMaxPanelHeight();
      setMobilePanelHeight(Math.round(maxHeight * MOBILE_DEFAULT_PANEL_RATIO));
    }
  }, [isMobile, mobilePanelHeight, getMaxPanelHeight]);

  // Clamp height between min and max bounds
  const clampHeight = useCallback(
    (height: number) => {
      const maxHeight = getMaxPanelHeight();
      return Math.max(MOBILE_MIN_PANEL_HEIGHT, Math.min(height, maxHeight));
    },
    [getMaxPanelHeight]
  );

  // Touch event handlers for mobile resize
  const handleTouchStart = useCallback(
    (e: React.TouchEvent) => {
      if (!isMobile) return;
      isDraggingRef.current = true;
      dragStartYRef.current = e.touches[0].clientY;
      dragStartHeightRef.current = mobilePanelHeight ?? getMaxPanelHeight() * MOBILE_DEFAULT_PANEL_RATIO;
    },
    [isMobile, mobilePanelHeight, getMaxPanelHeight]
  );

  const handleTouchMove = useCallback(
    (e: React.TouchEvent) => {
      if (!(isDraggingRef.current && isMobile)) return;
      const deltaY = dragStartYRef.current - e.touches[0].clientY;
      const newHeight = clampHeight(dragStartHeightRef.current + deltaY);
      setMobilePanelHeight(newHeight);
    },
    [isMobile, clampHeight]
  );

  const handleTouchEnd = useCallback(() => {
    isDraggingRef.current = false;
  }, []);

  const RESIZE_STEP = 40;

  const handleResizeKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (!isMobile) return;
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const current = mobilePanelHeight ?? getMaxPanelHeight() * MOBILE_DEFAULT_PANEL_RATIO;
        const delta = e.key === 'ArrowUp' ? RESIZE_STEP : -RESIZE_STEP;
        setMobilePanelHeight(clampHeight(current + delta));
      }
    },
    [isMobile, mobilePanelHeight, getMaxPanelHeight, clampHeight]
  );

  // Mouse event handlers for desktop testing
  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (!isMobile) return;
      e.preventDefault();
      isDraggingRef.current = true;
      dragStartYRef.current = e.clientY;
      dragStartHeightRef.current = mobilePanelHeight ?? getMaxPanelHeight() * MOBILE_DEFAULT_PANEL_RATIO;

      const handleMouseMove = (moveEvent: MouseEvent) => {
        if (!isDraggingRef.current) return;
        const deltaY = dragStartYRef.current - moveEvent.clientY;
        const newHeight = clampHeight(dragStartHeightRef.current + deltaY);
        setMobilePanelHeight(newHeight);
      };

      const handleMouseUp = () => {
        isDraggingRef.current = false;
        document.removeEventListener('mousemove', handleMouseMove);
        document.removeEventListener('mouseup', handleMouseUp);
      };

      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
    },
    [isMobile, mobilePanelHeight, getMaxPanelHeight, clampHeight]
  );

  // Weather data management (cached and refreshed by TanStack Query)
  const { weather: weatherData, isStale: isWeatherStale, updatedAt: weatherUpdatedAt } = useWeather(baseLocation, baseId);

  // The Activities toggle and the header's collapse button swap places, so the one that mounts
  // takes focus. A marker picked on the map expands the list too, and must not pull focus here.
  const focusAfterToggleRef = useRef(false);
  const focusIfToggled = (node: HTMLButtonElement | null) => {
    if (node && focusAfterToggleRef.current) {
      focusAfterToggleRef.current = false;
      node.focus();
    }
  };

  const toggleExpanded = () => {
    focusAfterToggleRef.current = true;
    setIsExpanded(!isExpanded);
  };

  const toggleScenicWaypoints = () => {
    setIsScenicWaypointsExpanded(!isScenicWaypointsExpanded);
  };

  const handleExport = () => {
    if (!tripData) {
      return;
    }

    try {
      ExportService.exportAndDownload(tripData);
      onExportSuccess?.();
    } catch {
      // Export failed — the user sees no download appear
    }
  };

  // POI Search handlers
  const handleSearch = useCallback(async () => {
    const query = searchInputValue.trim();
    if (!query) return;

    dispatch({ type: 'SET_POI_SEARCH_QUERY', payload: query });
    dispatch({ type: 'SET_POI_SEARCH_LOADING', payload: true });

    try {
      const placesService = PlacesService.getInstance();
      const results = await placesService.textSearchWithLocationBias(query, baseLocation, 5000);
      dispatch({ type: 'SET_POI_SEARCH_RESULTS', payload: results });
    } catch (error) {
      dispatch({
        type: 'SET_POI_SEARCH_ERROR',
        payload: error instanceof Error ? error.message : 'Search failed',
      });
    }
  }, [searchInputValue, baseLocation, dispatch]);

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      handleSearch();
    }
  };

  const handleClearSearch = () => {
    setSearchInputValue('');
    dispatch({ type: 'CLEAR_POI_SEARCH' });
  };

  // JournalTab hands over every entry's id and can't tell which have a place on the
  // map. One without coordinates clears the selection, so the previous entry's
  // marker doesn't sit there as if it were this one's.
  const handleSelectEntry = (entryId: string) => {
    const place = tripData.journal_entries?.find((entry) => entry.entry_id === entryId)?.place;
    const hasCoordinates = typeof place?.lat === 'number' && typeof place?.lng === 'number';
    dispatch({ type: 'SELECT_JOURNAL_ENTRY', payload: hasCoordinates ? entryId : null });
  };

  const handleAddActivityFromPOI = useCallback(
    (poi: POIDetails) => {
      if (!tripId) {
        return;
      }
      createActivityMutation.mutate({
        stopId: baseId,
        sortOrder: activities.length,
        tempId: crypto.randomUUID(),
        input: {
          name: poi.name,
          type: inferActivityType(poi.name, undefined, poi.types),
          lat: poi.location.lat,
          lng: poi.location.lng,
          address: poi.formatted_address,
          duration: '1-2 hours',
          url: poi.website,
          remarks: poi.rating ? `Rating: ${poi.rating}/5 (${poi.user_ratings_total} reviews)` : undefined,
          thumbnailUrl: poi.photos?.[0]?.photo_reference,
          googlePlaceId: poi.place_id,
        },
      });
    },
    [baseId, tripId, activities.length, createActivityMutation]
  );

  // A marker picked on the map opens the tab and section holding its card and
  // brings the card into view. Keyed on the selection alone, so collapsing a
  // section while something is selected stays collapsed.
  const selectedIsPlannedWaypoint = plannedWaypoints.some((waypoint) => waypoint.activity_id === selectedActivityId);
  // Read through a ref: ticking the selected item must not flip the tab under the
  // user's finger, only a new selection picks the tab.
  const selectedIsDoneRef = useRef(false);
  selectedIsDoneRef.current = [...activities, ...scenicWaypoints].some(
    (item) => item.activity_id === selectedActivityId && (item.status?.done ?? false)
  );
  useEffect(() => {
    if (selectedActivityId) {
      setTab(selectedIsDoneRef.current ? 'journal' : 'plan');
    }
  }, [selectedActivityId]);
  useEffect(() => {
    if (!selectedActivityId) return;
    if (!selectedIsDoneRef.current) {
      if (selectedIsPlannedWaypoint) {
        setIsScenicWaypointsExpanded(true);
      } else {
        setIsExpanded(true);
      }
    }
    // Slightly longer than the 300ms expand, so the card is measured where it lands
    const timer = setTimeout(() => {
      const card = scrollContainerRef.current?.querySelector(`[data-activity-id="${selectedActivityId}"]`);
      const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      // 'nearest' leaves a card that is already in view alone, so a click in the list doesn't jump
      card?.scrollIntoView?.({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'nearest' });
    }, 350);
    return () => clearTimeout(timer);
  }, [selectedActivityId, selectedIsPlannedWaypoint]);

  // Mobile slide-out animation classes
  const mobileClasses = isVisible ? 'translate-y-0' : 'translate-y-full';

  // Hide panel completely on mobile when not visible
  if (!isVisible && isMobile) {
    return null;
  }

  // Calculate mobile panel style
  const mobilePanelStyle: React.CSSProperties | undefined =
    isMobile && mobilePanelHeight !== null ? { height: `${mobilePanelHeight}px` } : undefined;

  const journalPill = (
    <span
      className={`inline-block rounded-full bg-gray-900/10 px-1.5 text-gray-700 text-xs tabular-nums ${countTicks > 0 ? 'visited-count-tick' : ''}`}
      key={shownJournalCount}
      ref={journalPillRef}
    >
      {shownJournalCount}
    </span>
  );

  const tabLabel = (name: PanelTab) => {
    if (name === 'plan') {
      return 'Plan';
    }
    if (name === 'journal') {
      return (
        <>
          Journal
          {shownJournalCount > 0 && journalPill}
        </>
      );
    }
    return (
      <>
        To do
        {readyCount > 0 && (
          <span className="rounded-full bg-amber-500 px-1.5 font-bold text-gray-900 text-xs tabular-nums">{readyCount}</span>
        )}
      </>
    );
  };

  // The visible text is a word and a pill, which would read as "Journal 3". The
  // label keeps the names the tabs have always had.
  const tabAriaLabel = (name: PanelTab) => {
    if (name === 'journal') {
      return `Journal (${journalCount})`;
    }
    if (name === 'todo') {
      return readyCount > 0 ? `To do, ${readyCount} ready` : 'To do';
    }
    return;
  };

  return (
    <div
      className={`fixed right-0 bottom-0 left-0 z-10 rounded-t-xl border-white/20 border-t bg-white/30 shadow-md backdrop-blur-sm transition-transform duration-400 ease-in-out sm:absolute sm:top-16 sm:right-4 sm:bottom-auto sm:left-auto sm:rounded-xl sm:border ${mobileClasses}
        ${
          isMobile
            ? 'w-full max-w-full overflow-hidden'
            : // The Journal and To do lists scroll inside the panel, so they get the full height too
              isExpanded || isScenicWaypointsExpanded || tab !== 'plan'
              ? 'h-[calc(100vh-4rem)] w-full max-w-full overflow-hidden sm:bottom-4 sm:h-[calc(100vh-5rem)] sm:w-96 sm:max-w-96'
              : 'h-auto max-h-[60vh] w-full max-w-full sm:max-h-[calc(100vh-5rem)] sm:w-96 sm:max-w-96'
        }
        ${className}
      `}
      style={mobilePanelStyle}
    >
      {/* Panel Content */}
      <div className="flex h-full flex-col">
        {/* The handle and the tabs share one band, outside the scroller so the tabs stay in reach while the content scrolls.
            Its corners match the panel's, which doesn't clip while it is collapsed on desktop. */}
        <div className="shrink-0 rounded-t-xl border-gray-900/10 border-b bg-white/80">
          {/* Mobile Resize Handle */}
          {isMobile && (
            <div
              aria-label="Resize panel"
              aria-valuemax={getMaxPanelHeight()}
              aria-valuemin={MOBILE_MIN_PANEL_HEIGHT}
              aria-valuenow={mobilePanelHeight ?? Math.round(getMaxPanelHeight() * MOBILE_DEFAULT_PANEL_RATIO)}
              className="flex shrink-0 cursor-grab touch-none justify-center py-3 active:cursor-grabbing"
              onKeyDown={handleResizeKeyDown}
              onMouseDown={handleMouseDown}
              onTouchEnd={handleTouchEnd}
              onTouchMove={handleTouchMove}
              onTouchStart={handleTouchStart}
              role="slider"
              tabIndex={0}
            >
              <div className="h-1.5 w-10 rounded-full bg-gray-400" />
            </div>
          )}

          {/* Plan, Journal and To do */}
          <div aria-label="Stop views" className="flex px-3" onKeyDown={handleTabKeyDown} role="tablist">
            {PANEL_TABS.map((name) => {
              const selected = tab === name;
              return (
                <button
                  aria-controls={`${tabIds}-panel`}
                  aria-label={tabAriaLabel(name)}
                  aria-selected={selected}
                  className={`relative flex min-h-[44px] flex-1 touch-manipulation items-center justify-center gap-1.5 px-2 text-sm transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-alpine-teal focus-visible:-outline-offset-2 ${
                    selected ? 'font-semibold text-gray-900' : 'font-medium text-gray-700 hover:text-gray-900'
                  }`}
                  id={`${tabIds}-${name}`}
                  key={name}
                  onClick={() => setTab(name)}
                  ref={(node) => {
                    tabRefs.current[name] = node;
                  }}
                  role="tab"
                  tabIndex={selected ? 0 : -1}
                  type="button"
                >
                  {tabLabel(name)}
                  {selected && <span aria-hidden="true" className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-alpine-teal-deep" />}
                </button>
              );
            })}
          </div>
        </div>
        {/* The live region sits outside both panels and stays mounted, so the first announcement is read. */}
        <span aria-live="polite" className="sr-only">
          {journalArrived ? `Moved to Journal, ${journalCount} so far` : ''}
        </span>

        {/* Scrollable Content Area — named so stop changes page-turn the content while the glass frame stays put.
            It owns the inset and the gap between blocks, so the content inside adds neither. */}
        <div
          aria-labelledby={`${tabIds}-${tab}`}
          // Without the Plan's footer the content meets the bottom of the phone sheet, so it clears the home indicator itself
          className={`flex-1 space-y-3 overflow-y-auto overscroll-contain p-3 ${tab === 'plan' ? '' : 'max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))]'}`}
          id={`${tabIds}-panel`}
          ref={scrollContainerRef}
          role="tabpanel"
          style={{ viewTransitionName: 'panel-content' }}
        >
          {/* Mounted once and only hidden, never unmounted by a tab switch: an open form or
              delete confirm (portaled out of here) then survives a tab switch, a POI search
              or a marker tap, so a draft is never lost. First, because space-y-3 skips only
              the last child: hidden at the end, it would leave a gap under the last block. */}
          <div hidden={tab !== 'todo'}>
            <TodoList today={today} tripData={tripData} tripId={tripId} />
          </div>
          {tab === 'journal' && (
            <JournalTab
              accommodation={accommodation}
              arrivedIds={unseen}
              onDeleteActivity={isOnline ? setDeletingActivity : undefined}
              onDeleteWaypoint={isOnline ? setDeletingWaypoint : undefined}
              onEditActivity={isOnline ? (activity) => setActivityModal({ mode: 'edit', activity }) : undefined}
              onEditWaypoint={isOnline ? (waypoint) => setWaypointModal({ mode: 'edit', waypoint }) : undefined}
              onItemDone={onItemDone}
              onSelect={onActivitySelect}
              onSelectEntry={handleSelectEntry}
              renderEntryActions={(entry) => <JournalEntryActions entry={entry} trip={tripData} tripId={tripId} />}
              renderMediaActions={(media) => <JournalMediaActions key={media.media_id} media={media} trip={tripData} tripId={tripId} />}
              selectedActivityId={selectedActivityId}
              selectedEntryId={state.selectedJournalEntry}
              stopId={baseId}
              todoByActivity={todoByActivity}
              trip={tripData}
              tripId={tripId}
            />
          )}
          {tab === 'plan' && (
            <>
              {/* Accommodation Card - Visible when accommodation exists */}
              {accommodation ? (
                <AccommodationCard
                  accommodation={accommodation}
                  onEdit={isOnline ? () => setIsAccommodationModalOpen(true) : undefined}
                  stopName={stopName}
                />
              ) : (
                isOnline && (
                  <button
                    className="flex min-h-11 w-full touch-manipulation items-center justify-center gap-2 rounded-lg border border-alpine-teal/30 border-dashed bg-alpine-teal/10 px-4 py-2 font-medium text-alpine-teal-deep text-sm transition-all duration-200 hover:bg-alpine-teal/20"
                    onClick={() => setIsAccommodationModalOpen(true)}
                    type="button"
                  >
                    <PlusIcon className="h-4 w-4" />
                    Add accommodation
                  </button>
                )
              )}

              {/* Scenic Waypoints Section */}
              {plannedWaypoints.length > 0 && (
                <div className="space-y-3">
                  <button
                    aria-expanded={isScenicWaypointsExpanded}
                    className="flex min-h-11 w-full touch-manipulation items-center justify-center gap-2 rounded-lg border border-violet-500/30 bg-violet-500/20 px-4 py-2 font-medium text-violet-700 transition-all duration-200 hover:bg-violet-500/30 hover:shadow-md active:bg-violet-500/40"
                    onClick={toggleScenicWaypoints}
                    type="button"
                  >
                    <span>🏞️ Scenic Waypoints ({plannedWaypoints.length})</span>
                    {isScenicWaypointsExpanded ? <ChevronUpIcon className="h-4 w-4" /> : <ChevronDownIcon className="h-4 w-4" />}
                  </button>

                  {isScenicWaypointsExpanded && (
                    <>
                      <div className="plan-list space-y-3">
                        {plannedWaypoints.map((waypoint) => (
                          // A wrapper per card, like the activities': the fold-out animates it, not the card
                          <div key={waypoint.activity_id}>
                            <WaypointListItem
                              accommodation={accommodation}
                              isSelected={selectedActivityId === waypoint.activity_id}
                              onDelete={isOnline ? setDeletingWaypoint : undefined}
                              onDone={handleItemDone}
                              onEdit={isOnline ? (waypoint) => setWaypointModal({ mode: 'edit', waypoint }) : undefined}
                              onSelect={onActivitySelect}
                              trip={tripData}
                              tripId={tripId}
                              waypoint={waypoint}
                            />
                          </div>
                        ))}
                      </div>
                      {isOnline && (
                        <button
                          className="flex min-h-11 w-full touch-manipulation items-center justify-center gap-2 rounded-lg border border-alpine-teal/30 border-dashed bg-alpine-teal/10 px-4 py-2 font-medium text-alpine-teal-deep text-sm transition-all duration-200 hover:bg-alpine-teal/20"
                          onClick={() => setWaypointModal({ mode: 'create' })}
                          type="button"
                        >
                          <PlusIcon className="h-4 w-4" />
                          Add waypoint
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* Add-waypoint affordance when the stop has none yet */}
              {plannedWaypoints.length === 0 && isOnline && (
                <button
                  className="flex min-h-11 w-full touch-manipulation items-center justify-center gap-2 rounded-lg border border-alpine-teal/30 border-dashed bg-alpine-teal/10 px-4 py-2 font-medium text-alpine-teal-deep text-sm transition-all duration-200 hover:bg-alpine-teal/20"
                  onClick={() => setWaypointModal({ mode: 'create' })}
                  type="button"
                >
                  <PlusIcon className="h-4 w-4" />
                  Add waypoint
                </button>
              )}

              {/* Activities Toggle Button */}
              {!isExpanded && (
                <button
                  aria-expanded={false}
                  className="flex min-h-11 w-full touch-manipulation items-center justify-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/20 px-4 py-2 font-medium text-sky-700 transition-all duration-200 hover:bg-sky-500/30 hover:shadow-md active:bg-sky-500/40"
                  onClick={toggleExpanded}
                  ref={focusIfToggled}
                  type="button"
                >
                  <span>📋 Activities ({planned.length})</span>
                  <ChevronDownIcon className="h-4 w-4" />
                </button>
              )}

              {/* Activities Section - Expanded State */}
              {isExpanded && (
                <>
                  {/* Activities Header */}
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-gray-900 text-lg">📋 Activities ({planned.length})</h3>
                    <button
                      aria-expanded={true}
                      aria-label="Collapse activities panel"
                      className="flex min-h-11 min-w-11 touch-manipulation items-center justify-center rounded-lg p-2 text-gray-700 transition hover:bg-white/30 focus-visible:outline-2 focus-visible:outline-alpine-teal motion-safe:active:scale-95"
                      onClick={toggleExpanded}
                      ref={focusIfToggled}
                      type="button"
                    >
                      <ChevronUpIcon className="h-5 w-5" />
                    </button>
                  </div>

                  {/* Weather Card */}
                  <WeatherCard isStale={isWeatherStale} updatedAt={weatherUpdatedAt} weatherData={weatherData} />

                  {/* Activities List */}
                  <DraggableActivitiesList
                    accommodation={accommodation}
                    activities={planned}
                    emptyMessage={activities.length > 0 ? 'Everything here is ticked off. Find it in the Journal.' : undefined}
                    // A draggable card is touch-none, which stops a swipe from scrolling the sheet on a phone
                    isDragDisabled={!isOnline || isMobile}
                    key={baseId}
                    onActivitySelect={onActivitySelect}
                    onDeleteActivity={isOnline ? setDeletingActivity : undefined}
                    onDone={handleItemDone}
                    onEditActivity={isOnline ? (activity) => setActivityModal({ mode: 'edit', activity }) : undefined}
                    onReorder={onReorder}
                    selectedActivityId={selectedActivityId}
                    todoByActivity={todoByActivity}
                    trip={tripData}
                    tripId={tripId}
                  />

                  {/* Add Activity */}
                  {isOnline && (
                    <button
                      className="flex min-h-11 w-full touch-manipulation items-center justify-center gap-2 rounded-lg border border-alpine-teal/30 border-dashed bg-alpine-teal/10 px-4 py-2 font-medium text-alpine-teal-deep text-sm transition-all duration-200 hover:bg-alpine-teal/20"
                      onClick={() => setActivityModal({ mode: 'create' })}
                      type="button"
                    >
                      <PlusIcon className="h-4 w-4" />
                      Add activity
                    </button>
                  )}
                </>
              )}

              {/* POI Search Results */}
              {poiSearch.results.length > 0 && (
                <div className="space-y-3">
                  <h3 className="font-semibold text-gray-900 text-sm">🔍 Search Results ({poiSearch.results.length})</h3>
                  {poiSearch.results.map((poi) => (
                    <POISearchResultCard key={poi.place_id} onAddToActivities={handleAddActivityFromPOI} poi={poi} />
                  ))}
                </div>
              )}

              {/* Search Error */}
              {poiSearch.error && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-700 text-sm">{poiSearch.error}</div>
              )}
            </>
          )}
        </div>

        {/* Panel Footer: Search & Download. Plan only: search adds places to the plan, and the export is the plan's file. */}
        {tab === 'plan' && (
          <div className="shrink-0 border-gray-900/10 border-t p-3 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {/* Search Row */}
            <div className="flex gap-2">
              <div className="relative flex-1">
                {/* text-base: iOS zooms the page on focus below 16px */}
                <input
                  className="h-11 w-full rounded-lg border border-gray-300/50 bg-white/70 pr-11 pl-3 text-base placeholder-gray-500 focus:border-alpine-teal focus:outline-hidden focus:ring-1 focus:ring-alpine-teal/30"
                  onChange={(e) => setSearchInputValue(e.target.value)}
                  onKeyDown={handleSearchKeyDown}
                  placeholder="Search nearby places..."
                  type="text"
                  value={searchInputValue}
                />
                {(searchInputValue || poiSearch.results.length > 0) && (
                  <button
                    aria-label="Clear search"
                    className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-sm text-gray-400 hover:text-gray-600"
                    onClick={handleClearSearch}
                  >
                    <XMarkIcon className="h-4 w-4" />
                  </button>
                )}
              </div>
              <button
                aria-label="Search"
                className="flex h-11 w-11 touch-manipulation items-center justify-center rounded-lg border border-alpine-teal/30 bg-alpine-teal/10 text-alpine-teal-deep transition-all hover:bg-alpine-teal/20 active:bg-alpine-teal/30 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={!searchInputValue.trim() || poiSearch.loading}
                onClick={handleSearch}
              >
                {poiSearch.loading ? (
                  <div className="h-4 w-4 animate-spin rounded-full border-2 border-alpine-teal border-t-transparent" />
                ) : (
                  <MagnifyingGlassIcon className="h-4 w-4" />
                )}
              </button>
              <button
                aria-label="Download trip data"
                className="flex h-11 w-11 touch-manipulation items-center justify-center rounded-lg border border-alpine-teal/30 bg-alpine-teal/10 text-alpine-teal-deep transition-all hover:bg-alpine-teal/20 active:bg-alpine-teal/30 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={!tripData}
                onClick={handleExport}
                title="Download your updated trip data with activity status and custom order"
              >
                <ArrowDownTrayIcon className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Activity create/edit modal - remounted per open so fields reset */}
      {activityModal && (
        <ActivityFormModal
          activity={activityModal.mode === 'edit' ? activityModal.activity : undefined}
          isOpen
          onClose={() => setActivityModal(null)}
          searchLocation={baseLocation}
          sortOrder={activities.length}
          stopId={baseId}
          tripId={tripId}
        />
      )}

      {/* Accommodation add/edit modal - remounted per open so fields reset */}
      {isAccommodationModalOpen && (
        <AccommodationFormModal
          accommodation={accommodation}
          isOpen
          onClose={() => setIsAccommodationModalOpen(false)}
          searchLocation={baseLocation}
          stopId={baseId}
          tripId={tripId}
        />
      )}

      {/* Waypoint create/edit modal - remounted per open so fields reset */}
      {waypointModal && (
        <WaypointFormModal
          isOpen
          onClose={() => setWaypointModal(null)}
          searchLocation={baseLocation}
          sortOrder={scenicWaypoints.length}
          stopId={baseId}
          tripId={tripId}
          waypoint={waypointModal.mode === 'edit' ? waypointModal.waypoint : undefined}
        />
      )}

      {/* Delete confirmation */}
      {deletingActivity && (
        <ConfirmDialog
          confirmLabel="Delete"
          message={`Delete "${deletingActivity.activity_name}"? This cannot be undone.`}
          onCancel={() => setDeletingActivity(null)}
          onConfirm={() => {
            deleteActivityMutation.mutate({ activityId: deletingActivity.activity_id });
            setDeletingActivity(null);
          }}
          title="Delete activity"
        />
      )}

      {deletingWaypoint && (
        <ConfirmDialog
          confirmLabel="Delete"
          message={`Delete "${deletingWaypoint.activity_name}"? This cannot be undone.`}
          onCancel={() => setDeletingWaypoint(null)}
          onConfirm={() => {
            deleteWaypointMutation.mutate({ waypointId: deletingWaypoint.activity_id });
            setDeletingWaypoint(null);
          }}
          title="Delete waypoint"
        />
      )}
    </div>
  );
};

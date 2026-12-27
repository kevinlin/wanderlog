import { ArrowLeftIcon, ArrowUpIcon } from '@heroicons/react/24/outline';
import { memo, type Ref, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { useAppStateContext } from '@/contexts/AppStateContext';
import { useTripToday } from '@/hooks/useTripToday';
import type { Activity, TripBase, TripData } from '@/types';
import { ActivityType } from '@/types/trip';
import { getActivityTypeIcon } from '@/utils/activityUtils';
import { formatDateRange, getStopTimeStatus } from '@/utils/dateUtils';
import {
  buildChapters,
  dayAnchor,
  eventKey,
  eventPlace,
  eventStopId,
  type JournalChapter,
  type JournalDay,
  keysAround,
  type RailEvent,
} from '@/utils/journalUtils';
import { getStopColor, getStopInitials } from '@/utils/stopPalette';
import { formatMinutes, formatVisitDay } from '@/utils/tripUtils';
import { EntryNode, VisitNode } from './JournalDaySection';
import { capitalise } from './JournalEntryCard';
import { JournalEntryActions } from './JournalEntryFormModal';
import { JournalNotice } from './JournalNotice';
import { JournalMediaActions } from './MediaFormModal';
import { MediaStrip } from './MediaStrip';
import { useMediaSigning } from './useMediaSigning';

// The map waits until the page has been still this long.
const SETTLE_MS = 200;
// The row 35% down the window is the one being read. The ink of .story-rail in index.css ends there too.
const READING_LINE = 0.35;
// The sign-off below the last day. Reading it shows the whole trip on the map.
const END_KEY = 'end';

// One event, one day's loose photos, or the sign-off: what the reading line can rest on.
interface StoryUnit {
  dayId: string;
  event?: RailEvent;
  stopId?: string;
}

const dayTitle = (day: JournalDay): string => (day.date ? formatVisitDay(day.date) : 'No date');
const looseKey = (day: JournalDay): string => `loose:${dayAnchor(day)}`;
const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

const summarise = (trip: TripData, days: JournalDay[]): string => {
  const media = days.flatMap((day) => [...day.events.flatMap((event) => event.media), ...day.loose]);
  const videos = media.filter((item) => item.kind === 'video').length;
  const photos = media.length - videos;
  const moments = days.reduce((sum, day) => sum + day.events.length, 0);
  return [
    trip.start_date && trip.end_date && formatDateRange(trip.start_date, trip.end_date),
    moments > 0 && plural(moments, 'moment'),
    photos > 0 && plural(photos, 'photo'),
    videos > 0 && plural(videos, 'video'),
  ]
    .filter(Boolean)
    .join(' · ');
};

// Measured, not observed: a jump can put the line on a heading, where no row
// crosses it. The next row down counts then, and the last one at the very end.
const findReadingKey = (root: HTMLElement | null): string | null => {
  const rows = [...(root?.querySelectorAll<HTMLElement>('[data-story-key]') ?? [])];
  const line = window.innerHeight * READING_LINE;
  return (rows.find((row) => row.getBoundingClientRect().bottom > line) ?? rows.at(-1))?.dataset.storyKey ?? null;
};

// The heading, paragraph or photo on the reading line, and how far into it the line is: a share
// of its height, or pixels while it is still above. Not the whole row, whose photos can re-wrap.
interface Place {
  above: number;
  el: Element;
  share: number;
}

const findPlace = (root: HTMLElement | null, key: string | null): Place | null => {
  const blocks = [...(root?.querySelectorAll(`[data-story-key="${key}"] :is(h2, h4, p, figure)`) ?? [])];
  const line = window.innerHeight * READING_LINE;
  const el = blocks.find((block) => block.getBoundingClientRect().bottom > line) ?? blocks.at(-1);
  if (!el) {
    return null;
  }
  const { height, top } = el.getBoundingClientRect();
  return { above: Math.min(line - top, 0), el, share: Math.max(line - top, 0) / (height || 1) };
};

const StopTile = ({ className, stop, stops }: { className: string; stop: TripBase; stops: TripBase[] }) => {
  const color = getStopColor(stops.indexOf(stop));
  return (
    <span aria-hidden="true" className={`flex shrink-0 items-center justify-center font-bold ${color.base} ${color.text} ${className}`}>
      {getStopInitials(stop.name)}
    </span>
  );
};

const ChapterHeader = ({ stop, stops }: { stop: TripBase; stops: TripBase[] }) => (
  <div className="mt-6 flex items-center gap-4 border-gray-900/10 border-t pt-8">
    <StopTile className="h-12 w-12 rounded-xl text-base" stop={stop} stops={stops} />
    <div className="min-w-0">
      <h2 className="text-balance font-bold text-3xl text-gray-900 leading-tight tracking-tight">{stop.name}</h2>
      <p className="text-gray-600 text-sm">
        {formatVisitDay(stop.date.from)} to {formatVisitDay(stop.date.to)}
        {stop.accommodation?.name && ` · ${stop.accommodation.name}`}
      </p>
    </div>
  </div>
);

interface StoryEventProps {
  event: RailEvent;
  onSelect: () => void;
  trip: TripData;
  tripId: string;
}

const StoryEvent = ({ event, onSelect, trip, tripId }: StoryEventProps) => {
  const isEntry = event.kind === 'entry';
  const title = isEntry ? event.entry.title : event.item.activity_name;
  const minutes = isEntry ? event.entry.duration_minutes : event.item.visit_duration_minutes;
  const note = isEntry ? event.entry.note : event.item.remarks;
  const place = isEntry ? event.entry.place?.name : event.item.location?.address;
  const meta = [event.time, minutes ? formatMinutes(minutes) : undefined].filter(Boolean).join(' · ');

  return (
    <>
      {isEntry ? <EntryNode /> : <VisitNode />}
      <h4 className={`font-semibold text-base text-gray-900 ${isEntry ? 'lg:pointer-coarse:pr-44' : ''}`}>
        {!isEntry && event.itemKind === 'activity' && (
          <span aria-hidden="true" className="mr-2">
            {getActivityTypeIcon((event.item as Activity).activity_type ?? ActivityType.OTHER)}
          </span>
        )}
        {eventPlace(event) ? (
          <button
            className="rounded-sm text-left underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-alpine-teal focus-visible:outline-offset-2"
            onClick={onSelect}
            type="button"
          >
            {title}
          </button>
        ) : (
          title
        )}
      </h4>
      {meta && <p className={`mt-0.5 text-sm tabular-nums ${isEntry ? 'text-gray-600' : 'text-emerald-700'}`}>{meta}</p>}
      {/* As written: the note is the journal, so it is never truncated or restyled as meta. */}
      {note && <p className="mt-2 max-w-[65ch] whitespace-pre-line text-pretty text-base text-gray-700">{note}</p>}
      {place && (
        <p className="mt-2 text-gray-600 text-sm">
          <span aria-hidden="true">📍</span> {place}
        </p>
      )}
      {isEntry && event.entry.source && <p className="mt-1 text-gray-600 text-sm">from {capitalise(event.entry.source)}</p>}
      {isEntry && (
        // Beside the title on a desktop, where it shows on demand and must not hold a gap open above the photos.
        <div className="mt-1 -ml-3 pointer-fine:opacity-0 transition-opacity duration-150 pointer-fine:group-focus-within:opacity-100 pointer-fine:group-hover:opacity-100 lg:absolute lg:top-0.5 lg:right-0 lg:mt-0 lg:rounded-lg lg:bg-white">
          <JournalEntryActions entry={event.entry} trip={trip} tripId={tripId} />
        </div>
      )}
    </>
  );
};

interface StoryDayProps {
  day: JournalDay;
  isSelected: (event: RailEvent) => boolean;
  onSelect: (key: string) => void;
  trip: TripData;
  tripId: string;
}

// Its own component because each day signs its own photos: one key for the whole
// trip would re-sign, and download again, every photo when one is deleted.
const StoryDay = ({ day, isSelected, onSelect, trip, tripId }: StoryDayProps) => {
  const signing = useMediaSigning(useMemo(() => [day], [day]));
  const stopNames = trip.stops.filter((stop) => day.stopIds.includes(stop.stop_id)).map((stop) => stop.name);
  const strip = {
    ...signing,
    large: true,
    renderActions: (media: JournalDay['loose'][number]) => (
      <JournalMediaActions key={media.media_id} media={media} trip={trip} tripId={tripId} />
    ),
  };

  return (
    <section aria-labelledby={`${dayAnchor(day)}-title`} className="scroll-mt-4 pt-6 outline-hidden" id={dayAnchor(day)} tabIndex={-1}>
      <h3 className="font-bold text-gray-900 text-xl" id={`${dayAnchor(day)}-title`}>
        {dayTitle(day)}
        {stopNames.length > 1 && <span className="ml-3 font-normal text-base text-gray-600">{stopNames.join(' to ')}</span>}
      </h3>
      {day.events.length > 0 && (
        <ol className="mt-1">
          {day.events.map((event) => {
            const key = eventKey(event);
            const selected = isSelected(event);
            return (
              // Rows touch, so the reading line is always on one, and each draws the rail to the next node.
              // The scroll margin puts a row just over that line, so a marker's event is also the one being read.
              <li
                aria-current={selected || undefined}
                className={`story-rail group relative scroll-mt-[34vh] pt-3 pb-5 pl-10 before:absolute before:top-3 before:-bottom-3 before:left-[11px] before:w-0.5 before:bg-gray-300 last:before:hidden ${
                  selected ? '[&>[role=img]]:ring-2 [&>[role=img]]:ring-sky-500 [&>[role=img]]:ring-offset-2' : ''
                }`}
                data-story-key={key}
                key={key}
              >
                <StoryEvent event={event} onSelect={() => onSelect(key)} trip={trip} tripId={tripId} />
                {event.media.length > 0 && (
                  <div className="mt-3">
                    <MediaStrip
                      {...strip}
                      media={event.media}
                      title={event.kind === 'entry' ? event.entry.title : event.item.activity_name}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {day.loose.length > 0 && (
        <div className="scroll-mt-[34vh] pt-3 pb-5" data-story-key={looseKey(day)}>
          <h4 className="mb-3 font-semibold text-base text-gray-900">More from the day</h4>
          <MediaStrip {...strip} media={day.loose} title={dayTitle(day)} />
        </div>
      )}
    </section>
  );
};

// A record you come back to: on the date of a journal day, in a later year, the page offers that day first.
const StoryAnniversary = ({ chapters, trip }: { chapters: JournalChapter[]; trip: TripData }) => {
  const today = useTripToday(trip.timezone);
  for (const { days, stop } of chapters) {
    // A day outside every stop is filed under the nearest one, and the trip was not there.
    const day = days.find(({ date, stopIds }) => date && date < today && date.slice(4) === today.slice(4) && stopIds.length > 0);
    if (day?.date && stop) {
      const years = Number(today.slice(0, 4)) - Number(day.date.slice(0, 4));
      return (
        <p className="mt-2 text-base text-gray-600">
          <Link
            className="inline-flex min-h-[44px] items-center rounded-sm font-medium text-alpine-teal-deep underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-alpine-teal focus-visible:outline-offset-2"
            replace
            to={{ hash: dayAnchor(day) }}
          >
            {years === 1 ? 'A year' : `${years} years`} ago today, the trip was in {stop.name}.
          </Link>
        </p>
      );
    }
  }
  return null;
};

const StoryEnd = ({ chapters, trip }: { chapters: JournalChapter[]; trip: TripData }) => {
  const today = useTripToday(trip.timezone);
  const isOver = trip.stops.every((stop) => getStopTimeStatus(stop, today) === 'past');
  const names = chapters.flatMap(({ stop }) => stop?.name ?? []);
  const way = [...new Set([names[0], names.at(-1)])].filter(Boolean).join(' to ');

  return (
    <section aria-labelledby="journal-end" className="mt-8 border-gray-900/10 border-t pt-10" data-story-key={END_KEY}>
      <h2 className="text-balance font-bold text-3xl text-gray-900 leading-tight tracking-tight" id="journal-end">
        {isOver ? 'And that was the trip.' : "That's the trip so far."}
      </h2>
      {/* The map is beside the text from lg only. */}
      {isOver && way && <p className="mt-2 hidden text-base text-gray-600 lg:block">There it is on the map, {way}.</p>}
      {!isOver && <p className="mt-2 text-base text-gray-600">The next page fills in as you go.</p>}
      <Link
        className="mt-3 -ml-2 inline-flex min-h-[44px] items-center gap-2 rounded-lg px-2 font-medium text-alpine-teal-deep text-sm transition-colors hover:bg-alpine-teal/10 focus-visible:outline-2 focus-visible:outline-alpine-teal"
        replace
        to={{ hash: dayAnchor(chapters[0].days[0]) }}
      >
        <ArrowUpIcon aria-hidden="true" className="h-4 w-4" />
        Read it again from the start
      </Link>
    </section>
  );
};

export interface JournalStoryHandle {
  // Bring a marker's event, or a stop's first event, to the reader.
  // False when the journal doesn't hold it.
  showItem: (itemId: string) => boolean;
  showStop: (stopId: string) => boolean;
}

interface JournalStoryProps {
  // Whether the reader has stopped at the sign-off.
  onEndChange?: (isAtEnd: boolean) => void;
  // The placed events before, at and after the one the reader stopped at, for the map to show together.
  // Null when the map is not the journal's: a marker with nothing in the journal, and on leaving.
  onFollow?: (keys: string[] | null) => void;
  ref?: Ref<JournalStoryHandle>;
  trip: TripData;
  // The route id, not trip.trip_id: that field is optional, and an empty one
  // would aim every write at the wrong query key.
  tripId: string;
}

// Memoised: a drag of the divider renders the page around it many times a second.
export const JournalStory = memo(({ onEndChange, onFollow, ref, trip, tripId }: JournalStoryProps) => {
  const { state, dispatch } = useAppStateContext();
  const { hash, key: locationKey } = useLocation();
  const rootRef = useRef<HTMLElement>(null);
  const navRef = useRef<HTMLElement>(null);

  const chapters = useMemo(() => buildChapters(trip), [trip]);
  const days = useMemo(() => chapters.flatMap((chapter) => chapter.days), [chapters]);
  const units = useMemo(() => {
    const map = new Map<string, StoryUnit>();
    for (const { days: chapterDays, stop } of chapters) {
      for (const day of chapterDays) {
        for (const event of day.events) {
          map.set(eventKey(event), { dayId: dayAnchor(day), event, stopId: eventStopId(trip.stops, event) });
        }
        if (day.loose.length > 0) {
          map.set(looseKey(day), { dayId: dayAnchor(day), stopId: stop?.stop_id });
        }
      }
    }
    const last = days.at(-1);
    if (last) {
      map.set(END_KEY, { dayId: dayAnchor(last) });
    }
    return map;
  }, [chapters, days, trip.stops]);

  const [readingKey, setReadingKey] = useState<string | null>(null);
  const currentDayId = readingKey ? units.get(readingKey)?.dayId : undefined;
  const around = (key: string): string[] =>
    keysAround(
      [...units].map(([row, unit]) => [row, unit.event]),
      key
    );

  const select = (key: string) => {
    const unit = units.get(key);
    if (!unit) {
      return;
    }
    onEndChange?.(key === END_KEY);
    if (key === END_KEY) {
      // The last place stays selected: it is where "Back to map" returns to.
      return;
    }
    onFollow?.(around(key));
    const { event, stopId } = unit;
    // First, because a stop change clears the selection.
    if (stopId && stopId !== state.currentBase) {
      dispatch({ type: 'SELECT_BASE', payload: stopId });
    }
    if (event?.kind === 'visit' && eventPlace(event)) {
      dispatch({ type: 'SELECT_ACTIVITY', payload: event.item.activity_id });
    } else {
      // Null clears an activity too, so the map never marks a place the reader has left.
      dispatch({ type: 'SELECT_JOURNAL_ENTRY', payload: event?.kind === 'entry' && eventPlace(event) ? event.entry.entry_id : null });
    }
  };

  // Where following a unit takes the map: its stop, and the places around it.
  const targetOf = (key: string | null): string | null => {
    const unit = key ? units.get(key) : undefined;
    if (!(key && unit)) {
      return null;
    }
    const places = around(key).map((row) => {
      const event = units.get(row)?.event;
      return [row, event && eventPlace(event)];
    });
    return JSON.stringify([unit.stopId, places]);
  };

  const place = useRef<Place | null>(null);

  // What the listener below needs from the latest render.
  const latest = useRef({ currentDayId, readingKey, select, targetOf });
  latest.current = { currentDayId, readingKey, select, targetOf };
  const followed = useRef<{ key: string | null; target: string | null }>({ key: null, target: null });
  // Where a click, a jump or a new width left the page. The scroll it makes itself is not reading,
  // so it holds the event being read. Any other scroll is the reader's, and ends it.
  const heldAt = useRef<number | null>(null);
  const waitForStillness = useRef(() => {});

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const settle = () => {
      const { currentDayId: day, readingKey: key, select: follow, targetOf: target } = latest.current;
      if (key && key !== followed.current.key) {
        follow(key);
      }
      followed.current = { key, target: target(key) };
      heldAt.current = null;
      place.current = findPlace(rootRef.current, key);
      // The address keeps up with the reading, so a reload, Back or a copied link opens here.
      // Past the router on purpose: it would treat this as a jump.
      const { history, location, scrollY } = window;
      history.replaceState(history.state, '', day && scrollY > 0 ? `#${day}` : location.pathname + location.search);
    };
    const wait = () => {
      clearTimeout(timer);
      timer = setTimeout(settle, SETTLE_MS);
    };
    const read = () => {
      if (heldAt.current === null || Math.abs(window.scrollY - heldAt.current) >= 1) {
        heldAt.current = null;
        const key = findReadingKey(rootRef.current);
        setReadingKey(key);
        place.current = findPlace(rootRef.current, key);
      }
      wait();
    };
    waitForStillness.current = wait;
    wait();
    window.addEventListener('scroll', read, { passive: true });
    return () => {
      clearTimeout(timer);
      window.removeEventListener('scroll', read);
    };
  }, []);

  // A refetch rebuilds the units and moves nothing, so it never undoes a click.
  // A tidy edit can delete the row being read, or give it another stop or place:
  // then the map follows again.
  useEffect(() => {
    setReadingKey((key) => (key && units.has(key) ? key : findReadingKey(rootRef.current)));
    const { key, target } = followed.current;
    if (key && latest.current.targetOf(key) !== target) {
      followed.current = { key: null, target: null };
      waitForStillness.current();
    }
    place.current = findPlace(rootRef.current, latest.current.readingKey);
  }, [units]);

  // A new width moves every row, and the browser's own scroll anchoring is off while a margin
  // changes.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) {
      return;
    }
    let width = root.clientWidth;
    const observer = new ResizeObserver(() => {
      if (root.clientWidth === width) {
        return;
      }
      width = root.clientWidth;
      const at = place.current;
      // At the very top the reader is on the header, and it stays there.
      if (!at?.el.isConnected || window.scrollY === 0) {
        return;
      }
      const { height, top } = at.el.getBoundingClientRect();
      window.scrollBy(0, at.share * height + at.above - (window.innerHeight * READING_LINE - top));
      heldAt.current = window.scrollY;
      waitForStillness.current();
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  // The map belongs to the trip page, and outlives the journal.
  useEffect(
    () => () => {
      onEndChange?.(false);
      onFollow?.(null);
    },
    [onEndChange, onFollow]
  );

  // Marks a unit as followed, so the settle after a click leaves the map where the click put it.
  const hold = (key: string | null) => {
    followed.current = { key, target: targetOf(key) };
    heldAt.current = window.scrollY;
    place.current = findPlace(rootRef.current, key ?? latest.current.readingKey);
    waitForStillness.current();
  };

  const pick = (key: string) => {
    select(key);
    setReadingKey(key);
    hold(key);
  };

  const show = (key: string | undefined): boolean => {
    const row = key && rootRef.current?.querySelector(`[data-story-key="${key}"]`);
    if (!row) {
      // Still a click: the caller takes the map somewhere, and a waiting follow must not take it back.
      onEndChange?.(false);
      onFollow?.(null);
      hold(readingKey);
      return false;
    }
    row.scrollIntoView();
    pick(key);
    return true;
  };

  useImperativeHandle(ref, () => ({
    showItem: (itemId) => show([`activity:${itemId}`, `waypoint:${itemId}`, `entry:${itemId}`].find((key) => units.has(key))),
    // An event of that stop, not its chapter: a shared day opens the chapter with the stop before.
    showStop: (stopId) => show([...units].find(([, unit]) => unit.stopId === stopId)?.[0]),
  }));

  // Every navigation has its own key, so a second click on the same day jumps again.
  // The day's first event is set, not measured: a short day sits above the reading line.
  // The settle selects it, not this: on a reload the trip page sets its own stop in
  // the same commit, and that would clear a selection made here.
  const jumpToDay = useRef((_id: string) => {});
  jumpToDay.current = (id) => {
    const day = id ? document.getElementById(id) : null;
    (day ?? rootRef.current)?.focus({ preventScroll: true });
    day?.scrollIntoView();
    const first = [...units].find(([, unit]) => unit.dayId === id)?.[0];
    if (first) {
      setReadingKey(first);
      hold(null);
    }
  };
  useEffect(() => {
    if (locationKey) {
      jumpToDay.current(hash.slice(1));
    }
  }, [hash, locationKey]);

  // Scrolls the list alone: scrollIntoView could move the page under the reader too.
  useEffect(() => {
    const nav = navRef.current;
    const current = nav?.querySelector<HTMLElement>('[aria-current]');
    if (nav && current && currentDayId) {
      nav.scrollTop = current.offsetTop - nav.clientHeight / 2;
    }
  }, [currentDayId]);

  const isSelected = (event: RailEvent): boolean =>
    event.kind === 'entry' ? state.selectedJournalEntry === event.entry.entry_id : state.selectedActivity === event.item.activity_id;

  return (
    <main
      className="relative z-10 min-h-screen bg-white outline-hidden lg:mr-(--map-width) lg:grid lg:grid-cols-[11rem_minmax(0,1fr)] xl:grid-cols-[13rem_minmax(0,1fr)]"
      ref={rootRef}
      tabIndex={-1}
    >
      <nav
        aria-label="Days"
        className="border-gray-900/10 p-3 lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto lg:overscroll-contain lg:border-r"
        ref={navRef}
      >
        <Link
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg px-2 font-medium text-alpine-teal-deep text-sm transition-colors hover:bg-alpine-teal/10 focus-visible:outline-2 focus-visible:outline-alpine-teal"
          to={`/trips/${tripId}`}
        >
          <ArrowLeftIcon aria-hidden="true" className="h-4 w-4" />
          Back to map
        </Link>
        <ol className="mt-3 hidden space-y-4 lg:block">
          {chapters.map((chapter) => (
            <li key={dayAnchor(chapter.days[0])}>
              {chapter.stop && (
                <p className="flex items-center gap-2 px-2 pb-1 font-semibold text-gray-900 text-sm">
                  <StopTile className="h-6 w-6 rounded-md text-xs" stop={chapter.stop} stops={trip.stops} />
                  <span className="min-w-0 truncate">{chapter.stop.name}</span>
                </p>
              )}
              <ol>
                {chapter.days.map((day) => {
                  const isCurrent = dayAnchor(day) === currentDayId;
                  return (
                    <li key={dayAnchor(day)}>
                      <Link
                        aria-current={isCurrent || undefined}
                        className={`flex min-h-[44px] items-center rounded-lg px-2 text-sm tabular-nums focus-visible:outline-2 focus-visible:outline-alpine-teal focus-visible:-outline-offset-2 ${
                          isCurrent ? 'bg-alpine-teal/10 font-semibold text-gray-900' : 'text-gray-700 hover:bg-gray-100'
                        }`}
                        replace
                        to={{ hash: dayAnchor(day) }}
                      >
                        {dayTitle(day)}
                      </Link>
                    </li>
                  );
                })}
              </ol>
            </li>
          ))}
        </ol>
      </nav>

      {/* The space below the last day lets its last event reach the reading line. */}
      <div className="threshold-enter mx-auto w-full max-w-3xl px-4 pt-4 pb-[60vh] sm:px-8 lg:pt-10">
        <header>
          <h1 className="text-balance font-bold text-3xl text-gray-900 leading-tight tracking-tight">{trip.trip_name}</h1>
          <p className="mt-2 text-base text-gray-600 tabular-nums">{summarise(trip, days)}</p>
          <StoryAnniversary chapters={chapters} trip={trip} />
        </header>
        <div className="mt-6">
          <JournalNotice isEmpty={days.length === 0} trip={trip} />
        </div>
        {/* Flat, with a key per day: were days nested in a chapter keyed by its first day, emptying
            that day would remount the rest and sign their photos again. */}
        {chapters.flatMap(({ days: chapterDays, stop }) => [
          stop && <ChapterHeader key={`stop:${dayAnchor(chapterDays[0])}`} stop={stop} stops={trip.stops} />,
          ...chapterDays.map((day) => (
            <StoryDay day={day} isSelected={isSelected} key={dayAnchor(day)} onSelect={pick} trip={trip} tripId={tripId} />
          )),
        ])}
        {days.length > 0 && <StoryEnd chapters={chapters} trip={trip} />}
      </div>
    </main>
  );
});

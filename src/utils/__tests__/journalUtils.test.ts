import { afterEach, describe, expect, it } from 'vitest';
import type { ScenicWaypoint } from '@/types/map';
import type { Activity, JournalEntry, JournalMedia, TripBase, TripData } from '@/types/trip';
import {
  buildChapters,
  buildJournalDays,
  countStopEvents,
  eventKey,
  eventPlace,
  eventStopId,
  type JournalDay,
  keysAround,
  type RailEvent,
} from '../journalUtils';

const activity = (id: string, extra: Partial<Activity> = {}): Activity => ({
  activity_id: id,
  activity_name: id,
  status: { done: true },
  ...extra,
});

const waypoint = (id: string, extra: Partial<ScenicWaypoint> = {}): ScenicWaypoint => ({
  activity_id: id,
  activity_name: id,
  location: {},
  status: { done: true },
  ...extra,
});

const stop = (id: string, from: string, to: string, extra: Partial<TripBase> = {}): TripBase => ({
  stop_id: id,
  name: id,
  date: { from, to },
  duration_days: 1,
  location: { lat: 0, lng: 0 },
  activities: [],
  scenic_waypoints: [],
  ...extra,
});

const entry = (id: string, date: string, extra: Partial<JournalEntry> = {}): JournalEntry => ({
  entry_id: id,
  date,
  title: id,
  created_at: '2026-12-15T08:00:00Z',
  ...extra,
});

const media = (id: string, date: string, extra: Partial<JournalMedia> = {}): JournalMedia => ({
  media_id: id,
  date,
  kind: 'photo',
  path: `t/${id}/original.jpg`,
  display_path: `t/${id}/display.jpg`,
  mime_type: 'image/jpeg',
  created_at: '2026-12-15T08:00:00Z',
  ...extra,
});

const trip = (stops: TripBase[], journal: { entries?: JournalEntry[]; media?: JournalMedia[] } = {}): TripData => ({
  trip_id: 't',
  trip_name: 'China',
  timezone: 'Asia/Shanghai',
  stops,
  ...(journal.entries ? { journal_entries: journal.entries } : {}),
  ...(journal.media ? { journal_media: journal.media } : {}),
});

// Two stops sharing the transfer day 2026-12-15.
const sharedStops = () => [stop('A', '2026-12-11', '2026-12-15'), stop('B', '2026-12-15', '2026-12-18')];

// B ends 12-14 and C starts 12-17: 12-15 and 12-16 belong to no stop.
const gapStops = () => [
  stop('A', '2026-12-11', '2026-12-12'),
  stop('B', '2026-12-13', '2026-12-14'),
  stop('C', '2026-12-17', '2026-12-19'),
];

const dayOf = (days: JournalDay[], date: string | null) => days.find((d) => d.date === date);
const keys = (day: JournalDay | undefined) => (day?.events ?? []).map(eventKey);
describe('buildJournalDays membership', () => {
  it('shows an unlinked entry on a shared transfer day under both stops', () => {
    const t = trip(sharedStops(), { entries: [entry('e1', '2026-12-15')] });
    expect(keys(dayOf(buildJournalDays(t, { stopId: 'A' }), '2026-12-15'))).toEqual(['entry:e1']);
    expect(keys(dayOf(buildJournalDays(t, { stopId: 'B' }), '2026-12-15'))).toEqual(['entry:e1']);
  });

  it('shows a stop-linked entry on the shared day under its own stop only', () => {
    const t = trip(sharedStops(), { entries: [entry('e1', '2026-12-15', { stop_id: 'B' })] });
    expect(buildJournalDays(t, { stopId: 'A' })).toEqual([]);
    expect(keys(dayOf(buildJournalDays(t, { stopId: 'B' }), '2026-12-15'))).toEqual(['entry:e1']);
  });

  it('treats a stop link that does not resolve inside the trip as unlinked', () => {
    const t = trip(sharedStops(), { entries: [entry('e1', '2026-12-12', { stop_id: 'elsewhere' })] });
    expect(keys(dayOf(buildJournalDays(t, { stopId: 'A' }), '2026-12-12'))).toEqual(['entry:e1']);
    expect(buildJournalDays(t, { stopId: 'B' })).toEqual([]);
  });

  it('puts an entry dated in a gap under the earlier stop', () => {
    const t = trip(gapStops(), { entries: [entry('gap', '2026-12-15'), entry('late-gap', '2026-12-16')] });
    expect(keys(dayOf(buildJournalDays(t, { stopId: 'B' }), '2026-12-15'))).toEqual(['entry:gap']);
    expect(keys(dayOf(buildJournalDays(t, { stopId: 'B' }), '2026-12-16'))).toEqual(['entry:late-gap']);
    expect(buildJournalDays(t, { stopId: 'A' })).toEqual([]);
    expect(buildJournalDays(t, { stopId: 'C' })).toEqual([]);
  });

  it('puts an entry before the first stop under the first stop', () => {
    const t = trip(gapStops(), { entries: [entry('early', '2026-12-08')] });
    expect(keys(dayOf(buildJournalDays(t, { stopId: 'A' }), '2026-12-08'))).toEqual(['entry:early']);
    expect(buildJournalDays(t, { stopId: 'C' })).toEqual([]);
  });

  it('puts an entry after the last stop under the last stop', () => {
    const t = trip(gapStops(), { entries: [entry('late', '2026-12-25')] });
    expect(keys(dayOf(buildJournalDays(t, { stopId: 'C' }), '2026-12-25'))).toEqual(['entry:late']);
    expect(buildJournalDays(t, { stopId: 'A' })).toEqual([]);
  });

  it('keeps visits to their own stop in stop scope', () => {
    const t = trip([
      stop('A', '2026-12-11', '2026-12-12', { activities: [activity('a1', { visited_at: '2026-12-11 09:00' })] }),
      stop('B', '2026-12-13', '2026-12-14', { activities: [activity('b1', { visited_at: '2026-12-13 09:00' })] }),
    ]);
    expect(buildJournalDays(t, { stopId: 'A' }).flatMap((d) => d.events.map(eventKey))).toEqual(['activity:a1']);
    expect(buildJournalDays(t, { stopId: 'B' }).flatMap((d) => d.events.map(eventKey))).toEqual(['activity:b1']);
  });

  it('ignores items that are not done', () => {
    const t = trip([stop('A', '2026-12-11', '2026-12-12', { activities: [activity('a1', { status: { done: false } })] })]);
    expect(buildJournalDays(t, 'trip')).toEqual([]);
  });
});

describe('buildJournalDays order', () => {
  it('lists days ascending, with the undated group last', () => {
    const t = trip([
      stop('A', '2026-12-11', '2026-12-15', {
        activities: [
          activity('late', { visited_at: '2026-12-14 09:00' }),
          activity('undated'),
          activity('early', { visited_at: '2026-12-12 09:00' }),
        ],
      }),
    ]);
    expect(buildJournalDays(t, 'trip').map((d) => d.date)).toEqual(['2026-12-12', '2026-12-14', null]);
  });

  it('puts timed events before untimed ones, in time order', () => {
    const t = trip([stop('A', '2026-12-15', '2026-12-15')], {
      entries: [
        entry('untimed', '2026-12-15'),
        entry('evening', '2026-12-15', { time: '18:30' }),
        entry('morning', '2026-12-15', { time: '08:05' }),
      ],
    });
    expect(keys(dayOf(buildJournalDays(t, 'trip'), '2026-12-15'))).toEqual(['entry:morning', 'entry:evening', 'entry:untimed']);
  });

  it('puts a visit before an entry at the same minute', () => {
    const t = trip([stop('A', '2026-12-15', '2026-12-15', { activities: [activity('a1', { visited_at: '2026-12-15 10:00' })] })], {
      entries: [entry('e1', '2026-12-15', { time: '10:00' })],
    });
    expect(keys(dayOf(buildJournalDays(t, 'trip'), '2026-12-15'))).toEqual(['activity:a1', 'entry:e1']);
  });

  it('puts an activity before a waypoint with the same order and time', () => {
    const t = trip([
      stop('A', '2026-12-15', '2026-12-15', {
        scenic_waypoints: [waypoint('w1', { order: 2, visited_at: '2026-12-15 10:00' })],
        activities: [activity('a1', { order: 2, visited_at: '2026-12-15 10:00' })],
      }),
    ]);
    expect(keys(dayOf(buildJournalDays(t, 'trip'), '2026-12-15'))).toEqual(['activity:a1', 'waypoint:w1']);
  });

  it('breaks a visit tie on plan order, then id', () => {
    const t = trip([
      stop('A', '2026-12-15', '2026-12-15', {
        activities: [
          activity('b', { order: 1, visited_at: '2026-12-15 10:00' }),
          activity('c', { order: 0, visited_at: '2026-12-15 10:00' }),
          activity('a', { order: 1, visited_at: '2026-12-15 10:00' }),
        ],
      }),
    ]);
    expect(keys(dayOf(buildJournalDays(t, 'trip'), '2026-12-15'))).toEqual(['activity:c', 'activity:a', 'activity:b']);
  });

  it('orders untimed entries by created_at', () => {
    const t = trip([stop('A', '2026-12-15', '2026-12-15')], {
      entries: [
        entry('a-newer', '2026-12-15', { created_at: '2026-12-15T12:00:00Z' }),
        entry('z-older', '2026-12-15', { created_at: '2026-12-15T07:00:00Z' }),
      ],
    });
    expect(keys(dayOf(buildJournalDays(t, 'trip'), '2026-12-15'))).toEqual(['entry:z-older', 'entry:a-newer']);
  });

  it('gives an activity and a waypoint sharing an id distinct keys', () => {
    const t = trip([
      stop('A', '2026-12-15', '2026-12-15', {
        activities: [activity('x1', { visited_at: '2026-12-15 10:00' })],
        scenic_waypoints: [waypoint('x1', { visited_at: '2026-12-15 10:00' })],
      }),
    ]);
    const events = dayOf(buildJournalDays(t, 'trip'), '2026-12-15')?.events ?? [];
    expect(events).toHaveLength(2);
    expect(new Set(events.map(eventKey)).size).toBe(2);
    expect(events.map(eventKey)).toEqual(['activity:x1', 'waypoint:x1']);
  });

  it('puts a done activity with no visited_at in the null group, last', () => {
    const t = trip([
      stop('A', '2026-12-11', '2026-12-15', {
        activities: [activity('undated'), activity('dated', { visited_at: '2026-12-12 09:00' })],
      }),
    ]);
    const days = buildJournalDays(t, 'trip');
    expect(days.at(-1)?.date).toBeNull();
    expect(keys(days.at(-1))).toEqual(['activity:undated']);
  });
});

describe('buildJournalDays media', () => {
  const visitTrip = (m: JournalMedia[], extra: Partial<TripBase> = {}) =>
    trip(
      [
        stop('A', '2026-12-15', '2026-12-15', {
          activities: [activity('done', { visited_at: '2026-12-15 10:00' }), activity('open', { status: { done: false } })],
          ...extra,
        }),
      ],
      { entries: [entry('e1', '2026-12-15')], media: m }
    );

  const mediaIds = (items: JournalMedia[] | undefined) => (items ?? []).map((m) => m.media_id);

  it('attaches media to its entry, its done activity and its done waypoint', () => {
    const t = visitTrip(
      [
        media('m-entry', '2026-12-15', { entry_id: 'e1' }),
        media('m-act', '2026-12-15', { activity_id: 'done' }),
        media('m-way', '2026-12-15', { waypoint_id: 'wp' }),
      ],
      { scenic_waypoints: [waypoint('wp', { visited_at: '2026-12-15 11:00' })] }
    );
    const day = dayOf(buildJournalDays(t, 'trip'), '2026-12-15');
    const byKey = Object.fromEntries((day?.events ?? []).map((e: RailEvent) => [eventKey(e), mediaIds(e.media)]));
    expect(byKey).toEqual({ 'entry:e1': ['m-entry'], 'activity:done': ['m-act'], 'waypoint:wp': ['m-way'] });
    expect(day?.loose).toEqual([]);
  });

  it('sends media whose activity is unticked, missing or in another trip to loose', () => {
    const t = visitTrip([
      media('m-open', '2026-12-15', { activity_id: 'open' }),
      media('m-missing', '2026-12-15', { activity_id: 'gone' }),
      media('m-other', '2026-12-15', { activity_id: 'from-another-trip' }),
      media('m-entry-gone', '2026-12-15', { entry_id: 'deleted-entry' }),
      media('m-wp-gone', '2026-12-15', { waypoint_id: 'gone-wp' }),
    ]);
    const day = dayOf(buildJournalDays(t, 'trip'), '2026-12-15');
    expect(mediaIds(day?.loose).sort()).toEqual(['m-entry-gone', 'm-missing', 'm-open', 'm-other', 'm-wp-gone']);
    expect(day?.events.every((e) => e.media.length === 0)).toBe(true);
  });

  it('orders media by taken_at with nulls last, then created_at', () => {
    const t = visitTrip([
      media('c-null-late', '2026-12-15', { created_at: '2026-12-15T09:00:00Z' }),
      media('b-late', '2026-12-15', { taken_at: '2026-12-15 15:00' }),
      media('d-null-early', '2026-12-15', { created_at: '2026-12-15T07:00:00Z' }),
      media('a-early', '2026-12-15', { taken_at: '2026-12-15 09:00' }),
    ]);
    expect(mediaIds(dayOf(buildJournalDays(t, 'trip'), '2026-12-15')?.loose)).toEqual(['a-early', 'b-late', 'd-null-early', 'c-null-late']);
  });

  it('orders the media inside an event the same way', () => {
    const t = visitTrip([
      media('later', '2026-12-15', { entry_id: 'e1', taken_at: '2026-12-15 12:00' }),
      media('sooner', '2026-12-15', { entry_id: 'e1', taken_at: '2026-12-15 11:00' }),
    ]);
    const e1 = dayOf(buildJournalDays(t, 'trip'), '2026-12-15')?.events.find((e) => eventKey(e) === 'entry:e1');
    expect(mediaIds(e1?.media)).toEqual(['sooner', 'later']);
  });

  it('places loose media by its own stop link, else by its date', () => {
    const t = trip(sharedStops(), {
      media: [media('linked', '2026-12-15', { stop_id: 'B' }), media('shared', '2026-12-15'), media('only-a', '2026-12-12')],
    });
    const loose = (stopId: string) => buildJournalDays(t, { stopId }).flatMap((d) => mediaIds(d.loose));
    expect(loose('A').sort()).toEqual(['only-a', 'shared']);
    expect(loose('B').sort()).toEqual(['linked', 'shared']);
  });

  it('keeps an entry photo out of a stop that does not render the entry', () => {
    const t = trip(sharedStops(), {
      entries: [entry('e1', '2026-12-15', { stop_id: 'B' })],
      media: [media('m1', '2026-12-15', { entry_id: 'e1' })],
    });
    expect(buildJournalDays(t, { stopId: 'A' })).toEqual([]);
    expect(mediaIds(buildJournalDays(t, { stopId: 'B' })[0].events[0].media)).toEqual(['m1']);
  });

  it('shows a day that holds only loose media', () => {
    const t = trip(sharedStops(), { media: [media('m1', '2026-12-13')] });
    const days = buildJournalDays(t, { stopId: 'A' });
    expect(days.map((d) => d.date)).toEqual(['2026-12-13']);
    expect(days[0].events).toEqual([]);
  });
});

describe('buildJournalDays trip scope', () => {
  const full = () =>
    trip(
      [
        stop('A', '2026-12-11', '2026-12-15', {
          activities: [activity('a1', { visited_at: '2026-12-15 09:00' }), activity('a2')],
        }),
        stop('B', '2026-12-15', '2026-12-18', { scenic_waypoints: [waypoint('w1', { visited_at: '2026-12-16 09:00' })] }),
      ],
      {
        entries: [entry('shared', '2026-12-15'), entry('linked', '2026-12-15', { stop_id: 'B' }), entry('out', '2026-12-30')],
        media: [
          media('m-entry', '2026-12-15', { entry_id: 'shared' }),
          media('m-loose', '2026-12-15'),
          media('m-before', '2026-12-01'),
          media('m-act', '2026-12-15', { activity_id: 'a1' }),
        ],
      }
    );

  it('lists every event and media item exactly once', () => {
    const days = buildJournalDays(full(), 'trip');
    const eventKeys = days.flatMap((d) => d.events.map(eventKey));
    expect([...eventKeys].sort()).toEqual(['activity:a1', 'activity:a2', 'entry:linked', 'entry:out', 'entry:shared', 'waypoint:w1']);
    const mediaKeys = days.flatMap((d) => [...d.events.flatMap((e) => e.media), ...d.loose]).map((m) => m.media_id);
    expect([...mediaKeys].sort()).toEqual(['m-act', 'm-before', 'm-entry', 'm-loose']);
  });

  it('holds both stops for the shared day, and none for a day outside every stop', () => {
    const days = buildJournalDays(full(), 'trip');
    expect(dayOf(days, '2026-12-15')?.stopIds.sort()).toEqual(['A', 'B']);
    expect(dayOf(days, '2026-12-12')).toBeUndefined();
    expect(dayOf(days, '2026-12-30')?.stopIds).toEqual([]);
    expect(dayOf(days, null)?.stopIds).toEqual([]);
  });

  it('lists a transfer-day entry once even though two stops show it', () => {
    const day = dayOf(buildJournalDays(full(), 'trip'), '2026-12-15');
    expect(
      day?.events
        .filter((e) => e.kind === 'entry')
        .map(eventKey)
        .sort()
    ).toEqual(['entry:linked', 'entry:shared']);
  });
});

describe('countStopEvents', () => {
  it('matches the number of events in the stop journal', () => {
    const t = trip(sharedStops(), {
      entries: [entry('e1', '2026-12-15'), entry('e2', '2026-12-12', { stop_id: 'A' })],
    });
    t.stops[0].activities = [activity('a1', { visited_at: '2026-12-12 09:00' }), activity('a2', { status: { done: false } })];
    for (const id of ['A', 'B']) {
      const expected = buildJournalDays(t, { stopId: id }).reduce((sum, d) => sum + d.events.length, 0);
      expect(countStopEvents(t, id)).toBe(expected);
    }
    // a1, the shared-day entry and the stop-linked entry; a2 is not done.
    expect(countStopEvents(t, 'A')).toBe(3);
    expect(countStopEvents(t, 'B')).toBe(1);
  });

  it('is 0 for an unknown stop', () => {
    expect(countStopEvents(trip(sharedStops()), 'nope')).toBe(0);
  });
});

describe('a trip from before Phase 6', () => {
  it('returns visit days only and does not throw without journal arrays', () => {
    const t = trip([stop('A', '2026-12-11', '2026-12-15', { activities: [activity('a1', { visited_at: '2026-12-12 09:00' })] })]);
    expect(t.journal_entries).toBeUndefined();
    expect(t.journal_media).toBeUndefined();
    const days = buildJournalDays(t, { stopId: 'A' });
    expect(days.map((d) => d.date)).toEqual(['2026-12-12']);
    expect(days[0].loose).toEqual([]);
    expect(buildJournalDays(t, 'trip')).toHaveLength(1);
    expect(countStopEvents(t, 'A')).toBe(1);
  });
});

describe('trip-local dates', () => {
  const originalTz = process.env.TZ;

  afterEach(() => {
    if (originalTz === undefined) {
      Reflect.deleteProperty(process.env, 'TZ');
    } else {
      process.env.TZ = originalTz;
    }
  });

  const lateNight = () =>
    trip(
      [
        stop('A', '2026-12-15', '2026-12-15', { activities: [activity('a1', { visited_at: '2026-12-15 23:30' })] }),
        stop('B', '2026-12-16', '2026-12-16'),
      ],
      { entries: [entry('e1', '2026-12-15', { time: '23:45' })], media: [media('m1', '2026-12-15', { taken_at: '2026-12-15 23:50' })] }
    );

  it('groups a 23:30 visit by the string date whatever the device timezone', () => {
    const results = ['Pacific/Kiritimati', 'America/Los_Angeles', 'Europe/Zurich', 'Asia/Shanghai'].map((tz) => {
      process.env.TZ = tz;
      return JSON.stringify(buildJournalDays(lateNight(), 'trip'));
    });
    expect(new Set(results).size).toBe(1);
    const days = JSON.parse(results[0]) as JournalDay[];
    expect(days.map((d) => d.date)).toEqual(['2026-12-15']);
    expect(days[0].events.map((e) => e.time)).toEqual(['23:30', '23:45']);
  });
});

describe('eventKey', () => {
  it('prefixes each event kind', () => {
    const t = trip([stop('A', '2026-12-15', '2026-12-15', { activities: [activity('a1')], scenic_waypoints: [waypoint('w1')] })], {
      entries: [entry('e1', '2026-12-15')],
    });
    const all = buildJournalDays(t, 'trip').flatMap((d) => d.events.map(eventKey));
    expect(all.sort()).toEqual(['activity:a1', 'entry:e1', 'waypoint:w1']);
  });
});

describe('buildChapters', () => {
  const outline = (data: TripData) => buildChapters(data).map((c) => [c.stop?.stop_id, c.days.map((d) => d.date)]);
  const entriesOn = (...dates: string[]) => dates.map((date) => entry(`e-${date}`, date));

  it('files a shared day under the later stop', () => {
    const stops = [stop('a', '2026-12-12', '2026-12-15'), stop('b', '2026-12-15', '2026-12-18')];
    expect(outline(trip(stops, { entries: entriesOn('2026-12-14', '2026-12-15', '2026-12-16') }))).toEqual([
      ['a', ['2026-12-14']],
      ['b', ['2026-12-15', '2026-12-16']],
    ]);
  });

  it('goes by date, not by the stored order of the stops', () => {
    const stops = [stop('b', '2026-12-15', '2026-12-18'), stop('a', '2026-12-12', '2026-12-15')];
    expect(outline(trip(stops, { entries: entriesOn('2026-12-14', '2026-12-15') }))).toEqual([
      ['a', ['2026-12-14']],
      ['b', ['2026-12-15']],
    ]);
  });

  it('files a date outside every stop under the nearest one', () => {
    const stops = [stop('a', '2026-12-12', '2026-12-13'), stop('b', '2026-12-16', '2026-12-18')];
    expect(outline(trip(stops, { entries: entriesOn('2026-12-10', '2026-12-14', '2026-12-20') }))).toEqual([
      ['a', ['2026-12-10', '2026-12-14']],
      ['b', ['2026-12-20']],
    ]);
  });

  it('returns to a stop whose dates hold another stop', () => {
    const stops = [stop('a', '2026-12-12', '2026-12-18'), stop('b', '2026-12-14', '2026-12-15')];
    expect(outline(trip(stops, { entries: entriesOn('2026-12-13', '2026-12-14', '2026-12-17') }))).toEqual([
      ['a', ['2026-12-13']],
      ['b', ['2026-12-14']],
      ['a', ['2026-12-17']],
    ]);
  });

  it('puts undated visits in a last chapter with no stop', () => {
    const stops = [stop('a', '2026-12-12', '2026-12-13', { activities: [activity('undated')] })];
    expect(outline(trip(stops, { entries: entriesOn('2026-12-12') }))).toEqual([
      ['a', ['2026-12-12']],
      [undefined, [null]],
    ]);
  });
});

describe('eventStopId', () => {
  const stops = [
    stop('a', '2026-12-12', '2026-12-15', { activities: [activity('v', { visited_at: '2026-12-15 09:00' })] }),
    stop('b', '2026-12-15', '2026-12-18'),
  ];
  const idOf = (extra: Partial<JournalEntry>) =>
    eventStopId(stops, { kind: 'entry', entry: entry('e', '2026-12-15', extra), date: '2026-12-15', media: [] });

  it('follows an entry link, and the later stop when the link is missing or broken', () => {
    expect(idOf({ stop_id: 'a' })).toBe('a');
    expect(idOf({})).toBe('b');
    expect(idOf({ stop_id: 'gone' })).toBe('b');
  });

  it('keeps a visit on its own stop on a shared day', () => {
    const [event] = buildJournalDays(trip(stops), 'trip')[0].events;
    expect(eventStopId(stops, event)).toBe('a');
  });
});

describe('keysAround', () => {
  const visit = (location?: { lat?: number; lng?: number }): RailEvent => ({
    date: null,
    item: activity('v', { location }),
    itemKind: 'activity',
    kind: 'visit',
    media: [],
    stopId: 'a',
  });
  const happening = (place?: { lat?: number; lng?: number }): RailEvent => ({
    date: '2026-12-12',
    entry: entry('e', '2026-12-12', { place }),
    kind: 'entry',
    media: [],
  });
  const here = { lat: 29.5, lng: 106.5 };

  it('reads the place of a visit and an entry, and none from half a place or a zero', () => {
    expect(eventPlace(visit(here))).toEqual(here);
    expect(eventPlace(happening(here))).toEqual(here);
    for (const none of [undefined, {}, { lat: 29.5 }, { lat: 0, lng: 0 }]) {
      expect(eventPlace(visit(none))).toBeUndefined();
      expect(eventPlace(happening(none))).toBeUndefined();
    }
  });

  const rows: [string, RailEvent | undefined][] = [
    ['a', visit(here)],
    ['no-place', happening()],
    ['b', happening(here)],
    ['loose', undefined],
    ['c', visit(here)],
    ['d', visit(here)],
  ];

  it('gives the nearest placed neighbours, passing over rows with no place', () => {
    expect(keysAround(rows, 'b')).toEqual(['a', 'b', 'c']);
    expect(keysAround(rows, 'c')).toEqual(['b', 'c', 'd']);
  });

  it('gives one neighbour at either end', () => {
    expect(keysAround(rows, 'a')).toEqual(['a', 'b']);
    expect(keysAround(rows, 'd')).toEqual(['c', 'd']);
  });

  it('gives only the neighbours of a row with no place, and nothing for an unknown one', () => {
    expect(keysAround(rows, 'loose')).toEqual(['b', 'c']);
    expect(keysAround(rows, 'no-place')).toEqual(['a', 'b']);
    expect(keysAround(rows, 'gone')).toEqual([]);
  });
});

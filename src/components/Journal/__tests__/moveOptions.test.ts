import { describe, expect, it } from 'vitest';
import type { TripData } from '@/types/trip';
import { buildMoveOptions } from '../moveOptions';
import { activity, entry, media, stop, tripOf, waypoint } from './fixtures';

const trip = (overrides: Partial<TripData> = {}, journal: Parameters<typeof tripOf>[1] = {}): TripData => ({
  ...tripOf(
    [
      stop({
        date: { from: '2026-12-12', to: '2026-12-13' },
        activities: [
          activity('a1', { activity_name: 'Bund walk', status: { done: true }, visited_at: '2026-12-12 10:00' }),
          activity('a2', { activity_name: 'Tea house' }),
          activity('a3', { activity_name: 'Forgot to log the time', status: { done: true } }),
        ],
        scenic_waypoints: [waypoint('w1', { activity_name: 'Old bridge', status: { done: true }, visited_at: '2026-12-13 15:00' })],
      }),
    ],
    journal
  ),
  start_date: '2026-12-11',
  end_date: '2026-12-14',
  ...overrides,
});

const dates = (groups: ReturnType<typeof buildMoveOptions>) => groups.map((g) => g.date);

describe('buildMoveOptions', () => {
  it('lists every day of the trip, empty ones too, ascending', () => {
    const subject = media('m1', '2026-12-12');
    const groups = buildMoveOptions(trip(), subject);

    expect(dates(groups).filter((d) => d !== null)).toEqual(['2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14']);
    const empty = groups.find((g) => g.date === '2026-12-14');
    expect(empty?.options).toEqual([{ value: 'day:2026-12-14', label: 'Just this day', move: { takenOn: '2026-12-14' } }]);
  });

  it('falls back to the first and last stop dates when the trip has no stored range', () => {
    const subject = media('m1', '2026-12-12');
    const groups = buildMoveOptions(trip({ start_date: undefined, end_date: undefined }), subject);

    expect(dates(groups).filter((d) => d !== null)).toEqual(['2026-12-12', '2026-12-13']);
  });

  it('adds a day before the trip when an entry sits there', () => {
    const subject = media('m1', '2026-12-12');
    const groups = buildMoveOptions(trip({}, { entries: [entry('early', '2026-12-09', { title: 'Airport' })] }), subject);

    expect(dates(groups).filter((d) => d !== null)).toEqual(['2026-12-09', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14']);
    const early = groups.find((g) => g.date === '2026-12-09');
    expect(early?.options.map((o) => o.label)).toEqual(['Airport', 'Just this day']);
    expect(early?.options[0]?.move).toEqual({ entryId: 'early', takenOn: '2026-12-09' });
  });

  it("lists a day's entries and visits, then Just this day, with the right targets", () => {
    const subject = media('m1', '2026-12-13');
    const groups = buildMoveOptions(trip({}, { entries: [entry('e1', '2026-12-12', { title: 'Noodles', time: '13:10' })] }), subject);

    const day = groups.find((g) => g.date === '2026-12-12');
    expect(day?.label).toBe('Sat 12 Dec');
    expect(day?.options).toEqual([
      { value: 'activity:a1', label: 'Bund walk', move: { activityId: 'a1', takenOn: '2026-12-12' } },
      { value: 'entry:e1', label: 'Noodles', move: { entryId: 'e1', takenOn: '2026-12-12' } },
      { value: 'day:2026-12-12', label: 'Just this day', move: { takenOn: '2026-12-12' } },
    ]);
    const waypointDay = groups.find((g) => g.date === '2026-12-13');
    expect(waypointDay?.options[0]).toEqual({
      value: 'waypoint:w1',
      label: 'Old bridge',
      move: { waypointId: 'w1', takenOn: '2026-12-13' },
    });
  });

  it('never lists a visit that is still planned', () => {
    const groups = buildMoveOptions(trip(), media('m1', '2026-12-12'));

    expect(groups.flatMap((g) => g.options).some((o) => o.label === 'Tea house')).toBe(false);
  });

  it('puts "No date" last, with undated visits only, each keeping the media date', () => {
    const subject = media('m1', '2026-12-12');
    const groups = buildMoveOptions(trip({}, { entries: [entry('e1', '2026-12-12')] }), subject);

    const last = groups.at(-1);
    expect(last?.date).toBeNull();
    expect(last?.label).toBe('No date');
    expect(last?.options).toEqual([
      { value: 'activity:a3', label: 'Forgot to log the time', move: { activityId: 'a3', takenOn: '2026-12-12' } },
    ]);
  });

  it('omits "No date" when every visit has a date', () => {
    const dated = trip();
    dated.stops[0].activities[2].visited_at = '2026-12-12 18:00';

    expect(dates(buildMoveOptions(dated, media('m1', '2026-12-12'))).includes(null)).toBe(false);
  });

  it('leaves out the entry the media is already on', () => {
    const subject = media('m1', '2026-12-12', { entry_id: 'e1' });
    const groups = buildMoveOptions(trip({}, { entries: [entry('e1', '2026-12-12'), entry('e2', '2026-12-12')] }), subject);

    const values = groups.flatMap((g) => g.options.map((o) => o.value));
    expect(values).not.toContain('entry:e1');
    expect(values).toContain('entry:e2');
    expect(values).toContain('day:2026-12-12');
  });

  it('leaves out the visit the media is already on', () => {
    const onActivity = buildMoveOptions(trip(), media('m1', '2026-12-12', { activity_id: 'a1' }));
    const onWaypoint = buildMoveOptions(trip(), media('m2', '2026-12-13', { waypoint_id: 'w1' }));

    expect(onActivity.flatMap((g) => g.options.map((o) => o.value))).not.toContain('activity:a1');
    expect(onWaypoint.flatMap((g) => g.options.map((o) => o.value))).not.toContain('waypoint:w1');
    expect(onWaypoint.flatMap((g) => g.options.map((o) => o.value))).toContain('activity:a1');
  });

  it("leaves out its own day's Just this day when the photo is already a day photo there", () => {
    const loose = media('m1', '2026-12-12');
    const attached = media('m2', '2026-12-12', { entry_id: 'gone' });

    const values = (m: typeof loose) => buildMoveOptions(trip(), m).flatMap((g) => g.options.map((o) => o.value));
    expect(values(loose)).not.toContain('day:2026-12-12');
    expect(values(attached)).toContain('day:2026-12-12');
  });

  it('copes with a trip that has no stops and no stored range', () => {
    const empty: TripData = { trip_id: 't1', trip_name: 'Empty', timezone: 'Asia/Shanghai', stops: [] };

    expect(buildMoveOptions(empty, media('m1', '2026-12-12'))).toEqual([]);
  });
});

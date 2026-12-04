import { describe, expect, it } from 'vitest';
import type { ScenicWaypoint } from '@/types/map';
import type { Activity, JournalEntry, JournalMedia, TripBase, TripData } from '@/types/trip';
import { buildManifest, canReuse, collectIds, type ExportState, MANIFEST_VERSION, mediaFilePath, selectOrphans } from '../journalManifest';
import { buildJournalDays } from '../journalUtils';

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

const stop = (id: string, name: string, from: string, to: string, extra: Partial<TripBase> = {}): TripBase => ({
  stop_id: id,
  name,
  date: { from, to },
  duration_days: 1,
  location: { lat: 1, lng: 2 },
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

// Stops A and B share the transfer day 2026-12-15. The waypoint reuses the id
// of an activity, so only the kind prefix tells their events apart.
const fixtureTrip = (): TripData => ({
  trip_id: 't',
  trip_name: 'China',
  timezone: 'Asia/Shanghai',
  start_date: '2026-12-11',
  end_date: '2026-12-18',
  stops: [
    stop('A', 'Chong Qing', '2026-12-11', '2026-12-15', {
      location: { lat: 29.56, lng: 106.55 },
      activities: [
        activity('a1', {
          activity_name: 'Liziba',
          activity_type: 'transport',
          visited_at: '2026-12-12 09:40',
          visit_duration_minutes: 90,
          remarks: 'Through the building',
          location: { lat: 29.55, lng: 106.53 },
        }),
        activity('a2', { activity_name: 'Hotpot' }),
        activity('skipped', { status: { done: false }, visited_at: '2026-12-12 12:00' }),
      ],
    }),
    stop('B', 'Chengdu', '2026-12-15', '2026-12-18', {
      location: { lat: 30.57, lng: 104.07 },
      scenic_waypoints: [waypoint('a1', { activity_name: 'Scenic', visited_at: '2026-12-16 10:00' })],
    }),
  ],
  journal_entries: [
    entry('e1', '2026-12-15', { title: 'Travel day', time: '08:30', source: 'Hermes', note: 'Fast train' }),
    entry('e2', '2026-12-12', {
      title: 'Dinner',
      stop_id: 'A',
      duration_minutes: 60,
      place: { name: 'Noodle shop', lat: 29.5, lng: 106.5 },
    }),
  ],
  journal_media: [
    media('m1', '2026-12-12', {
      activity_id: 'a1',
      path: 't/m1/original.JPG',
      taken_at: '2026-12-12 09:45',
      bytes: 100,
      width: 4000,
      height: 3000,
      caption: 'Platform',
      lat: 29.55,
      lng: 106.53,
    }),
    media('m2', '2026-12-12', {
      entry_id: 'e2',
      kind: 'video',
      path: 't/m2/original.mov',
      preview_path: 't/m2/preview.mp4',
      mime_type: 'video/quicktime',
      duration_seconds: 12.5,
    }),
    media('m3', '2026-12-15', { stop_id: 'B' }),
    media('m4', '2026-12-15'),
    media('m5', '2026-12-13'),
    media('m6', '2026-12-16', { waypoint_id: 'a1', path: 't/m6/original.heic' }),
  ],
});

const MEDIA_DEFAULTS = {
  bytes: null,
  caption: null,
  duration_seconds: null,
  height: null,
  lat: null,
  lng: null,
  taken_at: null,
  width: null,
};

const BASE_EVENT = { activity_type: null, duration_minutes: null, note: null, place: null, source: null, time: null };

describe('buildManifest', () => {
  const trip = fixtureTrip();
  const manifest = buildManifest(trip, buildJournalDays(trip, 'trip'), '2026-12-20T10:00:00Z');

  it('writes version 1 with the trip header and the stops in order, with colours and initials', () => {
    expect(MANIFEST_VERSION).toBe(1);
    expect(manifest.manifest_version).toBe(1);
    expect(manifest.generated_at).toBe('2026-12-20T10:00:00Z');
    expect(manifest.trip).toEqual({
      id: 't',
      name: 'China',
      timezone: 'Asia/Shanghai',
      start_date: '2026-12-11',
      end_date: '2026-12-18',
    });
    expect(manifest.stops).toEqual([
      {
        id: 'A',
        name: 'Chong Qing',
        date_from: '2026-12-11',
        date_to: '2026-12-15',
        lat: 29.56,
        lng: 106.55,
        color: 'blue-700',
        initials: 'CQ',
      },
      {
        id: 'B',
        name: 'Chengdu',
        date_from: '2026-12-15',
        date_to: '2026-12-18',
        lat: 30.57,
        lng: 104.07,
        color: 'emerald-700',
        initials: 'C',
      },
    ]);
  });

  it('lists the days in rail order, with the events and the media on each', () => {
    expect(manifest.days.map((d) => d.date)).toEqual(['2026-12-12', '2026-12-13', '2026-12-15', '2026-12-16']);
    expect(manifest.days.map((d) => d.stop_ids)).toEqual([['A'], ['A'], ['A', 'B'], ['B']]);
    expect(manifest.days.map((d) => d.events.map((e) => e.id))).toEqual([['activity:a1', 'entry:e2'], [], ['entry:e1'], ['waypoint:a1']]);
    expect(manifest.days.map((d) => d.day_media.map((m) => m.id))).toEqual([[], ['m5'], ['m3', 'm4'], []]);
    expect(manifest.undated_events.map((e) => e.id)).toEqual(['activity:a2']);
  });

  it('keeps the kind prefix on every event id so a waypoint and an activity never collide', () => {
    const ids = [...manifest.days.flatMap((d) => d.events), ...manifest.undated_events].map((e) => e.id);
    expect(ids).toEqual(['activity:a1', 'entry:e2', 'entry:e1', 'waypoint:a1', 'activity:a2']);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('gives a visit its fields and the photo attached to it', () => {
    expect(manifest.days[0].events[0]).toEqual({
      ...BASE_EVENT,
      kind: 'visit',
      id: 'activity:a1',
      stop_ids: ['A'],
      title: 'Liziba',
      time: '09:40',
      duration_minutes: 90,
      note: 'Through the building',
      place: { name: 'Liziba', lat: 29.55, lng: 106.53 },
      activity_type: 'transport',
      media: [
        {
          ...MEDIA_DEFAULTS,
          id: 'm1',
          kind: 'photo',
          file: 'media/2026-12-12/m1.jpg',
          mime_type: 'image/jpeg',
          bytes: 100,
          taken_at: '2026-12-12 09:45',
          caption: 'Platform',
          lat: 29.55,
          lng: 106.53,
          width: 4000,
          height: 3000,
          stop_ids: ['A'],
        },
      ],
    });
  });

  it('gives an entry its place, duration and a video its length', () => {
    expect(manifest.days[0].events[1]).toEqual({
      ...BASE_EVENT,
      kind: 'entry',
      id: 'entry:e2',
      stop_ids: ['A'],
      title: 'Dinner',
      duration_minutes: 60,
      place: { name: 'Noodle shop', lat: 29.5, lng: 106.5 },
      media: [
        {
          ...MEDIA_DEFAULTS,
          id: 'm2',
          kind: 'video',
          file: 'media/2026-12-12/m2.mov',
          mime_type: 'video/quicktime',
          duration_seconds: 12.5,
          stop_ids: ['A'],
        },
      ],
    });
  });

  it('lists two stops for an unlinked transfer-day entry and one for a waypoint', () => {
    const transfer = manifest.days[2].events[0];
    expect(transfer).toMatchObject({
      kind: 'entry',
      id: 'entry:e1',
      stop_ids: ['A', 'B'],
      time: '08:30',
      source: 'Hermes',
      note: 'Fast train',
    });
    expect(transfer.place).toBeNull();
    expect(manifest.days[3].events[0]).toMatchObject({
      kind: 'visit',
      id: 'waypoint:a1',
      stop_ids: ['B'],
      place: { name: 'Scenic', lat: null, lng: null },
      activity_type: null,
    });
  });

  it('lists the stops that show each photo: one for a pinned one, two for an unpinned one on a transfer day', () => {
    const [pinned, unpinned] = manifest.days[2].day_media;
    expect(pinned).toMatchObject({ id: 'm3', stop_ids: ['B'], file: 'media/2026-12-15/m3.jpg' });
    expect(unpinned).toMatchObject({ id: 'm4', stop_ids: ['A', 'B'] });
    expect(manifest.days[1].day_media[0]).toMatchObject({ id: 'm5', stop_ids: ['A'] });
  });

  it('puts a photo on a visit under that visit with its own date and lowercased extension', () => {
    expect(manifest.days[3].events[0].media.map((m) => [m.id, m.file, m.stop_ids])).toEqual([['m6', 'media/2026-12-16/m6.heic', ['B']]]);
  });

  it('leaves an unticked visit out', () => {
    const files = JSON.stringify(manifest);
    expect(files).not.toContain('skipped');
  });

  it('uses null dates for a trip row without them', () => {
    const bare = { ...fixtureTrip(), start_date: undefined, end_date: undefined };
    const built = buildManifest(bare, buildJournalDays(bare, 'trip'), 'now');
    expect(built.trip.start_date).toBeNull();
    expect(built.trip.end_date).toBeNull();
  });
});

describe('mediaFilePath', () => {
  it('builds media/<date>/<media_id>.<ext>', () => {
    expect(mediaFilePath(media('m1', '2026-12-12'))).toBe('media/2026-12-12/m1.jpg');
  });

  it('lowercases the extension taken from the path', () => {
    expect(mediaFilePath(media('m1', '2026-12-12', { path: 't/m1/original.HEIC' }))).toBe('media/2026-12-12/m1.heic');
  });

  it('refuses a path without a usable extension', () => {
    expect(() => mediaFilePath(media('m1', '2026-12-12', { path: 't/m1/original' }))).toThrow();
    expect(() => mediaFilePath(media('m1', '2026-12-12', { path: 't/m1.d/original' }))).toThrow();
    expect(() => mediaFilePath(media('m1', '2026-12-12', { path: 't/m1/original.j/../x' }))).toThrow();
  });
});

describe('canReuse', () => {
  const recorded: ExportState['files'][string] = { key: 't/m1/original.jpg', etag: '"abc"', size: 10, sha256: 'aa' };
  const remote = { key: 't/m1/original.jpg', etag: '"abc"', size: 10 };
  const local = { size: 10, sha256: 'aa' };

  it('is true only when the key, ETag, size and SHA-256 all agree', () => {
    expect(canReuse(recorded, local, remote)).toBe(true);
  });

  it('is false when the file is missing from the state or from disk', () => {
    expect(canReuse(undefined, local, remote)).toBe(false);
    expect(canReuse(recorded, undefined, remote)).toBe(false);
  });

  it('is false when the object key changed', () => {
    expect(canReuse(recorded, local, { ...remote, key: 't/m1/original.png' })).toBe(false);
  });

  it('is false when the ETag changed', () => {
    expect(canReuse(recorded, local, { ...remote, etag: '"def"' })).toBe(false);
  });

  it('is false when the remote size changed', () => {
    expect(canReuse(recorded, local, { ...remote, size: 11 })).toBe(false);
  });

  it('is false when the file on disk has another size', () => {
    expect(canReuse(recorded, { ...local, size: 9 }, remote)).toBe(false);
  });

  it('is false when the SHA-256 differs although the size is unchanged', () => {
    expect(canReuse(recorded, { size: 10, sha256: 'bb' }, remote)).toBe(false);
  });

  it('is false when the recorded size is not the remote size', () => {
    expect(canReuse({ ...recorded, size: 12 }, { size: 12, sha256: 'aa' }, remote)).toBe(false);
  });
});

describe('selectOrphans', () => {
  const now = new Date('2026-12-20T12:00:00Z');
  const tripIds = new Set(['t1']);
  const mediaIds = new Set(['m1']);
  const old = '2026-12-19T11:59:00Z';

  it('selects a folder under an unknown media id', () => {
    expect(selectOrphans([{ tripId: 't1', mediaId: 'gone', newestFileAt: old }], tripIds, mediaIds, now)).toEqual([
      { tripId: 't1', mediaId: 'gone' },
    ]);
  });

  it('selects a folder under an unknown trip even when its media id is known', () => {
    expect(selectOrphans([{ tripId: 'ghost', mediaId: 'm1', newestFileAt: old }], tripIds, mediaIds, now)).toEqual([
      { tripId: 'ghost', mediaId: 'm1' },
    ]);
  });

  it('keeps a folder whose trip and media rows both exist', () => {
    expect(selectOrphans([{ tripId: 't1', mediaId: 'm1', newestFileAt: old }], tripIds, mediaIds, now)).toEqual([]);
  });

  it('keeps an orphan folder whose newest file is under 24 hours old', () => {
    expect(selectOrphans([{ tripId: 't1', mediaId: 'gone', newestFileAt: '2026-12-19T12:00:01Z' }], tripIds, mediaIds, now)).toEqual([]);
  });

  it('keeps an orphan folder exactly 24 hours old, because the rule is more than 24 hours', () => {
    expect(selectOrphans([{ tripId: 't1', mediaId: 'gone', newestFileAt: '2026-12-19T12:00:00Z' }], tripIds, mediaIds, now)).toEqual([]);
  });

  it('judges a folder by its newest file, so one fresh file protects the older ones', () => {
    const folders = [
      { tripId: 't1', mediaId: 'fresh', newestFileAt: '2026-12-20T11:00:00Z' },
      { tripId: 't1', mediaId: 'stale', newestFileAt: '2026-12-01T00:00:00Z' },
    ];
    expect(selectOrphans(folders, tripIds, mediaIds, now)).toEqual([{ tripId: 't1', mediaId: 'stale' }]);
  });

  it('keeps a folder whose age cannot be read', () => {
    expect(selectOrphans([{ tripId: 't1', mediaId: 'gone', newestFileAt: 'not a date' }], tripIds, mediaIds, now)).toEqual([]);
  });
});

describe('collectIds', () => {
  const page = (ids: string[]) => ({ data: ids.map((id) => ({ id })), error: null });

  it('reads keyset pages until an empty one', async () => {
    const afters: Array<string | undefined> = [];
    const pages = [page(['a', 'b']), page(['c']), page([])];
    const ids = await collectIds((after) => {
      afters.push(after);
      return Promise.resolve(pages.shift() ?? page([]));
    });
    expect([...ids]).toEqual(['a', 'b', 'c']);
    expect(afters).toEqual([undefined, 'b', 'c']);
  });

  it('aborts when a page fails, so nothing is judged from a partial read', async () => {
    const pages = [page(['a']), { data: null, error: { message: 'boom' } }];
    await expect(collectIds(() => Promise.resolve(pages.shift() ?? page([])))).rejects.toThrow('boom');
  });

  it('aborts on a page with neither rows nor an error', async () => {
    await expect(collectIds(() => Promise.resolve({ data: null, error: null }))).rejects.toThrow();
  });
});

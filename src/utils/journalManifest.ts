import type { JournalMedia, TripData } from '@/types/trip';
import { buildJournalDays, eventKey, type JournalDay, type RailEvent } from './journalUtils.js';
import { getStopColor, getStopInitials } from './stopPalette.js';

// Pure, and loaded by scripts/ under tsx, which resolves no @/ alias: relative
// .js value imports only, @/ for types (CLAUDE.md invariant 5).

export const MANIFEST_VERSION = 1;

export interface MediaRef {
  bytes: number | null;
  caption: string | null;
  duration_seconds: number | null;
  file: string;
  height: number | null;
  id: string;
  kind: 'photo' | 'video';
  lat: number | null;
  lng: number | null;
  mime_type: string;
  stop_ids: string[];
  taken_at: string | null;
  width: number | null;
}

export interface ManifestEvent {
  activity_type: string | null;
  duration_minutes: number | null;
  id: string;
  kind: 'visit' | 'entry';
  media: MediaRef[];
  note: string | null;
  place: { name: string | null; lat: number | null; lng: number | null } | null;
  source: string | null;
  stop_ids: string[];
  time: string | null;
  title: string;
}

export interface ManifestDay {
  date: string;
  day_media: MediaRef[];
  events: ManifestEvent[];
  stop_ids: string[];
}

export interface ManifestStop {
  color: string;
  date_from: string;
  date_to: string;
  id: string;
  initials: string;
  lat: number;
  lng: number;
  name: string;
}

export interface JournalManifest {
  days: ManifestDay[];
  generated_at: string;
  manifest_version: number;
  stops: ManifestStop[];
  trip: {
    id: string | null;
    name: string;
    timezone: string;
    start_date: string | null;
    end_date: string | null;
  };
  undated_events: ManifestEvent[];
}

export interface ExportState {
  bucket: string;
  files: Record<string, { key: string; etag: string; size: number; sha256: string }>;
  supabaseUrl: string;
  tripId: string;
}

const nullable = <T>(value: T | undefined | null): T | null => value ?? null;

const EXTENSION = /^[a-z0-9]{1,8}$/;

export const mediaFilePath = (media: JournalMedia): string => {
  const name = media.path.slice(media.path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  const ext = dot === -1 ? '' : name.slice(dot + 1).toLowerCase();
  // The database pins the extension, but this string becomes a file name, so a
  // path that breaks the rule stops the export instead of writing somewhere odd.
  if (!EXTENSION.test(ext)) {
    throw new Error(`media ${media.media_id}: unusable file extension in its path`);
  }
  return `media/${media.date}/${media.media_id}.${ext}`;
};

// Which stops show each event and each photo, by running the Journal's own
// stop-scope rule once per stop, so the pack can never disagree with the tab.
const membership = (trip: TripData) => {
  const events = new Map<string, string[]>();
  const media = new Map<string, string[]>();
  const add = (map: Map<string, string[]>, key: string, stopId: string) => {
    const list = map.get(key);
    if (list) {
      list.push(stopId);
    } else {
      map.set(key, [stopId]);
    }
  };
  for (const stop of trip.stops) {
    for (const day of buildJournalDays(trip, { stopId: stop.stop_id })) {
      for (const event of day.events) {
        add(events, eventKey(event), stop.stop_id);
        for (const item of event.media) {
          add(media, item.media_id, stop.stop_id);
        }
      }
      for (const item of day.loose) {
        add(media, item.media_id, stop.stop_id);
      }
    }
  }
  return { events, media };
};

const toMediaRef = (item: JournalMedia, stopIds: Map<string, string[]>): MediaRef => ({
  id: item.media_id,
  kind: item.kind,
  file: mediaFilePath(item),
  mime_type: item.mime_type,
  bytes: nullable(item.bytes),
  taken_at: nullable(item.taken_at),
  caption: nullable(item.caption),
  lat: nullable(item.lat),
  lng: nullable(item.lng),
  width: nullable(item.width),
  height: nullable(item.height),
  duration_seconds: nullable(item.duration_seconds),
  stop_ids: stopIds.get(item.media_id) ?? [],
});

const toManifestEvent = (event: RailEvent, stops: ReturnType<typeof membership>): ManifestEvent => {
  const common = {
    id: eventKey(event),
    stop_ids: stops.events.get(eventKey(event)) ?? [],
    time: nullable(event.time),
    media: event.media.map((item) => toMediaRef(item, stops.media)),
  };
  if (event.kind === 'entry') {
    const { entry } = event;
    return {
      ...common,
      kind: 'entry',
      title: entry.title,
      duration_minutes: nullable(entry.duration_minutes),
      note: nullable(entry.note),
      place: entry.place ? { name: nullable(entry.place.name), lat: nullable(entry.place.lat), lng: nullable(entry.place.lng) } : null,
      activity_type: null,
      source: nullable(entry.source),
    };
  }
  const { item } = event;
  const type = 'activity_type' in item ? item.activity_type : undefined;
  return {
    ...common,
    kind: 'visit',
    title: item.activity_name,
    duration_minutes: nullable(item.visit_duration_minutes),
    note: nullable(item.remarks),
    place: { name: item.activity_name, lat: nullable(item.location?.lat), lng: nullable(item.location?.lng) },
    activity_type: nullable(type),
    source: null,
  };
};

// `days` is buildJournalDays(trip, 'trip'); its order is the rail order and
// the manifest keeps it for days, events and media.
export const buildManifest = (trip: TripData, days: JournalDay[], generatedAt: string): JournalManifest => {
  const stops = membership(trip);
  const manifest: JournalManifest = {
    manifest_version: MANIFEST_VERSION,
    generated_at: generatedAt,
    trip: {
      id: nullable(trip.trip_id),
      name: trip.trip_name,
      timezone: trip.timezone,
      start_date: nullable(trip.start_date),
      end_date: nullable(trip.end_date),
    },
    stops: trip.stops.map((stop, index) => ({
      id: stop.stop_id,
      name: stop.name,
      date_from: stop.date.from,
      date_to: stop.date.to,
      lat: stop.location.lat,
      lng: stop.location.lng,
      color: getStopColor(index).base.replace(/^bg-/, ''),
      initials: getStopInitials(stop.name),
    })),
    days: [],
    undated_events: [],
  };
  for (const day of days) {
    const events = day.events.map((event) => toManifestEvent(event, stops));
    if (day.date === null) {
      manifest.undated_events.push(...events);
    } else {
      manifest.days.push({
        date: day.date,
        stop_ids: day.stopIds,
        events,
        day_media: day.loose.map((item) => toMediaRef(item, stops.media)),
      });
    }
  }
  return manifest;
};

// A file is skipped only when everything that could tell it apart agrees. The
// SHA-256 is the one that catches same-size different bytes.
export const canReuse = (
  entry: ExportState['files'][string] | undefined,
  local: { size: number; sha256: string } | undefined,
  remote: { key: string; etag: string; size: number }
): boolean =>
  entry !== undefined &&
  local !== undefined &&
  entry.key === remote.key &&
  entry.etag === remote.etag &&
  entry.size === remote.size &&
  local.size === remote.size &&
  local.sha256 === entry.sha256;

const ORPHAN_MIN_AGE_MS = 24 * 60 * 60 * 1000;

export const selectOrphans = (
  folders: Array<{ tripId: string; mediaId: string; newestFileAt: string }>,
  tripIds: Set<string>,
  mediaIds: Set<string>,
  now: Date
): Array<{ tripId: string; mediaId: string }> =>
  folders
    .filter((folder) => {
      if (tripIds.has(folder.tripId) && mediaIds.has(folder.mediaId)) {
        return false;
      }
      // An unreadable age is NaN, and NaN > x is false, so it is kept.
      return now.getTime() - Date.parse(folder.newestFileAt) > ORPHAN_MIN_AGE_MS;
    })
    .map(({ tripId, mediaId }) => ({ tripId, mediaId }));

// Keyset pages until an empty one, as journalRead does. Any failed page throws:
// the sweep judges folders by absence, so a partial read must never get through.
export const collectIds = async (
  fetchPage: (after: string | undefined) => PromiseLike<{ data: Array<{ id: string }> | null; error: { message: string } | null }>
): Promise<Set<string>> => {
  const ids = new Set<string>();
  let last: string | undefined;
  for (;;) {
    const { data, error } = await fetchPage(last);
    if (error) {
      throw new Error(error.message);
    }
    if (!data) {
      throw new Error('a page came back with neither rows nor an error');
    }
    if (data.length === 0) {
      return ids;
    }
    for (const row of data) {
      ids.add(row.id);
    }
    last = data.at(-1)?.id;
  }
};

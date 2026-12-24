import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { registerMutationDefaults } from '@/lib/mutationDefaults';
import { tripKeys } from '@/lib/queryClient';
import type { ScenicWaypoint } from '@/types/map';
import type { Activity, JournalEntry, JournalMedia, TripBase, TripData } from '@/types/trip';

export const activity = (id: string, extra: Partial<Activity> = {}): Activity => ({
  activity_id: id,
  activity_name: id,
  order: 0,
  ...extra,
});

export const waypoint = (id: string, extra: Partial<ScenicWaypoint> = {}): ScenicWaypoint => ({
  activity_id: id,
  activity_name: id,
  location: {},
  order: 0,
  ...extra,
});

export const entry = (id: string, date: string, extra: Partial<JournalEntry> = {}): JournalEntry => ({
  entry_id: id,
  date,
  title: id,
  created_at: '2026-12-12T08:00:00Z',
  ...extra,
});

export const media = (id: string, date: string, extra: Partial<JournalMedia> = {}): JournalMedia => ({
  media_id: id,
  date,
  kind: 'photo',
  path: `t1/${id}/original.jpg`,
  display_path: `t1/${id}/display.jpg`,
  mime_type: 'image/jpeg',
  created_at: '2026-12-12T08:00:00Z',
  ...extra,
});

export const video = (id: string, date: string, extra: Partial<JournalMedia> = {}): JournalMedia =>
  media(id, date, {
    kind: 'video',
    path: `t1/${id}/original.mov`,
    preview_path: `t1/${id}/preview.mp4`,
    mime_type: 'video/quicktime',
    duration_seconds: 75,
    ...extra,
  });

export const stop = (extra: Partial<TripBase> = {}): TripBase => ({
  stop_id: 's1',
  name: 'Shanghai',
  date: { from: '2026-12-12', to: '2026-12-14' },
  duration_days: 3,
  location: { lat: 31.2, lng: 121.5 },
  activities: [],
  scenic_waypoints: [],
  ...extra,
});

export const tripOf = (stops: TripBase[], journal: { entries?: JournalEntry[]; media?: JournalMedia[] } = {}): TripData => ({
  trip_id: 't1',
  trip_name: 'China',
  timezone: 'Asia/Shanghai',
  start_date: '2026-12-11',
  end_date: '2026-12-20',
  stops,
  ...(journal.entries ? { journal_entries: journal.entries } : {}),
  ...(journal.media ? { journal_media: journal.media } : {}),
});

export const NOTE =
  'We stayed on the Bund until the drone show finished, then walked back along the river with the whole family, ' +
  'eating hot chestnuts and arguing about which tower was the tallest. Grandma said it was the best night so far.';

// Day 2026-12-12: two ticked activities, a ticked waypoint and a timed entry.
// Day 2026-12-13: an untimed entry. A planned activity never shows.
export const journalTrip = (): TripData =>
  tripOf(
    [
      stop({
        activities: [
          activity('a1', { activity_name: 'Bund walk', order: 0, status: { done: true }, visited_at: '2026-12-12 10:00' }),
          activity('a2', { activity_name: 'Dumplings', order: 1, status: { done: true }, visited_at: '2026-12-12 12:30' }),
          activity('a3', { activity_name: 'Tea house', order: 2 }),
        ],
        scenic_waypoints: [waypoint('w1', { activity_name: 'Old bridge', status: { done: true }, visited_at: '2026-12-12 15:00' })],
      }),
    ],
    {
      entries: [
        entry('e1', '2026-12-12', {
          title: 'Drone show over the river',
          time: '19:30',
          duration_minutes: 90,
          note: NOTE,
          source: 'hermes',
          place: { name: 'The Bund' },
        }),
        entry('e2', '2026-12-13', { title: 'Slow morning' }),
      ],
      media: [
        media('m1', '2026-12-12', { entry_id: 'e1', taken_at: '2026-12-12 19:35' }),
        video('m2', '2026-12-12', { entry_id: 'e1', taken_at: '2026-12-12 19:40', caption: 'The finale' }),
        media('m3', '2026-12-12', { taken_at: '2026-12-12 09:00' }),
      ],
    }
  );

export const signedUrls = (trip: TripData): Record<string, string> =>
  Object.fromEntries((trip.journal_media ?? []).map((m) => [m.display_path, `https://signed.test/${m.display_path}`]));

export const makeClient = (trip?: TripData) => {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false }, queries: { retry: false } } });
  registerMutationDefaults(client);
  if (trip?.trip_id) {
    client.setQueryData(tripKeys.detail(trip.trip_id), structuredClone(trip));
  }
  return client;
};

export const withClient =
  (client: QueryClient) =>
  ({ children }: { children: ReactNode }) => (
    <MemoryRouter>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </MemoryRouter>
  );

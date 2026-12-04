# Wanderlog Phase 6 - Design Document

Design for [requirements_timeline-rail.md](requirements_timeline-rail.md). It covers the journal tables and the storage bucket, a paged journal fetch merged into the trip cache, the rail assembly rule, the Journal tab that replaces Visited, tidy writes and file cleanup, the Hermes capture contract, and the export asset pack. Phases 2-5 carry over except where amended here.

## Design Decisions

These add to the Scope Decisions in the requirements doc.

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Storage | Two tables, `journal_entries` and `journal_media`, both children of `trips`, plus a private Storage bucket `journal` | Hermes writes rows and files over REST, so the database has to reject bad rows, as it does for todos. |
| How journal rows reach the browser | A separate paged read (`fetchJournalRows`), merged into `TripData` inside `fetchTripById`. `TRIP_DETAIL_SELECT` stays as Phase 5 left it | PostgREST's `max-rows` (1000 by default on Supabase) applies to embedded resources too, not just the top level (verified in PostgREST's `treeRestrictRange` and its `QueryLimitedSpec` test). A trip with more than 1000 photos would silently lose rows. Merging into the one detail query keeps every write on `useTripCacheMutation` (invariant 2). |
| Agent isolation | `TRIP_SELECT`, `TRIP_SUMMARY_SELECT` and every `api/` read are untouched | Same rule as Phase 5. The agent's context and tools don't change. |
| Parent of a media item | Three nullable FKs (`entry_id`, `activity_id`, `waypoint_id`) with `num_nonnulls(...) <= 1`, all `on delete set null` | Deleting the parent turns the item into a day photo, so a photo is never lost as a side effect. Set-null actions only reduce the non-null count, so the check can't fail partway through a cascade (the hazard Phase 5 recorded). |
| Day of a media item | Required `taken_on date` | Every item has a day to fall back to when its parent is removed, and the export can place it without looking anything up. |
| Same-trip integrity of links | Not enforced, as with todos | The client resolves parents and stops only inside the item's own trip and treats anything else as missing. The worst case is a photo shown as a day photo. |
| File paths | `<trip_id>/<media_id>/original.<ext>`, `display.jpg`, `preview.mp4`. The DB checks that each path starts with `<trip_id>/` | A row can't point at another trip's files, and a trip's files can be found from its rows. |
| Preview required for video | `check ((kind = 'video') = (preview_path is not null))` | Phone originals are often HEVC `.mov` files that Chrome on Android can't play, and they run to hundreds of MB. Hermes already needs ffmpeg for the poster frame, so the viewer can always play the preview. |
| Visit field checks | Shape check on `visited_at` and a non-negative check on `visit_duration_minutes`, on both item tables, validated at migration time | Hermes now writes visit fields over REST, which skips Phase 4's TS validation. A malformed `visited_at` would break the text sort the rail depends on. `NOT VALID` was rejected: Postgres checks the whole row on every update, so one legacy bad row would block an unrelated reorder. |
| Entry time | `occurred_on date` plus `occurred_time text` (`HH:mm`) | The date is required and the time optional (Req 1.1), and a `date` column lets Hermes filter by day over REST. |
| Signed URLs | One `createSignedUrls` call per stop journal for the display copies. Previews are signed when the viewer opens. 1-hour expiry, never persisted | The bucket is private (Req 2.5). A persisted URL would be dead by the time the cache is restored. |
| File removal | Delete the row, then remove the files as a best-effort step that never rolls back | Once the row is gone, restoring it in the cache would show something that no longer exists. A failed removal leaves orphaned files, which cost storage but not correctness. |
| Tidy writes offline | `networkMode: 'always'` with a per-trip scope `journal:<tripId>`, failing fast like todos | `shouldPersistMutation` already persists only visit writes, so nothing new can be restored without a function. |
| Rail rule location | `src/utils/journalUtils.ts`, a pure module that follows the invariant-5 import rules | The Journal tab and the export script share one ordering and membership rule. The script runs under `tsx` from `scripts/` with relative imports, like `migrate-to-supabase.ts`. |
| Map | One marker, for the selected entry only. `AppStateContext` gains `selectedJournalEntry` | Tapping a visit already selects its marker. Showing a marker for every entry would mean a new marker layer and a design-review pass a week before the trip. |
| Cache buster | Not bumped, so it stays `phase5-v1` (builder-check call) | A buster mismatch makes `persistQueryClientRestore` drop the whole persisted client, paused visit writes included. A build deployed mid-trip would then delete every unsynced offline tick on each device that opens it. The new arrays are optional, and every reader and optimistic patch treats an absent array as empty, so an old cache stays valid. |
| Item dated outside every stop | Shown under the nearest stop: the first stop if the date is before it, the last stop if after it, the earlier stop if it falls in a gap (builder-check call) | Otherwise a packing-day photo or a wrong EXIF date would land under no stop, so the family couldn't see or fix it, yet it would still go into the export. |

## Data Model

Migration `supabase/migrations/<timestamp>_timeline_rail.sql`:

```sql
-- Phase 6: the journal. Dates are calendar dates in trips.timezone; times are
-- trip-local text like visited_at, for the same wall-clock reason (Phase 2).
create table journal_entries (
  id               text primary key default gen_random_uuid()::text,
  trip_id          text not null references trips(id) on delete cascade,
  stop_id          text references stops(id) on delete set null,
  occurred_on      date not null,
  occurred_time    text check (occurred_time ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  duration_minutes integer check (duration_minutes >= 0),
  title            text not null check (title ~ '\S'),
  note             text,
  place_name       text,
  lat              double precision check (lat between -90 and 90),
  lng              double precision check (lng between -180 and 180),
  source           text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint journal_entries_coords check ((lat is null) = (lng is null))
);

create table journal_media (
  id               text primary key default gen_random_uuid()::text,
  trip_id          text not null references trips(id) on delete cascade,
  taken_on         date not null,
  entry_id         text references journal_entries(id) on delete set null,
  activity_id      text references activities(id) on delete set null,
  waypoint_id      text references scenic_waypoints(id) on delete set null,
  stop_id          text references stops(id) on delete set null,
  kind             text not null check (kind in ('photo', 'video')),
  path             text not null check (starts_with(path, trip_id || '/')),
  display_path     text not null check (starts_with(display_path, trip_id || '/')),
  preview_path     text check (starts_with(preview_path, trip_id || '/')),
  mime_type        text not null,
  bytes            bigint check (bytes >= 0),
  width            integer check (width > 0),
  height           integer check (height > 0),
  duration_seconds numeric check (duration_seconds >= 0),
  taken_at         text check (taken_at ~ '^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d$'),
  caption          text,
  lat              double precision check (lat between -90 and 90),
  lng              double precision check (lng between -180 and 180),
  source           text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint journal_media_one_parent check (num_nonnulls(entry_id, activity_id, waypoint_id) <= 1),
  constraint journal_media_preview check ((kind = 'video') = (preview_path is not null)),
  constraint journal_media_coords check ((lat is null) = (lng is null))
);

create index journal_entries_trip_id_idx on journal_entries(trip_id);
create index journal_media_trip_id_idx on journal_media(trip_id);

create trigger set_updated_at before update on journal_entries
  for each row execute procedure extensions.moddatetime(updated_at);
create trigger set_updated_at before update on journal_media
  for each row execute procedure extensions.moddatetime(updated_at);

alter table journal_entries enable row level security;
alter table journal_media enable row level security;
create policy authenticated_all on journal_entries for all to authenticated using (true) with check (true);
create policy authenticated_all on journal_media for all to authenticated using (true) with check (true);
grant select, insert, update, delete on journal_entries, journal_media to authenticated;
grant all on journal_entries, journal_media to service_role;

-- Hermes writes visit fields over REST now, past the TS validation in visitRecord.ts.
-- Validated (not NOT VALID): a check runs on every row update, so an unvalidated
-- bad row would block unrelated writes like a reorder.
alter table activities
  add constraint activities_visited_at_shape check (visited_at ~ '^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d$'),
  add constraint activities_visit_duration_nonneg check (visit_duration_minutes >= 0);
alter table scenic_waypoints
  add constraint scenic_waypoints_visited_at_shape check (visited_at ~ '^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d$'),
  add constraint scenic_waypoints_visit_duration_nonneg check (visit_duration_minutes >= 0);

-- Private bucket. The per-bucket limit can't exceed the project's global limit,
-- which is raised in the dashboard (Pro plan) before this ships.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('journal', 'journal', false, 5368709120, array['image/*', 'video/*']);

create policy journal_select on storage.objects for select to authenticated using (bucket_id = 'journal');
create policy journal_insert on storage.objects for insert to authenticated with check (bucket_id = 'journal');
create policy journal_update on storage.objects for update to authenticated using (bucket_id = 'journal');
create policy journal_delete on storage.objects for delete to authenticated using (bucket_id = 'journal');
```

Notes:

- `supabase/config.toml` `[storage] file_size_limit` goes up to `"5GiB"`, so the local stack accepts the M1 video upload.
- The four storage policies are separate because Supabase evaluates `storage.objects` RLS per operation. Resumable upload with `x-upsert` needs select and update as well as insert.
- `num_nonnulls` and `starts_with` are standard Postgres functions (9.6 and 11+).
- Postgres treats a null check result as passing, so null `occurred_time`, `taken_at`, `preview_path` and `visited_at` pass their checks.

## Domain Types and Mapping

`src/types/trip.ts`:

```ts
export interface JournalEntry {
  created_at: string; // ordering tie-break for untimed entries
  date: string; // YYYY-MM-DD, trip timezone (occurred_on)
  duration_minutes?: number;
  entry_id: string;
  note?: string;
  place?: { lat?: number; lng?: number; name?: string };
  source?: string;
  stop_id?: string;
  time?: string; // HH:mm, trip-local (occurred_time)
  title: string;
}

export interface JournalMedia {
  activity_id?: string;
  bytes?: number;
  caption?: string;
  created_at: string; // ordering tie-break
  date: string; // YYYY-MM-DD (taken_on)
  display_path: string;
  duration_seconds?: number;
  entry_id?: string;
  height?: number;
  kind: 'photo' | 'video';
  lat?: number;
  lng?: number;
  media_id: string;
  mime_type: string;
  path: string;
  preview_path?: string;
  source?: string;
  stop_id?: string;
  taken_at?: string; // YYYY-MM-DD HH:mm, trip-local
  waypoint_id?: string;
  width?: number;
}

// TripData gains (optional: only the browser's detail read carries them, and a
// cache persisted before Phase 6 has none):
//   journal_entries?: JournalEntry[];
//   journal_media?: JournalMedia[];
```

`src/services/supabaseMappers.ts` (shared, invariant 5): `JournalEntryRow`, `JournalMediaRow`, `toJournalEntry`, `toJournalMedia`, using the `orNothing` pattern (null becomes absent). The agent's `toTripData` output is unchanged.

`src/services/journalRead.ts` is new and follows the invariant-5 import rules: relative `.js` imports and an injected client. That's because `scripts/export-journal.ts` uses it too.

```ts
// PostgREST max-rows caps every request, embedded or not, so read in pages.
export async function fetchJournalRows(client: SupabaseClient, tripId: string): Promise<{ entries: JournalEntryRow[]; media: JournalMediaRow[] }>;
```

It pages each table with `.range(from, from + 999)` ordered by `id` and stops at the first short page.

`src/services/supabaseService.ts` `fetchTripById` runs the trip tree read and `fetchJournalRows` in parallel. It maps both and returns `{ ...toTripData(row), journal_entries, journal_media }`. When the trip row is missing it still returns `null`.

`src/main.tsx`: the buster stays `phase5-v1` (see Design Decisions). Every reader of `journal_entries` and `journal_media` treats `undefined` as `[]`.

## Rail Assembly

`src/utils/journalUtils.ts` is pure and follows the invariant-5 import rules, because the export script imports it.

```ts
export type RailEvent =
  | { kind: 'visit'; itemKind: 'activity' | 'waypoint'; item: Activity | ScenicWaypoint; stopId: string; date: string | null; time?: string; media: JournalMedia[] }
  | { kind: 'entry'; entry: JournalEntry; date: string; time?: string; media: JournalMedia[] };

export interface JournalDay {
  date: string | null; // null = the "No date" group, last
  events: RailEvent[];
  loose: JournalMedia[]; // "More from the day"
  stopIds: string[]; // stops whose range covers the date (trip scope)
}

export const buildJournalDays = (trip: TripData, scope: { stopId: string } | 'trip'): JournalDay[];
export const countStopEvents = (trip: TripData, stopId: string): number;
```

**Membership** (Req 4.2):

- *Visits*: done activities and waypoints. In stop scope, only that stop's items. The date is `visited_at.slice(0, 10)`, or null. The time is `visited_at.slice(11, 16)`.
- *Entries*: in stop scope, an entry appears when its `stop_id` is that stop. An entry with no `stop_id`, or one that doesn't resolve inside the trip, appears when its date falls in `[stop.date.from, stop.date.to]`. On a shared transfer day it therefore shows under both stops. A date covered by no stop goes to the nearest stop: the first stop if it's before the trip's stops, the last stop if after, the earlier stop if it falls in a gap.
- *Attached media* go with their parent when the parent is rendered as an event in this trip: an entry that exists, or an activity or waypoint that exists and is done. Otherwise they count as loose. This covers a parent that was deleted (the set-null hasn't been refetched yet), unticked, or belongs to another trip.
- *Loose media* follow the same stop-or-date rule as entries, using `media.stop_id` and `media.date`.
- In trip scope every event and media item appears exactly once, grouped by date, and `stopIds` lists every stop covering that date.

**Order** (Req 4.3), total and deterministic:

- Days: ascending by date, with the null group last. Only visits can be undated.
- Events within a day: events with a time come first, in time order. Ties break visit before entry, then by plan `order` for visits or `created_at` for entries, then by id. Without `created_at`, untimed entries would come out in random UUID order.
- Media within an event, and loose media: `taken_at` ascending with nulls last, then `created_at`, then id.

`partitionByVisit` keeps `planned` and `plannedWaypoints`, and loses `visitedGroups` together with `VisitedSection`. Its ordering comparator moves into `journalUtils` if it's reused.

## Journal Tab

The changes go into `ActivitiesPanel`, with a new `src/components/Journal/` folder and an `index.ts` barrel.

- **Tabs.** A `role="tablist"` holding Plan and Journal sits at the top of the panel, below the mobile drag handle. Arrow keys move between tabs. Each tab is at least 44px tall. The panel holds the selected tab in local state: Plan is the default, the choice survives stop changes, and it isn't persisted.
- **Plan** is today's panel without `VisitedSection`. When every item is ticked, the empty message points to the Journal.
- **Journal tab label:** "Journal (n)", where n comes from `countStopEvents`. Ticking in Plan plays the existing count-tick animation on the tab and announces "Moved to Journal, n so far" through a polite live region that stays mounted. This replaces `visited-arrive`. Under reduced motion nothing animates, but the announcement still happens.
- **Rail.** One section per `JournalDay`, headed by the day (`formatVisitDay`) with "No date" last. A vertical line runs down the day, with one node per event: a filled emerald node with a check glyph for a visit, a teal ring for an entry. Shape and glyph carry the meaning, not colour alone.
  - *Visit events* reuse `ActivityListItem` and `WaypointListItem`, so untick, visit details, edit, delete and todo chips keep working (Req 5.3), with a media strip underneath.
  - *Entry events* show time and duration, the title, the note in full (as written, never truncated, per DESIGN.md), the place, "from {source}", and a media strip.
  - *Loose media* come after the events under "More from the day".
- **Media strip.** A grid of square thumbnails, three across in the 384px desktop panel, filled from the signed display copies with `loading="lazy"` and `decoding="async"`. Each thumbnail is a button with an accessible name: the caption, or "Photo 2 of Drone show over the river". Video thumbnails show a play glyph and the length as `m:ss`. A failed load (an expired URL) invalidates the signed-URL query once. Offline, or after that retry fails, the thumbnail shows a neutral placeholder.
- **Viewer.** A full-screen dialog steps through one event's media, or one day's loose photos. Prev and next work with arrow keys and buttons. Escape closes it, focus stays trapped inside while it's open, and focus returns to the thumbnail afterwards. It shows a photo's display copy, and for a video it plays the preview (signed on open) with `controls` and `playsinline`. The caption shows under the media. Generalising `ImageViewerModal` or adding a `MediaViewerModal` is the builder's call. Existing `ImageViewerModal` callers must keep working.
- **Map.** Tapping a visit dispatches `SELECT_ACTIVITY`, as Plan does. Tapping an entry with coordinates dispatches the new `SELECT_JOURNAL_ENTRY`, which clears `selectedActivity`. `MapContainer` then pans to the entry and renders one marker for it. A base change or an activity selection clears the entry selection. The marker follows [design_map-markers.md](design_map-markers.md): its own shape and glyph (not the white search disc, which means "addable"), with the sky-600 selected outline.
- **Today.** Opening the Journal on the stop containing `useTripToday(trip.timezone)` scrolls today's heading into view. It jumps without animating under reduced motion.
- **Empty state:** an emoji and one warm line, like "Nothing here yet. Tell Hermes how the day went." There's no add button, because the app doesn't create entries.
- **Offline:** the rail stays readable. The tidy controls are disabled and the visit controls behave as they do today.

### Signed URLs

`supabaseService.signMediaPaths(paths, expiresIn = 3600)` wraps `storage.from('journal').createSignedUrls`. The hook `useSignedMediaUrls(paths)` is a `useQuery` with these settings:

- key `mediaKeys.signed(paths)`, added to `src/lib/queryClient.ts`
- `staleTime` 50 minutes, `gcTime` 60 minutes, `refetchOnWindowFocus: false`

`main.tsx` `dehydrateOptions` gains `shouldDehydrateQuery`: the default rule, minus any `mediaKeys` query. A comment explains why invariant 3's `gcTime` floor doesn't apply to an unpersisted query. Previews are signed one at a time through the same function when the viewer opens.

## Tidy Writes

`src/services/entityRows.ts`:

- `JOURNAL_ENTRY_COLUMNS` maps `title`, `note`, `date`→`occurred_on`, `time`→`occurred_time`, `durationMinutes`→`duration_minutes`, `placeName`→`place_name`, `lat`, `lng`, `stopId`→`stop_id`. The write is dense: an absent field clears the column, matching the item editors.

`src/services/tripWrites.ts` (shared):

- `updateJournalEntry(client, id, input)`
- `updateMediaCaption(client, id, caption)`
- `moveMedia(client, id, target)`, where `target` is `{ entryId } | { activityId } | { waypointId } | { day }`. It writes all three parent columns (one set or none), `taken_on` (the target's date; for an undated visit it keeps the current one), and `stop_id: null`, so the date rule places a day photo.
- Deletes use the existing `deleteById(client, 'journal_entries' | 'journal_media', id)`.

`src/services/supabaseService.ts` (browser only):

- Thin bindings for the functions above.
- `removeMediaFiles(paths)`: `storage.from('journal').remove` in chunks of 100. It logs on failure and never throws.
- `deleteTrip(tripId)`: before deleting the row, reads the trip's media paths through `fetchJournalRows`. After a successful row delete, calls `removeMediaFiles`. `useDeleteTrip` doesn't change (Req 5.5).

`src/hooks/useJournalMutations.ts` composes every mutation from `useTripCacheMutation` with `networkMode: 'always'` and `scope: { id: \`journal:${tripId}\` }`:

| Hook | Optimistic patch | `mutationFn` |
|------|------------------|--------------|
| `useUpdateJournalEntry` | Replace the entry | `updateJournalEntry` |
| `useDeleteJournalEntry` | Remove the entry, and clear `entry_id` on its media (mirrors set null) | `deleteById` |
| `useUpdateMediaCaption` | Set the caption | `updateMediaCaption` |
| `useMoveMedia` | Set the parent fields, `date`, and clear `stop_id` | `moveMedia` |
| `useDeleteMedia` | Remove the item | `deleteById`, then `removeMediaFiles` with no rollback |

Forms, on `ItemModalShell` with no native `min`/`max` (the Phase 4 reason applies):

- `JournalEntryFormModal`: title (required, trimmed), date, time, duration via `DurationInput`, note, place name with a "Clear place" control that also clears the coordinates, and stop (a select of the trip's stops, plus "No stop").
- `MediaFormModal`: caption, and "Move to", a single select grouped by day across the trip's date range. Each day lists its events plus "Just this day". It's built from `buildJournalDays(trip, 'trip')` and filled out with the empty days of the range.
- Deletes go through `ConfirmDialog`, with copy that says what happens: "Delete this entry? Its 4 photos stay on Thu 12 Dec." and "Delete this photo? This can't be undone."

## Hermes Capture Contract (stable)

Base and auth are the same as the [todos contract](design_trip-todos.md#hermes-api-contract-stable): every request sends `apikey: $SUPABASE_ANON_KEY` and `Authorization: Bearer $TOKEN`, using a token from the password grant for `hermes@wanderlog.local`. Sign in at the start of each run.

### What Hermes does with an input

1. Work out the trip and the day, in the trip's timezone.
2. Read the context (below). If the thing was on the plan, **tick** it and attach its media to it. If it wasn't, **create an entry**, unless that day already has an entry with the same meaning, in which case attach to it or patch it. Photos and videos that aren't about any one event (the end-of-day highlights) are **day photos**.
3. For each photo or video, generate a `media_id` (a UUID), upload the files, and insert the row only after every file has uploaded. If the insert fails, delete the uploaded files.
4. Set `source` to `"Hermes"` on entries and media. Set `taken_at` from EXIF when the file has it, and otherwise leave it null. WhatsApp strips EXIF unless a file is sent as a document.

### Files Hermes makes

| File | Path | Spec |
|------|------|------|
| Original | `<trip_id>/<media_id>/original.<ext>` | As received. `<ext>` lowercase (`heic`, `jpg`, `mov`, `mp4`, ...) |
| Display copy | `<trip_id>/<media_id>/display.jpg` | JPEG, sRGB, EXIF orientation applied and metadata stripped, long edge 1600 px, quality about 80. For a video, a frame about 1 s in |
| Preview (video only, required) | `<trip_id>/<media_id>/preview.mp4` | H.264 High with AAC, long edge 1280 px at most, about 2.5 Mbps, `-movflags +faststart` |

### Read context

```bash
curl -s "$SUPABASE_URL/rest/v1/trips?select=id,name,timezone,start_date,end_date,stops(id,name,date_from,date_to,activities(id,name,is_done,visited_at,remarks),scenic_waypoints(id,name,is_done,visited_at,remarks))&end_date=gte.2026-12-11" \
  -H "apikey: $SUPABASE_ANON_KEY" -H "Authorization: Bearer $TOKEN"

curl -s "$SUPABASE_URL/rest/v1/journal_entries?select=id,title,occurred_time,stop_id&trip_id=eq.<trip>&occurred_on=eq.2026-12-12" \
  -H "apikey: $SUPABASE_ANON_KEY" -H "Authorization: Bearer $TOKEN"
```

### Tick a planned item

`remarks` is the item's single note field, and it also holds planning tips. Read it first, then append to it rather than overwrite it. `visited_at` must be `YYYY-MM-DD HH:mm` in trip-local time, otherwise the database rejects the write.

```bash
curl -s -X PATCH "$SUPABASE_URL/rest/v1/activities?id=eq.<activity>" \
  -H "apikey: $SUPABASE_ANON_KEY" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"is_done":true,"visited_at":"2026-12-12 09:40","visit_duration_minutes":90,"remarks":"<existing>\n\nThe train really does go through the building."}'
```

Use `scenic_waypoints` the same way. Unticking sets `is_done: false` and `visited_at: null` together. Instead of PATCHing, Hermes can tick through the agent endpoint ("mark Liziba done, we got there at 9:40"), which applies Phase 4's stamp rule and not-done guard.

### Create an entry

Send the same keys in every object, using `null` for blank optional fields. A batch is atomic.

```bash
curl -s "$SUPABASE_URL/rest/v1/journal_entries" \
  -H "apikey: $SUPABASE_ANON_KEY" -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -H "Prefer: return=representation" \
  -d '[{"trip_id":"<trip>","stop_id":"<chongqing>","occurred_on":"2026-12-12","occurred_time":"13:10","duration_minutes":null,"title":"Noodle stall near the stairs","note":"Not on the plan. Best xiaomian of the trip so far.","place_name":"Jiefangbei","lat":29.5580,"lng":106.5770,"source":"Hermes"}]'
```

The response carries the entry's `id`, which goes into the entry's media rows as `entry_id`.

### Upload files

For files up to 6 MB, use a standard upload:

```bash
curl -s -X POST "$SUPABASE_URL/storage/v1/object/journal/<trip>/<media>/display.jpg" \
  -H "apikey: $SUPABASE_ANON_KEY" -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: image/jpeg" -H "x-upsert: false" --data-binary @display.jpg
```

Anything larger goes through resumable (TUS) upload. Use a TUS client (`tuspy`, `tus-js-client`) against `https://<project-ref>.storage.supabase.co/storage/v1/upload/resumable`. Supabase recommends the direct storage hostname for large files. Send `authorization: Bearer $TOKEN` and `x-upsert: false` as headers, set `chunkSize` to exactly 6 MiB (Supabase requires it), and set metadata `bucketName=journal`, `objectName=<trip>/<media>/original.mov`, `contentType=video/quicktime`. A TUS client resumes an interrupted upload by itself.

### Insert media rows

Insert only after every file for the item has uploaded.

```bash
curl -s "$SUPABASE_URL/rest/v1/journal_media" \
  -H "apikey: $SUPABASE_ANON_KEY" -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -H "Prefer: return=minimal" \
  -d '[{"id":"<media>","trip_id":"<trip>","taken_on":"2026-12-12","entry_id":null,"activity_id":"<liziba>","waypoint_id":null,"stop_id":null,"kind":"video","path":"<trip>/<media>/original.mov","display_path":"<trip>/<media>/display.jpg","preview_path":"<trip>/<media>/preview.mp4","mime_type":"video/quicktime","bytes":187654321,"width":3840,"height":2160,"duration_seconds":24.3,"taken_at":"2026-12-12 09:52","caption":"Train through the building","lat":null,"lng":null,"source":"Hermes"}]'
```

A day photo sets all three parent ids to null. Setting `stop_id` pins it to one stop on a transfer day.

### Errors

The database rejects all of these with HTTP 400 or 409 and Postgres's message in `message`: a blank title, a malformed time or `visited_at`, more than one parent, a video without a preview (or a photo with one), a path outside `<trip_id>/`, a single coordinate, and an unknown `trip_id`. Storage rejects a file over the bucket limit, a MIME type outside `image/*` and `video/*`, and an upload to an existing path (`x-upsert: false`), each with a 4xx.

## Export Asset Pack

`scripts/export-journal.ts`, run with `pnpm export:journal <tripId> [outDir]` (`"export:journal": "tsx scripts/export-journal.ts"`). The default `outDir` is `./local/exports/<tripId>`, a path git already ignores.

- **Auth:** `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from `.env.local`, plus `WANDERLOG_EMAIL` and `WANDERLOG_PASSWORD` for the password grant. RLS stays the gate. The Hermes account works as well.
- **Read:** the trip tree through `TRIP_SELECT` and `toTripData`, and the journal through `fetchJournalRows`. Then `buildJournalDays(trip, 'trip')`.
- **Download:** each original goes to `media/<date>/<media_id>.<ext>`. The script fetches a signed URL and streams the body to disk, never buffering a whole video in memory, with 4 downloads at a time. It skips a file that already exists at `bytes` size, or that simply exists when `bytes` is null. Failures are listed at the end and give a non-zero exit code. Display copies and previews are left out (Req 7.3).
- **Write:** `manifest.json`, last, so a partial run never leaves a manifest pointing at missing files.

Manifest v1:

```json
{
  "manifest_version": 1,
  "generated_at": "2026-12-20T10:00:00Z",
  "trip": { "id": "...", "name": "China, Dec 2026", "timezone": "Asia/Shanghai", "start_date": "2026-12-11", "end_date": "2026-12-19" },
  "stops": [
    { "id": "...", "name": "Chongqing", "date_from": "2026-12-11", "date_to": "2026-12-15", "lat": 29.56, "lng": 106.55, "color": "blue-700", "initials": "CQ" }
  ],
  "days": [
    {
      "date": "2026-12-12",
      "stop_ids": ["..."],
      "events": [
        {
          "kind": "visit",
          "id": "...",
          "title": "Liziba monorail station",
          "time": "09:40",
          "duration_minutes": 90,
          "note": "The train really does go through the building.",
          "place": { "name": "Liziba Station", "lat": 29.55, "lng": 106.53 },
          "activity_type": "transport",
          "source": null,
          "media": [ { "...": "MediaRef" } ]
        }
      ],
      "day_media": [ { "...": "MediaRef" } ]
    }
  ],
  "undated_events": []
}
```

A `MediaRef` holds `id`, `kind`, `file` (relative path in the pack), `mime_type`, `bytes`, `taken_at`, `caption`, `lat`, `lng`, `width`, `height` and `duration_seconds`. `color` is the Tailwind palette name taken from `getStopColor(index).base`. `stopPalette.ts` uses no `@/` imports, so the script can import it. The order of `days`, `events` and media is the rail order. Manifest assembly is a pure function `buildManifest(trip, days)` in the script's own module, tested on its own.

## Error Handling

| Failure | Surface |
|---------|---------|
| Tidy write fails online | Rollback, plus the retry toast from `useTripCacheMutation` |
| Tidy write offline | Controls disabled. A write that starts anyway fails fast and rolls back, and is never queued |
| File removal fails after a row delete | Logged, nothing rolled back. The files are orphaned |
| Signed URL expired or failed | One query invalidation, then a placeholder |
| Journal read fails | `fetchTripById` throws, and the trip page shows its existing error state |
| Media parent missing or unticked | The item shows as a day photo |
| Hermes writes a malformed row | 4xx with Postgres's message, and nothing written |
| Export download fails | Listed at exit with a non-zero code. A re-run fetches only what's missing |

## Testing

- **`journalUtils`:** a single fixture table drives every case:
  - a transfer day appearing under both stops
  - items dated before the first stop, after the last stop, and in a gap between stops
  - a stop-linked entry appearing under its stop only
  - timed events before untimed ones
  - a visit and an entry at the same minute
  - the undated group
  - media falling back to loose when its parent is missing, unticked, or in another trip
  - media ordering with null `taken_at`
  - trip scope listing everything exactly once
  - `countStopEvents`
- **`journalRead`:** a fake client serving 1000 + 3 rows makes two calls and returns 1003. An empty trip makes one call per table.
- **Mappers:** null handling in `toJournalEntry` and `toJournalMedia`, and the agent's `toTripData` output unchanged.
- **`entityRows` and `tripWrites`:** column mapping, a dense entry update clearing columns, and `moveMedia` writing all three parents plus `taken_on` and `stop_id`.
- **`useJournalMutations`:**
  - optimistic patches and rollback with retry
  - deleting an entry detaches its media in the cache
  - deleting media calls `removeMediaFiles`, and a removal failure doesn't roll back
  - offline fail-fast leaves no paused mutation
  - writes in one scope run in order
- **`supabaseService.deleteTrip`:** collects paths before the delete, removes them after, and removes nothing when the delete fails.
- **Persistence:** a `mediaKeys` query isn't dehydrated, while the trip detail query still is.
- **Components:**
  - tablist keyboard navigation and accessible names
  - the count bump and the live region on tick
  - Visited gone from Plan
  - the rail order and day headings
  - "from Hermes"
  - thumbnail accessible names, and the placeholder offline
  - the viewer's prev and next, Escape, focus return, and a video using its preview
  - scroll to today
  - the empty state
  - the entry form (blank title, clearing the place)
  - the move select's grouping
  - delete confirmations
  - tapping an entry with coordinates dispatching `SELECT_JOURNAL_ENTRY`
- **Export:** `buildManifest` over the fixture trip, and the skip-if-present rule.
- **Agent regression:** every existing `api/` test passes untouched.

## Verification Gates

**M1 (local stack).** Run `supabase start` and `supabase db reset`, then use a throwaway script that creates a user and signs in with the password grant. Seed a trip running from today `T-2` to `T+5` in `Asia/Shanghai`, with two stops sharing a transfer day and an activity under each. Check:

- A photo goes up through standard upload and a video over 50 MB through resumable upload. Their rows insert, one attached to the activity and one as a day photo.
- An entry with coordinates inserts, and PATCHing the activity to done with a `visited_at` succeeds.
- Each of these is rejected: a malformed `visited_at`, a video without a preview, two parents, a path under another trip's folder, a single coordinate, and a whitespace-only title.
- Deleting the activity leaves its media with `activity_id` null. Deleting the entry leaves its media with `entry_id` null.
- Without a token, both tables return an error or no rows, and the storage download fails.
- `fetchJournalRows` returns 1,003 media rows after a bulk insert of 1,003 rows.

**M2 and M3 (browser, local stack).** At 375×812 and 1440×900, check:

- the rail order and the transfer day under both stops
- thumbnails and the viewer, including video preview playback
- the tick bump on the Journal tab
- tap-to-map for a visit and for an entry
- offline: text plus placeholders, with controls disabled
- each tidy write, plus one forced failure per write type rolling back
- a deleted trip's files gone from the bucket

**Release.** In this order:

1. The owner confirms the project is on Pro, raises the global file size limit to at least 5 GB, and approves the migration.
2. Run a pre-check on the hosted database, which must return zero rows: `select id, visited_at from activities where visited_at !~ '^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d$' or visit_duration_minutes < 0` and the same for `scenic_waypoints`.
3. `supabase db push`. The migration is additive, so the deployed 3.2.1 client keeps working. **Do this before the trip starts, even if M2-M4 aren't finished.**
4. As Hermes on production, run the M1 upload, insert and tick checks on a disposable trip, then delete the trip. Its rows cascade with it. Remove its files with `removeMediaFiles`, or by hand in the dashboard.
5. Only then push or deploy the branch. `fetchTripById` reads the journal tables and fails against a schema without them, previews included.

**Deploy policy (owner's call).** The app ships as soon as it's ready: the target is before the trip, but a mid-trip deploy is fine. M1-M3 build on a feature branch and reach `main` together as 4.0.0, and only after the M2/M3 browser gate passes. That way Visited never disappears from production before the tidy controls exist. Because the buster isn't bumped, a mid-trip deploy keeps queued offline ticks. M4's export script deploys nothing, so it can land on `main` later as 4.0.x with its own changelog line.

## Amendments to Earlier Docs

Applied in M4:

1. [design_visit-records.md](design_visit-records.md): the Visited section and `partitionByVisit`'s `visitedGroups` are replaced by the Journal tab. The visit form, the stamp rule and the offline visit queue are unchanged.
2. [DESIGN.md](../../DESIGN.md): the Visit Records component section points to the Journal. Add a Journal section covering the tabs, rail nodes, media strip, viewer, journal marker, and the "from Hermes" label.
3. [PRODUCT.md](../../PRODUCT.md) Capabilities: visited items move to the Journal tab, and add a line on the journal and Hermes capture.
4. [CLAUDE.md](../../CLAUDE.md): the `AppStateContext` field list gains `selectedJournalEntry`. The Data Model gains the journal tables and bucket. Add Phase 6 and `timeline-rail` to the spec topics list.
5. [docs/architecture/architecture.md](../architecture/architecture.md): the data diagram gains both tables and the `journal` bucket, and the system context gains Hermes's storage uploads.
6. [docs/specs/index.md](index.md): add the Phase 6 rows.

## Left to the Builder

- Keyset paging or `.range` paging inside `fetchJournalRows`.
- How components split inside `src/components/Journal/`, and whether the viewer extends `ImageViewerModal`.
- Exact copy within PRODUCT.md's voice, plus the icons, the journal marker glyph, and rail node sizes, all within DESIGN.md.
- How the tablist fits the panel's existing collapse and height states.
- Test file layout.

## Changelog

- 2026-12-04: Initial design (brainstormed and approved): Hermes-only capture, view-and-tidy app, Pro storage with originals plus Hermes-made display copies, a Journal tab in the activities panel replacing Visited, ticks staying on items with new entry and media tables, an export asset pack.

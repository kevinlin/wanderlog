# Wanderlog Phase 6 - Design Document

Design for [requirements_timeline-rail.md](requirements_timeline-rail.md). It covers the journal tables and the storage bucket, a paged journal fetch merged into the trip cache, the rail assembly rule, the Journal tab that replaces Visited, tidy writes and file cleanup, the Hermes capture contract, and the export asset pack. Phases 2-5 carry over except where amended here.

## Design Decisions

These add to the Scope Decisions in the requirements doc.

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Storage | Two tables, `journal_entries` and `journal_media`, both children of `trips`, plus a private Storage bucket `journal` | Hermes writes rows and files over REST, so the database has to reject bad rows, as it does for todos. |
| How journal rows reach the browser | A separate keyset-paged read (`fetchJournalRows`: `id > last`, ordered by `id`, ending on an empty page), merged into `TripData` inside `fetchTripById`. `TRIP_DETAIL_SELECT` stays as Phase 5 left it | PostgREST's `max-rows` (1000 by default on Supabase) applies to embedded resources too, not just the top level (verified in PostgREST's `treeRestrictRange` and its `QueryLimitedSpec` test). A trip with more than 1000 photos would silently lose rows. Keyset paging can't skip a row when another is deleted between pages, and ending on an empty page stays correct when the hosted cap is below 1000 (spec review). Merging into the one detail query keeps every write on `useTripCacheMutation` (invariant 2). |
| Agent isolation | `TRIP_SELECT`, `TRIP_SUMMARY_SELECT` and every `api/` read are untouched | Same rule as Phase 5. The agent's context and tools don't change. |
| Parent of a media item | Three nullable FKs (`entry_id`, `activity_id`, `waypoint_id`) with `num_nonnulls(...) <= 1`, all `on delete set null` | Deleting the parent turns the item into a day photo, so a photo is never lost as a side effect. Set-null actions only reduce the non-null count, so the check can't fail partway through a cascade (the hazard Phase 5 recorded). |
| Day of a media item | Required `taken_on date` | Every item has a day to fall back to when its parent is removed, and the export can place it without looking anything up. |
| Same-trip integrity of links | A `before insert or update` trigger rejects an entry, activity, waypoint or stop link that belongs to another trip, and any change to a row's `id` or `trip_id`. A null link always passes. A second trigger stops a stop or an item moving to another trip | Hermes is the main writer, so a wrong link should fail loudly instead of quietly turning into a day photo (spec review). The set-null cascades write nulls, which the trigger passes, so the Phase 5 cascade-ordering hazard doesn't arise. The client still resolves links only inside the trip. |
| File paths | Canonical per media id: `<trip_id>/<media_id>/original.<ext>`, `<trip_id>/<media_id>/display.jpg`, `<trip_id>/<media_id>/preview.mp4`, checked exactly by the DB and fixed after insert along with `kind`. Ids match `^[A-Za-z0-9_-]{1,64}$` | Two rows can never share a file, so deleting one can't remove another's original, and the paths in the cache are the committed ones (spec review). A row can't point at another trip's files, a trip's files can be found from its rows, and an id can't carry `../` into the export's file names. |
| Preview required for video | `check ((kind = 'video') = (preview_path is not null))` | Phone originals are often HEVC `.mov` files that Chrome on Android can't play, and they run to hundreds of MB. Hermes already needs ffmpeg for the poster frame, so the viewer can always play the preview. |
| Visit field checks | `is_trip_local_timestamp(visited_at)` and a non-negative check on `visit_duration_minutes`, on both item tables, validated at migration time. The same function checks `taken_at`, and it's `strict` so a null passes. Calendar dates must fall in 1900-2999 | Hermes now writes visit fields over REST, which skips Phase 4's TS validation. The function checks the shape and that the value is a real calendar time, so `2026-02-30 09:40` fails, matching `isValidTripLocal` (spec review). Postgres accepts `infinity`, BC dates and five-digit years, none of which sort or show as `YYYY-MM-DD`, so a range check guards `occurred_on` and `taken_on`. `NOT VALID` was rejected: Postgres checks the whole row on every update, so one legacy bad row would block an unrelated reorder. |
| Entry time | `occurred_on date` plus `occurred_time text` (`HH:mm`) | The date is required and the time optional (Req 1.1), and a `date` column lets Hermes filter by day over REST. |
| Signed URLs | One `createSignedUrls` call per stop journal for the display copies. Previews are signed when the viewer opens. 1-hour expiry, never persisted. A path missing from the result, or an image or video that fails to load, triggers one shared refresh of that query, after which the item shows a placeholder. The query refetches on every reconnect, stale or not | The bucket is private (Req 2.5). A persisted URL would be dead by the time the cache is restored. A path that never got a URL can't fire `onError`, so missing results need the same refresh (spec review). A signed URL is a bearer link until it expires, which is why it lasts an hour and is never stored. |
| File removal | Delete the row, then remove the files as a best-effort step that never rolls back. `pnpm sweep:journal` removes whatever is left: media folders with no row whose newest file is more than 24 hours old, and folders of trips that no longer exist. It's a dry run unless given `--apply`, and `--apply` runs only from Hermes's own pipeline between captures (or by hand while Hermes is stopped) | Once the row is gone, restoring it in the cache would show something that no longer exists. Removal can still fail, a tab can close, a trip delete can race an upload, and a delete made over REST skips the browser entirely (spec review). The sweep catches all of these, and Hermes's abandoned captures too. Hermes is the only writer of new media, so running the destructive sweep inside its pipeline means it never overlaps a capture; the per-folder age guard covers a manual run. |
| Tidy writes offline | `networkMode: 'always'` with a per-trip scope `journal:<tripId>`, failing fast like todos. Save and Delete are disabled while offline. A toast's Retry tapped offline runs, fails fast and rolls back, like a todo retry. A write already waiting behind another in its scope when the connection drops runs when its turn comes, fails, and rolls back: it waits only for the request ahead of it and is never persisted or replayed | `shouldPersistMutation` already persists only visit writes, so nothing new can be restored without a function. As in Phase 5, a tab closed mid-write can leave the optimistic state in the persisted cache until the next successful refetch corrects it. |
| Rail rule location | `src/utils/journalUtils.ts`, a pure module that follows the invariant-5 import rules | The Journal tab and the export script share one ordering and membership rule. The script runs under `tsx` from `scripts/` with relative imports, like `migrate-to-supabase.ts`. |
| Tidy rollback | `useTripCacheMutation` gains an optional `rollback(current, previous, vars)`. Journal hooks use it to revert, field by field, only what their own patch changed, and only where the cache still holds the value the patch wrote. With a `scope`, the settle refetch runs only when no other write in that scope is pending | The default rollback restores the whole snapshot taken before the write. If a second write to the same record, or a Phase 4 tick, patched the cache in the meantime, that would erase it from view, and so would a refetch that lands before the queued write's request (spec review). |
| Last good trip survives a journal failure | `shouldPersistQuery` also persists a trip detail query in `error` state when it still holds data | `fetchTripById` fails whole when a journal page fails, which puts the query in `error` while the tab keeps showing the cached trip. The default dehydrate rule saves only `success`, so the next offline start would lose the trip while keeping its queued ticks (spec review). |
| Never loaded and empty are different | A `TripData` with no `journal_entries` key hasn't loaded the journal yet, for example a cache restored from 3.2.1 while offline. The tab then says the journal will appear once the app is back online, instead of showing the empty state | Otherwise an offline first open after the update would look like a journal with nothing in it. |
| Map | One marker, for the selected entry only. `AppStateContext` gains `selectedJournalEntry` | Tapping a visit already selects its marker. Showing a marker for every entry would mean a new marker layer and a design-review pass a week before the trip. Since 4.2.0 the full journal also draws the entries before and after the one being read ([design_full-journal.md](design_full-journal.md#the-three-places)). |
| Cache buster | Not bumped, so it stays `phase5-v1` (builder-check call) | A buster mismatch makes `persistQueryClientRestore` drop the whole persisted client, paused visit writes included. A build deployed mid-trip would then delete every unsynced offline tick on each device that opens it. The new arrays are optional, and every reader and optimistic patch treats an absent array as empty, so an old cache stays valid. |
| Item dated outside every stop | Shown under the nearest stop: the first stop if the date is before it, the last stop if after it, the earlier stop if it falls in a gap (builder-check call) | Otherwise a packing-day photo or a wrong EXIF date would land under no stop, so the family couldn't see or fix it, yet it would still go into the export. |

## Data Model

Migration `supabase/migrations/<timestamp>_timeline_rail.sql`:

```sql
-- Phase 6: the journal. Dates are calendar dates in trips.timezone; times are
-- trip-local text like visited_at, for the same wall-clock reason (Phase 2).

-- Shape plus a real calendar time, the same rule as isValidTripLocal in
-- src/services/visitRecord.ts. Strict: null in, null out, so nullable columns
-- pass (without it, null and false is false and every unvisited row fails).
create function public.is_trip_local_timestamp(value text) returns boolean
language plpgsql immutable strict as $$
begin
  return value ~ '^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d$' and value::timestamp is not null;
exception when others then
  return false;
end;
$$;

create table journal_entries (
  id               text primary key default gen_random_uuid()::text,
  trip_id          text not null references trips(id) on delete cascade,
  stop_id          text references stops(id) on delete set null,
  occurred_on      date not null,
  occurred_time    text,
  duration_minutes integer,
  title            text not null,
  note             text,
  place_name       text,
  lat              double precision,
  lng              double precision,
  source           text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint journal_entries_id check (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  constraint journal_entries_date check (occurred_on between date '1900-01-01' and date '2999-12-31'),
  constraint journal_entries_time check (occurred_time ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  constraint journal_entries_duration check (duration_minutes >= 0),
  constraint journal_entries_title check (title ~ '\S'),
  constraint journal_entries_coords check ((lat is null) = (lng is null) and lat between -90 and 90 and lng between -180 and 180)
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
  path             text not null,
  display_path     text not null,
  preview_path     text,
  mime_type        text not null,
  bytes            bigint check (bytes >= 0),
  width            integer check (width > 0),
  height           integer check (height > 0),
  duration_seconds numeric check (duration_seconds >= 0),
  taken_at         text check (public.is_trip_local_timestamp(taken_at)),
  caption          text,
  lat              double precision,
  lng              double precision,
  source           text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint journal_media_id check (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  constraint journal_media_date check (taken_on between date '1900-01-01' and date '2999-12-31'),
  constraint journal_media_one_parent check (num_nonnulls(entry_id, activity_id, waypoint_id) <= 1),
  constraint journal_media_preview check ((kind = 'video') = (preview_path is not null)),
  constraint journal_media_coords check ((lat is null) = (lng is null) and lat between -90 and 90 and lng between -180 and 180),
  -- Canonical keys: one folder per media id, so two rows can never share a file.
  -- Exact prefix, then only an extension: no extra path segments.
  constraint journal_media_path check (
    left(path, length(trip_id) + length(id) + 11) = trip_id || '/' || id || '/original.'
    and substr(path, length(trip_id) + length(id) + 12) ~ '^[a-z0-9]{1,8}$'),
  constraint journal_media_display_path check (display_path = trip_id || '/' || id || '/display.jpg'),
  constraint journal_media_preview_path check (preview_path = trip_id || '/' || id || '/preview.mp4')
);

create index journal_entries_trip_id_idx on journal_entries(trip_id);
create index journal_media_trip_id_idx on journal_media(trip_id);

-- A link into another trip fails loudly. Only links that change are checked:
-- during a stop delete the set-null cascades update rows whose other links
-- still name rows deleted in the same statement, and those must pass.
-- A row's trip and a media item's files never change, so the links checked
-- here stay valid and the cached paths are the committed ones.
create function public.journal_check_same_trip() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' and (new.id is distinct from old.id or new.trip_id is distinct from old.trip_id) then
    raise exception 'id and trip_id are fixed' using errcode = '23514';
  end if;
  -- Nested: PL/pgSQL plans a whole condition, and journal_entries has no kind.
  if tg_op = 'UPDATE' and tg_table_name = 'journal_media' then
    if (new.kind, new.path, new.display_path, new.preview_path)
       is distinct from (old.kind, old.path, old.display_path, old.preview_path) then
      raise exception 'a media item''s kind and files are fixed' using errcode = '23514';
    end if;
  end if;
  if new.stop_id is not null and (tg_op = 'INSERT' or new.stop_id is distinct from old.stop_id)
     and not exists (select 1 from stops where id = new.stop_id and trip_id = new.trip_id) then
    raise exception 'stop % is not in trip %', new.stop_id, new.trip_id using errcode = '23514';
  end if;
  if tg_table_name = 'journal_media' then
    if new.entry_id is not null and (tg_op = 'INSERT' or new.entry_id is distinct from old.entry_id)
       and not exists (select 1 from journal_entries where id = new.entry_id and trip_id = new.trip_id) then
      raise exception 'entry % is not in trip %', new.entry_id, new.trip_id using errcode = '23514';
    end if;
    if new.activity_id is not null and (tg_op = 'INSERT' or new.activity_id is distinct from old.activity_id)
       and not exists (select 1 from activities a join stops s on s.id = a.stop_id where a.id = new.activity_id and s.trip_id = new.trip_id) then
      raise exception 'activity % is not in trip %', new.activity_id, new.trip_id using errcode = '23514';
    end if;
    if new.waypoint_id is not null and (tg_op = 'INSERT' or new.waypoint_id is distinct from old.waypoint_id)
       and not exists (select 1 from scenic_waypoints w join stops s on s.id = w.stop_id where w.id = new.waypoint_id and s.trip_id = new.trip_id) then
      raise exception 'waypoint % is not in trip %', new.waypoint_id, new.trip_id using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger journal_same_trip before insert or update on journal_entries
  for each row execute function public.journal_check_same_trip();
create trigger journal_same_trip before insert or update on journal_media
  for each row execute function public.journal_check_same_trip();

-- The same-trip check holds only if its targets stay in their trip. No client
-- moves a stop or an item across trips, so forbidding it costs nothing.
create function public.forbid_cross_trip_move() returns trigger
language plpgsql as $$
begin
  if tg_table_name = 'stops' then
    if new.trip_id is distinct from old.trip_id then
      raise exception 'a stop cannot move to another trip' using errcode = '23514';
    end if;
  elsif new.stop_id is distinct from old.stop_id
     and (select trip_id from stops where id = new.stop_id) is distinct from (select trip_id from stops where id = old.stop_id) then
    raise exception 'an item cannot move to another trip' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger forbid_cross_trip_move before update of trip_id on stops
  for each row execute function public.forbid_cross_trip_move();
create trigger forbid_cross_trip_move before update of stop_id on activities
  for each row execute function public.forbid_cross_trip_move();
create trigger forbid_cross_trip_move before update of stop_id on scenic_waypoints
  for each row execute function public.forbid_cross_trip_move();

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
  add constraint activities_visited_at_valid check (public.is_trip_local_timestamp(visited_at)),
  add constraint activities_visit_duration_nonneg check (visit_duration_minutes >= 0);
alter table scenic_waypoints
  add constraint scenic_waypoints_visited_at_valid check (public.is_trip_local_timestamp(visited_at)),
  add constraint scenic_waypoints_visit_duration_nonneg check (visit_duration_minutes >= 0);

-- Private bucket. The per-bucket limit can't exceed the project's global limit,
-- which is raised in the dashboard (Pro plan) before this ships.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('journal', 'journal', false, 5368709120, array['image/*', 'video/*']);

-- No update policy: uploads use x-upsert: false, and nothing rewrites a stored file.
create policy journal_select on storage.objects for select to authenticated using (bucket_id = 'journal');
create policy journal_insert on storage.objects for insert to authenticated with check (bucket_id = 'journal');
create policy journal_delete on storage.objects for delete to authenticated using (bucket_id = 'journal');
```

Notes:

- `supabase/config.toml` `[storage] file_size_limit` goes up to `"5GiB"`, so the local stack accepts the M1 video upload.
- The three storage policies are separate because Supabase evaluates `storage.objects` RLS per operation. A fresh upload needs insert, reading and signing need select, and cleanup needs select and delete. With `x-upsert: false` nothing needs update.
- Every `authenticated` principal is a family member only while hosted sign-up stays disabled. T1h confirms that before the push, because journal photos raise the stakes of the existing `authenticated_all` model.
- `public.is_trip_local_timestamp` is also callable over RPC. That's harmless, because it only answers whether a string is a valid trip-local time.
- `num_nonnulls` is a standard Postgres function (9.6+).
- The date range keeps every date in the `YYYY-MM-DD` form the rail sorts and shows. It also rejects `infinity`.
- Postgres treats a null check result as passing, so null `occurred_time`, `taken_at`, `preview_path`, `visited_at` and coordinates pass their checks.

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

It pages each table by keyset: `order('id')`, `gt('id', lastId)`, `limit(1000)`, and stops at the first empty page. A short page isn't treated as the end, because a hosted `max-rows` below 1000 would make every page short.

`src/services/supabaseService.ts` `fetchTripById` runs the trip tree read and `fetchJournalRows` in parallel. It maps both and returns `{ ...toTripData(row), journal_entries, journal_media }`. When the trip row is missing it still returns `null`. If the journal read fails, the whole fetch fails, so the query never caches a trip with a half-read journal. A page already showing cached data keeps showing it, as for any failed refetch.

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
- Events within a day: events with a time come first, in time order. Ties break visit before entry, then activity before waypoint, then by plan `order` for visits or `created_at` for entries, then by id. Without `created_at`, untimed entries would come out in random UUID order. Activities and waypoints number `order` independently, which is why kind breaks the tie before it.
- Identity: React keys and the export's event ids are `activity:<id>`, `waypoint:<id>` and `entry:<id>`, because the item tables' ids aren't unique across tables.
- Media within an event, and loose media: `taken_at` ascending with nulls last, then `created_at`, then id.
- "Nearest stop" for a date in a gap between stops means the earlier stop, not the closer one. Tests use a three-stop fixture with a real gap, separate from the two-stop fixture that shares a transfer day.

`partitionByVisit` keeps `planned` and `plannedWaypoints`, and loses `visitedGroups` together with `VisitedSection`. Its ordering comparator moves into `journalUtils` if it's reused.

## Journal Tab

The changes go into `ActivitiesPanel`, with a new `src/components/Journal/` folder and an `index.ts` barrel.

- **Tabs.** A `role="tablist"` holding Plan and Journal sits at the top of the panel, below the mobile drag handle. Arrow keys move between tabs. Each tab is at least 44px tall. The panel holds the selected tab in local state: Plan is the default, the choice survives stop changes, and it isn't persisted. Since 4.0.1 the tablist also holds To do ([design_trip-todos.md](design_trip-todos.md#ui)). The tabs are underline tabs on a light header band (`bg-white/80`, with the drag handle in the same band), not filled buttons.
- **Plan** is today's panel without `VisitedSection`. When every item is ticked, the empty message points to the Journal.
- **Journal props carry Visited's.** `JournalTab` takes everything `ActivitiesPanel` passes to `VisitedSection` today: `accommodation`, `todoByActivity`, `onEditActivity`, `onDeleteActivity`, `onEditWaypoint`, `onDeleteWaypoint` (each `undefined` offline, as now), `onItemDone`, `onSelect`, `selectedActivityId`, `trip` and `tripId`. It also takes an optional `onSelectEntry`, which T5 supplies. Visit cards in the Journal offer exactly the controls they offered in Visited, for activities and waypoints alike.
- **Journal tab label:** "Journal (n)", where n comes from `countStopEvents`. Since 4.0.1 the visible label is "Journal" plus a neutral count pill when n is above zero, and "Journal (n)" stays the accessible name. Ticking in Plan plays the existing count-tick animation on the tab and announces "Moved to Journal, n so far" through a polite live region that stays mounted. This replaces `visited-arrive`. Under reduced motion nothing animates, but the announcement still happens.
- **Rail.** One section per `JournalDay`, headed by the day (`formatVisitDay`) with "No date" last. A vertical line runs down the day, with one node per event: a filled emerald node with a check glyph for a visit, a teal ring for an entry. Shape and glyph carry the meaning, not colour alone.
  - *Visit events* reuse `ActivityListItem` and `WaypointListItem`, so untick, visit details, edit, delete and todo chips keep working (Req 5.3), with a media strip underneath.
  - *Entry events* show time and duration, the title, the note in full (as written, never truncated, per DESIGN.md), the place, "from {source}", and a media strip.
  - *Loose media* come after the events under "More from the day".
- **Media strip.** A grid of square thumbnails, three across in the 384px desktop panel, filled from the signed display copies with `loading="lazy"` and `decoding="async"`. Each thumbnail is a button with an accessible name: the caption, or "Photo 2 of Drone show over the river". Video thumbnails show a play glyph and the length as `m:ss`. A path missing from the signing result or a failed image load triggers one refresh of the shared signed-URL query, not one per thumbnail. Offline, or after that one refresh, the thumbnail shows a neutral placeholder.
- **Viewer.** A full-screen dialog steps through one event's media, or one day's loose photos. Prev and next work with arrow keys and buttons. Escape closes it, focus stays trapped inside while it's open, and focus returns to the thumbnail afterwards. It shows a photo's display copy, and for a video it plays the preview (signed on open) with `controls` and `playsinline`. A preview that fails mid-viewing, for example because the viewer stayed open past the URL's hour, is re-signed once and reloaded at the same position. The caption shows under the media. Generalising `ImageViewerModal` or adding a `MediaViewerModal` is the builder's call. Existing `ImageViewerModal` callers must keep working.
- **Map.** Tapping a visit dispatches `SELECT_ACTIVITY`, as Plan does. Tapping an entry with coordinates dispatches the new `SELECT_JOURNAL_ENTRY`, which clears `selectedActivity`. `MapContainer` then pans to the entry and renders one marker for it. A base change or an activity selection clears the entry selection. The marker follows [design_map-markers.md](design_map-markers.md): its own shape and glyph (not the white search disc, which means "addable"), with the sky-600 selected outline. In the full journal a neighbouring entry has the same marker without the outline.
- **Today.** Opening the Journal on the stop containing `useTripToday(trip.timezone)` scrolls today's heading into view. It jumps without animating under reduced motion.
- **Empty state:** shown only when the stop has no events and no loose media. An emoji and one warm line, like "Nothing here yet. Tell Hermes how the day went." There's no add button, because the app doesn't create entries.
- **Not loaded yet:** when `journal_entries` is absent from `TripData` (a cache restored from 3.2.1 that hasn't refetched), the tab shows its visits and one line saying Hermes's entries and photos will appear once the app is back online. It never shows the empty state in that case.
- **Trips with no stops** never mount the panel, so they show no journal. The Hermes contract says to capture only into trips with stops. If someone deletes a trip's last stop, its journal rows stay: the export still includes them, and they show again once a stop is added.
- **Offline:** the rail stays readable. The tidy controls are disabled and the visit controls behave as they do today.

### Signed URLs

`supabaseService.signMediaPaths(paths, expiresIn = 3600)` wraps `storage.from('journal').createSignedUrls`. The hook `useSignedMediaUrls(paths)` is a `useQuery` with these settings:

- key `mediaKeys.signed(paths)`, added to `src/lib/queryClient.ts`
- `staleTime` 50 minutes, `gcTime` 60 minutes, `refetchOnWindowFocus: false`, `refetchOnReconnect: 'always'` (a partial result can still be fresh, and paths that failed offline need a fresh try)

`main.tsx` `dehydrateOptions` gains `shouldDehydrateQuery`: the default rule, minus any `mediaKeys` query. A comment explains why invariant 3's `gcTime` floor doesn't apply to an unpersisted query. Previews are signed one at a time through the same function when the viewer opens.

## Tidy Writes

`src/services/entityRows.ts`:

- `JOURNAL_ENTRY_COLUMNS` maps `title`, `note`, `date`→`occurred_on`, `time`→`occurred_time`, `durationMinutes`→`duration_minutes`, `placeName`→`place_name`, `lat`, `lng`, `stopId`→`stop_id`. The write is dense: an absent field clears the column, matching the item editors.

`src/services/tripWrites.ts` (shared):

- `updateJournalEntry(client, id, input)`
- `updateMediaCaption(client, id, caption)`
- `moveMedia(client, id, move)`, where `move` is `{ entryId?, activityId?, waypointId?, takenOn }` with at most one parent. It writes all three parent columns (absent ones as null), `taken_on`, and `stop_id: null`, so the date rule places a day photo. The caller sets `takenOn` to the target's date, or keeps the item's date for an undated visit.
- Deletes use the existing `deleteById(client, 'journal_entries' | 'journal_media', id)`.

`src/services/supabaseService.ts` (browser only):

- Thin bindings for the functions above.
- `removeMediaFiles(paths)`: `storage.from('journal').remove` in chunks of 100. It logs on failure and never throws.
- `deleteTrip(tripId)`: before deleting the row, reads the trip's committed media rows through `fetchJournalRows`. After a successful row delete, it removes their files with `removeMediaFiles`. A file uploaded between that read and the delete is left for the sweep. `useDeleteTrip` doesn't change (Req 5.5).
- `deleteMedia(media)` deletes the row, then removes the three canonical paths. Because paths are canonical per id, the cached row's paths are the committed ones.

`src/hooks/useTripCacheMutation.ts` gains two things. Existing callers set neither, and behave as before:

- An optional `rollback?: (current: TripData, previous: TripData, vars: TVars) => TripData`. When it's set, `onError` writes `rollback(current, context.previous, vars)` instead of the whole snapshot.
- When `scope` is set, the settle invalidation is skipped while another mutation in the same scope is still pending (`queryClient.isMutating({ predicate })` counting more than this one). The last write in the scope refetches. Otherwise a refetch could land between a queued write's optimistic patch and its request, and hide the patch until that request settles.

`src/hooks/useJournalMutations.ts` composes every mutation from `useTripCacheMutation` with `networkMode: 'always'`, `scope: { id: \`journal:${tripId}\` }`, and a field-level `rollback`. For the record the write touched (the entry, or the media item, plus `entry_id` on an entry's media for a delete), it reverts each field the patch changed, but only where `current` still holds the value the patch wrote. A field a later write changed keeps its newer value. A record the patch removed is put back from `previous`. A helper `revertPatchedFields(current, previous, patched)` in `useJournalMutations.ts` does this once for all five hooks:

| Hook | Optimistic patch | `mutationFn` |
|------|------------------|--------------|
| `useUpdateJournalEntry` | Replace the entry | `updateJournalEntry` |
| `useDeleteJournalEntry` | Remove the entry, and clear `entry_id` on its media (mirrors set null) | `deleteById` |
| `useUpdateMediaCaption` | Set the caption | `updateMediaCaption` |
| `useMoveMedia` | Set the parent fields, `date`, and clear `stop_id` | `moveMedia` |
| `useDeleteMedia` | Remove the item | `deleteById`, then `removeMediaFiles` with no rollback |

Forms, on `ItemModalShell` with no native `min`/`max` (the Phase 4 reason applies):

- `JournalEntryFormModal`: title (required, trimmed), date, time, duration via `DurationInput`, note, place name with a "Clear place" control that also clears the coordinates, and stop (a select of the trip's stops, plus "No stop").
- `MediaFormModal`: caption, and "Move to", a single select grouped by day. The groups are every rail group from `buildJournalDays(trip, 'trip')`, including days outside the trip's range and the "No date" group of undated visits, plus every empty day of the range. Each dated group lists its events and "Just this day". The "No date" group lists its visits only. The item's current parent is left out.
- Deletes go through `ConfirmDialog`, with copy that says what happens. For an entry whose photos share one date: "Delete this entry? Its 4 photos stay on Thu 12 Dec." When their dates differ: "Delete this entry? Its 4 photos stay on their own days." With no photos: "Delete this entry?" For media: "Delete this photo? This can't be undone." or "Delete this video? This can't be undone."

## Hermes Capture Contract (stable)

Base and auth are the same as the [todos contract](design_trip-todos.md#hermes-api-contract-stable): every request sends `apikey: $SUPABASE_ANON_KEY` and `Authorization: Bearer $TOKEN`, using a session token for Hermes's own account. Sign in at the start of each run.

**Known deviation (2026-12-26).** Hermes's photo upload script sends files to Storage with the service-role key, which skips RLS. Its table reads and writes use the session token. The contract stays as written: the `journal_insert` policy already lets a signed-in account upload to the bucket, so the script should send `$TOKEN` and drop the key.

### What Hermes does with an input

1. Work out the trip and the day, in the trip's timezone. Capture only into a trip that has stops. A trip with no stops shows no journal in the app.
2. Read the context (below). If the thing was on the plan, **tick** it and attach its media to it. If it wasn't, **create an entry**, unless that day already has an entry with the same meaning, in which case attach to it or patch it. Photos and videos that aren't about any one event (the end-of-day highlights) are **day photos**.
3. **Give every entry and media item its id up front** (a UUID, or anything matching `^[A-Za-z0-9_-]{1,64}$`) and keep it with the capture until it's confirmed. Retries reuse the same id, never a new one, so a retry can't create a duplicate.
4. For each photo or video, upload its files, then insert its row, only after every file has uploaded. Inserts use `on_conflict=id` with `Prefer: resolution=ignore-duplicates`, so a retry of a row that already committed is a no-op success.
5. **When an insert's outcome is unknown** (a timeout or a lost response), send the same insert again, with the same id, until one attempt gets a definite answer. An empty read-back proves nothing, because the first attempt may still commit. Hermes never deletes files it uploaded. A capture it abandons is left for `pnpm sweep:journal`, which Hermes runs with `--apply` between captures, never during one.
6. Set `source` to `"Hermes"` on entries and media. Set `taken_at` from EXIF when the file has it, and otherwise leave it null. WhatsApp strips EXIF unless a file is sent as a document.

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

`remarks` is the item's single note field, and it also holds planning tips. Read it first, then append to it rather than overwrite it, using a conditional PATCH that only matches while `remarks` is still the value you read (`&remarks=eq.<old>`, or `&remarks=is.null`). `visited_at` must be a real `YYYY-MM-DD HH:mm` in trip-local time, otherwise the database rejects the write.

Send `Prefer: return=representation` and check that exactly one row comes back. A PATCH that matches nothing still returns 200 with an empty array: the id is wrong, someone changed `remarks` first, or an earlier attempt already applied. Re-read the item. If `remarks` already contains the text you're appending, and `is_done` and `visited_at` hold your values, the tick is done. Otherwise build the append from the fresh value and try again.

```bash
curl -s -X PATCH "$SUPABASE_URL/rest/v1/activities?id=eq.<activity>&remarks=eq.<url-encoded existing remarks>" \
  -H "apikey: $SUPABASE_ANON_KEY" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -H "Prefer: return=representation" \
  -d '{"is_done":true,"visited_at":"2026-12-12 09:40","visit_duration_minutes":90,"remarks":"<existing>\n\nThe train really does go through the building."}'
```

Use `scenic_waypoints` the same way. Unticking sets `is_done: false` and `visited_at: null` together. Instead of PATCHing, Hermes can tick through the agent endpoint ("mark Liziba done, we got there at 9:40"), which applies Phase 4's stamp rule and not-done guard.

### Create an entry

Send the same keys in every object, using `null` for blank optional fields. A batch is atomic.

```bash
curl -s "$SUPABASE_URL/rest/v1/journal_entries?on_conflict=id" \
  -H "apikey: $SUPABASE_ANON_KEY" -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -H "Prefer: resolution=ignore-duplicates,return=minimal" \
  -d '[{"id":"<entry>","trip_id":"<trip>","stop_id":"<chongqing>","occurred_on":"2026-12-12","occurred_time":"13:10","duration_minutes":null,"title":"Noodle stall near the stairs","note":"Not on the plan. Best xiaomian of the trip so far.","place_name":"Jiefangbei","lat":29.5580,"lng":106.5770,"source":"Hermes"}]'
```

The entry's media rows carry the same `<entry>` id as `entry_id`.

### Upload files

For files up to 6 MB, use a standard upload:

```bash
curl -s -X POST "$SUPABASE_URL/storage/v1/object/journal/<trip>/<media>/display.jpg" \
  -H "apikey: $SUPABASE_ANON_KEY" -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: image/jpeg" -H "x-upsert: false" --data-binary @display.jpg
```

Anything larger goes through resumable (TUS) upload. Use a TUS client (`tuspy`, `tus-js-client`) against `https://<project-ref>.storage.supabase.co/storage/v1/upload/resumable`. Supabase recommends the direct storage hostname for large files. On the local stack the endpoint is `http://127.0.0.1:54321/storage/v1/upload/resumable`.

- Send `authorization: Bearer $TOKEN` and `x-upsert: false` as headers.
- Set `chunkSize` to exactly 6 MiB (Supabase requires it).
- Set metadata `bucketName=journal`, `objectName=<trip>/<media>/original.mov` and `contentType=video/quicktime`.
- Store the upload URL the server returns next to the capture, so a later run can resume instead of starting again.
- When the token expires mid-upload, sign in again and resume with the new token.
- When the server no longer knows the upload URL, start a new upload to the same object path.

**Replaying an upload.** A standard upload or a new TUS upload to a path that already holds an object fails with a 4xx (`x-upsert: false`), which happens when an earlier attempt finished but its response was lost. Then `HEAD` the object (`/storage/v1/object/info/journal/<path>`, or `/storage/v1/object/authenticated/journal/<path>` with `-I`) and compare its size with the local file. If they match, the file is done: move on. If they differ and the item's row doesn't exist yet, delete that object and upload again. Nothing references it while the row is absent.

### Insert media rows

Insert only after every file for the item has uploaded.

```bash
curl -s "$SUPABASE_URL/rest/v1/journal_media?on_conflict=id" \
  -H "apikey: $SUPABASE_ANON_KEY" -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -H "Prefer: resolution=ignore-duplicates,return=minimal" \
  -d '[{"id":"<media>","trip_id":"<trip>","taken_on":"2026-12-12","entry_id":null,"activity_id":"<liziba>","waypoint_id":null,"stop_id":null,"kind":"video","path":"<trip>/<media>/original.mov","display_path":"<trip>/<media>/display.jpg","preview_path":"<trip>/<media>/preview.mp4","mime_type":"video/quicktime","bytes":187654321,"width":3840,"height":2160,"duration_seconds":24.3,"taken_at":"2026-12-12 09:52","caption":"Train through the building","lat":null,"lng":null,"source":"Hermes"}]'
```

A day photo sets all three parent ids to null. Setting `stop_id` pins it to one stop on a transfer day.

### Errors

The database rejects all of these with HTTP 400 or 409 and Postgres's message in `message`: a blank title, a malformed or impossible time or `visited_at`, a date outside 1900-2999, more than one parent, a link to a stop, entry, activity or waypoint in another trip, a video without a preview (or a photo with one), a path that isn't the canonical one for its id, any change to a row's `id` or `trip_id` or to a media item's `kind` or paths, an id with characters outside `A-Z a-z 0-9 _ -`, a single coordinate, and an unknown `trip_id`. Storage rejects a file over the bucket limit, a MIME type outside `image/*` and `video/*`, and an upload to an existing path (`x-upsert: false`), each with a 4xx.

## Export Asset Pack

`scripts/export-journal.ts`, run with `pnpm export:journal <tripId> [outDir]` (`"export:journal": "tsx scripts/export-journal.ts"`). The default `outDir` is `./local/exports/<tripId>`, a path git already ignores.

- **Auth:** `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from `.env.local`, plus `WANDERLOG_EMAIL` and `WANDERLOG_PASSWORD` for the password grant. RLS stays the gate. The Hermes account works as well.
- **Read:** the trip tree through `TRIP_SELECT` and `toTripData`, and the journal through `fetchJournalRows`. Then `buildJournalDays(trip, 'trip')`.
- **Download:** each original goes to `media/<date>/<media_id>.<ext>`. The resolved path must stay inside `outDir`; the DB already limits ids and extensions, and the script asserts it anyway. The script fetches a signed URL and streams the body to `<file>.part`, never buffering a whole video in memory, with 4 downloads at a time. It promotes `.part` to the final name only when the byte count matches the response's `Content-Length` (and `bytes`, when the row has it).
- **Reuse:** `export-state.json` in `outDir` names the Supabase URL, the bucket and the trip, and records for each file its object key, the object's ETag and size from the download response, and the SHA-256 of the bytes written. The script rewrites it (temp file and rename) after every completed file, so an interrupted run keeps what it finished. A later run sends a `HEAD` to the signed URL and skips a file only when the object key, ETag and size still match and the file on disk hashes to the recorded SHA-256. Anything else is downloaded again. The script refuses an `outDir` whose state file or manifest names another project, bucket or trip.
- **Write:** `manifest.json` last, through a temporary file and a rename, and only after every file has been verified. A run with failures lists them, exits 1, and leaves no new manifest. Display copies and previews are left out (Req 7.3).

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
          "id": "activity:...",
          "stop_ids": ["..."],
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

A `MediaRef` holds `id`, `kind`, `file` (relative path in the pack), `mime_type`, `bytes`, `taken_at`, `caption`, `lat`, `lng`, `width`, `height`, `duration_seconds` and `stop_ids`. Every event also carries `stop_ids`: the stops whose journal shows it under the rail's membership rule (one stop for a visit or a pinned item, two for an unlinked item on a transfer day). Event ids carry their kind (`activity:…`, `waypoint:…`, `entry:…`). `color` is the Tailwind palette name taken from `getStopColor(index).base`. `stopPalette.ts` uses no `@/` imports, so the script can import it. The order of `days`, `events` and media is the rail order. Manifest assembly is a pure function `buildManifest(trip, days, generatedAt)` in `src/utils/journalManifest.ts`, tested on its own.

`TRIP_SELECT` embeds stops, activities and waypoints, and the 1000-row cap applies per parent. A stop with more than 1000 activities isn't a real case, so the export reads the tree in one request, as the app does.

### Sweep

`scripts/sweep-journal-files.ts`, run with `pnpm sweep:journal [--apply]`, signs in the same way as the export.

- **Inventory.** It lists the bucket's trip folders, each trip folder's media folders, and each media folder's files, paging every `list` call (`limit` 1000, `offset`) until a short page. It reads every trip id and every media id over REST with keyset paging. If any read fails, it stops and deletes nothing.
- **Candidates.** A media folder whose id has no row, or a trip folder whose trip doesn't exist. A folder is a candidate only when its newest file is more than 24 hours old. Folder entries carry no timestamp, so age comes from the files.
- **Delete.** Without `--apply` it only reports. With `--apply`, it re-reads each candidate's row by id just before removing its files, and skips the folder if a row has appeared.
- **Who runs it.** `--apply` runs only from Hermes's pipeline between captures, or by hand while Hermes is stopped. Hermes is the only writer of new media, so this keeps a destructive sweep from overlapping a capture.

## Error Handling

| Failure | Surface |
|---------|---------|
| Tidy write fails online | The `rollback` restores only the touched entry or media item, plus the retry toast from `useTripCacheMutation` |
| Tidy write offline | Controls disabled. A write that starts anyway fails fast and rolls back, and is never queued |
| File removal fails after a row delete, a tab closes mid-delete, or a row is deleted over REST | Logged, nothing rolled back. `pnpm sweep:journal --apply` removes the files later |
| Signed URL missing from the result, expired, or failed to load | One shared refresh of the signed-URL query, then a placeholder |
| Journal read fails | `fetchTripById` throws. With no cached trip the page shows its existing error state; with one, it keeps showing the cached trip |
| Journal never loaded (cache from 3.2.1, offline) | The tab shows visits and the "appears once you're back online" line, never the empty state |
| Media parent missing or unticked | The item shows as a day photo |
| Hermes writes a malformed or cross-trip row | 4xx with Postgres's message, and nothing written |
| Hermes insert outcome unknown | Hermes resends the same insert until it gets a definite answer, and never deletes its uploaded files |
| Export download fails or doesn't verify | Listed at exit with code 1, no new manifest. A re-run fetches only what isn't verified |
| Sweep can't read the whole bucket or every row | Stops before deleting anything, exit 1 |
| Journal read fails while a trip is cached | The query goes to `error` but keeps its data, and `shouldPersistQuery` still persists it, so an offline restart keeps the trip |

## Testing

- **`journalUtils`:** fixture tables drive every case:
  - a two-stop fixture sharing a transfer day: the transfer day appears under both stops
  - a separate three-stop fixture with a real gap between stops: items before the first stop, after the last, and in the gap (earlier stop)
  - a stop-linked entry appearing under its stop only
  - timed events before untimed ones, and untimed entries ordered by `created_at`
  - a visit and an entry at the same minute
  - an activity and a waypoint with the same `order` on the same day
  - kind-prefixed identities that don't collide when an activity and a waypoint share an id
  - the undated group
  - media falling back to loose when its parent is missing, unticked, or in another trip
  - media ordering with null `taken_at`
  - trip scope listing everything exactly once
  - `countStopEvents`
- **`journalRead`:** a fake client serving 1000 + 3 rows pages by keyset, stops on the empty page, and returns 1003. A fake capped at 500 rows per page still returns everything. An empty trip makes one call per table.
- **Mappers:** null handling in `toJournalEntry` and `toJournalMedia`, and the agent's `toTripData` output unchanged.
- **`entityRows` and `tripWrites`:** column mapping, a dense entry update clearing columns, and `moveMedia` writing all three parents plus `taken_on` and `stop_id`.
- **`useTripCacheMutation`:** without `rollback`, behaviour is unchanged. With it, a failed write that overlaps a later write (or a visit tick) leaves the later change in the cache. With a `scope`, the first of two queued writes doesn't invalidate on settle, and the second does.
- **`useJournalMutations`:**
  - optimistic patches, and rollback limited to the touched record, with retry
  - deleting an entry detaches its media in the cache
  - deleting media calls `removeMediaFiles`, and a removal failure doesn't roll back
  - offline fail-fast leaves no paused mutation
  - two writes in one scope run in order, and the first failing doesn't erase the second, including a caption edit failing after a move of the same media item
  - a disconnect while one write is in flight: the waiting write runs after it, fails, rolls back, and no paused mutation is left
- **`supabaseService.deleteTrip`:** reads committed media rows before the delete, removes their files after, and removes nothing when the delete fails.
- **Signed URLs:** a path missing from a partial `createSignedUrls` result triggers one refresh shared by every thumbnail in the request; reconnecting refetches even when the result is still fresh; a preview that fails after the viewer opens is re-signed once.
- **Persistence:**
  - a `mediaKeys` query isn't dehydrated, while the trip detail query still is, including in `error` state with data after a failed journal page
  - upgrade replay: a persisted client in 3.2.1's shape (buster `phase5-v1`, a trip with no journal arrays, two paused visit writes) restores offline, shows the "not loaded yet" line, and on reconnect replays both writes in order, extending `visitQueueDurability.test.ts`
- **Components:**
  - tablist keyboard navigation and accessible names
  - the count bump and the live region on tick
  - Visited gone from Plan
  - visit cards in the Journal keep edit, delete and untick for both activities and waypoints, and todo chips for linked activities (waypoints have none today), and hide edit and delete offline
  - the rail order and day headings
  - "from Hermes"
  - thumbnail accessible names, and the placeholder offline
  - the viewer's prev and next, Escape, focus return, and a video using its preview
  - scroll to today
  - the empty state only with no events and no loose media; loose media alone renders the rail
  - the "not loaded yet" line when `journal_entries` is absent
  - the entry form (blank title, clearing the place)
  - the move select's groups: out-of-range days and "No date" included, current parent excluded
  - delete confirmations, including the "own days" copy for photos on several dates
  - tapping an entry with coordinates dispatching `SELECT_JOURNAL_ENTRY`
- **Export:** `buildManifest` over the fixture trip (item-level `stop_ids`, kind-prefixed ids, rail order); the path-inside-`outDir` assertion; reuse rejected when the hash, ETag, size, key, project or trip doesn't match, including a same-size local edit; `.part` never promoted on a short body.
- **Sweep:** given a bucket listing and the row ids, it selects folders with no row whose newest file is over 24 hours old, skips a folder with one fresh file among old ones, and selects nothing when any read is incomplete.
- **Agent regression:** every existing `api/` test passes untouched, and `TRIP_SELECT`, `TRIP_SUMMARY_SELECT` and `api/` are byte-identical to `main`.

## Verification Gates

**M1 (local stack, T1).** Run `supabase start` and `supabase db reset`, then use a throwaway script that creates two users and signs in with the password grant. Seed a trip running from today `T-2` to `T+5` in `Asia/Shanghai`, with two stops sharing a transfer day and an activity and a waypoint under each. Check:

- A photo goes up through standard upload and a video over 50 MB through resumable upload, interrupted after the first chunk and resumed from the stored upload URL. Their rows insert, one attached to the activity and one as a day photo.
- An entry with coordinates inserts. PATCHing the activity and the waypoint to done with a `visited_at` succeeds.
- Retrying an insert with the same id and `resolution=ignore-duplicates` succeeds and leaves one row.
- Re-uploading a finished file fails with a 4xx, and the object's info then shows the expected size (the upload replay rule).
- Each of these is rejected: a malformed `visited_at`, an impossible one (`2026-02-30 09:40`) on both item tables, an impossible `taken_at`, an `infinity` date and one in year 10000, a negative visit duration, a video without a preview, two parents, a non-canonical path (including an extra path segment), a path under another trip's folder, a link to another trip's activity, entry or stop, a change to a row's `trip_id` or a media item's path, moving an activity to another trip's stop or a stop to another trip, a single coordinate, and a whitespace-only title. Moving an activity to another stop in the same trip still works.
- With media attached to the entry, deleting the entry leaves that media with `entry_id` null. Deleting the activity leaves its media with `activity_id` null. Deleting a stop cascades its activities and leaves their media as day photos.
- Without a token, both tables return an error or no rows, an unsigned download of a known path fails, and the signing endpoint refuses.
- The second user can read, caption, move and delete media the first user uploaded.
- The bucket's `file_size_limit` reads back as 5368709120.
- A separate paging fixture: 1,003 media rows inserted in bulk, all returned by a keyset-paged REST read. T2's unit test covers `fetchJournalRows` itself.
- A retained fixture trip, kept after the gate for T7 and T9: real JPEG display copies and H.264 previews made with ffmpeg, entries, ticks, loose photos, a transfer day and an undated visit.

**M2 and M3 (browser, local stack, T9).** At 375×812 and 1440×900, check:

- the rail order and the transfer day under both stops
- thumbnails and the viewer, including video preview playback
- the tick bump on the Journal tab, and visit edit, delete and untick from the Journal
- tapping the rail: a visit selects its marker, an entry pans to its marker
- the viewer: Escape closes it, and focus returns to the thumbnail after an edit opened from it
- offline on an already loaded app: text plus placeholders, with tidy controls disabled
- upgrade replay: serve the `main` build (3.2.1) with `vite preview` on a fixed port, sign in, then block the Supabase origin in DevTools and tick twice. Stop it and serve the branch build on the same port, reload with Supabase still blocked (the shell loads, the backend doesn't), and check the trip and "not loaded yet" line show. Unblock and see both ticks land in order
- a failed journal refetch: block only `/rest/v1/journal_media*`, refocus after five minutes or force a refetch, then reload with Supabase blocked, and the trip still shows
- each tidy write, plus one forced request failure per write type (DevTools request blocking) rolling back only that change, including a caption save failing after a move of the same photo
- a deleted trip's files gone from the bucket

**Release.** In this order:

1. The owner confirms the project is on Pro and raises the global file size limit to at least 5 GiB (5368709120 bytes, the bucket's own limit). In Auth settings, "Allow new users to sign up" is off for the whole project (that covers Google sign-in too) and anonymous sign-ins are off. The user list holds only family accounts and Hermes. The owner then approves the migration. A scripted check confirms it: a `signUp` with a new email and a `signInAnonymously` against the hosted project are both refused.
2. Run a pre-check on the hosted database, which must return zero rows. In one SQL editor session, create the migration's function as `pg_temp.is_trip_local_timestamp` (same body, session-scoped, so the migration's own `create function` still succeeds), then run `select id, visited_at from activities where not pg_temp.is_trip_local_timestamp(visited_at) or visit_duration_minutes < 0`, and the same for `scenic_waypoints`.
3. `supabase db push`. The migration is additive, so the deployed 3.2.1 client keeps working. **Do this before the trip starts, even if the app isn't finished.**
4. As Hermes on production, run the M1 upload, insert and tick checks on a disposable trip, then delete the trip. Its rows cascade with it. Remove its files by their exact keys with storage `remove` (the sweep would skip them for 24 hours).
5. Only then open a PR or merge to `main`. A PR builds a preview against the hosted database, every push to `main` runs the production deploy, and `fetchTripById` reads the journal tables, so either fails against a schema without them. Until step 3 is done, the branch isn't pushed to GitHub.

**Deploy policy (owner's call).** The app ships as soon as it's ready: the target is before the trip, but a mid-trip deploy is fine. M1-M4 build on `feat/timeline-rail` and reach `main` together as one 4.0.0 release, including the export and sweep scripts, and only after the browser gate passes and the owner approves the merge. Visited never disappears from production before the tidy controls exist. Because the buster isn't bumped, a mid-trip deploy keeps queued offline ticks.

## Amendments to Earlier Docs

Applied in M4:

1. [design_visit-records.md](design_visit-records.md): the Visited section and `partitionByVisit`'s `visitedGroups` are replaced by the Journal tab. The visit form, the stamp rule and the offline visit queue are unchanged.
2. [DESIGN.md](../../DESIGN.md): the Visit Records component section points to the Journal. Add a Journal section covering the tabs, rail nodes, media strip, viewer, journal marker, and the "from Hermes" label.
3. [PRODUCT.md](../../PRODUCT.md) Capabilities: visited items move to the Journal tab, and add a line on the journal and Hermes capture.
4. [CLAUDE.md](../../CLAUDE.md): the `AppStateContext` field list gains `selectedJournalEntry`. The Data Model gains the journal tables and bucket. Add Phase 6 and `timeline-rail` to the spec topics list.
5. [docs/architecture/architecture.md](../architecture/architecture.md): the data diagram gains both tables and the `journal` bucket, and the system context gains Hermes's storage uploads.
6. [docs/specs/index.md](index.md): add the Phase 6 rows.

## Left to the Builder

- How components split inside `src/components/Journal/`, and whether the viewer extends `ImageViewerModal`.
- Exact copy within PRODUCT.md's voice, plus the icons, the journal marker glyph, and rail node sizes, all within DESIGN.md.
- How the tablist fits the panel's existing collapse and height states.
- Test file layout.

## Changelog

- 2026-12-04: Initial design (brainstormed and approved): Hermes-only capture, view-and-tidy app, Pro storage with originals plus Hermes-made display copies, a Journal tab in the activities panel replacing Visited, ticks staying on items with new entry and media tables, an export asset pack.
- 2026-12-04: Spec review round 1 (deep_reasoner): same-trip trigger and canonical per-id file paths; calendar-valid visit and `taken_at` checks plus finite dates; keyset paging ending on an empty page; idempotent Hermes capture with read-back before cleanup and a conditional `remarks` PATCH; `pnpm sweep:journal` for orphaned files; targeted tidy rollback; never-loaded versus empty; Visited's props carried into the Journal; move targets from every rail group; verified, reusable export downloads with item-level `stop_ids`; one 4.0.0 release including the export; expanded M1 and browser gates.
- 2026-12-04: T1 local gate: `is_trip_local_timestamp` declared `strict`. Without it, a null `visited_at` gave `null and false`, which is false, so every unvisited activity failed the new check. The hosted pre-check uses a `pg_temp` copy of the function.
- 2026-12-04: Spec review round 2 (deep_reasoner, at the round cap, every finding accepted): Hermes resends uncertain inserts and never deletes its own uploads, plus upload and `remarks` replay rules; the sweep pages its inventory, ages whole folders, re-checks rows before deleting, and runs `--apply` only between captures; exact path check, fixed `id`/`trip_id`/paths, and no stop or item moving across trips; dates bounded to 1900-2999; field-level tidy rollback and no mid-scope refetch; offline admission stated; trip detail persisted in `error` state with data; signed URLs refetch on every reconnect; export reuse checks a SHA-256 and the source; hosted Auth gate covers project-wide signup and anonymous sign-ins; no PR before the hosted migration; a retained playable fixture.
- 2026-12-05: 4.0.1 restyled the panel tabs as underline tabs on a light band and added To do as a third tab. The Journal count became a pill with the same accessible name. Journal and To do always use the full-height desktop panel, so a long list scrolls inside it. The search and download footer shows on Plan only.
- 2026-12-26: 4.2.0 draws the neighbours of the entry being read in the full journal. The Journal tab still shows one entry marker.
- 2026-12-26: The Hermes contract no longer names the password grant, and records that Hermes's photo upload uses the service-role key.

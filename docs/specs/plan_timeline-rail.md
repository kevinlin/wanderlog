# Wanderlog Phase 6 - Implementation Plan

> **For agentic workers:** this plan is executed through agent-handoff (driver plus delegated workers). Each task's **Interfaces** block is the contract with its neighbours. Steps use checkboxes for tracking.

**Goal:** Build the Timeline Rail: a Journal tab, replacing Visited, that shows each stop's days with ticks, Hermes entries, and photos and videos from Supabase Storage. Add tidy edits in the app, the Hermes capture contract, and an export asset pack.

**Architecture:** Ticks stay on activities and waypoints. Two new tables (`journal_entries`, `journal_media`) and a private `journal` bucket hold everything else. Journal rows are read in pages and merged into the cached `TripData`, so every write stays on `useTripCacheMutation`. A single pure rule, `buildJournalDays`, orders the rail for both the tab and the export.

**Tech Stack:** React 19, TypeScript, Vite, TanStack Query 5, Supabase (Postgres, RLS, Storage), Tailwind 4, Vitest, `tsx` for scripts.

**Spec:** [requirements_timeline-rail.md](requirements_timeline-rail.md) and [design_timeline-rail.md](design_timeline-rail.md). Work happens on branch `feat/timeline-rail`. Handoff state lives in `.handoff/goal.md` (gitignored).

## Global Constraints

- The CLAUDE.md invariants hold. `TRIP_SELECT`, `TRIP_SUMMARY_SELECT`, `TRIP_DETAIL_SELECT` and `TRIP_LIBRARY_SELECT` stay byte-identical. Nothing under `api/` changes, and every `api/` test passes untouched.
- Modules reachable from `api/` or `scripts/` follow invariant 5: value imports are relative with a `.js` extension, and `@/` imports are type-only. The new modules under this rule are `journalRead.ts`, `journalUtils.ts`, `journalManifest.ts`, plus the edited `supabaseMappers.ts`, `entityRows.ts` and `tripWrites.ts`. `.claude/hooks/check-shared-esm.sh` enforces the rule on edit, and T9 checks it directly, because Vitest resolves `@/` and `tsc -b` doesn't cover `scripts/`.
- The persist buster stays `phase5-v1`. Every reader and every optimistic patch treats a missing `journal_entries` or `journal_media` as `[]`.
- Tidy writes use `networkMode: 'always'` and `scope: { id: \`journal:${tripId}\` }`. They are never persisted or queued.
- Signed URLs use the `journal` bucket and expire after 3,600 s. `mediaKeys` queries are never dehydrated.
- The rail never loads an original. Photos use `display_path`, and videos play `preview_path`.
- UI: colours come from DESIGN.md tokens with no ad-hoc hex. Touch targets are at least 44px. Every animation has a `prefers-reduced-motion` path. Meaning never rests on colour alone. Copy speaks in PRODUCT.md's voice, with sentence-case labels.
- Run `pnpm test:run`, `pnpm build` and `pnpm lint` before every commit. Husky runs the full suite.

## Review Focus

These are the conditions the spec implies but the obvious tests skip, most likely first. Each one has a test in the task that owns it.

1. **A display copy that fails to load or never got a URL** (an expired URL after the laptop sleeps for an hour, a file Hermes never uploaded, a partial signing result). Expected: one refresh of the signed-URL query shared by the whole strip, then a neutral placeholder. It must never show a broken-image icon, and it must never retry in a loop. Owned by T4.
2. **A restored cache from 3.2.1, with no journal arrays.** Expected: the Journal tab shows its visits and the "not loaded yet" line (never the empty state), Plan works, a tidy patch over `?? []` doesn't throw, and queued offline ticks replay on reconnect. Owned by T2 (rail rule, replay), T3 (patches) and T4 (copy).
3. **A trip timezone that differs from the device's** (a Shanghai trip on a Zurich laptop at 23:30 Zurich time). Expected: "today", scroll-to-today and day membership all use trip-local dates, and nothing parses a date string into device-local time for grouping. Owned by T2 (rule) and T4 (scroll).
4. **A move whose target disappeared**, because Hermes or another family member deleted the entry in the meantime. Expected: the FK error rolls the move back and shows the retry toast, and the photo stays where it was. Owned by T3.
5. **A video stepped past or closed while playing.** Expected: playback stops. The next item never plays the previous audio, and nothing autoplays with sound. Owned by T4.

## Milestone Tracker

| Milestone | Tasks | Status | Gate |
|-----------|-------|--------|------|
| M0 - Spec review | T0 | Not started | deep_reasoner findings resolved in the design |
| M1 - Data, storage, contract | T1, T1h, T2, T3 | Not started | Design M1 gate on the local stack. **T1h (hosted migration) before 11 Dec 2026** |
| M2 - Journal tab | T4, T5 | Not started | Browser gate (design M2/M3) at 375×812 and 1440×900 |
| M3 - Tidying | T6 | Not started | Same browser gate, plus forced-failure rollbacks |
| M4 - Export and release | T7, T8, T9 | Not started | Export of the seeded trip matches the rail and recovers from interruption. Invariant audit clean. One 4.0.0 merge with the owner's go-ahead |

T2 depends on T1's schema. T3 and T4 depend on T2; they touch different files, so they can run side by side. T5 depends on T4. T6 depends on T3 and T4. T7 depends on T2. T1h needs only T1 and the owner's go-ahead.

## Tasks

### T0 - Spec review (deep_reasoner)

The reviewer reads both spec docs and this plan against the code and reports blocking issues: invariants, persistence and cache semantics, SQL, storage RLS, the Hermes contract and the ordering rule. The driver folds accepted findings into the design (adding a Changelog line) and the plan before T1 is committed.

- [ ] Dispatch the review, then record each finding in `.handoff/goal.md` as accepted (doc edited), declined (one line why) or deferred.
- [ ] Re-review until no finding is blocking (sign-off: the reviewer reports zero `blocking` items, or the driver records an arbitration). At most 2 rounds.
- [ ] Commit the doc changes: `specs: Revise Timeline Rail after spec review`.

### T1 - Migration and local-stack gate (driver)

**Files:**
- Create: `supabase/migrations/20261205120000_timeline_rail.sql`, with the design's Data Model SQL verbatim.
- Modify: `supabase/config.toml`, setting `[storage] file_size_limit = "5GiB"`.
- Modify: `.claude/hooks/check-shared-esm.sh`, adding `src/services/journalRead.ts`, `src/utils/journalUtils.ts`, `src/utils/journalManifest.ts` and `src/utils/stopPalette.ts` to the shared set, since `scripts/` imports them under `tsx`.

**Produces:** the schema, the `journal` bucket and the storage policies. T2, T3 and T1h depend on them.

- [ ] Write the migration. Then run `supabase start` and `supabase db reset`. Expected: both finish with no SQL errors. (Rancher Desktop and `DOCKER_HOST` are described in the local-dev memory.)
- [ ] Run the design's M1 gate from a throwaway script in the scratchpad, never committed. The script uses `supabase-js` and `fetch`, creates two users through the auth admin API, and asserts every expected result itself:
  - a photo uploaded with standard upload, and a video over 50 MB with TUS, interrupted after the first 6 MiB chunk and resumed from the stored upload URL (TUS `HEAD` for the offset, then `PATCH`), plus their rows
  - an entry with coordinates, and an activity and a waypoint PATCHed to done with `visited_at`
  - a repeated insert with the same id and `resolution=ignore-duplicates` returns success and leaves one row
  - re-uploading a finished file returns a 4xx, and the object's info then reports the expected size
  - every rejection in the design's M1 list, including `2026-02-30 09:40` on both item tables and on `taken_at`, an `infinity` date and a year-10000 date, a path with an extra segment, links to another trip's stop, entry and activity, a `trip_id` or path change, and moving an activity or a stop across trips; moving an activity between stops of one trip still succeeds
  - with media attached to the entry, deleting the entry leaves it with `entry_id` null; deleting the activity leaves its media with `activity_id` null; deleting a stop leaves its activities' media as day photos
  - no token: no rows, an unsigned download fails, and `createSignedUrl` is refused
  - the second user reads, captions, moves and deletes media the first user uploaded
  - `storage.buckets.file_size_limit` for `journal` reads 5368709120
  - a separate trip with 1,003 media rows inserted in bulk, read back in full by a keyset-paged REST loop (`order=id`, `id=gt.<last>`, ending on an empty page)
- [ ] Seed the retained fixture trip from a second scratchpad script and keep it: two stops sharing a transfer day around today, ticks with `visited_at`, an undated tick, entries (one stop-linked, one with coordinates), real display JPEGs and H.264 previews made with `ffmpeg` (`testsrc`), photos on an entry, on a visit and loose. Record its trip id in `.handoff/goal.md` for T7 and T9.
- [ ] Commit: `feat(db): Add journal tables, visit checks and journal bucket`.

### T1h - Hosted migration (driver, owner go-ahead, before 11 Dec)

These are steps 1-4 of the design's release order.

- [ ] Ask the owner to confirm the Pro plan, a global file size limit of at least 5 GiB (5368709120 bytes), project-wide "Allow new users to sign up" off and anonymous sign-ins off, and a user list of only family accounts and Hermes, and to approve the push. Then confirm by script that `signUp` with a new email and `signInAnonymously` against the hosted project are both refused.
- [ ] Run the design's pre-check queries on the hosted database. Expected: 0 rows.
- [ ] Run `supabase db push`. Then, as Hermes on production, create a disposable trip, run the upload, insert and tick checks against it, delete it, and remove its files by their exact keys with storage `remove`.
- [ ] Until this task is done, don't push the branch or open a PR: a preview build reads the hosted database.
- [ ] Record the result in this plan's Changelog. Don't deploy the app here.

### T2 - Read path and rail rule (fast_worker)

**Files:**
- Modify: `src/types/trip.ts`, `src/services/supabaseMappers.ts`, `src/services/supabaseService.ts`, `src/lib/queryClient.ts`, `src/main.tsx`.
- Create: `src/services/journalRead.ts`, `src/utils/journalUtils.ts`, `src/hooks/useSignedMediaUrls.ts`.
- Test: `src/services/__tests__/journalRead.test.ts`, `src/services/__tests__/supabaseMappers.test.ts`, `src/services/__tests__/supabaseService.test.ts`, `src/utils/__tests__/journalUtils.test.ts`, `src/hooks/__tests__/useSignedMediaUrls.test.tsx`, `src/lib/__tests__/queryClient.test.ts`, `src/lib/__tests__/visitQueueDurability.test.ts` (extend).

**Interfaces (produces):**
- `JournalEntry` and `JournalMedia`, exactly as in the design's Domain Types. `TripData` gains `journal_entries?: JournalEntry[]` and `journal_media?: JournalMedia[]`.
- `JournalEntryRow`, `JournalMediaRow` (snake_case, one field per SQL column), `toJournalEntry(row: JournalEntryRow): JournalEntry`, `toJournalMedia(row: JournalMediaRow): JournalMedia`, all in `supabaseMappers.ts`. The mapping is `occurred_on`→`date`, `occurred_time`→`time`, `taken_on`→`date`, `id`→`entry_id`/`media_id`, and `place_name`/`lat`/`lng`→`place` (`place` absent when all three are null).
- `fetchJournalRows(client: SupabaseClient, tripId: string): Promise<{ entries: JournalEntryRow[]; media: JournalMediaRow[] }>` and `JOURNAL_PAGE_SIZE = 1000`, in `journalRead.ts`. Keyset paging per table: `.order('id').gt('id', last).limit(JOURNAL_PAGE_SIZE)`, the first page without `gt`, stopping at the first empty page.
- `fetchTripById(tripId)`: same signature. It runs the tree read and `fetchJournalRows` in parallel and returns `{ ...toTripData(row), journal_entries, journal_media }`, or `null` for a missing trip. A journal read error rejects the whole call.
- `signMediaPaths(paths: string[], expiresIn = 3600): Promise<Record<string, string>>` in `supabaseService.ts`. It maps each path to its signed URL and leaves out paths that failed.
- `mediaKeys = { all: ['media-urls'] as const, signed: (paths: string[]) => ['media-urls', ...paths] as const }` and `shouldPersistQuery(query: Query): boolean`, in `queryClient.ts`. `main.tsx` passes the latter as `dehydrateOptions.shouldDehydrateQuery`. It returns false for any `mediaKeys` query; otherwise true for `success`, and also true for `error` when `query.state.data` is defined (a trip whose journal refetch failed keeps its last good data in the next snapshot).
- `useSignedMediaUrls(paths: string[]): { urls: Record<string, string>; reportFailure: () => void; exhausted: boolean }`, with `staleTime` 50 min, `gcTime` 60 min, `refetchOnWindowFocus: false`, `refetchOnReconnect: 'always'`, and `enabled: paths.length > 0`. `reportFailure` refetches at most once per key until a refetch it didn't trigger (reconnect, new paths) succeeds; calls while that refresh is in flight are ignored. `exhausted` is true once the one refresh has run, and callers then show placeholders for paths still missing or failing.
- `RailEvent`, `JournalDay`, `buildJournalDays(trip: TripData, scope: { stopId: string } | 'trip'): JournalDay[]` and `countStopEvents(trip: TripData, stopId: string): number`, in `journalUtils.ts`, with the types and rules from the design's Rail Assembly, including `eventKey(event: RailEvent): string` returning `activity:<id>`, `waypoint:<id>` or `entry:<id>`.
- `partitionByVisit` is untouched here. T4 removes `visitedGroups` together with `VisitedSection`.
- `journalUtils.ts` value-imports only from the invariant-5 set (`../types/*`, `./stopPalette.js`, `../services/*` shared modules), because `scripts/` loads it under `tsx`. A helper it needs from `tripUtils` (such as `compareVisited`) moves into `journalUtils`, and `tripUtils` imports it back.

Steps:

- [ ] **Failing tests first.**
  - `journalUtils.test.ts` uses two fixtures: a two-stop trip sharing 2026-12-15, and a three-stop trip with a gap (stop B ends 2026-12-14, stop C starts 2026-12-17). It asserts:
    - an unlinked entry on 2026-12-15 appears under both stops of the first fixture
    - a stop-linked entry on 2026-12-15 appears under its stop only
    - in the gap fixture, an entry on 2026-12-15 goes to stop B; one before the first stop goes to the first stop; one after the last stop goes to the last stop
    - within a day: timed before untimed; a visit before an entry at the same minute; an activity before a waypoint with the same `order` and time; untimed entries in `created_at` order
    - an activity and a waypoint sharing the id `x1` produce distinct `eventKey`s
    - a done activity with no `visited_at` lands in the `date: null` group, last
    - media whose `activity_id` is unticked, missing, or in another trip go to `loose`
    - media ordered by `taken_at` with nulls last, then `created_at`
    - `'trip'` scope lists every event and media item exactly once, and `stopIds` holds both stops for 2026-12-15
    - `countStopEvents` matches the number of events
    - a `TripData` with no journal arrays returns only visit days and doesn't throw (Review Focus 2)
    - day membership for a 23:30 `visited_at` uses the string's own date, so it doesn't change with `process.env.TZ` (Review Focus 3)
  - `journalRead.test.ts`: a fake client serves 1,003 media rows and 2 entries. Expect media pages of 1000, 3 and 0 (three calls, the second with `gt('id', <1000th id>)`) and entries pages of 2 and 0, with 1,003 rows returned. A fake that caps every page at 500 still returns all 1,003. An empty trip makes one call per table.
  - Mapper tests: null to absent, and `place` absent when all its fields are null. Every existing `toTripData` test passes unchanged.
  - `supabaseService.test.ts`: `fetchTripById` merges the journal, still returns `null` for a missing trip, and rejects when `fetchJournalRows` fails.
  - `queryClient.test.ts`: `shouldPersistQuery` is false for a successful `mediaKeys` query, true for a successful `tripKeys.detail` query, true for a `tripKeys.detail` query in `error` with data, and false for one in `error` without data. A dehydrate/hydrate round trip of the error-with-data query restores the trip.
  - `useSignedMediaUrls.test.tsx`: one `signMediaPaths` call for a list of paths, none for an empty list; a partial result plus two `reportFailure` calls triggers exactly one refetch, after which `exhausted` is true and further calls do nothing; a reconnect refetches even while the partial result is still fresh, and restores the budget.
  - `visitQueueDurability.test.ts`, upgrade replay: a persisted client in 3.2.1's shape (buster `phase5-v1`, a trip detail with no journal arrays, two paused visit writes) restores with the Phase 6 `dehydrateOptions` while offline, the trip reads with `journal_entries` undefined, and on reconnect both writes run in order.
- [ ] Run `pnpm vitest run src/utils/__tests__/journalUtils.test.ts src/services/__tests__/journalRead.test.ts`. Expected: FAIL, because the modules don't exist yet.
- [ ] Implement the interfaces above.
- [ ] Run `pnpm test:run && pnpm build && pnpm lint`. Expected: all pass. `git diff main -- api/ src/services/supabaseMappers.ts | grep -E "TRIP_(DETAIL_|LIBRARY_|SUMMARY_)?SELECT ="` prints nothing, and `git diff --quiet main -- api/` exits 0.
- [ ] Commit: `feat(journal): Read journal rows in pages and assemble the rail`.

### T3 - Tidy write path (fast_worker, after T2)

**Files:**
- Modify: `src/services/entityRows.ts`, `src/services/tripWrites.ts`, `src/services/supabaseService.ts`, `src/hooks/useTripCacheMutation.ts`.
- Create: `src/hooks/useJournalMutations.ts`.
- Test: `src/services/__tests__/entityRows.test.ts`, `tripWrites.test.ts`, `supabaseService.test.ts`, `src/hooks/__tests__/useTripCacheMutation.test.tsx`, and `src/hooks/__tests__/useJournalMutations.test.tsx`.

**Interfaces:**
- Consumes: the `JournalEntry` and `JournalMedia` types and `fetchJournalRows` (T2).
- Produces:
  - `JOURNAL_ENTRY_COLUMNS: readonly ColumnDef[]` (design §Tidy Writes).
  - `JournalEntryInput { title: string; date: string; time?: string; durationMinutes?: number; note?: string; placeName?: string; lat?: number; lng?: number; stopId?: string }`.
  - `MediaMove { entryId?: string; activityId?: string; waypointId?: string; takenOn: string }`, with at most one parent set.
  - `updateJournalEntry(client, id, input: JournalEntryInput): Promise<void>`, a dense write through `denseRow`.
  - `updateMediaCaption(client, id, caption: string | undefined): Promise<void>`.
  - `moveMedia(client, id, move: MediaMove): Promise<void>`. It writes `entry_id`, `activity_id`, `waypoint_id` (null when absent), `taken_on`, and `stop_id: null`.
  - Browser bindings in `supabaseService.ts`: `updateJournalEntry(id, input)`, `deleteJournalEntry(id)`, `updateMediaCaption(id, caption)`, `moveMedia(id, move)`, and `deleteMedia(media: Pick<JournalMedia, 'media_id' | 'path' | 'display_path' | 'preview_path'>)`. `deleteMedia` deletes the row, then calls `removeMediaFiles` with the three canonical paths.
  - `removeMediaFiles(paths: string[]): Promise<void>`. Chunks of 100, `console.warn` on failure, never throws.
  - `deleteTrip(tripId)`, same signature. It reads the committed media rows through `fetchJournalRows` before deleting the row, and removes their files only after the row delete succeeds.
  - `useTripCacheMutation` option `rollback?: (current: TripData, previous: TripData, vars: TVars) => TripData`. When set, `onError` writes `rollback(currentCache, context.previous, vars)` instead of `context.previous`. Unset, behaviour is unchanged.
  - `useTripCacheMutation` with a `scope`: `onSettled` skips the invalidation while `queryClient.isMutating({ predicate: (m) => m.options.scope?.id === scope.id })` counts more than this mutation.
  - `revertPatchedFields<T extends object>(current: T, previous: T, patched: T): T` in `useJournalMutations.ts`: for each key where `patched` differs from `previous`, take `previous[key]` if `current[key]` still deep-equals `patched[key]`, otherwise keep `current[key]`.
  - `useUpdateJournalEntry(tripId)` with vars `{ entryId: string; input: JournalEntryInput }`.
  - `useDeleteJournalEntry(tripId)` with vars `{ entryId: string }`. Its patch also clears `entry_id` on that entry's media.
  - `useUpdateMediaCaption(tripId)` with vars `{ mediaId: string; caption?: string }`.
  - `useMoveMedia(tripId)` with vars `{ mediaId: string; move: MediaMove }`. Its patch sets the parents, `date`, and clears `stop_id`.
  - `useDeleteMedia(tripId)` with vars `{ media: JournalMedia }`.
  - All five use `useTripCacheMutation` with `networkMode: 'always'`, `scope: { id: \`journal:${tripId}\` }`, patches over `?? []`, and a `rollback` built on `revertPatchedFields` for the touched entry (and its media's `entry_id`) or the touched media item, re-inserting it from `previous` if the patch removed it. Error copy: "Could not save the entry", "Could not delete the entry", "Could not save the caption", "Could not move the photo", "Could not delete the photo".

Steps:

- [ ] **Failing tests first.**
  - `entityRows` covers the column mapping and a dense update clearing absent columns.
  - `moveMedia` with `{ activityId: 'a1', takenOn: '2026-12-12' }` writes `{ entry_id: null, activity_id: 'a1', waypoint_id: null, taken_on: '2026-12-12', stop_id: null }`.
  - `deleteMedia` calls delete before `remove`, with exactly the three canonical paths (two for a photo). A `remove` rejection still resolves.
  - `deleteTrip`: rows are read, then the trip row is deleted, then the files are removed. A row-delete failure throws and removes nothing.
  - `useTripCacheMutation`: without `rollback`, an error restores the snapshot as today. With `rollback`, write A fails after write B patched the cache, and B's change is still in the cache.
  - Each hook gets an optimistic patch and a rollback with a retry toast. `useDeleteJournalEntry` leaves the entry's media in the cache without `entry_id`, and its rollback restores both. A `useDeleteMedia` file-removal failure doesn't roll back.
  - A caption write fails while a visit tick (a `setQueryData` on the same trip) landed in between: the tick survives the rollback.
  - A move of media `m1` is queued behind a caption edit of `m1`; the caption edit fails: `m1` keeps the move and loses only the caption.
  - With two writes in one scope, the first's settle doesn't invalidate the trip query, and the second's does.
  - A disconnect while one write is in flight: the waiting write runs after it, fails, rolls back, and `mutationCache.getAll()` holds no paused mutation.
  - A `useMoveMedia` rejection with an FK error restores the previous parent (Review Focus 4).
  - A cache with no journal arrays patches without throwing (Review Focus 2).
  - Offline (`onlineManager.setOnline(false)`): the function runs, the write rolls back, and no paused mutation is left. Two writes in one scope run in order, and the first failing doesn't erase the second. `shouldPersistMutation` is false for a waiting journal write.
- [ ] Run `pnpm vitest run src/hooks/__tests__/useJournalMutations.test.tsx`. Expected: FAIL.
- [ ] Implement the interfaces above.
- [ ] Run `pnpm test:run && pnpm build && pnpm lint`. Expected: all pass.
- [ ] Commit: `feat(journal): Add tidy writes and storage file cleanup`.

### T4 - Journal tab (fast_worker, after T2)

**Files:**
- Create: `src/components/Journal/` with `JournalTab.tsx` (renders `buildJournalDays(trip, { stopId })`), `JournalDaySection.tsx`, `JournalEntryCard.tsx`, `MediaStrip.tsx`, `MediaViewer.tsx` and `index.ts`, plus tests under `src/components/Journal/__tests__/`.
- Modify: `src/components/Activities/ActivitiesPanel.tsx` (tablist, Plan without Visited, count bump and live region), `src/utils/tripUtils.ts` (drop `visitedGroups`, `VisitedGroup`, `VisitedItem`; move `compareVisited` into `journalUtils` only if reused), and `src/index.css` (rename `visited-arrive` and `visited-count-tick` to journal names only if the classes move).
- Delete: `src/components/Activities/VisitedSection.tsx` and its references and tests.
- Test: `src/components/Activities/__tests__/ActivitiesPanel.test.tsx` (update), and the new Journal tests.

**Interfaces:**
- Consumes (from T2): `buildJournalDays`, `countStopEvents`, `eventKey`, `useSignedMediaUrls`, `signMediaPaths`, and `JournalDay`/`RailEvent`.
- Consumes (existing): `ActivityListItem` and `WaypointListItem` for visit events, with the same props `VisitedSection` passes them today; `useTripToday`, `formatVisitDay`, `formatMinutes`, `useOnlineStatus`, `SELECT_ACTIVITY`.
- Produces:
  - `MediaViewer` props `{ items: JournalMedia[]; startIndex: number; title: string; urls: Record<string, string>; onClose: () => void; renderActions?: (media: JournalMedia) => React.ReactNode }`. `renderActions` is the slot T6 fills.
  - `JournalEntryCard` props include `actions?: React.ReactNode`, for T6.
  - `JournalTab` props: every prop `ActivitiesPanel` passes to `VisitedSection` today (`accommodation`, `todoByActivity`, `onEditActivity`, `onDeleteActivity`, `onEditWaypoint`, `onDeleteWaypoint`, `onItemDone`, `onSelect`, `selectedActivityId`, `trip`, `tripId`), plus `stopId: string`, `onSelectEntry?: (id: string) => void`, `renderEntryActions?: (entry: JournalEntry) => React.ReactNode` and `renderMediaActions?: (media: JournalMedia) => React.ReactNode`. With no `onSelectEntry`, entries aren't buttons.

Steps:

- [ ] **Failing tests first.**
  - The tablist has `role="tablist"`, arrow keys move between tabs, and the Journal tab's name is "Journal (n)".
  - Plan has no Visited section.
  - Ticking an item in Plan sets the live region to "Moved to Journal, n so far", and the Journal count increments.
  - Visit parity: a done activity and a done waypoint in the Journal show the same edit, delete and untick controls they showed in Visited, a linked activity shows its todo chip (waypoints have none today), and edit and delete are absent offline.
  - The rail renders the day headings, the event order from the fixture, "from Hermes", the note in full, and "More from the day" for loose media.
  - Thumbnail names: the caption, or "Photo 2 of Drone show over the river". A video thumbnail is labelled with its length as `m:ss`.
  - Signed URLs (Review Focus 1): a path missing from the result and a thumbnail `onError` each call `reportFailure`; with `exhausted` true, the placeholder shows and no further call happens. Offline with no URLs, placeholders show.
  - The viewer:
    - prev and next with arrow keys and buttons, Escape closing, and focus returning to the thumbnail
    - a video `src` equal to the preview's signed URL, with `playsinline` and no `autoplay`
    - pressing next pauses the video, and closing unmounts it (Review Focus 5)
    - a preview `error` after opening re-signs once and restores `currentTime`
  - Opening the Journal on the stop containing trip-local today calls `scrollIntoView` on today's heading. The test uses a fake clock at `2026-12-12T16:30:00Z`, trip zone `Asia/Shanghai`, and `TZ=Europe/Zurich`, so today is 2026-12-13 (Review Focus 3).
  - Empty state only with no events and no loose media. A stop with only loose media renders "More from the day".
  - A trip whose `journal_entries` is undefined shows its visits and the "not loaded yet" line, never the empty state (Review Focus 2).
- [ ] Run `pnpm vitest run src/components/Journal src/components/Activities`. Expected: FAIL.
- [ ] Implement it, following the design's Journal Tab section and DESIGN.md:
  - rail nodes: an emerald filled node with a check for a visit, a teal ring for an entry
  - thumbnails three across at 384px, with `loading="lazy"`
  - the viewer in a portal, with a focus trap
  - existing `ImageViewerModal` callers unchanged
- [ ] Run `pnpm test:run && pnpm build && pnpm lint`. Expected: all pass.
- [ ] Commit: `feat(journal): Replace Visited with the Journal tab`.

### T5 - Entry on the map (fast_worker, after T4)

**Files:**
- Modify: `src/contexts/AppStateContext.tsx`, `src/components/Map/MapContainer.tsx`, `src/components/Map/MarkerFaces.tsx`, `src/assets/styles/map-markers.css`, and `src/components/Activities/ActivitiesPanel.tsx` (passing `onSelectEntry` to `JournalTab`).
- Test: the existing `AppStateContext` and Map tests, extended.

**Interfaces:**
- AppState gains `selectedJournalEntry: string | null` and an action `{ type: 'SELECT_JOURNAL_ENTRY'; payload: string | null }`. `SELECT_ACTIVITY` (with a non-null payload) and `SELECT_BASE` clear it, and `SELECT_JOURNAL_ENTRY` clears `selectedActivity`.
- `JournalFace` props `{ name: string }`: one marker with its own shape and a Phosphor glyph, using the sky-600 selected outline from design_map-markers.md. It is not the white search disc.

Steps:

- [ ] **Failing tests:**
  - the reducer clears each selection in the cases above
  - `MapContainer` with `selectedJournalEntry` set to an entry that has coordinates renders one `JournalFace` and pans to it
  - an entry without coordinates renders nothing
  - a base change removes the marker
  - tapping an entry with coordinates in `JournalTab` dispatches `SELECT_JOURNAL_ENTRY`
- [ ] Implement, then run `pnpm test:run && pnpm build && pnpm lint`. Expected: all pass.
- [ ] Commit: `feat(journal): Show a selected journal entry on the map`.

### T6 - Tidy UI (fast_worker, after T3 and T4)

**Files:**
- Create: `src/components/Journal/JournalEntryFormModal.tsx`, `src/components/Journal/MediaFormModal.tsx` and `src/components/Journal/moveOptions.ts`, plus tests.
- Modify: `src/components/Journal/index.ts`, and the panel wiring of `renderEntryActions` and `renderMediaActions`.

**Interfaces:**
- Consumes: the T3 hooks and `JournalEntryInput`/`MediaMove`, the T4 action slots, `buildJournalDays(trip, 'trip')`, `ItemModalShell`, `DurationInput`, `ConfirmDialog` and `useOnlineStatus`.
- Produces: `buildMoveOptions(trip: TripData, media: JournalMedia): Array<{ date: string | null; label: string; options: Array<{ value: string; label: string; move: MediaMove }> }>`. Groups are every group of `buildJournalDays(trip, 'trip')` (out-of-range days and the `null` "No date" group included) merged with every date from `trip.start_date` to `trip.end_date` (falling back to the first and last stop dates), ascending, with "No date" last. A dated group lists that day's entries and visits plus "Just this day". The "No date" group lists its visits only, each with `takenOn = media.date`. The media's current parent is excluded.

Steps:

- [ ] **Failing tests first.**
  - The entry form: a blank or whitespace-only title is rejected inline. "Clear place" clears `placeName`, `lat` and `lng`. The save sends a dense `JournalEntryInput`. There's no native `min`/`max`.
  - `buildMoveOptions`: every trip day appears, including empty days; a day before the trip with an entry appears; the "No date" group lists an undated visit with `takenOn` equal to the media's date; the current parent is excluded; the move targets are correct.
  - The confirm copy is exact: "Delete this entry? Its 4 photos stay on Thu 12 Dec." (plural-aware), "Delete this entry? Its 2 photos stay on their own days." when the dates differ, "Delete this entry?" with no photos, and "Delete this photo? This can't be undone." / "Delete this video? This can't be undone."
  - Offline, every tidy control is disabled.
  - The viewer's actions open `MediaFormModal`, Escape from the form returns focus inside the viewer, and deleting the last item closes the viewer.
- [ ] Implement, then run `pnpm test:run && pnpm build && pnpm lint`. Expected: all pass.
- [ ] Commit: `feat(journal): Edit, move and delete journal entries and media`.

### T7 - Export asset pack and sweep (fast_worker, after T2)

**Files:**
- Create: `src/utils/journalManifest.ts` (pure, shared rules, so Vitest finds its test), `src/utils/__tests__/journalManifest.test.ts`, `scripts/export-journal.ts` and `scripts/sweep-journal-files.ts`.
- Modify: `package.json`, adding `"export:journal": "tsx scripts/export-journal.ts"` and `"sweep:journal": "tsx scripts/sweep-journal-files.ts"`.

**Interfaces:**
- Produces, in `journalManifest.ts`:
  - `MANIFEST_VERSION = 1`
  - `buildManifest(trip: TripData, days: JournalDay[], generatedAt: string): JournalManifest`, matching the design's Manifest v1: event ids from `eventKey`, `stop_ids` on every event and `MediaRef` (the stops whose stop-scope `buildJournalDays` shows it), `color` from `getStopColor(i).base` minus `bg-`, `initials` from `getStopInitials`
  - `mediaFilePath(media: JournalMedia): string`, which returns `media/<date>/<media_id>.<ext>` with `ext` taken from `path`, lowercased
  - `ExportState { supabaseUrl: string; bucket: string; tripId: string; files: Record<string, { key: string; etag: string; size: number; sha256: string }> }`, keyed by pack-relative file path
  - `canReuse(entry: ExportState['files'][string] | undefined, local: { size: number; sha256: string } | undefined, remote: { key: string; etag: string; size: number }): boolean`, true only when all of key, ETag, size and SHA-256 agree
  - `selectOrphans(folders: Array<{ tripId: string; mediaId: string; newestFileAt: string }>, tripIds: Set<string>, mediaIds: Set<string>, now: Date): Array<{ tripId: string; mediaId: string }>`, selecting folders whose trip or media row is missing and whose newest file is more than 24 hours old
- `scripts/export-journal.ts` takes `<tripId> [outDir]`, with `outDir` defaulting to `local/exports/<tripId>`. It reads `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `WANDERLOG_EMAIL` and `WANDERLOG_PASSWORD` from `.env.local`, then follows the design's Export section: trip through `TRIP_SELECT` and `toTripData`, journal through `fetchJournalRows`, rail through `buildJournalDays(trip, 'trip')`, path-inside-`outDir` assertion, streamed `.part` downloads 4 at a time promoted only on a full `Content-Length`, `export-state.json` rewritten after every completed file, `HEAD` reuse check through `canReuse` with a fresh local SHA-256, refusal of an `outDir` whose state names another project, bucket or trip, `manifest.json` written last through a temp file and rename, failures listed with exit 1 and no new manifest.
- `scripts/sweep-journal-files.ts` takes `[--apply]`, signs in the same way, and follows the design's Sweep section: paged `list` calls and keyset row reads, stop on any failed read, `selectOrphans`, a row re-check per candidate before `remove`, report-only without `--apply`.

Steps:

- [ ] **Failing tests:**
  - `buildManifest` over the T2 fixture trip gives the expected days, events, `day_media`, `undated_events`, item-level `stop_ids` (two for an unlinked transfer-day entry, one for a pinned photo), kind-prefixed ids, colours and file paths, in rail order
  - `mediaFilePath` lowercases `.HEIC`
  - `canReuse` is false when the file is missing, the sizes differ, the ETag or key changed, or the SHA-256 differs with the size unchanged, and true only when all agree
  - `selectOrphans` returns folders under unknown media ids and unknown trips, skips a folder whose newest file is under 24 hours old even when its other files are older, and the script's read step aborts on a failed page
- [ ] Implement it. Then, against the retained fixture trip from T1: run the export and check the manifest against the rail; run it again and expect 0 downloads; overwrite one file with same-size different bytes and expect only that file fetched; kill a run mid-download and expect the re-run to reuse every file finished before the kill and fetch the rest; point it at another trip's `outDir` and expect a refusal. For the sweep, on a disposable trip: plant a media folder with no row and back-date it (set `created_at` in `storage.objects` with the local service role), plant a fresh one, and run `pnpm sweep:journal --apply`. Expect only the old folder removed and the fixture trip untouched.
- [ ] Commit: `feat(journal): Export the journal as a manifest and originals, and sweep orphaned files`.

### T8 - Docs and release prep (driver)

- [ ] `package.json` version `4.0.0`. `CHANGELOG.md` gets one `[4.0.0]` entry in the 3.2.0 style, with Added (Journal tab, tidy controls, Hermes capture contract, `pnpm export:journal`, `pnpm sweep:journal`), Changed (Visited replaced), and Upgrade notes: Pro plan and the file limit, signup disabled, migration before deploy, Hermes contract link.
- [ ] Apply the design's six Amendments: design_visit-records, DESIGN.md, PRODUCT.md, CLAUDE.md, architecture.md, and the index plan row.
- [ ] Run the `declawed` loop on the changelog and amended prose. Then commit: `docs: Document the Timeline Rail and prepare 4.0.0`.

### T9 - Review, browser gate and release (driver)

- [ ] Run `invariant-auditor` on `git diff main...feat/timeline-rail`. State the deliberate deviations: the journal is read outside the detail select and merged in `fetchTripById`, and the buster is not bumped.
- [ ] Check invariant 5 directly: `git diff --quiet main -- api/` exits 0; the four select constants are unchanged; `grep -nE "from '@/" ` over `journalRead.ts`, `journalUtils.ts`, `journalManifest.ts` and `stopPalette.ts` shows only `import type`; both scripts run under `tsx` (T7 runs them against the local stack).
- [ ] Review every delegated diff against its task's Interfaces and tests.
- [ ] Run the browser gate on the local stack at 375×812 and 1440×900, using the design's M2/M3 list (sign-in recipe in the local-dev memory), including the upgrade replay from a `main` build on the same port with the Supabase origin blocked, the failed-journal-refetch reload, and forced request failures through DevTools request blocking (one on the same photo as a queued move). Record what was found.
- [ ] Ask the owner for the merge go-ahead, noting that pushing `main` deploys production. Then merge T1-T8 to `main` as 4.0.0. T1h must already be done. Mid-trip is acceptable.
- [ ] Afterwards, run `spec-compact` on this plan.

## Changelog

- 2026-12-04: Plan written after the brainstormed design was approved. The driver keeps the SQL, gates and release (T1, T1h, T8, T9). T2-T7 go to `fast_worker` with Interfaces blocks. T0 is a deep_reasoner review, as on Phase 5. T1h is pinned before the trip so Hermes captures from its first day.
- 2026-12-04: Revised after spec review round 1. T1 gains the hook allowlist, the expanded M1 list (TUS resume, idempotent retry, calendar and cross-trip rejections, second user, bucket limit) and a REST paging fixture independent of T2. T2 pages by keyset and adds the upgrade-replay test and a bounded signed-URL refresh. T3 adds the targeted `rollback` option. T4 carries Visited's props and the not-loaded state. T6 takes move targets from every rail group. T7 verifies downloads and adds the sweep. T8 and T9 ship one 4.0.0, export included, with an explicit merge go-ahead.
- 2026-12-04: Revised after spec review round 2 (round cap reached, every finding accepted, so the review closes at consensus). T1 adds upload replay, ownership and cross-trip rejections, and a retained playable fixture. T1h checks project-wide signup and anonymous sign-ins by script and keeps the branch off GitHub until the push. T2 persists an errored trip that still has data and refetches signed URLs on every reconnect. T3 reverts only the fields a failed write changed and skips mid-scope refetches. T7 verifies reuse with a SHA-256 and runs the destructive sweep on a disposable fixture.
- 2026-12-04: T1h done with the owner's go-ahead (Pro, global limit >= 5 GiB, project-wide signup and anonymous sign-ins off, roster confirmed). Hosted probes: `signUp` refused (`signup_disabled`), `signInAnonymously` refused (`anonymous_provider_disabled`). Pre-check (inline form of `is_trip_local_timestamp`, read-only): 0 bad rows across 141 activities and 25 waypoints. `supabase db push` applied only `20261205120000_timeline_rail.sql`; bucket reads private, 5368709120 bytes, three storage policies, five triggers. A rollback-only DB smoke test and a Hermes storage smoke test (60 MB TUS original interrupted and resumed on the direct hostname, idempotent insert retry, conditional tick, signing, anon denial) passed, and the disposable trip and its 5 files were removed by exact key.
- 2026-12-05: 4.0.1 restyled the Plan/Journal tablist as underline tabs on a light band and added To do as a third tab. The Journal count became a pill, and the search and download footer moved to the Plan tab only. `JournalTab` dropped its own padding now that the tabpanel owns the panel's 12px inset.

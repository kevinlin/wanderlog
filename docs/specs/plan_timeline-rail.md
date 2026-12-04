# Wanderlog Phase 6 - Implementation Plan

> **For agentic workers:** this plan is executed through agent-handoff (driver plus delegated workers). Each task's **Interfaces** block is the contract with its neighbours. Steps use checkboxes for tracking.

**Goal:** Build the Timeline Rail: a Journal tab, replacing Visited, that shows each stop's days with ticks, Hermes entries, and photos and videos from Supabase Storage. Add tidy edits in the app, the Hermes capture contract, and an export asset pack.

**Architecture:** Ticks stay on activities and waypoints. Two new tables (`journal_entries`, `journal_media`) and a private `journal` bucket hold everything else. Journal rows are read in pages and merged into the cached `TripData`, so every write stays on `useTripCacheMutation`. A single pure rule, `buildJournalDays`, orders the rail for both the tab and the export.

**Tech Stack:** React 19, TypeScript, Vite, TanStack Query 5, Supabase (Postgres, RLS, Storage), Tailwind 4, Vitest, `tsx` for scripts.

**Spec:** [requirements_timeline-rail.md](requirements_timeline-rail.md) and [design_timeline-rail.md](design_timeline-rail.md). Work happens on branch `feat/timeline-rail`. Handoff state lives in `.handoff/goal.md` (gitignored).

## Global Constraints

- The CLAUDE.md invariants hold. `TRIP_SELECT`, `TRIP_SUMMARY_SELECT`, `TRIP_DETAIL_SELECT` and `TRIP_LIBRARY_SELECT` stay byte-identical. Nothing under `api/` changes, and every `api/` test passes untouched.
- Modules reachable from `api/` or `scripts/` follow invariant 5: value imports are relative with a `.js` extension, and `@/` imports are type-only. The new modules under this rule are `journalRead.ts`, `journalUtils.ts`, `journalManifest.ts`, plus the edited `supabaseMappers.ts`, `entityRows.ts` and `tripWrites.ts`. `.claude/hooks/check-shared-esm.sh` enforces the rule for the `api/` set.
- The persist buster stays `phase5-v1`. Every reader and every optimistic patch treats a missing `journal_entries` or `journal_media` as `[]`.
- Tidy writes use `networkMode: 'always'` and `scope: { id: \`journal:${tripId}\` }`. They are never persisted or queued.
- Signed URLs use the `journal` bucket and expire after 3,600 s. `mediaKeys` queries are never dehydrated.
- The rail never loads an original. Photos use `display_path`, and videos play `preview_path`.
- UI: colours come from DESIGN.md tokens with no ad-hoc hex. Touch targets are at least 44px. Every animation has a `prefers-reduced-motion` path. Meaning never rests on colour alone. Copy speaks in PRODUCT.md's voice, with sentence-case labels.
- Run `pnpm test:run`, `pnpm build` and `pnpm lint` before every commit. Husky runs the full suite.

## Review Focus

These are the conditions the spec implies but the obvious tests skip, most likely first. Each one has a test in the task that owns it.

1. **A display copy that fails to load** (an expired URL after the laptop sleeps for an hour, or a file Hermes never uploaded). Expected: one refresh of the signed-URL query, then a neutral placeholder. It must never show a broken-image icon, and it must never retry in a loop. Owned by T4.
2. **A restored cache from 3.2.1, with no journal arrays.** Expected: the Journal tab shows its empty state, Plan works, and a tidy patch over `?? []` doesn't throw. Owned by T2 (rail rule) and T3 (patches).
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
| M4 - Export and release | T7, T8, T9 | Not started | Export of the seeded trip matches the rail. Invariant audit clean. Release order followed |

T2 depends on T1's schema. T3 and T4 depend on T2; they touch different files, so they can run side by side. T5 depends on T4. T6 depends on T3 and T4. T7 depends on T2. T1h needs only T1 and the owner's go-ahead.

## Tasks

### T0 - Spec review (deep_reasoner)

The reviewer reads both spec docs and this plan against the code and reports blocking issues: invariants, persistence and cache semantics, SQL, storage RLS, the Hermes contract and the ordering rule. The driver folds accepted findings into the design (adding a Changelog line) and the plan before T2 starts.

- [ ] Dispatch the review, then triage each finding as accepted (edit the doc), rejected (one line why) or deferred.
- [ ] Commit the doc changes: `specs: Revise Timeline Rail after spec review`.

### T1 - Migration and local-stack gate (driver)

**Files:**
- Create: `supabase/migrations/20261205120000_timeline_rail.sql`, with the design's Data Model SQL verbatim.
- Modify: `supabase/config.toml`, setting `[storage] file_size_limit = "5GiB"`.

**Produces:** the schema, the `journal` bucket and the storage policies. T2, T3 and T1h depend on them.

- [ ] Write the migration. Then run `supabase start` and `supabase db reset`. Expected: both finish with no SQL errors. (Rancher Desktop and `DOCKER_HOST` are described in the local-dev memory.)
- [ ] Run the design's M1 gate from a throwaway script in the scratchpad, never committed. The script uses `supabase-js` and asserts every expected result itself:
  - a photo uploaded with standard upload, and a video over 50 MB with TUS (`tus-js-client` in the scratchpad), plus their rows
  - an entry with coordinates, and an activity PATCHed to done with `visited_at`
  - rejections: a malformed `visited_at`, a video without a preview, two parents, a path in another trip's folder, a single coordinate, a whitespace-only title
  - set-null on deleting the activity and on deleting the entry
  - no token: no rows, and the download fails
  - 1,003 media rows inserted in bulk for the paging check in T2
- [ ] Commit: `feat(db): Add journal tables, visit checks and journal bucket`.

### T1h - Hosted migration (driver, owner go-ahead, before 11 Dec)

These are steps 1-4 of the design's release order.

- [ ] Ask the owner to confirm the Pro plan and a global file size limit of at least 5 GB, and to approve the push.
- [ ] Run the `visited_at` and `visit_duration_minutes` pre-check queries on the hosted database. Expected: 0 rows.
- [ ] Run `supabase db push`. Then, as Hermes on production, create a disposable trip, run the upload, insert and tick checks against it, delete it, and remove its files.
- [ ] Record the result in this plan's Changelog. Don't deploy the app here.

### T2 - Read path and rail rule (fast_worker)

**Files:**
- Modify: `src/types/trip.ts`, `src/services/supabaseMappers.ts`, `src/services/supabaseService.ts`, `src/lib/queryClient.ts`, `src/main.tsx`, `src/utils/tripUtils.ts`.
- Create: `src/services/journalRead.ts`, `src/utils/journalUtils.ts`, `src/hooks/useSignedMediaUrls.ts`.
- Test: `src/services/__tests__/journalRead.test.ts`, `src/services/__tests__/supabaseMappers.test.ts`, `src/services/__tests__/supabaseService.test.ts`, `src/utils/__tests__/journalUtils.test.ts`, `src/utils/__tests__/tripUtils.test.ts`, `src/hooks/__tests__/useSignedMediaUrls.test.tsx`, `src/lib/__tests__/queryClient.test.ts`.

**Interfaces (produces):**
- `JournalEntry` and `JournalMedia`, exactly as in the design's Domain Types. `TripData` gains `journal_entries?: JournalEntry[]` and `journal_media?: JournalMedia[]`.
- `JournalEntryRow`, `JournalMediaRow` (snake_case, one field per SQL column), `toJournalEntry(row: JournalEntryRow): JournalEntry`, `toJournalMedia(row: JournalMediaRow): JournalMedia`, all in `supabaseMappers.ts`. The mapping is `occurred_on`→`date`, `occurred_time`→`time`, `taken_on`→`date`, `id`→`entry_id`/`media_id`, and `place_name`/`lat`/`lng`→`place` (`place` absent when all three are null).
- `fetchJournalRows(client: SupabaseClient, tripId: string): Promise<{ entries: JournalEntryRow[]; media: JournalMediaRow[] }>` and `JOURNAL_PAGE_SIZE = 1000`, in `journalRead.ts`.
- `fetchTripById(tripId)`: same signature. It runs the tree read and `fetchJournalRows` in parallel and returns `{ ...toTripData(row), journal_entries, journal_media }`, or `null`.
- `signMediaPaths(paths: string[], expiresIn = 3600): Promise<Record<string, string>>` in `supabaseService.ts`. It maps each path to its signed URL and leaves out paths that failed.
- `mediaKeys = { all: ['media-urls'] as const, signed: (paths: string[]) => ['media-urls', ...paths] as const }` and `shouldPersistQuery(query: Query): boolean`, in `queryClient.ts`. `main.tsx` passes the latter as `dehydrateOptions.shouldDehydrateQuery`.
- `useSignedMediaUrls(paths: string[]): { urls: Record<string, string>; refresh: () => void }`, with `staleTime` 50 min, `gcTime` 60 min, `refetchOnWindowFocus: false`, and `enabled: paths.length > 0`.
- `RailEvent`, `JournalDay`, `buildJournalDays(trip: TripData, scope: { stopId: string } | 'trip'): JournalDay[]` and `countStopEvents(trip: TripData, stopId: string): number`, in `journalUtils.ts`, with the types and rules from the design's Rail Assembly.
- `partitionByVisit` returns `{ planned, plannedWaypoints }` only. `VisitedGroup`, `VisitedItem` and `visitedGroups` are removed once T4 deletes `VisitedSection`. Until then, T2 leaves them in place.

Steps:

- [ ] **Failing tests first.**
  - `journalUtils.test.ts` uses one fixture table with a two-stop trip sharing 2026-12-15. It asserts:
    - an unlinked entry on 2026-12-15 appears under both stops
    - a stop-linked entry on 2026-12-15 appears under its stop only
    - an entry on 2026-12-09 (before the first stop) goes to the first stop, one after the last stop goes to the last stop, and one in a gap goes to the earlier stop
    - within a day: timed before untimed; a visit before an entry at the same minute; untimed entries in `created_at` order
    - a done activity with no `visited_at` lands in the `date: null` group, last
    - media whose `activity_id` is unticked, missing, or in another trip go to `loose`
    - media ordered by `taken_at` with nulls last, then `created_at`
    - `'trip'` scope lists every event and media item exactly once, and `stopIds` holds both stops for 2026-12-15
    - `countStopEvents` matches the number of events
    - a `TripData` with no journal arrays returns only visit days and no throw (Review Focus 2)
    - day membership for a 23:30 `visited_at` uses the string's own date, so it doesn't change with `process.env.TZ` (Review Focus 3)
  - `journalRead.test.ts`: a fake client serves 1,003 media rows and 2 entries. Expect 2 `.range` calls for media (0-999, 1000-1999) and 1 for entries, with 1,003 rows returned.
  - Mapper tests: null to absent, and `place` absent when all its fields are null. Every existing `toTripData` test passes unchanged.
  - `supabaseService.test.ts`: `fetchTripById` merges the journal, and still returns `null` for a missing trip.
  - `queryClient.test.ts`: `shouldPersistQuery` is false for a successful `mediaKeys` query and true for a successful `tripKeys.detail` query.
  - `useSignedMediaUrls.test.tsx`: one `signMediaPaths` call for a list of paths, none for an empty list, and `refresh` refetches.
- [ ] Run `pnpm vitest run src/utils/__tests__/journalUtils.test.ts src/services/__tests__/journalRead.test.ts`. Expected: FAIL, because the modules don't exist yet.
- [ ] Implement the interfaces above.
- [ ] Run `pnpm test:run && pnpm build && pnpm lint`. Expected: all pass. `git diff main -- api/ src/services/supabaseMappers.ts | grep -E "TRIP_(DETAIL_|LIBRARY_|SUMMARY_)?SELECT ="` should print nothing.
- [ ] Commit: `feat(journal): Read journal rows in pages and assemble the rail`.

### T3 - Tidy write path (fast_worker, after T2)

**Files:**
- Modify: `src/services/entityRows.ts`, `src/services/tripWrites.ts`, `src/services/supabaseService.ts`.
- Create: `src/hooks/useJournalMutations.ts`.
- Test: `src/services/__tests__/entityRows.test.ts`, `tripWrites.test.ts`, `supabaseService.test.ts`, and `src/hooks/__tests__/useJournalMutations.test.tsx`.

**Interfaces:**
- Consumes: the `JournalEntry` and `JournalMedia` types and `fetchJournalRows` (T2).
- Produces:
  - `JOURNAL_ENTRY_COLUMNS: readonly ColumnDef[]` (design §Tidy Writes).
  - `JournalEntryInput { title: string; date: string; time?: string; durationMinutes?: number; note?: string; placeName?: string; lat?: number; lng?: number; stopId?: string }`.
  - `MediaMove { entryId?: string; activityId?: string; waypointId?: string; takenOn: string }`, with at most one parent set.
  - `updateJournalEntry(client, id, input: JournalEntryInput): Promise<void>`, a dense write through `denseRow`.
  - `updateMediaCaption(client, id, caption: string | undefined): Promise<void>`.
  - `moveMedia(client, id, move: MediaMove): Promise<void>`. It writes `entry_id`, `activity_id`, `waypoint_id` (null when absent), `taken_on`, and `stop_id: null`.
  - Browser bindings in `supabaseService.ts`: `updateJournalEntry(id, input)`, `deleteJournalEntry(id)`, `updateMediaCaption(id, caption)`, `moveMedia(id, move)`, and `deleteMedia(media: Pick<JournalMedia, 'media_id' | 'path' | 'display_path' | 'preview_path'>)`. `deleteMedia` deletes the row, then calls `removeMediaFiles`.
  - `removeMediaFiles(paths: string[]): Promise<void>`. Chunks of 100, `console.warn` on failure, never throws.
  - `deleteTrip(tripId)`, same signature. It collects paths through `fetchJournalRows` before deleting the row, and removes them only after the row delete succeeds.
  - `useUpdateJournalEntry(tripId)` with vars `{ entryId: string; input: JournalEntryInput }`.
  - `useDeleteJournalEntry(tripId)` with vars `{ entryId: string }`. Its patch also clears `entry_id` on that entry's media.
  - `useUpdateMediaCaption(tripId)` with vars `{ mediaId: string; caption?: string }`.
  - `useMoveMedia(tripId)` with vars `{ mediaId: string; move: MediaMove }`. Its patch sets the parents, `date`, and clears `stop_id`.
  - `useDeleteMedia(tripId)` with vars `{ media: JournalMedia }`.
  - All five use `useTripCacheMutation` with `networkMode: 'always'`, `scope: { id: \`journal:${tripId}\` }`, and patches over `?? []`. Error copy: "Could not save the entry", "Could not delete the entry", "Could not save the caption", "Could not move the photo", "Could not delete the photo".

Steps:

- [ ] **Failing tests first.**
  - `entityRows` covers the column mapping and a dense update clearing absent columns.
  - `moveMedia` with `{ activityId: 'a1', takenOn: '2026-12-12' }` writes `{ entry_id: null, activity_id: 'a1', waypoint_id: null, taken_on: '2026-12-12', stop_id: null }`.
  - `deleteMedia` calls delete before `remove`. A `remove` rejection still resolves.
  - `deleteTrip`: paths are collected, then the row is deleted, then the files are removed. A row-delete failure throws and removes nothing.
  - Each hook gets an optimistic patch and a rollback with a retry toast. `useDeleteJournalEntry` leaves the entry's media in the cache without `entry_id`. A `useDeleteMedia` file-removal failure doesn't roll back.
  - A `useMoveMedia` rejection with an FK error restores the previous parent (Review Focus 4).
  - A cache with no journal arrays patches without throwing (Review Focus 2).
  - Offline (`onlineManager.setOnline(false)`): the function runs, the write rolls back, and no paused mutation is left. Two writes in one scope run in order. `shouldPersistMutation` is false for a waiting journal write.
- [ ] Run `pnpm vitest run src/hooks/__tests__/useJournalMutations.test.tsx`. Expected: FAIL.
- [ ] Implement the interfaces above.
- [ ] Run `pnpm test:run && pnpm build && pnpm lint`. Expected: all pass.
- [ ] Commit: `feat(journal): Add tidy writes and storage file cleanup`.

### T4 - Journal tab (fast_worker, after T2)

**Files:**
- Create: `src/components/Journal/` with `JournalTab.tsx` (renders `buildJournalDays(trip, { stopId })`), `JournalDaySection.tsx`, `JournalEntryCard.tsx`, `MediaStrip.tsx`, `MediaViewer.tsx` and `index.ts`, plus tests under `src/components/Journal/__tests__/`.
- Modify: `src/components/Activities/ActivitiesPanel.tsx` (tablist, Plan without Visited, count bump and live region), `src/utils/tripUtils.ts` (drop the visited exports), and `src/index.css` (rename `visited-arrive` and `visited-count-tick` to journal names only if the classes move).
- Delete: `src/components/Activities/VisitedSection.tsx` and its references and tests.
- Test: `src/components/Activities/__tests__/ActivitiesPanel.test.tsx` (update), and the new Journal tests.

**Interfaces:**
- Consumes (from T2): `buildJournalDays`, `countStopEvents`, `useSignedMediaUrls`, `signMediaPaths`, and `JournalDay`/`RailEvent`.
- Consumes (existing): `ActivityListItem` and `WaypointListItem` for visit events, `useTripToday`, `formatVisitDay`, `formatMinutes`, `useOnlineStatus`, `SELECT_ACTIVITY`.
- Produces:
  - `MediaViewer` props `{ items: JournalMedia[]; startIndex: number; title: string; urls: Record<string, string>; onClose: () => void; renderActions?: (media: JournalMedia) => React.ReactNode }`. `renderActions` is the slot T6 fills.
  - `JournalEntryCard` props include `actions?: React.ReactNode`, for T6.
  - `JournalTab` props `{ trip: TripData; stopId: string; selectedActivityId?: string | null; onSelectActivity: (id: string) => void; onSelectEntry: (id: string) => void; onItemDone: (id: string) => void; renderEntryActions?: (entry: JournalEntry) => React.ReactNode; renderMediaActions?: (media: JournalMedia) => React.ReactNode }`.

Steps:

- [ ] **Failing tests first.**
  - The tablist has `role="tablist"`, arrow keys move between tabs, and the Journal tab's name is "Journal (n)".
  - Plan has no Visited section.
  - Ticking an item in Plan sets the live region to "Moved to Journal, n so far", and the Journal count increments.
  - The rail renders the day headings, the event order from the fixture, "from Hermes", the note in full, and "More from the day" for loose media.
  - Thumbnail names: the caption, or "Photo 2 of Drone show over the river". A video thumbnail is labelled with its length as `m:ss`.
  - A thumbnail `onError` calls `refresh` once, and a second error shows the placeholder (Review Focus 1). Offline with no URLs, placeholders show.
  - The viewer:
    - prev and next with arrow keys and buttons, Escape closing, and focus returning to the thumbnail
    - a video `src` equal to the preview's signed URL, with `playsinline` and no `autoplay`
    - pressing next pauses the video, and closing unmounts it (Review Focus 5)
  - Opening the Journal on the stop containing trip-local today calls `scrollIntoView` on today's heading. The test uses a fake clock at `2026-12-12T16:30:00Z`, trip zone `Asia/Shanghai`, and `TZ=Europe/Zurich`, so today is 2026-12-13 (Review Focus 3).
  - A stop with no events shows the empty state.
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
- Modify: `src/contexts/AppStateContext.tsx`, `src/components/Map/MapContainer.tsx`, `src/components/Map/MarkerFaces.tsx`, `src/assets/styles/map-markers.css`, and `src/pages/TripPage.tsx` (wiring `onSelectEntry`).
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
- [ ] Implement, then run `pnpm test:run && pnpm build && pnpm lint`. Expected: all pass.
- [ ] Commit: `feat(journal): Show a selected journal entry on the map`.

### T6 - Tidy UI (fast_worker, after T3 and T4)

**Files:**
- Create: `src/components/Journal/JournalEntryFormModal.tsx`, `src/components/Journal/MediaFormModal.tsx` and `src/components/Journal/moveOptions.ts`, plus tests.
- Modify: `src/components/Journal/index.ts`, and the panel wiring of `renderEntryActions` and `renderMediaActions`.

**Interfaces:**
- Consumes: the T3 hooks and `JournalEntryInput`/`MediaMove`, the T4 action slots, `buildJournalDays(trip, 'trip')`, `ItemModalShell`, `DurationInput`, `ConfirmDialog` and `useOnlineStatus`.
- Produces: `buildMoveOptions(trip: TripData, media: JournalMedia): Array<{ date: string; label: string; options: Array<{ value: string; label: string; move: MediaMove }> }>`. It returns one group for each date from `trip.start_date` to `trip.end_date`, falling back to the first and last stop dates. Each group lists that day's entries and visits plus "Just this day". A visit with no date keeps `takenOn = media.date`. The media's current parent is excluded.

Steps:

- [ ] **Failing tests first.**
  - The entry form: a blank or whitespace-only title is rejected inline. "Clear place" clears `placeName`, `lat` and `lng`. The save sends a dense `JournalEntryInput`. There's no native `min`/`max`.
  - `buildMoveOptions`: every trip day appears, including empty days; the current parent is excluded; the move targets are correct.
  - The confirm copy is exact: "Delete this entry? Its 4 photos stay on Thu 12 Dec." (plural-aware) and "Delete this photo? This can't be undone."
  - Offline, every tidy control is disabled.
  - The viewer's actions open `MediaFormModal`, and deleting the last item closes the viewer.
- [ ] Implement, then run `pnpm test:run && pnpm build && pnpm lint`. Expected: all pass.
- [ ] Commit: `feat(journal): Edit, move and delete journal entries and media`.

### T7 - Export asset pack (fast_worker, after T2)

**Files:**
- Create: `src/utils/journalManifest.ts` (shared rules, so Vitest finds its test), `src/utils/__tests__/journalManifest.test.ts` and `scripts/export-journal.ts`.
- Modify: `package.json`, adding `"export:journal": "tsx scripts/export-journal.ts"`.

**Interfaces:**
- Produces:
  - `MANIFEST_VERSION = 1`
  - `buildManifest(trip: TripData, days: JournalDay[], generatedAt: string): JournalManifest`, matching the design's Manifest v1, with `color` taken from `getStopColor(i).base` minus `bg-` and `initials` from `getStopInitials`
  - `mediaFilePath(media: JournalMedia): string`, which returns `media/<date>/<media_id>.<ext>` with `ext` taken from `path`, lowercased
- The script takes `<tripId> [outDir]`, with `outDir` defaulting to `local/exports/<tripId>`. It reads `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `WANDERLOG_EMAIL` and `WANDERLOG_PASSWORD` from `.env.local`, then:
  - reads the trip through `TRIP_SELECT` and `toTripData`, and the journal through `fetchJournalRows`
  - builds the rail with `buildJournalDays(trip, 'trip')`
  - downloads originals 4 at a time, streaming each signed URL to `<file>.part` and renaming it when done
  - skips files that are already present at the right size (any file when `bytes` is null)
  - writes `manifest.json` last
  - lists any failures at the end and exits 1

Steps:

- [ ] **Failing tests:**
  - `buildManifest` over the T2 fixture trip gives the expected days, events, `day_media`, `undated_events`, `stop_ids`, colours and file paths, in rail order
  - `mediaFilePath` lowercases `.HEIC`
  - a pure skip-decision helper `shouldDownload(existingBytes: number | undefined, media: JournalMedia): boolean` covers present at size, present with `bytes` null, wrong size and missing
- [ ] Implement it, then run the script against the local-stack trip seeded in T1. Expected: the manifest matches the rail, and a second run downloads 0 files.
- [ ] Commit: `feat(journal): Export the journal as a manifest and originals`.

### T8 - Docs and release prep (driver)

- [ ] `package.json` version `4.0.0`. `CHANGELOG.md` gets a `[4.0.0]` entry in the 3.2.0 style, with Added, Changed, and Upgrade notes: Pro plan and the file limit, migration before deploy, Hermes contract link, `pnpm export:journal`. M4's export can land later as 4.0.x, with its own line.
- [ ] Apply the design's six Amendments: design_visit-records, DESIGN.md, PRODUCT.md, CLAUDE.md, architecture.md, and the index plan row.
- [ ] Run the `declawed` loop on the changelog and amended prose. Then commit: `docs: Document the Timeline Rail and prepare 4.0.0`.

### T9 - Review, browser gate and release (driver)

- [ ] Run `invariant-auditor` on `git diff main...feat/timeline-rail`. State the deliberate deviations: the journal is read outside the detail select and merged in `fetchTripById`, and the buster is not bumped.
- [ ] Review every delegated diff against its task's Interfaces and tests.
- [ ] Run the browser gate on the local stack at 375×812 and 1440×900, using the design's M2/M3 list (sign-in recipe in the local-dev memory). Record what was found.
- [ ] Merge M1-M3 (T2-T6, T8) to `main` as 4.0.0 only after the gate passes. This follows the design's deploy policy, and T1h must already be done. Mid-trip is acceptable.
- [ ] Afterwards, run `spec-compact` on this plan.

## Changelog

- 2026-12-04: Plan written after the brainstormed design was approved. The driver keeps the SQL, gates and release (T1, T1h, T8, T9). T2-T7 go to `fast_worker` with Interfaces blocks. T0 is a deep_reasoner review, as on Phase 5. T1h is pinned before the trip so Hermes captures from its first day.

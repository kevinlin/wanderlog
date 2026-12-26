# Full Journal - Plan

Requirements: [requirements_full-journal.md](requirements_full-journal.md). Design: [design_full-journal.md](design_full-journal.md). Branch: `feat/full-journal`.

| Task | Owner | Scope | Acceptance |
|------|-------|-------|------------|
| T0 | deep_reasoner | Read-only review of the spec | Every blocking finding accepted, or declined with a reason |
| T1 | driver | `buildChapters`, `eventStopId`, `formatDateRange` move, with tests | New `journalUtils` cases pass; the manifest tests pass unchanged |
| T2 | driver | `MapContainer`: hop to a selected place, pick ends a hop, reduced motion | New cases pass; existing cases pass unchanged |
| T3 | driver | `useMediaSigning`, `JournalNotice`, `MediaStrip` `large`, `JournalStory`, route, `TripPage`, the tab link | Component cases in the design pass; `pnpm test:run && pnpm build && pnpm lint` pass |
| T4 | driver | Browser gate on the local stack | Every item in the design's gate list checked, findings fixed |
| T5 | deep_reasoner | Read-only review of the finished diff against the spec and the CLAUDE.md invariants | Findings fixed or declined with a reason |
| T6 | driver | DESIGN.md, PRODUCT.md, CLAUDE.md, architecture, spec index, `CHANGELOG.md`, version 4.1.0 | Links resolve; `declawed/scripts/scan.py` has no untriaged hit |

The driver builds T1-T3. The code is small and every part touches the same selection state, so splitting it would cost more in integration than it saves. The two reviews go to another vendor's model, because a second reader finds what the author can't.

Release: merge to `main` deploys to production, so the owner does that. There is no migration.

## 4.2.0: the split and the three places

Branch: `feat/journal-split`. The owner asked for delegation where it fits, and for the deploy.

| Task | Owner | Scope | Acceptance |
|------|-------|-------|------------|
| U0 | deep_reasoner | Read-only review of the amended spec | Every blocking finding accepted, or declined with a reason |
| U1 | fast_worker | `SplitHandle`, `getJournalMapShare`, `setJournalMapShare`, with tests. `SplitHandle.tsx`, `viewStateStorage.ts` and their two test files only | Its cases in the design pass; types and lint clean |
| U2 | fast_worker | `eventPlace`, `keysAround`, `glideCenter`, `maxZoom`, `labelPx`, with tests. `journalUtils.ts`, `mapCamera.ts` and their two test files only | Its cases pass; existing cases pass unchanged; types and lint clean |
| U3 | driver | `MapContainer`, `MarkerFaces`, `JournalStory`, `TripPage`, with tests | Its cases pass; the full suite, lint and build pass |
| U4 | driver | Browser gate on the local stack | The split and three-place items checked, findings fixed |
| U5 | deep_reasoner | Read-only review of the finished diff | Findings fixed or declined with a reason |
| U6 | driver | Docs, 4.2.0, merge, deploy, check on the live app | CI green. On the production site, on the real trip: the divider starts at 60:40, moves, and survives a reload; the three pins are in view on an event inside a city and on the first event after a change of city |

U1 and U2 are complete specifications with checks a command can run, and they touch different files, so they run side by side. U3 stays with the driver: its parts share the order of the camera effects.

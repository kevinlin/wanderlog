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

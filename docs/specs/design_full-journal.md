# Wanderlog Phase 7 - Design Document

Design for [requirements_full-journal.md](requirements_full-journal.md): a reading view inside the trip page that shares the live map. It builds on the rail rule and the media strip in [design_timeline-rail.md](design_timeline-rail.md).

## Approaches

| Approach | Trade-off |
|----------|-----------|
| A. A separate page with its own map | Isolated from the trip page, but it needs a second map component and loads Google Maps again on every visit. The selection, the stop flight and the entry marker would be built twice. |
| **B. A view of `TripPage` that keeps `MapContainer` mounted (picked)** | Reuses the map, the markers and the selection state. The cost is a small change in `MapContainer`, because this is the first caller that changes the stop and the selection in one step. |
| C. A full-window overlay without a map | The least code, but it loses place. |

## Design Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Route | One route, `/trips/:tripId/journal?`, with an optional static segment. `TripPage` reads `useMatch('/trips/:tripId/journal')` | One route object keeps one `TripPage` instance, so the map is never unmounted between the two views. |
| Activities panel and timeline strip | Unmounted in the full journal | A hidden panel would keep a second copy of each thumbnail in the page, and the viewer returns focus to the first one it finds. On return, the panel already opens the Journal tab when a done item is selected. It now does the same for a selected entry. |
| Scroll | The document scrolls. The map is `position: fixed` on the right | Space, Page Down, find-in-page and scroll restoration work without extra code. |
| Reading position | One `IntersectionObserver` with a zero-height band 35% down the window, over every event and loose-photo block | It feeds both the day list and the map. CSS `scroll-target-group` is not in Firefox or Safari and can't drive the map. |
| Jumps | Instant, with no smooth scroll | A smooth scroll across the trip would pull in every lazy photo on the way. |
| Settle time | The map follows 200ms after the reading position last changed | The map stays still during a scroll. |
| Signed URLs | One query per day | The query key is the list of paths. With one key for the trip, deleting one photo would re-sign and download every photo again. |
| Visits | Read-only | See the requirements. The way to edit one is short: read it, go "Back to map", and the panel opens on its card. |

## Rail Helpers

`src/utils/journalUtils.ts` (pure, invariant-5 import rules) gains:

```ts
export interface JournalChapter {
  days: JournalDay[];
  stop?: TripBase; // absent for the "No date" group
}

// Consecutive trip-scope days filed under one stop. A stop can own two chapters
// when another stop's dates sit inside its own.
export const buildChapters = (trip: TripData): JournalChapter[];

// The one stop an event belongs to. An entry's own link wins, then the date rule.
export const eventStopId = (stops: TripBase[], event: RailEvent): string | undefined;
```

- A day's stop is the last of `memberStopIds(stops, undefined, date)`: the later covering stop, or the nearest stop when none covers the date.
- `eventStopId` returns a visit's `stopId`. For an entry it is the last of `memberStopIds(stops, entry.stop_id, entry.date)`.
- `buildJournalDays` is unchanged, so the export manifest is too.

`formatDateRange` moves from `TripLibraryCard.tsx` to `src/utils/dateUtils.ts`, because the header needs it too.

## Components

### `TripPage`

- `isJournalOpen = Boolean(useMatch('/trips/:tripId/journal'))`.
- The map's wrapper stays the same element in both views, and only its classes change: `h-screen w-full` on the trip page, `invisible fixed inset-y-0 right-0 h-screen w-full lg:visible lg:w-[36%]` in the full journal. `invisible` takes the covered markers out of the tab order on a small screen.
- In the full journal, `JournalStory` renders in place of `TimelineStrip` and `ActivitiesPanel`. `UserMenu`, the toast and the status indicators stay.
- Marker clicks go to the story first. `handleActivitySelect` calls `scrollToStoryItem(id)`, and `handleStopSelect` calls `scrollToStoryStop(id)`. Each returns false when the story isn't open or doesn't hold the target, and then the existing code runs. A visited marker is always selected, never toggled off.

### `JournalStory` (`src/components/Journal/JournalStory.tsx`)

Props: `trip`, `tripId`. It reads and dispatches `AppStateContext` directly, like `ActivitiesPanel`.

```
+--------------+--------------------------------------+------------------+
| <- Back to   |  Chongqing and Chengdu               |              (K) |
|    map       |  11 - 21 Dec 2026 · 42 moments · ... |                  |
|              |                                      |                  |
| [CQ] Chong.. |  [CQ] Chongqing                      |    live map,     |
|   Fri 11 Dec |       Fri 11 Dec to Mon 14 Dec       |    fixed         |
|  *Sat 12 Dec |                                      |                  |
|   Sun 13 Dec |  Sat 12 Dec                          |                  |
| [CD] Chengdu |  (v) Hongya Cave                     |                  |
|   Mon 14 Dec |   |  09:40 · 1h 30m                  |                  |
|              |   |  Note in full, 16px, 65ch        |                  |
|              |   |  [ photo      ][ photo   ]       |                  |
|              |  (o) Drone show ...                  |                  |
+--------------+--------------------------------------+------------------+
```

- **Frame.** `<main>` is white, `relative z-10 min-h-screen lg:mr-[36%]`. From `lg` it is a grid: day list 11rem (13rem from `xl`), then the text. The text column is at most 48rem wide. It ends with `pb-[60vh]`, so the last event can reach the reading line.
- **Day list.** `<nav aria-label="Days">`, sticky, own scroll. "Back to map" is its first link and is the only part shown below `lg`. Day links are `<Link replace to={{ hash }}>`, 44px tall. The current one has `aria-current="true"`, ink semibold text and an `alpine-teal/10` fill, and is kept in view with `scrollIntoView({ block: 'nearest' })`.
- **Headings.** `h1` trip name (Display). `h2` stop name (Display) beside its colour tile, with its dates and the accommodation name. `h3` day (Headline), followed by "Chongqing to Chengdu" when `stopIds` holds more than one. `h4` event title (Title).
- **Events.** The rail, `VisitNode` and `EntryNode` come from `JournalDaySection`, which now exports the two nodes. There are no cards: the text sits on the white page. Visit times are `emerald-700` and entry times `gray-600`, as in the tab. A title is a button when the event has coordinates. The selected event's node gets a sky ring, and its row `aria-current="true"`.
- **Actions.** `JournalEntryActions` under an entry, transparent for a fine pointer until the row is hovered or holds focus. `JournalMediaActions` go to the viewer.
- **Day sections** are their own component, because each calls `useMediaSigning([day])`.

Reading position to map:

| Being read | Dispatch |
|------------|----------|
| Any unit whose stop differs from `currentBase` | `SELECT_BASE` with that stop, first |
| Visit with coordinates | `SELECT_ACTIVITY` |
| Entry with coordinates | `SELECT_JOURNAL_ENTRY` |
| Anything else | `SELECT_JOURNAL_ENTRY` with null, which clears both |

A loose block's stop is its chapter's stop. The follow effect depends on the reading key alone, so a background refetch does not undo a click.

Hash: an effect on `location.key` finds the element whose id is the hash, focuses it without scrolling, then scrolls it into view. Day sections carry `id={date}` (`undated` for the last group), `tabIndex={-1}` and a scroll margin. With no hash it focuses `<main>`. Events have a scroll margin of 30vh, so a marker click puts the event on the reading line and the follow effect agrees with it.

### Shared pieces

- `useMediaSigning(days)` in `src/components/Journal/useMediaSigning.ts` takes over the path collection and the loading flag from `JournalTab`, and returns `MediaSigning`. Both views call it.
- `JournalNotice` holds the "not loaded" and empty lines for both views.
- `MediaStrip` gains `large`. Each item becomes a `figure` in a wrapping flex row with `flex: r 1 (r × 220px)` and `max-width: r × 480px`, where r is width over height, or 4/3. Items in a row then share a height, and one alone grows to at most 480px. A `figcaption` shows the caption. The thumbnail keeps its loading, failure and viewer behaviour.
- `JournalTab` gains the link, `hidden lg:flex`.

### `MapContainer`

1. When the stop changes together with a selection, the hop lands on the selected place, and the selection's own pan is skipped. Before, the two camera moves would compete.
2. A pick during a hop ends the hop and counts as the landing. Before, the hop's next frame pulled the camera back.
3. `centerAndZoomOnLocation` uses `applyCamera` under reduced motion.

## Testing

| File | Cases |
|------|-------|
| `journalUtils.test.ts` | Chapters: a shared day goes to the later stop; a date before the trip, in a gap and after it; a stop inside another gives A, B, A; undated last with no stop. `eventStopId`: linked entry, unlinked entry on a shared day, broken link, visit |
| `JournalStory.test.tsx` | Every stop's days in order, each event once; heading levels; note in full; counts; day links and hash focus; reading position marks the day and, after the settle time only, dispatches the table above; a click selects; a refetch keeps a clicked selection; empty and not-loaded lines; tidy controls present and disabled offline |
| `MediaStrip` (in `JournalStory.test.tsx`) | Proportions from the stored size, the 4:3 fallback, captions |
| `JournalTab.test.tsx` | The link targets today, then the first day, then no day |
| `ActivitiesPanel.test.tsx` | Opens on Journal when an entry is selected |
| `TripPage.test.tsx` | Both addresses share one map instance; panel and strip are absent in the full journal; a marker click with and without a story target |
| `MapContainer.test.tsx` | A stop and a place selected together hop once, to the place; the same for an entry; a pick during a hop cancels it and shows the places; reduced motion uses `moveCamera` |

Existing tests change only in their harness: `JournalTab` and `ActivitiesPanel` now need a router around them.

**Browser gate** (local stack, seeded trip with two stops, a shared day, 20 or more photos of mixed shapes, a video and an undated visit): 1440x900, 1024x768 and 390x844. It covers the way in and back with the map kept, the map following across stops, day jumps, reload on a day's address, the viewer and its focus return, a caption edit, offline, reduced motion, and keyboard use.

## Changelog

- 2026-12-24: first version.

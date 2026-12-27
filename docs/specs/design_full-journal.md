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
| Activities panel and timeline strip | Unmounted in the full journal | A hidden panel would keep a second copy of each thumbnail in the page, and the viewer returns focus to the first one it finds. On return the panel opens on Journal. Open forms are modal, so no draft can be open when the link is clicked. |
| Scroll | The document scrolls. The map is `position: fixed` on the right | Space, Page Down, find-in-page and scroll restoration work without extra code. |
| Reading position | Measured on each scroll: the first event or loose-photo block whose bottom is below a line 35% down the window | It feeds both the day list and the map. An `IntersectionObserver` was built first and dropped in the browser gate: a jump can put the line on a heading, where no row crosses it. CSS `scroll-target-group` is not in Firefox or Safari and can't drive the map. |
| Jumps | Instant, with no smooth scroll | A smooth scroll across the trip would pull in every lazy photo on the way. |
| Settle time | The map follows once the page has been still for 200ms, timed from the last scroll event | Timed from the last change of event, a slow scroll through one tall photo would move the map (spec review). |
| Address | The settled day goes into the hash with `history.replaceState`, past the router. At the top of the page the hash is removed | A reload, Back and a copied link then open where the reader was. Through the router it would count as a jump. |
| Stop markers | They go to the stop's first event | A shared day opens a chapter with an event of the stop before, so a jump to the chapter would send the map back there. A stop can also own two chapters, or none (spec review). |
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

- A day's stop is the member of `memberStopIds(stops, undefined, date)` with the latest start date: the covering stop that starts last, or the nearest stop when none covers the date. It goes by date because an import can store its stops in any order.
- `eventStopId` returns a visit's `stopId`. For an entry it applies the same rule to `memberStopIds(stops, entry.stop_id, entry.date)`.
- `buildJournalDays` is unchanged, so the export manifest is too.

`formatDateRange` moves from `TripLibraryCard.tsx` to `src/utils/dateUtils.ts`, because the header needs it too.

## Components

### `TripPage`

- `isJournalOpen = Boolean(useMatch('/trips/:tripId/journal'))`.
- The map's wrapper stays the same element in both views, and only its classes change: `h-screen w-full` on the trip page, `invisible fixed inset-y-0 right-0 h-screen w-full lg:visible lg:w-(--map-width)` in the full journal. `invisible` takes the covered markers out of the tab order on a small screen.
- In the full journal, `JournalStory` renders in place of `TimelineStrip` and `ActivitiesPanel`. `UserMenu`, the toast and the status indicators stay.
- Marker clicks go to the story first, through a ref with `showItem(id)` and `showStop(id)`. Each returns false when the story doesn't hold the target, and then the existing code runs. A visited marker is always selected, never toggled off.
- `ActivitiesPanel` gets `initialTab`: `journal` once the full journal has been open on this page. It passes the selected entry to `JournalTab`, which scrolls to it before today. A selected visit already scrolls into view. The search box starts from `poiSearch.query`, because the results outlive the panel.
- `ProtectedRoute` keeps the hash in the address it returns to after sign-in.

### `JournalStory` (`src/components/Journal/JournalStory.tsx`)

Props: `ref`, `trip`, `tripId`. It reads and dispatches `AppStateContext` directly, like `ActivitiesPanel`.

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

- **Frame.** `<main>` is white, `relative z-10 min-h-screen lg:mr-(--map-width)`. From `lg` it is a grid: day list 11rem (13rem from `xl`), then the text. The text column is at most 48rem wide. It ends with `pb-[60vh]`, so the last event can reach the reading line.
- **Day list.** `<nav aria-label="Days">`, sticky, own scroll. "Back to map" is its first link and is the only part shown below `lg`. Day links are `<Link replace to={{ hash }}>`, 44px tall. The current one has `aria-current="true"`, ink semibold text and an `alpine-teal/10` fill, and is kept in view by setting the list's own `scrollTop`, because `scrollIntoView` could move the page too.
- **Headings.** `h1` trip name (Display). `h2` stop name (Display) beside its colour tile, with its dates and the accommodation name. `h3` day (Headline), followed by "Chongqing to Chengdu" when `stopIds` holds more than one. `h4` event title (Title).
- **Events.** The rail, `VisitNode` and `EntryNode` come from `JournalDaySection`, which now exports the two nodes. There are no cards: the text sits on the white page. Visit times are `emerald-700` and entry times `gray-600`, as in the tab. A title is a button when the event has coordinates. The selected event's node gets a sky ring, and its row `aria-current="true"`.
- **Ink.** `.story-rail` in `index.css` paints the rail with a gradient fixed to the window: teal above 35vh, gray below. It must match `READING_LINE`. It needs no scroll listener, but a transform on any ancestor unpins it, so `.threshold-enter` fills backwards only. Browsers on iPadOS and iOS don't pin backgrounds, so it is limited to `pointer: fine` from `lg`.
- **Anniversary.** `StoryAnniversary` under the header compares month and day with `useTripToday`, and links to the day like the day list does.
- **Actions.** `JournalEntryActions` beside an entry's title, transparent for a fine pointer until the row is hovered or holds focus. Below `lg` they sit under the text. `JournalMediaActions` go to the viewer.
- **Day sections** are their own component, because each calls `useMediaSigning([day])`. They sit flat beside the chapter headers, each with its own key. Nested in a chapter keyed by its first day, they would remount and sign again when that day empties.

Reading position to map:

| Being read | Dispatch |
|------------|----------|
| Any unit whose stop differs from `currentBase` | `SELECT_BASE` with that stop, first |
| Visit with coordinates | `SELECT_ACTIVITY` |
| Entry with coordinates | `SELECT_JOURNAL_ENTRY` |
| Anything else | `SELECT_JOURNAL_ENTRY` with null, which clears both |
| The sign-off (`end`) | Nothing. `onEndChange(true)` tells `TripPage`, which passes `isWholeTrip` to `MapContainer` |

A loose block's stop is its chapter's stop. Only a scroll starts the settle timer, so a refetch moves nothing. A click on a title or a marker selects at once. A day jump leaves the selection to the settle timer, because on a reload `TripPage` sets its starting stop in the same commit and would clear it. Both hold their event as the one being read. The next scroll after that settle measures again. A marker with nothing in the journal holds too, so a waiting follow can't take the map back.

A tidy edit can give the event being read another stop or place, or delete it. The units effect compares its target with the one last followed, and starts the settle timer when they differ.

An activity and a waypoint are told apart by id alone, as in `AppStateContext`. Every id is a random UUID, so two never match (diff review). Visit coordinates of exactly 0 are not handled apart from others. `MapContainer` already treats them as missing, and no visit has them.

Hash: an effect on `location.key` finds the element whose id is the hash, focuses it without scrolling, then scrolls it into view. Day sections carry `id={date}` (`undated` for the last group), `tabIndex={-1}` and a scroll margin. With no hash it focuses `<main>`. Events and loose blocks have a scroll margin of 34vh, just over the reading line. Near the top of the page the line can still rest on a neighbour, which is why a click holds.

### The split

- `TripPage` holds the reader's `mapShare` (a percentage of the window, from `viewStateStorage`). The limit is `maxShare = min(60, floor(100 - 48000 / width))`, with `width` from `useScreenSize`, and the share in effect is `min(mapShare, maxShare)`. The page root carries it as one CSS variable, `--map-width`. The map wrapper, `<main>`'s right margin, the sync pill and the divider all read that variable, so they can't disagree.
- `SplitHandle` (`src/components/Layout/SplitHandle.tsx`) is the divider: `role="separator"`, `aria-orientation="vertical"`, focusable, with `aria-valuenow`, `aria-valuemin` and `aria-valuemax`. Props: `label`, `max`, `min`, `onChange(share)`, `value`. It works out the share from the pointer's x and `document.documentElement.clientWidth`, which leaves out a scrollbar. It uses pointer capture, so a drag over the map or past the window's edge keeps working.
- `getJournalMapShare` and `setJournalMapShare` in `viewStateStorage.ts` follow the file's pattern. A missing, unreadable or out-of-range value (25 to 60) gives 40.
- `JournalStory` is wrapped in `memo`, so a change of width alone does not render its photos again.
- **Keeping the place.** A new width moves every row, and browsers switch their own scroll anchoring off when a margin on the way to the row changes (measured in Chrome: the row moved 1,180px). `JournalStory` owns the correction. It notes which heading, paragraph or photo of the row being read is on the reading line, and how far into it the line is, as a share of its height. Not the whole row, because photos in it re-wrap at another width (diff review). A `ResizeObserver` on `<main>` scrolls so that the same point is back on the line. At the very top of the page it does nothing, and at either end the page can only scroll so far.
- **Holding.** A click, a jump or a new width makes a scroll of its own. `heldAt` keeps the scroll position it left the page at, and a scroll event at that position does not measure. Any other position is the reader's scroll and ends the hold at once. A flag held for 200ms instead would drop a scroll that follows straight after (diff review).

### The three places

One follow, one camera move. A follow hands over a new list, and nothing else moves the camera while the journal has it.

- `keysAround(rows, key)` in `journalUtils.ts` takes the rows of the page in order, as `[key, event?]`, and returns the keys of up to three placed events: the nearest before, the row itself, and the nearest after. A row without a place gives its two neighbours, and an unknown key gives none. `eventPlace(event)` returns the coordinates, or undefined when either is missing or 0. It replaces `hasPlace`.
- `JournalStory` gets `onFollow(keys | null)`. `select` calls it with `keysAround` in the same tick as its dispatches. It calls it with null, and `onEndChange(false)`, when a marker or a stop has nothing in the journal, and on unmount: the camera is then the trip page's again. The sign-off doesn't call it.
- Its `targetOf` now holds the stop, the three keys and their coordinates. A tidy edit that changes any of them starts the settle timer, and the follow that comes from it moves the map once.
- `TripPage` keeps the keys (never the events: invariant 1) and passes them to `MapContainer` as `storyKeys`. `MapContainer` looks the events up in the trip on each render, so an edited or deleted event never leaves an old marker, and a key that is gone is passed over. `TripPage` passes null and `isWholeTrip={false}` as soon as the address leaves the journal, so both end in one commit.
- In the full journal a stop marker without a chapter changes the stop at once, without the page-turn, so leaving the story and changing the stop are one commit too.

`MapContainer` has three modes: *whole trip* (`isWholeTrip`), *story* (`storyKeys` is not null) and *trip page*. The effects run in this order in a commit:

| Effect | When | Camera |
|--------|------|--------|
| Mode | Into the whole trip | Glide to every stop, then the retrace |
| Mode | Out of the whole trip, or from story to trip page | Forgets the last stop, so the hop effect below runs |
| Hop | The stop changed or was forgotten. Never in the whole trip, where it only marks the stop as seen | Story: lands on the view of the three places. Otherwise on the selected place, or the stop, at zoom 14. The pulse travels to the place itself. It marks the list and the selection as dealt with |
| Story | A new list that the hop did not deal with | Glide to the view of the three places. An empty list moves nothing; when the stop changed too, the hop above has gone to that stop |
| Selection, entry | Trip page only | As before. In the other modes they only mark the selection as dealt with |

- Each move ends the one before it and publishes the landing, as `centerAndZoomOnLocation` does. A pin from a place search still moves the camera directly, and the next follow takes it back.
- **Resizing.** A `ResizeObserver` on the map's own element fits the story or the whole trip again at once, with no animation. Google fires no event for it (tested). It ends a flight or a retrace where it stands. It ignores its first call and calls without a new size.
- **The view** is `overviewCamera(points, width, height, options)`, which gains `maxZoom` (12 by default, 16 for the story, 14 for one place) and `labelPx`, room kept free on the right for the current name (0 by default). For the story it is 180, which with the 56px margin fits a name pill at its full 190px, or 40% of the map if that is less. So on a map narrower than about 450px a long name can run under the edge. Points on both sides of the 180th meridian are fitted the short way round.
- **`glideCenter(from, to, fromZoom, toZoom, zoom, e)`** in `mapCamera.ts` moves the centre so that what is on screen glides to its new spot. Zooming out is `pullBackCenter(from, to, zoom, toZoom, e)`. Zooming in is the same move played backwards: `pullBackCenter(to, from, zoom, fromZoom, 1 - e)`. `showWholeTrip` and the story share one `glideTo`. A hop in the story glides without its arc when the zoom changes by more than one level. On the trip page a hop is as it was.
- **Markers.** The viewed stop's places, plus visits in the list from other stops, which wait for the landing like the rest. Entries in the list get a `JournalFace`, which gains `isSelected`, and a click that goes to `showItem`. No marker in the list becomes a dot. The whole-trip view hides the entries and the outline, as before. The plan's "Next" tab is off in the story, because it names the next *planned* place and not the next one on the page.

### Shared pieces

- `useMediaSigning(days)` in `src/components/Journal/useMediaSigning.ts` takes over the path collection and the loading flag from `JournalTab`, and returns `MediaSigning`. Both views call it.
- `JournalNotice` holds the "not loaded" and empty lines for both views.
- `MediaStrip` gains `large`. Each item becomes a `figure` in a wrapping flex row with `flex: r 1 (r × 220px)` and `max-width: r × 480px`, where r is width over height, or 4/3. Items in a row then share a height, and one alone grows to at most 480px. A `figcaption` shows the caption. The thumbnail keeps its loading, failure and viewer behaviour.
- `useSignedMediaUrls` gives its one refresh back when the URLs reach 50 minutes, and the viewer reports a photo that fails to load. Both close a Phase 6 gap that a page left open for hours would hit.
- `JournalTab` gains the link, `hidden lg:flex`.

### `MapContainer`

1. When the stop changes together with a selection, the hop lands on the selected place, and the selection's own pan is skipped. Before, the two camera moves would compete.
2. A pick during a hop ends the hop and counts as the landing. Before, the hop's next frame pulled the camera back.
3. `centerAndZoomOnLocation` uses `applyCamera` under reduced motion.
4. `isWholeTrip` pulls the camera back to every stop and place. Leaving it clears the last stop the hop effect saw, so that effect flies back to the selected place or the stop. The selection itself is kept, and only its pin is hidden, because "Back to map" opens on it. The zoom is computed in `overviewCamera`, because `fitBounds` cuts and never says where it will land.

## Testing

| File | Cases |
|------|-------|
| `journalUtils.test.ts` | `keysAround`: middle, first, last, past rows with no place, a loose block, an unknown key. `eventPlace`: visit, entry, missing, 0. Chapters: a shared day goes to the later stop; a date before the trip, in a gap and after it; a stop inside another gives A, B, A; undated last with no stop. `eventStopId`: linked entry, unlinked entry on a shared day, broken link, visit |
| `JournalStory.test.tsx` | Every stop's days in order, each event once; heading levels; note in full; counts; day links and hash focus; reading position marks the day; dispatches follow the table above, and only after stillness; a click beats a waiting follow; a marker's event and a stop's first event; the address follows; a refetch keeps a clicked selection; empty and not-loaded lines; tidy controls present and disabled offline |
| `MediaStrip` (in `JournalStory.test.tsx`) | Proportions from the stored size, the 4:3 fallback, captions |
| `JournalTab.test.tsx` | The link targets today, then the first day, then no day; opens at a selected entry |
| `ActivitiesPanel.test.tsx` | Opens on the tab it is given; keeps the search words |
| `ProtectedRoute.test.tsx` | Keeps the day through sign-in |
| `useSignedMediaUrls.test.tsx`, `MediaViewer.test.tsx` | A second refresh once the URLs are old; a failed photo is reported and shown again with a fresh URL |
| `TripPage.test.tsx` | Both addresses share one map instance; panel and strip are absent in the full journal; a marker click with and without a story target |
| `SplitHandle.test.tsx`, `viewStateStorage.test.ts` | Drag, limits, keys and ARIA values; default, round trip, bad and out-of-range values |
| `mapCamera.test.ts` | `maxZoom`, `labelPx`; `glideCenter` starts and ends on its points in both directions; the origin stays inside the window while it zooms out, and the destination while it zooms in, checked in pixels at steps along the way |
| `MapContainer.test.tsx` | The story: a new list glides once to the fitted view; a stop and a list together hop once to it; a neighbour in another stop is drawn and is no dot; entry neighbours are drawn, unselected, and clickable; an empty list moves nothing; leaving for the trip page hops once at zoom 14; out of the whole trip hops once to the story's view; a resize fits at once, ends a flight, and does not restart the retrace. A stop and a place selected together hop once, to the place; the same for an entry; a pick during a hop cancels it and shows the places; reduced motion uses `moveCamera` |

Existing tests change only in their harness: whatever renders `JournalTab` now needs a router around it.

**Browser gate** (local stack, seeded trip with two stops, a shared day, 20 or more photos of mixed shapes, a video and an undated visit): 1440x900, 1024x768 and 390x844. It covers:

- the way in and back with the same map element, and the panel on Journal at the selected card
- the map following across stops, a slow scroll inside one tall photo, and a marker click while a follow waits
- a stop marker, a day jump, a reload, Back from the trip page, and a day link opened signed out
- the viewer and its focus return, and deleting a photo without new requests for other days
- the split: 60:40 on a clean device, drag, keys, limits, reload, and a window with a classic scrollbar. After each: the reading line within 8px of the same point, the same day in the address, and the three pins inside the map
- the three pins at least 56px from the map's edges and the current name not cut off: in one stop, across two stops, at both ends of the trip, and on a loose block
- page height before and after photos load, offline, reduced motion, keyboard use, and a Lighthouse accessibility audit

## Changelog

- 2026-12-24: the page gets an ending, with the whole trip on the map.
- 2026-12-24: first version. Revised after the spec review: stillness timed from the last scroll, clicks hold, markers go to events, the address follows the reader, the way back is defined. Revised after the browser gate and the diff review: the reading position is measured, clicks and day jumps hold, tidy edits are followed, days keep their own keys.
- 2026-12-26: 60:40 split with a divider, and a map view that holds the previous, current and next place (4.2.0). The spec review replaced a table of camera cases with "one follow, one move". The browser check found that Google fires no resize event. The diff review and the gate changed how the place is kept and held, the room for names, the date line, and the "Next" tab.
- 2026-12-27: the rail inks in up to the reading line, and the header offers the day the trip had on this date.

# Wanderlog Phase 7 - Requirements Document

## Introduction

The Journal tab from Phase 6 shows one stop at a time in a 384px panel. Photos are about 110px wide there, and a reader has to switch stops to follow the trip. That works on the road. It does not work at home, when the family sits at a desk and wants to read the whole trip back.

Phase 7 adds the **full journal**: a full-window view of the whole trip, day by day, with large photos and notes at reading size. The live map stays beside the text and follows the reader.

The readers are the family at a desk, during the trip or after it. Phases 1-6 carry over unchanged except where a requirement below says otherwise.

## Scope Decisions

The owner asked for an autonomous run, so these are the builder's calls. Changing one reopens the spec.

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Where it lives | A view of the trip page at `/trips/:tripId/journal`, which keeps the running map (approach B) | Phase 6 rejected a separate page because it loses the map. Approach A, a separate page with its own map, needs a second map component and a new map load on each visit. Approach C, a full-window photo gallery, has no map, and PRODUCT.md asks every screen to look like a trip. |
| Meaning of "full-screen" | The view fills the browser window. It does not call the browser's Fullscreen API | F11 already does that, and a page keeps the address bar, so a day can be linked. |
| Scope of the content | The whole trip in one scroll, grouped by stop, then by day | One stop at a time is what the tab already does. |
| Map behaviour | The map follows the event being read. A click on an event or on a marker also works | A reader's hands are on the scroll wheel, so place has to come without a click. |
| Width of the map | 40% of the window by default, and the reader can change it (owner, 2026-12-26) | The first release fixed it at 36%. |
| How far the map zooms | Far enough to show the previous, current and next place together (owner, 2026-12-26) | At a fixed zoom the reader saw one place and could not tell where the day came from or goes next. |
| Editing | Entries, photos and videos keep their Phase 6 tidy controls. Visits are read-only here | The entry and media controls are self-contained and can be reused as they are. A visit is a plan item, and its controls (untick, reorder, delete) belong with the plan. |
| Small screens | The link shows from 1024px up. The address still works on a phone, as one column without the map or the day list | The request is for desktop. A link shared in the family chat must still open on a phone. |

**Left out:** a slideshow across the whole trip, printing, PDF, public sharing, a cover photo, search, and filters. Nobody asked for them.

## Glossary

The Phase 6 terms apply (entry, visit, event, media, day photo). New terms:

- **Full journal**: the full-window view.
- **Chapter**: consecutive days filed under one stop.
- **Reading line**: a line 35% down the window. The event on it, or the next one below it, is the one being read.

## Requirements

### 1. Open and Leave

**User Story:** As a family member at a desk, I want to go from the Journal tab to the whole trip and back, so that I don't lose my place.

1. On a window at least 1024px wide, the Journal tab shows a "Read the whole trip" link above its content.
2. The link opens the full journal at today when the tab shows a day for today, and otherwise at the first day the tab shows.
3. The view has its own address, and the address names the day being read. A reload, the browser's Back button and a link sent to another family member open at that day. The day survives a password sign-in. Google sign-in returns to the app's start page, as it does for every link today. A day with nothing in it opens the top of the page.
4. "Back to map" returns to the trip page without reloading the map. The stop and the place last read stay selected. On a desktop the panel opens on the Journal tab, at the selected visit or entry. The place search still shows the words behind its results.
5. A trip with no stops shows the existing "No stops yet" screen at this address.

### 2. Read the Trip

**User Story:** As a reader, I want the whole trip in order with large photos, so that I can relive it without switching stops.

1. The view shows every day that has something in it, oldest first, then the "No date" group. Order inside a day follows the Phase 6 rail rule, and each event and media item appears once.
2. Days are grouped into chapters. A day that two stops share is filed under the one that starts last, where the family slept that night, and its heading names both stops. A date outside every stop follows the Phase 6 nearest-stop rule.
3. The header shows the trip name, its dates, and the number of moments, photos and videos, leaving out a zero. On the date of a journal day in a later year, by the trip's clock, a link under it says how long ago that was and which stop the trip was in, and jumps to the day. A day outside every stop's dates doesn't count.
4. An event shows its title, time, duration, note in full, place, and, for an entry, its source. A visit and an entry stay distinguishable without colour.
5. Photos and video posters keep their proportions. Several share a row, and none is taller than 480px. Captions show under them. Items with no stored size use 4:3.
6. A click on a photo or video opens the Phase 6 viewer.
7. Notes are 16px in a column at most `65ch` wide.
8. The empty state and the "not loaded yet" state use the Journal tab's wording.

### 3. Find a Day

**User Story:** As a reader, I want to jump to a day, so that I can find the pandas without scrolling through the whole trip.

1. A list of chapters and their days stays in view beside the text. Each chapter carries its stop's timeline colour and initials.
2. A click on a day jumps to it at once and moves keyboard focus there. The map then selects its first event. It does not add an entry to the browser history. The day stays marked until the reader scrolls on, even when it is too short to reach the reading line.
3. The list marks the day being read, and says so to screen readers. The marked day stays visible when the list is longer than the window.

### 4. Map Follows the Story

**User Story:** As a reader, I want to see where each thing happened, so that the journal stays tied to places.

1. When the reader stops on an event with a place, the map selects that event's marker. It zooms in or out until the place before it, the place itself and the place after it are all in view.
   - "Before" and "after" follow the order of the page. An event with no place is passed over, up to the nearest one that has a place. The first and the last placed event have one neighbour.
   - A neighbour can be in another stop, and the map then zooms out to show both. When the event itself is in another stop than the last one, the map flies there as it does on the timeline strip.
   - All three markers are drawn, whichever stop they belong to and whether they are visits or entries, and none of them shrinks to a dot. The current one keeps its outline and name.
   - The three pins keep at least 56px from the edges of the map, and the current one has room for its name on a map at least 450px wide. Two events at one place share a spot, with the current one on top.
   - Places close together do not zoom in past a street-level view (zoom 16). A trip with one placed event shows it at the usual zoom 14.
   - A visit or an entry stored at latitude or longitude 0 has no place. That is how an unknown location is stored.
2. When the reader stops on something with no place, the map selects nothing and shows the places before and after it. In a trip with no places at all it shows the stop.
3. The map moves once for each event it follows, and it starts only when the page has been still for 200ms. A click on an event, a marker or a day wins over a move that is still waiting.
4. A click on the title of an event that has a place selects it on the map.
5. A click on the marker of a visited activity or waypoint scrolls to its event and selects it. A click on a stop's marker scrolls to the first thing in the journal that belongs to that stop. Markers with nothing in the journal act as they do on the trip page. An entry's marker shows while the entry is the current, previous or next one, and a click on it works in the same way.
6. The event selected on the map is marked in the text. With a mouse, on a window at least 1024px wide, the rail above the reading line takes the color of the map's route.
7. Under reduced motion the map jumps and does not glide.
8. Below the last day a sign-off says that the trip is over, or that this is the trip so far, and links back to the first day. When the reader stops there, the map shows the whole trip. Once every stop is past, it also retraces the route one time. Scrolling back up, or "Back to map", returns to the last place read.

9. "Back to map" returns to the trip page's own view: the last place read, or its stop, at the usual zoom.

### 5. Tidy and Offline

1. An entry shows Edit and Delete when the pointer or the keyboard focus is on it. The viewer carries the Phase 6 media controls. When a photo is deleted or moved, the photos of other days are not signed or downloaded again.
2. Offline, the text stays readable, thumbnails fall back to placeholders, and the tidy controls are disabled, as in the tab.
3. The view adds no database change, no new write, and nothing to the offline cache. The agent is unaffected.

### 6. Quality

1. WCAG 2.1 AA, checked by a Lighthouse accessibility audit with no failures and by a keyboard pass: every control is reachable, focus is visible, and headings are in order under one `h1`.
2. Photos load as they come near the window, and their space is reserved: the page is the same height before and after they load.
3. The release is 4.1.0, recorded in `CHANGELOG.md`. The split and the three-place view are 4.2.0.

### 7. Share the Window

**User Story:** As a reader, I want to decide how much of the window the map takes, so that I can favour the photos or the places.

1. The text side, day list included, takes 60% of the window and the map takes 40%.
2. A divider between them can be dragged. The map can take from 25% to 60%. The text side always keeps about 480px, so in a narrow window the limit is lower.
3. The divider is a keyboard control. Left widens the map by 2% and Right narrows it. Home goes to the narrowest map and End to the widest. A screen reader hears its name, its value and the limits that apply in this window.
4. The width is remembered on the device, for every trip. A narrow window can show less than the remembered width without forgetting it.
5. While the width changes, the point of the text or photo that is on the reading line stays there, to within 8px, unless the page is at its top or its end. The day in the address and the selection do not change. The map keeps its three places in view.
6. Below 1024px there is no map and no divider.

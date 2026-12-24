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
| Editing | Entries, photos and videos keep their Phase 6 tidy controls. Visits are read-only here | The entry and media controls are self-contained and can be reused as they are. A visit is a plan item, and its controls (untick, reorder, delete) belong with the plan. |
| Small screens | The link shows from 1024px up. The address still works on a phone, as one column without the map or the day list | The request is for desktop. A link shared in the family chat must still open on a phone. |

**Left out:** a slideshow across the whole trip, printing, PDF, public sharing, a cover photo, search, and filters. Nobody asked for them.

## Glossary

The Phase 6 terms apply (entry, visit, event, media, day photo). New terms:

- **Full journal**: the full-window view.
- **Chapter**: consecutive days filed under one stop.
- **Reading line**: a line 35% down the window. The event that crosses it is the one being read.

## Requirements

### 1. Open and Leave

**User Story:** As a family member at a desk, I want to go from the Journal tab to the whole trip and back, so that I don't lose my place.

1. On a window at least 1024px wide, the Journal tab shows a "Read the whole trip" link above its content.
2. The link opens the full journal at today when the stop contains today, and otherwise at the first day the tab shows.
3. The view has its own address. A reload, the browser's Back button and a link sent to another family member all work. The address can name a day.
4. "Back to map" returns to the trip page without reloading the map. The stop and the place last read stay selected, and the panel opens on the Journal tab when a visit or an entry is selected.
5. A trip with no stops shows the existing "No stops yet" screen at this address.

### 2. Read the Trip

**User Story:** As a reader, I want the whole trip in order with large photos, so that I can relive it without switching stops.

1. The view shows every day that has something in it, oldest first, then the "No date" group. Order inside a day follows the Phase 6 rail rule, and each event and media item appears once.
2. Days are grouped into chapters. A day that two stops share is filed under the later stop, where the family slept that night, and its heading names both stops. A date outside every stop follows the Phase 6 nearest-stop rule.
3. The header shows the trip name, its dates, and the number of moments, photos and videos.
4. An event shows its title, time, duration, note in full, place, and, for an entry, its source. A visit and an entry stay distinguishable without colour.
5. Photos and video posters keep their proportions. Several share a row, and none is taller than 480px. Captions show under them. Items with no stored size use 4:3.
6. A click on a photo or video opens the Phase 6 viewer.
7. Notes are at least 16px, with lines of at most 65 characters.
8. The empty state and the "not loaded yet" state use the Journal tab's wording.

### 3. Find a Day

**User Story:** As a reader, I want to jump to a day, so that I can find the pandas without scrolling through the whole trip.

1. A list of chapters and their days stays in view beside the text. Each chapter carries its stop's timeline colour and initials.
2. A click on a day jumps to it at once and moves keyboard focus there. It does not add an entry to the browser history.
3. The list marks the day being read, and says so to screen readers. The marked day stays visible when the list is longer than the window.

### 4. Map Follows the Story

**User Story:** As a reader, I want to see where each thing happened, so that the journal stays tied to places.

1. When the reader stops on an event with a place, the map selects that event's marker and centres on it. If the event belongs to another stop, the map flies there, as it does on the timeline strip.
2. When the reader stops on something with no place, the map keeps the right stop and selects nothing.
3. The map does not move while the reader is still scrolling.
4. A click on the title of an event that has a place selects it on the map.
5. A click on the marker of a visited place scrolls to its event and selects it. A click on a stop's marker scrolls to its chapter. Markers with nothing in the journal act as they do on the trip page.
6. The event selected on the map is marked in the text.
7. Under reduced motion the map jumps and does not glide.

### 5. Tidy and Offline

1. An entry shows Edit and Delete when the pointer or the keyboard focus is on it. The viewer carries the Phase 6 media controls. A tidy edit does not reload photos from other days.
2. Offline, the text stays readable, thumbnails fall back to placeholders, and the tidy controls are disabled, as in the tab.
3. The view adds no database change, no new write, and nothing to the offline cache. The agent is unaffected.

### 6. Quality

1. WCAG 2.1 AA: full keyboard use, visible focus, one `h1` with headings in order, and body text at 4.5:1 or better.
2. Photos load as they come near the window, and their space is reserved, so text does not shift.
3. The release is 4.1.0, recorded in `CHANGELOG.md`.

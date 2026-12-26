# Wanderlog Phase 6 - Requirements Document

## Introduction

Phase 6 turns Wanderlog into the trip's journal of record: what actually happened each day, with the photos and videos to show it. Today Wanderlog knows only the ticks. Since Phase 4 each tick can carry a time, a duration and a note. Everything else, like the noodle stall that wasn't on the plan, the drone show, or the day's best photos, lives in WhatsApp threads, emails and phones. After the trip the family wants a video made from all of it, and right now the material for that video is scattered.

The driving case is the Chongqing and Chengdu trip starting around 11 December 2026. Capture has to work from its first day.

There are two kinds of user:

- **Hermes captures.** The owner tells Hermes what happened, forwards emails, and shares the day's photo and video highlights in the evening. Hermes turns that into journal entries, ticks, and stored media, using Supabase's REST and Storage APIs under its own login.
- **The family views and tidies.** In the app, a Journal tab shows each stop's days as a vertical timeline (the *Timeline Rail*). Anyone in the family can fix captions, dates and links, move photos, or delete things. Nothing gets uploaded or created in the app.

When the trip is over, a script exports the journal as an asset pack: a manifest plus the original files, ready for a video workflow that runs outside the app.

Phases 1-5 carry over except where amended here. The Phase 4 Visited section is replaced by the Journal tab.

**Prerequisites:** the Hermes Supabase account (Phase 3 M3), and the Supabase project on the Pro plan with its global file size limit raised (Requirement 9.2).

## Scope Decisions

These were settled during brainstorming, and changing any of them reopens the spec.

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Who captures | Hermes only. The app has no upload or create | Every rich input (chat, email, the end-of-day highlights) already reaches Hermes. Uploading from the browser would need HEIC and video handling plus upload progress and retry on hotel wifi, roughly doubling the work. |
| What the app does | View and tidy: edit, move, delete | The family has to be able to correct the record without asking Hermes. That keeps the journal shared and trustworthy (PRODUCT.md). |
| File storage | Supabase Storage on the Pro plan, originals kept, plus display copies that Hermes makes | The video gets made from full-quality files. The free plan's limits (1 GB total, 50 MB per file) can't hold a trip's video. Image resizing on Supabase is a paid extra, so Hermes makes the small copies, and the app only ever loads those. |
| Where the rail lives | A Journal tab in the activities panel (mockup option B) | The map stays in view, and the journal follows the stop picked on the timeline strip. Option A (a separate page) and option C (a floating panel like To do) were rejected. |
| Visited section | Replaced by the Journal tab | Plan holds what's ahead and Journal holds what happened. Keeping both would show every tick twice. |
| Data model | Ticks stay on activities and waypoints. New tables hold off-plan entries and media (approach 1) | Each happening has exactly one record, and Phase 4's tick path, offline visit queue and agent check-off are untouched. One shared events table (approach 2) would rewrite all three a week before the trip. Copying each tick into an events table (approach 3) would keep two records that drift apart. |
| An event linked to an itinerary activity | Is the ticked activity itself | A tick already has a date, time, duration, place and note. Journal entries are for what wasn't on the plan, so they carry no activity link. |
| Email, WhatsApp, video production | Outside the app | Hermes receives messages, and an external workflow makes the video. Wanderlog stores the record and exports the assets. |

## Glossary

- **Entry**: something that happened that wasn't a planned item, recorded by Hermes.
- **Visit**: a ticked activity or scenic waypoint, with its Phase 4 visit fields.
- **Event**: an entry or a visit, meaning one item on the rail.
- **Media**: a photo or video. It belongs to an entry, to a visit's activity or waypoint, or to no parent at all, in which case it's a *day photo*.
- **Original**: the file exactly as Hermes received it.
- **Display copy**: a JPEG Hermes makes for viewing. For a video it's a poster frame.
- **Preview**: an H.264 MP4 at 720p or lower that Hermes makes for viewing a video.

## Requirements

### 1. Journal Entries

**User Story:** As a traveller, I want things that happened off the plan recorded against the day they happened, so the journal holds the whole day and not just the ticks.

1. An entry belongs to exactly one trip. It has a date (a calendar date in the trip's timezone) and a title with at least one non-whitespace character.
2. Optional fields: a time of day (`HH:mm`, trip-local), a duration in minutes (0 or more), a note, a place name, coordinates (latitude and longitude together or not at all), a stop link, and a source label (for example "Hermes").
3. The database rejects a blank title, a malformed time, a negative duration, coordinates out of range, a single coordinate without its partner, and a stop link into another trip. A bad write from Hermes comes back as an error.
4. Deleting a trip deletes its entries. Deleting a linked stop keeps the entry and drops the link.
5. Entries are shared. Everyone on the trip sees the same ones.

### 2. Photos and Videos

**User Story:** As a traveller, I want the day's photos and videos kept with what they show, so the journal is worth scrolling back through and can feed the trip video.

1. A media item belongs to exactly one trip and is either a photo or a video. It always has a day. It can also belong to at most one of an entry, an activity or a waypoint. With none of those, it's a day photo.
2. Each media item points to its original and its display copy in a private storage bucket. A video also points to its preview. Its files live in a folder of their own under the trip's folder, so no two items share a file, and the database rejects any other path. An item's files and trip never change after it's created.
3. Optional fields: the time it was taken (`YYYY-MM-DD HH:mm`, trip-local), a caption, coordinates, width and height, duration in seconds, byte size, a stop link, and a source label. The MIME type is required.
4. Deleting the entry, activity or waypoint a media item belongs to keeps the item as a day photo on its own day. Media is deleted only when someone deletes it directly or when its whole trip is deleted.
5. Files are private. Only signed-in family members, Hermes included, can read, sign or write them, and no public URL exists. The app shows files through signed URLs, which work for anyone holding one until they expire, so they last at most an hour and are never stored. Only family accounts can sign in: new-user sign-up (email and Google alike) and anonymous sign-ins stay disabled on the hosted project.
6. Originals of up to 5 GB each are accepted.

### 3. Visits on the Rail

**User Story:** As a traveller, I want what I tick to show up in the journal on its own, so I never record the same thing twice.

1. A ticked activity or waypoint appears on the rail on its visit date, with its visit time, visit duration, note (`remarks`), place and type. Nothing is copied.
2. Hermes can tick an activity or waypoint and set its visit fields over REST. The database rejects a malformed or impossible visit time (such as 30 February) and a negative visit duration, from any writer.
3. A ticked item with no visit time goes in a "No date" group at the end of its stop's journal, as it does in Visited today.

### 4. Journal Tab

**User Story:** As a traveller, I want to see what we did at each stop, day by day, without losing the map.

1. The activities panel has two tabs, Plan and Journal, on phone and desktop. (4.0.1 added a third, To do; see [requirements_trip-todos.md](requirements_trip-todos.md#3-active-count).) Plan keeps everything it shows today except the Visited section, which is removed.
2. Journal shows the stop picked on the timeline strip, with one section per day that has something in it, oldest first, then the "No date" group. A day shared by two stops (the transfer day) appears under both. An entry or day photo linked to a stop appears only under that stop. One dated outside every stop goes to the nearest stop (the earlier one when the date falls between two stops), so nothing is left where the family can't see it.
3. Within a day, events that have a time come first in time order, followed by events without one. Visits and entries share one order. The day's photos that aren't attached to anything come after the events, under "More from the day".
4. Each event shows its title, plus its time and duration when known. Its note appears in full, in the writer's words, and then its place. Entries carry a source label such as "from Hermes". Thumbnails of the event's media come from the display copies. Ticked items keep their done check. Video thumbnails show a play marker and the length.
5. Tapping a thumbnail opens a viewer. A photo shows its display copy and a video plays its preview, with the caption alongside. The viewer steps backwards and forwards through the media of the same event, or of the day's loose photos.
6. Tapping a visit selects it on the map, as the Plan tab does. Tapping an entry with coordinates pans the map there and shows one marker for it.
7. The Journal tab's label shows how many events the stop has. Ticking an item in Plan bumps that count visibly, which replaces the Visited arrival cue, and announces "Moved to Journal" to screen readers.
8. Opening the Journal on the stop that contains today scrolls to today.
9. A stop with no events and no loose photos shows a short empty state in the app's voice. If the journal hasn't loaded yet (an offline first open after the update), the tab says so instead of looking empty.
10. What Hermes writes appears on the next refetch: refocusing or reloading the tab once the trip data is more than five minutes old. There is no live push.

### 5. Tidying in the App

**User Story:** As a family member, I want to fix what Hermes got wrong without going back through Hermes.

1. Entries: edit the title, date, time, duration, note, place name and stop. Clear the place. Delete with a confirmation. Deleting an entry keeps its photos as day photos.
2. Media: edit the caption. Move an item to another entry, to a visit, or to a day with no parent. Delete with a confirmation, which removes the row and its files.
3. Visits keep the controls they had in Visited: untick, visit details, edit and delete.
4. Edits are optimistic, and a failed one rolls back and offers a retry. They need a connection. Offline, the controls are disabled and a write is never queued, as with todos.
5. Deleting a trip or a media item also removes its stored files. Removal is best effort in the browser. A sweep script (`pnpm sweep:journal`) removes any files left without a row, so none stay behind for good.

### 6. Hermes API

**User Story:** As the app owner, I want Hermes to turn what I tell it, forward to it, and share with it into the journal.

1. Hermes authenticates with its own account, as for todos.
2. Hermes uploads originals, display copies and previews over the Storage REST API. Files larger than 6 MB go through resumable upload.
3. Hermes creates entries and media rows over REST, singly or in bulk. An invalid row is rejected with a 4xx and the database's message.
4. Hermes ticks activities and waypoints and sets their visit fields over REST.
5. Hermes can read a trip's stops, activities and waypoints, with their done state and visit time. It can also read the entries already recorded for a date. With both, it can decide whether to tick or create an entry, and avoid duplicates.
6. The contract is documented in the design doc with copy-paste requests, as the stable Hermes integration surface.

### 7. Export Asset Pack

**User Story:** As the owner, after the trip I want every record and original file in one folder, so a video workflow outside the app can build the trip film from it.

1. A repo script (`pnpm export:journal <tripId> [outDir]`) signs in as a family member and writes a folder holding `manifest.json` and the original media files.
2. The manifest lists the trip (name, dates, timezone), its stops in order (name, dates, coordinates, timeline colour, initials), and for each date the events in rail order, each with its media, plus that day's loose photos. The rail rules decide the order. An event carries kind, title, time, duration, note, place and source, plus the activity type for visits. A media item carries its file path in the pack, kind, MIME type, time taken, caption, coordinates, dimensions, duration and size. Event ids say which kind of record they come from.
3. Only originals are downloaded.
4. Running the script again skips only files it can confirm are complete and still the same stored object, so an interrupted download picks up where it stopped, and a pack never mixes in files from another trip or run. The manifest is written last, after every file is verified.
5. The manifest carries a version number, and its shape is documented in the design doc.
6. Every event and media item in the manifest names the stops whose journal shows it.

### 8. Privacy and Offline

1. Signed URLs last at most an hour and are never written to the offline cache.
2. Offline, the journal's text and structure stay readable from the cached trip. Thumbnails show a placeholder unless the browser already holds them.
3. The in-app agent neither sees nor edits journal data. Its tools, prompt and trip context are unchanged.

### 9. Release

1. The app version becomes 4.0.0, and `CHANGELOG.md` records the release.
2. Before the first deploy: the project is on Pro, its global file size limit is at least 5 GB, the existing visit data passes the new visit checks, and the migration is applied to the hosted database. Previews count as deploys.
3. The migration goes to the hosted database before the trip starts, even if the journal UI ships later, so Hermes captures from the first day. The migration is additive, so the deployed app keeps working.
4. The app ships as soon as it's verified: before the trip if possible, otherwise during it. Everything in this phase, export script included, reaches production together as 4.0.0, and a deploy never discards offline ticks that are waiting to sync. Every push to `main` deploys to production, so merging needs the owner's go-ahead.

## Out of Scope

- Uploading or creating entries in the app.
- Live updates (Supabase Realtime).
- Journal tools for the in-app agent. The agent may still delete an activity, and that photo then becomes a day photo.
- Per-person authorship, favourites or "highlight" flags, reactions and comments.
- Reading EXIF in the app, and Supabase image transformations.
- Map markers for every entry. Only the one selected entry shows a marker.
- Journal data in trip import. The JSON trip export includes it incidentally, as it does todos.
- Making the video.
- Hermes's own pipeline: message parsing, ffmpeg, the resumable upload client. Wanderlog specifies the contract, and Hermes implements it.
- Journal counts on library cards.
- A journal for trips with no stops. Those trips don't show the activities panel today, and Hermes captures only into trips with stops. If a trip loses its last stop, its journal rows stay, the export still includes them, and they show again once a stop is added.

## Milestones

1. **M1 - Data, storage and Hermes contract.** Migration (tables, visit checks, bucket, storage policies), domain types, mappers, the paged journal fetch, shared write functions. *Verify: a Hermes-style session against a local stack uploads a photo and a 50 MB+ video (resumable, interrupted and resumed), inserts their rows and an entry, retries an insert without duplicating it, ticks an activity and a waypoint, has bad rows rejected (impossible dates and cross-trip links included), is refused without a token, and a second family account can tidy what Hermes uploaded.* **Apply to the hosted database before the trip.**
2. **M2 - Journal tab.** Tabs, Visited removed, rail assembly, thumbnails with signed URLs, the viewer, the count bump, tap-to-map. *Verify: seeded journal data renders correctly at phone and desktop widths. A transfer day appears under both stops. Offline shows text with placeholders.*
3. **M3 - Tidying.** Entry edit and delete, media caption, move and delete, file cleanup on media and trip delete. *Verify: each edit rolls back on a forced failure, a deleted entry's photos become day photos, and a deleted trip's files are gone from the bucket.*
4. **M4 - Export and release.** Export script and manifest, docs, version 4.0.0, changelog. *Verify: an export of the seeded trip produces a manifest that matches the rail, a second run downloads nothing, an interrupted run recovers, and a tampered or foreign file is fetched again.*

## Changelog

- 2026-12-05: Req 4.1 notes the To do tab that 4.0.1 added beside Plan and Journal.
- 2026-12-26: Req 6.1 no longer names the password grant. Hermes signs in by magic link.

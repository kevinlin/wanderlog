# Changelog

Notable changes to Wanderlog, newest first. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/). Releases before 3.2.0 are recorded only in the git history.

## [Unreleased]

### Added

- **The line beside the journal fills in as you read.** In the full journal on a computer, it turns the teal of the route on the map, down to where you are reading.
- **A year ago today.** Open the full journal on the anniversary of a day in it, and a link at the top takes you to that day.

## [4.2.0] - 2026-12-26

### Added

- **Set the width of the map.** In the full journal the text now takes 60% of the window and the map 40%. Drag the line between them, or select it and use the arrow keys, to give the map from 25% to 60%. Your browser remembers the width. The text or photo you are reading stays in place while the width changes.
- **See where you came from and where you go next.** The map now zooms so that the place before, the place you are reading about and the place after are all in view. On a day you changed city, it zooms out to show both. Click the marker of an entry beside yours to read it.
- **The journal has an ending.** At the bottom of the full journal, the map pulls back from the last place to the whole trip. When the trip is over, a pulse travels the route once from start to finish. A trip still under way says "so far" and retraces nothing. A link takes you back to the first day. With reduced motion on, the map goes straight to the whole trip.

### Changed

- The "Next" tag on the map is hidden in the full journal. It marks the next place in your plan, which is not the next one you are about to read.
- "Back to map" returns to the last place at the map's usual zoom.

### Fixed

- If you scrolled right after a click in the full journal, the map could stay on the event you clicked. Now it follows you.
- When you turn on reduced motion while the app is open, flights between stops stop at once. Before, they went on until you reloaded.

### Upgrade notes

- No database change. The offline cache key stays `phase5-v1`, so ticks waiting to sync survive the update.

## [4.1.0] - 2026-12-24

### Added

- **Read the whole trip.** On a desktop, the Journal tab has a "Read the whole trip" link. It opens every stop and day on one page, with your notes in full and photos up to 480px tall in their own proportions.
- **The map follows you.** The map stays on the right. When you stop at an event, the map goes to its place, and it flies to the next stop when you get there. Click an event's title to see it on the map, or a marker to read about it.
- **Jump to a day.** The list on the left shows each stop and its days, and marks the one you are reading.
- **Send a day to someone.** The address always names the day you are reading, so a copied link opens there. It works on a phone too, as one column without the map.
- You can edit or delete Hermes's entries and photos on this page. To change a visit, choose "Back to map": the Journal tab opens at the card you were reading.

### Changed

- A link you open while signed out now keeps its day after you sign in with a password.
- If you pick a place while the map is still flying to a stop, the map goes to the place. Before, it flew on to the stop.
- With reduced motion on, the map jumps to the place you pick and does not glide.

### Fixed

- Photos in the Journal come back after the page has been open for hours. Before, a day that had already renewed its photo links once could show gray placeholders until you reloaded.

### Upgrade notes

- No database change. The offline cache key stays `phase5-v1`, so ticks waiting to sync survive the update.

## [4.0.5] - 2026-12-05

### Changed

- **Faster start.** The app now draws its first screen after half the download it used to need: 151 kB instead of 302 kB, compressed. The map, drag-and-drop and import code download in separate pieces while the app checks your sign-in. The connections to Supabase and Google Maps open sooner too.
- After an update that changes only the app's own code, a phone keeps the 136 kB of libraries it already has.
- Photos on activity, accommodation and waypoint cards load when they scroll into view. A long list or a hidden tab no longer fetches them all at once.

### Fixed

- **Edit windows open over the whole screen.** This covers the activity, accommodation and waypoint forms, Log visit details and the delete confirmations in the activities panel. Before, these windows opened inside the panel. On a phone the panel's height cut them short, so the title and the Save button were out of sight. On a wider screen they had only the panel's narrow column.
- The message that offers to retry a failed save now shows above an open edit window. Before, it showed under the window's shade. The offline banner also shows above an open window now.
- On a phone, the activities panel follows your finger when you drag its handle. Before, it trailed almost half a second behind.

### Upgrade notes

- No database change. The offline cache key stays `phase5-v1`, so ticks waiting to sync survive the update.

## [4.0.4] - 2026-12-05

### Changed

- **The tick flies to the Journal.** When you tick a card in the Plan, a copy of its green check rises from the card as the card fades. The copy arcs to the Journal tab and drops into the count, which goes up when it lands. Before, the number changed the moment you tapped.
- With reduced motion on, nothing flies and the count changes at once. A screen reader announces the new count immediately in both cases.

### Upgrade notes

- No database change. The offline cache key stays `phase5-v1`, so ticks waiting to sync survive the update.

## [4.0.3] - 2026-12-05

### Changed

- **You see the tick before the card goes.** When you tick an item in the Plan, its card stays for a moment, so you see the box fill and the visit time appear. Then the card fades, and the cards below it close the gap. Before, it disappeared the moment you tapped it.
- **The Journal shows you where it went.** The next time you open the Journal, it scrolls to the item you just ticked. The timeline line draws down to it and its green check pops. Each item gets this once.
- With reduced motion on, the ticked card shows briefly and then disappears, and nothing moves.

### Upgrade notes

- No database change. The offline cache key stays `phase5-v1`, so ticks waiting to sync survive the update.

## [4.0.2] - 2026-12-05

### Changed

- **Journal visits read like the rest of the notebook.** Places you ticked off now show as solid white cards with their names in full. Before, they were crossed out and faded, and the map showed through them. A green check on the timeline, the ticked box and the visit time still mark each one done.
- **A tidier timeline.** The line down each day ends at the day's last event. Entry times now sit under the title, in the same place as visit times. Day headings are larger than the card titles under them.
- **Clearer buttons.** "Log visit details" has a clock icon now, so it looks different from the Edit pencil. An entry's Delete button stays gray until you hover over it. On the Plan tab, the download button is teal to match the search button.

### Fixed

- When you open or close Activities with the keyboard, the focus moves to the button that replaces the one you pressed. Before, the focus was lost and the next Tab started from the top of the page. Screen readers now say whether Activities and Scenic Waypoints are open.

### Upgrade notes

- No database change. The offline cache key stays `phase5-v1`, so ticks waiting to sync survive the update.

## [4.0.1] - 2026-12-05

### Changed

- **To do is a tab now.** The activities panel has three tabs: Plan, Journal and To do. The To do tab holds the whole trip's list, and the number ready to book sits on the tab. The To do button in the corner is gone, except on a trip with no stops yet. On a phone, tap a stop to open the panel and see the count.
- **The agent is in your profile menu.** Tap your initial at the top right and choose "Ask the agent". It works the same on the trips page and on a trip.
- **More room on the map.** Only your initial sits in the top-right corner now. On a phone, the timeline moves up beside it instead of sitting below it. The panel's tabs are now plain labels with an underline.
- **Tidier panel.** The panel keeps the same spacing throughout, and every button and the search box in it are at least 44px tall. Tapping the search box on an iPhone no longer zooms the page.
- **Search and download live on the Plan tab.** The Journal and To do tabs use the whole panel for their lists.
- **Long lists scroll inside the panel.** On a wider screen the Journal and To do tabs always use the full-height panel.
- **Keyboard.** Tab reaches the profile menu and Escape closes it. Forms, delete confirmations and the agent take the focus when they open, and the agent closes on Escape.
- On the trips page, "New trip" keeps clear of your profile initial on a phone.

### Upgrade notes

- No database change. The offline cache key stays `phase5-v1`, so ticks waiting to sync survive the update.

## [4.0.0] - 2026-12-05

### Added

- **Journal tab.** The activities panel now has two tabs, Plan and Journal. The Journal shows the picked stop's days as a timeline. It holds what you ticked off and the off-plan moments Hermes recorded, each with its photos and videos. Days run oldest first, a transfer day shows under both stops, and opening it on today's stop scrolls to today. Ticking something in Plan bumps the Journal's count.
- **Photos and videos.** Tap a thumbnail to open a full-screen viewer that steps through an event's media or a day's loose photos. Videos play a small preview copy, so a phone never downloads the original. Files are private: the app loads them through links that expire after an hour.
- **Tidying.** Anyone on the trip can fix an entry's title, date, time, duration, note, place or stop. They can also change a caption, move a photo to another entry, visit or day, and delete an entry or a photo. Deleting an entry keeps its photos on their days. Edits need a connection and roll back if they fail.
- **Journal entry on the map.** Tapping an entry with a place shows it on the map.
- **Hermes capture.** Hermes uploads originals, display copies and video previews to a private `journal` bucket. It records entries and media and ticks planned items, all over Supabase's REST and Storage APIs. The contract is in [docs/specs/design_timeline-rail.md](docs/specs/design_timeline-rail.md#hermes-capture-contract-stable).
- **Export for the trip video.** `pnpm export:journal <tripId> [outDir]` writes a `manifest.json` in rail order plus every original file. A rerun downloads only what's missing or changed.
- **Orphan sweep.** `pnpm sweep:journal [--apply]` lists, and with `--apply` removes, stored files that no row points at any more.

### Changed

- The Visited section is gone from the activities panel. Everything you ticked is in the Journal tab, with the same untick, edit and delete controls.
- Deleting a trip also deletes its stored photos and videos.
- The database now rejects an impossible visit time (such as 30 February) and a negative visit duration from any writer. Stops and activities can no longer move to another trip.

### Fixed

- Opening the app while Supabase can't be reached now shows the trip saved on the device. Before, the saved trip was dropped the moment it loaded, so the app stayed on the loading screen.
- Ticks waiting to sync no longer keep the app on the loading screen when the device is online but Supabase doesn't answer. The trip opens, and the ticks send once Supabase replies.

### Upgrade notes

- Needs the Supabase Pro plan with a global file size limit of at least 5 GiB, project-wide sign-up off and anonymous sign-ins off.
- Apply `supabase/migrations/20261205120000_timeline_rail.sql` to the hosted database **before** deploying this version, previews included. The trip query now reads the journal tables and fails without them. (Done on 2026-12-04.)
- The offline cache key stays `phase5-v1`, so ticks waiting to sync on a device survive the update.

## [3.2.1] - 2026-10-18

### Changed

- **Phone layout.** The Agent button is now an icon, like To do. Activities can't be dragged to reorder on a phone any more, so swiping over a card scrolls the panel. Reordering still works on a wider screen.

- **New map markers.** Each kind of place on the map now has its own marker. A stop shows its initials in the same color as its timeline chip. Its look tells you whether it's behind you, today or still ahead. An activity's icon shows what it is: a fork and knife for food, a hiker for a walk. Its marker comes in one of seven colors. Once it's done, it turns muted and gets a green check. Scenic waypoints are small violet diamonds, and search results are white discs until you add them. The first activity you haven't done yet has a "Next" tab.
- **Arriving at a stop.** When you pick a stop, the map flies there first. Then the stop drops into place, and its places appear one after another.
- **Zoomed out**, a stop's places shrink to small dots, so the stops stay easy to read.
- The hover card shows the same icon as the marker.

### Fixed

- **pnpm Local commits.** The repo now pins pnpm 10.34.6 in `package.json` (`packageManager`), and CI reads the same pin. On a machine where corepack defaulted to pnpm 11, the pre-commit hook used to fail before running the tests, because pnpm 11 ignores the `pnpm.overrides` field and tried to reinstall.
- A stop no longer looks finished on its last day. "Today" now follows the trip's own timezone instead of New Zealand time.
- Ticking off an activity no longer zooms the map out to the whole trip.

### Upgrade notes

- The map now needs a Google Maps Map ID with a cloud map style. Do this before you deploy: create the Map ID in Google Cloud Console and import `docs/architecture/map-style.json` as its style. Then set `VITE_GOOGLE_MAPS_MAP_ID` in Vercel for Preview and Production. Without it, the map loads unstyled on Google's demo ID.

## [3.2.0] - 2026-10-17

### Added

- **Trip todos.** A trip can now hold the bookings and checks that have to happen before the day arrives. Each todo has a title and, if you want them, notes, a booking link, and the stop or activity it's for. Two optional dates set its window: "ready from" (when train tickets go on sale, say) and "book by". Done is shared by everyone on the trip.
- **To do button.** It sits next to the agent button with a count of the todos you can act on today, so you see it without opening anything. Tapping it opens one list for the whole trip, grouped as ready now (overdue first), coming up, and done. The count follows the trip's own timezone and turns over at its midnight.
- **Booking chips.** An activity with an open booking shows a ticket chip on its card, and each trip in the library shows its count.
- **Hermes access.** A new `active_todos` database view and a documented Supabase REST contract let a personal agent read what's due, create todos from a pasted list, and tick them off. The contract is in [docs/specs/design_trip-todos.md](docs/specs/design_trip-todos.md#hermes-api-contract-stable).

### Changed

- The offline cache key is now `phase5-v1`, so each device does one fresh load after updating.
- The offline banner now shows for five seconds and then fades, and taps pass through it while it shows. It used to sit over the top-right buttons for as long as you were offline. The disabled controls and the To do list's own note still show that you're offline.

### Fixed

- The offline cache now keeps only writes that can actually run again after a reload, which today means visit check-offs. Other paused writes used to be saved too, and then failed silently on the next launch.
- On a phone, the expanded timeline drops below the top-right buttons. Before, it ran underneath them, and its collapse button was hidden behind the avatar.

### Upgrade notes

- Apply `supabase/migrations/20261017120000_trip_todos.sql` to the hosted database **before** deploying this version, previews included. The app's trip and library queries now read todos and fail against the old schema.

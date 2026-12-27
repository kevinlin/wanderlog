---
name: Wanderlog
description: A family's map-based travel journal — a living plan you track as you go.
colors:
  primary: "#4a9e9e"
  primary-deep: "#2b7070"
  lake-blue: "#6bb6d6"
  fern-green: "#5b8c5a"
  sandy-beige: "#f2e7d5"
  selection: "#0ea5e9"
  success: "#10b981"
  danger: "#ef4444"
  active: "#f97316"
  warning: "#f59e0b"
  ink: "#111827"
  body-text: "#374151"
  muted: "#6b7280"
  border: "#d1d5db"
  surface: "#ffffff"
  surface-subtle: "#f9fafb"
  page-bg: "#f8fafc"
  marker-food: "#db2777"
  marker-sights: "#7c3aed"
  marker-nature: "#5b8c5a"
  marker-water: "#0e7490"
  marker-shopping: "#4f46e5"
  marker-transport: "#475569"
  marker-other: "#6b7280"
  marker-select: "#0284c7"
  marker-done: "#059669"
typography:
  display:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  title:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: "normal"
  body:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: "normal"
  label:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "normal"
rounded:
  sm: "4px"
  md: "6px"
  lg: "8px"
  xl: "12px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.primary-deep}"
    textColor: "{colors.surface}"
    rounded: "{rounded.lg}"
    padding: "8px 16px"
    height: "44px"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "12px"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "8px 12px"
    height: "44px"
  badge-duration:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.full}"
    padding: "0 6px"
---

# Design System: Wanderlog

## 1. Overview

**Creative North Star: "The Living Field Journal"**

Wanderlog looks like the family's travel notebook, filling itself in as you go. The whole system is built around one idea from PRODUCT.md — *a living plan you track as you go* — so the interface reads as personal, tactile, and always current, not as a document you filed before leaving. Once something is ticked it becomes a memory, not just a checkmark: when it happened, how long it took, a note in the traveller's words. The visited half of the trip should feel like something you'd scroll back through afterwards. Color is the primary carrier of meaning: a calm teal chrome holds the app together while a bright functional palette tells you at a glance what is selected, what is done, and what needs attention. Interactions spring and respond under the finger; the timeline of stops is a colorful row of markers you swipe through like flipping to today's page.

The register is a working tool, so clarity wins over decoration. Density is deliberately high — text-sm is the base size, information sits close together — because the same screen has to work at a desk during planning and in the hand at arm's length while traveling. Personality is earned through behavior and warmth (emoji markers, springy presses, a rainbow timeline, encouraging copy), never through visual excess. Copy speaks like a relative who's along for the ride: plain, kind, a little playful ("Nothing to book yet.", "Working on it…"), never corporate and never nagging. This is the reconciliation of "playful" with "not over-designed": the joy lives in the motion and the color-coding, not in gradients, glass panels, or ornament.

The system explicitly rejects every anti-reference in PRODUCT.md: the cold gray card-grid of a **generic SaaS dashboard**, the ad-dense busyness of a **cluttered booking site**, the joyless form-first density of an **enterprise admin panel**, and the trend-chasing of **over-designed** work (gradients everywhere, decorative glass, motion for its own sake). A trip should always look like a trip — a map, a timeline, real places — never like data entry.

**Key Characteristics:**
- Color carries meaning: teal chrome, and a functional palette for selection / done / danger / active / warning.
- Tactile and responsive: springy press feedback (scale on hover and active), immediate state changes.
- Dense and legible: text-sm base, 44px touch targets, works at desk and on-the-go with no mode switch.
- Warmth through moments: emoji content markers, a rotating rainbow timeline, encouraging microcopy, visit notes in the family's own words.
- Everything reads as current: agent edits are listed back, todos say their state in words, done is shared for everyone.
- Flat content, floating chrome: soft shadows on cards; glass and blur only where UI floats over the map.

## 2. Colors

A calm teal identity over a bright, high-signal functional palette; neutrals are a cool Tailwind gray scale that keeps the color meaningful by staying quiet.

### Primary
- **Fresh Alpine Teal** (#4a9e9e): The brand voice and the app's chrome. Crisp and outdoorsy — a brighter, more energetic read of teal. Used for input focus (border plus a `#4a9e9e` ring at 30% opacity), focus outlines, borders, the map route, and tints (`/10`, `/20`, `/40`) that form secondary/ghost buttons and quiet hover fills. It only reaches 3.2:1 on white, so it never carries text.
- **Deep Alpine Teal** (#2b7070, `alpine-teal-deep`): The same teal deepened to pass AA, for anything that carries text. Teal text and links (5.8:1 on white, 5.2:1 on a `/10` tint) and solid primary-button fills under white labels.

### Secondary
- **Lake Blue** (#6bb6d6): An atmospheric accent, not a workhorse. Appears in the auth-screen gradient and occasional soft backgrounds. Do not press it into service as a second interactive color; selection already belongs to Selection Sky.
- **Sandy Beige** (#f2e7d5): The warm-paper accent that ties back to the "journal" metaphor. Auth-screen gradient and the PWA background/splash. Used sparingly; warmth is a seasoning, not the base.
- **Fern Green** (#5b8c5a): A rarely-used scenic accent. Reserve for nature/scenic contexts; it is not the success color (that is Success Emerald).

### Tertiary — The Functional Palette
Meaning-bearing colors used consistently across cards, panels, and the map. This is where most of the app's color actually lives.
- **Selection Sky** (#0ea5e9): Selected / interactive. A selected card gets a `ring-2` in sky with an offset; in-card icon actions and links tint sky on hover. Sky is the "you are looking at this" color.
- **Success Emerald** (#10b981): Done / complete. The done-status tint on todo cards (`emerald/10` fill, muted text, strike-through), the checkbox accent and visit times on journal visits, journal visit nodes, and the collapsible Done section toggle (`emerald/20` fill, `emerald/30` border, emerald-700/800 text). Emerald means finished.
- **Danger Red** (#ef4444): Destructive and error. Delete affordances (`red/10` hover fill, `red-600` icon), error messaging, and overdue todo chips (`red-50` fill, `red-800` text, `red-300` ring).
- **Active Orange** (#f97316): Press / active feedback. The momentary tint while a card is being tapped (`active:bg-orange-500/10`). Orange is touch, not state.
- **Warning Amber** (#f59e0b): Needs attention now. The ready-todo count on the To do tab and the no-stops To do button (solid amber-500, gray-900 numerals), Ready todo chips (`amber-100` fill, `amber-900` text, `amber-300` ring), location warnings and other non-blocking alerts. Amber is the nudge color: it marks what can be acted on today, so spend it on nothing else.

### Map Marker Families
Seven colors for activity markers on the map, and nowhere else. None of them is a functional color. A marker's color tells you the sort of place; state has its own colors. Every family carries a white glyph at 3.9:1 or better.
- **Food** (#db2777): restaurants and cafés.
- **Sights** (#7c3aed): attractions, culture, fun and playgrounds. Scenic waypoints use it too, because the panel already shows waypoints in violet.
- **Nature** (#5b8c5a): walks and viewpoints. This is Fern Green in its scenic role.
- **Water** (#0e7490): beaches.
- **Shopping** (#4f46e5): shops and groceries.
- **Transport** (#475569): buses, cars and transfers.
- **Other** (#6b7280): anything the type rules cannot place.

The tokens are the `--marker-*` custom properties in `src/assets/styles/map-markers.css`.

### Neutral
- **Ink** (#111827, gray-900): Headings and high-emphasis text.
- **Body Text** (#374151, gray-700): Default body copy and labels.
- **Muted** (#6b7280, gray-500): Secondary text, meta, field labels like "Duration:".
- **Border** (#d1d5db, gray-300): Input strokes, dividers, hairlines.
- **Surface** (#ffffff): Cards, inputs, modals, badges — content sits on white.
- **Surface Subtle** (#f9fafb, gray-50) / **Page Background** (#f8fafc, slate-50): App canvas behind cards.

### Named Rules
**The One Meaning Per Color Rule.** Sky is selection, emerald is done, orange is press, red is danger or overdue, amber is needs-attention. Never reassign these. A card can be selected (sky ring) and done (emerald fill) at once, and the two colors must stay legible together.

**The Rainbow Timeline Rule.** Trip stops cycle through a fixed 12-color palette (blue, emerald, violet, orange, rose, cyan, amber, pink, indigo, teal, lime, fuchsia) by index, giving each stop its own bright identity. This is the one place the app is deliberately, joyfully saturated. Everywhere else, color is rationed to meaning; on the map, the Map Marker Families carry an activity's category, never its state.

## 3. Typography

**Display Font:** Inter (with system-ui, sans-serif fallback)
**Body Font:** Inter — one family across the whole app.
**Label Font:** Inter (weight and size carry the distinction, not a second family).

**Character:** One geometric-humanist sans in a tight range of weights (400 / 500 / 600 / 700 — no light or thin). Hierarchy comes from weight and size, not from a contrasting typeface. The result is clean, modern, and quiet enough to let the color and the map do the talking.

### Hierarchy
- **Display** (700, 1.875rem / text-3xl, line-height 1.2): The Wanderlog wordmark and top-level page titles (e.g. the login screen).
- **Headline** (700, 1.25rem / text-xl, line-height 1.3): Section and panel headers.
- **Title** (600, 1rem / text-base, line-height 1.4): Card titles — the activity name, accommodation name.
- **Body** (400–500, 0.875rem / text-sm, line-height 1.6): The dominant text size. Card content, descriptions, list rows. Cap prose at 65–75ch.
- **Label** (500, 0.75rem / text-xs, line-height 1.4): Field labels, meta, badges, timeline dates. Sentence case, not uppercase.

### Named Rules
**The Weight-Not-Family Rule.** Never introduce a second typeface for emphasis. Reach for 600/700 and a size bump. Wanderlog is a one-family system.

**The No-Tracked-Caps Rule.** Labels stay sentence case. No wide-tracked uppercase eyebrows — they read as SaaS scaffolding, an explicit anti-reference here.

## 4. Elevation

Floating chrome, flat content. Content surfaces (cards, panels, modals) are essentially flat, lifted only by a soft `shadow-md` at rest that grows to `shadow-lg` on hover. Depth on content is a gentle response to interaction, not a permanent ornament. Glass and blur are reserved for one job: UI that floats over the live map (the timeline strip, the activities panel, the profile menu, map controls, the offline indicator) uses a translucent white with `backdrop-blur` so the map stays visible behind it. This is the deliberate, narrow exception to the "no decorative glass" line.

### Shadow Vocabulary
- **Resting card** (`box-shadow: 0 1px 3px rgba(0,0,0,0.1), 0 1px 2px rgba(0,0,0,0.06)` / shadow-md): Default lift for content cards.
- **Hover / selected** (`box-shadow: 0 10px 15px rgba(0,0,0,0.1), 0 4px 6px rgba(0,0,0,0.05)` / shadow-lg): Response to hover, drag, or selection.
- **Floating chrome** (`shadow-md` + `backdrop-blur-sm` over `bg-white/30`): Timeline and controls over the map.
- **Auth splash** (shadow-2xl over `bg-white/80 backdrop-blur`): The one big, atmospheric moment — the sign-in card on the scenic gradient.
- **Micro-badge** (shadow-xs): Duration badges and tiny floating chips.

### Named Rules
**The Glass-Over-Map-Only Rule.** `backdrop-blur` is permitted only where a surface sits over the map or the auth gradient. Never blur a content card on a solid background — that is the decorative glassmorphism PRODUCT.md rejects.

**The Shadow-Responds Rule.** Content is flat at rest; shadow deepens as feedback (hover, drag, select), then relaxes. Depth is a verb, not a decoration.

## 5. Components

### Layout and Spacing
One rule for every floating piece and every panel, so nothing sits a few pixels off its neighbour.
- **Floating chrome to the viewport edge:** 8px on a phone, 16px from `sm` up. The phone bottom sheet is the one edge-to-edge exception.
- **Between floating pieces:** 8px. The desktop panel starts 8px under the avatar. On a phone the timeline stops at least 8px short of the avatar, and from `sm` up at least 8px short of the panel.
- **Inside a panel:** a 12px inset, and 12px between stacked blocks, set once on the container. Blocks carry no padding or margin of their own for that gap.
- **Panel sections:** header (handle and tabs), content, and on the Plan tab a footer with search and download. A `gray-900/10` hairline separates each. The footer belongs to Plan because search adds places to the plan and the download is the plan's file.
- **Touch targets:** every panel control is at least 44px tall, and inputs are `text-base` so iOS doesn't zoom on focus.

**The Corner Rule.** The top-right corner holds the profile avatar and nothing else. A new action goes into the profile menu or a panel tab, so the panel keeps its room.

### Buttons
- **Shape:** Gently rounded (rounded-lg, 8px); floating chrome buttons (the profile avatar, the no-stops To do button) are rounded-xl, 12px. Touch targets are ≥44px tall.
- **Primary:** Deep-teal fill (`bg-alpine-teal-deep`), white text, `font-medium`, padding 8px 16px. Hover lightens to 90% opacity (still 4.7:1), active returns to the solid fill; disabled drops to 50% opacity. This is the main-action button everywhere (sign in, confirm, send).
- **Secondary / Tinted:** Teal-tint fill (`bg-alpine-teal/10`) with a teal border (`/40`) and deep-teal text (`text-alpine-teal-deep`) — the quieter "add" and toolbar action.
- **In-card action links:** Small (min-h 30px, rounded-sm), sky-200 border and sky-700 text, used for Details / Maps / Direction rows. A link with nothing to open is left out, not shown dead. The Direction button is a solid sky-700 fill (violet-600 on waypoint cards). White on sky-500 is 2.8:1, so text never sits on the -500 shade.
- **Icon buttons:** `p-1.5 rounded-md`, gray-400 at rest, tinting to the relevant meaning color on hover (sky for edit, red for delete).
- **Hover / Focus:** `transition-colors`, ~200ms. Focus-visible must show a ring; keyboard users never lose the focused control.

### Cards / Containers
- **Corner Style:** rounded-lg (8px); larger containers and modals use rounded-xl (12px).
- **Background:** White surface on the slate-50 canvas.
- **Shadow Strategy:** shadow-md at rest → shadow-lg on hover (see Elevation).
- **State overlays:** Selected → `bg-sky-500/10` + `ring-2 ring-sky-500 ring-offset-2`. Done → none on activity and waypoint cards. Done items leave Plan and show only in the Journal, where the card stays solid white with an ink title so a visit reads back like the rest of the notebook. The ticked checkbox, the emerald visit time and the rail's check node say done. Pressed → `active:bg-orange-500/10`. Dragging → `scale-105 opacity-50 z-50`.
- **Internal Padding:** 12px (p-3) for cards, 24px (p-6) for modals/panels.
- **Content markers:** Emoji lead inline facts (📍 address, 💡 remark) and label actions (🧭 Direction). Emoji is a first-class part of the card language, not a gimmick — it is where the playful register shows up.

### Inputs / Fields
- **Style:** White fill, gray-300 border, rounded-lg, padding 8px 12px, min-height 44px, `text-base` to prevent iOS zoom.
- **Label:** text-sm, `font-medium`, gray-700, sits above the field.
- **Focus:** Border shifts to alpine-teal and a soft teal ring appears (`ring-2 ring-alpine-teal/30`); default outline removed. Never remove focus feedback without replacing it.
- **Error / Disabled:** Error text in Danger Red; disabled controls at reduced opacity.

### Navigation
- Lightweight and contextual, not a heavy app chrome. Chevron and menu controls are ghost icon buttons (`p-2 rounded-lg`, gray-700, hover fills a translucent white `hover:bg-white/30`, `active:scale-95`). Mobile collapses generously; the timeline itself is the primary spatial nav.

### Signature Component — The Timeline Strip
The defining component and the clearest expression of "the plan is alive."
- Each stop is a button whose **width is proportional to nights stayed** (≈100–300px), so the trip's rhythm is visible at a glance.
- Each stop takes its color from the 12-color rotating palette by index; a **duration badge** (rounded-full, white, `shadow-xs`) floats at the top-right.
- **Selected** stop: `ring-2` in its own color + `ring-offset`, a size bump, `shadow-lg`, and a small pointer triangle beneath it.
- **Tactile motion:** `hover:scale-105`, `active:scale-95`, 300ms `ease-in-out`.
- **Mobile:** horizontal swipe advances stops; collapses to a single circular initials avatar in the current stop's color; expand/collapse state persists in localStorage.
- Floats over the map as glass chrome (`bg-white/30 backdrop-blur-sm`, rounded-xl on desktop).

### Map Markers
Each place on the map gets a marker from one family. A marker shows three things without color alone: its kind by shape, its category by glyph, and its state by outline, check or fill. The spec and the CSS are in [docs/specs/design_map-markers.md](docs/specs/design_map-markers.md).
- **Stops:** a 32px rounded square with a short tail, in the stop's timeline color, with its initials. Its timeline chip has the same color and initials. A stop still ahead is hollow. Today's stop is filled and has a slow halo; under reduced motion the halo is a still ring. A stop behind you is muted, with dark initials. The stop you are viewing is a little larger, and it shows its name when the map is zoomed out.
- **Activities:** a 30px circle with a short tail and a white Phosphor glyph (fill weight), in its family color.
- **Scenic waypoints:** an 18px violet diamond with a mountains glyph, centred on the route.
- **Search results:** a 26px white disc with a teal glyph. White means the place is not in the plan yet.
- **Zoomed out (below zoom 11):** activities become small circles and waypoints small diamonds. A done one is hollow.
- **Selected:** a sky-600 outline that follows the shape, 1.15x scale and a white name pill. One marker at a time.
- **Done:** a muted fill, a dark glyph and an emerald-600 check.
- **Next:** the first planned activity of the viewed stop has a small teal "Next" tab.
- **Motion:** when you pick a stop, its places wait for the camera to land. The stop then drops into place, and its places appear one after another. A tick plays the same check pop as the panel, plus one ripple. Hover lifts a marker 2px, for a mouse only.

**The Marker Shade Rule.** On the map, the functional colors use their -600 shade: sky-600 for selection and emerald-600 for done. The -500 shades measure under 3:1 against white and against the map, so they fail as markers. The meaning does not change.

### Visit Records
Ticking is the core gesture and stays one tap; details are opt-in.
- **Tick:** the emerald checkbox, instant, no modal. The visit form (time, duration, note) opens only from an item that is already ticked and reuses the item modal shell.
- **Journal, not a Visited section:** completed items leave the planned list and appear in the Journal tab (below), on the rail by visit time. Items ticked without a time go in a "No date" group last. Planned order (drag-and-drop) and journal order (by time) never mix.
- **Notes** render in the traveller's words, as written. Don't truncate them into meta or restyle them as system text; they are the journal.

### Journal
The trip as it happened, read back like a notebook.
- **Tabs:** Plan, Journal and To do sit at the top of the activities panel as underline tabs on a light band (`bg-white/80` with a hairline below). The phone drag handle shares the band. Each tab is at least 44px tall. The selected tab is ink, semibold, with a 2px deep-teal underline. The others are gray-700. Tabs have no fill or border, unlike the buttons below them. The Journal tab carries its event count in a neutral pill. A tick in Plan sends a copy of the filled check into the pill, and the count-tick plays when the copy lands. Under reduced motion, the count-tick plays at once. The tab's label and a polite "Moved to Journal" announcement give the new count immediately.
- **Rail:** one section per day, headed by the day, with a vertical line and one node per event. A visit is a filled emerald node with a check glyph, a Hermes entry a teal ring; shape and glyph carry the meaning, not colour alone. Entries show "from Hermes" and their note in full.
- **Media strip:** square thumbnails three across in the desktop panel, from display copies only. Videos carry a play glyph and their length. A thumbnail that can't load becomes a neutral placeholder, never a broken image. Loose photos sit under "More from the day".
- **Viewer:** full-screen and dark, stepping through one event's media or one day's loose photos with arrows and buttons. Videos play their preview with controls, never autoplaying with sound. Escape closes it and focus returns to the thumbnail.
- **Full journal:** on a desktop, "Read the whole trip" in the Journal tab opens the whole trip in the window. The day list is on the left, the text in the middle and the live map on the right. The text side takes 60% and the map 40%, and a divider between them can be dragged or moved with the arrow keys. It is a hairline with a small gray grip that turns deep teal in use. The view is for reading, so it has no cards: the rail and the text sit on the white page. Stop names use Display beside a tile in the stop's timeline color, days use Headline, event titles use Title, and notes are 1rem in a `65ch` column. This is the one place body text is larger than 0.875rem.
- **Large photos:** in the full journal a photo keeps its proportions. Several share a row at one height, from 220px up to 480px, with captions under them.
- **Reading and the map:** when the page has been still for a moment, the map selects the place of the event being read. It zooms so that the places before and after it are in view too, even in another city. That event's node wears the sky ring, the same color as the marker's outline. The map never moves during a scroll.
- **The rail fills in:** with a mouse, the full journal's rail turns Fresh Alpine Teal, the map's route color, down to the reading line. The reader's own scroll moves it, so nothing plays by itself.
- **A year ago today:** on the date of a journal day in a later year, one line under the trip's dates links to it. On other days there is nothing there.
- **The end of the journal:** below the last day the page signs off in Display type, "And that was the trip." or "That's the trip so far." The map pulls back to the whole trip and hides the selected pin. For a finished trip, the travel pulse then retraces the route once in deep teal (2.6s) and fades. Nothing loops. Under reduced motion the map cuts to the overview.
- **Journal marker:** a tapped entry with a place gets its own marker shape and glyph on the map, with the sky-600 selected outline. In the full journal the entries before and after it show without the outline. It never looks like the white search disc, which means "addable".

### Trip Todos
The nudge surface. It shows what can be done today and stays quiet about the rest.
- **To do tab:** the third tab of the activities panel. The ready count sits in a solid amber pill (gray-900 numerals) after the label. With nothing ready there is no pill at all, not a zero. It stays readable offline, since reading works offline.
- **List:** the tab's content. A full-width "Add to do", then Ready, Upcoming, and a collapsed emerald Done toggle. An open form survives a tab switch.
- **No stops yet:** a trip with no stops has no panel, so a To do button sits left of the avatar instead. It's floating glass chrome (`bg-white/90 backdrop-blur-md`, rounded-xl) with the same amber badge. On mobile it opens the list as a bottom sheet (rounded-t-xl, up to 75vh, tap-outside backdrop). On desktop it opens a 384px panel under the avatar.
- **Chips:** state is a word first and a tint second: "Ready · by 27 Nov" (amber), "Overdue · was due 3 Dec" (red), "Opens 13 Nov" (gray). Rounded-full, text-xs, `ring-1 ring-inset`. Never a bare colored dot.
- **Empty state:** an emoji, one warm line ("Nothing to book yet."), and the add action. No illustrations, no guilt.

### Agent
The agent edits the same plan the family does, so what it did has to read back clearly.
- **Entry:** "Ask the agent", the first item in the profile menu on the library and trip pages, with a sparkles icon. Offline it's disabled and says "Needs a connection" under the label.
- **Modal:** white, rounded-xl, max-w-md. The prompt takes focus when it opens, and Escape closes it. While running it shows a small teal spinner, "Working on it…", one plain line per tool call, and a Cancel button.
- **Result:** the answer as body text, then a **Changes** list grouped by entity (stops, activities, …), one row per change in the form "Added: Panda Base". The progress lines drop to small gray text once the run ends so the change list carries the weight. There is no undo, so the change list is the record.

## 6. Do's and Don'ts

### Do:
- **Do** keep one meaning per functional color: sky = selected, emerald = done, orange = press, red = danger, amber = warning. Reuse them everywhere for the same meaning.
- **Do** carry personality through motion, color-coding, and emoji content markers — the playful register lives in behavior, not ornament.
- **Do** hold 44px minimum touch targets and `text-base` on inputs; the same screen is used at a desk and one-handed on a phone.
- **Do** pair every color signal with a non-color cue (icon, strike-through, label). The map and status lean on color, so meaning must survive color-blindness and bright outdoor light.
- **Do** provide a `prefers-reduced-motion` alternative for every spring, scale, and transition — required, not optional.
- **Do** reserve `backdrop-blur` for chrome floating over the map or the auth gradient.
- **Do** build hierarchy from Inter weight and size alone.
- **Do** say state in words (Ready, Overdue, Opens 13 Nov, Added: …) and let color back the words up.
- **Do** list what an agent changed after every run, grouped and named, so anyone in the family can see what is now current.
- **Do** keep the top-right corner to the profile avatar. A new action goes into the profile menu or a panel tab.

### Don't:
- **Don't** ship a **generic SaaS dashboard**: no cold gray card-grid of identical tiles, no charts for their own sake.
- **Don't** drift toward a **cluttered booking site**: no ad-dense, upsell-heavy busyness.
- **Don't** become an **enterprise admin panel**: no joyless dense tables or form-first screens where a map or timeline would tell the story better.
- **Don't** over-design: no gradient fills on content, no gradient text (`background-clip: text` is banned), no decorative glassmorphism on solid backgrounds, no motion for its own sake.
- **Don't** use `backdrop-blur` on a content card sitting on a solid background — glass is map-chrome only.
- **Don't** use wide-tracked uppercase eyebrow labels; keep labels sentence case.
- **Don't** introduce a second typeface for emphasis, or add a colored `border-left` stripe as a card accent.
- **Don't** let muted gray text fall below 4.5:1 contrast on tinted surfaces; bump toward Ink when close.
- **Don't** nag: no red counts for things that can't be done yet, no badge showing zero, no todo signal for a trip that has ended.
- **Don't** put modals or confirmation steps in front of a tick; the details are always optional and come after.

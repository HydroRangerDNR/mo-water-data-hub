---
name: Missouri Water Data Hub
description: "MoDNR Water Resources Center public-data pilot: Missouri's water today, set like a state water atlas."
colors:
  navy: "#1E3A62"
  navy-deep: "#172F51"
  navy-hover: "#2B4A75"
  navy-line: "#3A5680"
  gold: "#F2A900"
  gold-hover: "#FFBE2E"
  gold-soft: "#FFF4D6"
  gold-ink: "#7A4F00"
  selection: "#FFE3A0"
  ink: "#1A2B42"
  ink-soft: "#4A5869"
  on-navy: "#FFFFFF"
  on-navy-soft: "#C9D6E8"
  ground: "#EEF1F4"
  panel: "#FFFFFF"
  tint: "#E4EAF1"
  tint-2: "#F4F6F9"
  rule: "#C6CFD9"
  rule-soft: "#DDE3EA"
  field: "#6B7787"
  water: "#2F7FC1"
  water-deep: "#1D5A8E"
  water-fill: "#B9D7EE"
  land: "#F0EFE9"
  land-forest: "#E2E9DA"
  land-outside: "#E4E8EC"
  link: "#005A92"
  error: "#A91E23"
typography:
  wordmark:
    fontFamily: "Archivo, Archivo Fallback, Arial, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 800
    lineHeight: 1.15
    letterSpacing: "0.045em"
  display:
    fontFamily: "Archivo, Archivo Fallback, Arial, sans-serif"
    fontSize: "2.5rem"
    fontWeight: 800
    lineHeight: 1.04
    letterSpacing: "-0.018em"
  plate-subtitle:
    fontFamily: "Source Serif 4, Source Serif Fallback, Georgia, serif"
    fontSize: "1.125rem"
    fontWeight: 400
    lineHeight: 1.35
    letterSpacing: "0em"
  view-title:
    fontFamily: "Archivo, Archivo Fallback, Arial, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.005em"
  section-title:
    fontFamily: "Archivo, Archivo Fallback, Arial, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "-0.005em"
  panel-title:
    fontFamily: "Archivo, Archivo Fallback, Arial, sans-serif"
    fontSize: "1rem"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "0em"
  body:
    fontFamily: "Archivo, Archivo Fallback, Arial, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "0em"
  table:
    fontFamily: "Archivo, Archivo Fallback, Arial, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "0em"
  small:
    fontFamily: "Archivo, Archivo Fallback, Arial, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "0em"
  meta:
    fontFamily: "Archivo, Archivo Fallback, Arial, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "0em"
  map-furniture:
    fontFamily: "Archivo, Archivo Fallback, Arial, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: "0em"
  wordmark-phone:
    fontFamily: "Archivo, Archivo Fallback, Arial, sans-serif"
    fontSize: "1rem"
    fontWeight: 800
    lineHeight: 1.15
    letterSpacing: "0.035em"
  water-name:
    fontFamily: "Source Serif 4, Source Serif Fallback, Georgia, serif"
    fontSize: "13.5px"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "0.035em"
rounded:
  sm: "2px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "20px"
  "6": "24px"
  "8": "32px"
  "10": "40px"
  "12": "48px"
components:
  button-primary:
    backgroundColor: "{colors.navy}"
    textColor: "{colors.on-navy}"
    rounded: "{rounded.sm}"
    padding: "8px 16px"
    height: "40px"
  button-primary-hover:
    backgroundColor: "{colors.navy-hover}"
    textColor: "{colors.on-navy}"
  button-secondary:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.navy}"
    rounded: "{rounded.sm}"
    padding: "8px 16px"
    height: "40px"
  button-secondary-hover:
    backgroundColor: "{colors.tint}"
    textColor: "{colors.navy}"
  button-action:
    backgroundColor: "{colors.gold}"
    textColor: "{colors.navy}"
    rounded: "{rounded.sm}"
    padding: "8px 16px"
    height: "40px"
  button-action-hover:
    backgroundColor: "{colors.gold-hover}"
    textColor: "{colors.navy}"
  button-install:
    backgroundColor: "{colors.navy-deep}"
    textColor: "{colors.on-navy}"
    rounded: "{rounded.sm}"
    padding: "4px 12px"
    height: "32px"
  button-install-hover:
    backgroundColor: "{colors.navy-hover}"
    textColor: "{colors.on-navy}"
  tab:
    backgroundColor: "{colors.navy-deep}"
    textColor: "{colors.on-navy-soft}"
    typography: "{typography.panel-title}"
    padding: "8px 12px"
    height: "44px"
  tab-hover:
    backgroundColor: "{colors.navy-hover}"
    textColor: "{colors.on-navy}"
  tab-current:
    backgroundColor: "{colors.navy-deep}"
    textColor: "{colors.on-navy}"
  layer-toggle:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "8px 12px"
  layer-toggle-pressed:
    backgroundColor: "{colors.navy}"
    textColor: "{colors.on-navy}"
  plate:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.sm}"
    padding: "20px 24px 24px"
  row-selected:
    backgroundColor: "{colors.gold-soft}"
    textColor: "{colors.ink}"
---

# Design System: Missouri Water Data Hub

## Overview

**Creative North Star: "The State Water Atlas"**

The hub is set like a printed state water atlas, opened on a desk. The Department's navy is the atlas's cloth binding: the masthead at the top of every page, the band the Overview's map lies on, and the footer that closes every page. Gold is the foil stamped on that cloth, and it does only three jobs: it marks the open tab, the one main call to action on a page, and the record a visitor has chosen. Inside the binding, everything is a plate: white paper, a thin navy frame, a dated serif italic caption, and a ruled key that counts.

The Overview is the atlas opened to its first plate: Missouri drawn large, its rivers weighted by size and named along their courses, today's readings printed on it, and a key that says how many records fall in each class and on what date. The data tabs are the reference pages behind it: the same binding, type, colors and symbols, but set for work (filters, tables, charts), where precision and calm matter more than drama.

This replaces the earlier look (gray ground, white cards, a navy bar with a gold rule, system sans). Nothing of that look is to be restored: no cards of equal size as page structure, no system fonts, no gold used as a stripe or a decoration.

**Key Characteristics:**
- Navy cloth top and bottom of every page; white plates inside it.
- Gold only for the current tab, the main action and a chosen record.
- Water is the only saturated color in the background map.
- Archivo for every word of interface; Source Serif 4 Italic only for map captions and water names.
- Every map is framed like a plate, and every map has a list of the same records beneath it.
- Every number has its date next to it; missing values read "not available".

## Colors

A full palette around two brand anchors (navy and gold), with water blues for the map and a cool neutral family for grounds and rules. Data classes (streamflow, lakes, groundwater, drought) have their own scales, listed below; they are never reused as interface colors.

### Primary
- **Binding Navy** (navy): the masthead, every heading, primary buttons, map frames, the pressed layer button, the selection ring. Text on it is white (11.4 to 1) or **Light Slate** (on-navy-soft, 7.8 to 1).
- **Deep Cloth** (navy-deep): the tab bar, the footer, and the band the Overview's plate lies on. A faint grain (an SVG noise tile written into overview.css) gives it the feel of book cloth on the Overview only.
- **Navy Hover** (navy-hover) for hover on navy; **Navy Hairline** (navy-line) for lines drawn on navy, never for text.

### Secondary
- **Foil Gold** (gold): the open tab's 3 px rule, the "Run a site survey" button (navy text on gold, 5.7 to 1), the disc behind a chosen map symbol, and the gold glyph of the masthead mark. **Gold Hover** (gold-hover) for hover on gold.
- **Gold Wash** (gold-soft): a chosen row or item on white. **Gold Ink** (gold-ink) when gold-family text must sit on white (6.5 to 1). **Highlight** (selection): selected text.

### Tertiary
- **River Blue** (water): river lines on the Overview map, weighted by stream order.
- **Deep Water** (water-deep): river and lake names (serif italic, 6.3 to 1 on the land color, with a pale halo).
- **Lake Fill** (water-fill): lakes and wide rivers in the background map.
- **Link Blue** (link): text links and the focus ring on light grounds (7.3 to 1 on white).
- **Alert Red** (error): errors and the survey's site marker only.

### Neutral
- **Ink** (ink, 14.3 to 1 on white) for body text; **Slate** (ink-soft, 7.3 to 1 on white, 6.4 on the ground) for secondary text, dates and notes.
- **Endpaper** (ground) behind panels on the data tabs and under the Overview's plate.
- **Paper** (panel) for plates, panels and tables; **Header Tint** (tint) for table header rows and skeletons; **Row Hover** (tint-2).
- **Rule** (rule) for panel borders; **Soft Rule** (rule-soft) between rows inside a panel; **Field Edge** (field, 4.5 to 1 on white) for form field borders.
- **Limestone** (land) for land inside Missouri on the map, **Ozark Green** (land-forest) where the map file marks forest, **Faded Neighbor** (land-outside) for the states around Missouri.

### Data scales (defined in site/js/components.js, shared by every map, legend and table)
| Scale | Classes and colors | Second cue (never color alone) |
|---|---|---|
| Streamflow compared with normal (USGS percentile class) | Much below #A6611A, Below #DFC27D, Normal #F5F5F5, Above #92C5DE, Much above #0571B0, Not ranked #B8BEC6 | Double down triangle, down triangle, circle, up triangle, double up triangle, diamond |
| Lakes, percent full | Under 50% #A6611A, 50 to 75% #DFC27D, 75 to 90% #BDBDBD, 90 to 99% #92C5DE, Full #0571B0 | Each circle is filled with water to its percent full, with a dark water line |
| Groundwater, 30-day trend | Rising #0571B0, Steady #F5F5F5, Falling #A6611A, Not enough data #B8BEC6 | Up arrow, rounded bar, down arrow, small dot |
| Drought (U.S. Drought Monitor, official colors) | None #FFFFFF, D0 #FFFF00, D1 #FCD37F, D2 #FFAA00, D3 #E60000, D4 #730000 | Hatching that gets denser with each category (dots, then lines, then cross-hatching) |

Every symbol has a dark ink outline (#1F2F45) so it stands out on the background map.

### Named Rules
**The Foil Rule.** Gold appears in exactly three roles: the open tab, the page's one main action, and the chosen record. A gold stripe, border, icon tint or background anywhere else is a mistake.

**The One Saturated Background Rule.** In the background map, only water is saturated. Land, roads, towns and borders stay pale and gray so every data color reads.

**The Counted Ink Rule.** Every color on the site comes from the tokens above or the data scales. No one-off grays: if a new gray seems needed, one of Slate, Rule, Soft Rule or Field Edge already does that job.

## Typography

**Interface Font:** Archivo (with a matched Arial stand-in while it loads)
**Plate Font:** Source Serif 4 Italic (with a matched Times stand-in)

**Character:** Archivo is a grotesque made for technical text, with a width axis: its wide capitals set the masthead like stamped cover lettering, its normal width carries every label, number and table, and its narrow width sets the map's degree ticks. Source Serif 4 Italic is the printed map's voice for captions and water: the dated subtitle under a map's title and the river and lake names on the map.

Both are kept on the site (site/fonts/, SIL Open Font License); see site/fonts/README.md.

### Hierarchy
- **Wordmark** (800, 112% width, uppercase, 1.25rem; 1rem on phones): "Missouri Water Data Hub" in the masthead only.
- **Display** (800, 104% width, from 1.75rem to 2.5rem with the window, line height 1.05): the Overview's title only.
- **Plate subtitle** (Source Serif 4 Italic 400, 1rem; 1.125rem from 1400 px; line height 1.35; in Slate): what a map shows and its date, under the map's title, always on one line beside the call to action at desktop widths (keep it under about 85 characters); the date in 600 navy.
- **View title** (700, 1.5rem): each data tab's title.
- **Section title** (700, 1.25rem): sections under a plate, such as the Overview's list.
- **Panel title** (700, 1rem): titles inside panels and the Overview's key column.
- **Body** (400, 1rem, 1.5; measure 72ch): sentences and help.
- **Table** (400, 0.9375rem): table cells and facts.
- **Small** (0.875rem): help text, dates, tab labels on phones.
- **Meta** (0.8125rem): notes under numbers, map credits, ranges in the key.
- **Map furniture** (600, 0.75rem, 85% width for the degree ticks): the degrees on the map frame, the scale bar, the map's attribution and the wheel hint; nowhere else.
- **Water name** (Source Serif 4 Italic 600, 13.5px, tracked 0.035em): river and lake names on the map, with a pale halo.

Numbers use tabular figures everywhere (set on the page body), so columns of numbers line up. Headings balance their line breaks; paragraphs avoid lone last words.

### Named Rules
**The Caption Rule.** Serif italic is for what a map shows and for water names, nothing else: never a button, label, table or heading.

**The Cover Rule.** Wide capitals belong to the masthead's title alone. Headings inside the page are mixed case.

## Layout

**One 8 px rhythm** with 4 px half steps (spacing tokens 1 to 12). More space above a heading than below it. The page is at most 100rem wide, with 24 px side margins (12 px on phones).

**The shell** (every tab): masthead row (56 px: mark, title and pilot label at left, the data refresh line at right; it reads "Offline: data as of" and the date when the data come from a saved copy), then the tab bar (44 px tabs in one row; on phones, a grid of four columns and two rows, so all eight tabs stay in view; at its right end, above 900 px, the quiet outlined "Install app" button, shown only when the browser offers to install the hub), then the open tab, then the navy footer. Nothing focusable sits before the tabs except the skip link. The open tab's area is at least the window's height, so the footer starts below the fold.

**The Overview plate** (from 1101 px): the plate runs the full window width on the navy cloth. Across its top, one title row about 80 px tall: the title and the serif subtitle at left, the call to action (its line of text beside the gold button) at right, closed by a 2 px navy rule. Below, the map is the hero: the map frame takes 7 parts of the width and the key column 3 (at least 20rem), so the map is about 69% of the plate. The frame's height is the window's height less 15.25rem (28rem to 56rem): 656 px in a 900 px window, 556 px in an 800 px one, ending just above the fold with the whole state in view. "What is this?" sits under the map; the key column runs beside both. From 721 to 1100 px the key moves under the map in two columns; at 720 px and below everything stacks (title, button, map at a 1.08 aspect, layer buttons, key) and the degree ticks are hidden.

**Data tabs:** filters, map and details side by side above a table (views.css), unchanged in this pass.

### Named Rules
**The Registered Twin Rule.** Every map has a list of the same records beneath it, in the same symbols and order of classes; choosing a record in either one marks it in both.

**The Fold Rule.** On the Overview, the map frame ends above the fold and the whole of Missouri is visible without scrolling at desktop sizes; the key may continue below the fold, the map may not.

## Elevation & Depth

Flat, like print. Depth appears in two places only: the Overview's plate lies on the cloth with a soft two-part shadow (a 1 px contact shadow and a long soft one below), and things that float over a map (zoom buttons, popups) carry a small soft shadow. Panels, tables and buttons have no shadow; they are separated by rules and grounds.

### Shadow Vocabulary
- **Plate** (`0 1px 2px rgba(10,22,40,.20), 0 18px 40px -18px rgba(10,22,40,.55)`): the Overview's plate on the cloth.
- **Float** (`0 2px 4px rgba(10,22,40,.16), 0 8px 20px -8px rgba(10,22,40,.35)`): map controls, popups, the chosen map symbol's disc.

## Shapes

Square cut, like printed plates: a 2 px corner on buttons, fields, panels, plates and popups. Circles appear only in data symbols and the chosen record's disc. Maps on the Overview sit in a double navy frame (an outer 1 px line, a 20 px band carrying the degrees of latitude and longitude, an inner 1 px line). Keys and tables are ruled rows, not boxes.

## Components

### Buttons
- **Primary** (navy, white text, 40 px tall, 2 px corners, 650 weight): the main action inside a panel, such as "Run site survey" in the survey form.
- **Secondary** (white, navy text and edge; tint on hover): "Open Streamflow" and similar. Pressed toggles in the data tabs (aria-pressed) turn navy.
- **Action** (gold, navy text, a darker gold edge): one per page at most, for the page's main call to action ("Run a site survey" on the Overview). Its focus ring is navy.
- **Install app** (`.install-app`, on the tab bar's deep cloth): transparent, white text, a light slate 1 px edge, a small line icon of an arrow into a tray, 32 px tall; a lighter navy on hover, gold focus ring. Never gold: it is not the page's call to action.
- Every button shows a hover state, a 3 px focus ring offset 2 px (blue on light grounds, gold on navy), and a disabled state where it applies.

### Navigation
- **Tab bar:** ordinary links on the deep cloth; light slate text, white with a gold 3 px rule under the open tab (aria-current="page"), a lighter navy on hover. Never icons, never pills.
- **Footer:** navy cloth, two lines: the public-data promise and the About link (white, gold on hover).

### Layer toggles (Overview)
Four buttons in a group titled "Show on the map", one per layer, each with a drawn line icon (one stroke weight, never a data shape), the layer name and date on the first line and the headline number under it ("76 of 218 ranked gages below normal"). The pressed one is navy with white text and a gold icon (aria-pressed). Each sits beside an "Open" link to its tab. Two lines are always kept for the headline, so all four rows are the same height whatever their text, before and after the numbers load.

### The Explanation key (signature)
The map key is a ruled table: a symbol, the class name with its range in small slate text beneath, and the count of records in that class, right-aligned in bold navy tabular figures; a total row under a navy rule; then a note with the source and the date, and the actions ("Open Streamflow", "Show as a list"). Every row is 2.75rem tall. Space is kept for the longest key so switching layers never moves the page. Any future map key on any tab should take this form.

### The plate (Overview)
White paper on the cloth: the title, the serif italic subtitle naming what the map shows with its date in bold navy, the map in its double frame with degree ticks, a credit line under the frame naming who publishes each layer, and the key column.

### Map styling
- **Background map** (site/js/basemap.js): the site's own style for the OpenStreetMap basemap file, drawn by protomaps-leaflet. Land in Limestone with Ozark Green forest and pale farmland; lakes and wide rivers in Lake Fill with a thin darker shore; highways white with a faint edge; state lines thin, dashed and gray; towns in Archivo (600 for the larger towns), neighboring states in faint spaced capitals, Missouri's own name left off; lake names in the serif italic. Narrow rivers and streams from the basemap appear only when zoomed in.
- **Overview overlays** (site/js/views/overview.js), from the bottom: faint county lines; rivers from rivers.geojson in River Blue, 0.8 to 3.6 px by stream order and growing with zoom; the neighboring states faded under a pale veil (Missouri cut out of it); Missouri's line in navy on a white edge; the data symbols; the town and lake names (a second, see-through basemap layer, `addBasemap(map, { labelsAbove: true })`, with their pale halo, so symbols never hide a city's name; clicks pass through to the symbols); the largest rivers' names along a calm stretch near the middle of their course in Missouri, hidden when they do not fit.
- **Symbols:** the data scales above, 12 px at the statewide view, 15 px once zoomed in (zoom 7.75 or more), 11 px on phones; the chosen record gets the navy selection ring on a gold disc. Where symbols crowd (St. Louis, Kansas City) they are spread apart at each zoom, as printed maps nudge crowded symbols: the rarer, more extreme readings keep their exact place and stack on top, and the others move at most about three symbol widths to the nearest free spot. Every record is also in the list under the map.
- **Site survey symbols** (site/js/mapview.js) use shapes the data tabs do not: streamgage = square with a wave, dam = a dam's cross-section, power plant = hexagon with a lightning bolt, observation well = ring with a center dot, site = red ring; the river trace is solid blue upstream and dashed navy downstream. No shape means two things anywhere on the site.
- **Motion:** the one moving moment on the site: the first time the Overview map draws, its rivers draw in from their sources over 1.4 seconds (an exponential ease-out) and then hold still. Nothing else animates; state changes take 150 ms color transitions. Visitors who ask for reduced motion get no animation at all.
- The mouse wheel zooms a map only after a click on it, so a map never captures the page's scrolling. The line that says so is small text with a pale halo (no box) above the scale bar at the map's bottom left, shown only while the pointer is over the map or the map has keyboard focus.

### Tables, popups, loading and empty states
- **Tables** (views.css and style.css): a bordered paper box, tinted header row, a rule under each row, faint column lines, 2.25rem rows, sticky header, the chosen row in Gold Wash.
- **Popups:** paper with a 1 px navy edge and the float shadow: the record's name in navy, its class with its symbol, a few ruled facts each with a date, and a link to its tab.
- **Loading:** gray skeleton bars of the finished content's shape (no spinners, no animation), so nothing moves when data arrive. **Empty or missing:** a navy title saying what is missing and a sentence saying what to do; the rest of the page keeps working.

## Do's and Don'ts

### Do:
- **Do** put every number next to its date, and write "not available" for a missing value.
- **Do** give every map a list of the same records, and every symbol a second cue besides color.
- **Do** keep gold to the open tab, the main action and the chosen record (The Foil Rule).
- **Do** take colors only from the tokens and the data scales (The Counted Ink Rule).
- **Do** keep repeated rows the same height and on the same 8 px rhythm; measure them, do not judge by eye.
- **Do** set map captions and water names in Source Serif 4 Italic, and everything else in Archivo.

### Don't:
- **Don't** build pages from rows of same-size cards, a big-number "hero metric" block, or a small label above a heading.
- **Don't** use gold as a stripe, border or decoration, or a colored bar down one side of a box.
- **Don't** add icons drawn from text characters or emoji; draw them as SVG with one stroke weight.
- **Don't** reuse a data symbol's shape for anything else, or a data color as an interface color.
- **Don't** animate anything except the Overview's one river draw-in, and never without the reduced-motion check.
- **Don't** let a map capture the page's scrolling, or show a count of "Missouri" records that includes records outside the state.

## Implementation notes (for the next pass)

Where the system lives, so the data tabs can be brought fully into it.

- **Tokens:** CSS custom properties at the top of site/css/style.css. Names: `--navy`, `--navy-deep`, `--navy-2` (hover), `--navy-line`, `--gold`, `--gold-2` (hover), `--gold-soft`, `--gold-ink`, `--ink`, `--ink-soft`, `--on-navy`, `--on-navy-soft`, `--ground`, `--panel`, `--tint`, `--tint-2`, `--rule`, `--rule-soft`, `--field`, `--water`, `--water-deep`, `--water-fill`, `--land`, `--land-outside`, `--blue` (links and focus), `--red`, `--selection`; type `--font-ui`, `--font-plate`, `--text-map` (0.75rem, map furniture only), `--text-xs` (0.8125rem) through `--text-xl` (1.5rem) and `--text-display`; space `--space-1` to `--space-12`; `--radius` (2px); `--shadow-plate`, `--shadow-float`; `--ease-out`, `--fast` (150ms); `--page-width`, `--gutter`. The older token names used by views.css (`--navy`, `--gold`, `--blue`, `--red`, `--ink`, `--ink-soft`, `--ground`, `--panel`, `--tint`, `--rule`, `--field`, `--radius`, `--space-*`) are kept with new values.
- **Shell classes** (site/index.html, style.css): `.site-header` (also used by report.html), `.site-header__inner`, `.site-header__brand`, `.site-header__mark`, `.site-header__titles`, `.pilot-label`, `.h1-sub`, `.data-status`, `.tabs`, `.tabs__list`, `.tabs__link`, `.site-footer` plus `.hub-footer` (navy footer on index.html only), `.views`. The shell marks the open tab on `<main data-open-tab="...">`.
- **Buttons:** `.button` with `.button--primary`, `.button--secondary`, and the new `.button--action` (gold). Leaflet's zoom buttons, scale bar, attribution, popups and the wheel hint (`.map-wheel-hint`) are restyled in style.css for every map.
- **Overview** (site/css/overview.css, every class starts with `ov-`): `.ov-cloth`, `.ov-plate`, `.ov-plate__head`, `.ov-titles`, `.ov-subtitle`, `.ov-cta`, `.ov-plate__body`, `.ov-mapside`, `.ov-mapframe`, `.ov-map`, `.ov-ticks`, `.ov-credit`, `.ov-key`, `.ov-key__heading`, `.ov-layer-list`, `.ov-layer__toggle` (and `__icon`, `__name`, `__date`, `__line`, `__open`), `.ov-keytable` (the Explanation key), `.ov-legend__note`, `.ov-legend__actions`, `.ov-pop` (popup), `.ov-records`, `.ov-about`, `.ov-river-name`, `.ov-symbol.is-selected`.
- **Still to bring into the system on the data tabs** (views.css, components.js, not changed in this pass): hard-coded colors (#FDF0CC chosen row, #F3F6F9 row hover, #FFF6DC and #E5C46B notes, #D5DFEA sort hover, chart colors) should use `--gold-soft`, `--tint-2` and the other tokens; the map label tooltip sets its own font and should use `--font-ui`; each data tab's map key should take the Explanation key's form (symbol, class and range, count, total, dated note); each data tab's map could sit in the plate frame; and the selection ring drawn by components.js (navy ring on white) could gain the gold disc the Overview uses.

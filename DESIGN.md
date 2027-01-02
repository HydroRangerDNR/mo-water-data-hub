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
    fontFamily: "Century Schoolbook, C059, New Century Schoolbook, TeX Gyre Schola, Georgia, serif"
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

The hub is set like a printed state water atlas, opened on a desk. The Department's navy is the atlas's cloth binding: the masthead at the top of every page, the band the Overview's map lies on, and the footer that closes every page. Gold is the foil stamped on that cloth, and it does only three jobs: it marks the open tab, the one main call to action on a page, and the record a visitor has chosen. Inside the binding, everything is a plate: white paper, a thin navy frame, a dated serif caption, and a ruled key that counts.

The Overview is the atlas opened to its first plate: Missouri drawn large, its rivers weighted by size and named along their courses, today's readings printed on it, and a key that says how many records fall in each class and on what date. The data tabs are the reference pages behind it: the same binding, type, colors and symbols, but set for work (filters, tables, charts), where precision and calm matter more than drama.

This replaces the earlier look (gray ground, white cards, a navy bar with a gold rule, system sans). Nothing of that look is to be restored: no cards of equal size as page structure, no system fonts, no gold used as a stripe or a decoration.

**Key Characteristics:**
- The navy binding at the top of every page (masthead and plate index); plates on the endpaper inside it; a serif colophon under a double rule at the foot (see State water atlas).
- Gold only for the current tab, the main action and a chosen record.
- Water is the only saturated color in the background map.
- Archivo for every control, label, number and table; the upright atlas serif (the Century Schoolbook stack Plate 8 uses) for the words of each plate (titles, sentences, captions, rail headings); Source Serif 4 Italic for water names only.
- Every map is framed like a plate, and every map has a list of the same records beneath it.
- Every number has its date next to it; missing values read "not available".

## State water atlas

The hub is one atlas: each view is a plate, set in the manner of a printed state water atlas (approved mockup V2, December 2026). This section governs where the older notes below differ. Visitors know a plate by its tab's name, never by a number (decided 2026-12-31): no plate numbers in tabs, headings, browser titles, links, captions or prose. The numbers this file uses (Plate 1 Overview, 2 Lakes, 3 Lake groups, 4 Streamflow, 5 Groundwater, 6 Drought, 7 Site survey, 8 Drawdown) are the code's own (`data-plate`). Plate 8, Drawdown, is the drawdown tool on its own page (`site/drawdown/`), on its own warm paper; nothing in this section applies inside it, and its paper and gold never appear on the hub.

**Where it lives.** Tokens: `site/css/atlas/tokens.css` (loaded first by `css/style.css`, so `report.html` has them too). The binding: `css/atlas/binding.css`, with its markup in `site/index.html` and its behavior in `js/shell.js`. The plate frame: `css/atlas/plate.css` and `js/atlas.js` (`window.HubAtlas`, documented at the top of the file). The Leaflet map's frame, the names set on a map and the data plates' shared pieces: `css/views.css` and `js/components.js` (`window.HubUI`). Each plate's own rules: `css/plates/`. Every atlas class starts with `at-`.

### Stock and ink

The hub is printed on WDH stock: the endpaper (`--ground`, #EEF1F4) behind every plate, white paper (`--panel`) under maps and charts, navy (#1E3A62) for the binding, every rule and the map linework, and gold (#F2A900) as the foil (the open plate's rule, the page's one main action, a chosen record). The atlas adds a few inks of its own: the red Draft stamp (`--at-stamp` #A3271B, 6.1 to 1 on the plate index's band), the drawdown notice's deep red on its tint (`--at-stamp-deep` on `--at-stamp-tint`, 8.4 to 1), the stamp drawn on navy (`--at-stamp-on-navy`, 8.2 to 1) and the dark outline every map symbol carries (`--at-symbol-ink`).

### Type

Two downloaded families, both kept in `site/fonts/`, and one serif the visitor's computer supplies; no other font is used or downloaded.
- **The atlas serif, upright** (`--font-plate`: "Century Schoolbook", "C059", "New Century Schoolbook", "TeX Gyre Schola", Georgia) is the atlas's voice, as the approved V2 plates set it (V2's "Atlas Serif" is C059 roman and bold): the masthead's name (700, 21 px), plate titles (400, 34 px; 32 px at 1280 by 800), the sentence under a title (18 px), the rail's answer line (21 px), rail and section headings (700, 18 and 20 px), plate-list names, figure captions (14 px, with "Figure 1." in 700 ink), "Ask next" questions (18 px), the chosen lake's big percent and the colophon (14 px). It is the same stack Plate 8 uses (`site/drawdown/css/tokens.css` `--serif`), so the hub and Plate 8 speak in one voice across the crossing. It is not downloaded; where none of the Schoolbook cuts is installed, Georgia sets it. This widens the Caption Rule below: the serif carries the words of each plate, but never a button, a form label, a table cell or a number in a key.
- **Source Serif 4 Italic** (`--font-water`, kept in `site/fonts/`) is for water names only: rivers and lakes on the maps (Leaflet labels, the Overview's river names, the base map's lake names) and lake, gage and member-lake names in the tables. A chosen record's name is set upright and bold in the atlas serif.
- **Archivo** carries every control, label, number, table, key and map figure: the plate index (600, 15 px), blanks in a sentence (650, navy, underlined), degree figures (600, 12 px, 85% width).
- Sizes (tokens): 12 px map furniture only, 13 px notes and table headers, 14 px help and captions, 15 px tables, 16 px body, 18 px sentences and rail headings, 20 px section headings, 21 px answers, 34 px titles, and 11 px the Draft stamp (heavy, spaced). Nothing on screen is under 11 px, measured by `scripts/ui_check.py` at 1440 by 900 and 1280 by 800.

### One spacing scale, rule weights

Space comes from one scale: 4, 8, 12, 16, 24, 32 and 48 px (`--space-1`, `-2`, `-3`, `-4`, `-6`, `-8`, `-12`; the older names `--space-5` and `--space-10` now sit on the scale at 24 and 48). The plate's side margin is 32 px (24 px at 1360 px and below), the rail 376 px (344 px), the gap between figure and rail 32 px. Rules are navy: 0.6 px for the hairline inside a neat line, 1 px between rows and sections, 1.6 px for a map's neat line, and a 3 px double rule under a plate's head and over the colophon. Soft rules between table and key rows use `--rule`. The map frame's own measures (the 26 px band that carries the degree figures, the 7 px tick, the 10 px cross) are linework, not spacing, and are tokens of their own.

**Measured, at 1440 by 900 and 1280 by 800, on every hub page** (Plates 1 to 7 and About):
- One left and right edge: the masthead's mark, the first plate tab, the plate head, the body, every lower section, the foot and the colophon all start 32 px from the window's edge (24 px at 1280) and end the same distance from the other edge.
- The plate head is the same height on every plate but the Site survey, whose note at the right is longer (97 px at 1440 by 900, 95 px at 1280 by 800), so titles stay put from tab to tab.
- The rail is 376 px (344 px), its parts 24 px apart, each under a 1 px navy rule with 16 px under the rule; every rail heading is the serif at 18 px.
- Every key, on every plate, has a 2rem header over a navy rule, rows 2.75rem tall under soft rules and a 2rem symbol column, so the class names start at the same place on every plate.
- Every ruled table has 13 px headers over a navy rule, 15 px cells in rows 2.25rem tall, and soft rules between rows.
- No text under 11 px, no clipped or overlapping text, no sideways scroll (also at 390 px wide), and leaders start on the words or box they belong to and end at the ring or edge of their symbol.

### The binding

- **Masthead** (58 px of navy cloth with a faint weave): the gold Missouri mark; the name "Missouri Water Data Hub" in the serif with the **Draft** stamp beside it (the sitewide draft label); the line "A living atlas of Missouri's water. MoDNR Water Resources Center public-data pilot"; and at the right the data refresh line ("Data refreshed Dec 30, 9:25 AM Central", or "Offline: data as of ..." when the data come from a saved copy), which keeps the row's height whatever it says.
- **Plate index** (a 50 px band of `--tint` under the masthead): thumb tabs, each with its name alone: Overview, Lakes, Lake groups, Streamflow, Groundwater, Drought, Site survey, Drawdown (with its Draft stamp), and About at the far right; after it, the quiet outlined "Install app" button when the browser offers one (navy on the band, never gold). A tab's side padding is 16 px (12 px at 1280), and the gold rule is as wide as its words. The open plate is cut from the endpaper (navy edges, the band's rule running under the others), with the 3 px gold rule under its name (`aria-current="page"`). Plate 8 is an ordinary link to `drawdown/index.html`, never a view of this page, so it is never marked open here. The shell reads the views from the links whose address starts with `#/`; each link's accessible name is the tab's name.
- Nothing focusable comes before the plate index except the skip link. On phones the index wraps into equal cells (three across, two below 480 px), so every plate stays in view.
- **Colophon** (every page's foot, under the double rule, in the serif, as on the approved plates): the sitewide draft sentence (`HubDraft.SITE` from `js/draft.js`, written in by the shell, in deep red Archivo); "**About this atlas.**" (what the hub is, that it is refreshed every day, with streamflow about every 4 hours, and is a Water Resources Center pilot, that missing values say "not available" and are never shown as zero, and that it describes conditions and does not rate or approve any water use); and the About link. Sources are named in each plate's own foot and captions, not in the colophon.

### A plate

- **Head** (`HubAtlas.plateHead`): the title, set flush with the figure under it, which states what is shown and the date of its data from `data/manifest.json` or the plate's own file, such as "Statewide water conditions, December 29, 2026" (never a question; only the drawdown tool keeps question headlines); the editable sentence under it, whose blanks are real drop-downs set as underlined navy words (`HubAtlas.blank`; Plate 7's number fields are its own, css/survey.css); and at the right the data date line ("Data of December 29, 2026") with a short note or the page's one gold action. A 3 px double navy rule closes the head. While a date loads, a gray bar holds its place; a missing date reads "not available".
- **Body** (`.at-body`): the main figure at the left, the rail at the right, starting on one line under the head. On a data plate the main figure is the map, as tall as the window below the head, so it ends just above the fold at both desktop targets. On Streamflow and Groundwater one row stands over the map: the search box, the count and "Clear filters", right under the sentence whose blanks are the other filters; the map gives up 20 px for it and Missouri keeps its size. Below 1100 px the rail goes under the figure.
- **Rail** (`.at-rail`): its parts follow one another under 1 px navy rules, not in boxes: the answer (the plate's finding in a sentence or two), the ruled key, the plate's own parts, and "Ask next". On Lakes, Streamflow and Groundwater a chosen record's details come first, over the answer, under the record's own name; until one is chosen a one-line hint under the answer says what a click does. That rail ends level with the map's foot (beside the table, at the window's), stays beside the map and the table, and scrolls inside itself, from its top at every choice, so a click never moves the page or the map. What does not fit fades out over the navy rule at its foot. Beside the name a text button ("All lakes") clears the choice and brings the answer and the key back. The details run: the card (today's value, its class, its date, the look-back ruler) with a one-line caption; the facts, first those the card does not give; a note with the rest of the caption (unit, scale, source); the past-year chart. The chart is below what the rail shows at first at both desktop targets, so a text button at the end of the card's caption ("Past year") brings it to the top of the rail. Drought keeps the older order: the answer, the filters, the key, then the chosen county (titled "Chosen county" until one is chosen).
- **Figures** (`HubAtlas.figure`): every map, chart and table is a numbered figure, "Figure 1.", "Figure 2." and so on from 1 on each plate, with a serif caption under it saying what is shown, its date and its source (a chosen record's card says the source in the note after its facts). They are numbered in reading order, as the approved plates number them: the main figure first, then the rail's figures from the top, then what follows under the map (Lakes: the map 1, the look-back ruler 2, the table 3; once a lake is chosen, the map 1, the chosen lake's card 2, the look-back ruler 3, the table 4). The order comes from the page's structure, not from measured positions, so it is the same at every window size. `HubAtlas.renumber` writes the numbers, so a figure added later takes its place in the count, and a cross-reference made with `HubAtlas.figureLabel` follows it.
- **Ruled key** (`HubAtlas.ruledKey` as `.at-key`, and `HubUI.mapKey` as `.hub-keytable` on the data plates, set to the same measures): a table that counts, never color alone: a 2rem symbol column, the class in words with its range beneath, an optional share bar, and the count in bold navy figures; a header 2rem tall over a navy rule; soft rules between rows; a total under a navy rule; a dated note under it. Every row is 2.75rem tall. A count still loading is a gray bar; a missing one reads "not available".
- **Ask next** (`HubAtlas.askNext`): two to four plain questions, each a serif link with an arrow and, inside the link after the arrow, the name of the tab it opens set small in Archivo and not underlined ("Lakes"; "Drawdown" opens `drawdown/index.html`). The question's last word, the arrow and the plate stay on one line, so the plate never wraps alone.
- **Lower sections** (`.at-section`): under the body, each opens under a 1 px navy rule with a serif heading: the full row of numbers, the table figure with its CSV download, the notes and sources. A plate may end with its foot (`.at-foot`): its own sources at the left, a note at the right.
- **Ruled tables** (`.at-table`, and the data plates' `.hub-table`, set to the same measures): 13 px headers in `--ink-soft` over a navy rule, 15 px cells, a soft rule under each row, no box and no column lines, rows 2.25rem tall, numbers right-aligned in tabular figures; on a data table the chosen row is in Gold Wash, the header stays in view while it scrolls, and the record's name column stays in view while it scrolls sideways. A data table with more columns than its column has room for scrolls sideways inside its box (the page never does), with a soft shadow at the box's right edge until its last column is in view. The Site survey's and the printed report's tables (`.table-wrap`, style.css) keep their ruled box, for paper.
- **Draft notice** (`.at-notice`): the drawdown sentence in a ruled red box with its stamp, wherever a plate shows drawdown results (the survey's section 5).

### Map linework and labels

Every map is set like an engraved plate, on white paper: a 26 px band round the map carrying the degree figures ("94°", Archivo 12 px navy, at least 40 px apart); the 1.6 px navy neat line at the map's edge with a 0.6 px hairline 3.5 px inside it; a 7 px tick inward at each degree where a meridian or parallel meets the neat line; and a 10 px engraved cross (navy at half strength) at each whole degree inside the map, drawn under the data so symbols and names sit over it. Zoomed in, the lines step down to half, quarter and tenth degrees, and decimal latitudes are set along the band.
- Static SVG maps draw it with `HubAtlas.neatLine(svg, box)` and `HubAtlas.graticule(svg, projection, step)`; the projection is any function from `[lon, lat]` to `[x, y]` (meridians need not be vertical). The crosses come back in their own group, so a plate can move them under its symbols.
- Leaflet maps get the same linework from `HubUI.frameTicks(map, box)`: the frame and figures in an overlay over the map's layers and under its zoom buttons, the crosses in a map pane under every data layer.
- **Names on a map** (`HubUI.mapLabel` on Leaflet maps, the `at-map-*` classes on the survey's SVG ring map): water names in the serif italic in Deep Water; other names in Archivo; a reading under a name in Archivo 600; the chosen record's name in bold ink; and the ruled callout (a white box with a 1 px navy edge, its reading under its name) with a hairline leader from the box edge nearest its point to a navy ring round the point. Leaders are computed from what is drawn, never placed by hand: a callout's leader leaves its box at the edge nearest the point; a name's leader leaves the nearest line of words itself (beside a line, from its end at mid-height; above or below, from its top or bottom edge), 2 px off the letters, so it never starts in the empty part of a label beside a shorter line; every leader stops at its symbol's ring or edge. Every name has a paper halo: a 2 px stroke of paper painted under each letter (`-webkit-text-stroke` with `paint-order: stroke fill`; the older eight 1 px shadows and soft glow stay for browsers that do not paint it), so a state line or river passing under a name is masked at the letters rather than striking them through. Plate 2's solver also keeps the state line out of each line of words where it can, and keeps leaders off other names. Names never take the pointer: clicks pass through to the symbols. A river callout does: a click on its box chooses its own gage, never one hidden under the box. Each plate places its own names (Plate 2's small solver, Plates 1 and 4's callout places).
- **Map behavior:** clicking a symbol chooses it and never moves or zooms the map; hovering shows its name; the mouse wheel zooms once the pointer has rested on the map for half a second, with no click; the main controls are open and labeled in words.

### Named Rules

**The Statement Rule.** A plate's title states what is shown and its date. Questions belong to "Ask next" and to the drawdown tool's own headlines.

**The Numbered Figure Rule.** Every map, chart and table on a plate is a numbered figure with a caption naming what it shows, its date and its source.

**The Linework Rule.** Rules and map linework are navy, in four weights only (0.6, 1 and 1.6 px, and the 3 px double); gold is never a rule except under the open plate.

**The One Scale Rule.** Every margin, padding and gap is on the scale of 4, 8, 12, 16, 24, 32 and 48 px; measure it, do not judge by eye.

**The Same Part, Same Measure Rule.** A part that appears on more than one plate (the head, the rail's rules and headings, a key, a ruled table, Ask next, the foot) has one set of measures, written once in `css/atlas/plate.css` or `css/views.css`; a plate's own file never resizes a shared part.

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
| Lakes, percent full | Under 50% #A6611A, 50 to 75% #DFC27D, 75 to 90% #BDBDBD, 90 to under 100% #92C5DE, Full #0571B0 | Each circle is filled with water to its percent full, with a dark water line |
| Groundwater, 30-day trend | Rising #0571B0, Steady #F5F5F5, Falling #A6611A, Not enough data #B8BEC6 | Up arrow, rounded bar, down arrow, small dot |
| Drought (U.S. Drought Monitor, official colors) | None #FFFFFF, D0 #FFFF00, D1 #FCD37F, D2 #FFAA00, D3 #E60000, D4 #730000 | Hatching that gets denser with each category (dots, then lines, then cross-hatching) |

Every symbol has a dark ink outline (#1F2F45) so it stands out on the background map.

### Named Rules
**The Foil Rule.** Gold appears in exactly three roles: the open tab, the page's one main action, and the chosen record. A gold stripe, border, icon tint or background anywhere else is a mistake.

**The One Saturated Background Rule.** In the background map, only water is saturated. Land, roads, towns and borders stay pale and gray so every data color reads.

**The Counted Ink Rule.** Every color on the site comes from the tokens above or the data scales. No one-off grays: if a new gray seems needed, one of Slate, Rule, Soft Rule or Field Edge already does that job.

## Typography

**Interface Font:** Archivo (with a matched Arial stand-in while it loads)
**Plate Font:** the upright atlas serif ("Century Schoolbook", "C059", "New Century Schoolbook", "TeX Gyre Schola", Georgia), not downloaded
**Water Font:** Source Serif 4 Italic (with a matched Times stand-in)

**Character:** Archivo is a grotesque made for technical text, with a width axis: its wide capitals set the masthead like stamped cover lettering, its normal width carries every label, number and table, and its narrow width sets the map's degree ticks. The upright Century Schoolbook serif is the atlas's printed voice for titles, sentences and captions. Source Serif 4 Italic is the printed map's voice for water: the river and lake names on the map and in the tables.

Archivo and Source Serif 4 are kept on the site (site/fonts/, SIL Open Font License); see site/fonts/README.md.

### Hierarchy
- **Wordmark** (800, 112% width, uppercase, 1.25rem; 1rem on phones): "Missouri Water Data Hub" in the masthead only.
- **Display** (800, 104% width, from 1.75rem to 2.5rem with the window, line height 1.05): the Overview's title only.
- **Plate subtitle** (the atlas serif 400, 1rem; 1.125rem from 1400 px; line height 1.35; in Slate): what a map shows and its date, under the map's title, always on one line beside the call to action at desktop widths (keep it under about 85 characters); the date in 600 navy.
- **View title** (700, 1.5rem): each data tab's title.
- **Section title** (700, 1.25rem): sections under a plate, such as the Overview's list.
- **Panel title** (700, 1rem): titles inside panels and the Overview's key column.
- **Body** (400, 1rem, 1.5; measure 72ch): sentences and help.
- **Table** (400, 0.9375rem): table cells and facts.
- **Small** (0.875rem): help text, dates, tab labels on phones.
- **Meta** (0.8125rem): notes under numbers, map credits, ranges in the key.
- **Map furniture** (600, 0.75rem, 85% width for the degree ticks): the degrees on the map frame, the scale bar's figures, the north arrow's "N", the neighboring states' names (spaced capitals) and the map's attribution; nowhere else.
- **Water name** (Source Serif 4 Italic 600, 13.5px, tracked 0.035em): river and lake names on the map, with a pale halo.

Numbers use tabular figures everywhere (set on the page body), so columns of numbers line up. Headings balance their line breaks; paragraphs avoid lone last words.

### Named Rules
**The Caption Rule.** The upright serif carries the words of a plate (its title, sentence, captions and rail headings), and the serif italic carries water names, nothing else: never a button, a form label, a table cell or a key's number. (Widened for the State water atlas.)

**The Cover Rule.** The masthead's name is set in the serif, in mixed case; spaced capitals are kept for neighboring states on maps. Headings inside the page are mixed case.

## Layout

**One spacing scale** of 4, 8, 12, 16, 24, 32 and 48 px (see State water atlas). More space above a heading than below it. The page is at most 100rem wide, with 24 px side margins (12 px on phones).

**The shell** (every plate): the binding (the 58 px masthead with the mark, the name, its Draft stamp, the pilot line and the data refresh line, which reads "Offline: data as of" and the date when the data come from a saved copy; then the 50 px plate index, with the quiet outlined "Install app" button at its right end when the browser offers to install the hub), then the open plate, then the colophon. Nothing focusable sits before the plate index except the skip link. The open plate's area is at least the window's height, so the colophon starts below the fold. See State water atlas.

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
- **Plate index:** ordinary links as thumb tabs on the band under the masthead, each with its name alone; the open plate cut from the endpaper with a gold 3 px rule under its name (aria-current="page"). Never icons, never pills. See State water atlas.
- **Colophon:** under a 3 px double navy rule, in the serif: the sitewide draft sentence, "About this atlas." and the About link (see State water atlas).

### Layer toggles (Overview)
Four buttons in a group titled "Show on the map", one per layer, each with a drawn line icon (one stroke weight, never a data shape), the layer name and date on the first line and the headline number under it ("76 of 218 ranked gages below normal"). The pressed one is navy with white text and a gold icon (aria-pressed). Each sits beside an "Open" link to its tab. Two lines are always kept for the headline, so all four rows are the same height whatever their text, before and after the numbers load.

### The Explanation key (signature)
The map key is a ruled table: a symbol, the class name with its range in small slate text beneath, and the count of records in that class, right-aligned in bold navy tabular figures; a total row under a navy rule; then a note with the source and the date, and the actions ("Open Streamflow", "Show as a list"). Every row is 2.75rem tall. Space is kept for the longest key so switching layers never moves the page. Any future map key on any tab should take this form.

### The plate (Overview)
White paper on the cloth: the title, the serif subtitle naming what the map shows with its date in bold navy, the map in its double frame with degree ticks, a credit line under the frame naming who publishes each layer, and the key column.

### Map styling
- **Background map** (site/js/basemap.js): the site's own style for the OpenStreetMap basemap file, drawn by protomaps-leaflet. Land in Limestone with Ozark Green forest and pale farmland; lakes and wide rivers in Lake Fill with a thin darker shore; highways white with a faint edge; state lines thin, dashed and gray; towns in Archivo (600 for the larger towns); lake names in the serif italic. As the approved plates letter their maps, only Missouri's towns are named at the statewide scale (tested against `data/missouri_outline.geojson`); towns across the state line appear only from zoom 9 in, in Outside Slate (#5E6977, 4.6 to 1 on the veil and 4.8 on the land color). Every base-map name is drawn only where its whole box is inside the map's frame and clear of the plate's own lettering (names, readings and callouts, river names letter by letter, state names, the zoom buttons, scale bar, north arrow and credit); the names are laid out again after every pan, zoom or resize and whenever a plate sets or moves its names. Name sizes are set for the zoom the map shows (the library draws whole zoom levels that the map stretches to its quarter steps), so a name is never drawn under 11 px. The eight neighboring states are named by the plate itself, in spaced Archivo capitals in Slate on the veil, each at its approved place or the nearest place in its own state where it fits clear of the lettering and the data symbols (`basemapStateNames`); a name that finds no room is left off. Narrow rivers and streams from the basemap appear only when zoomed in.
- **Scale bar and north arrow** (site/js/mapview.js, every Leaflet map): V2's bar inside the neat line at the bottom left, "0", alternating navy and white quarters, the round length (1, 2, 3 or 5 times a power of ten, from the ground distance across 120 px, as Leaflet's own scale finds it) and "miles" (or "feet" below a mile), on a paper halo; a slim navy arrow over "N" at the bottom right, above the credit. Both are decoration, hidden from screen readers.
- **Overview overlays** (site/js/views/overview.js), from the bottom: faint county lines; rivers from rivers.geojson in River Blue, 0.8 to 3.6 px by stream order and growing with zoom; the neighboring states faded under a pale veil (Missouri cut out of it); Missouri's line in navy on a white edge; the data symbols; the town and lake names (a second, see-through basemap layer, `addBasemap(map, { labelsAbove: true })`, with their pale halo, so symbols never hide a city's name; clicks pass through to the symbols); the largest rivers' names along a calm stretch near the middle of their course in Missouri, hidden when they do not fit.
- **Symbols:** the data scales above, 12 px at the statewide view, 15 px once zoomed in (zoom 7.75 or more), 11 px on phones; the chosen record gets the navy selection ring on a gold disc. Where symbols crowd (St. Louis, Kansas City) they are spread apart at each zoom, as printed maps nudge crowded symbols: the rarer, more extreme readings keep their exact place and stack on top, and the others move at most about three symbol widths to the nearest free spot. Every record is also in the list under the map.
- **Site survey symbols** (site/js/mapview.js) use shapes the data tabs do not: streamgage = square with a wave, dam = a dam's cross-section, power plant = hexagon with a lightning bolt, observation well = ring with a center dot, site = red ring; the river trace is solid blue upstream and dashed navy downstream. No shape means two things anywhere on the site.
- **Motion:** the one moving moment on the site: the first time the Overview map draws, its rivers draw in from their sources over 1.4 seconds (an exponential ease-out) and then hold still. Nothing else animates; state changes take 150 ms color transitions. Visitors who ask for reduced motion get no animation at all.
- The mouse wheel or a trackpad zooms a map once the pointer has rested on it for half a second; no click, and no words on the map about it. A page scroll that carries the pointer onto a map keeps scrolling the page until the wheel has been still for half a second. The zoom glides, keeps the place under the pointer under it, and comes to rest on a quarter level (`addWheelZoom` in mapview.js). The long tables on Streamflow and Groundwater follow the same rule: a page scroll passes over them, and after the half second the wheel scrolls the table (`wheelAfterRest` in components.js).

### Tables, popups, loading and empty states
- **Tables:** on the plates, ruled tables with no box (see State water atlas, Ruled tables); in the Site survey's report and on paper, `.table-wrap` (style.css): a bordered paper box, tinted header row, a rule under each row, faint column lines, 2.25rem rows.
- **Popups:** paper with a 1 px navy edge and the float shadow: the record's name in navy, its class with its symbol, a few ruled facts each with a date, and a link to its tab.
- **Loading:** gray skeleton bars of the finished content's shape (no spinners, no animation), so nothing moves when data arrive. **Empty or missing:** a navy title saying what is missing and a sentence saying what to do; the rest of the page keeps working.

## Do's and Don'ts

### Do:
- **Do** put every number next to its date, and write "not available" for a missing value.
- **Do** give every map a list of the same records, and every symbol a second cue besides color.
- **Do** keep gold to the open tab, the main action and the chosen record (The Foil Rule).
- **Do** take colors only from the tokens and the data scales (The Counted Ink Rule).
- **Do** keep repeated rows the same height and on the same 8 px rhythm; measure them, do not judge by eye.
- **Do** set plate titles, sentences and captions in the upright atlas serif, water names in Source Serif 4 Italic, and everything else in Archivo.

### Don't:
- **Don't** build pages from rows of same-size cards, a big-number "hero metric" block, or a small label above a heading.
- **Don't** use gold as a stripe, border or decoration, or a colored bar down one side of a box.
- **Don't** add icons drawn from text characters or emoji; draw them as SVG with one stroke weight.
- **Don't** reuse a data symbol's shape for anything else, or a data color as an interface color.
- **Don't** animate anything except the Overview's one river draw-in, and never without the reduced-motion check.
- **Don't** let a map capture the page's scrolling, or show a count of "Missouri" records that includes records outside the state.

## Implementation notes (for the next pass)

Where the system lives, so the data tabs can be brought fully into it.

- **Tokens:** CSS custom properties in site/css/atlas/tokens.css (loaded by style.css's @import). Names: `--navy`, `--navy-deep`, `--navy-2` (hover), `--navy-line`, `--gold`, `--gold-2` (hover), `--gold-soft`, `--gold-ink`, `--ink`, `--ink-soft`, `--on-navy`, `--on-navy-soft`, `--ground`, `--panel`, `--tint`, `--tint-2`, `--rule`, `--rule-soft`, `--field`, `--water`, `--water-deep`, `--water-fill`, `--land`, `--land-forest`, `--land-outside`, `--blue` (links and focus), `--red`, `--selection`, and the atlas's `--at-stamp`, `--at-stamp-deep`, `--at-stamp-tint`, `--at-stamp-on-navy`, `--at-symbol-ink`; type `--font-ui`, `--font-plate`, `--text-map` (0.75rem, map furniture only), `--text-xs` (0.8125rem) through `--text-xl` (1.5rem), `--text-answer`, `--text-title`, `--text-stamp` and `--text-display`; space `--space-1` to `--space-12` on the one scale; rules `--rule-hair`, `--rule-line`, `--rule-neat`, `--rule-mark`, `--map-band`, `--map-tick`, `--map-cross`; layout `--edge`, `--rail`, `--binding-height`, `--page-width`, `--gutter`; `--radius` (2px); `--shadow-plate`, `--shadow-float`; `--ease-out`, `--fast` (150ms).
- **Shell classes:** the binding (`.at-binding`, `.at-cloth`, `.at-mark`, `.at-index`, `.at-colophon`) is in css/atlas/binding.css on index.html and report.html; `.views` (style.css) holds the open plate. The plainer `.site-header` (style.css) is kept only for the graphics test page the accessibility scan opens.
- **Buttons:** `.button` with `.button--primary`, `.button--secondary`, and the new `.button--action` (gold). Leaflet's zoom buttons, attribution and popups are restyled in style.css for every map; the scale bar (`.at-scalebar`) and north arrow (`.at-north`) are the atlas's own (mapview.js).
- **Overview** (site/css/overview.css, every class starts with `ov-`): `.ov-cloth`, `.ov-plate`, `.ov-plate__head`, `.ov-titles`, `.ov-subtitle`, `.ov-cta`, `.ov-plate__body`, `.ov-mapside`, `.ov-mapframe`, `.ov-map`, `.ov-ticks`, `.ov-credit`, `.ov-key`, `.ov-key__heading`, `.ov-layer-list`, `.ov-layer__toggle` (and `__icon`, `__name`, `__date`, `__line`, `__open`), `.ov-keytable` (the Explanation key), `.ov-legend__note`, `.ov-legend__actions`, `.ov-pop` (popup), `.ov-records`, `.ov-about`, `.ov-river-name`, `.ov-symbol.is-selected`.
- **Done in the atlas build:** the data plates use the tokens, the Explanation key's form (as the ruled key), the plate frame and the gold "chosen" disc. Rules no page uses any more (the old Site survey and lake group layouts, the report's old head, unused atlas classes) were removed from style.css, views.css and plate.css after a search of the code and a check of every page state.

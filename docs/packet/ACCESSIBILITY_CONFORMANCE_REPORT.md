# Accessibility conformance report

Format based on the ITI VPAT 2.5 (WCAG edition).

- **Product:** Missouri Water Data Hub (MoDNR Water Resources Center public-data pilot), status DRAFT. Pages: `index.html` (Overview to Site survey, and About), `report.html` (the printable survey report), `packet/packet.html` (the review packet), `drawdown/index.html` (Drawdown, a draft tool on its own page) and `drawdown/methods.html` (its printable methods page)
- **Standard:** WCAG 2.2 Level A and AA, plus WCAG 2.1 success criterion 4.1.1
- **Report date:** December 31, 2026 (updated for the State water atlas design, the Drawdown tab, the first-visit agreement box and the review packet)
- **Evaluation methods** (all run on December 31, 2026, on a local copy of the site; the hub's background map file is built only when publishing, so the maps showed without it):
  1. Automated: axe-core 4.14.1 through Playwright (`.github/a11y/scan.mjs`), tags wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa plus the 4.1.1 rules. Every tab and page at 1280 px and 390 px (Overview to Site survey, About, `report.html`, `packet/packet.html`, `drawdown/index.html`, `drawdown/methods.html`); the Site survey after the sample survey and its printable report; a fuller scenario (a second withdrawal point, an end use outside Missouri, drawdown on) filled in, run and printed; a saved survey opened and run again ("What changed since this survey was saved"); the report graphics test page; then at 1440 px Drawdown's statewide screen, a site result and its report (the Vernon County case), the review packet of a drawdown run, the methods page, and the first-visit agreement box on a first visit. Result: 44 tests, 0 violations. Items axe could not decide on its own and lists for a person: text color contrast over maps, drawings and shaded backgrounds (37 tests), visible label text against accessible name (20 tests, hub), and table header cells (15 tests).
  2. Automated keyboard-only test (`.github/a11y/keyboard.mjs`): agrees to the first-visit box with Enter; tabs through the plate index (Drawdown's link included) right after the skip link; opens the Site survey with Enter; checks the order of the scenario form, and with "Change more" open, the rest of it; describes and runs a whole scenario with Tab, typing, Space and Enter (main point, an added withdrawal point, an end use, a month cleared, drawdown on); checks that focus moves to the new point after "Add another withdrawal point" and to the results after the survey, and that the printable report opens. Result: pass.
  3. The agreement box (`tests/ui/test_agreement.py`), on the four pages that carried it: a modal dialog labeled by its heading, focus inside and kept there with Tab and Shift+Tab, Escape and outside clicks refused, focus returned after "I agree", a page without `showModal` still made inert, text 11 px or more and contrast 4.5 to 1 or better at 1440x900, 1280x800 and phone width, and the `<noscript>` notice shown with JavaScript off. Result: 158 checks passed, 0 failed.
  4. Reflow at 320 px wide (`scripts/ui_check.py --sizes 320x800`): Overview to Site survey, About and Drawdown's statewide screen, with no sideways page scroll, no clipped text and no text under 11 px. Result: 9 of 9 pass. Drawdown's site and report screens were not checked at this width; phones are not a design target for Drawdown, only kept working.
  5. The measured browser check (`scripts/ui_check.py`) is the check each plate and Drawdown screen is built against, at 1440x900 and 1280x800: no text under 11 px on screen (9 px on printed report sheets), nothing clipped, no sideways scroll, no browser errors.
  6. Design review of colors (contrast ratios recorded in `DESIGN.md`), labels, headings and status messages.
- **Not yet done:** testing by a person with screen readers (NVDA, JAWS, VoiceOver) and Missouri's published manual test procedure, for the hub and for Drawdown. Criteria that need a person are marked "Not Evaluated" below until then.

Conformance terms: **Supports**, **Partially Supports**, **Does Not Support**, **Not Applicable**, **Not Evaluated**.

Drawdown is a separate page with its own controls (a 3D block of the rock, sliders, a time player, drawn figures), so it has its own column. "Hub" means Overview to Site survey, About, `report.html` and `packet/packet.html`.

## Level A

| Criterion | Hub | Drawdown | Remarks |
|---|---|---|---|
| 1.1.1 Non-text Content | Supports | Supports | Hub: map regions have a text label; every map feature and scenario point is listed in tables; each report graphic (SVG) is labeled by its caption, described by a summary sentence and followed by a table with every number it shows; ruled keys give symbol, words and count. Drawdown: drawn figures are SVG with `role="img"` and a name; the rings map and neighbor wells come with tables of their counts and numbers; the rock legend gives each rock's share in words and figures. |
| 1.2.1 to 1.2.3 Audio and video | Not Applicable | Not Applicable | No audio or video. |
| 1.3.1 Info and Relationships | Supports | Supports | Headings, labeled fields, tables with captions and row and column headers (axe found no failures; header cells it could not judge are listed for a person). |
| 1.3.2 Meaningful Sequence | Supports | Not Evaluated | Hub: the plate head, then the main figure, the rail and the lower sections; on the Site survey the scenario comes before the map. Drawdown: not yet checked by a person. |
| 1.3.3 Sensory Characteristics | Supports | Supports | Instructions do not rely on shape, color or position alone. |
| 1.4.1 Use of Color | Supports | Supports | Map symbols differ by shape as well as color; keys count each class in words; upstream and downstream lines differ by solid and dashed; graphics use patterns and dashes; the Draft stamp is a word; "What changed" and the re-check comparison say "Changed" in words. Drawdown's rocks carry patterns as well as inks. |
| 1.4.2 Audio Control | Not Applicable | Not Applicable | No audio. |
| 2.1.1 Keyboard | Supports | Partially Supports | Hub: the whole survey by keyboard (automated test); every point can be placed by typing coordinates; maps pan and zoom with keys; saved surveys and the review packet open from buttons. Drawdown: the cut depth, the well depth, the section line and the time player's day are slider controls (`role="slider"` or range inputs) that work with the arrow keys, and the sentence's numbers are typed; a full keyboard-only pass through every Drawdown screen has not yet been made. |
| 2.1.2 No Keyboard Trap | Supports | Supports | Tab moves through and out of the maps. The first-visit agreement box keeps focus inside on purpose until "I agree" is chosen; "I agree" always closes it (automated test). |
| 2.1.4 Character Key Shortcuts | Supports | Supports | Map keys (arrows, plus, minus) and slider keys work only while that control has focus. |
| 2.2.1 Timing Adjustable | Not Applicable | Not Applicable | No time limits for the user. |
| 2.2.2 Pause, Stop, Hide | Not Evaluated | Supports | Hub: no content that moves, except that the Overview's rivers draw themselves in once, for under 2 seconds, and not for a reader who asks for reduced motion. An open window looks for newer data every 30 minutes and when the reader comes back to it, and then shows them by itself, keeping the reader's choices and place on the page (while the reader is typing, or a survey's report is open, it offers a button instead). Not yet judged by a person. Drawdown: the time player moves only after "Play" and has "Pause"; the day slider stops it. |
| 2.3.1 Three Flashes | Supports | Supports | No flashing content. |
| 2.4.1 Bypass Blocks | Supports | Supports | Hub: "Skip to main content"; Drawdown: "Skip to the page". |
| 2.4.2 Page Titled | Supports | Supports | Hub: "Name: Missouri Water Data Hub (...)"; the report title names the site. Drawdown: the screen's name, then "Drawdown (draft) \| Missouri Water Data Hub". |
| 2.4.3 Focus Order | Supports | Not Evaluated | Hub: logical order (automated test); focus moves to the plate's heading when a plate opens and to the results after a survey; the agreement box returns focus to where it was. Drawdown: not yet checked by a person. |
| 2.4.4 Link Purpose | Supports | Supports | Link text names its destination ("Open in Drawdown", "Methods and math"). |
| 2.5.1 Pointer Gestures | Supports | Supports | No multipoint or path gestures required; zoom buttons provided. |
| 2.5.2 Pointer Cancellation | Supports | Supports | Standard buttons and links activate on release. |
| 2.5.3 Label in Name | Supports | Supports | No failures found by axe; on the hub it listed 20 tests' controls whose visible words and accessible names it could not compare on its own, for a person to check. |
| 2.5.4 Motion Actuation | Not Applicable | Not Applicable | No motion input. |
| 3.1.1 Language of Page | Supports | Supports | `lang="en"`. |
| 3.2.1 On Focus | Supports | Supports | Focus causes no change of context. |
| 3.2.2 On Input | Supports | Supports | Hub: typing causes no change of context; the survey runs only on the button or Enter. Drawdown: changing a number redraws the answer on the same screen. |
| 3.2.6 Consistent Help | Not Applicable | Not Applicable | No help mechanism is offered. |
| 3.3.1 Error Identification | Supports | Not Evaluated | Hub: errors are described in text, announced, and the field is marked invalid and focused. Drawdown: not yet checked by a person. |
| 3.3.2 Labels or Instructions | Supports | Supports | Every field has a label, units and allowed range (axe label rules pass on both). |
| 3.3.7 Redundant Entry | Supports | Supports | Entries are kept; the sample site can be filled in with one button; "Open in Drawdown" carries the survey's place, amount, days and depth to Drawdown. |
| 4.1.1 Parsing (WCAG 2.1) | Supports | Supports | No duplicate ids (axe duplicate-id rules on). |
| 4.1.2 Name, Role, Value | Supports | Supports | Standard HTML controls; the agreement box is a `<dialog>` labeled by its heading; Drawdown's sliders have names and values (axe ARIA rules pass). |

## Level AA

| Criterion | Hub | Drawdown | Remarks |
|---|---|---|---|
| 1.2.4, 1.2.5 Captions and audio description | Not Applicable | Not Applicable | No audio or video. |
| 1.3.4 Orientation | Supports | Supports | Works in portrait and landscape. |
| 1.3.5 Identify Input Purpose | Not Applicable | Not Applicable | No fields collect information about the user. |
| 1.4.3 Contrast (Minimum) | Supports | Supports | No contrast failures found by axe on either; text set over maps, drawings and shaded backgrounds, which axe cannot measure, is listed for a person to check. Hub text colors are at least 4.5 to 1 (`DESIGN.md`); the agreement box's text is 4.5 to 1 or better (automated test). Map labels of the background map belong to the map image. |
| 1.4.4 Resize Text | Supports | Not Evaluated | Hub: text in rem units; layout reflows at 320 px (see 1.4.10). Drawdown: not yet checked at 200 percent text size. |
| 1.4.5 Images of Text | Supports | Supports | No images of text. |
| 1.4.10 Reflow | Supports | Partially Supports | No sideways page scrolling at 320 px on Overview to Site survey, About and Drawdown's statewide screen (automated check); data tables scroll within their own region, which WCAG allows for tables. Drawdown's site and report screens were not checked at 320 px. |
| 1.4.11 Non-text Contrast | Supports | Not Evaluated | Hub: field borders 4.6 to 1; focus ring and map symbol outlines in navy. Drawdown: not yet checked by a person. |
| 1.4.12 Text Spacing | Not Evaluated | Not Evaluated | To be checked with a text-spacing bookmarklet. |
| 1.4.13 Content on Hover or Focus | Not Evaluated | Not Evaluated | Hovering a map symbol or county now shows its name (the brief asks for hover names), as the browser's own tooltip or a small label; the same names are in the tables, and popups opened by a click stay until closed. Whether each hover label can be dismissed, hovered and kept as WCAG asks has not yet been checked by a person. |
| 2.4.5 Multiple Ways | Supports | Supports | The plate index and Drawdown's spine list every plate; the printable report and the packet are results of a process. |
| 2.4.6 Headings and Labels | Supports | Supports | Descriptive headings and labels; plate titles state what is shown. |
| 2.4.7 Focus Visible | Supports | Supports | Hub: 3 px focus ring on every control. Drawdown: a 2 px focus ring (3 px on some controls), gold on the navy spine. |
| 2.4.11 Focus Not Obscured (Minimum) | Not Evaluated | Not Evaluated | The atlas design added sticky parts: table header rows inside their tables, the About rail and the survey map on the hub, and Drawdown's top band. Whether one can hide a focused control has not yet been checked by a person. |
| 2.5.7 Dragging Movements | Supports | Not Evaluated | Hub: map dragging has key and button alternatives; site placement needs no dragging. Drawdown: the cut depth can also be set by clicking the rock column and the well's numbers by typing in the sentence; not yet checked by a person for every drag control. |
| 2.5.8 Target Size (Minimum) | Supports | Supports | Controls at least 24 by 24 px (axe target-size rule). |
| 3.1.2 Language of Parts | Supports | Supports | All content in English. |
| 3.2.3 Consistent Navigation | Supports | Supports | The same binding on the hub's pages; Drawdown's spine lists the same plates, names and places in the same order (checked on every change by `scripts/check_all.sh`). |
| 3.2.4 Consistent Identification | Supports | Supports | Same names and symbols throughout; "Review packet and run receipt" reads the same on the survey and Drawdown. |
| 3.3.3 Error Suggestion | Supports | Not Evaluated | Hub: errors say the allowed range and give an example. Drawdown: not yet checked by a person. |
| 3.3.4 Error Prevention (Legal, Financial, Data) | Not Applicable | Not Applicable | No legal, financial or data submissions. Agreeing to the draft notice sends nothing. |
| 3.3.8 Accessible Authentication (Minimum) | Not Applicable | Not Applicable | No sign-in. |
| 4.1.3 Status Messages | Supports | Not Evaluated | Hub: progress and completion announced through a status region; errors through an alert region. Drawdown: not yet checked by a person. |

## Screen readers
Not Evaluated. The structure is standard HTML (labels, headings, tables with
headers, status regions, a labeled modal dialog), but no person has yet
tested it with a screen reader, on the hub or on Drawdown. Recommended before
wide release: NVDA with Firefox or Chrome, JAWS with Edge, VoiceOver on
iPhone, following Missouri's test procedure. The Checks workflow repeats the
automated scan and the keyboard-only test on every change.

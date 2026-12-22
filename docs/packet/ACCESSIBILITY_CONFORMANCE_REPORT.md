# Accessibility conformance report

Format based on the ITI VPAT 2.5 (WCAG edition).

- **Product:** Missouri Water Data Hub (MoDNR Water Resources Center public-data pilot), pages `index.html` (site survey) and `report.html` (printable report)
- **Standard:** WCAG 2.2 Level A and AA, plus WCAG 2.1 success criterion 4.1.1
- **Report date:** December 22, 2026 (updated for the scenario form, the report by review question, its graphics and saved surveys)
- **Evaluation methods:**
  1. Automated: axe-core 4.14.1 through Playwright (`.github/a11y/scan.mjs`), tags wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa plus the 4.1.1 rules. Every tab and page at 1280 px and 390 px; the Site survey after the sample survey; the scenario form filled in (a second withdrawal point, an end use outside Missouri, the drawdown screening on); the results and the printable report with the drawdown screening; a saved survey opened and run again ("What changed since this survey was saved"); and the graphics test page. Result: 0 violations (32 scans).
  2. Automated keyboard-only test (`.github/a11y/keyboard.mjs`): a whole scenario described and run with Tab, typing, Space and Enter (main point, an added withdrawal point, an end use, months, the drawdown screening); checks focus order through the form, that focus moves to the new point after "Add another withdrawal point" and to the results after the survey, and that the printable report opens. Result: pass.
  3. Reflow check at 320 px wide after a survey: no horizontal page scrolling (tables scroll inside their own region). Result: pass.
  4. Design review of colors (contrast ratios recorded in `DESIGN.md`), labels, headings and status messages.
- **Not yet done:** testing by a person with screen readers (NVDA, JAWS, VoiceOver) and Missouri's published manual test procedure. Criteria that need a person are marked "Not Evaluated" below until then.

Conformance terms: **Supports**, **Partially Supports**, **Does Not Support**, **Not Applicable**, **Not Evaluated**.

## Level A

| Criterion | Conformance | Remarks |
|---|---|---|
| 1.1.1 Non-text Content | Supports | Map region has a text label; every map feature and scenario point is listed in tables; legend symbols are decorative with text labels. Each report graphic (SVG) is labelled by its caption, described by a summary sentence and followed by a table with every number it shows. |
| 1.2.1 to 1.2.3 Audio and video | Not Applicable | No audio or video. |
| 1.3.1 Info and Relationships | Supports | Headings, labeled fields, tables with captions and row and column headers. |
| 1.3.2 Meaningful Sequence | Supports | Reading order follows the form, map, findings, report. |
| 1.3.3 Sensory Characteristics | Supports | Instructions do not rely on shape, color or position alone. |
| 1.4.1 Use of Color | Supports | Map symbols differ by shape (the main withdrawal point a ring, other withdrawal points numbered squares, the end use a dashed ring); upstream and downstream lines differ by solid and dashed; graphics use patterns and dashes as well as color; the "What changed" table says "Changed" in words. |
| 1.4.2 Audio Control | Not Applicable | No audio. |
| 2.1.1 Keyboard | Supports | Full survey by keyboard (automated test). Every point can be placed by typing coordinates (and the main point by "Use map center"); map pans and zooms with keys. Saved surveys open from a labelled file field and the recent list's buttons. |
| 2.1.2 No Keyboard Trap | Supports | Tab moves through and out of the map (automated test). |
| 2.1.4 Character Key Shortcuts | Supports | Map keys (arrows, plus, minus) work only while the map has focus. |
| 2.2.1 Timing Adjustable | Not Applicable | No time limits for the user. |
| 2.2.2 Pause, Stop, Hide | Not Applicable | No moving or auto-updating content. |
| 2.3.1 Three Flashes | Supports | No flashing content. |
| 2.4.1 Bypass Blocks | Supports | Skip links to the form and to the results. |
| 2.4.2 Page Titled | Supports | Descriptive titles; the report title names the site. |
| 2.4.3 Focus Order | Supports | Logical order (automated test); focus moves to the results after a survey. |
| 2.4.4 Link Purpose | Supports | Link text names its destination. |
| 2.5.1 Pointer Gestures | Supports | No multipoint or path gestures required; zoom buttons provided. |
| 2.5.2 Pointer Cancellation | Supports | Standard buttons and links activate on release. |
| 2.5.3 Label in Name | Supports | Visible labels match accessible names. |
| 2.5.4 Motion Actuation | Not Applicable | No motion input. |
| 3.1.1 Language of Page | Supports | `lang="en"`. |
| 3.2.1 On Focus | Supports | Focus causes no change of context. |
| 3.2.2 On Input | Supports | Typing causes no change of context; the survey runs only on the button or Enter. |
| 3.2.6 Consistent Help | Not Applicable | No help mechanism is offered. |
| 3.3.1 Error Identification | Supports | Errors are described in text, announced, and the field is marked invalid and focused. |
| 3.3.2 Labels or Instructions | Supports | Every field has a label, units and allowed range. |
| 3.3.7 Redundant Entry | Supports | Entries are kept; the sample site can be filled in with one button. |
| 4.1.1 Parsing (WCAG 2.1) | Supports | No duplicate ids (axe duplicate-id rules on). |
| 4.1.2 Name, Role, Value | Supports | Standard HTML controls; toggle button exposes its pressed state. |

## Level AA

| Criterion | Conformance | Remarks |
|---|---|---|
| 1.2.4, 1.2.5 Captions and audio description | Not Applicable | No audio or video. |
| 1.3.4 Orientation | Supports | Works in portrait and landscape. |
| 1.3.5 Identify Input Purpose | Not Applicable | No fields collect information about the user. |
| 1.4.3 Contrast (Minimum) | Supports | Text colors at least 4.5 to 1 (axe and `DESIGN.md`). Map labels belong to the background map image. |
| 1.4.4 Resize Text | Supports | Text in rem units; layout reflows at 320 px (see 1.4.10). |
| 1.4.5 Images of Text | Supports | No images of text. |
| 1.4.10 Reflow | Supports | No horizontal page scrolling at 320 px; data tables scroll within their own region, which WCAG allows for tables. |
| 1.4.11 Non-text Contrast | Supports | Field borders 4.6 to 1; focus ring and map symbol outlines in navy. |
| 1.4.12 Text Spacing | Not Evaluated | To be checked with a text-spacing bookmarklet. |
| 1.4.13 Content on Hover or Focus | Supports | No content appears on hover or focus. Map symbol names open in a popup on click, which stays until closed (Escape or the close button); the same information is in the tables. |
| 2.4.5 Multiple Ways | Supports | Two pages linked to each other; the printable report is the result of a process. |
| 2.4.6 Headings and Labels | Supports | Descriptive headings and labels. |
| 2.4.7 Focus Visible | Supports | 3 px focus ring on every control. |
| 2.4.11 Focus Not Obscured (Minimum) | Supports | No sticky or overlapping content. |
| 2.5.7 Dragging Movements | Supports | Map dragging has key and button alternatives; site placement needs no dragging. |
| 2.5.8 Target Size (Minimum) | Supports | Controls at least 24 by 24 px (axe target-size rule). |
| 3.1.2 Language of Parts | Supports | All content in English. |
| 3.2.3 Consistent Navigation | Supports | Same header and links on both pages. |
| 3.2.4 Consistent Identification | Supports | Same names and symbols throughout. |
| 3.3.3 Error Suggestion | Supports | Errors say the allowed range and give an example. |
| 3.3.4 Error Prevention (Legal, Financial, Data) | Not Applicable | No legal, financial or data submissions. |
| 3.3.8 Accessible Authentication (Minimum) | Not Applicable | No sign-in. |
| 4.1.3 Status Messages | Supports | Progress and completion announced through a status region; errors through an alert region. |

## Screen readers
Not Evaluated. The structure is standard HTML (labels, headings, tables with
headers, status regions), but no person has yet tested it with a screen
reader. Recommended before wide release: NVDA with Firefox or Chrome, JAWS
with Edge, VoiceOver on iPhone, following Missouri's test procedure.

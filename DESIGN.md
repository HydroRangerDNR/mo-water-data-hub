# Design

Follows the Missouri Department of Natural Resources dashboard look.
The query page is a working tool; the printable report is for reading.

## Tokens (site/css/style.css)
| Token | Value | Use |
|---|---|---|
| --navy | #1E3A62 | header, headings, primary buttons, downstream trace |
| --navy-2 | #2B4A75 | button hover |
| --gold | #F2A900 | header rule, map markers (with navy outline) |
| --blue | #005A92 | links, focus ring, upstream trace (darkened from #0079C1 for text contrast) |
| --red | #A91E23 | site marker, errors |
| --ink / --ink-soft | #1F2F45 / #4C5868 | text / secondary text |
| --ground | #E6EAEE | page background |
| --panel | #FFFFFF | panels and tables |
| --tint | #E3EAF2 | table headers, summary band |
| --rule | #C9D1DA / --field #6B7787 | panel borders / input borders (3:1) |

Type: system sans (Segoe UI, Helvetica Neue, Arial); fixed rem scale 0.875 /
1 / 1.125 / 1.25 / 1.5. Numbers in tables use tabular figures, right aligned.

## Signature move
The river trace: upstream drawn solid blue, downstream dashed navy, with the
radius as a faint navy disc. Feature symbols differ
by shape so color is never the only cue. Site survey: streamgage = square with a
wave, dam = trapezoid, power plant = hexagon with a bolt, observation well = ring
with a dot. Streamflow tab: triangles for below or above normal, circle for
normal, diamond for not ranked. Groundwater: arrows. Drought: hatching per
category. Lakes: circles filled to the percent full. No shape means two things.

## Layout
Header (pilot label, title). Three work areas on desktop: site form (left),
map (center), findings (right). Below 900 px they stack: form, map, findings.
The full report follows on the same page; report.html is the print/PDF view.

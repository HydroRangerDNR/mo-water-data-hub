# Product notes

## Platform
web

## Stack
Static site on GitHub Pages. Leaflet 1.9.4 map, Protomaps (OpenStreetMap)
basemap file, Pyodide 314.0.8 running plain-Python analysis in the browser.
No server, no build step, no frameworks.

## Users
A reviewer, or a member of the public, looking at the public facts behind
the questions in § 640.406 RSMo (the Water Preservation Act, 2025) for a
point in Missouri: water available, existing uses, wells, drought and where
the points lie relative to the state line. Also anyone checking lakes,
streams, groundwater and drought on the data tabs. Includes keyboard-only
and screen reader users, and people on phones.

## Purpose
Describe a scenario (withdrawal points, an optional end use, an amount to
compare, months of use, source and transport as described), set a search
radius and a river trace, and get a site survey report (on screen,
printable as PDF, and as CSV) of the public facts that bear on the
questions in § 640.406 RSMo, arranged by review question, from public data
only. The survey describes; it never decides a permit and rates nothing.
A survey can be saved to a file, reopened, run again on newer data and
compared; nothing leaves the device.

## Positioning
"MoDNR Water Resources Center public-data pilot."

## Brand commitments
The label "MoDNR Water Resources Center public-data pilot" appears on every
page. MoDNR navy (#1E3A62) and gold (#F2A900) are the brand anchors; the rest
of the palette is built around them (see DESIGN.md).

## Constraints
- No Esri software, libraries or basemaps.
- Public data only; no owner names or addresses, and no locations of public
  water intakes, treatment plants, tanks or supply wells.
- Missing data is shown as "not available", never zero.
- Every map action has a non-map way to do it; every result appears in a table.

## Principles
Plain words. Every number has a unit, a source and a date. Show what is
known, and say plainly what is not.

## Accessibility
WCAG 2.2 Level AA, plus WCAG 2.1 criterion 4.1.1. Symbols differ by shape
as well as color. Respects reduced motion.

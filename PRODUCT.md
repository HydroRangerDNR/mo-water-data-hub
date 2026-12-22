# Product notes

## Platform
web

## Stack
Static site on GitHub Pages. Leaflet 1.9.4 map, Protomaps (OpenStreetMap)
basemap file, Pyodide 314.0.8 running plain-Python analysis in the browser.
No server, no build step, no frameworks.

## Users
People checking water availability, existing uses and location facts for a
point in Missouri, for example before planning a large water withdrawal.
Includes keyboard-only and screen reader users, and people on phones.

## Purpose
Place a point, set a search radius and a downstream distance, and get a
site report (on screen, printable as PDF, and as CSV) covering available
water, existing uses and site location, from public data only.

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

# Product

Inferred from the owner's written build brief (Dec 21, 2026); the owner asked
to proceed on stated defaults rather than answer an interview.

## Platform
web

## Stack
Static site on GitHub Pages. Leaflet 1.9.4 map, Protomaps (OpenStreetMap)
basemap file, Pyodide 314.0.8 running plain-Python analysis in the browser.
No server, no build step, no frameworks.

## Users
Department staff and the public checking water availability, existing uses
and location facts for a point in Missouri, for example before a large water
withdrawal or a drought re-evaluation. Includes keyboard-only and screen
reader users, and people on phones in the field.

## Product Purpose
Drop a point, set a search radius and a downstream distance, and get a site
report (on screen and as a PDF) covering available water, existing uses and
site location, from public data only.

## Positioning
"MoDNR Water Resources Center public-data pilot." A pilot, not a permit tool.

## Operating Context
Office desktops on state networks (which may block CDNs) and phones in the
field. Sessions are short and task-driven.

## Capabilities and Constraints
- No Esri software, libraries or basemaps.
- Public data only; no owner names, addresses, or public water intake, plant,
  tank or supply-well locations.
- Missing data is shown as "not available", never zero.
- Every map action has a non-map way to do it; every result appears in a table.

## Brand Commitments
Missouri Department of Natural Resources colors and the Department's
dashboard look: navy header with a gold rule, light blue-gray ground,
white panels, blue for selection, red for the site marker.

## Evidence on Hand
Point query dashboard mockup (Dec 14, 2026 data), layer and query-logic
workbook (21 layers, 9 steps).

## Product Principles
Plain words. Every number has a unit, a source and a date. Show what is
known, say plainly what is not.

## Accessibility & Inclusion
WCAG 2.2 Level AA (Missouri's standard), plus WCAG 2.1 criterion 4.1.1.
Symbols differ by shape as well as color. Respects reduced motion.

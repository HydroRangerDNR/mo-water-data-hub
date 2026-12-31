# Missouri Water Data Hub: one-page summary

**MoDNR Water Resources Center public-data pilot. Status: DRAFT.**

> DRAFT. This site is a draft built from public data. It is not to be used for any purpose yet.

**What it is.** A public website set as a State water atlas: numbered plates
on Missouri's water, refreshed every night from public data. Plates 1 to 6
show statewide conditions (Overview, Lakes, Lake groups, Streamflow,
Groundwater, Drought). Plate 7, the Site survey, lets a person describe a
scenario in Missouri (one to five withdrawal points, an optional end use,
an amount, the months of use) and get a report of the public facts that
bear on the questions in § 640.406 RSMo (the Water Preservation Act, 2025),
on screen, as a PDF and as a spreadsheet (CSV). The survey describes; it
never decides a permit and rates nothing. Plate 8, Drawdown, is a draft
tool on its own page: how far one pumping well could lower the water in
wells nearby. An About page covers the data, methods and accessibility.

**Who it is for.** A reviewer, or a member of the public, looking at the
facts behind those questions for a location, and the staff who answer them.

**What the survey report covers.** Arranged by review question, in sections
7.1 to 7.9: each point's distance from Missouri's state line (with the
30-mile band) and its county; the river and its flows against the
long-term record; well records by distance to 10 miles; section 7.4,
drawdown (optional, draft), from the same engine as Plate 8; the Drought
Monitor and the governor's drought orders as separate facts; existing uses;
and an evidence board that files each fact under the part of § 640.406 it
bears on, with the statute quoted exactly. Missing data says "not
available", never zero.

**Drawdown (Plate 8 and section 7.4).** Every result gives the worst case
(low transmissivity), the central value with its range, an evidence rating
from 1 to 5, and whether a site test is needed. County aquifer values come
from the DNR county workbook, reviewed by Missouri Geological Survey staff;
a statewide map of values runs as a second answer, and both are shown when
they differ by more than 3 times. Drawdown is compared with the water above
the pump in each neighbor well at drought water levels, and nearby wells
with a public pumping rate are added. The math, the rules and two worked
cases are in `docs/METHODS_DRAWDOWN.md`, for technical reviewers. Every
drawdown view and report page says: "DRAFT. This drawdown tool is still being built and checked. Its results are not to be used for any purpose yet."

**Review packet with a run receipt.** For the export-permit review and
drought re-evaluation questions in § 640.406 RSMo, one button on the survey
report and on a drawdown site result builds a printable review packet
(inputs, results, data dates, engine and values versions, sources, the
DRAFT notice) and a run receipt: a link that holds the run. Opening the
link reopens the same run; "Re-check with today's data" reruns it and shows
what changed, side by side. All in the visitor's browser, with no server.

**Data.** Public data only, from USGS, NOAA, the Corps of Engineers, EIA,
EPA, the Census Bureau, the U.S. Drought Monitor and Missouri Department of
Natural Resources public map services and reports. Owner names and
addresses are never requested. On Plates 1 to 7, public water supply well,
intake, plant and tank locations are not shown; Plate 8 shows the public
drinking water wells the Department already publishes. The DNR county
workbook is never published; only its county-level values, ratings and
sources by report name are. Registered major water users: not in public
data at the site level.

**How it works.** A static website on GitHub Pages. There is no application
server, database, login or user data. The survey's analysis is plain Python
and the drawdown engine is plain JavaScript, both running inside the
visitor's own browser. A scheduled GitHub Actions job refreshes the public
data every night. All code libraries and the background maps are served
from the site itself. On a first visit a short notice asks the visitor to
click "I agree"; the answer is kept only in that browser. The hub can be
installed as an app that also opens offline, and a zip download runs it on
a computer with no internet connection; Plate 8 needs a connection and is
in neither.

**Cost.** $0: free GitHub hosting and open-source software.

**Safeguards.** Every check (data, survey, drawdown engine and rules tests,
the golden test cases, the DRAFT notices, the agreement box, no em dash,
file sizes, privacy, links) runs before each push and again on GitHub, and
the site is published only after they pass. Secret scan and internal-terms
scan of the full history on every change; pinned and checksum-verified
tools; dependency scan; a Content-Security-Policy on every page that limits
it to its own code and the public data services it uses; automated
accessibility scans (WCAG 2.2 AA) and a keyboard-only test on every change.

**Status.** DRAFT. Not to be used for any purpose yet. The nightly refresh,
publishing and all checks run automatically. The repository can move to a
Department GitHub organization without changes (see `docs/HOW_TO_RUN.md`).

**Open items.** Name a second maintainer. Low-flow (7Q10) values will fill in
automatically when the USGS StreamStats service returns from its outage.
Manual screen reader testing is pending, for the hub and Plate 8 (see the
conformance report). Site-level pumping of registered major water users is
not public, so Plate 8 cannot add it.

**Decision requested.** Written approval to share the pilot link.

# Missouri Water Data Hub: one-page summary

**MoDNR Water Resources Center public-data pilot. Status: DRAFT.**

> DRAFT. This site is a draft built from public data. It is not to be used for any purpose yet.

**What it is.** A public website set as a State water atlas on
Missouri's water, refreshed every day from public data. Six tabs show
statewide conditions (Overview, Lakes, Lake groups, Streamflow,
Groundwater, Drought). The Site survey lets a person describe a
scenario in Missouri (one to five withdrawal points, an optional end use,
an amount, the months of use) and get a report of the public facts that
bear on the questions in § 640.406 RSMo (the Water Preservation Act, 2025),
on screen, as a PDF and as a spreadsheet (CSV). The survey describes; it
never decides a permit and rates nothing. Drawdown is a draft
tool on its own page: how far one pumping well could lower the water in
wells nearby. An About page covers the data, methods and accessibility.

**Who it is for.** A reviewer, or a member of the public, looking at the
facts behind those questions for a location, and the staff who answer them.

**What the survey report covers.** A one-page summary with the answers
first, then six sections: where it is (each point's distance from Missouri's
state line, with the 30-mile band, and its county); the river and its flows
against the long-term record, with the low flow; existing uses, with well
records by distance to 10 miles; groundwater and wells; drawdown (optional,
draft), from the same engine as the Drawdown tab; and the Drought Monitor and
the governor's drought orders as separate facts. The appendices hold an
evidence board that files each fact under the part of § 640.406 it bears on,
with the statute quoted exactly, every table, the sources and the methods. Missing data says "not
available", never zero.

**Drawdown (its own tab, and the survey's section 5).** Every result gives the worst case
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
addresses are never requested. Outside the drawdown tool, public water supply well,
intake, plant and tank locations are not shown; Drawdown shows the public
drinking water wells the Department already publishes. The DNR county
workbook is never published; only its county-level values, ratings and
sources by report name are. Registered major water users: not in public
data at the site level.

**How it works.** A static website on GitHub Pages. There is no application
server, database, login or user data. The survey's analysis is plain Python
and the drawdown engine is plain JavaScript, both running inside the
visitor's own browser. A scheduled GitHub Actions job refreshes the public
data every day, and streamflow about every 4 hours. All code libraries and the background maps are served
from the site itself. On a first visit a short notice asks the visitor to
click "I agree"; the answer is kept only in that browser. The hub can be
installed as an app that also opens offline, and a zip download runs it on
a computer with no internet connection; Drawdown needs a connection and is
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

**Status.** DRAFT. Not to be used for any purpose yet. The data refresh,
publishing and all checks run automatically. The repository can move to a
Department GitHub organization without changes (see `docs/HOW_TO_RUN.md`).

**Open items.** Name a second maintainer. Manual screen reader testing
is pending, for the hub and Drawdown (see the
conformance report). Site-level pumping of registered major water users is
not public, so Drawdown cannot add it.

**Decision requested.** Written approval to share the pilot link.

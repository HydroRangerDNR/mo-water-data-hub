# Missouri Water Data Hub: one-page summary

**MoDNR Water Resources Center public-data pilot**

**What it is.** A public web page where a person describes a scenario in
Missouri (one to five withdrawal points, an optional end use, an amount,
the months of use) and gets a site survey report of the public facts that
bear on the questions in § 640.406 RSMo (the Water Preservation Act, 2025),
on screen, as a PDF, and as a spreadsheet (CSV). The survey describes; it
never decides a permit and rates nothing.

**Who it is for.** A reviewer, or a member of the public, looking at the
facts behind those questions for a location, and the staff who answer them.

**What the report covers.** Arranged by review question: each point's
distance from Missouri's state line (with the 30-mile band) and its county;
the river and its flows against the long-term record; well records by
distance to 10 miles; an optional drawdown screening labeled "Screening
estimate with assumed aquifer values; not a finding"; the Drought Monitor
and the governor's drought orders as separate facts; existing uses; and an
evidence board that files each fact under the part of § 640.406 it bears
on, with the statute quoted exactly. Also: county, watershed, aquifer and alluvium; the
river traced upstream and downstream with streamgages, dams and power
plants on it; current flow compared with normal for the date; modeled flow
at the site; Corps of Engineers reservoir releases; nearby groundwater
observation wells and well records; karst features; drought category and
county shares; people in the radius and estimated private well use; public
water systems in the county (counts only). Missing data says "not
available", never zero.

**Data.** Public data only, from USGS, NOAA, the Corps of Engineers, EIA,
EPA, the Census Bureau, the U.S. Drought Monitor and Missouri Department of
Natural Resources public map services. Owner names and addresses are never
requested. Public water supply well, intake, plant and tank locations are
not shown. Registered major water users: pending data agreement.

**How it works.** A static website on GitHub Pages. There is no application
server, database, login or user data. The analysis is plain Python that
runs inside the visitor's own browser. A scheduled GitHub Actions job
refreshes the public data every night. All code libraries and the
background map (OpenStreetMap) are served from the site itself. The site can
be installed as an app that also opens offline (showing "Offline: data as
of" and the date), and a zip download runs the whole site on a computer with
no internet connection, on that computer only. A survey can be saved as a
small file on the visitor's own device, opened later, run again on that
day's data and compared ("What changed since this survey was saved");
nothing leaves the device.

**Cost.** $0: free GitHub hosting and open-source software.

**Safeguards.** Secret scan and internal-terms scan of the full history on
every change; pinned and checksum-verified tools; dependency scan; a
Content-Security-Policy that limits the page to its own code and three
public data services; automated accessibility scans (WCAG 2.2 AA) and a
keyboard-only test on every change.

**Status.** Working pilot. The nightly refresh, publishing and all checks run
automatically. The repository can move to a Department GitHub organization
without changes (see `docs/HOW_TO_RUN.md`).

**Open items.** Name a second maintainer. Low-flow (7Q10) values will fill in
automatically when the USGS StreamStats service returns from its outage.
Manual screen reader testing is pending (see the conformance report).

**Decision requested.** Written approval to share the pilot link.

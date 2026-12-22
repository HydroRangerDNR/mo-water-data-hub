# Reference copies of small look-up tables

Names for codes that almost never change: river basin (HUC-4) names from the
USGS Watershed Boundary Dataset, national aquifer names from the USGS Water
Data API, and NOAA's county-to-climate-division list.

The nightly job downloads these tables and keeps them in `pipeline/cache/`.
If a download fails and no saved copy exists yet (for example on the first
run on a new computer), the copy here is used instead, so one service
outage cannot leave a whole column empty. The `fetched` date in each file
says when the copy was made.

# Version 1.2: what guards each change

One row per change asked for in the walk-through of December 31, 2026. The
last column names the test files and checks that must fail if that change
breaks. A name with a "/" is a test file; a name without one is a check of
`scripts/check_all.sh`, which the pre-push hook runs before every push.

The check `v12-coverage` (`scripts/checks/v12_coverage.py`) reads this table.
It fails when a change has no row, when a row has no guard, and when a named
test file or check does not exist. When you rename or move a test, update its
row here.

| Item | Change | Guarded by |
|---|---|---|
| F-01 | The mouse wheel zooms every hub map without a click first; a page scroll that passes over a map still scrolls the page | `tests/ui/test_v12_wheel.py` |
| F-02 | Tabs, headings, titles and captions use names; no plate numbers | `tests/ui/test_v12_hub.py`, `tests/ui/test_v12_drawdown.py`, `tests/ui/test_v12_survey.py`, `links` |
| F-04 | The daily data are live by 7:00 AM Central | `.github/scripts/test_workflows.py`, `pipeline-tests` |
| F-05 | Streamflow every 4 hours with the time of the latest reading, and an open or installed app shows new data by itself | `.github/scripts/test_workflows.py`, `pipeline/tests/test_streamgages.py`, `tests/ui/test_v12_fresh.py`, `tests/ui/test_v12_app.py` |
| F-06 | A new Drought Monitor map shows the day it is released | `.github/scripts/test_workflows.py`, `pipeline/tests/test_drought.py` |
| F-09 | A clicked lake's details sit at the top right, in the first screen, and update in place | `tests/ui/test_v12_hub.py` |
| F-10 | Upper Missouri River mainstem reservoirs on Lake groups | `tests/ui/test_v12_groups.py`, `pipeline/tests/test_lakes.py` |
| F-12 | The Streamflow tab scrolls and filters smoothly with every gage listed | `tests/ui/test_v12_hub.py` |
| F-14 | A Streamflow callout for the Mississippi River at New Madrid | `tests/ui/test_v12_hub.py` |
| F-15 | A clicked gage's details sit on the right, in the first screen; the filters are on the left; nothing was removed | `tests/ui/test_v12_hub.py` |
| F-17 | Each Drawdown map fits on the screen without scrolling | `tests/ui/test_v12_statewide.py`, `tests/ui/test_v12_site3d.py` |
| F-18 | The cut-depth handle is back on the statewide map | `tests/ui/test_v12_statewide.py` |
| F-19 | Drawdown answers quickly, with the same numbers as before | `tests/ui/test_v12_speed.py`, `tests/ui/test_v12_drawdown.py`, `engine-tests`, `golden-cases` |
| F-21 | The 3D view is back beside the cutaway, with the nearby wells | `tests/ui/test_v12_site3d.py` |
| F-22 | The streams comparison question is gone from Drawdown and its reports | `tests/ui/test_v12_drawdown.py`, `tests/ui/test_deeper.py` |
| F-24 | The cut-depth handle in the rock column is bigger, with a larger arrow, and moves with the one on the map | `tests/ui/test_v12_statewide.py` |
| F-26 | The survey report says plainly where the site is, in place of the old scenario and border section | `tests/ui/test_v12_survey.py` |
| F-27 | The survey report's location maps say what they show | `tests/ui/test_v12_survey.py` |
| F-28 | The survey report leads with its answers, on one page, in the agreed order | `tests/ui/test_v12_survey.py`, `analysis-offline-tests` |
| F-29 | The survey report gives the low flow at the site, with its method | `tests/ui/test_v12_survey.py`, `analysis-offline-tests` |
| F-31 | The survey's drawdown section leads with the answer and keeps one figure | `tests/ui/test_v12_survey.py`, `tests/ui/test_survey_handoff.py` |
| F-34 | The survey's evidence is a short summary first, with the full list in an appendix | `tests/ui/test_v12_survey.py` |

"""
Fail, naming each one, if a data source has stayed behind for days.

One source that does not answer keeps its last good files, and the site goes
out with the others' new data (pipeline/last_good.py), so the refresh ends
green. When that goes on, a person has to look. pages.yml runs this after the
publish that follows a full refresh: the site is out by then, and GitHub can
send an email about the red run.

    python3 .github/scripts/late_sources.py site/data/manifest.json

A source that changes daily is behind when its files are over 2 days old. A
slower one is behind when its refresh is over 7 days late.
"""

import json
import os
import sys
from datetime import datetime, timezone

DAILY_LIMIT_DAYS = 2
SLOWER_LATE_DAYS = 7


def late_sources(manifest, now):
    """One sentence for each source that is behind, from the manifest of the data just published."""
    late = []
    for source in manifest["datasets"]:
        downloaded = datetime.fromisoformat(source["retrieved_utc"].replace("Z", "+00:00"))
        age = (now - downloaded).total_seconds() / 86400
        every = source["refresh_days"]
        if age > (DAILY_LIMIT_DAYS if every <= 1 else every + SLOWER_LATE_DAYS):
            why = f" Its last refresh failed: {source['kept']['reason']}." if source.get("kept") else ""
            late.append(f"{source['id']} was last refreshed {age:.1f} days ago, and is due "
                        f"{'daily' if every <= 1 else f'every {every} days'}.{why}")
    return late


def main(path):
    """Print the sources that are behind as errors, and on the run's Summary page. Returns 1 if there are any."""
    with open(path, encoding="utf-8") as f:
        late = late_sources(json.load(f), datetime.now(timezone.utc))
    if not late:
        print("No data source is behind.")
        return 0
    for line in late:
        print(f"::error title=A data source is behind::{line}")
    advice = ("The site was published, with this data's own date. Open the newest full Data refresh run and look for "
              "the warning that names the source. docs/HOW_TO_RUN.md, under 'When the data is refreshed', says more.")
    print(advice)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as f:
            f.write("\n".join(["## Data sources that are behind", "", *(f"- {line}" for line in late), "", advice, ""]))
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))

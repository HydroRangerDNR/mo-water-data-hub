"""
Run every data source in order, then write site/data/manifest.json.

The manifest is a short list of each data file, how many records it holds,
where it came from and when it was refreshed. The website reads it to show
"data last refreshed" and the sources table.

Run from the top folder of the repository:
    python -m pipeline.build_all
"""

import json

from pipeline.common import DATA_DIR, now_utc_text, read_site_config
from pipeline.sources import census_counties

# The list of sources to build. Phase 2 adds one source at a time here.
SOURCES = [
    census_counties,
]


def main():
    config = read_site_config()
    print(f"Refreshing data for {config['site_label']}")

    results = []
    for source in SOURCES:
        results.append(source.build())

    manifest = {
        "refreshed_utc": now_utc_text(),
        "site_label": config["site_label"],
        "datasets": results,
    }
    with open(DATA_DIR / "manifest.json", "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print(f"Done: {len(results)} data source(s) refreshed.")


if __name__ == "__main__":
    main()

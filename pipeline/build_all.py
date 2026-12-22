"""
Run every data source, then write site/data/manifest.json.

Each source file in pipeline/sources/ says how often it needs refreshing
(REFRESH_DAYS). Fast-changing data, such as drought maps, refresh every night.
Slow-changing data, such as watershed boundaries, refresh less often, which
keeps the nightly job short and kind to the public servers.

The manifest lists each data file, its record count, source and date. The
website reads it to show "data last refreshed" and the sources table.

Run from the top folder of the repository:
    python -m pipeline.build_all            (normal nightly run)
    python -m pipeline.build_all --all      (refresh everything now)
    python -m pipeline.build_all drought    (refresh only sources named like this)
"""

import json
import sys

from pipeline.common import DATA_DIR, file_age_days, now_utc_text, read_site_config
from pipeline.sources import ALL_SOURCES


def is_due(source, force):
    """
    True if this source's data file is missing or older than its REFRESH_DAYS,
    or if a folder it must fill (NEEDS_FOLDERS, for example the chart
    histories, which are not kept in the repository) is missing or empty.
    """
    if force:
        return True
    for folder in getattr(source, "NEEDS_FOLDERS", []):
        path = DATA_DIR / folder
        if not path.is_dir() or not any(path.iterdir()):
            return True
    age = file_age_days(source.CHECK_FILE)
    return age is None or age >= source.REFRESH_DAYS - 0.25


def main(arguments):
    """
    Run every source that is due (or those named, or all with --all), then write the manifest the
    website reads.
    """
    config = read_site_config()
    force = "--all" in arguments
    only = [a for a in arguments if not a.startswith("--")]
    print(f"Refreshing data for {config['site_label']}")

    for source in ALL_SOURCES:
        short_name = source.__name__.split(".")[-1]
        if only and not any(word in short_name for word in only):
            continue
        if is_due(source, force or bool(only)):
            print(f"--- {short_name}: refreshing")
            source.build()
        else:
            print(f"--- {short_name}: still current, skipped")

    # Rebuild the manifest from each source's own file metadata.
    datasets = []
    for source in ALL_SOURCES:
        path = DATA_DIR / source.CHECK_FILE
        if not path.exists():
            continue
        with open(path, encoding="utf-8") as f:
            metadata = json.load(f)["metadata"]
        datasets.append({
            "id": source.__name__.split(".")[-1],
            "file": source.CHECK_FILE,
            "name": metadata["source"],
            "publisher": metadata["publisher"],
            "url": metadata["source_url"],
            "records": metadata["record_count"],
            "retrieved_utc": metadata["retrieved_utc"],
            "data_date": metadata.get("data_date"),
            "refresh_days": source.REFRESH_DAYS,
        })

    manifest = {"refreshed_utc": now_utc_text(), "site_label": config["site_label"], "datasets": datasets}
    with open(DATA_DIR / "manifest.json", "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print(f"Done: {len(datasets)} data files listed in the manifest.")


if __name__ == "__main__":
    main(sys.argv[1:])

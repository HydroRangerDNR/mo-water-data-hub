"""
Run the data sources that are due, then write site/data/manifest.json.

There are three kinds of run. GitHub starts each on its own schedule
(.github/workflows/refresh.yml), and a maintainer can start any of them:
  full     once a day. Every source that changes daily (REFRESH_DAYS = 1 in
           its file in pipeline/sources/), and each slower one, such as
           watershed boundaries, when its REFRESH_DAYS have passed. That
           keeps the job short and is kind to the public servers.
  gages    every 4 hours between full runs. Streamflow only.
  drought  on Thursdays, when the Drought Monitor puts out its weekly map.
           The drought files, and only if a newer map is out. If not, no
           file is touched.
A gages or drought run also runs any source whose chart histories are
missing, because the checks need all of them (they come from GitHub's cache),
and any hand-kept list (pipeline/reference/) that a person has edited since it
was published. Checking a list takes no time, and the checks compare the two.

A source whose refresh fails, or whose new files fail their own tests, keeps
its last good files, and the run goes on with the others (pipeline/last_good.py).
The same happens to the sources still waiting when the run's time is used up
(RUN_MINUTES). The manifest says so, and GitHub shows a warning. The run ends as
failed only if every source in MAIN_SOURCES that it tried failed.

The manifest lists each data file, its record count, source and date. The
website reads it to show "data last refreshed" and the sources table.

Run from the top folder of the repository:
    python -m pipeline.build_all                 (a full run)
    python -m pipeline.build_all --run gages     (one of the other kinds)
    python -m pipeline.build_all --all           (refresh everything now)
    python -m pipeline.build_all lakes           (only sources named like this)
"""

import argparse
import json
import sys
import time

from pipeline.common import DATA_DIR, file_age_days, read_site_config
from pipeline.last_good import refresh_or_keep, short_name
from pipeline.sources import ALL_SOURCES, drought, lakes, streamgages

RUNS = ("full", "gages", "drought")

# How long each kind of run may refresh sources. GitHub stops the step in refresh.yml after 50 minutes (full) or 20 and
# then nothing is saved, so this leaves time to test the last source and write the manifest.
RUN_MINUTES = {"full": 42, "gages": 16, "drought": 16}

# If none of these that a run tried got new data, the run ends as failed (red on GitHub) and nothing is published.
MAIN_SOURCES = (streamgages, lakes, drought)


def charts_missing(source):
    """
    True if a folder this source must fill (NEEDS_FOLDERS: the chart
    histories, which are not kept in the repository) is missing or empty.
    """
    folders = [DATA_DIR / folder for folder in getattr(source, "NEEDS_FOLDERS", [])]
    return any(not folder.is_dir() or not any(folder.iterdir()) for folder in folders)


def list_edited(source):
    """True if this source publishes a hand-kept list that is not the one on the site."""
    return hasattr(source, "is_published") and not source.is_published()


def is_due(source):
    """
    True if a full run should download this source: it changes daily, its
    file is missing or older than its REFRESH_DAYS, its charts are missing,
    or its hand-kept list was edited. A daily source is always due, so a run
    started by hand in the afternoon never makes the next morning's run skip it.
    """
    if source.REFRESH_DAYS <= 1 or charts_missing(source) or list_edited(source):
        return True
    age = file_age_days(source.CHECK_FILE)
    return age is None or age >= source.REFRESH_DAYS - 0.25


def sources_for(run):
    """The sources this kind of run downloads, in the order they run. Empty: nothing to do."""
    if run == "full":
        return [source for source in ALL_SOURCES if is_due(source)]
    if run == "drought" and not drought.newer_map_is_out():
        return []
    main_source = {"gages": streamgages, "drought": drought}[run]
    return [source for source in ALL_SOURCES if source is main_source or charts_missing(source) or list_edited(source)]


def main(arguments):
    """Run the sources asked for, then write the manifest the website reads."""
    parser = argparse.ArgumentParser(prog="python -m pipeline.build_all")
    parser.add_argument("--run", choices=RUNS, default="full", help="which kind of run (default: full)")
    parser.add_argument("--all", action="store_true", help="refresh every source now")
    parser.add_argument("names", nargs="*", help="refresh only the sources with one of these words in their name")
    options = parser.parse_args(arguments)

    print(f"Refreshing data for {read_site_config()['site_label']}")
    if options.names:
        chosen = [s for s in ALL_SOURCES if any(word in short_name(s) for word in options.names)]
    elif options.all:
        chosen = list(ALL_SOURCES)
    else:
        print(f"Kind of run: {options.run}")
        chosen = sources_for(options.run)
    if not chosen:
        print("Nothing to refresh; no file was changed.")
        return

    outcomes = {}  # source id -> why its last good files were kept, or None: it has new ones
    stop_at = time.monotonic() + RUN_MINUTES[options.run] * 60
    for source in ALL_SOURCES:
        if source in chosen:
            print(f"--- {short_name(source)}: refreshing")
            outcomes[short_name(source)] = refresh_or_keep(source, minutes_left=(stop_at - time.monotonic()) / 60,
                                                           waiting=len(chosen) - len(outcomes) - 1)
        else:
            print(f"--- {short_name(source)}: skipped, not part of this run or still current")
    write_manifest(outcomes)

    judged = [source for source in MAIN_SOURCES if source in chosen] or chosen
    if all(outcomes[short_name(source)] for source in judged):
        sys.exit(f"No new data for {', '.join(map(short_name, judged))}, so this run counts as failed.")


def write_manifest(outcomes):
    """
    List every data file in site/data/manifest.json, from each file's own metadata.

    refreshed_utc is the oldest download time among the sources that change
    daily: "everything that changes daily is at least this new". The pages
    show it as "Data refreshed", so a streamflow update never makes lake
    levels look newer than they are. Each source's own time is retrieved_utc.

    outcomes: {source id: why its last good files were kept, or None} for the
    sources this run tried. "kept" says so in the source's entry, and stays
    there through later runs until that source is refreshed.
    """
    earlier = kept_reasons()
    # Rebuild the manifest from each source's own file metadata.
    datasets = []
    for source in ALL_SOURCES:
        path = DATA_DIR / source.CHECK_FILE
        if not path.exists():
            continue
        with open(path, encoding="utf-8") as f:
            metadata = json.load(f)["metadata"]
        name = short_name(source)
        reason = outcomes.get(name, earlier.get(name))
        datasets.append({
            "id": name,
            "file": source.CHECK_FILE,
            "name": metadata["source"],
            "publisher": metadata["publisher"],
            "url": metadata["source_url"],
            "records": metadata["record_count"],
            "retrieved_utc": metadata["retrieved_utc"],
            "data_date": metadata.get("data_date"),
            "refresh_days": source.REFRESH_DAYS,
            # In words, for a source that a daily count does not describe (else null).
            "refresh_note": getattr(source, "REFRESH_NOTE", None),
            # If the last try to refresh it failed: why, and when these files were downloaded (else null).
            "kept": {"reason": reason, "last_good_utc": metadata["retrieved_utc"]} if reason else None,
        })

    daily = [d["retrieved_utc"] for d in datasets if d["refresh_days"] <= 1]
    manifest = {"refreshed_utc": min(daily, default=None), "site_label": read_site_config()["site_label"],
                "datasets": datasets}
    with open(DATA_DIR / "manifest.json", "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print(f"Done: {len(datasets)} data files listed in the manifest.")


def kept_reasons():
    """{source id: why its last good files were kept} from the manifest as it is now."""
    try:
        with open(DATA_DIR / "manifest.json", encoding="utf-8") as f:
            return {d["id"]: d["kept"]["reason"] for d in json.load(f)["datasets"] if d.get("kept")}
    except (OSError, ValueError):  # no manifest yet
        return {}


if __name__ == "__main__":
    main(sys.argv[1:])

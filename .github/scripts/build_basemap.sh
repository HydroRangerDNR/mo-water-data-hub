#!/usr/bin/env bash
# Build the website's background map (basemap): site/basemap/missouri.pmtiles
#
# What it does:
#   1. Downloads the "pmtiles" command-line tool from its official GitHub
#      release and checks that it is the genuine file: its SHA-256
#      fingerprint must match the one written below, or the script stops.
#   2. Finds the newest daily OpenStreetMap world map that Protomaps
#      publishes at https://build.protomaps.com/ (one file per day, named
#      YYYYMMDD.pmtiles, each kept for about a week).
#   3. Copies only the Missouri area, at zoom levels 0 to 13, into
#      site/basemap/missouri.pmtiles. The tool reads just the parts of the
#      world file it needs (about 185 MB), not the whole world (about 140 GB).
#
# Why:
#   The site draws its own background map from a file on the site, so it
#   never depends on an outside map service and works on networks that
#   block them. The file is about 180 MB, too large to keep in the
#   repository, so it is never committed (see .gitignore). The publish
#   workflow (.github/workflows/pages.yml) runs this script once a month
#   and reuses the result in between.
#
# Runs on: Linux on a standard (x86_64) processor, like GitHub's runners.
# To run it by hand, from the top folder of the repository:
#   bash .github/scripts/build_basemap.sh
#
# Map data: (c) OpenStreetMap contributors, under the Open Database License.
# The site shows this credit on the map (site/js/basemap.js).
set -euo pipefail

# ---- Settings ---------------------------------------------------------------

# Version of the pmtiles tool and the SHA-256 fingerprint of its Linux file.
# The project does not publish a checksums file, so the fingerprint is
# written here. It matches the fingerprint GitHub shows next to the file
# on the release page. To upgrade, change both lines together.
PMTILES_VERSION="1.31.2"
PMTILES_SHA256="3ed7dbf4ec2e6dfe5e25b6f70d1ffc932729f93c86db353bf514dd71010a312f"

# The area to keep: west, south, east, north edges in degrees.
# Missouri runs from about -95.8 to -89.1 longitude and 36.0 to 40.6
# latitude; the extra margin shows neighboring towns and rivers.
# If you change it, also change BASEMAP_AREA in site/js/basemap.js.
AREA="-96.3,35.5,-88.6,41.1"

# The most detailed zoom level to keep. Level 13 shows streets and small
# streams. Each extra level roughly triples the file size.
# If you change it, also change BASEMAP_MAX_DATA_ZOOM in site/js/basemap.js.
MAX_ZOOM="13"

# Where Protomaps publishes the daily world maps, and how many days back
# to look for one.
BUILDS_URL="https://build.protomaps.com"
DAYS_TO_TRY=7

# Where the finished file goes (inside the website folder).
OUTPUT="site/basemap/missouri.pmtiles"

# ---- 1. Get the pmtiles tool and check it ----------------------------------

# A temporary folder for downloads, and a temporary name for the new map
# file while it is being built. Both are deleted when the script ends,
# whether it worked or not. (The temporary map name ends in .pmtiles, so
# .gitignore keeps it out of the repository too.)
work="$(mktemp -d)"
building="${OUTPUT%.pmtiles}.building.pmtiles"
trap 'rm -rf "$work" "$building"' EXIT

file="go-pmtiles_${PMTILES_VERSION}_Linux_x86_64.tar.gz"
url="https://github.com/protomaps/go-pmtiles/releases/download/v${PMTILES_VERSION}/${file}"
echo "Downloading the pmtiles tool, version ${PMTILES_VERSION}."

# Download and check the fingerprint (stops here if it does not match).
bash "$(dirname "$0")/download_verified.sh" "$url" "$PMTILES_SHA256" "$work/$file"

# Unpack only the program itself.
tar -xzf "$work/$file" -C "$work" pmtiles
"$work/pmtiles" version

# ---- 2. Find the newest daily world map ------------------------------------

# Try today first, then each day before it. "curl -I" asks only whether
# the file exists, without downloading it.
source_url=""
for days_ago in $(seq 0 $((DAYS_TO_TRY - 1))); do
  day="$(date -u -d "-${days_ago} day" +%Y%m%d)"
  if curl -sSfI --retry 2 -o /dev/null "${BUILDS_URL}/${day}.pmtiles" 2>/dev/null; then
    source_url="${BUILDS_URL}/${day}.pmtiles"
    break
  fi
done

if [ -z "$source_url" ]; then
  echo "No daily world map found at ${BUILDS_URL} in the last ${DAYS_TO_TRY} days."
  exit 1
fi
echo "Using ${source_url}"

# ---- 3. Copy the Missouri area ---------------------------------------------

# Build under the temporary name first, so a failed or partial download
# never replaces a good basemap that is already in place.
mkdir -p "$(dirname "$OUTPUT")"
"$work/pmtiles" extract "$source_url" "$building" \
  --bbox="$AREA" --maxzoom="$MAX_ZOOM"

# Check that the new file is a complete, readable map file.
"$work/pmtiles" verify "$building"

# Only now put it in place (a rename, so it happens all at once).
mv "$building" "$OUTPUT"

# Record in the log what was built, for anyone checking later.
echo "Built ${OUTPUT} from ${source_url}:"
ls -l "$OUTPUT"
"$work/pmtiles" show "$OUTPUT" | grep -E "max zoom|bounds|osmosisreplicationtime" || true

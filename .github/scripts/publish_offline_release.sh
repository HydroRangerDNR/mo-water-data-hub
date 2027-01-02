#!/usr/bin/env bash
# Puts the offline download package on the repository's "offline-latest"
# release, replacing the previous one.
#
# The release keeps one file, Missouri-Water-Data-Hub-offline.zip, at an
# address that never changes:
#   https://github.com/OWNER/REPOSITORY/releases/download/offline-latest/Missouri-Water-Data-Hub-offline.zip
# The About tab and README.md link to it.
#
# Usage (in the publish workflow, with GH_TOKEN set):
#   bash .github/scripts/publish_offline_release.sh ZIP_FILE COMMIT_ID
#
# Steps:
#   1. Make the release the first time (it then stays).
#   2. Upload the new zip under a temporary name, so the old one stays
#      downloadable during the upload (it takes a minute or two).
#   3. Delete the old zip and give the new one the real name: the file is
#      missing for less than a second.
#   4. Move the release's tag to the commit the zip was built from, and
#      update the release notes (date and commit).
# Uses the GitHub command line tool (gh), which GitHub's runners include.
set -euo pipefail

zip="${1:?Give the zip file}"
commit="${2:?Give the commit id}"
repo="${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is not set}"
tag="offline-latest"
name="Missouri-Water-Data-Hub-offline.zip"
temporary="Missouri-Water-Data-Hub-offline-uploading.zip"

size_mb=$(( $(stat -c %s "$zip") / 1000000 ))
today="$(TZ=America/Chicago date '+%B %-d, %Y')"
notes="Offline download package of the Missouri Water Data Hub, made $today from commit ${commit:0:12}.

Download **$name** (about $size_mb MB), unzip it, then double-click **Start Water Data Hub.bat** (Windows) or run **start.sh** (Mac or Linux). README-OFFLINE.txt inside explains the rest.

The data in the package are as of the day it was made. A new package replaces this one each time the site is published, several times a day."

# 1. The release, the first time.
if ! gh release view "$tag" --repo "$repo" > /dev/null 2>&1; then
  echo "Making the $tag release."
  gh release create "$tag" --repo "$repo" --target "$commit" --title "Offline download (newest)" --notes "$notes"
fi

# The id of an attached file with a given name (empty if there is none).
asset_id() {
  gh api "repos/$repo/releases/tags/$tag" --jq ".assets[] | select(.name == \"$1\") | .id"
}

# 2. Upload under the temporary name (first removing one left by a failed run).
leftover="$(asset_id "$temporary")"
if [ -n "$leftover" ]; then gh api -X DELETE "repos/$repo/releases/assets/$leftover"; fi
cp "$zip" "$RUNNER_TEMP/$temporary"
gh release upload "$tag" "$RUNNER_TEMP/$temporary" --repo "$repo"

# 3. Swap: delete the old file, rename the new one.
old="$(asset_id "$name")"
new="$(asset_id "$temporary")"
if [ -n "$old" ]; then gh api -X DELETE "repos/$repo/releases/assets/$old"; fi
gh api -X PATCH "repos/$repo/releases/assets/$new" -f name="$name" -f label="Offline download package (about $size_mb MB)" > /dev/null

# 4. Tag and notes.
gh api -X PATCH "repos/$repo/git/refs/tags/$tag" -f sha="$commit" -F force=true > /dev/null
gh release edit "$tag" --repo "$repo" --notes "$notes" > /dev/null
echo "Published $name ($size_mb MB) on the $tag release."

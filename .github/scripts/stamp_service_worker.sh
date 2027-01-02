#!/usr/bin/env bash
# Stamps the app's version into the service worker (site/sw.js).
#
# Why: browsers check sw.js for changes. When it differs by one letter, the
# browser downloads every app file again and deletes the old copies. That is
# how a change to the hub reaches people who use it as an installed app or
# offline. Data are published about 7 times a day, and a data file never
# needs that: the hub always asks for data from the internet first.
# So the version is a fingerprint of the app's own files: it changes when one
# of them changes, and stays the same when only data changed.
#
# Usage: bash .github/scripts/stamp_service_worker.sh SITE_FOLDER [VERSION]
#   VERSION is only for tests; without it the fingerprint is used.
# The publish workflow (pages.yml) runs this on its own copy of the files,
# after the analysis code is copied in; the saved sw.js in the repository
# always says "dev". To find the code a version belongs to, run this on a copy
# of the site folder of a commit: the same files give the same version.
set -euo pipefail
export LC_ALL=C # the same file order everywhere

site="${1:?Give the site folder}"
sw="$site/sw.js"

# The fingerprint: every file's name and contents, but not
#   data/                       new data are not a new app;
#   basemap/missouri.pmtiles    the background map, asked for piece by piece;
#   drawdown/                   never saved by the service worker.
# sw.js itself counts, as it is before the stamp.
fingerprint() {
  (
    cd "$site"
    find . \( -path ./data -o -path ./drawdown -o -name __pycache__ \) -prune \
      -o -type f ! -path ./basemap/missouri.pmtiles -print0 \
      | sort -z | xargs -0 sha256sum | sha256sum | cut -c1-12
  )
}
version="${2:-$(fingerprint)}"

# Letters, digits, dots, dashes and underscores only.
if ! [[ "$version" =~ ^[A-Za-z0-9._-]+$ ]]; then
  echo "::error title=Service worker not stamped::The version '$version' has characters that are not allowed."
  exit 1
fi
# The line to replace must be there exactly once (a test checks it too:
# offline/tests/test_app_files.py).
if [ "$(grep -c '^const APP_VERSION = "dev";$' "$sw")" != "1" ]; then
  echo "::error title=Service worker not stamped::$sw has no line 'const APP_VERSION = \"dev\";' to replace."
  exit 1
fi
sed -i "s/^const APP_VERSION = \"dev\";\$/const APP_VERSION = \"$version\";/" "$sw"
grep -q "^const APP_VERSION = \"$version\";\$" "$sw"
echo "Service worker version set to $version."

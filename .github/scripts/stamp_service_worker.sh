#!/usr/bin/env bash
# Stamps the published version into the service worker (site/sw.js).
#
# Why: browsers check sw.js for changes on each visit. A new version
# number makes the browser fetch the new app files and delete the old
# copies, so every publish of the site reaches people who use the hub as
# an installed app or offline. Without it, they would keep the old app.
#
# Usage: bash .github/scripts/stamp_service_worker.sh SITE_FOLDER VERSION
#   VERSION is normally the commit id of the files being published.
# The publish workflow (pages.yml) runs this on its own copy of the files;
# the saved sw.js in the repository always says "dev".
set -euo pipefail

site="${1:?Give the site folder}"
version="${2:?Give the version (the commit id)}"
sw="$site/sw.js"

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

#!/usr/bin/env bash
# Download one file and check it is the genuine file before anyone uses it.
#
# Usage: download_verified.sh WEB-ADDRESS EXPECTED-SHA256 SAVE-AS
#
# A SHA-256 checksum is a fingerprint of a file's exact contents: change one
# byte and the fingerprint changes. Each install script in this folder fixes
# the fingerprint of the official release file it expects. If the downloaded
# file has a different fingerprint, this script deletes it and stops with an
# error, so the file is never run.
set -euo pipefail

url="${1:?web address of the file}"
expected="${2:?expected SHA-256 checksum}"
save_as="${3:?where to save the file}"

# -f: fail on a web error; -L: follow the release's download redirect.
curl -sSfL --retry 3 -o "$save_as" "$url"

# sha256sum --check prints "OK" when the fingerprints match.
if ! echo "${expected}  ${save_as}" | sha256sum --check -; then
  rm -f "$save_as"
  echo "The downloaded file does not match the expected checksum. Stopping." >&2
  exit 1
fi

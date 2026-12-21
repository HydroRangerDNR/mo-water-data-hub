#!/usr/bin/env bash
# Install lychee, the link checker used by the Checks workflow.
#
# The version and the checksum (fingerprint) of the official release file are
# fixed below. The checksum is the one published with the release:
#   https://github.com/lycheeverse/lychee/releases/download/lychee-v0.24.2/lychee-x86_64-unknown-linux-gnu.tar.gz.sha256
# To upgrade, change both lines and take the new checksum from the new
# release's published .sha256 file.
#
# The program goes into a tools folder outside the repository, so it is never
# scanned or saved by mistake. On GitHub Actions, later steps can then run it
# by name.
set -euo pipefail

version="0.24.2"
sha256="1f4e0ef7f6554a6ed33dd7ac144fb2e1bbed98598e7af973042fc5cd43951c9a"

name="lychee-x86_64-unknown-linux-gnu"
url="https://github.com/lycheeverse/lychee/releases/download/lychee-v${version}/${name}.tar.gz"
tools="${TOOLS_DIR:-${RUNNER_TEMP:-${TMPDIR:-/tmp}}/repo-tools}"
work="$(mktemp -d)"
mkdir -p "$tools"

# Download and check the fingerprint (stops here if it does not match).
bash "$(dirname "$0")/download_verified.sh" "$url" "$sha256" "$work/$name.tar.gz"

# Unpack only the program itself and put it in the tools folder.
tar -xzf "$work/$name.tar.gz" -C "$work" "$name/lychee"
install -m 0755 "$work/$name/lychee" "$tools/lychee"
rm -rf "$work"

if [ -n "${GITHUB_PATH:-}" ]; then echo "$tools" >> "$GITHUB_PATH"; fi
"$tools/lychee" --version

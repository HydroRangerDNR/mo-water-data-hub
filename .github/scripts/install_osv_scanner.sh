#!/usr/bin/env bash
# Install osv-scanner, which checks the project's software packages against
# the public OSV.dev database of known security problems.
#
# The version and the checksum (fingerprint) of the official release file are
# fixed below. The checksum is the one published with the release:
#   https://github.com/google/osv-scanner/releases/download/v2.8.0/osv-scanner_SHA256SUMS
# To upgrade, change both lines and take the new checksum for
# osv-scanner_linux_amd64 from the new release's SHA256SUMS file.
#
# The program goes into a tools folder outside the repository, so it is never
# scanned or saved by mistake. On GitHub Actions, later steps can then run it
# by name.
set -euo pipefail

version="2.8.0"
sha256="8ef2f8645e489d8801cfa658c6e7baca2a51e8972170a09e80bedd4ccb768494"

url="https://github.com/google/osv-scanner/releases/download/v${version}/osv-scanner_linux_amd64"
tools="${TOOLS_DIR:-${RUNNER_TEMP:-${TMPDIR:-/tmp}}/repo-tools}"
mkdir -p "$tools"

# This release file is the program itself (no archive to unpack).
# Download and check the fingerprint (stops here if it does not match).
bash "$(dirname "$0")/download_verified.sh" "$url" "$sha256" "$tools/osv-scanner"
chmod 0755 "$tools/osv-scanner"

if [ -n "${GITHUB_PATH:-}" ]; then echo "$tools" >> "$GITHUB_PATH"; fi
"$tools/osv-scanner" --version

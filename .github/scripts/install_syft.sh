#!/usr/bin/env bash
# Install syft, the tool that writes the software bill of materials (SBOM).
#
# The version and the checksum (fingerprint) of the official release file are
# fixed below. The checksum is the one published with the release:
#   https://github.com/anchore/syft/releases/download/v1.58.0/syft_1.58.0_checksums.txt
# To upgrade, change both lines and take the new checksum for
# syft_<version>_linux_amd64.tar.gz from the new release's checksums file.
#
# The program goes into a tools folder outside the repository, so it is never
# scanned or saved by mistake (it would otherwise list itself in the SBOM).
# On GitHub Actions, later steps can then run it by name.
set -euo pipefail

version="1.58.0"
sha256="8bf6b1b9f1cd0b9eaca595f8f4b45f5d2815850a5b0f78d31fac0023772d24e8"

file="syft_${version}_linux_amd64.tar.gz"
url="https://github.com/anchore/syft/releases/download/v${version}/${file}"
tools="${TOOLS_DIR:-${RUNNER_TEMP:-${TMPDIR:-/tmp}}/repo-tools}"
work="$(mktemp -d)"
mkdir -p "$tools"

# Download and check the fingerprint (stops here if it does not match).
bash "$(dirname "$0")/download_verified.sh" "$url" "$sha256" "$work/$file"

# Unpack only the program itself and put it in the tools folder.
tar -xzf "$work/$file" -C "$work" syft
install -m 0755 "$work/syft" "$tools/syft"
rm -rf "$work"

if [ -n "${GITHUB_PATH:-}" ]; then echo "$tools" >> "$GITHUB_PATH"; fi
"$tools/syft" version

#!/usr/bin/env bash
# Install actionlint, the checker for GitHub Actions workflow files, used by
# the check-tests job of the Checks workflow (test_workflows.py runs it, and
# with shellcheck, which GitHub's Ubuntu runners have, it also checks the
# shell scripts inside the workflows).
#
# The version and the checksum (fingerprint) of the official release file are
# fixed below. The checksum is the one published with the release:
#   https://github.com/rhysd/actionlint/releases/download/v1.7.12/actionlint_1.7.12_checksums.txt
# To upgrade, change both lines and take the new checksum from the new
# release's published checksums file.
#
# The program goes into a tools folder outside the repository, so it is never
# scanned or saved by mistake. On GitHub Actions, later steps can then run it
# by name.
set -euo pipefail

version="1.7.12"
sha256="8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8"

name="actionlint_${version}_linux_amd64.tar.gz"
url="https://github.com/rhysd/actionlint/releases/download/v${version}/${name}"
tools="${TOOLS_DIR:-${RUNNER_TEMP:-${TMPDIR:-/tmp}}/repo-tools}"
work="$(mktemp -d)"
mkdir -p "$tools"

# Download and check the fingerprint (stops here if it does not match).
bash "$(dirname "$0")/download_verified.sh" "$url" "$sha256" "$work/$name"

# Unpack only the program itself and put it in the tools folder.
tar -xzf "$work/$name" -C "$work" actionlint
install -m 0755 "$work/actionlint" "$tools/actionlint"
rm -rf "$work"

if [ -n "${GITHUB_PATH:-}" ]; then echo "$tools" >> "$GITHUB_PATH"; fi
"$tools/actionlint" -version

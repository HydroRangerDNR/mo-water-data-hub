#!/usr/bin/env bash
# Download the gitleaks secret scanner and check it is the genuine file.
# Stops with an error if the checksum does not match.
set -euo pipefail

version="${GITLEAKS_VERSION:?set GITLEAKS_VERSION}"
file="gitleaks_${version}_linux_x64.tar.gz"
base="https://github.com/gitleaks/gitleaks/releases/download/v${version}"

curl -sSfL -o "$file" "$base/$file"
curl -sSfL -o checksums.txt "$base/gitleaks_${version}_checksums.txt"

# Compare the download with the published checksum.
grep " ${file}\$" checksums.txt | sha256sum --check -
tar -xzf "$file" gitleaks
./gitleaks version

#!/usr/bin/env bash
# Write the software bill of materials (SBOM) for this repository.
#
# What an SBOM is: a list of the outside software this project uses (name,
# version and type), in a standard format other tools can read. This one uses
# the CycloneDX format (JSON). It is made by syft, a free tool from Anchore.
#
# What syft finds here:
#   - Python packages pinned in pipeline/requirements.txt,
#   - the accessibility-test tools pinned in .github/a11y/package-lock.json,
#   - the GitHub Actions used by the workflows in .github/workflows/.
# What syft cannot find: the libraries copied into site/vendor/ (Leaflet,
# Pyodide, protomaps-leaflet), because they come without package details.
# They are listed by hand, with their fingerprints, in site/vendor/README.md.
#
# How to use it. From the top folder of the repository, on Linux (x86-64):
#     bash .github/scripts/make_sbom.sh
# refreshes docs/sbom.cdx.json; save (commit) that file afterwards.
# The Checks workflow runs the same script with another file name
# (sbom.cdx.json) and keeps the result as a download named "sbom".
set -euo pipefail

out="${1:-docs/sbom.cdx.json}"

# Install the pinned version of syft, checked by its fingerprint, into a
# tools folder outside the repository (see install_syft.sh).
export TOOLS_DIR="${TOOLS_DIR:-${RUNNER_TEMP:-${TMPDIR:-/tmp}}/repo-tools}"
bash "$(dirname "$0")/install_syft.sh"

# Scan the repository folder. Skipped:
#   .git          the saved history (not part of the project's software),
#   node_modules  a local copy of the test tools, already listed through
#                 .github/a11y/package-lock.json.
# The table lists the findings in the log; the JSON file is the SBOM itself.
"$TOOLS_DIR/syft" scan dir:. \
  --source-name mo-water-data-hub \
  --exclude './.git' \
  --exclude './**/node_modules' \
  --output table \
  --output "cyclonedx-json=${out}"

# Add the self-hosted browser libraries, which the scan cannot see.
python3 "$(dirname "$0")/add_vendored_to_sbom.py" "${out}"

echo "Saved the SBOM to ${out}"

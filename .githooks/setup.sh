#!/usr/bin/env bash
# One-time setup on each computer that commits to this repository.
#   1. Tells Git to use the hooks in .githooks/ for this repository
#      (pre-commit, commit-msg, and pre-push, which runs scripts/check_all.sh).
#   2. Downloads gitleaks (the same version and checksum check that
#      checks.yml uses) into .githooks/bin/, which is never committed.
# After this, create your private internal-terms list (see
# .githooks/check_internal_terms.sh for where it goes).
set -euo pipefail

repo_root="$(git rev-parse --show-toplevel)"
git -C "$repo_root" config core.hooksPath .githooks
# The hooks must be runnable. pre-push runs every check (scripts/check_all.sh)
# before anything is sent to GitHub.
chmod +x "$repo_root"/.githooks/pre-commit "$repo_root"/.githooks/commit-msg "$repo_root"/.githooks/pre-push
chmod +x "$repo_root"/scripts/check_all.sh

mkdir -p "$repo_root/.githooks/bin"
cd "$repo_root/.githooks/bin"
GITLEAKS_VERSION="8.30.1" bash "$repo_root/.github/scripts/install_gitleaks.sh"
rm -f gitleaks_*.tar.gz checksums.txt

echo "Hooks are on for this repository. Every push now runs scripts/check_all.sh first."

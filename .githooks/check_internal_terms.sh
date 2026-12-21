#!/usr/bin/env bash
# Looks for words that must never be published.
#
# The list of words is NOT kept in this repository (the repository is
# public). Keep it in a private file on your own computer, one term per line:
#   ~/.config/mo-water-data-hub/internal-terms.txt
# or point to another file with the INTERNAL_TERMS_FILE setting.
# Use the same list as the INTERNAL_TERMS secret on GitHub.
#
# Usage:
#   check_internal_terms.sh staged          checks the changes being committed
#   check_internal_terms.sh message FILE    checks a commit message
#
# Matches are reported by file name only, never by the matching text.
set -euo pipefail

mode="${1:?say staged or message}"
terms_file="${INTERNAL_TERMS_FILE:-$HOME/.config/mo-water-data-hub/internal-terms.txt}"

if [ ! -s "$terms_file" ]; then
  echo "Internal-terms check: no list found at $terms_file"
  echo "  Create it (one term per line) using the same list as the INTERNAL_TERMS secret."
  exit 1
fi

# Drop blank lines from the list. -w whole words, -i any capitals, -F plain text.
clean_terms="$(mktemp)"
trap 'rm -f "$clean_terms"' EXIT
sed '/^[[:space:]]*$/d' "$terms_file" > "$clean_terms"

if [ "$mode" = "message" ]; then
  # Ignore comment lines Git adds to the message template.
  if grep -v '^#' "${2:?message file missing}" | grep -q -i -w -F -f "$clean_terms"; then
    echo "Internal-terms check: the commit message contains an internal term."
    exit 1
  fi
  exit 0
fi

# Staged mode: search the staged version of every added or changed file.
# --cached searches what is about to be committed, not what is on disk.
if hits=$(git grep --cached -I -l -i -w -F -f "$clean_terms" -- \
    $(git diff --cached --name-only --diff-filter=ACMR) 2>/dev/null); then
  echo "Internal-terms check: internal terms found in:"
  echo "$hits" | sed 's/^/  /'
  exit 1
fi
echo "Internal-terms check: clean."

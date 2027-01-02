#!/usr/bin/env bash
# Search every commit (file contents and commit messages) for words that
# must never be published. The words come from the INTERNAL_TERMS secret,
# one per line. Matches are reported by commit and file name only, never by
# the matching text, because this repository's logs are public.
set -euo pipefail

if [ -z "${INTERNAL_TERMS:-}" ]; then
  echo "The INTERNAL_TERMS secret is not set, so this scan cannot run."
  exit 1
fi

terms_file="$(mktemp)"
printf '%s\n' "$INTERNAL_TERMS" | sed '/^[[:space:]]*$/d' > "$terms_file"
echo "Checking $(wc -l < "$terms_file") protected terms across $(git rev-list --all | wc -l) commits."

found=0

# 1. File contents in every commit. -w matches whole words only;
#    -i ignores capital letters; -l lists file names, not the text.
for commit in $(git rev-list --all); do
  if hits=$(git grep -I -l -i -w -F -f "$terms_file" "$commit" 2>/dev/null); then
    echo "Found in commit $commit:"
    echo "$hits" | sed "s/^$commit:/  /"
    found=1
  fi
done

# 2. Commit messages. Each is read whole first: piped straight into "grep -q",
#    which stops at the first match, a long message counted as no match.
for commit in $(git rev-list --all); do
  message="$(git log -1 --format=%B "$commit")"
  if grep -q -i -w -F -f "$terms_file" <<< "$message"; then
    echo "Found in the message of commit $commit"
    found=1
  fi
done

rm -f "$terms_file"
if [ "$found" -eq 1 ]; then
  echo "Internal terms found. See the commits listed above."
  exit 1
fi
echo "Clean: no internal terms found."

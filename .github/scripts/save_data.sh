#!/usr/bin/env bash
# Save the refreshed data files: one commit, put on top of the newest commit
# of the branch this run started from, then pushed. Used by refresh.yml after
# the data has passed its checks.
#
# Usage: save_data.sh KIND RUN-ID BRANCH     (KIND: full, gages or drought)
#
# The commit message ends with two lines pages.yml reads, so a publish knows
# which refresh made the commit and what kind it was:
#   Refresh-Kind: gages
#   Refresh-Run: 52935336148
#
# A person may have pushed to the branch while the data was downloading:
#   - usually that touches neither site/data/ nor pipeline/. The data commit
#     is then moved on top of it (git pull --rebase).
#   - if it does, this data was made by, or checked against, files that are no
#     longer the newest. Mixing the two could leave a file that is half old
#     and half new, so nothing is saved and the run shows red. Start it again.
set -euo pipefail

kind="${1:?full, gages or drought}"
run_id="${2:?the id of this workflow run}"
branch="${3:?the branch to save to}"

start="$(git rev-parse HEAD)"
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add site/data
git commit --quiet -m "data: $kind refresh $(TZ=America/Chicago date '+%Y-%m-%d %-I:%M %p') Central" \
  -m "Refresh-Kind: $kind
Refresh-Run: $run_id"

# A push is refused if someone pushed a moment earlier, so try three times.
for try in 1 2 3; do
  git fetch --quiet origin "$branch"
  if ! git diff --quiet "$start" FETCH_HEAD -- site/data pipeline; then
    echo "::error title=Data not saved::site/data/ or pipeline/ changed on $branch while this run was working, so its data was not saved. Start a $kind run again from the Actions tab."
    exit 1
  fi
  git pull --quiet --rebase origin "$branch"
  if git push origin "HEAD:refs/heads/$branch"; then
    echo "Saved the $kind data as $(git rev-parse --short HEAD) on $branch."
    exit 0
  fi
  echo "The push did not go through (try $try of 3)."
  sleep "${RETRY_SECONDS:-5}"
done
echo "::error title=Data not saved::The refreshed data could not be pushed to $branch."
exit 1

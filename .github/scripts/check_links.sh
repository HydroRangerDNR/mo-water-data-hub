#!/usr/bin/env bash
# Check the links in README.md, docs/*.md and the website pages site/*.html.
#
# Run from the top folder of the repository. Needs the lychee link checker
# (see install_lychee.sh). Its settings are in .github/lychee.toml.
#
# Three steps; the script stops with an error if any step finds a problem:
#   1. Every link to a file must point to a file inside this repository
#      (for example "docs/HOW_TO_RUN.md", not "../../somewhere-else").
#   2. Every link in README.md and docs/*.md must work: files and page
#      sections ("#...") must exist, and other websites must answer.
#   3. The same for the website pages, this time also counting the program
#      files each page loads (<script src="...">).
#
# Links that start with "/" count as broken: the website is published in a
# sub-folder (.../mo-water-data-hub/), so it must use relative links only.
set -euo pipefail

config=".github/lychee.toml"
# The quotes keep the shell from expanding the * patterns; lychee expands them.
docs=(README.md 'docs/*.md')
pages=('site/*.html')
repo="$(pwd)"

# 1. List every link without checking it, keep the links to files
#    ("file://..."), and report any that lead outside this repository.
echo "Step 1: links to files must stay inside the repository."
outside="$(lychee --config "$config" --include-verbatim --dump "${docs[@]}" "${pages[@]}" |
  grep '^file://' | grep -v "^file://${repo}/" || true)"
if [ -n "$outside" ]; then
  echo "These links point outside the repository:"
  echo "$outside"
  exit 1
fi
echo "OK: all links to files are inside the repository."

# 2. README.md and docs/*.md. Web addresses inside code examples are not
#    checked (see include_verbatim in the settings file).
echo "Step 2: links in README.md and docs/*.md must work."
lychee --config "$config" "${docs[@]}"

# 3. Website pages. lychee treats everything in a <script> tag as code, so
#    --include-verbatim is needed to check the program files the page loads.
echo "Step 3: links in the website pages (site/*.html) must work."
lychee --config "$config" --include-verbatim "${pages[@]}"

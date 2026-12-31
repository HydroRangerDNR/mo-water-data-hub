#!/usr/bin/env bash
# Check the links in README.md, docs/*.md and every published web page in
# site/: the hub (site/index.html) and its report (site/report.html), Plate 8
# (site/drawdown/index.html), the methods page (site/drawdown/methods.html)
# and the review packet (site/packet/packet.html).
#
# Run from the top folder of the repository. Needs the lychee link checker
# (see install_lychee.sh). Its settings are in .github/lychee.toml, which
# also leaves out the pages that are not published (site/vendor/, the
# drawdown tool's tools/ and engine/tests/) and the large files only the
# published site has (the background map, site/py/analysis/ and
# site/data/history/). scripts/check_all.sh runs this script when lychee is
# installed; the link-check job of checks.yml runs it on GitHub.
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
# The quotes keep the shell from expanding the * patterns; lychee expands
# them ("**" means any number of folders).
docs=(README.md 'docs/*.md')
pages=('site/**/*.html')
# The published pages that must be among those checked. If one is missing
# (moved, renamed, or left out by a pattern in lychee.toml), stop: a page
# that is not checked could hide broken links.
must_check=(site/index.html site/report.html site/drawdown/index.html site/drawdown/methods.html site/packet/packet.html)
repo="$(pwd)"

# 0. The list of pages lychee will read.
echo "Step 0: the pages to check."
inputs="$(lychee --config "$config" --dump-inputs "${pages[@]}" | sed "s#^${repo}/##")"
echo "$inputs"
for page in "${must_check[@]}"; do
  if ! printf '%s\n' "$inputs" | grep -Fxq "$page"; then
    echo "$page is not among the pages lychee reads. Check the patterns above and exclude_path in $config."
    exit 1
  fi
done
echo "OK: all ${#must_check[@]} published pages are among the pages checked."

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
echo "Step 3: links in the website pages (site/**/*.html) must work."
lychee --config "$config" --include-verbatim "${pages[@]}"

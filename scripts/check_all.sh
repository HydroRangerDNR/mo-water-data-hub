#!/usr/bin/env bash
# Every check of the Missouri Water Data Hub, in one run.
#
#   bash scripts/check_all.sh                     run all 16 checks, in order
#   bash scripts/check_all.sh --only links,disclaimers
#                                                 run only the named checks
#   bash scripts/check_all.sh --list              list the checks and what each looks at
#
# Run it from anywhere in the repository; it moves to the top folder itself.
# .githooks/pre-push runs it before every push (set up once with
# "git config core.hooksPath .githooks", or "bash .githooks/setup.sh"), and
# GitHub Actions runs it on every push and pull request.
#
# Each check prints one line: PASS, FAIL or SKIP, its name and a short
# summary, then any detail lines (what is wrong, or notes). SKIP always says
# why (for example: Node.js is not installed here). The script stops with an
# error (exit code 1) if any check FAILs, after running all of them, so one
# run shows everything that needs fixing. Wrong options give exit code 2.
#
# The checks themselves are small scripts in scripts/checks/ (one per check,
# named like the check with "_" for "-"); scripts/checks/tests/ proves that
# each one catches a planted problem. Settings they read:
#   MGS_WORKBOOK      the DNR county workbook (never committed): runs the
#                     workbook tests and the staff-name scan
#   CHECK_RUN_SWEEP=1 golden-cases reruns the 115-county sweep (about 10
#                     minutes; GitHub Actions sets it)
#   CHECK_DATA_AGE=1  pipeline-tests counts every data-date test, even for a
#                     source that is overdue for a refresh, unless its last
#                     good files were kept (set for a full refresh and the
#                     publish after it)
#   CHECK_CHARTS=1    pipeline-tests fails when site/data/history/ is missing
#                     (set for every refresh and the publish after it)
#   CHECK_LYCHEE=0    links leaves lychee to a CI job of its own
#   BROWSER_TESTS_AT_ONCE
#                     how many files browser-tests runs side by side (default
#                     2; 1 is slower but easier on a busy computer)
#   INTERNAL_TERMS_FILE, INTERNAL_TERMS
#                     the private internal-terms list for the privacy check
#                     (default ~/.config/mo-water-data-hub/internal-terms.txt)
#   PYTHON            the Python to use (default python3, else python)
# On CI (CI or GITHUB_ACTIONS set) a missing Node.js or lychee is a FAIL,
# not a SKIP, so the checks there always run in full. The one exception is
# browser-tests: there the ui-tests job runs it (.github/workflows/checks.yml).
set -uo pipefail

# As a hook, this runs with Git's own settings in the environment (GIT_DIR and others). They would make the practice
# repositories of some tests write to this repository instead of their own, so they are taken out first.
# shellcheck disable=SC2046  # one name per word is what unset needs
if command -v git >/dev/null 2>&1; then unset $(git rev-parse --local-env-vars); fi

top="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$top" || exit 2

# name|what it looks at (the order is ARCHITECTURE.md section 10, with
# packet-tests beside the other Node.js tests; then the two added in
# version 1.2).
CHECKS=(
  "pipeline-tests|the data pipeline's tests (history tests SKIP when site/data/history/ is absent)"
  "analysis-offline-tests|the Site survey analysis tests and the offline-package and app-file tests"
  "engine-tests|the drawdown engine's node --test tests, with the golden math cases"
  "packet-tests|the review packet and run receipt tests (node --test tests/packet/)"
  "rules-tests|the drawdown values pipeline tests (workbook tests skip without MGS_WORKBOOK)"
  "golden-cases|Vernon County and Rolla match golden/cases.json; sweep with 0 problems; real cases rerun and matched"
  "disclaimers|the exact drawdown DRAFT sentence everywhere it belongs; DRAFT in README, binding, footer, About"
  "agreement|the agreement box, its stylesheet, the version key and the noscript notice on every page"
  "no-em-dash|no em dash (U+2014) in site text or public docs; public source data listed"
  "file-size|no file over 95 MB, nothing from private/, no workbook (.xlsx)"
  "offline-exclusions|the service worker and the offline zip leave out drawdown/"
  "privacy|public data only: the values file, drawdown notes, private well records, staff names and internal terms"
  "links|links in the site pages and docs, module imports, and the hub and Plate 8 plate lists"
  "methods-page|scripts/make_methods_page.py --check (the printable methods page is up to date)"
  "browser-tests|every tests/ui/test_*.py in Chromium (SKIP without Playwright; on GitHub the ui-tests job runs them)"
  "v12-coverage|every version 1.2 change item has a guard that exists (scripts/checks/V12_COVERAGE.md)"
)

names=()
for entry in "${CHECKS[@]}"; do names+=("${entry%%|*}"); done

usage() {
  echo "Usage: bash scripts/check_all.sh [--only NAME[,NAME...]] [--list]"
  echo "Checks: ${names[*]}"
}

only=""
while [ $# -gt 0 ]; do
  case "$1" in
    --list)
      for entry in "${CHECKS[@]}"; do printf '%-24s %s\n' "${entry%%|*}" "${entry#*|}"; done
      exit 0 ;;
    --only)
      if [ $# -lt 2 ] || [ -z "$2" ]; then echo "--only needs a check name, or several separated by commas."; usage; exit 2; fi
      only="$2"; shift 2 ;;
    --only=*)
      only="${1#--only=}"; shift ;;
    -h|--help)
      usage; exit 0 ;;
    *)
      echo "Unknown option: $1"; usage; exit 2 ;;
  esac
done

# Which checks to run, in the standard order whatever order --only names them.
selected=()
if [ -n "$only" ]; then
  IFS=',' read -r -a wanted <<< "$only"
  for want in "${wanted[@]}"; do
    want="${want// /}"
    [ -z "$want" ] && continue
    found=0
    for name in "${names[@]}"; do [ "$name" = "$want" ] && found=1; done
    if [ "$found" -eq 0 ]; then echo "Unknown check: $want"; usage; exit 2; fi
  done
  for name in "${names[@]}"; do
    for want in "${wanted[@]}"; do [ "${want// /}" = "$name" ] && selected+=("$name"); done
  done
else
  selected=("${names[@]}")
fi
if [ "${#selected[@]}" -eq 0 ]; then echo "--only named no check."; usage; exit 2; fi

# The Python to use: $PYTHON, else python3, else python (Windows often has only "python").
if [ -z "${PYTHON:-}" ]; then
  if command -v python3 >/dev/null 2>&1; then PYTHON=python3
  elif command -v python >/dev/null 2>&1; then PYTHON=python
  else echo "Python 3 is needed to run the checks (python3 or python)."; exit 2; fi
fi

scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT

echo "Missouri Water Data Hub checks in $top"
passed=(); failed=(); skipped=()
for name in "${selected[@]}"; do
  script="scripts/checks/${name//-/_}.py"
  out="$scratch/$name.txt"
  start=$SECONDS
  # Someone watching a terminal should know why nothing is printed for a while.
  if [ "$name" = "browser-tests" ] && [ -t 1 ]; then echo "      browser-tests can take most of an hour on a small or busy computer ..."; fi
  if [ -f "$script" ]; then
    "$PYTHON" "$script" > "$out" 2>&1
    code=$?
  else
    echo "FAIL: $script is missing." > "$out"
    code=1
  fi
  took=$((SECONDS - start))
  case "$code" in
    0) status=PASS; passed+=("$name") ;;
    77) status=SKIP; skipped+=("$name") ;;
    *) status=FAIL; failed+=("$name") ;;
  esac
  # The last line is the summary ("PASS: ..."); the lines before it are the details.
  summary="$(grep -v '^[[:space:]]*$' "$out" | tail -n 1 | sed -E 's/^(PASS|FAIL|SKIP): //')"
  printf '%-4s  %-22s %s (%ss)\n' "$status" "$name" "$summary" "$took"
  grep -v '^[[:space:]]*$' "$out" | sed '$d' | sed 's/^/        /'
done

echo
echo "${#selected[@]} checks: ${#passed[@]} PASS, ${#failed[@]} FAIL, ${#skipped[@]} SKIP."
if [ "${#skipped[@]}" -gt 0 ]; then echo "Skipped (see the reasons above): ${skipped[*]}"; fi
if [ "${#failed[@]}" -gt 0 ]; then
  echo "Failed: ${failed[*]}"
  echo "Run one again on its own with: bash scripts/check_all.sh --only NAME"
  exit 1
fi
exit 0

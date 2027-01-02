# Review packet

For the sponsor's review and written approval of the public-data pilot.
The project's status is DRAFT:

> DRAFT. This site is a draft built from public data. It is not to be used for any purpose yet.

(This folder is the project's review packet for the sponsor. The site also
has a feature called "Review packet and run receipt", a printable record of
one survey or drawdown run; the summary and the security file describe it.)

| # | Item | File |
|---|---|---|
| 1 | One-page summary | [ONE_PAGE_SUMMARY.md](ONE_PAGE_SUMMARY.md) |
| 2 | Data list, sources, licenses and privacy screening | [../DATA_SOURCES.md](../DATA_SOURCES.md) and [../DATA_CONTRACT.md](../DATA_CONTRACT.md) |
| 3 | Software bill of materials (CycloneDX 1.7) | [../sbom.cdx.json](../sbom.cdx.json); self-hosted libraries also in [../../site/vendor/README.md](../../site/vendor/README.md) and, for Drawdown, [../../site/drawdown/basemap/SOURCES.md](../../site/drawdown/basemap/SOURCES.md) |
| 4 | Security, risk and hosting | [SECURITY_AND_RISK.md](SECURITY_AND_RISK.md) |
| 5 | Accessibility conformance report (WCAG 2.2 AA plus 4.1.1) | [ACCESSIBILITY_CONFORMANCE_REPORT.md](ACCESSIBILITY_CONFORMANCE_REPORT.md) |
| 6 | The drawdown method, for technical reviewers | [../METHODS_DRAWDOWN.md](../METHODS_DRAWDOWN.md) |
| 7 | How it runs, and how every check is run | [../HOW_TO_RUN.md](../HOW_TO_RUN.md) |

The automated evidence behind these files is produced again on every change.
`scripts/check_all.sh` runs every project check (the data, survey, drawdown
engine, review packet and rules tests, the golden test cases, the DRAFT
notices, the agreement box, no em dash, file sizes, the offline exclusions,
privacy, links, the methods page, the browser tests and the list of what guards
each version 1.2 change) before each push, on exactly the
commit being pushed, through the pre-push hook, and on GitHub in the Checks
workflow (`.github/workflows/checks.yml`), which also reruns the drawdown
sweep and runs the tests of the checks and workflows, the browser tests,
the secret scan, internal-terms scan, accessibility scan, keyboard-only
test, link check, software bill of materials and dependency scan. The publish workflow (`.github/workflows/pages.yml`) runs
`scripts/check_all.sh` again on the exact commit it publishes, and
publishes only when every check passes.

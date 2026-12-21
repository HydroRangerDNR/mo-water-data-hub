# Review packet

For the sponsor's review and written approval of the public-data pilot.

| # | Item | File |
|---|---|---|
| 1 | One-page summary | [ONE_PAGE_SUMMARY.md](ONE_PAGE_SUMMARY.md) |
| 2 | Data list, sources, licenses and privacy screening | [../DATA_SOURCES.md](../DATA_SOURCES.md) and [../DATA_CONTRACT.md](../DATA_CONTRACT.md) |
| 3 | Software bill of materials (CycloneDX 1.7) | [../sbom.cdx.json](../sbom.cdx.json); self-hosted libraries also in [../../site/vendor/README.md](../../site/vendor/README.md) |
| 4 | Security, risk and hosting | [SECURITY_AND_RISK.md](SECURITY_AND_RISK.md) |
| 5 | Accessibility conformance report (WCAG 2.2 AA plus 4.1.1) | [ACCESSIBILITY_CONFORMANCE_REPORT.md](ACCESSIBILITY_CONFORMANCE_REPORT.md) |

The automated evidence behind these files is produced again on every change
by the Checks workflow (`.github/workflows/checks.yml`): secret scan,
internal-terms scan, accessibility scan, keyboard-only test, link check,
software bill of materials and dependency scan.

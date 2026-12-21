"""
Add the self-hosted (vendored) web libraries to the software bill of materials.

The SBOM tool finds libraries through package lists, but the site's three
browser libraries are plain files copied into site/vendor/ (so the site
never loads code from outside websites). This script adds them to the SBOM
by hand, with each file's SHA-256 fingerprint, so the SBOM is complete.

Usage: python .github/scripts/add_vendored_to_sbom.py docs/sbom.cdx.json
"""

import hashlib
import json
import sys
from pathlib import Path

VENDOR = Path(__file__).resolve().parents[2] / "site" / "vendor"

# Name, version, license, package address (purl) and the files in each library.
LIBRARIES = [
    ("leaflet", "1.9.4", "BSD-2-Clause", "pkg:npm/leaflet@1.9.4", ["leaflet/leaflet.js", "leaflet/leaflet.css"]),
    ("pyodide", "314.0.8", "MPL-2.0", "pkg:npm/pyodide@314.0.8",
     ["pyodide/pyodide.js", "pyodide/pyodide.asm.mjs", "pyodide/pyodide.asm.wasm", "pyodide/python_stdlib.zip", "pyodide/pyodide-lock.json"]),
    ("protomaps-leaflet", "5.1.0", "BSD-3-Clause", "pkg:npm/protomaps-leaflet@5.1.0", ["protomaps-leaflet/protomaps-leaflet.js"]),
]


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main(sbom_path):
    sbom = json.loads(Path(sbom_path).read_text())
    components = sbom.setdefault("components", [])
    present = {c.get("purl") for c in components}
    for name, version, license_id, purl, files in LIBRARIES:
        if purl in present:
            continue
        components.append({
            "type": "library",
            "name": name,
            "version": version,
            "purl": purl,
            "licenses": [{"license": {"id": license_id}}],
            "description": "Self-hosted copy in site/vendor/ (see site/vendor/README.md)",
            "properties": [{"name": f"file:{f}", "value": "sha256:" + sha256(VENDOR / f)} for f in files],
        })
    Path(sbom_path).write_text(json.dumps(sbom, indent=2) + "\n")
    print(f"Added {len(LIBRARIES)} self-hosted libraries to {sbom_path}")


if __name__ == "__main__":
    main(sys.argv[1])

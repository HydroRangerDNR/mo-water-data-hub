# Outside libraries kept in this folder

The website runs a few libraries written by other projects. Copies of them
are kept here, in `site/vendor/`, so that every file the site uses comes from
the site itself and not from an outside website.

**Why this list exists:** these copies come without the package details that
the software bill of materials tool (syft, see
`.github/scripts/make_sbom.sh`) reads, so they do not appear in
`docs/sbom.cdx.json`. This list is the record for them instead: what each
library is, its version, its license, where the copy came from, and the
SHA-256 fingerprint of each file.

**When to update it:** whenever a library here is added, upgraded or removed.
Then refresh the bill of materials with `bash .github/scripts/make_sbom.sh`.

**How to confirm a file is unchanged:** compare its fingerprint with the list
below. On Linux or macOS run `sha256sum FILE` (or `shasum -a 256 FILE`); on
Windows run `Get-FileHash FILE` in PowerShell.

## Libraries

| Library | Version | License | Folder | Source |
|---|---|---|---|---|
| Leaflet (interactive maps) | 1.9.4 | BSD 2-Clause | `leaflet/` | Official npm package `leaflet` 1.9.4 (see below) |
| Pyodide (Python in the web browser), core files only | 314.0.8 | Mozilla Public License 2.0 | `pyodide/` | Official npm package `pyodide` 314.0.8 (details in `pyodide/README.md`) |
| protomaps-leaflet (background map drawing) | 5.1.0 | BSD 3-Clause | `protomaps-leaflet/` | Official npm package `protomaps-leaflet` 5.1.0 (details in `protomaps-leaflet/README.md`) |
| Archivo and Source Serif 4 (fonts) | Archivo v25, Source Serif 4 v15 (Google Fonts) | SIL Open Font License 1.1 | `../fonts/` (kept in `site/fonts/`, not here) | Google Fonts; details, license files and fingerprints in `site/fonts/README.md` |

## Leaflet 1.9.4

- **Project:** https://leafletjs.com (code: https://github.com/Leaflet/Leaflet)
- **License:** BSD 2-Clause, copy in `leaflet/LICENSE`.
- **Source:** the official npm package
  https://registry.npmjs.org/leaflet/-/leaflet-1.9.4.tgz
  (npm integrity value
  `sha512-nxS1ynzJOmOlHp+iL3FyWqK89GtNL8U8rvlMOsQdTTssxZwCXh8N2NB3GDQOL+YR3XnWyZAxwQixURb+FA74PA==`).
  The files are its `dist/` files and `LICENSE`, unchanged: each fingerprint
  below matches the same file in that package.

SHA-256 fingerprints (paths are inside `site/vendor/`):

```
db49d009c841f5ca34a888c96511ae936fd9f5533e90d8b2c4d57596f4e5641a  leaflet/leaflet.js
a7837102824184820dfa198d1ebcd109ff6d0ff9a2672a074b9a1b4d147d04c6  leaflet/leaflet.css
53e8dc25862014e4324741ca18fbe3611e11d42ef69f59f86ea8c5389647d4cb  leaflet/LICENSE
1dbbe9d028e292f36fcba8f8b3a28d5e8932754fc2215b9ac69e4cdecf5107c6  leaflet/images/layers.png
066daca850d8ffbef007af00b06eac0015728dee279c51f3cb6c716df7c42edf  leaflet/images/layers-2x.png
574c3a5cca85f4114085b6841596d62f00d7c892c7b03f28cbfa301deb1dc437  leaflet/images/marker-icon.png
00179c4c1ee830d3a108412ae0d294f55776cfeb085c60129a39aa6fc4ae2528  leaflet/images/marker-icon-2x.png
264f5c640339f042dd729062cfc04c17f8ea0f29882b538e3848ed8f10edb4da  leaflet/images/marker-shadow.png
```

## Pyodide

To be added: version, license, source and SHA-256 fingerprints of each file
in `pyodide/`.

## protomaps-leaflet

To be added: version, license, source and SHA-256 fingerprints of each file
in `protomaps-leaflet/`.

## Pyodide 314.0.8 and protomaps-leaflet 5.1.0

SHA-256 fingerprints (paths are inside `site/vendor/`):

```
d4e1e0f06c29162eadf0c3f323c746884242b257d1faa94760442a4ac929e9a1  pyodide/pyodide.js
22514b8be6980e28a02c8b1d6387ce8dfe666fc4edf8d547cff5dce29ff4d972  pyodide/pyodide.asm.mjs
e14d49ceca9b4a0e274ea918f3a898de2d3880b6e5573a6cfe1a2267ecc70329  pyodide/pyodide.asm.wasm
2bd3394a145bfbbe5bbc9d9d6ab9136abbb986c6fef6c142b3a2962227aa5c28  pyodide/python_stdlib.zip
5dc2fc119108bc148c7457dc86e7675b5c87e1cafd420b9c34c1eaef7b36c010  pyodide/pyodide-lock.json
1f256ecad192880510e84ad60474eab7589218784b9a50bc7ceee34c2b91f1d5  pyodide/LICENSE
26af014f7b1af308ec120b791cff76657bb9c3383633b52033e6edf9e5e4cdb5  protomaps-leaflet/protomaps-leaflet.js
a2ada548aa25012e833b71364a402d6924f2afcf5f8f146e2989a377290ab3ad  protomaps-leaflet/LICENSE
```


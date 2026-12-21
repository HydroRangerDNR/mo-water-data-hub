# Pyodide 314.0.8 (core only)

**What it is:** Pyodide is the Python language, compiled so it runs inside a
web browser. The site's analysis steps are plain Python and run this way, on
the visitor's own computer, so the site needs no application server.

**Why it is kept here:** every file the site uses comes from the site itself,
not from an outside code-hosting website, so the site also works on networks
that block those websites.

**What is included:** only the core needed to run Python and its standard
library (about 13.5 MB). No add-on packages are included or needed.

| File | What it is |
|---|---|
| `pyodide.js` | Starts Python in the page (the loader) |
| `pyodide.asm.mjs` | Connects the browser to the Python program |
| `pyodide.asm.wasm` | The Python program itself, compiled for browsers |
| `python_stdlib.zip` | Python's standard library |
| `pyodide-lock.json` | Pyodide's list of its own files and versions |
| `LICENSE` | Pyodide's license (Mozilla Public License 2.0) |

**Source:** the official npm package `pyodide`, version 314.0.8
(https://registry.npmjs.org/pyodide/-/pyodide-314.0.8.tgz, integrity checked).
The same files, byte for byte, are in the official release
`pyodide-core-314.0.8.tar.bz2` at https://github.com/pyodide/pyodide/releases/tag/314.0.8.
`LICENSE` is from the project's repository at tag 314.0.8.
The files are unchanged.

**SHA-256 fingerprints** (to confirm a file is unchanged, compare with the
output of `sha256sum` on Linux or `Get-FileHash` on Windows):

```
d4e1e0f06c29162eadf0c3f323c746884242b257d1faa94760442a4ac929e9a1  pyodide.js
22514b8be6980e28a02c8b1d6387ce8dfe666fc4edf8d547cff5dce29ff4d972  pyodide.asm.mjs
e14d49ceca9b4a0e274ea918f3a898de2d3880b6e5573a6cfe1a2267ecc70329  pyodide.asm.wasm
2bd3394a145bfbbe5bbc9d9d6ab9136abbb986c6fef6c142b3a2962227aa5c28  python_stdlib.zip
5dc2fc119108bc148c7457dc86e7675b5c87e1cafd420b9c34c1eaef7b36c010  pyodide-lock.json
1f256ecad192880510e84ad60474eab7589218784b9a50bc7ceee34c2b91f1d5  LICENSE
```

**How the site should start it:** load `pyodide.js`, then call `loadPyodide`
with this folder as both `indexURL` and `packageBaseUrl`. Setting
`packageBaseUrl` makes sure Pyodide never looks for add-ons on an outside

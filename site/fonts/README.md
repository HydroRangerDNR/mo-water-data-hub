# Fonts kept on this site

The site uses two font families. Copies are kept here, in `site/fonts/`, so
every file the site uses comes from the site itself and not from an outside
website (the page's security policy allows fonts only from this site:
`font-src 'self'`). `css/style.css` loads them (its section "1. Fonts") and
says which text uses which font; `DESIGN.md` explains why.

Both are released under the SIL Open Font License 1.1, which allows using,
copying and sharing them with a website. The license texts are in this
folder: `OFL-Archivo.txt` and `OFL-SourceSerif4.txt`.

| Family | Styles | License | Files | Source |
|---|---|---|---|---|
| Archivo (Omnibus-Type) | Upright and italic; one "variable" file each holds weights 100 to 900 and widths 62% to 125% | SIL OFL 1.1 (`OFL-Archivo.txt`) | `archivo-latin.woff2`, `archivo-latin-ext.woff2`, `archivo-italic-latin.woff2`, `archivo-italic-latin-ext.woff2` | Google Fonts, Archivo version 25 (fonts.gstatic.com/s/archivo/v25/), project https://github.com/Omnibus-Type/Archivo |
| Source Serif 4 (Adobe) | Italic only; one variable file holds weights 200 to 900 and optical sizes 8 to 60 | SIL OFL 1.1 (`OFL-SourceSerif4.txt`) | `source-serif-4-italic-latin.woff2`, `source-serif-4-italic-latin-ext.woff2` | Google Fonts, Source Serif 4 version 15 (fonts.gstatic.com/s/sourceserif4/v15/), project https://github.com/adobe-fonts/source-serif |

Each family is split in two files: basic Latin ("latin"), and accented
Latin ("latin-ext"), which a browser downloads only when a page shows
letters from it.

The license files come from the Google Fonts repository
(https://github.com/google/fonts, `ofl/archivo/OFL.txt` and
`ofl/sourceserif4/OFL.txt`).

**When to update this list:** whenever a font file here is added, replaced
or removed. Then also update `site/vendor/README.md`, which keeps the
fingerprints, and refresh the bill of materials with
`bash .github/scripts/make_sbom.sh`.

SHA-256 fingerprints (paths are inside `site/fonts/`):

```
e3a28eade21a900c7155a247757f4b2834c07bb7ef07ad7efa55cebaac1e8f5e  archivo-latin.woff2
5717f37059660ca5c899bad6c48ee22c3ac55cb3c484055241689d0f905a1a86  archivo-latin-ext.woff2
d63de74ee5ad92cd506c8dd0f795e84bd084aea8eef90173b5d2464096c5fa4a  archivo-italic-latin.woff2
745260b77ac6f20bea3b92bbba59c3ac7e71324387cfbde076f8901e56b8fd9e  archivo-italic-latin-ext.woff2
96e6393209728ab93c334ae739af8a040cd2006c82e8614d6465a8084db88f89  source-serif-4-italic-latin.woff2
2078240cee94e627d0e180d56d74a11b2a1d387bbd61a9b7269f0a43df756896  source-serif-4-italic-latin-ext.woff2
108b4e57c9c796d3d38d0428ca7ee39de47ad93187302718d9b2d8864b9b716b  OFL-Archivo.txt
5f94c3fd3a23131a417ab5a0c8452de57e70c3cfb9f604d88241f7065ebf9fd9  OFL-SourceSerif4.txt
```

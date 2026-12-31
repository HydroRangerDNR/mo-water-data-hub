# Where the background map comes from

Built December 29, 2026. Everything here is a plain file; the map asks no outside address for anything.

| Part | Files | Source and date | License |
|---|---|---|---|
| Map software | `vendor/maplibre/` | MapLibre GL JS 5.24.2 (npm, published December 14, 2026), the build with a separate worker file. Only the source-map comment was removed. | BSD 3-Clause, `vendor/maplibre/LICENSE.txt` |
| Hill shading | `relief/{z}/{x}/{y}.webp` | Terrarium elevation tiles, zoom 11, from the public Terrain Tiles set on AWS (Mapzen; United States data courtesy of the U.S. Geological Survey, 3DEP). Downloaded December 29, 2026. | Credit Mapzen and USGS |
| Ground elevation | `relief/ground_ft.bin` | Same elevation tiles, averaged to the standard grid (320 rows south to north, 448 columns west to east, 32-bit little-endian, feet). | Same |
| Lakes, rivers, roads, hamlets | `tiles/{z}/{x}/{y}.mvt` | OpenStreetMap, Protomaps daily build of December 29, 2026 (map data as of 2026-12-29 04:00 UTC). | Open Database License; the credit "© OpenStreetMap contributors" must stay on the map |
| Small streams | layer `creeks` in the zoom 11 tiles | U.S. Geological Survey National Hydrography Dataset, 1:100,000, stream order 2 and larger, downloaded December 29, 2026. | Public domain |
| Big rivers | `overlays/rivers.geojson`, `river_names.geojson` | U.S. Geological Survey National Hydrography Dataset, stream order 5 and larger, retrieved December 22, 2026 for the Water Data Hub. | Public domain |
| State and county lines and names | `overlays/state.geojson`, `outside.geojson`, `county_lines.geojson`, `county_names.geojson` | U.S. Census Bureau TIGERweb, boundaries as of January 1, 2026, retrieved December 22, 2026 for the Water Data Hub. | Public domain |
| Towns | `overlays/towns.geojson` | OpenStreetMap, same build. Population is the number tagged in OpenStreetMap and only decides which names show first. | Open Database License |
| Lettering | `glyphs/` | Public Sans and Newsreader Italic (Google Fonts repository), drawn into map glyph files, Latin letters and punctuation only. | SIL Open Font License 1.1, `glyphs/PublicSans-OFL.txt`, `glyphs/Newsreader-OFL.txt` |

## What was made here

- **Hill shading** is a drawing aid, not data. Light comes from five directions, mostly the northwest, over three sizes of landform. Slopes are
  made much steeper than they are, and gentle country more than rugged country, so do not read steepness from it. Gray 128 is flat ground.
  The palette colors it: the tiles are read as numbers and `relief-shadow` and `relief-light` set the colors.
- **Six faulty spots** in the elevation tiles (impossible heights) were filled from the ground around them.
- **Zoom 11 map tiles** also carry detail from zooms 12 and 13, so the map stays sharp when zoomed in with few files.
- **Small streams** within about 130 meters of a river already drawn are left out, so no stream is drawn twice. Named creeks that
  only OpenStreetMap has were added where no USGS line runs. Unnamed headwater streams are left out on purpose.
- **River names** sit on smoothed stretches picked for calm bends; the stretches are for lettering only.
- "Saint" is shortened to "St." in town and stream names.
- **Gap in the USGS streams:** three download boxes did not answer (latitude 39.81 to 40.31, longitude -94.83 to -93.65; and the far northwest
  corner above latitude 40.31, west of -95.41). There the small streams are OpenStreetMap's, which are less complete.

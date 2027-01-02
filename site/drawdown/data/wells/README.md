# Well records near a site (`data/wells/`)

The neighbor wells that Drawdown and the Drawdown section of the Site survey map, list and compare. One file per quarter-degree
square (`<row>_<col>.json`, row = floor((lat - 35.75) * 4), col = floor((lon + 96) * 4)), one list per column.
`index.json` names the kinds, sources, location marks and columns, and counts the records.

## What is published, and what is not

- **Public water supply wells** (id `PW...`, from the Missouri DNR public drinking water wells) keep their DNR well
  number, their place and their system name and well number, as DNR already publishes them (DEC-70).
- **Observation wells** (kind `observation`, from Missouri DNR and USGS) keep their public site number, place and name.
- **Every other record** (home, high-yield, shared home and other wells, the certified-well copies of public supply
  wells, and other states' records) has:
  - no record id from its source. The Missouri DNR state reference number of a certified well is the key to its owner's
    name and address in DNR's well service, so it is never published. The id is an opaque number for one file only,
    `w<row>_<col>_<n>`, where n counts that file's unkeyed records from 1. It cannot be traced back to a record.
  - its latitude and longitude rounded to 3 decimals (about 100 m), the hub's own rule
    (`pipeline/sources/water_wells.py`, `COORDINATE_DECIMALS = 3`). Where rounding would carry a point across the
    square's edge, it is set 0.001 back inside, so each well stays in its square.
  - one place across the site. The hub's own well layer (`site/data/water_wells/`) shows the same Missouri certified
    home, high-yield and multi-family wells with the same kind, depth, water level, yield and year, rounded once from
    DNR's full place. These squares were cut from a copy already rounded to 4 decimals, so rounding again could land
    0.001 away from the hub's place, and the two places side by side would pin the well to a band about 5 m wide. So
    when a record matches hub records that all sit at one place (equal measurements, within 0.0011 degrees on both
    axes), it takes the hub's place as it is, with no edge nudge. So 993 records sit exactly on their square's north or
    east edge line, which the square rule gives to the next square; none is farther out.
  - no name, owner, address or other record field.
- Each record keeps what the engine needs: kind, depth, depth to water, yield, casing, year, source, location mark and
  aquifer unit.
- Records are in order by what is published (place, then the measurements), so a file's order says nothing about the
  hidden ids or the dropped decimals.

## How the files are made

The squares are cut from the public sources listed in `index.json`. Then `tools/make_public_wells.py` makes them safe to
publish, as above. Run it after anything that rewrites these files:

```
python3 site/drawdown/tools/make_public_wells.py           rewrite data/wells/ in place
python3 site/drawdown/tools/make_public_wells.py --check   change nothing; exit 1 if a file would change
```

Running it again on its own output changes nothing. It needs the hub's well layer (`site/data/water_wells/`) and stops
if it is missing. The privacy check (`bash scripts/check_all.sh --only privacy`) fails if a well square or another JSON
file under `site/` or `docs/` holds a private well's state reference number or a private well's place with more than 3
decimals, if any text file there holds a reference number, or if a private record in a square gives a different place
from the hub layer's for the same well. It runs the square and reference-number looks on the versions in commits not
yet pushed too, because a push publishes every commit on the branch.

When a data refresh changes the hub's well layer, a record can come to match a hub well it did not match before.
The check then fails and the publish waits; rerun `tools/make_public_wells.py`, bump `ENGINE_VERSION` and rerecord the
golden cases (`node tools/rolla.mjs --record`), the sweep and the hindcast.

Distances from a site to a private well, and every drought and site-test number that uses them, are measured to the
rounded place. Rounding moves a well by 38 m at the median and by up to about 70 m, or up to about 110 m for the few
set back inside their square (engine version 2026.12.31.4 and later). From engine version 2026.12.31.5, the wells that
take the hub layer's place moved by 0.001 degree or less from the 2026.12.31.4 places.

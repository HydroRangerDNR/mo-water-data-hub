# data/pumping: wells near a site with a public pumping rate

The DNR county workbook (Start Here, step 3) says: "Add results for every nearby pumping well." To add a well, the
tool needs what it actually pumps on an average day. This folder holds every well at a known place for which a public
source gives that number. `engine/nearby-pumping.js` reads it; `tools/make_pumping.py` builds it.

A driller's tested yield (`yield_gpm` in `data/wells`), a pump's capacity or a system's supply capacity is what a well
or system can do, not what it does. None of them is ever used as a pumping rate.

## Rebuild

```
python3 tools/make_pumping.py <download folder>
```

Run from anywhere. It needs Python 3.9 or newer (standard library only) and `pdftotext` (poppler-utils). It fetches
the census PDF and the DNR wells map into the download folder once, reads the hub's own EIA copy in
`site/data/power_plants.geojson`, and rewrites this folder. For a new census edition, change `CENSUS_EDITION` and
`CENSUS_URL` at the top of the tool.

## Files

- `index.json`: sources with links, the rules, counts, the squares that hold wells, and every system or plant left
  out with the reason.
- `<row>_<col>.json`: a list of wells in one quarter-degree square, the same squares as `data/wells`
  (row = floor((lat - 35.75) * 4), col = floor((lon + 96) * 4); a square south of 35.75 degrees has a negative row).
  Each well: `id` (the same `PW` number as in `data/wells`, or `EIA` and the plant number), `label`, `lat`, `lon`,
  `gpm` (average gallons per minute), `period`, `source` (number into the sources list), `system` (public water system
  ID), `wells_sharing`, `aquifer`, `unit`, `depth_ft`, `casing_ft`, `placed`; `why` when `gpm` is null; `shares` when
  one well is listed under two systems.

No owner names, addresses or local names are saved. Labels are the public water system's name and well number, as
`data/wells` shows them, or the plant's public EIA name.

## How the rates are set

1. **Community water systems.** Own groundwater = average daily consumption x (percent groundwater + percent
   groundwater under the influence of surface water) / 100. Bought water is left out, because the seller pumps it at
   the seller's wells. The amount is spread evenly over the system's active wells on the DNR wells map. Emergency
   wells are left out. Which well pumps how much is not public, so the even split is an assumption. It matters most
   close to a system's wells; far from them only the system's total counts.
2. **A system is left out** when the census gives no average (or 0.0000), when its own groundwater use is more than
   its own supply capacity (an average cannot exceed what the system can supply, so this points to an entry error),
   when its average equals its supply capacity exactly (it may be the capacity copied), or when it has no active well
   on the map. Its wells are still listed, with `gpm` null and the reason in `why`, so a site near them can say that
   pumping wells are there with no usable rate. They are never counted as pumping zero.
3. **EIA plants** count only when the reported cooling water source names wells or an aquifer and nothing else, so
   the whole withdrawal is groundwater. EIA gives the plant's place, not the wells', so the withdrawal is placed at
   the plant.

## Outcome of the build on 2026-12-30

| What | Count |
|---|---|
| Community water systems in the 2026 census | 1,427 |
| With no own groundwater (surface water or bought water only) | 367 |
| With own groundwater | 1,060 |
| Used | 883 |
| Left out: no average in the census | 130 |
| Left out: own groundwater use above its supply capacity | 34 |
| Left out: average equals the supply capacity | 7 |
| Left out: no active well on the DNR wells map | 6 |
| Public water system wells with a rate | 1,988 |
| Public water system wells listed with no usable rate (`gpm` null) | 277 |
| Wells listed under two systems (amounts added into one record) | 1 |
| EIA plants whose only named source is wells or an aquifer (2 in Missouri, 1 in Arkansas, 1 in Tennessee) | 4 |
| Of those, written (the Tennessee plant is south of the app's squares, 35.75 degrees north) | 3 |
| EIA plants left out (wells named together with a river, a city supply or treated wastewater) | 3 |

Total: 2,268 wells in 228 squares, about 1.3 MB.

## Every source checked

| Source | What it gives | Outcome |
|---|---|---|
| [Census of Missouri Public Water Systems, 2026 edition](https://dnr.mo.gov/water/what-were-doing/reports/census-public-systems) (Missouri DNR, [PDF](https://dnr.mo.gov/sites/dnr/files/vfc/2026/03/main/2026%20CENSUS.pdf)) | For each community water system: supply capacity, average daily consumption (million gallons a day), population served, and the shares of surface water, groundwater and bought water. System totals, not single wells. The census does not say which months the average covers. Noncommunity systems (schools, businesses, campgrounds) have no average. | **Used** for the rates. Downloaded. |
| [Missouri DNR public drinking water wells map](https://gis.dnr.mo.gov/host/rest/services/water/PubDrinkingWaterWells_SWA/MapServer/0) | 4,140 active and emergency wells with system ID, well number, status, aquifer, depth and casing. Its `YIELD` ("Max Volume of Water Produced") and `PUMPCAPACI` ("Max Pumping Rate") are capacities. | **Used** for well places, status and aquifer. Capacities not used. Downloaded. |
| Other Missouri DNR drinking water map layers ([PubDrinkingWater_SDWIS](https://gis.dnr.mo.gov/host/rest/services/water/PubDrinkingWater_SDWIS/MapServer), [PubDrinkingWaterSystems](https://gis.dnr.mo.gov/host/rest/services/water/PubDrinkingWaterSystems/MapServer), [PubDrinkingWaterSystems_SWA](https://gis.dnr.mo.gov/host/rest/services/water/PubDrinkingWaterSystems_SWA/MapServer)) | Wells, intakes, plants, pumps and tanks with yield, pump capacity, storage capacity and population. No pumped amounts. | Not used. Field lists checked. |
| [U.S. Energy Information Administration thermoelectric cooling water data](https://www.eia.gov/electricity/data/water/), through the hub's copy `site/data/power_plants.geojson` (retrieved 2026-12-21) | Average daily cooling water withdrawal for each plant (2024) and the name of its water source. | **Used** for the plants whose only named source is wells or an aquifer (4 found, 3 inside the app's squares). eia.gov answered HTTP 403 from the build machine, so the hub's nightly copy was read instead. |
| [Missouri DNR Major Water Users](https://dnr.mo.gov/water/business-industry-other-entities/reporting/major-water-users) (§§ 256.400 to 256.433 RSMo) | Anyone able to withdraw 100,000 gallons a day registers and reports yearly. § 256.410 asks for the place of each well and "the amount in gallons of water withdrawn or diverted on an average day of operation". | **Not public at the site level.** Searched: the program page, its FAQ (PUB2337), the [Major Water Use Information System](https://apps5.mo.gov/MWU/) (a sign-in system "for authorized use only"), and the water and geology folders of the Missouri DNR map services (no water use layer). The DNR county workbook's Data Sources sheet (D06) says to "request the current extract internally". This is the source that would cover other large users. |
| USGS water use data for Missouri (county compilations) | Totals by county and by kind of use. | Not usable: county totals cannot be placed at wells. waterdata.usgs.gov answered HTTP 403 from the build machine. |
| [USGS public supply water use reanalysis, 2000 to 2020](https://www.usgs.gov/data/public-supply-water-use-reanalysis-2000-2020-period-huc12-month-and-year-conterminous-united) | Model estimates of public supply withdrawals by month, for 12-digit watersheds and water service areas. | Not used: model estimates for areas, not reported amounts at wells. Found by web search; not downloaded. |
| EPA Safe Drinking Water Information System (the hub's `site/data/pws_by_county.json`) and EPA community water system service areas (the hub's `site/data/service_areas.geojson`) | System counts, population served, service area outlines. | Not used: no pumped amounts. |
| Driller-tested yield in `data/wells` (`yield_gpm`) | What a well gave in the driller's test. | Never used as a rate: it is a capacity. |

## What is not covered

Wells of homes, farms, businesses and industry, noncommunity water systems, and water systems in other states have
no public pumping rate here, so their pumping is not added. The method notes say so on every result.

## Limits

- The census average is the system's reported average daily consumption. For a system that sells water, the census
  does not say whether the water sold is in that number.
- The even split over active wells is an assumption, labeled as one.
- EIA plant wells are placed at the plant.
- Each nearby well is taken as pumping its average for the same number of days as the new well, the way the
  workbook's calculator adds wells. Wells that have pumped for years have already lowered the water near them, so
  part of their effect is already in measured water levels.

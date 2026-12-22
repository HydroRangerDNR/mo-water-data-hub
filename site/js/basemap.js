/*
  Background map ("basemap") for the Missouri Water Data Hub.

  What it does:
    Draws the land, lakes, wide rivers, highways, state lines and town
    names under the site's own data. The style is the site's own (see
    "The look" below): calm, pale land so the data stand out, clear blue
    water, and quiet gray roads, so visitors can still tell where they are.

  Where the background map comes from:
    OpenStreetMap, a free map of the world made by volunteers. Protomaps
    publishes it as one large file each day. While the site is being
    published, .github/scripts/build_basemap.sh cuts out the Missouri part
    and saves it on this site as basemap/missouri.pmtiles. The map is drawn
    in the visitor's browser by the protomaps-leaflet library
    (vendor/protomaps-leaflet/). Nothing is loaded from any other website,
    so it also works on networks that block outside sites.

  If the background map is missing:
    The site keeps working. The map shows the data layers on a plain
    background, with no error messages to the visitor. This happens, for
    example, when previewing the site on a computer before the basemap
    file has been built.

  How to use it (after Leaflet and protomaps-leaflet are loaded):
    addBasemap(map);
    addBasemap(map, { labelsAbove: true });  // town and lake names drawn
                                             // above the data symbols
*/
"use strict";

// Where the basemap file is, relative to the web page. A relative address
// keeps the site working wherever it is hosted.
const BASEMAP_URL = "basemap/missouri.pmtiles";

// The most detailed zoom level stored in the file. It must match --maxzoom
// in .github/scripts/build_basemap.sh. When a visitor zooms in further,
// the map enlarges this level instead of asking for detail that is not there.
const BASEMAP_MAX_DATA_ZOOM = 13;

// The area the file covers: Missouri plus a margin into neighboring states.
// It must match the area (bbox) in .github/scripts/build_basemap.sh.
// Order here is [[south, west], [north, east]], as Leaflet expects.
const BASEMAP_AREA = [[35.5, -96.3], [41.1, -88.6]];

// Credit line shown in the corner of the map. OpenStreetMap's license
// requires this credit and a link to its copyright page.
const BASEMAP_CREDIT =
  '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>, ' +
  '<a href="https://protomaps.com">Protomaps</a>';

/*
  The look. Every color the background map uses, by its job. DESIGN.md
  ("Map styling") lists the same values. The land is a pale limestone
  gray, a little greener where the map file marks forest (the Ozarks show
  as a soft green field, the farmland to the north stays pale), so the
  state reads as a real place without competing with the data. Water is
  the only saturated color in the background, so lakes and the big rivers
  stand out. Roads are white with a faint edge, like on a printed state
  map, and disappear into the land at a glance.
*/
const BASEMAP_COLORS = {
  background: "#E4E8EC", // outside the area the file covers
  land: "#F0EFE9",
  forest: "#E2E9DA",
  grass: "#ECEFE3",
  farmland: "#F3F2EC",
  urban: "#E7E6E1",
  park: "#E1E9D9",
  water: "#B9D7EE",
  shore: "#8DBBDF",       // thin edge around lakes and wide rivers
  waterLine: "#7DB1DC",   // narrow rivers and streams, when zoomed in
  roadEdge: "#D6D8D2",
  road: "#FFFFFF",
  minorRoad: "#FAF9F6",
  rail: "#D4D2CC",
  building: "#E3E1DB",
  stateLine: "#9BA6B3",
  townText: "#2E3A49",    // 10 to 1 on the land color
  townHalo: "#F6F5F1",
  stateText: "#7D8896",   // neighboring state names, faint on purpose (large letters)
  waterText: "#1D5A8E",   // lake names (6.3 to 1 on the land color)
};

// Fonts for place names: the site's own fonts (css/style.css), so the map
// and the page read as one design. The map draws its names as pictures,
// so it waits for these fonts before drawing (see addBasemap).
const BASEMAP_FONTS = {
  town: (size, weight = 600) => `${weight} ${size}px Archivo, "Archivo Fallback", Arial, sans-serif`,
  water: (size) => `italic 500 ${size}px "Source Serif 4", "Source Serif Fallback", Georgia, serif`,
};

/*
  Painting rules: what to draw, in order from the bottom up. Each rule
  names a layer of the map file ("earth", "water", "roads", ...), which
  features it applies to, and how to draw them. protomapsL's
  PolygonSymbolizer fills areas, LineSymbolizer draws lines.
*/
function basemapPaintRules() {
  const P = protomapsL;
  const C = BASEMAP_COLORS;
  const kind = (feature) => feature.props.kind;
  // A line width that grows with the zoom level (zoom, pixels) pairs.
  const grow = (stops) => P.exp(1.6, stops);
  const LANDCOVER = { forest: C.forest, grassland: C.grass, scrub: C.grass, farmland: C.farmland, urban_area: C.urban, barren: C.land };
  const PARKS = ["wood", "forest", "park", "nature_reserve", "national_park", "protected_area", "grass", "meadow"];
  const URBAN = ["residential", "commercial", "industrial", "retail", "railway", "military"];

  return [
    { dataLayer: "earth", symbolizer: new P.PolygonSymbolizer({ fill: C.land }) },
    // Land cover (only in the less detailed levels, 7 and below): the
    // Ozarks' forest and the northern farmland, as soft tints.
    {
      dataLayer: "landcover",
      symbolizer: new P.PolygonSymbolizer({ fill: (z, f) => LANDCOVER[kind(f)] || C.land }),
      filter: (z, f) => Boolean(LANDCOVER[kind(f)]),
    },
    // Land use in the detailed levels: woods and parks, towns.
    { dataLayer: "landuse", symbolizer: new P.PolygonSymbolizer({ fill: C.park }), filter: (z, f) => PARKS.includes(kind(f)) },
    { dataLayer: "landuse", symbolizer: new P.PolygonSymbolizer({ fill: C.urban }), filter: (z, f) => URBAN.includes(kind(f)) },
    // Lakes and wide rivers, with a thin darker shore line.
    { dataLayer: "water", symbolizer: new P.PolygonSymbolizer({ fill: C.water }), filter: (z, f) => f.geomType === 3 },
    {
      dataLayer: "water", minzoom: 6,
      symbolizer: new P.LineSymbolizer({ color: C.shore, width: grow([[6, 0.4], [12, 1]]) }),
      filter: (z, f) => f.geomType === 3,
    },
    // Narrow rivers and streams drawn as lines, only when zoomed in (the
    // statewide map draws its own rivers from data/rivers.geojson).
    {
      dataLayer: "water", minzoom: 9,
      symbolizer: new P.LineSymbolizer({ color: C.waterLine, width: grow([[9, 0.6], [13, 1.6]]) }),
      filter: (z, f) => f.geomType === 2 && ["river", "canal"].includes(kind(f)),
    },
    {
      dataLayer: "water", minzoom: 12,
      symbolizer: new P.LineSymbolizer({ color: C.waterLine, width: 0.6 }),
      filter: (z, f) => f.geomType === 2 && kind(f) === "stream",
    },
    // Buildings, faint, only when zoomed far in.
    { dataLayer: "buildings", minzoom: 13, symbolizer: new P.PolygonSymbolizer({ fill: C.building, opacity: 0.8 }) },
    // State lines: thin and gray, under the roads. (Missouri's own line is
    // drawn on top by the Overview from data/missouri_outline.geojson.)
    {
      dataLayer: "boundaries",
      symbolizer: new P.LineSymbolizer({ color: C.stateLine, width: grow([[4, 0.6], [10, 1.4]]), dash: [4, 2], dashColor: C.stateLine, dashWidth: 0.9 }),
      filter: (z, f) => f.props.kind === "region",
    },
    // Railways, at town scale only.
    { dataLayer: "roads", minzoom: 11, symbolizer: new P.LineSymbolizer({ color: C.rail, width: 0.8, dash: [3, 3], dashColor: C.rail, dashWidth: 0.8 }), filter: (z, f) => kind(f) === "rail" },
    // Roads: a faint edge, then the white road on top.
    { dataLayer: "roads", minzoom: 12, symbolizer: new P.LineSymbolizer({ color: C.roadEdge, width: grow([[12, 2], [15, 7]]) }), filter: (z, f) => ["minor_road"].includes(kind(f)) },
    { dataLayer: "roads", minzoom: 12, symbolizer: new P.LineSymbolizer({ color: C.minorRoad, width: grow([[12, 1], [15, 5.5]]) }), filter: (z, f) => ["minor_road"].includes(kind(f)) },
    { dataLayer: "roads", minzoom: 8, symbolizer: new P.LineSymbolizer({ color: C.roadEdge, width: grow([[8, 1.4], [14, 6]]) }), filter: (z, f) => kind(f) === "major_road" },
    { dataLayer: "roads", minzoom: 8, symbolizer: new P.LineSymbolizer({ color: C.road, width: grow([[8, 0.6], [14, 4.5]]) }), filter: (z, f) => kind(f) === "major_road" },
    { dataLayer: "roads", symbolizer: new P.LineSymbolizer({ color: C.roadEdge, width: grow([[5, 1.2], [8, 2.2], [14, 8]]) }), filter: (z, f) => kind(f) === "highway" },
    { dataLayer: "roads", symbolizer: new P.LineSymbolizer({ color: C.road, width: grow([[5, 0.5], [8, 1.1], [14, 6]]) }), filter: (z, f) => kind(f) === "highway" },
  ];
}

/*
  Label rules: which names to write. Towns get a dot and their name until
  the map is zoomed in, then the name alone. Lake names are set in the
  site's serif italic, the way printed maps set water. Neighboring states'
  names are spaced capitals in a faint gray; "Missouri" itself is left
  off, since the whole map is about it.
*/
function basemapLabelRules() {
  const P = protomapsL;
  const C = BASEMAP_COLORS;
  const F = BASEMAP_FONTS;
  const names = ["name:en", "name"];
  // Bigger towns (those the map file shows from early zoom levels) get
  // heavier, larger names.
  const townSize = (f) => (f && f.props.min_zoom && f.props.min_zoom <= 5 ? 14 : 12.5);
  const townWeight = (f) => (f && f.props.min_zoom && f.props.min_zoom <= 6 ? 650 : 500);
  return [
    {
      dataLayer: "places",
      symbolizer: new P.CenteredTextSymbolizer({
        labelProps: names, fill: C.stateText, stroke: C.townHalo, width: 2, letterSpacing: 3,
        font: F.town(13, 600), textTransform: "uppercase",
      }),
      filter: (z, f) => f.props.kind === "region" && f.props.name !== "Missouri",
    },
    {
      dataLayer: "water",
      symbolizer: new P.CenteredTextSymbolizer({
        labelProps: names, fill: C.waterText, stroke: C.townHalo, width: 2.5, lineHeight: 1.3,
        font: (z) => F.water(z < 9 ? 13 : 14),
      }),
      filter: (z, f) => f.geomType === 1 && ["lake", "water", "reservoir"].includes(f.props.kind),
    },
    {
      dataLayer: "places", maxzoom: 8,
      symbolizer: new P.GroupSymbolizer([
        new P.CircleSymbolizer({ radius: 2.2, fill: C.townText, stroke: C.townHalo, width: 1.5 }),
        new P.OffsetTextSymbolizer({
          labelProps: names, fill: C.townText, stroke: C.townHalo, width: 2.5, offsetX: 6, offsetY: 4.5,
          font: (z, f) => F.town(townSize(f), townWeight(f)),
        }),
      ]),
      sort: (a, b) => (a.min_zoom || 99) - (b.min_zoom || 99),
      filter: (z, f) => f.props.kind === "locality",
    },
    {
      dataLayer: "places", minzoom: 9,
      symbolizer: new P.CenteredTextSymbolizer({
        labelProps: names, fill: C.townText, stroke: C.townHalo, width: 2.5,
        font: (z, f) => F.town(townSize(f) + 1, townWeight(f)),
      }),
      sort: (a, b) => (a.min_zoom || 99) - (b.min_zoom || 99),
      filter: (z, f) => f.props.kind === "locality",
    },
    {
      dataLayer: "roads", minzoom: 12,
      symbolizer: new P.LineLabelSymbolizer({ labelProps: names, fill: "#5F6B7A", stroke: C.road, width: 2.5, font: F.town(12, 500) }),
      filter: (z, f) => ["highway", "major_road"].includes(f.props.kind),
    },
  ];
}

/*
  Check that the basemap file is on the site and that the web server can
  send pieces of it. The file is large, so the browser asks for only the
  pieces it needs for the area on screen ("range requests"). This asks for
  the first 7 bytes, which in a real basemap file spell "PMTiles".
  Returns true or false; never shows an error to the visitor.
*/
async function basemapFileIsReady() {
  try {
    const response = await fetch(BASEMAP_URL, { headers: { Range: "bytes=0-6" } });

    // 206 means "here is the piece you asked for". Anything else means the
    // file is missing (404) or the server sent the whole file instead (200),
    // which this kind of map cannot use. Stop any download right away.
    if (response.status !== 206) {
      if (response.body) response.body.cancel();
      console.info(`Basemap not shown: ${BASEMAP_URL} answered with status ${response.status}.`);
      return false;
    }

    const firstBytes = new TextDecoder().decode(await response.arrayBuffer());
    if (firstBytes !== "PMTiles") {
      console.info(`Basemap not shown: ${BASEMAP_URL} is not a PMTiles file.`);
      return false;
    }
    return true;
  } catch (error) {
    // For example, the visitor is offline.
    console.info(`Basemap not shown: ${error.message}`);
    return false;
  }
}

/*
  Wait (at most 3 seconds) for the fonts the map writes its names in.
  Without this, the first names could be drawn in a stand-in font and
  stay that way. A slow or failed font download only means the stand-in
  is used; it never stops the map.
*/
function basemapFontsReady() {
  if (!document.fonts || typeof document.fonts.load !== "function") return Promise.resolve();
  const wanted = Promise.all([
    document.fonts.load(BASEMAP_FONTS.town(13, 600)),
    document.fonts.load(BASEMAP_FONTS.water(13)),
  ]).catch(() => null);
  const timeout = new Promise((resolve) => setTimeout(resolve, 3000));
  return Promise.race([wanted, timeout]);
}

// The map "pane" (drawing level) for names drawn above the data, when
// addBasemap is asked for labelsAbove. Leaflet draws data symbols at level
// 600 and popups at 700; the names go between them, and let clicks pass
// through to the symbols underneath.
const BASEMAP_LABEL_PANE = "basemap-labels";
const BASEMAP_LABEL_PANE_LEVEL = 620;

/*
  Add the background map to a Leaflet map.
  options.labelsAbove: draw the place and lake names in a second, see-
    through layer above the data symbols, so a crowd of symbols (for
    example around St. Louis) never hides a city's name. Without it, the
    names are part of the background, under everything.
  Returns (as a promise) the basemap layer, or null if it could not be added.
  It never throws an error, so a missing basemap cannot stop the rest of
  the page from working.
*/
async function addBasemap(map, options = {}) {
  // The drawing library must be on the page (see the script tags).
  if (typeof protomapsL === "undefined") {
    console.info("Basemap not shown: the protomaps-leaflet library is not loaded.");
    return null;
  }

  const [ready] = await Promise.all([basemapFileIsReady(), basemapFontsReady()]);
  if (!ready) return null;

  try {
    const basemap = protomapsL.leafletLayer({
      url: BASEMAP_URL,
      paintRules: basemapPaintRules(),
      labelRules: options.labelsAbove ? [] : basemapLabelRules(),
      backgroundColor: BASEMAP_COLORS.background,
      maxDataZoom: BASEMAP_MAX_DATA_ZOOM,
      bounds: BASEMAP_AREA, // Do not draw outside the area the file covers.
      attribution: BASEMAP_CREDIT,
    });
    basemap.addTo(map);

    // Keep the basemap underneath every data layer.
    basemap.bringToBack();

    if (options.labelsAbove) {
      // The names alone, on a see-through layer above the symbols. The
      // pane ignores the pointer, so symbols under a name stay clickable.
      const pane = map.getPane(BASEMAP_LABEL_PANE) || map.createPane(BASEMAP_LABEL_PANE);
      pane.style.zIndex = String(BASEMAP_LABEL_PANE_LEVEL);
      pane.style.pointerEvents = "none";
      protomapsL.leafletLayer({
        url: BASEMAP_URL,
        pane: BASEMAP_LABEL_PANE,
        paintRules: [],
        labelRules: basemapLabelRules(),
        maxDataZoom: BASEMAP_MAX_DATA_ZOOM,
        bounds: BASEMAP_AREA,
        attribution: "", // the credit is already on the map once
      }).addTo(map);
    }
    return basemap;
  } catch (error) {
    console.info(`Basemap not shown: ${error.message}`);
    return null;
  }
}

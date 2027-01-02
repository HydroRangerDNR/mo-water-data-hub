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
  Either way the names are drawn on their own see-through layer, laid out
  the way the atlas's plates letter their maps (only Missouri's towns at
  the statewide scale, no name cut by the frame or under the plate's own
  lettering), and the eight neighboring states are named in spaced
  capitals (see "Label rules" and basemapStateNames below).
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
// requires this credit and a link to its copyright page. Kept short, in the
// words Protomaps gives for its maps, so it covers no lake's name on a small
// laptop; the About page names the contributors.
const BASEMAP_CREDIT =
  '<a href="https://protomaps.com">Protomaps</a> ' +
  '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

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
  outsideText: "#5E6977", // town names across the state line, at city scale (4.6 to 1 on the veil, 4.8 on the land)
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
  Label rules: which names to write, as the approved atlas plates letter
  their maps (V2). At the statewide scale only Missouri's towns are named:
  the neighboring states sit under the plate's pale veil, named in spaced
  capitals by the plate itself (basemapStateNames, below), not by their
  towns. From zoom 9 in (a city and its suburbs), towns across the state
  line are named too, in the veil's faded gray, because a visitor looking
  at St. Louis or Kansas City needs both sides of the river. Lake names
  are set in the site's serif italic, the way printed maps set water.

  Every name also passes the atlas's test (atlasLabel, below): it is drawn
  only where its whole box lies inside the map's frame and clear of the
  plate's own lettering (names and readings, callouts, the scale bar, the
  north arrow, the credit and the zoom buttons). So no name is cut by the
  neat line and none sits under a lake's reading.
*/
function basemapLabelRules(atlas) {
  const P = protomapsL;
  const C = BASEMAP_COLORS;
  const F = BASEMAP_FONTS;
  const names = ["name:en", "name"];
  // Bigger towns (those the map file shows from early zoom levels) get
  // heavier, larger names. The library draws names at whole zoom levels
  // and the map stretches them to its quarter steps (by 0.84 to 1.19
  // times), so each size is set for the zoom the map shows: a name is
  // always drawn at its own size, never under the 11 px the site allows.
  const fit = (z) => (atlas ? 2 ** (z - atlas.map.getZoom()) : 1);
  const townSize = (f, z) => (f && f.props.min_zoom && f.props.min_zoom <= 5 ? 14 : 12.5) * fit(z);
  const townWeight = (f) => (f && f.props.min_zoom && f.props.min_zoom <= 6 ? 650 : 500);
  const keep = (symbolizer, where) => atlasLabel(symbolizer, atlas, where);
  // A town's dot and name until the map is zoomed in, then the name alone.
  const dotted = (fill) => new P.GroupSymbolizer([
    new P.CircleSymbolizer({ radius: 2.2, fill, stroke: C.townHalo, width: 1.5 }),
    new P.OffsetTextSymbolizer({
      labelProps: names, fill, stroke: C.townHalo, width: 2.5, offsetX: 6, offsetY: 4.5,
      font: (z, f) => F.town(townSize(f, z), townWeight(f)),
    }),
  ]);
  const plain = (fill) => new P.CenteredTextSymbolizer({
    labelProps: names, fill, stroke: C.townHalo, width: 2.5,
    font: (z, f) => F.town(townSize(f, z) + fit(z), townWeight(f)),
  });
  const town = (z, f) => f.props.kind === "locality";
  const byRank = (a, b) => (a.min_zoom || 99) - (b.min_zoom || 99);
  return [
    {
      dataLayer: "water",
      symbolizer: keep(new P.CenteredTextSymbolizer({
        labelProps: names, fill: C.waterText, stroke: C.townHalo, width: 2.5, lineHeight: 1.3,
        font: (z) => F.water((z < 9 ? 13 : 14) * fit(z)),
      }), "missouri"),
      filter: (z, f) => f.geomType === 1 && ["lake", "water", "reservoir"].includes(f.props.kind),
    },
    // Missouri's towns, in full ink.
    { dataLayer: "places", maxzoom: 8, symbolizer: keep(dotted(C.townText), "missouri"), sort: byRank, filter: town },
    { dataLayer: "places", minzoom: 9, symbolizer: keep(plain(C.townText), "missouri"), sort: byRank, filter: town },
    // Towns in the neighboring states, at city scale only, in the veil's gray.
    { dataLayer: "places", minzoom: 9, symbolizer: keep(plain(C.outsideText), "outside"), sort: byRank, filter: town },
    {
      dataLayer: "roads", minzoom: 12,
      symbolizer: keep(new P.LineLabelSymbolizer({ labelProps: names, fill: "#5F6B7A", stroke: C.road, width: 2.5, font: (z) => F.town(12 * fit(z), 500) }), null),
      filter: (z, f) => ["highway", "major_road"].includes(f.props.kind),
    },
  ];
}

// ---- The atlas's test for every base-map name ------------------------------------------

// Missouri's state line, for "is this town in Missouri?" (the hub's own
// published outline, the same one the plates draw).
const BASEMAP_HOME_URL = "data/missouri_outline.geojson";
// Room kept between a base-map name and the frame or the plate's lettering, in pixels.
const BASEMAP_LABEL_ROOM = 4;
// The plate's own lettering on a map: what a base-map name must keep clear of.
const BASEMAP_PLATE_LETTERING = ".at-maplabel, .leaflet-control, .at-statename.is-shown, .ov-river-name";

/* Missouri's outline as rings of [lon, lat], or [] when the file is not published. */
let basemapHomeRings = null;
function loadHomeRings() {
  if (!basemapHomeRings) {
    basemapHomeRings = fetch(BASEMAP_HOME_URL)
      .then((response) => (response.ok ? response.json() : null))
      .then((file) => {
        const rings = [];
        for (const f of (file && file.features) || []) {
          const g = f.geometry || {};
          const polys = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
          for (const poly of polys) if (poly[0]) rings.push(poly[0]);
        }
        return rings;
      })
      .catch(() => []);
  }
  return basemapHomeRings;
}

/* True when the point is inside any of the rings (the even-odd rule). */
function insideRings(rings, lon, lat) {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

/*
  The boxes of the plate's lettering in a map, in the map's own pixels
  ({ x0, y0, x1, y1 }). A name set along a river (SVG text on a path) is
  measured letter by letter, since the box round a slanting name would
  cover much more than its letters.
*/
function letteringBoxes(container, selector) {
  const frame = container.getBoundingClientRect();
  const boxes = [];
  const add = (left, top, right, bottom) => {
    if (right > left && bottom > top) boxes.push({ x0: left - frame.left, y0: top - frame.top, x1: right - frame.left, y1: bottom - frame.top });
  };
  for (const el of container.querySelectorAll(selector)) {
    if (el instanceof SVGTextContentElement && el.getScreenCTM && el.getNumberOfChars() > 0) {
      const m = el.getScreenCTM();
      if (!m) continue;
      for (let i = 0; i < el.getNumberOfChars(); i++) {
        let r;
        try { r = el.getExtentOfChar(i); } catch (error) { continue; }
        const xs = [];
        const ys = [];
        for (const [x, y] of [[r.x, r.y], [r.x + r.width, r.y], [r.x, r.y + r.height], [r.x + r.width, r.y + r.height]]) {
          xs.push(m.a * x + m.c * y + m.e);
          ys.push(m.b * x + m.d * y + m.f);
        }
        add(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
      }
      continue;
    }
    const b = el.getBoundingClientRect();
    add(b.left, b.top, b.right, b.bottom);
  }
  return boxes;
}

/*
  What the atlas's test needs to know about one map: the map, Missouri's
  rings, and the boxes of the plate's lettering in the map's own pixels.
  The boxes are measured once per layout (a layout asks about hundreds of
  names within a few milliseconds), and again after anything moves.
*/
function atlasContext(map, rings) {
  const ctx = { map, rings, boxes: [], measuredAt: -Infinity };
  ctx.lettering = () => {
    const now = performance.now();
    if (now - ctx.measuredAt > 250) {
      ctx.boxes = letteringBoxes(map.getContainer(), BASEMAP_PLATE_LETTERING);
      ctx.measuredAt = now;
    }
    return ctx.boxes;
  };
  ctx.forget = () => { ctx.measuredAt = -Infinity; };
  return ctx;
}

/*
  Wrap a protomaps symbolizer with the atlas's test. The library lays out
  names in "world" pixels at the zoom of its tiles (layout.zoom); a point
  there is converted to the map's own pixels (the map may sit between two
  zoom levels) to test it against the frame and the plate's lettering.
    where  "missouri": only names whose place is in Missouri;
           "outside": only names whose place is outside it; null: any.
  When Missouri's outline is not published, every place counts as in
  Missouri (the map then looks as it did before this test).
*/
function atlasLabel(symbolizer, atlas, where) {
  if (!atlas) return symbolizer;
  const { map } = atlas;
  const toMap = (zoom) => {
    const k = map.getZoomScale(map.getZoom(), zoom);
    const corner = map.getPixelBounds().min;
    return (x, y) => [x * k - corner.x, y * k - corner.y];
  };
  return {
    place(layout, geom, feature) {
      const point = geom && geom[0] && geom[0][0];
      if (!point) return undefined;
      if (where && atlas.rings.length) {
        const ll = map.unproject([point.x, point.y], layout.zoom);
        if (insideRings(atlas.rings, ll.lng, ll.lat) !== (where === "missouri")) return undefined;
      }
      const placed = symbolizer.place(layout, geom, feature);
      if (!placed) return placed;
      const at = toMap(layout.zoom);
      const size = map.getSize();
      const room = BASEMAP_LABEL_ROOM;
      const lettering = atlas.lettering();
      for (const label of placed) {
        for (const box of label.bboxes) {
          const [x0, y0] = at(box.minX, box.minY);
          const [x1, y1] = at(box.maxX, box.maxY);
          // Cut by the frame: not drawn.
          if (x0 < room || y0 < room || x1 > size.x - room || y1 > size.y - room) return undefined;
          // Under the plate's own lettering: not drawn.
          for (const b of lettering) {
            if (x0 < b.x1 + room && x1 > b.x0 - room && y0 < b.y1 + room && y1 > b.y0 - room) return undefined;
          }
        }
      }
      return placed;
    },
  };
}

/*
  The neighboring states' names, in spaced capitals on the veil, as the
  approved plates write all eight round Missouri. Each name has its place
  on the approved plate (at, [lat, lon]) and an area inside its own state,
  next to Missouri, where it may move to ([south, west, north, east], kept
  clear of the rivers that make the state lines). The places tried are the
  approved one, then points of a grid over the area, nearest first; the
  first place where the whole name is inside the frame and clear of the
  plate's lettering, of the data symbols, of Missouri's line and of the
  names already set is used. A name that finds none is left off (a zoomed-in map shows few).
  The plate's lettering always wins: a state name never moves a reading.
*/
const BASEMAP_STATES = [
  { name: "Nebraska", at: [40.62, -96.35], area: [40.1, -97.6, 40.95, -95.9] },
  { name: "Iowa", at: [40.66, -93.4], area: [40.62, -95.6, 40.95, -91.6] },
  { name: "Illinois", at: [39.3, -89.1], area: [37.6, -89.85, 40.9, -87.5] },
  { name: "Kentucky", at: [37.0, -88.6], area: [36.55, -89.1, 37.3, -87.5] },
  { name: "Tennessee", at: [36.2, -88.95], area: [35.0, -89.4, 36.45, -87.5] },
  { name: "Arkansas", at: [36.12, -92.45], area: [35.0, -94.4, 36.4, -90.3] },
  { name: "Oklahoma", at: [36.35, -95.85], area: [35.0, -97.6, 36.95, -94.75] },
  { name: "Kansas", at: [38.4, -96.25], area: [37.05, -97.6, 39.0, -94.8] },
];
// How many places a name tries, nearest its approved place first.
const BASEMAP_STATE_TRIES = 90;

/* The places one state name tries: its approved place, then a grid over its area, nearest first. */
function stateNamePlaces(state) {
  if (state.places) return state.places;
  const [south, west, north, east] = state.area;
  const [lat0, lon0] = state.at;
  const grid = [];
  for (let lat = south; lat <= north + 1e-9; lat += 0.15) {
    for (let lon = west; lon <= east + 1e-9; lon += 0.25) grid.push([lat, lon]);
  }
  const far = ([lat, lon]) => Math.hypot(lat - lat0, (lon - lon0) * Math.cos((lat0 * Math.PI) / 180));
  grid.sort((a, b) => far(a) - far(b));
  state.places = [state.at, ...grid.slice(0, BASEMAP_STATE_TRIES - 1)];
  return state.places;
}
const BASEMAP_STATE_PANE = "at-statenames";

function basemapStateNames(map, atlas) {
  let pane = map.getPane(BASEMAP_STATE_PANE);
  if (!pane) {
    // Above the veil and the data's fills, under the symbols, never clickable.
    pane = map.createPane(BASEMAP_STATE_PANE);
    pane.style.zIndex = "590";
    pane.style.pointerEvents = "none";
  }
  const markers = BASEMAP_STATES.map((state) => L.marker(state.at, {
    pane: BASEMAP_STATE_PANE, interactive: false, keyboard: false,
    icon: L.divIcon({ className: "at-statename-anchor", iconSize: [0, 0], iconAnchor: [0, 0], html: `<span class="at-statename" aria-hidden="true">${state.name.toUpperCase()}</span>` }),
  }).addTo(map));

  /* Try each name's places in turn and show it at the first one that fits. */
  function place() {
    const size = map.getSize();
    if (!size.x || !size.y) return;
    // State names keep a little more room from the frame than town names.
    const room = BASEMAP_LABEL_ROOM + 2;
    // The plate's lettering, without the state names themselves, and the
    // data symbols drawn over the veil (records just across the state
    // line): a state name sits where no symbol covers its letters.
    const taken = [
      ...letteringBoxes(map.getContainer(), ".at-maplabel, .leaflet-control, .ov-river-name"),
      ...symbolBoxes(map.getContainer()),
    ];
    // Missouri's line, so a name sits inside its own state, clear of it.
    const line = [];
    for (const ring of atlas ? atlas.rings : []) {
      let prev = null;
      for (const [lon, lat] of ring) {
        const q = map.latLngToContainerPoint([lat, lon]);
        if (prev) line.push([prev.x, prev.y, q.x, q.y]);
        prev = q;
      }
    }
    BASEMAP_STATES.forEach((state, i) => {
      const marker = markers[i];
      const label = marker.getElement() && marker.getElement().querySelector(".at-statename");
      if (!label) return;
      label.classList.remove("is-shown");
      const w = label.offsetWidth;
      const h = label.offsetHeight;
      for (const at of stateNamePlaces(state)) {
        const p = map.latLngToContainerPoint(at);
        const box = { x0: p.x - w / 2, y0: p.y - h / 2, x1: p.x + w / 2, y1: p.y + h / 2 };
        if (box.x0 < room || box.y0 < room || box.x1 > size.x - room || box.y1 > size.y - room) continue;
        if (taken.some((b) => box.x0 < b.x1 + room && box.x1 > b.x0 - room && box.y0 < b.y1 + room && box.y1 > b.y0 - room)) continue;
        // (2 px is enough here: the name has its own halo.)
        const around = { x0: box.x0 - 2, y0: box.y0 - 2, x1: box.x1 + 2, y1: box.y1 + 2 };
        if (line.some((seg) => segmentCrossesBox(seg, around))) continue;
        marker.setLatLng(at);
        label.classList.add("is-shown");
        taken.push(box);
        break;
      }
    });
    if (atlas) atlas.forget();
  }
  return { place };
}

/* True when the segment [x1, y1, x2, y2] passes through the box { x0, y0, x1, y1 }. */
function segmentCrossesBox([ax, ay, bx, by], box) {
  if (Math.max(ax, bx) < box.x0 || Math.min(ax, bx) > box.x1 || Math.max(ay, by) < box.y0 || Math.min(ay, by) > box.y1) return false;
  const inside = (x, y) => x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1;
  if (inside(ax, ay) || inside(bx, by)) return true;
  // Otherwise it crosses when the box's corners are not all on one side of it.
  const side = (x, y) => Math.sign((bx - ax) * (y - ay) - (by - ay) * (x - ax));
  const s = [side(box.x0, box.y0), side(box.x1, box.y0), side(box.x0, box.y1), side(box.x1, box.y1)];
  return !(s.every((v) => v > 0) || s.every((v) => v < 0));
}

/* The boxes of the map's point symbols: marker icons, and the small
   round symbols Leaflet draws as paths (not the county or area fills). */
function symbolBoxes(container) {
  const frame = container.getBoundingClientRect();
  const out = [];
  const icons = container.querySelectorAll(".leaflet-marker-icon:not(.at-maplabel-anchor):not(.at-statename-anchor), path.leaflet-interactive");
  for (const el of icons) {
    const b = el.getBoundingClientRect();
    if (!b.width || !b.height || (el.tagName.toLowerCase() === "path" && (b.width > 40 || b.height > 40))) continue;
    out.push({ x0: b.left - frame.left, y0: b.top - frame.top, x1: b.right - frame.left, y1: b.bottom - frame.top });
  }
  return out;
}

/*
  Lay the names out again whenever the map or the plate's lettering
  moves: after a pan or a zoom, a resize, and when a plate sets, moves or
  removes its own names (a different date on Lakes, a chosen record).
  The state names are placed first, so the town names keep clear of them.
  Quick changes in a row are taken together (one layout per 200 ms).
*/
function relayoutOnChange(map, labelLayer, states, atlas) {
  let timer = null;
  const again = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!map.getContainer().isConnected) return;
      states.place();
      atlas.forget();
      if (labelLayer) {
        labelLayer.clearLayout();
        labelLayer.rerenderTiles();
      }
    }, 200);
  };
  map.on("moveend zoomend resize", again);
  // Only the plate's own lettering counts, not tiles loading or symbols.
  // (Symbols count too, for the state names: a filter that brings back
  // the records across the state line may need a name moved.)
  const watched = ".leaflet-at-labels-pane, .leaflet-ov-river-names-pane, .leaflet-control-container, .leaflet-marker-pane";
  if (typeof MutationObserver === "function") {
    new MutationObserver((records) => {
      if (records.some((r) => {
        const el = r.target.nodeType === 1 ? r.target : r.target.parentElement;
        const pane = el && el.closest(watched);
        // A symbol only raised above its neighbors (the pointer is on it) moves no name.
        return pane && !(r.type === "attributes" && pane.matches(".leaflet-marker-pane"));
      })) again();
    }).observe(map.getContainer(), { subtree: true, childList: true, attributes: true, attributeFilter: ["style", "class"] });
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(again);
  again();
  return again;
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

// The map "pane" (drawing level) for the base map's names. Leaflet draws
// data symbols at level 600 and popups at 700. With labelsAbove the names
// go between them, so a crowd of symbols never hides a city's name; else
// they go just above the tiles and under the data. Either way the pane
// lets clicks pass through to the symbols underneath.
const BASEMAP_LABEL_PANE = "basemap-labels";
const BASEMAP_LABEL_PANE_LEVEL = { above: 620, below: 360 };

/*
  Add the background map to a Leaflet map.
  options.labelsAbove: draw the place and lake names above the data
    symbols (see the pane above). Without it, the names are drawn under
    every data layer.
  The names are drawn on their own see-through layer either way, so they
  can be laid out again without repainting the land and water (see
  relayoutOnChange). The neighboring states' names are set by the plate
  (basemapStateNames) whether or not the basemap file is there.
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

  const [ready, rings] = await Promise.all([basemapFileIsReady(), loadHomeRings(), basemapFontsReady()]);
  const atlas = atlasContext(map, rings);
  const states = basemapStateNames(map, atlas);
  if (!ready) {
    relayoutOnChange(map, null, states, atlas);
    return null;
  }

  try {
    const basemap = protomapsL.leafletLayer({
      url: BASEMAP_URL,
      paintRules: basemapPaintRules(),
      labelRules: [],
      backgroundColor: BASEMAP_COLORS.background,
      maxDataZoom: BASEMAP_MAX_DATA_ZOOM,
      bounds: BASEMAP_AREA, // Do not draw outside the area the file covers.
      attribution: BASEMAP_CREDIT,
    });
    basemap.addTo(map);

    // Keep the basemap underneath every data layer.
    basemap.bringToBack();

    // The names alone, on a see-through layer. The pane ignores the
    // pointer, so symbols under a name stay clickable.
    const pane = map.getPane(BASEMAP_LABEL_PANE) || map.createPane(BASEMAP_LABEL_PANE);
    pane.style.zIndex = String(options.labelsAbove ? BASEMAP_LABEL_PANE_LEVEL.above : BASEMAP_LABEL_PANE_LEVEL.below);
    pane.style.pointerEvents = "none";
    const labels = protomapsL.leafletLayer({
      url: BASEMAP_URL,
      pane: BASEMAP_LABEL_PANE,
      paintRules: [],
      labelRules: basemapLabelRules(atlas),
      maxDataZoom: BASEMAP_MAX_DATA_ZOOM,
      bounds: BASEMAP_AREA,
      attribution: "", // the credit is already on the map once
    }).addTo(map);
    relayoutOnChange(map, labels, states, atlas);
    return basemap;
  } catch (error) {
    console.info(`Basemap not shown: ${error.message}`);
    return null;
  }
}

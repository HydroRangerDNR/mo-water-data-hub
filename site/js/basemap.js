/*
  Background map ("basemap") for the Missouri Water Data Hub.

  What it does:
    Draws roads, towns, rivers, lakes and place names in quiet grays under
    the site's own data, so the data stands out and visitors can still tell
    where they are.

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

// Color scheme. "white" is Protomaps' quietest scheme: white land, light
// gray water, roads and boundaries, and gray place names. It keeps the
// site's colored data layers easy to see. For a darker gray background,
// change this to "grayscale"; for a colored map, "light".
const BASEMAP_COLOR_SCHEME = "white";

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
  Add the background map to a Leaflet map.
  Returns (as a promise) the basemap layer, or null if it could not be added.
  It never throws an error, so a missing basemap cannot stop the rest of
  the page from working.
*/
async function addBasemap(map) {
  // The drawing library must be on the page (see the script tags).
  if (typeof protomapsL === "undefined") {
    console.info("Basemap not shown: the protomaps-leaflet library is not loaded.");
    return null;
  }

  if (!(await basemapFileIsReady())) return null;

  try {
    const basemap = protomapsL.leafletLayer({
      url: BASEMAP_URL,
      flavor: BASEMAP_COLOR_SCHEME,
      lang: "en", // Show English place names.
      maxDataZoom: BASEMAP_MAX_DATA_ZOOM,
      bounds: BASEMAP_AREA, // Do not draw outside the area the file covers.
      attribution: BASEMAP_CREDIT,
    });
    basemap.addTo(map);

    // Keep the basemap underneath every data layer.
    basemap.bringToBack();
    return basemap;
  } catch (error) {
    console.info(`Basemap not shown: ${error.message}`);
    return null;
  }
}

/*
  Drawing results on the map (Leaflet).

  The map is a picture of the results. Every feature drawn here is also
  listed in the report tables, so nobody needs the map to get an answer.
  Feature types differ by shape as well as color. Names open in a popup on
  click (not on hover), so they stay until closed (Escape or the close button).

  Symbols: the data tabs already use circles, triangles, a diamond, arrows
  and a rounded bar for readings (see SHAPES in components.js). So that no
  shape means two things anywhere on the site, the survey's feature types
  use shapes the data tabs do not: a square with a wave (streamgage), a
  dam's cross-section (dam), a hexagon with a lightning bolt (power plant)
  and a ring with a center dot (observation well).
*/
"use strict";

const COLORS = { navy: "#1E3A62", blue: "#005A92", gold: "#F2A900", red: "#A91E23" };

// One small drawing per feature type, on a 20 by 20 grid: gold with a navy
// outline, and a navy mark inside where it helps tell them apart at 20 px.
const SHAPES = {
  gage: '<rect x="2.5" y="2.5" width="15" height="15" rx="2"/>' +
    '<path d="M5 11 C6.7 8 8.3 8 10 11 S13.3 14 15 11" fill="none" stroke-width="1.8" stroke-linecap="round"/>',
  dam: '<polygon points="7,4 13,4 18.5,16.5 1.5,16.5"/>',
  plant: '<polygon points="18.5,10 14.25,17.4 5.75,17.4 1.5,10 5.75,2.6 14.25,2.6"/>' +
    `<path d="M11 4.5 L6.5 11 H9.5 L8.7 15.5 L13.5 9 H10.5 Z" fill="${COLORS.navy}" stroke="none"/>`,
  obs_well: '<circle cx="10" cy="10" r="7"/>' +
    `<circle cx="10" cy="10" r="2.6" fill="${COLORS.navy}" stroke="none"/>`,
};
const LAYER_NAMES = { gage: "Streamgage", dam: "Dam", plant: "Power plant", obs_well: "Observation well" };

/* The drawing for one feature type, as SVG text (used on the map and in the legend). */
function symbolSvg(layer, size = 20) {
  return `<svg viewBox="0 0 20 20" width="${size}" height="${size}" aria-hidden="true" focusable="false" ` +
    `fill="${COLORS.gold}" stroke="${COLORS.navy}" stroke-width="1.5" stroke-linejoin="round">${SHAPES[layer] || SHAPES.obs_well}</svg>`;
}

/* A map marker drawn as this layer's symbol (the same SVG the key shows). */
function shapeIcon(layer) {
  return L.divIcon({ html: symbolSvg(layer), className: "map-symbol", iconSize: [20, 20], iconAnchor: [10, 10] });
}

// The map legend: the site, the two directions of the river trace, then
// each feature type. Order matches what a reader looks for first.
const LEGEND_ITEMS = [
  { key: "site", text: "Site",
    svg: `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="6" fill="#fff" stroke="${COLORS.red}" stroke-width="3"/></svg>` },
  { key: "up_line", text: "River upstream",
    svg: `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><line x1="2" y1="10" x2="18" y2="10" stroke="${COLORS.blue}" stroke-width="4"/></svg>` },
  { key: "down_line", text: "River downstream",
    svg: `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><line x1="2" y1="10" x2="18" y2="10" stroke="${COLORS.navy}" stroke-width="4" stroke-dasharray="5 3"/></svg>` },
  ...Object.keys(SHAPES).map((layer) => ({ key: layer, text: LAYER_NAMES[layer], svg: symbolSvg(layer) })),
  // The scenario's other points (js/survey.js draws them with drawScenario below).
  { key: "withdrawal", text: "Other withdrawal point",
    svg: `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><rect x="3.5" y="3.5" width="13" height="13" fill="#fff" stroke="${COLORS.red}" stroke-width="2.5"/></svg>` },
  { key: "end_use", text: "End use, as entered",
    svg: `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="6" fill="#fff" stroke="${COLORS.red}" stroke-width="2.5" stroke-dasharray="3.2 2.2"/></svg>` },
  { key: "end_use_line", text: "Straight line to the end use",
    svg: `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><line x1="2" y1="10" x2="18" y2="10" stroke="${COLORS.red}" stroke-width="2.5" stroke-dasharray="1 4.5" stroke-linecap="round"/></svg>` },
  { key: "band", text: "Within 30 miles of the state line",
    svg: `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false"><rect x="2" y="4" width="16" height="12" fill="${COLORS.navy}" fill-opacity="0.16" stroke="${COLORS.navy}" stroke-width="1" stroke-dasharray="2 2"/></svg>` },
];

// A card that opens on a map never moves the map, on any page: makeMap has
// keepCardInside (below) find the card a place inside the map's frame.
L.Popup.mergeOptions({ autoPan: false });

/* Make a map in the element (or the element with this id), fitted to Missouri.
   The mouse wheel or trackpad zooms it once the pointer has rested on it for
   half a second, with no click (addWheelZoom, below). Pass
   { scrollWheelZoom: false } for a map the wheel must never zoom (the
   printable report does).
   Pass { basemapLabelsAbove: true } to draw the background map's town and
   lake names above the data symbols (the Overview does; see basemap.js). */
function makeMap(elementId, options = {}) {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const { basemapLabelsAbove = false, scrollWheelZoom = true, ...leafletOptions } = options;
  const map = L.map(elementId, {
    keyboard: true, zoomAnimation: !reduceMotion, fadeAnimation: !reduceMotion,
    markerZoomAnimation: !reduceMotion,
    // The wheel is quick, so stop it before the map is an empty sheet: from
    // about half the country across down to a few city blocks.
    minZoom: 4, maxZoom: 18,
    ...leafletOptions,
    // Leaflet's own wheel zoom stays off: it takes the page's scrolling the
    // moment the pointer is on the map, and jumps in steps on a trackpad.
    scrollWheelZoom: false,
  }).fitBounds([[35.99, -95.78], [40.62, -89.09]]);
  map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
  // The atlas's scale bar and north arrow, inside the neat line (V2).
  addAtlasScale(map);
  addNorthArrow(map);
  if (scrollWheelZoom) addWheelZoom(map, { smooth: !reduceMotion });
  keepCardInside(map);
  keepNameInside(map);
  addBasemap(map, { labelsAbove: basemapLabelsAbove });
  return map;
}

const CARD_EDGE = 6;   // the least room between a card and the map's frame or a control, in pixels
const CARD_TIP = 13;   // the room a card's small pointer takes between the card and its record
/*
  keepCardInside(map) keeps an open card whole inside the map's frame and off
  its zoom buttons and scale. The card moves; the map never does. The card goes
  above its record (Leaflet's own place) if it fits there, else below it, else
  to its right or left, sliding along that side as far as its pointer can
  follow. It is placed again whenever the map comes to rest.
  A phone's map often has room for none of these. There the card covers its
  record, hides a control it must cover, and scrolls if the map is too short.
*/
function keepCardInside(map) {
  let popup = null;
  const place = () => { if (popup) placeCard(map, popup); };
  map.on("popupopen", (event) => { popup = event.popup; place(); });
  map.on("popupclose", (event) => {
    if (event.popup !== popup) return;
    popup = null;
    for (const c of map.getContainer().querySelectorAll(".is-under-card")) c.classList.remove("is-under-card");
  });
  map.on("moveend", place);
}

/* Put a map's open card in the first place where it fits (keepCardInside, above). */
function placeCard(map, popup) {
  const card = popup.getElement();
  const frame = map.getContainer().getBoundingClientRect();
  const boxes = recordBoxes(map, popup, frame);
  const [x, y] = middleOf(boxes[boxes.length - 1]);
  // A record outside the part of the map shown takes its card with it.
  if (x < frame.left || x > frame.right || y < frame.top || y > frame.bottom) return;

  const wrapper = card.querySelector(".leaflet-popup-content-wrapper");
  const content = card.querySelector(".leaflet-popup-content");
  content.style.maxWidth = `${frame.width - 2 * CARD_EDGE - (wrapper.offsetWidth - content.offsetWidth)}px`;
  content.style.maxHeight = `${frame.height - 2 * CARD_EDGE - (wrapper.offsetHeight - content.offsetHeight)}px`;
  content.style.overflowY = content.scrollHeight > content.clientHeight ? "auto" : "";
  const now = wrapper.getBoundingClientRect();
  const { width: w, height: h } = now;
  // How far left and down the card's corner can go inside the frame.
  const [minLeft, maxLeft] = [frame.left + CARD_EDGE, frame.right - CARD_EDGE - w];
  const [minTop, maxTop] = [frame.top + CARD_EDGE, frame.bottom - CARD_EDGE - h];
  const inFrame = ({ left, top }) => left >= minLeft && left <= maxLeft && top >= minTop && top <= maxTop;
  const controls = [...map.getContainer().querySelectorAll(".leaflet-control")].map((el) => ({ el, box: el.getBoundingClientRect() })).filter((c) => c.box.width);
  const covers = ({ left, top }, { box }) => left < box.right + CARD_EDGE && left + w > box.left - CARD_EDGE
    && top < box.bottom + CARD_EDGE && top + h > box.top - CARD_EDGE;
  const offControls = (spot) => !controls.some((c) => covers(spot, c));
  // Each side of a record's box: the card's corner when slid by d, how far it
  // may slide, and how its pointer is turned. to: where the pointer points.
  const sidesOf = (box) => {
    const to = middleOf(box);
    return [
      { to, at: (d) => ({ left: to[0] - w / 2 + d, top: box.top - CARD_TIP - h }), most: w / 2 - 20, turn: 0 },
      { to, at: (d) => ({ left: to[0] - w / 2 + d, top: box.bottom + CARD_TIP }), most: w / 2 - 20, turn: 180 },
      { to, at: (d) => ({ left: box.right + CARD_TIP, top: to[1] - h / 2 + d }), most: h / 2 - 20, turn: 90 },
      { to, at: (d) => ({ left: box.left - CARD_TIP - w, top: to[1] - h / 2 + d }), most: h / 2 - 20, turn: -90 },
    ];
  };
  let spot = null;
  for (const { to, at, most, turn } of boxes.flatMap(sidesOf)) {
    for (let d = 0; d <= most && !spot; d += 4) {
      const free = [at(d), at(-d)].find((b) => inFrame(b) && offControls(b));
      if (free) spot = { ...free, to, turn };
    }
  }
  // No room beside the record: over it, as near to "above" as the frame and, if there is such a place, the controls allow.
  if (!spot) {
    const ideal = { left: Math.max(minLeft, Math.min(x - w / 2, maxLeft)), top: Math.max(minTop, Math.min(boxes[0].top - CARD_TIP - h, maxTop)) };
    const far = (b) => Math.hypot(b.left - ideal.left, b.top - ideal.top);
    spot = ideal;
    if (!offControls(ideal)) {
      let nearest = Infinity;
      for (let left = minLeft; left <= maxLeft; left += 4) {
        for (let top = minTop; top <= maxTop; top += 4) {
          const b = { left, top };
          if (far(b) < nearest && offControls(b)) { spot = b; nearest = far(b); }
        }
      }
    }
  }
  for (const c of controls) c.el.classList.toggle("is-under-card", covers(spot, c));
  card.style.left = `${parseFloat(card.style.left) + Math.round(spot.left - now.left)}px`;
  card.style.bottom = `${parseFloat(card.style.bottom) - Math.round(spot.top - now.top)}px`;

  // The pointer's middle, from the card's corner: on the side that faces the record.
  const tip = card.querySelector(".leaflet-popup-tip-container");
  tip.hidden = !spot.to;   // over its record, the card points at nothing
  if (!spot.to) return;
  const [toX, toY] = [spot.to[0] - spot.left, spot.to[1] - spot.top];
  const [tipX, tipY] = { 0: [toX, h + 9], 180: [toX, -9], 90: [-9, toY], "-90": [w + 9, toY] }[spot.turn];
  Object.assign(tip.style, { left: `${tipX}px`, top: `${tipY - 9}px`, transform: `rotate(${spot.turn}deg)` });
}

/*
  keepNameInside(map) keeps the chosen record's name (a tooltip that stays,
  components.js showLabel) inside the map's frame. It stands beside its
  symbol; where a narrow map has no room for it there, it moves in from the
  edge and goes above the symbol, or below one near the top. A record outside
  the part of the map shown takes its name with it.
*/
function keepNameInside(map) {
  const names = new Set();
  const place = () => {
    const frame = map.getContainer().getBoundingClientRect();
    for (const name of names) {
      const el = name.getElement();
      el.style.translate = "";
      const box = el.getBoundingClientRect();
      const dx = Math.max(frame.left + CARD_EDGE - box.left, Math.min(0, frame.right - CARD_EDGE - box.right));
      const moves = dx !== 0 && map.getSize().x > 0 && map.getBounds().contains(name.getLatLng());
      el.classList.toggle("is-moved", moves);
      if (!moves) continue;
      const up = box.height / 2 + 18;   // clear of the chosen symbol and its ring
      el.style.translate = `${dx}px ${box.top - up < frame.top ? up : -up}px`;
    }
  };
  map.on("tooltipopen", ({ tooltip }) => { if (tooltip.options.permanent) { names.add(tooltip); place(); } });
  map.on("tooltipclose", ({ tooltip }) => names.delete(tooltip));
  map.on("moveend", place);
}

/*
  Where a card's record is in the window: its symbol's box. An area (a
  county) gives two, its own box first, so the card stays off all of it, then
  the point clicked, for an area with no room on any side of it.
*/
function recordBoxes(map, popup, frame) {
  const source = popup._source; // Leaflet's own link from a card to its layer
  const box = source.getElement().getBoundingClientRect();
  if (source.getLatLng) return [box];
  const p = map.latLngToContainerPoint(popup.getLatLng());
  return [box, new DOMRect(frame.left + p.x, frame.top + p.y, 0, 0)];
}

/* The middle of a box, as [x, y]. */
function middleOf(box) {
  return [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
}

/*
  Zooming with the mouse wheel or a trackpad, with no click first.

  A map sits in the middle of a long page, so the wheel has two jobs over
  it: scroll the page, or zoom the map. The pointer's rest decides:
    - The wheel belongs to the page when the pointer arrives on the map.
      After half a second there with the wheel still, it zooms the map.
    - A page scroll that carries the pointer onto a map keeps scrolling the
      page: every turn of the wheel starts the half second again (and so
      does the run-on of a trackpad swipe).
    - A press, a drag or keyboard focus on the map, with the pointer on it,
      gives the wheel to the map at once.
    - A trackpad pinch on the map is never a page scroll, so it zooms the map
      at once. Left to the browser, it would magnify the whole page.
    - When the pointer leaves the map, the wheel is the page's again.
    - A scroll the browser has already given to the page stays the page's to
      its end, whatever happens on the map meanwhile.
  Moving the pointer about on the map does not start the wait again, so a
  reader can point at a lake and zoom to it without holding still. An open
  card on the map zooms it too: Leaflet stops the wheel at a card, so the map
  listens before the card does ("capture"). On a map too short for its card,
  the card scrolls (placeCard, above); over such a card the wheel scrolls it.
  Fingers on a touch screen are not part of this (Leaflet's pinch is).
*/
const WHEEL_WAKE_MS = 500;

/* The open card under this event, when its words run past its box. */
function scrollingCard(event) {
  const card = event.target.closest(".leaflet-popup-content");
  return card && card.scrollHeight > card.clientHeight + 1 ? card : null;
}

function addWheelZoom(map, { smooth }) {
  const container = map.getContainer();
  const zoomer = wheelZoomer(map, smooth);
  let over = false; // a mouse, trackpad or pen pointer is on the map
  let awake = false; // the wheel zooms the map
  let timer = 0;

  function wait() {
    clearTimeout(timer);
    timer = setTimeout(wake, WHEEL_WAKE_MS);
  }
  // While waiting, a wheel turn or a scroll anywhere on the page counts: a
  // browser may keep sending one long scroll to the place where it began.
  function watchPage(on) {
    for (const type of ["wheel", "scroll"]) {
      if (on) window.addEventListener(type, wait, { capture: true, passive: true });
      else window.removeEventListener(type, wait, { capture: true });
    }
  }
  function enter(event) {
    if (over || event.pointerType === "touch") return;
    over = true;
    watchPage(true);
    wait();
  }
  function wake() {
    if (!over || awake) return;
    clearTimeout(timer);
    watchPage(false);
    awake = true;
  }
  function leave() {
    clearTimeout(timer);
    watchPage(false);
    over = false;
    awake = false;
  }

  container.addEventListener("pointerenter", enter);
  // The page may open, or a tab change, with the pointer already on the map.
  // A wheel event alone doesn't prove it is there: a browser sends the whole
  // of one long scroll to the map it began on, also after the pointer left.
  // The browser asks this listener before it moves or magnifies the page
  // ("passive: false"), also while the map sleeps: a pinch must be held back
  // from its first event. A page scroll over a sleeping map is let through
  // right away, and Chrome asks only once for each scroll.
  container.addEventListener("wheel", (event) => {
    if (container.matches(":hover")) enter(event);
    if (event.ctrlKey && event.cancelable) wake(); // a pinch the browser hasn't already given to the page
    if (!awake) return;
    const card = event.ctrlKey ? null : scrollingCard(event);
    if (!card) { zoomer.turn(event); return; }
    // The browser scrolls the card. At the card's end it would scroll the page, so there the turn is held back.
    const left = event.deltaY > 0 ? card.scrollHeight - card.clientHeight - card.scrollTop : card.scrollTop;
    if (left < 1 && event.cancelable) event.preventDefault();
  }, { capture: true, passive: false });
  container.addEventListener("pointerdown", (event) => { enter(event); wake(); });
  container.addEventListener("focusin", wake);
  container.addEventListener("pointerleave", leave);
  // A press or a key (drag, + and -, arrows) takes over from a zoom in progress.
  for (const type of ["pointerdown", "keydown"]) container.addEventListener(type, zoomer.finish, { capture: true });
  map.on("unload", () => { leave(); zoomer.stop(); });
}

// One notch of a mouse wheel (about 100 pixels) is half a zoom level, the
// same as one press of the + button.
const WHEEL_LEVELS_PER_PX = 0.5 / 100;
// A two-finger pinch on a trackpad arrives as a wheel turn with Ctrl held
// and much smaller numbers.
const PINCH_LEVELS_PER_PX = 0.01;
// The most one wheel event may ask for, in zoom levels.
const WHEEL_MOST_LEVELS = 1;
// The least a new turn, or a turn back, must add up to before it counts
// (4 pixels: one slow notch of an ordinary mouse on a Mac). Fingers that rest
// on a trackpad or lift off it send a pixel or two, often the other way.
const WHEEL_LEAST_LEVELS = 0.02;
// The map covers most of the distance still to go in this time, so wheel
// notches run together into one movement.
const WHEEL_EASE_MS = 70;
// With the wheel still this long, the map settles on a quarter level.
const WHEEL_SETTLE_MS = 140;
// A turn this soon after the last one goes on from the exact level that one
// asked for, not from the step it settled on. So the thin end of a trackpad
// swipe, a pixel at a time, doesn't add a whole step for every pixel.
const WHEEL_SAME_TURN_MS = 700;
// On a long zoom the map redraws its lines and symbols on the way, after
// this many levels. Going out is sooner, since Leaflet has drawn lines only
// a little past the frame and the new ground would show without them.
const WHEEL_REDRAW_OUT = 0.5;
const WHEEL_REDRAW_IN = 1;

/* Whether this is a pinch back (fingers together) on a page that is itself
   magnified. It may have been magnified beside the map, and then the map can
   fill the whole screen, so the page must be able to shrink from here. */
function pinchesPageBack(event) {
  return event.ctrlKey && event.deltaY > 0 && !!window.visualViewport && window.visualViewport.scale > 1.01;
}

/* How many zoom levels one wheel event asks for (above 0: closer). */
function wheelLevels(event) {
  // Firefox may count lines or pages instead of pixels.
  const unit = event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? 800 : 1;
  const levels = -event.deltaY * unit * (event.ctrlKey ? PINCH_LEVELS_PER_PX : WHEEL_LEVELS_PER_PX);
  return Math.max(-WHEEL_MOST_LEVELS, Math.min(WHEEL_MOST_LEVELS, levels));
}

/*
  The zoom itself: the map glides toward the level the wheel asks for, and
  the place under the pointer stays under it. It always comes to rest on one
  of the map's own steps (zoomSnap, a quarter level), where the base map and
  its names are drawn sharp for that level (basemap.js).

  Leaflet has no public way to move a map a little on every frame, so this
  uses the same internal calls as Leaflet's own pinch zoom (_moveStart,
  _move with { pinch: true }, _moveEnd). They are safe here because the
  site carries its own copy of Leaflet (vendor/leaflet, 1.9.4); check them
  when that copy is updated. The plates redraw their labels and symbols on
  "zoomend" and "moveend", which come when the map settles and, on a long
  zoom, a few times on the way (WHEEL_REDRAW_OUT and WHEEL_REDRAW_IN).
*/
function wheelZoomer(map, smooth) {
  let frame = 0; // the next frame's number, or 0 when the map is still
  let asked = 0; // the exact zoom level the wheel has asked for so far
  let closer = true; // which way the last turn went
  let rested = null; // the level the last wheel zoom came to rest on, or a new one sets out from
  let point = null; // the pointer, in the map's pixels ...
  let place = null; // ... and the place on the ground under it
  let lastTurn = -Infinity;
  let slight = 0; // a turn that has yet to add up to WHEEL_LEAST_LEVELS
  let lastSlight = -Infinity;
  let lastFrame = 0;
  let drawn = 0; // the level the plate's lines and symbols were last drawn for
  let starting = false;

  const limit = (zoom) => Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), zoom));
  /* Never back against the way the wheel is turning. */
  const onward = (zoom) => (closer ? Math.max(zoom, map.getZoom()) : Math.min(zoom, map.getZoom()));
  /* The step to rest on: the first at or past the level asked for. */
  function restingLevel() {
    const snap = map.options.zoomSnap || 0.25;
    const steps = asked / snap;
    return onward(limit(snap * (closer ? Math.ceil(steps - 0.01) : Math.floor(steps + 0.01))));
  }

  /* Whether these levels carry on the last turn, the same way. */
  function goesOn(levels, now) {
    const sameTurn = frame || (now - lastTurn < WHEEL_SAME_TURN_MS && map.getZoom() === rested);
    return sameTurn && closer === (levels > 0);
  }
  /* A slow notch of 4 pixels (see WHEEL_LEAST_LEVELS) a moment after another
     would add up to nothing for a dozen notches, since the map rests on the
     next whole step each time. So after a pause it counts from that step,
     and each notch is felt. In a zoom, only a pause the map was drawn in
     counts: a busy page hears the events of one swipe late, too. */
  function feelNotch(event, levels, now) {
    const size = Math.abs(levels);
    const pause = (frame ? lastFrame : now) - lastTurn;
    const slowNotch = !event.ctrlKey && size >= WHEEL_LEAST_LEVELS && size < 1.5 * WHEEL_LEAST_LEVELS;
    if (slowNotch && pause > WHEEL_SETTLE_MS) asked = restingLevel();
  }
  /* A new turn so far: this event with the slight ones just before it, the same way. */
  function addSlight(levels, now) {
    if (now - lastSlight > WHEEL_SAME_TURN_MS || (slight > 0) !== (levels > 0)) slight = 0;
    lastSlight = now;
    slight += levels;
    return slight;
  }

  /* One wheel event on an awake map. */
  function turn(event) {
    if (!event.cancelable) return; // the browser has given this one to the page
    if (!frame && pinchesPageBack(event)) return;
    event.preventDefault(); // the page stays still
    let levels = wheelLevels(event);
    // Leaflet is in the middle of its own zoom (a double-click, a button).
    if (!levels || map._animatingZoom) return;
    const now = performance.now();
    if (goesOn(levels, now)) {
      feelNotch(event, levels, now);
    } else {
      levels = addSlight(levels, now);
      if (Math.abs(levels) < WHEEL_LEAST_LEVELS) return;
      rested = map.getZoom();
      asked = rested;
      closer = levels > 0;
    }
    slight = 0;
    asked = limit(asked + levels);
    lastTurn = now;
    const at = map.mouseEventToContainerPoint(event);
    // At rest: still short of the step the map rests on, or nowhere further to go.
    if (!frame && Math.abs(asked - map.getZoom()) < WHEEL_LEAST_LEVELS) return;
    if (!frame && restingLevel() === map.getZoom()) return;
    if (!smooth) {
      map.setZoomAround(at, restingLevel(), { animate: false });
      rested = map.getZoom();
      lastTurn = performance.now(); // (the time it took to draw is no pause)
      return;
    }
    if (!frame || !at.equals(point)) {
      point = at;
      place = map.containerPointToLatLng(at);
    }
    if (!frame) start(now);
  }

  function start(now) {
    map._stop(); // a drag's run-on, if any
    begin();
    lastFrame = now;
    frame = requestAnimationFrame(glide);
  }

  /* Tell the map's layers a zoom begins. */
  function begin() {
    drawn = map.getZoom();
    starting = true;
    map._moveStart(true);
    starting = false;
  }

  /* The map's center that keeps the same place under the pointer at this level. */
  function centerAt(zoom) {
    const fromCenter = point.subtract(map.getSize().divideBy(2));
    return map.unproject(map.project(place, zoom).subtract(fromCenter), zoom);
  }

  function glide() {
    const now = performance.now();
    const still = now - lastTurn > WHEEL_SETTLE_MS;
    const left = (still ? restingLevel() : onward(asked)) - map.getZoom();
    if (still && Math.abs(left) < 0.005) { finish(); return; }
    const zoom = map.getZoom() + left * (1 - Math.exp(-(now - lastFrame) / WHEEL_EASE_MS));
    map._move(centerAt(zoom), zoom, { pinch: true });
    if (Math.abs(zoom - drawn) >= (closer ? WHEEL_REDRAW_IN : WHEEL_REDRAW_OUT)) { end(); begin(); }
    lastFrame = now;
    frame = requestAnimationFrame(glide);
  }

  /* Come to rest now, on the step the wheel was heading for. */
  function finish() {
    if (!frame) return;
    stop();
    rested = restingLevel();
    map._move(centerAt(rested), rested);
    end();
  }
  /* Tell the map's layers the zoom is over. A plain "zoom" (no pinch) has
     the base map drop the drawings it stretched on the way. */
  function end() {
    map.fire("zoom");
    map._moveEnd(true);
  }
  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
  }

  // The page moved the map itself (fitted Missouri, say): give way to it.
  map.on("movestart", () => {
    if (starting || !frame) return;
    stop();
    end();
  });
  return { turn, finish, stop };
}

/*
  The atlas's scale bar, as the approved plates draw it (V2): "0", a bar of
  alternating navy and white quarters, the round length at its end and the
  unit ("miles", or "feet" on a map zoomed in to less than a mile). The
  length comes the way Leaflet's own scale finds it: the ground distance
  across 120 pixels at the map's middle height, rounded down to 1, 2, 3 or 5
  times a power of ten. Web maps stretch north to south, so the bar is
  measured again whenever the map moves. Decoration for sighted readers
  (the map's text and tables carry every distance), so hidden from screen
  readers. Looks: .at-scalebar in css/style.css.
  On a narrow map the credit at the lower right reaches the scale's corner;
  there the scale stands on the credit.
*/
const SCALE_MAX_PX = 120;

/* 1, 2, 3 or 5 times a power of ten, at most n (as Leaflet's scale rounds). */
function roundScaleLength(n) {
  const pow10 = 10 ** (String(Math.floor(n)).length - 1);
  const d = n / pow10;
  return pow10 * (d >= 10 ? 10 : d >= 5 ? 5 : d >= 3 ? 3 : d >= 2 ? 2 : 1);
}

function addAtlasScale(map) {
  const Scale = L.Control.extend({
    options: { position: "bottomleft" },
    onAdd() {
      this._box = L.DomUtil.create("div", "at-scalebar");
      this._box.setAttribute("aria-hidden", "true");
      map.on("move resize", this._update, this); // (a zoom is a move too)
      map.whenReady(this._update, this);
      const credit = map.attributionControl && map.attributionControl.getContainer();
      if (credit) {
        this._sizes = new ResizeObserver(() => this._clear(credit));
        for (const box of [credit, this._box, map.getContainer()]) this._sizes.observe(box);
      }
      return this._box;
    },
    onRemove() {
      map.off("move resize", this._update, this);
      if (this._sizes) this._sizes.disconnect();
    },
    _clear(credit) {
      const reaches = credit.getBoundingClientRect().left < this._box.getBoundingClientRect().right;
      this._box.style.marginBottom = reaches ? `${credit.offsetHeight + 2}px` : "";
    },
    _update() {
      const y = map.getSize().y / 2;
      if (!map.getSize().x) return;
      const meters = map.distance(map.containerPointToLatLng([0, y]), map.containerPointToLatLng([SCALE_MAX_PX, y]));
      const miles = meters / 1609.344;
      const inMiles = miles >= 1;
      const most = inMiles ? miles : meters * 3.2808399;
      const length = roundScaleLength(most);
      const width = Math.round((SCALE_MAX_PX * length) / most);
      const unit = inMiles ? (length === 1 ? "mile" : "miles") : "feet";
      const q = width / 4;
      const parts = [0, 1, 2, 3].map((i) => `<rect x="${(8 + i * q).toFixed(1)}" y="15.5" width="${q.toFixed(1)}" height="4" class="${i % 2 ? "at-scalebar__light" : "at-scalebar__dark"}"/>`).join("");
      const end = 8 + width;
      this._box.innerHTML = `<svg width="${end + 52}" height="24" viewBox="0 0 ${end + 52} 24" focusable="false">` +
        `${parts}<rect x="8" y="15.5" width="${width}" height="4" class="at-scalebar__edge"/>` +
        `<text x="8" y="12" text-anchor="middle">0</text>` +
        `<text x="${end}" y="12" text-anchor="middle">${length.toLocaleString("en-US")}</text>` +
        `<text x="${end + 8}" y="21">${unit}</text></svg>`;
    },
  });
  return new Scale().addTo(map);
}

/*
  The north arrow in the bottom right corner, above the credit, as the
  approved plates set it: a slim arrow with "N" under it. On these web
  maps north is straight up everywhere, so it never turns. Decoration,
  hidden from screen readers. Looks: .at-north in css/style.css.
*/
function addNorthArrow(map) {
  const North = L.Control.extend({
    options: { position: "bottomright" },
    onAdd() {
      const box = L.DomUtil.create("div", "at-north");
      box.setAttribute("aria-hidden", "true");
      box.innerHTML = '<svg width="16" height="34" viewBox="0 0 16 34" focusable="false">' +
        '<path d="M8 1 L12.5 17 L8 14 L3.5 17 Z" class="at-north__head"/><path d="M8 14 V19"/>' +
        '<text x="8" y="31" text-anchor="middle">N</text></svg>';
      return box;
    },
  });
  return new North().addTo(map);
}

/* Draw a finished report's map layers and zoom to them.
   extra (optional): { points: the scenario's points (other withdrawal
   points and the end use, drawn by drawScenario), line: the state line
   file, for the 30-mile band (drawBorderBand) }. The map zooms to fit the
   search radius, the river trace and every scenario point, so an end use
   outside Missouri is in view too. */
function drawResults(map, layerGroup, mapData, extra = {}) {
  layerGroup.clearLayers();
  const [lat, lon] = mapData.site;
  const extent = L.latLngBounds([[lat, lon], [lat, lon]]);
  if (extra.line) drawBorderBand(map, layerGroup, extra.line);
  if (extra.points) {
    const more = drawScenario(layerGroup, extra.points);
    if (more.isValid()) extent.extend(more);
  }
  const toLatLng = (coords) => coords.map((p) => [p[1], p[0]]);

  L.circle([lat, lon], {
    radius: mapData.radius_mi * 1609.344, color: COLORS.navy, weight: 2, fillColor: COLORS.navy,
    fillOpacity: 0.06, interactive: false,
  }).addTo(layerGroup);
  if (mapData.up_line && mapData.up_line.length > 1) {
    const line = L.polyline(toLatLng(mapData.up_line), { color: COLORS.blue, weight: 4, interactive: false }).addTo(layerGroup);
    extent.extend(line.getBounds());
  }
  if (mapData.down_line && mapData.down_line.length > 1) {
    const line = L.polyline(toLatLng(mapData.down_line), { color: COLORS.navy, weight: 4, dashArray: "8 6", interactive: false }).addTo(layerGroup);
    extent.extend(line.getBounds());
  }
  for (const point of mapData.points) {
    L.marker([point.lat, point.lon], { icon: shapeIcon(point.layer), keyboard: false, title: point.name || "" })
      .bindPopup(`${escapeHtml(point.name || "Unnamed")} (${LAYER_NAMES[point.layer] || point.layer}, ${escapeHtml(point.where)})`)
      .addTo(layerGroup);
  }
  // The site's ring goes above the symbols and round them, with nothing inside: a gage at the point shows, and opens, through it.
  // It is no wider than that takes, so a small search circle still shows around it.
  if (!map.getPane("survey-site")) map.createPane("survey-site").style.zIndex = "610";
  L.circleMarker([lat, lon], { pane: "survey-site", radius: 11.5, color: COLORS.red, weight: 2.5, fill: false })
    .bindPopup("Site").addTo(layerGroup);
  // Make sure the whole radius circle is in view too.
  extent.extend(L.latLng(lat, lon).toBounds(mapData.radius_mi * 2 * 1609.344));
  map.fitBounds(extent.pad(0.08), { animate: false });
}

/*
  The scenario's other points: withdrawal points 2 to 5 (a red square with
  the point's number) and the end use (a dashed red ring), with a dotted
  red line from the main withdrawal point (the site) to the end use. The
  end use may be outside Missouri. Every point is also listed, with its
  distances, in the report's "Scenario and border" tables.
  points: the survey's scenario points ({ label, role, lat, lon, main }).
  Returns the area they cover, so the map can zoom to fit them.
*/
function drawScenario(layerGroup, points) {
  const extent = L.latLngBounds([]);
  const main = (points || []).find((p) => p.main) || null;
  for (const point of points || []) {
    if (point.main || !Number.isFinite(point.lat) || !Number.isFinite(point.lon)) continue;
    extent.extend([point.lat, point.lon]);
    if (point.role === "end_use") {
      if (main) {
        L.polyline([[main.lat, main.lon], [point.lat, point.lon]], {
          color: COLORS.red, weight: 2.5, dashArray: "1 7", lineCap: "round", interactive: false,
        }).addTo(layerGroup);
      }
      L.marker([point.lat, point.lon], { icon: L.divIcon({ html: LEGEND_ITEMS.find((i) => i.key === "end_use").svg, className: "map-symbol", iconSize: [20, 20], iconAnchor: [10, 10] }), keyboard: false, title: "End use, as entered" })
        .bindPopup("End use, as entered").addTo(layerGroup);
    } else {
      // The point's number ("2" for "Withdrawal 2") inside its square.
      const number = String(point.label || "").replace(/\D+/g, "") || "";
      const svg = `<svg viewBox="0 0 22 22" width="22" height="22" aria-hidden="true" focusable="false"><rect x="2" y="2" width="18" height="18" fill="#fff" stroke="${COLORS.red}" stroke-width="2.5"/><text x="11" y="15.5" text-anchor="middle" font-size="12" font-weight="700" fill="${COLORS.navy}" font-family="Archivo, Arial, sans-serif">${escapeHtml(number)}</text></svg>`;
      L.marker([point.lat, point.lon], { icon: L.divIcon({ html: svg, className: "map-symbol", iconSize: [22, 22], iconAnchor: [11, 11] }), keyboard: false, title: point.label || "Withdrawal point" })
        .bindPopup(escapeHtml(point.label || "Withdrawal point")).addTo(layerGroup);
    }
  }
  return extent;
}

/*
  The band 30 miles wide on each side of Missouri's state line, as a pale
  navy tint (drawn under the survey's symbols). It is the area within 30
  miles of the line: circles of 30 miles drawn along the whole line, every
  2 miles or less, joined into one shape (where circles overlap, the fill
  is not darker, because the shape's "nonzero" fill joins them). Circles
  are measured on the ground, so the band's edge is within about a tenth
  of a mile of 30 miles. The exact distance of every point is in the
  report's tables; the band is a picture of the rule's 30 miles.
  line: the state line file (missouri_line.geojson, or the simpler
  missouri_outline.geojson). Returns the layer, or null.
*/
const BAND_MILES = 30;
/* Shade the area within `miles` of Missouri's state line, on both sides, from the line's pieces
   (line: the state line as GeoJSON). */
function drawBorderBand(map, layerGroup, line, miles = BAND_MILES) {
  const chains = [];
  for (const feature of (line && line.features) || []) {
    const g = feature.geometry || {};
    if (g.type === "LineString") chains.push(g.coordinates);
    else if (g.type === "MultiLineString") chains.push(...g.coordinates);
    else if (g.type === "Polygon") chains.push(g.coordinates[0]);
    else if (g.type === "MultiPolygon") for (const poly of g.coordinates) chains.push(poly[0]);
  }
  if (!chains.length) return null;
  const MILES_PER_DEGREE_LAT = 69.05;
  const STEP_MILES = 2;
  const rings = [];
  // One circle of `miles` around a point, as a ring of 36 corners, all drawn
  // in the same direction (so the nonzero fill joins them).
  const circle = (lat, lon) => {
    const ring = [];
    const dLat = miles / MILES_PER_DEGREE_LAT;
    const dLon = miles / (MILES_PER_DEGREE_LAT * Math.cos(lat * Math.PI / 180));
    for (let i = 0; i < 36; i += 1) {
      const a = (i / 36) * 2 * Math.PI;
      ring.push([lat + dLat * Math.sin(a), lon + dLon * Math.cos(a)]);
    }
    return ring;
  };
  for (const chain of chains) {
    let carried = STEP_MILES; // miles walked since the last circle
    for (let i = 0; i < chain.length; i += 1) {
      const [lon, lat] = chain[i];
      if (i === 0) { rings.push(circle(lat, lon)); carried = 0; continue; }
      const [lon0, lat0] = chain[i - 1];
      const dx = (lon - lon0) * MILES_PER_DEGREE_LAT * Math.cos(lat * Math.PI / 180);
      const dy = (lat - lat0) * MILES_PER_DEGREE_LAT;
      const length = Math.hypot(dx, dy);
      // Circles along this piece of line, every STEP_MILES.
      let at = STEP_MILES - carried;
      while (at <= length) {
        const share = at / length;
        rings.push(circle(lat0 + (lat - lat0) * share, lon0 + (lon - lon0) * share));
        at += STEP_MILES;
      }
      carried = length - (at - STEP_MILES);
    }
  }
  // Its own layer of the map, above the faded neighboring states and
  // below the river, the radius and every symbol.
  if (!map.getPane("survey-band")) {
    const pane = map.createPane("survey-band");
    pane.style.zIndex = "397";
    pane.style.pointerEvents = "none";
  }
  return L.polygon(rings, {
    pane: "survey-band", stroke: false, fillColor: COLORS.navy, fillOpacity: 0.08, fillRule: "nonzero",
    interactive: false, smoothFactor: 1.5,
  }).addTo(layerGroup);
}

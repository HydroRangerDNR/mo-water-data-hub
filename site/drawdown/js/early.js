// Runs in the page's <head>, before anything is drawn: works out which screen the address asks for, so that screen's
// files start loading together and its first picture shows at once. It was an inline script; it is its own file so the
// page's security policy (script-src 'self', index.html) can forbid every inline script.
// A plain script, not a module, because it must run before the page body is read.
(function () {
  "use strict";
  var screen = (/^#\/(site|report|notes)/.exec(location.hash) || [])[1] || "home", root = document.documentElement;
  root.dataset.first = screen;

  /** Asks the browser for a file early. A stylesheet holds the first paint until it is in, so nothing shows unstyled. */
  function early(rel, href, as) {
    var l = document.createElement("link");
    l.rel = rel; l.href = href;
    if (as) l.as = as;
    if (as === "fetch") l.crossOrigin = "anonymous";
    if (rel === "stylesheet") { l.dataset.screenCss = ""; l.setAttribute("blocking", "render"); }
    document.head.append(l);
  }
  var each = function (list, fn) { list.split(" ").forEach(function (f) { if (f) fn(f); }); };

  early("stylesheet", "css/" + screen + ".css");
  if (screen === "site") early("preload", "css/block.css", "style");
  // The frame and the store, which every screen needs.
  each("main store answers lib/files lib/draft lib/format lib/units lib/dial lib/rocks lib/symbols lib/screen lib/put", function (f) { early("modulepreload", "js/" + f + ".js"); });
  // The engine, which the store loads at once.
  each("site assess likely units column method pumpedwell values capacity wellunits wells locate valleyedges names ensemble drawdown riverbed thinning pumpingwell boundaries stream film wellfunctions",
    function (f) { early("modulepreload", "engine/" + f + ".js"); });
  // The screen's own modules.
  each({
    home: "home/home home/data home/solid home/plan home/tiles home/names home/questions home/ruler home/table",
    site: "site/site site/block site/block-engraved site/engrave site/block-land site/time site/ledger site/how site/more site/compare site/findings site/deeper"
  }[screen] || "", function (f) { early("modulepreload", "js/" + f + ".js"); });
  // The statewide screen's ground: shapes, county lines, relief and the rock lens.
  if (screen === "home") {
    each("js/home/made/shapes.json js/home/made/counties.bin.gz data/lens/index.json", function (f) { early("preload", f, "fetch"); });
    early("preload", "js/home/made/relief.webp", "image");
  }
})();

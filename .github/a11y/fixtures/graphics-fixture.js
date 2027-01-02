/*
  Fills the graphics test page (graphics-fixture.html) from
  graphics-fixture.json: one call to each HubGraphics function, the
  "not available" cases, and the saved-surveys panel. Adds
  <span id="app-ready"> when done, as the website does, so the checks know
  when to start.
*/
"use strict";

(async function () {
  const data = await (await fetch("graphics-fixture.json", { cache: "no-store" })).json();
  const g = data.graphics;
  const G = window.HubGraphics;
  const R = window.HubReviews;
  // Put one drawn piece into its place on the page.
  const put = (name, node) => document.querySelector(`[data-graphic="${name}"]`).append(node);

  put("border", G.borderRuler(g.border));
  put("profile", G.riverProfile(g.profile));
  put("flow", G.flowContext(g.flow));
  put("flow-variant", G.flowContext(data.variants.flow_summer_no_series));
  put("wells", G.wellsByBand(g.wells_bands));
  // The survey's drawdown graphics (drawdownPlan, drawdownSection, drawdownTable) left js/graphics.js when section 7.4
  // moved to the shared drawdown engine (js/survey-drawdown.js, DEC-86); Drawdown's own scan covers that section.
  put("evidence", G.evidenceBoard(g.evidence, { level: 3 }));
  // Missing parts read "not available" with the reason.
  put("missing", G.riverProfile(null));
  // Saved surveys: the panel (save, open, recent list) and a comparison.
  put("reviews", R.panel({
    level: 3,
    getPackage: () => data.review.package,
    onOpen: () => {},
  }));
  put("diff", R.renderDiff(data.review.diff));

  if (document.fonts && document.fonts.ready) await document.fonts.ready;
  G.redrawAll();
  const ready = document.createElement("span");
  ready.id = "app-ready";
  ready.hidden = true;
  document.body.append(ready);
})();

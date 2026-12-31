/*
  The draft notices, written in one place for the whole hub.

  Every page of the hub is a draft. Other code reads these three values
  (HubDraft.SITE, HubDraft.DRAWDOWN and HubDraft.AGREEMENT_VERSION) and never
  retypes the sentences. Keep the three names: other parts of the site and
  scripts/check_all.sh look for them.

  SITE: the sitewide label, for the header or footer and the About plate.
  The four pages that show the agreement box (index.html, report.html,
  drawdown/index.html and packet/packet.html) repeat it word for word in
  their <noscript> notice, because a visitor without JavaScript cannot read
  this file. If SITE changes, change those four copies too;
  tests/ui/test_agreement.py checks that they match.

  DRAWDOWN: the drawdown tool's sentence, set word for word by the project
  brief. It must appear on every drawdown view, the Site survey's drawdown
  section (7.4) and every report page. Do not edit it.

  AGREEMENT_VERSION: the version of the first-visit agreement box. Its
  wording is in js/agreement.js. Change this value only when that wording
  changes; every visitor is then asked to agree again, because the box
  compares this value with the one saved in their browser.

  Owner: survey-packet (see ARCHITECTURE.md).
*/
"use strict";

window.HubDraft = Object.freeze({
  // The sitewide label (also the <noscript> notice on each page).
  SITE: "DRAFT. This site is a draft built from public data. It is not to be used for any purpose yet.",
  // The exact drawdown sentence. Do not edit.
  DRAWDOWN: "DRAFT. This drawdown tool is still being built and checked. Its results are not to be used for any purpose yet.",
  // The version of the first-visit agreement (js/agreement.js).
  AGREEMENT_VERSION: "2026-12-31.1",
});

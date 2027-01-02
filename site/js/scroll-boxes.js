/*
  Tables in a box that scrolls sideways (or down) when it is too small for them.

  A box with something to scroll takes a Tab stop, so the arrow keys can scroll it; a box with nothing to scroll takes none,
  so the Tab key doesn't stop at every table. The pages write tabindex="0" on every such box, and this file takes it off
  while the whole table fits. It also gives the box's width to the styles (--frame), which keep the table's title inside
  the part on screen (css/style.css).

  On report.html and the methods page the script's own tag says data-watch, and the whole page is watched. The Site survey
  and About call HubScrollBoxes.watch(their section), so the other tabs' maps are not. Drawdown's reopened run imports this
  file (drawdown/js/run/receipt-bridge.js), where there is no tag, and watches its own panel.
*/
"use strict";

window.HubScrollBoxes = (function () {
  const BOXES = ".table-wrap, .about-table, .mt-table, .rc__scroll";

  // Runs when a box or its table first has a size and each time either one changes.
  const sizes = new ResizeObserver((entries) => {
    for (const box of new Set(entries.map((entry) => entry.target.closest(BOXES)))) if (box) fit(box);
  });

  function fit(box) {
    const scrolls = box.scrollWidth > box.clientWidth + 1 || box.scrollHeight > box.clientHeight + 1;
    if (scrolls) box.tabIndex = 0;
    else if (box !== document.activeElement) box.removeAttribute("tabindex");   // never from under the keyboard
    box.style.setProperty("--frame", `${box.clientWidth}px`);
  }

  /* Look after every table box in root, now and as they are added. */
  function watch(root) {
    const add = (node) => {
      if (!(node instanceof Element)) return;
      for (const box of [...(node.matches(BOXES) ? [node] : []), ...node.querySelectorAll(BOXES)]) {
        sizes.observe(box);
        const table = box.querySelector("table");
        if (table) sizes.observe(table);
      }
    };
    add(root);
    // A box keeps its Tab stop while it has the keyboard, so it is looked at again once the keyboard has moved on.
    root.addEventListener("focusout", ({ target }) => { if (target.matches(BOXES)) setTimeout(() => fit(target), 0); });
    new MutationObserver((changes) => changes.forEach((change) => change.addedNodes.forEach(add))).observe(root, { childList: true, subtree: true });
  }

  if (document.currentScript?.hasAttribute("data-watch")) watch(document.body);
  return { watch };
})();

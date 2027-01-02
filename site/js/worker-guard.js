/*
  Keeps a Worker to this site's own files. Loaded before anything else by
  each of the site's Workers: js/engine-worker.js (the Site survey's Python),
  drawdown/js/answer-worker.js and drawdown/js/site/elsewhere-worker.js.

  Why: a page's security policy is written in the page, and a Worker is a
  file of its own, which that policy does not reach. (A web server can send a
  policy with the file; GitHub Pages cannot.) So a request to any other
  website is refused here instead. This does not cover import(), which a
  script cannot replace: the Workers import only files of this site.
*/
"use strict";

const ask = globalThis.fetch;
globalThis.fetch = (what, options) => {
  const address = new URL(what instanceof Request ? what.url : what, globalThis.location.href);
  if (address.origin === globalThis.location.origin) return ask(what, options);
  return Promise.reject(new TypeError(`Refused: this site's Workers ask only this site, not ${address.origin}.`));
};
for (const name of ["XMLHttpRequest", "WebSocket", "EventSource", "WebTransport"]) globalThis[name] = undefined;

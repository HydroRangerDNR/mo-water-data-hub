// Runs the hub's service worker (site/sw.js) in Node.js with a stand-in browser, and reports every address it saves.
//
//   node scripts/checks/sw_harness.mjs site/sw.js
//
// Why: Drawdown (drawdown/) must never be saved for offline use. Reading sw.js for the word "drawdown" cannot prove
// that; running it can. This file plays the browser: it loads sw.js, sends it the install and activate events, then
// asks it for Drawdown pages, scripts and data (online and with no connection) and for a few hub files, and records
// every answer it saves in its caches. It prints one JSON object: { saved: [addresses], answered: [...], errors: [...] }.
// The check (offline_exclusions.py) fails if any saved address is under drawdown/. Nothing here reaches the network:
// the stand-in fetch answers every request itself.

import { readFileSync } from "node:fs";
import vm from "node:vm";

const SITE = "https://hub.example.test/mo-water-data-hub/";
const file = process.argv[2];
if (!file) { console.error("usage: node sw_harness.mjs path/to/sw.js"); process.exit(2); }

let online = true;
const fetched = [];
const errors = [];

/** An address as a full URL, read the way a service worker reads it (relative to the worker's own address). */
const full = (input) => new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, `${SITE}sw.js`).href;

/** Request, but relative addresses work as they do in a service worker. Modes a script may not set are kept aside. */
class WorkerRequest extends Request {
  constructor(input, init = {}) {
    const { mode, ...rest } = init;
    super(typeof input === "string" || input instanceof URL ? full(input) : input, rest);
    Object.defineProperty(this, "mode", { value: mode ?? "cors" });
  }
}

/** A stand-in for fetch: answers every address with a small file, or fails when "offline". */
async function fakeFetch(input) {
  const url = full(input);
  fetched.push(url);
  if (!online) throw new TypeError("Failed to fetch (the harness is offline)");
  return new Response(`stand-in for ${url}`, { status: 200, headers: { "Content-Type": "text/plain" } });
}

/** One saved-copies store (Cache), keyed by full address. */
class FakeCache {
  constructor() { this.entries = new Map(); }
  key(request, options = {}) { const url = new URL(full(request)); if (options.ignoreSearch) url.search = ""; return url.href; }
  async put(request, response) { this.entries.set(this.key(request), response); }
  async add(request) { const response = await fakeFetch(request); if (!response.ok) throw new TypeError("bad status"); await this.put(request, response); }
  async addAll(requests) { for (const request of requests) await this.add(request); }
  async match(request, options = {}) {
    if (!options.ignoreSearch) return this.entries.get(this.key(request))?.clone();
    for (const [key, response] of this.entries) if (this.key(key, options) === this.key(request, options)) return response.clone();
    return undefined;
  }
  async delete(request) { return this.entries.delete(this.key(request)); }
  async keys() { return [...this.entries.keys()].map((url) => new WorkerRequest(url)); }
}

/** CacheStorage: the named stores. */
const stores = new Map();
const caches = {
  async open(name) { if (!stores.has(name)) stores.set(name, new FakeCache()); return stores.get(name); },
  async has(name) { return stores.has(name); },
  async delete(name) { return stores.delete(name); },
  async keys() { return [...stores.keys()]; },
  async match(request, options) { for (const store of stores.values()) { const hit = await store.match(request, options); if (hit) return hit; } return undefined; },
};

const listeners = {};
const self = {
  location: new URL(`${SITE}sw.js`),
  registration: { scope: SITE },
  addEventListener: (type, handler) => { (listeners[type] ??= []).push(handler); },
  skipWaiting: async () => {},
  clients: { claim: async () => {}, matchAll: async () => [] },
};

const context = vm.createContext({
  self, caches, fetch: fakeFetch, Request: WorkerRequest, Response, Headers, URL, URLSearchParams,
  console, setTimeout, clearTimeout, TextEncoder, TextDecoder, Blob, AbortController, structuredClone,
});
context.globalThis = context;
self.caches = caches;
self.fetch = fakeFetch;

vm.runInContext(readFileSync(file, "utf8"), context, { filename: file });

/** Sends one event to the worker and waits for everything it started. */
async function dispatch(type, extra = {}) {
  const waits = [];
  let answer = null;
  const event = { type, ...extra, waitUntil: (p) => waits.push(Promise.resolve(p)), respondWith: (p) => { answer = Promise.resolve(p); } };
  for (const handler of listeners[type] ?? []) handler(event);
  let response = null;
  if (answer) { try { response = await answer; } catch (error) { response = { error: String(error) }; } }
  for (const wait of waits) { try { await wait; } catch (error) { errors.push(`${type}: ${error}`); } }
  return { answered: Boolean(answer), status: response?.status ?? null, error: response?.error ?? null };
}

/** A fetch event's request, as a page would send it. */
const asked = (path, mode) => ({ url: `${SITE}${path}`, method: "GET", mode, headers: new Headers(), destination: mode === "navigate" ? "document" : "script" });

const DRAWDOWN = [
  ["drawdown/index.html", "navigate"], ["drawdown/", "navigate"], ["drawdown", "navigate"], ["drawdown/methods.html", "navigate"],
  ["drawdown/js/main.js", "cors"], ["drawdown/engine/index.js", "cors"], ["drawdown/css/shell.css", "no-cors"],
  ["drawdown/data/grid/index.json", "cors"], ["drawdown/data/values/county_values.json", "cors"], ["drawdown/data/wells/8_15.json", "cors"],
];
const HUB = [["index.html", "navigate"], ["data/lakes.geojson", "cors"], ["js/shell.js", "no-cors"]];

const answered = [];
try {
  await dispatch("install");
  await dispatch("activate");
  for (const state of ["online", "offline"]) {
    online = state === "online";
    for (const [path, mode] of [...DRAWDOWN, ...HUB]) answered.push({ path, mode, state, ...(await dispatch("fetch", { request: asked(path, mode), clientId: "", resultingClientId: "" })) });
  }
} catch (error) {
  errors.push(String(error && error.stack || error));
}

const saved = [];
for (const [name, store] of stores) for (const url of store.entries.keys()) saved.push({ cache: name, url, path: url.startsWith(SITE) ? url.slice(SITE.length) : url });
console.log(JSON.stringify({ site: SITE, saved, answered, fetched: fetched.length, errors }));

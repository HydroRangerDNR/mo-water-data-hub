// The run receipt: a link that carries one run (a Site survey or a drawdown
// site result) so the same run can be reopened, printed or checked again
// later, with nothing stored on any server. See ARCHITECTURE.md, section 7.3.
//
// A run is a plain object:
//   { kind: "survey" | "drawdown",
//     title,            optional words for the place, such as "Marmaton River, Vernon County"
//     made,             when the run was made, an ISO date and time ("2026-12-30T22:15:00Z")
//     engine_version, values_version,   the versions that made the numbers (null when not used)
//     inputs,           what the person asked for, keyed by short names (lat, lon, rate_gpd, days ...)
//     results,          the key results only, keyed by short names; never whole arrays of grid
//                       cells or every well on record, so the link stays short
//     data_dates,       { data name: the date the data describe or were read }
//     sources,          [ { name, url, date } ], each source by its report name
//     labels }          optional { "results.some_key": "Words for the packet" }
//
// The receipt (the value of r) is "<mark>.<body>":
//   mark "z": body is base64url of the deflate-raw compressed JSON (CompressionStream);
//   mark "j": body is base64url of the plain JSON, for browsers without CompressionStream.
// The JSON is { "v": 1, "sum": <check number>, "run": <the run> }. The check number
// is the first 16 hex digits of the SHA-256 of the run, so a link that was cut short
// or changed in copying is reported plainly instead of opening a wrong run.
//
// Owner: survey-packet.

export const RECEIPT_FORMAT = 1;
export const KINDS = Object.freeze(["survey", "drawdown"]);
// A typical run should give a link under about this many characters, so it
// survives email and chat programs (tests/packet/receipt.test.mjs checks it).
export const LINK_TARGET_CHARS = 6000;
// The longest receipt this page will read: ten times a typical run's link.
// A receipt can come from anyone, and a short compressed text can unpack to
// gigabytes, which freezes or crashes the tab. So a longer receipt is called
// damaged before anything is decoded, and no receipt is unpacked past
// MAX_RUN_BYTES (1 MB, about 100 times a typical run). makeReceipt never
// makes a link that this page would refuse.
export const MAX_RECEIPT_CHARS = 10 * LINK_TARGET_CHARS;
export const MAX_RUN_BYTES = 1024 * 1024;

const MARK_DEFLATE = "z";
const MARK_PLAIN = "j";
const SUM_DIGITS = 16;
// The site's top folder: this file lives in <site>/packet/.
const SITE_ROOT = new URL("../", import.meta.url);

/** A receipt that cannot be read or made. reason: "missing" | "damaged" | "version" | "unsupported" | "too-large" (making only). */
export class ReceiptError extends Error {
  constructor(message, reason) {
    super(message);
    this.name = "ReceiptError";
    this.reason = reason;
  }
}

const DAMAGED = "This run receipt link is damaged or incomplete, so the run cannot be opened. " +
  "Long links are sometimes cut short or broken when they are copied or emailed. " +
  "Copy the whole link again from the review packet or the message it came in.";
const MISSING = "This address has no run receipt in it. Open a review packet from the Review packet button " +
  "on a Site survey report or a drawdown site result.";
const NO_UNPACKING = "This browser cannot unpack the compressed run receipt in this link. " +
  "Open it in a current version of Chrome, Edge, Firefox or Safari.";
const TOO_LONG = "This run receipt is longer than any run this site makes, so it is not opened. " +
  "Copy the link again from the review packet or the message it came in.";
/**
 * Said beside every check number (the packet, and both reopened-run panels).
 * The check number is worked out from the run itself, so anyone can make a
 * receipt with any numbers and a valid check number. It is not a signature.
 */
export const CHECK_NUMBER_NOTE = "The check number shows the link arrived whole. It does not show who made the run " +
  "or that these numbers came from this site. Re-check with today's data works them out again.";
const TOO_BIG_TO_MAKE = "This run holds too much to carry in a run receipt link, so no receipt was made.";

// ---- Addresses -----------------------------------------------------------------------

/** Where a run reopens, relative to the site's top folder. recheck: also run it again with today's data. */
export function runAddress(kind, r, { recheck = false } = {}) {
  if (!KINDS.includes(kind)) throw new TypeError(`A run's kind must be "survey" or "drawdown", not ${JSON.stringify(kind)}.`);
  const page = kind === "survey" ? "index.html#/survey" : "drawdown/index.html#/site";
  return `${page}?run=${r}${recheck ? "&recheck=1" : ""}`;
}

/** The printable packet's address, relative to the site's top folder. */
export function packetAddress(r) {
  return `packet/packet.html#r=${r}`;
}

/** A full address from one relative to the site's top folder. */
export function siteUrl(relative, base = SITE_ROOT) {
  return new URL(relative, base).href;
}

/** Every address that belongs to one run: { r, sum, receipt, open, recheck, packet } (full addresses). */
export async function receiptLinks(run, { base = SITE_ROOT, compress = true } = {}) {
  const { r, sum } = await encode(run, { compress });
  return linksFor(run.kind, r, { base, sum });
}

/** The same addresses for a receipt already in hand (the packet page has one in its address). */
export function linksFor(kind, r, { base = SITE_ROOT, sum = null } = {}) {
  const open = siteUrl(runAddress(kind, r), base);
  return {
    r,
    sum,
    receipt: open,  // the receipt link is the address that reopens the run
    open,
    recheck: siteUrl(runAddress(kind, r, { recheck: true }), base),
    packet: siteUrl(packetAddress(r), base),
  };
}

// ---- Making and reading a receipt ------------------------------------------------------

/** The run receipt link for a run: the full address that reopens it. Returns a Promise. */
export async function makeReceipt(run, { base = SITE_ROOT, compress = true } = {}) {
  const r = await encodeRun(run, { compress });
  return siteUrl(runAddress(run.kind, r), base);
}

/**
 * The run held in an address (a receipt link, an app address with run=, a
 * packet address with r=, or the bare receipt). Returns a Promise of the run;
 * throws a ReceiptError with a plain message when it cannot be read.
 */
export async function readReceipt(address) {
  const r = receiptFrom(address);
  if (!r) throw new ReceiptError(MISSING, "missing");
  return decodeRun(r);
}

/** The receipt part of an address (the value of run= or r=), tidied, or null when there is none. */
export function receiptFrom(address) {
  if (address === null || address === undefined) return null;
  let text = String(typeof address === "object" && "href" in address ? address.href : address).trim();
  const bare = /^[a-z]\.[A-Za-z0-9_\-\s]/.test(text);
  if (!bare) {
    const found = /[?#&](?:run|r)=([^&#]*)/.exec(text);
    if (!found) return null;
    text = found[1];
  }
  try { text = decodeURIComponent(text); } catch { /* left as it is; a bad escape shows up as damage below */ }
  // A link broken across lines in an email, or with a period or bracket after
  // it, still reads: only the receipt's own letters are kept. The check number
  // still catches any real damage.
  const mark = text.charAt(0);
  const body = text.slice(2).replace(/[^A-Za-z0-9_-]/g, "");
  if (!mark || text.charAt(1) !== ".") return text.replace(/\s/g, "") || null;
  return `${mark}.${body}`;
}

/** The receipt (value of r) for a run. Returns a Promise. compress: false forces the plain form. */
export async function encodeRun(run, { compress = true } = {}) {
  return (await encode(run, { compress })).r;
}

/** The receipt and the run's check number together. */
async function encode(run, { compress }) {
  const clean = normalizeRun(run);
  const sum = await receiptChecksum(clean);
  let bytes = utf8(JSON.stringify({ v: RECEIPT_FORMAT, sum, run: clean }));
  // A run the reader below would refuse is never made into a link.
  if (bytes.length > MAX_RUN_BYTES) throw new ReceiptError(TOO_BIG_TO_MAKE, "too-large");
  let mark = MARK_PLAIN;
  if (compress && canUse("CompressionStream")) {
    bytes = await pipeBytes(bytes, new CompressionStream("deflate-raw"));
    mark = MARK_DEFLATE;
  }
  const r = `${mark}.${toBase64url(bytes)}`;
  if (r.length > MAX_RECEIPT_CHARS) throw new ReceiptError(TOO_BIG_TO_MAKE, "too-large");
  return { r, sum };
}

/** The run in a receipt (value of r). Returns a Promise; throws ReceiptError. */
export async function decodeRun(r) {
  const text = String(r || "").trim();
  // Checked first, before any decoding, so an oversized link costs nothing.
  if (text.length > MAX_RECEIPT_CHARS) throw new ReceiptError(TOO_LONG, "damaged");
  const mark = text.charAt(0);
  if (text.charAt(1) !== "." || (mark !== MARK_DEFLATE && mark !== MARK_PLAIN)) throw new ReceiptError(DAMAGED, "damaged");
  let bytes;
  try { bytes = fromBase64url(text.slice(2)); } catch { throw new ReceiptError(DAMAGED, "damaged"); }
  if (mark === MARK_DEFLATE) {
    if (!canUse("DecompressionStream")) throw new ReceiptError(NO_UNPACKING, "unsupported");
    try { bytes = await unpackBytes(bytes, MAX_RUN_BYTES); } catch { throw new ReceiptError(DAMAGED, "damaged"); }
  }
  if (bytes.length > MAX_RUN_BYTES) throw new ReceiptError(DAMAGED, "damaged");
  let envelope;
  try { envelope = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); } catch { throw new ReceiptError(DAMAGED, "damaged"); }
  if (!isPlainObject(envelope)) throw new ReceiptError(DAMAGED, "damaged");
  if (envelope.v !== RECEIPT_FORMAT) {
    if (Number.isInteger(envelope.v) && envelope.v > RECEIPT_FORMAT) {
      throw new ReceiptError(`This run receipt was made by a newer version of the site (receipt format ${envelope.v}). ` +
        `This page reads format ${RECEIPT_FORMAT}. Open the link on the current site.`, "version");
    }
    throw new ReceiptError(DAMAGED, "damaged");
  }
  if (runProblem(envelope.run)) throw new ReceiptError(DAMAGED, "damaged");
  if (typeof envelope.sum !== "string" || envelope.sum !== await receiptChecksum(envelope.run)) throw new ReceiptError(DAMAGED, "damaged");
  return envelope.run;
}

// ---- The run itself --------------------------------------------------------------------

/** What is wrong with a run, in plain words, or "" when it can be carried. */
function runProblem(run) {
  if (!isPlainObject(run)) return "A run must be an object.";
  if (!KINDS.includes(run.kind)) return `A run's kind must be "survey" or "drawdown", not ${JSON.stringify(run.kind)}.`;
  if (!isPlainObject(run.inputs)) return "A run needs its inputs as an object.";
  if (!isPlainObject(run.results)) return "A run needs its results as an object.";
  if (run.data_dates !== undefined && run.data_dates !== null && !isPlainObject(run.data_dates)) return "A run's data dates must be an object.";
  if (run.sources !== undefined && run.sources !== null && !Array.isArray(run.sources)) return "A run's sources must be a list.";
  if (run.labels !== undefined && run.labels !== null && !isPlainObject(run.labels)) return "A run's labels must be an object.";
  return "";
}

/**
 * The run as a reader of the receipt will get it back: the known parts in a
 * fixed order, missing parts filled with "nothing" (null, {} or []), and the
 * JSON rules applied (an undefined value is left out, a number that is not
 * finite becomes null, which every page shows as "not available").
 */
export function normalizeRun(run) {
  const problem = runProblem(run);
  if (problem) throw new TypeError(problem);
  const { kind, title, made, engine_version, values_version, inputs, results, data_dates, sources, labels, ...rest } = run;
  const shaped = {
    kind,
    title: title ?? null,
    made: made ?? null,
    engine_version: engine_version ?? null,
    values_version: values_version ?? null,
    inputs,
    results,
    data_dates: data_dates ?? {},
    sources: sources ?? [],
    ...(labels ? { labels } : {}),
    ...rest,
  };
  return JSON.parse(JSON.stringify(shaped));
}

/**
 * The run's check number: the first 16 hex digits of the SHA-256 of the run
 * written as JSON with its keys in sorted order (so the order a page happened
 * to build the run in does not matter). Returns a Promise of a string.
 */
export async function receiptChecksum(run) {
  const bytes = utf8(canonicalJson(run));
  const subtle = globalThis.crypto && globalThis.crypto.subtle;
  // crypto.subtle is missing on pages not served over https (or localhost);
  // the plain version below gives the same answer there.
  const digest = subtle ? new Uint8Array(await subtle.digest("SHA-256", bytes)) : plainSha256(bytes);
  return toHex(digest).slice(0, SUM_DIGITS);
}

/** JSON with every object's keys sorted, so the same run always gives the same text. */
export function canonicalJson(value) {
  return JSON.stringify(value, (key, v) => (isPlainObject(v)
    ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]]))
    : v));
}

// ---- Small helpers ----------------------------------------------------------------------

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** True when the browser has the stream (CompressionStream or DecompressionStream) and it knows deflate-raw. */
function canUse(name) {
  const Stream = globalThis[name];
  if (typeof Stream !== "function") return false;
  try { new Stream("deflate-raw"); return true; } catch { return false; }
}

/** Sends bytes through a compression stream (used only for runs this page made itself). */
async function pipeBytes(bytes, stream) {
  const out = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

// How much of a receipt is fed to the unpacker at a time. Deflate unpacks at
// most about 1,000 times its size, so one slice can never give much more than
// 1 MB before the size is checked again.
const UNPACK_SLICE = 1024;

/**
 * Unpacks deflate-raw bytes, stopping with an error as soon as the output
 * passes limit bytes, so a small receipt that unpacks to gigabytes is
 * refused after about a megabyte of work instead of freezing the tab.
 */
async function unpackBytes(bytes, limit) {
  let at = 0;
  // The input is handed over a slice at a time, only as the unpacker asks for more.
  const input = new ReadableStream({
    pull(controller) {
      if (at >= bytes.length) { controller.close(); return; }
      controller.enqueue(bytes.slice(at, at + UNPACK_SLICE));
      at += UNPACK_SLICE;
    },
  }, { highWaterMark: 1 });
  const reader = input.pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      reader.cancel().catch(() => {});
      throw new Error("The receipt unpacks to more than a run can hold.");
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}

function utf8(text) {
  return new TextEncoder().encode(text);
}

function toHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** base64url: base64 with - and _ for + and /, and no = padding, so it is safe in an address. */
export function toBase64url(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The bytes in a base64url text. Throws on text that cannot be base64url. */
export function fromBase64url(text) {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) throw new Error("not base64url");
  const base64 = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

// ---- SHA-256 without crypto.subtle -------------------------------------------------------
// The standard algorithm (FIPS 180-4), written out so the check number is the
// same on a page where the browser withholds crypto.subtle. The tests compare
// it with crypto.subtle.

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const rotate = (x, n) => (x >>> n) | (x << (32 - n));

/** SHA-256 of a Uint8Array, as a Uint8Array of 32 bytes. */
export function plainSha256(bytes) {
  const hash = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  // Pad: a 1 bit, zeros, then the length in bits as a 64-bit number, to a multiple of 64 bytes.
  const padded = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  const bits = bytes.length * 8;
  view.setUint32(padded.length - 8, Math.floor(bits / 2 ** 32));
  view.setUint32(padded.length - 4, bits >>> 0);
  const w = new Uint32Array(64);
  for (let at = 0; at < padded.length; at += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(at + i * 4);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotate(w[i - 15], 7) ^ rotate(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotate(w[i - 2], 17) ^ rotate(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, h] = hash;
    for (let i = 0; i < 64; i += 1) {
      const t1 = (h + (rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const t2 = ((rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    hash[0] += a; hash[1] += b; hash[2] += c; hash[3] += d;
    hash[4] += e; hash[5] += f; hash[6] += g; hash[7] += h;
  }
  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  hash.forEach((word, i) => outView.setUint32(i * 4, word));
  return out;
}

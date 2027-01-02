/**
 * Writes a part of the page, or of a drawing, only when what it says has changed. A step of a dial changes a few words and
 * lines; writing the rest again with the same content would make the browser build, style and paint it again for nothing.
 * Gives true when it was written. Every write to that element must come through here, or it would compare with an old text.
 */
const written = new WeakMap();          // element -> the text it was last given
export function put(el, html) {
  if (written.get(el) === html) return false;
  written.set(el, html); el.innerHTML = html; return true;
}

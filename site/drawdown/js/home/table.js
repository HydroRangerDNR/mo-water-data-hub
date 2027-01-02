// Any question as a table by county: sortable, and saved as a CSV file.
import { safe, withCommas } from "../lib/format.js";
import { DRAWDOWN_DRAFT } from "../lib/draft.js";
const show = (v) => (v === null || v === undefined ? "Not available" : typeof v === "number" ? withCommas(v) : safe(v));

/** Fills `el` with a table. data = { note, columns, numbers, rows }; name = the file name. */
export function countyTable(el, data, title, name) {
  let by = 0, down = false;
  const first = (v) => (typeof v === "number" ? v : parseFloat(/[\d.]+/.exec(String(v ?? ""))?.[0]));
  function sorted() { return data.rows.slice().sort((a, b) => { const x = a[by], y = b[by], n = data.numbers.includes(by) || /^\d/.test(String(x ?? "")) || /^\d/.test(String(y ?? "")), s = n ? (Number.isNaN(first(x)) ? -Infinity : first(x)) - (Number.isNaN(first(y)) ? -Infinity : first(y)) : String(x).localeCompare(String(y)); return down ? -s : s; }); }
  function paint() {
    el.innerHTML = `<div class="table-top"><div><h2>${safe(title)}</h2><p>${safe(data.note)}</p></div><button class="line" data-save>Download as CSV</button></div>
      <div class="table-scroll" tabindex="0" role="region" aria-label="Table by county"><table><thead><tr>${data.columns.map((c, i) => `<th scope="col" class="${data.numbers.includes(i) ? "n" : ""}" aria-sort="${i === by ? (down ? "descending" : "ascending") : "none"}"><button data-by="${i}">${safe(c)}<svg width="9" height="10" viewBox="0 0 9 10" aria-hidden="true"><path d="${i === by && down ? "M1 3L4.5 8 8 3Z" : "M1 7L4.5 2 8 7Z"}" fill="currentColor" opacity="${i === by ? 1 : 0.25}"/></svg></button></th>`).join("")}</tr></thead>
      <tbody>${sorted().map((r) => `<tr>${r.map((v, i) => (i ? `<td class="${data.numbers.includes(i) ? "n" : ""}">${show(v)}</td>` : `<th scope="row">${show(v)}</th>`)).join("")}</tr>`).join("")}</tbody></table></div>`;
  }
  el.onclick = (e) => {
    const b = e.target.closest("[data-by]");
    if (b) { const i = +b.dataset.by; down = by === i ? !down : data.numbers.includes(i); by = i; const y = el.querySelector(".table-scroll").scrollTop; paint(); el.querySelector(".table-scroll").scrollTop = y; el.querySelector(`[data-by="${i}"]`).focus(); }
    if (e.target.closest("[data-save]")) { const quote = (v) => `"${String(v ?? "Not available").replace(/"/g, '""')}"`, text = [data.columns, ...sorted()].map((r) => r.map(quote).join(",")).join("\r\n") + `\r\n${quote(data.note + " Missouri Water Data Hub, MoDNR Water Resources Center. Screening estimate.")}\r\n${quote(DRAWDOWN_DRAFT)}\r\n`, a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" })); a.download = name + ".csv"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
  };
  paint();
}

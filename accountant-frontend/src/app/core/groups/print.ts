/**
 * A Groups (Vikundi) receipt on paper: the group's name (and logo) on top, the facts as label / value lines, an optional table (the
 * repayments of a loan paid off), and a note at the bottom (how to check the receipt is genuine). Opened in its own window, which prints
 * itself; the window has a Print button too, in case the browser blocked the first print.
 */
export interface GSlip {
  group: string;
  logo?: string | null;
  title: string;
  number?: string | null;
  lines: [label: string, value: string][];
  table?: { head: string[]; rows: string[][] } | null;
  /** Shown in big letters under the lines (the balance left, or "PAID IN FULL"). */
  highlight?: { label: string; value: string; good: boolean } | null;
  note?: string | null;
  printLabel: string;
}

const esc = (v: unknown): string =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

export function slipHtml(s: GSlip): string {
  const lines = s.lines.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('');
  const table = s.table?.rows.length
    ? `<table class="list"><thead><tr>${s.table.head.map((h, i) => `<th${i === s.table!.head.length - 1 ? ' class="r"' : ''}>${esc(h)}</th>`).join('')}</tr></thead><tbody>${s.table.rows
        .map((r) => `<tr>${r.map((c, i) => `<td${i === r.length - 1 ? ' class="r"' : ''}>${esc(c)}</td>`).join('')}</tr>`)
        .join('')}</tbody></table>`
    : '';
  const hi = s.highlight ? `<div class="hi ${s.highlight.good ? 'good' : ''}"><span>${esc(s.highlight.label)}</span><b>${esc(s.highlight.value)}</b></div>` : '';
  const logo = s.logo ? `<img class="logo" src="${esc(s.logo)}" alt="">` : '';

  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(s.title)}${s.number ? ' ' + esc(s.number) : ''}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #0f172a; background: #eef2f7; }
  .paper { max-width: 560px; margin: 18px auto; background: #fff; padding: 22px 24px; border: 1px solid #d9e1ec; }
  .head { display: flex; align-items: center; gap: 12px; border-bottom: 2px solid #0b2f3a; padding-bottom: 10px; }
  .logo { width: 54px; height: 54px; object-fit: contain; }
  .head h1 { margin: 0; font-size: 18px; text-transform: uppercase; }
  .head p { margin: 2px 0 0; font-size: 13px; font-weight: bold; color: #20708a; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 13px; }
  table.facts th { text-align: left; color: #475569; font-weight: normal; width: 42%; padding: 5px 0; border-bottom: 1px dotted #cbd5e1; }
  table.facts td { font-weight: bold; padding: 5px 0; border-bottom: 1px dotted #cbd5e1; }
  table.list th, table.list td { border: 1px solid #cbd5e1; padding: 5px 7px; text-align: left; }
  table.list th { background: #f1f5f9; }
  .r { text-align: right !important; }
  .hi { margin-top: 14px; display: flex; justify-content: space-between; align-items: center; padding: 10px 12px; border: 2px solid #b45309; color: #b45309; }
  .hi.good { border-color: #15803d; color: #15803d; }
  .hi b { font-size: 18px; }
  .note { margin-top: 14px; font-size: 11px; color: #64748b; word-break: break-all; }
  .bar { text-align: center; margin: 12px; }
  .bar button { padding: 9px 22px; font-size: 14px; font-weight: bold; cursor: pointer; }
  @media print { body { background: #fff; } .paper { border: 0; margin: 0; max-width: none; } .bar { display: none; } }
</style></head><body>
<div class="bar"><button onclick="window.print()">${esc(s.printLabel)}</button></div>
<div class="paper">
  <div class="head">${logo}<div><h1>${esc(s.group)}</h1><p>${esc(s.title)}${s.number ? ' · ' + esc(s.number) : ''}</p></div></div>
  <table class="facts"><tbody>${lines}</tbody></table>
  ${hi}
  ${table}
  ${s.note ? `<p class="note">${esc(s.note)}</p>` : ''}
</div>
<script>window.onload=function(){setTimeout(function(){window.print()},300)}</script></body></html>`;
}

/** Opens the receipt in its own window; false when the browser blocked the window. */
export function printSlip(s: GSlip): boolean {
  const w = window.open('', '_blank', 'width=640,height=860');
  if (!w) return false;
  w.document.write(slipHtml(s));
  w.document.close();
  return true;
}

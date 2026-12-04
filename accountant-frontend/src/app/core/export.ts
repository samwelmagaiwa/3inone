import { tsh } from './format';

/** One column of a sheet: what it is called, how it lines up, and how wide it is in Excel (characters; worked out from the cells when left out). */
export interface SheetColumn {
  label: string;
  /** `money` cells are numbers in Excel (so they add up) and "TSH 1,000" on paper; `number` cells are plain numbers. */
  type?: 'text' | 'money' | 'number';
  align?: 'left' | 'right' | 'center';
  width?: number;
}

export type SheetCell = string | number | null;

/** One table of a report with its own heading: a report of several parts (the salon's report) is a list of these. */
export interface ExportSection {
  title: string;
  columns: SheetColumn[];
  rows: SheetCell[][];
  totals?: SheetCell[];
  /** A short line under the table (what the figures mean). */
  note?: string;
}

/** A figure that sums the report up, shown as a tile on top of the page and in a block on top of the workbook. */
export interface ExportHighlight {
  label: string;
  value: string | number;
  /** A number shown as money ("TSH 1,000" on paper, a number in Excel). */
  money?: boolean;
  /** good = green, bad = red; plain otherwise. */
  tone?: 'good' | 'bad' | 'plain';
}

/** A list ready to be printed or saved: the business and title on top, a few facts, the table, and a totals row. */
export interface ExportSheet {
  business: string;
  title: string;
  /** Lines under the title: the period, who it is for, the figures that sum it up. */
  facts: string[];
  columns: SheetColumn[];
  rows: SheetCell[][];
  /** The last row, in bold: the same columns (null leaves a cell empty). */
  totals?: SheetCell[];
  /** The figures that sum the whole report up (tiles on paper). */
  highlights?: ExportHighlight[];
  /** More tables after the main one (or instead of it when `columns` is empty), each under its own heading; each its own tab in Excel. */
  sections?: ExportSection[];
  /** Printed on the bottom of the page. */
  footer?: string;
  /** The words for "printed" and the like come from the page so they follow the language. */
  printedLabel?: string;
  printLabel?: string;
  /** The word for "page" in the page numbers (Excel and paper). */
  pageLabel?: string;
}

const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);

/** Every table of the sheet in order: the main one (when it has columns) and then the sections. */
export function tablesOf(sheet: ExportSheet): ExportSection[] {
  const main: ExportSection[] = sheet.columns.length ? [{ title: '', columns: sheet.columns, rows: sheet.rows, totals: sheet.totals }] : [];

  return [...main, ...(sheet.sections ?? [])];
}

/** A file name that is safe on every computer: letters, digits, dashes. */
export function fileName(title: string, ext: string): string {
  const day = new Date().toISOString().slice(0, 10);
  const base = title.normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '') || 'export';

  return `${base}-${day}.${ext}`;
}

function save(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ---------------------------------------------------------------------------------------------- paper (print, or "Save as PDF")

const isNum = (c: SheetColumn): boolean => c.type === 'money' || c.type === 'number';
const alignOf = (c: SheetColumn): string => c.align ?? (isNum(c) ? 'right' : 'left');

const cell = (c: SheetColumn, v: SheetCell): string => {
  if (v === null || v === undefined || v === '') return '';
  if (c.type === 'money' && typeof v === 'number') return `<span class="${v < 0 ? 'neg' : ''}">${tsh(v)}</span>`;
  if (c.type === 'number' && typeof v === 'number') return v.toLocaleString('en-US');

  return esc(v);
};

const highlightValue = (h: ExportHighlight): string => (h.money && typeof h.value === 'number' ? tsh(h.value) : typeof h.value === 'number' ? h.value.toLocaleString('en-US') : String(h.value));

function tableHtml(t: ExportSection): string {
  const head = t.columns.map((c) => `<th class="${alignOf(c)}">${esc(c.label)}</th>`).join('');
  const body = t.rows.length
    ? t.rows.map((r) => `<tr>${t.columns.map((c, i) => `<td class="${alignOf(c)}${c.type === 'money' ? ' money' : ''}">${cell(c, r[i] ?? null)}</td>`).join('')}</tr>`).join('')
    : `<tr><td class="empty" colspan="${t.columns.length}">—</td></tr>`;
  const total = t.totals ? `<tr class="total">${t.columns.map((c, i) => `<td class="${alignOf(c)}">${cell(c, t.totals![i] ?? null)}</td>`).join('')}</tr>` : '';
  const heading = t.title ? `<h2><span>${esc(t.title)}</span>${t.rows.length ? `<em>${t.rows.length}</em>` : ''}</h2>` : '';

  return `<section class="part">${heading}<table><thead><tr>${head}</tr></thead><tbody>${body}${total}</tbody></table>${t.note ? `<p class="note">${esc(t.note)}</p>` : ''}</section>`;
}

/** The sheet as a printable page: the business on a coloured band, the facts, the summing-up tiles, then each table under its heading. The browser's print window saves it as a PDF. */
export function sheetHtml(sheet: ExportSheet): string {
  const tables = tablesOf(sheet);
  const wide = tables.some((t) => t.columns.length > 7);
  const tiles = (sheet.highlights ?? []).length
    ? `<div class="tiles">${sheet.highlights!.map((h) => `<div class="tile ${h.tone ?? 'plain'}"><span>${esc(h.label)}</span><b>${esc(highlightValue(h))}</b></div>`).join('')}</div>`
    : '';
  const page = esc(sheet.pageLabel ?? 'Page');

  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(sheet.title)}</title>
<style>
@page{size:A4 ${wide ? 'landscape' : 'portrait'};margin:12mm 11mm 14mm;@bottom-right{content:"${page} " counter(page) " / " counter(pages);font:9px Arial,sans-serif;color:#94a3b8}@bottom-left{content:"${esc(sheet.business)}";font:9px Arial,sans-serif;color:#94a3b8}}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font:12px/1.45 "Segoe UI",Arial,Helvetica,sans-serif;margin:0 auto;padding:18px;color:#1e293b;background:#fff;max-width:1200px}
.band{display:flex;justify-content:space-between;align-items:center;gap:20px;padding:14px 18px;border-radius:10px;background:linear-gradient(120deg,#1a2f6e,#2b4aa8);color:#fff}
.band h1{margin:0;font-size:20px;letter-spacing:.2px}
.band .t{font-size:15px;font-weight:800;letter-spacing:1.2px;text-transform:uppercase;text-align:right;opacity:.95}
.facts{display:flex;flex-wrap:wrap;gap:6px 10px;margin:10px 0 2px}
.facts span{padding:3px 12px;border:1px solid #cfd9f3;border-radius:999px;background:#f6f8ff;font-weight:600;color:#334155;font-size:11.5px}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin:12px 0 4px}
.tile{border:1px solid #dbe4f7;border-left:4px solid #1a2f6e;border-radius:8px;padding:8px 12px;background:#f8faff;break-inside:avoid}
.tile span{display:block;font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:.4px;color:#64748b}
.tile b{display:block;margin-top:2px;font-size:16px;color:#1a2f6e;white-space:nowrap}
.tile.good{border-left-color:#16a34a}.tile.good b{color:#15803d}
.tile.bad{border-left-color:#dc2626}.tile.bad b{color:#b91c1c}
.part{margin-top:16px;break-inside:auto}
.part h2{display:flex;align-items:center;gap:8px;margin:0 0 6px;padding:0 0 0 10px;border-left:4px solid #1a2f6e;font-size:14px;color:#1a2f6e;break-after:avoid}
.part h2 em{font-style:normal;font-size:10.5px;font-weight:700;padding:1px 8px;border-radius:999px;background:#e8eefc;color:#1a2f6e}
table{width:100%;border-collapse:collapse}
th{background:#1a2f6e;color:#fff;font-size:11px;letter-spacing:.3px;padding:7px 9px;border:1px solid #1a2f6e;text-align:left;text-transform:uppercase}
td{padding:6px 9px;border:1px solid #dbe4f7;vertical-align:top}
tbody tr:nth-child(even) td{background:#f6f8ff}
.right{text-align:right;white-space:nowrap}
.center{text-align:center}
td.money{font-variant-numeric:tabular-nums}
.neg{color:#b91c1c}
td.empty{text-align:center;color:#94a3b8}
tr.total td{background:#e8eefc !important;font-weight:800;color:#1a2f6e;border-top:2px solid #1a2f6e}
.note{margin:5px 0 0;color:#64748b;font-size:10.5px}
.foot{margin-top:18px;padding-top:8px;border-top:1px solid #cbd5e1;color:#94a3b8;font-size:10.5px;display:flex;justify-content:space-between}
thead{display:table-header-group}
tr{page-break-inside:avoid}
.bar{display:flex;justify-content:flex-end;padding-bottom:10px}
.bar button{padding:8px 16px;border:1px solid #1a2f6e;border-radius:8px;background:#1a2f6e;color:#fff;font-weight:700;cursor:pointer}
@media print{.bar{display:none}body{padding:0;max-width:none}}
</style></head><body>
<div class="bar"><button onclick="window.print()">${esc(sheet.printLabel ?? 'Print')}</button></div>
<div class="band"><h1>${esc(sheet.business)}</h1><div class="t">${esc(sheet.title)}</div></div>
${sheet.facts.length ? `<div class="facts">${sheet.facts.map((f) => `<span>${esc(f)}</span>`).join('')}</div>` : ''}
${tiles}
${tables.map(tableHtml).join('\n')}
<div class="foot"><span>${esc(sheet.footer ?? '')}</span><span>${esc(sheet.printedLabel ?? 'Printed')} ${esc(new Date().toLocaleString())}</span></div>
<script>window.onload=function(){setTimeout(function(){window.print()},250)}</script></body></html>`;
}

/** Open the printable page; the person prints it or chooses "Save as PDF" as the printer. */
export function printSheet(sheet: ExportSheet): void {
  const w = window.open('', '_blank', 'width=1100,height=850');
  if (!w) return;
  w.document.write(sheetHtml(sheet));
  w.document.close();
}

// ---------------------------------------------------------------------------------------------- CSV

/** The sheet as CSV, which Excel opens (with a byte-order mark so Swahili and other letters stay right). */
export function sheetCsv(sheet: ExportSheet): string {
  const q = (v: unknown): string => {
    let s = String(v ?? '');
    // a cell that starts like a formula is made plain text, so a name like "=cmd()" cannot run inside Excel
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s) && !Number.isFinite(Number(s))) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines: string[] = [[sheet.business].map(q).join(','), [sheet.title].map(q).join(',')];
  for (const f of sheet.facts) lines.push(q(f));
  for (const h of sheet.highlights ?? []) lines.push([h.label, h.value].map(q).join(','));
  for (const t of tablesOf(sheet)) {
    lines.push('');
    if (t.title) lines.push(q(t.title));
    lines.push(t.columns.map((c) => q(c.label)).join(','));
    for (const r of t.rows) lines.push(r.map(q).join(','));
    if (t.totals) lines.push(t.totals.map(q).join(','));
  }

  return '﻿' + lines.join('\r\n') + '\r\n';
}

export function downloadCsv(sheet: ExportSheet): void {
  save(fileName(sheet.title, 'csv'), new Blob([sheetCsv(sheet)], { type: 'text/csv;charset=utf-8' }));
}

// ---------------------------------------------------------------------------------------------- Excel (.xlsx), written by hand

const enc = new TextEncoder();

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }

  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);

  return (c ^ 0xffffffff) >>> 0;
}

/** A ZIP with the files stored as they are (no compression): the .xlsx container. */
export function zip(files: { name: string; data: string }[]): Uint8Array {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const u16 = (v: number) => new Uint8Array([v & 255, (v >>> 8) & 255]);
  const u32 = (v: number) => new Uint8Array([v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]);
  const join = (...a: Uint8Array[]): Uint8Array => {
    const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0));
    let p = 0;
    for (const x of a) {
      out.set(x, p);
      p += x.length;
    }

    return out;
  };
  const dosTime = 0;
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;

  for (const f of files) {
    const name = enc.encode(f.name);
    const data = enc.encode(f.data);
    const crc = crc32(data);
    const local = join(u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(dosTime), u16(dosDate), u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0), name, data);
    parts.push(local);
    central.push(join(u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(dosTime), u16(dosDate), u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset), name));
    offset += local.length;
  }
  const dir = join(...central);
  const end = join(u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length), u32(dir.length), u32(offset), u16(0));

  return join(...parts, dir, end);
}

const colName = (i: number): string => {
  let n = i + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }

  return s;
};

/**
 * The cell styles, by number (the `s` of a cell):
 *  0 plain · 1 business (big, navy) · 2 title (navy) · 3 header left · 4 header right · 5 text · 6 money · 7 centred / count
 *  8 totals text · 9 totals money · 10 a fact · 11 (old) business · 12 text, shaded row · 13 money, shaded row · 14 centred, shaded row
 *  15 tile label · 16 tile money · 17 tile text · 18 header centred · 19 count (#,##0) · 20 count, shaded row · 21 totals count
 */
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0;[Red]-#,##0"/><numFmt numFmtId="165" formatCode="&quot;TSh &quot;#,##0;[Red]&quot;TSh -&quot;#,##0"/></numFmts>
<fonts count="7">
<font><sz val="11"/><name val="Calibri"/></font>
<font><b/><sz val="11"/><color rgb="FF1A2F6E"/><name val="Calibri"/></font>
<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
<font><b/><sz val="18"/><color rgb="FF1A2F6E"/><name val="Calibri"/></font>
<font><b/><sz val="13"/><color rgb="FF2B4AA8"/><name val="Calibri"/></font>
<font><b/><sz val="9"/><color rgb="FF64748B"/><name val="Calibri"/></font>
<font><b/><sz val="14"/><color rgb="FF1A2F6E"/><name val="Calibri"/></font>
</fonts>
<fills count="5">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF1A2F6E"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFE8EEFC"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFF6F8FF"/></patternFill></fill>
</fills>
<borders count="4">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left style="thin"><color rgb="FFDBE4F7"/></left><right style="thin"><color rgb="FFDBE4F7"/></right><top style="thin"><color rgb="FFDBE4F7"/></top><bottom style="thin"><color rgb="FFDBE4F7"/></bottom><diagonal/></border>
<border><left style="thin"><color rgb="FFDBE4F7"/></left><right style="thin"><color rgb="FFDBE4F7"/></right><top style="medium"><color rgb="FF1A2F6E"/></top><bottom style="thin"><color rgb="FFDBE4F7"/></bottom><diagonal/></border>
<border><left style="thick"><color rgb="FF1A2F6E"/></left><right/><top/><bottom/><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="22">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="top"/></xf>
<xf numFmtId="0" fontId="1" fillId="3" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="164" fontId="1" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right"/></xf>
<xf numFmtId="0" fontId="5" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left"/></xf>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left"/></xf>
<xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1"/></xf>
<xf numFmtId="164" fontId="0" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>
<xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="top"/></xf>
<xf numFmtId="0" fontId="5" fillId="3" borderId="3" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="bottom"/></xf>
<xf numFmtId="165" fontId="6" fillId="3" borderId="3" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
<xf numFmtId="0" fontId="6" fillId="3" borderId="3" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
<xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="3" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>
<xf numFmtId="3" fontId="0" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>
<xf numFmtId="3" fontId="1" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

/** How wide a column should be, in characters: what was asked, else the longest of its label and cells (within reason). */
function widthOf(c: SheetColumn, t: ExportSection): number {
  if (c.width) return c.width;
  const i = t.columns.indexOf(c);
  const shown = (v: SheetCell): number => {
    if (v === null || v === undefined) return 0;
    if (typeof v === 'number') return Math.round(Math.abs(v)).toLocaleString('en-US').length + (c.type === 'money' ? 2 : 1);
    return Math.max(...String(v).split('\n').map((l) => l.length));
  };
  let w = c.label.length + 2;
  for (const r of [...t.rows, t.totals ?? []]) w = Math.max(w, shown(r[i] ?? null) + 2);

  return Math.min(Math.max(w, 8), 50);
}

/** One worksheet: the business and the title on top (the facts and the summing-up figures on the first one), a header row, the data in shaded bands, and a totals row. */
function worksheetXml(sheet: ExportSheet, t: ExportSection, first: boolean): { xml: string; headerRow: number } {
  const cols = Math.max(t.columns.length, 2);
  const last = colName(cols - 1);
  const rows: string[] = [];
  let r = 1;
  const text = (ref: string, s: number, v: string) => `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  const merges: string[] = [];

  rows.push(`<row r="${r}" ht="30" customHeight="1">${text(`A${r}`, 1, sheet.business)}</row>`);
  merges.push(`A${r}:${last}${r}`);
  r++;
  rows.push(`<row r="${r}" ht="22" customHeight="1">${text(`A${r}`, 2, t.title ? `${sheet.title} · ${t.title}` : sheet.title)}</row>`);
  merges.push(`A${r}:${last}${r}`);
  r++;
  for (const f of sheet.facts) {
    rows.push(`<row r="${r}">${text(`A${r}`, 10, f)}</row>`);
    merges.push(`A${r}:${last}${r}`);
    r++;
  }
  // the figures that sum it up: a label over its value, side by side, as many to a line as there are columns
  const hl = first ? (sheet.highlights ?? []) : [];
  for (let k = 0; k < hl.length; k += cols) {
    const chunk = hl.slice(k, k + cols);
    r++;
    rows.push(`<row r="${r}" ht="16" customHeight="1">${chunk.map((h, i) => text(`${colName(i)}${r}`, 15, h.label)).join('')}</row>`);
    r++;
    rows.push(
      `<row r="${r}" ht="24" customHeight="1">${chunk
        .map((h, i) => (typeof h.value === 'number' ? `<c r="${colName(i)}${r}" s="${h.money ? 16 : 17}"><v>${h.value}</v></c>` : text(`${colName(i)}${r}`, 17, String(h.value))))
        .join('')}</row>`,
    );
    r++;
  }
  r++; // a blank row before the table
  const headerRow = r;
  rows.push(`<row r="${r}" ht="24" customHeight="1">${t.columns.map((c, i) => text(`${colName(i)}${r}`, c.align === 'center' ? 18 : c.align === 'right' || isNum(c) ? 4 : 3, c.label)).join('')}</row>`);
  r++;
  t.rows.forEach((row, n) => {
    const band = n % 2 === 1;
    rows.push(
      `<row r="${r}">${t.columns
        .map((c, i) => {
          const v = row[i];
          const ref = `${colName(i)}${r}`;
          const numStyle = c.type === 'money' ? (band ? 13 : 6) : band ? 20 : 19;
          if (v === null || v === undefined || v === '') return `<c r="${ref}" s="${isNum(c) ? numStyle : band ? 12 : 5}"/>`;
          if (isNum(c) && typeof v === 'number') return `<c r="${ref}" s="${numStyle}"><v>${v}</v></c>`;
          const plain = c.align === 'center' ? (band ? 14 : 7) : band ? 12 : 5;
          // a number in a column of words (the row number) is still a number, so Excel does not flag it
          if (typeof v === 'number') return `<c r="${ref}" s="${plain}"><v>${v}</v></c>`;

          return text(ref, plain, String(v));
        })
        .join('')}</row>`,
    );
    r++;
  });
  const lastData = r - 1;
  if (t.totals) {
    rows.push(
      `<row r="${r}" ht="20" customHeight="1">${t.columns
        .map((c, i) => {
          const v = t.totals![i];
          const ref = `${colName(i)}${r}`;
          if (v === null || v === undefined || v === '') return `<c r="${ref}" s="8"/>`;
          if (isNum(c) && typeof v === 'number') return `<c r="${ref}" s="${c.type === 'money' ? 9 : 21}"><v>${v}</v></c>`;

          return text(ref, 8, String(v));
        })
        .join('')}</row>`,
    );
    r++;
  }
  if (t.note) {
    r++;
    rows.push(`<row r="${r}">${text(`A${r}`, 10, t.note)}</row>`);
    merges.push(`A${r}:${last}${r}`);
  }

  const widths = t.columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${widthOf(c, t)}" customWidth="1"/>`).join('') || '<col min="1" max="2" width="18" customWidth="1"/>';
  const filter = t.rows.length > 1 && t.columns.length ? `<autoFilter ref="A${headerRow}:${colName(t.columns.length - 1)}${lastData}"/>` : '';
  const page = esc(sheet.pageLabel ?? 'Page');
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0"${first ? ' tabSelected="1"' : ''}><pane ySplit="${headerRow}" topLeftCell="A${headerRow + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="18" customHeight="1"/><cols>${widths}</cols><sheetData>${rows.join('')}</sheetData>${filter}<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells><printOptions horizontalCentered="1"/><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${t.columns.length > 7 ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/><headerFooter><oddFooter>&amp;L&amp;8${esc(sheet.business)}&amp;R&amp;8${page} &amp;P / &amp;N</oddFooter></headerFooter></worksheet>`;

  return { xml, headerRow };
}

/** The XML of the first worksheet of the workbook. */
export function sheetXml(sheet: ExportSheet): string {
  const t = tablesOf(sheet)[0] ?? { title: '', columns: [], rows: [] };

  return worksheetXml(sheet, t, true).xml;
}

/** Tab names Excel takes: at most 31 letters, none of \ / ? * [ ] :, and no two the same. */
function tabNames(sheet: ExportSheet, tables: ExportSection[]): string[] {
  const used = new Set<string>();

  return tables.map((t, i) => {
    const base = (t.title || sheet.title).replace(/[\\/?*[\]:]/g, ' ').replace(/^'+|'+$/g, '').trim().slice(0, 28) || `Sheet${i + 1}`;
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base.slice(0, 26)} ${n}`;
    used.add(name.toLowerCase());

    return name;
  });
}

/** The whole .xlsx file as bytes: one tab per table, each with its header row repeated on every printed page. */
export function sheetXlsx(sheet: ExportSheet): Uint8Array {
  const tables = tablesOf(sheet);
  if (!tables.length) tables.push({ title: '', columns: [], rows: [] });
  const names = tabNames(sheet, tables);
  const built = tables.map((t, i) => worksheetXml(sheet, t, i === 0));
  const overrides = built.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('');
  const sheetsXml = names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('');
  const printTitles = built.map((b, i) => `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">'${esc(names[i].replace(/'/g, "''"))}'!$${b.headerRow}:$${b.headerRow}</definedName>`).join('');
  const rels = built.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('');

  return zip([
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${overrides}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>` },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheetsXml}</sheets><definedNames>${printTitles}</definedNames></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}<Relationship Id="rId${built.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', data: STYLES },
    ...built.map((b, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: b.xml })),
  ]);
}

export function downloadXlsx(sheet: ExportSheet): void {
  const bytes = sheetXlsx(sheet);
  save(fileName(sheet.title, 'xlsx'), new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
}

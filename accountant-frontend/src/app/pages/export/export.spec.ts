import { describe, expect, it } from 'vitest';

import { EXPORT_RIGHTS, EXPORT_TYPES, exportRange, exportUrl, reportSheet } from './export';

describe('export page', () => {
  it('asks for the same file the phone does', () => {
    const url = exportUrl('profit-loss', 'csv', 'sw', '2026-11-01', '2026-11-14');
    expect(url).toContain('/inventory/salon/export/profit-loss?format=csv&lang=sw&from=2026-11-01&to=2026-11-14&month=2026-11');
    expect(exportUrl('sales', 'pdf', 'en', '2026-11-14', '2026-11-14')).toContain('lang=en');
  });

  it('gives today, this month and last month', () => {
    const d = new Date(2026, 10, 11);
    expect(exportRange('today', d)).toEqual(['2026-11-11', '2026-11-11']);
    expect(exportRange('month', d)).toEqual(['2026-11-01', '2026-11-11']);
    expect(exportRange('last', d)).toEqual(['2026-10-01', '2026-10-31']);
  });

  it('every report has the right it needs', () => {
    for (const t of EXPORT_TYPES) expect(EXPORT_RIGHTS[t]).toMatch(/^inv_/);
  });
});

describe('a report made into an Excel sheet', () => {
  it('keeps money and counts as numbers, sums the money up on top, and gives every row a cell for every column', () => {
    const s = reportSheet(
      {
        business: 'Glow', title: 'Sales', period: '01/10/2026 - 31/10/2026',
        columns: [{ label: 'Date', type: 'text' }, { label: 'Client', type: 'text' }, { label: 'Total', type: 'money' }, { label: 'Visits', type: 'number' }],
        rows: [['2026-10-05', '=cmd', 50000, 2], ['2026-10-06']],
        totals: ['Total', '', 50000, 2],
      },
      'lines',
    );
    expect(s.business).toBe('Glow');
    expect(s.facts).toEqual(['01/10/2026 - 31/10/2026', '2 lines']);
    expect(s.columns.map((c) => [c.type, c.align])).toEqual([['text', 'left'], ['text', 'left'], ['money', 'right'], ['number', 'right']]);
    expect(s.rows[1]).toEqual(['2026-10-06', null, null, null]);
    expect(s.totals).toEqual(['Total', '', 50000, 2]);
    expect(s.highlights).toEqual([{ label: 'Total', value: 50000, money: true }]);
    expect(reportSheet({}).rows).toEqual([]);
  });
});

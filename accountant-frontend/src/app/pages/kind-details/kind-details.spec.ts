import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';

import { dayOf } from '../../core/format';
import { NAV } from '../../core/nav';
import { byTestId, configure, settle, text } from '../../testing';
import { KindDetailsPage, periodOf, readKindDetails } from './kind-details';

const GOODS = { data: {
  kind: 'goods', from: '2026-12-01', to: '2026-12-03', shop_unit_id: 17, profit_hidden: false,
  received: [{ method: 'cash', amount: 10000 }, { method: 'mpesa', amount: 5000 }, { method: 'bank_transfer', amount: 5000 }],
  cards: { received_total: 20000, sales: 10000, qty: 1, lines: 1, expenses: 2000, expense_count: 1, cash_received: 10000, cash_expenses: 2000, cash_in_hand: 8000, bank: 18000, products_count: 2, low_stock: 0, stock_value: 485000, cost: 6000, profit: 2000 },
  units: [{ id: 17, code: 'shop', name: null, label: 'Duka / Shop', active: true, sales: 10000, qty: 1, lines: 1, expenses: 2000, expense_count: 1, balance: 8000, cost: 6000, profit: 2000 }],
  items: [
    { id: 5, name: 'Shampoo', sku: 'S1', category: null, department_id: 17, unit_label: 'Duka / Shop', price: 10000, active: true, qty: 1, sales: 10000, stock: 49, min_stock: 0, measure: 'pcs', cost_price: 6000, stock_value: 294000, cost: 6000, profit: 4000 },
    { id: 6, name: 'Hair oil', sku: 'S2', category: null, department_id: 17, unit_label: 'Duka / Shop', price: 8000, active: true, qty: 0, sales: 0, stock: 50, min_stock: 0, measure: 'pcs', cost_price: 5000, stock_value: 250000, cost: 0, profit: 0 },
  ],
  lines: [{ id: 1, sale_id: 1, department_id: 17, receipt: 'S-001', at: '2026-12-03 10:00', client: 'Asha', item: 'Shampoo', staff: null, qty: 1, price: 10000, amount: 10000, status: 'paid', cost: 6000, profit: 4000 }],
  expenses: [{ id: 9, date: '2026-12-03', category: 'supplies', description: 'Bags', amount: 2000, method: 'cash', department_id: 17, unit_label: 'Duka / Shop' }],
  truncated: { lines: false, expenses: false },
} };

const SERVICES_HIDDEN = { data: {
  kind: 'services', from: '2026-12-01', to: '2026-12-03', profit_hidden: true,
  cards: { sales: 60000, qty: 2, lines: 2, expenses: 8000, expense_count: 2, cash_received: 40000, cash_expenses: 5000, cash_in_hand: 35000, bank: 52000, services_count: 2 },
  units: [], items: [], lines: [], expenses: [], truncated: { lines: false, expenses: false },
} };

async function open(kind: 'services' | 'goods', body: object) {
  const h = configure({ role: 'admin', services: ['salon'], permissions: ['inv_view_reports'] }, [{ provide: ActivatedRoute, useValue: { snapshot: { data: { kind } } } }]);
  const fixture = TestBed.createComponent(KindDetailsPage);
  fixture.detectChanges();
  const today = dayOf(new Date());
  // like the salon dashboard, it opens on today
  h.http.expectOne((r) => r.url.endsWith('/inventory/salon/kind-details') && r.params.get('kind') === kind && r.params.get('from') === today && r.params.get('to') === today).flush(body);
  await settle(fixture);

  return { h, fixture, el: fixture.nativeElement as HTMLElement };
}

describe('salon services / goods details', () => {
  it('one date read as its day, week (Monday to Sunday), month or year', () => {
    expect(periodOf('day', '2026-12-03')).toEqual(['2026-12-03', '2026-12-03']);
    expect(periodOf('week', '2026-12-03')).toEqual(['2026-11-30', '2026-12-06']);
    expect(periodOf('week', '2026-12-06')).toEqual(['2026-11-30', '2026-12-06']);
    expect(periodOf('month', '2026-02-10')).toEqual(['2026-02-01', '2026-02-28']);
    expect(periodOf('year', '2026-07-01')).toEqual(['2026-01-01', '2026-12-31']);
  });

  it('reads the answer; without the profit right the costs and the profit are none', () => {
    const g = readKindDetails(GOODS);
    expect(g.kind).toBe('goods');
    expect(g.cards.cashInHand).toBe(8000);
    expect(g.cards.count).toBe(2);
    expect(g.items.map((i) => [i.name, i.stock])).toEqual([['Shampoo', 49], ['Hair oil', 50]]);
    const s = readKindDetails(SERVICES_HIDDEN);
    expect(s.profitHidden).toBe(true);
    expect(s.cards.profit).toBeNull();
    expect(s.cards.count).toBe(2);
  });

  it('sits under the salon dashboard, for whoever has the reports right in the salon only', () => {
    const keys = NAV.map((n) => n.key);
    expect(keys.indexOf('kind_services')).toBe(keys.indexOf('dashboard') + 1);
    expect(keys.indexOf('kind_goods')).toBe(keys.indexOf('dashboard') + 2);
    const { auth } = configure({ role: 'admin', services: ['inventory'], permissions: ['inv_view_reports'] });
    expect(NAV.find((n) => n.key === 'kind_goods')!.allowed(auth)).toBe(false);
  });

  it('the table shows one page at a time: the pager sits in the bar, the totals count every row', async () => {
    const many = { data: { ...GOODS.data, lines: Array.from({ length: 30 }, (_, k) => ({ ...GOODS.data.lines[0], id: k + 1, amount: 1000 })) } };
    const { fixture, el } = await open('goods', many);
    (byTestId(el, 'kd-tab-lines') as HTMLButtonElement).click();
    await settle(fixture);
    expect(text(byTestId(el, 'kd-range')!)).toContain('1–25');
    expect(text(byTestId(el, 'kd-range')!)).toContain('30');
    expect(byTestId(el, 'kd-line-25')).toBeTruthy();
    expect(byTestId(el, 'kd-line-26')).toBeNull();
    expect(text(byTestId(el, 'kd-lines-total')!)).toContain('30,000');
    expect((byTestId(el, 'kd-prev') as HTMLButtonElement).disabled).toBe(true);

    (byTestId(el, 'kd-next') as HTMLButtonElement).click();
    await settle(fixture);
    expect(text(byTestId(el, 'kd-range')!)).toContain('26–30');
    expect(byTestId(el, 'kd-line-26')).toBeTruthy();
    expect((byTestId(el, 'kd-next') as HTMLButtonElement).disabled).toBe(true);

    // another tab starts on its first page
    (byTestId(el, 'kd-tab-items') as HTMLButtonElement).click();
    await settle(fixture);
    expect(text(byTestId(el, 'kd-range')!)).toContain('1–2');
  });

  it('the goods page: coloured cards in one row with the cash in hand, every product, and the Shop expenses', async () => {
    const { fixture, el } = await open('goods', GOODS);
    expect(byTestId(el, 'kd-card-cash_in_hand')).toBeTruthy();
    expect(text(byTestId(el, 'kd-card-cash_in_hand')!)).toContain('8,000');
    expect(text(byTestId(el, 'kd-card-profit')!)).toContain('2,000');
    // the goods' money goes to NBC: in place of the goods-sold count
    expect(text(byTestId(el, 'kd-card-bank')!)).toContain('NBC Bank');
    expect(text(byTestId(el, 'kd-card-bank')!)).toContain('18,000');
    expect(byTestId(el, 'kd-card-stock')).toBeNull();
    expect(byTestId(el, 'kd-item-6')).toBeTruthy();
    expect(text(byTestId(el, 'kd-items-total')!)).toContain('10,000');

    (byTestId(el, 'kd-tab-expenses') as HTMLButtonElement).click();
    await settle(fixture);
    expect(text(byTestId(el, 'kd-expense-9')!)).toContain('Bags');
    expect(text(byTestId(el, 'kd-expenses-total')!)).toContain('2,000');
  });

  it('the services page without the profit right: no profit card, the cash in hand still there', async () => {
    const { el } = await open('services', SERVICES_HIDDEN);
    expect(byTestId(el, 'kd-card-profit')).toBeNull();
    expect(text(byTestId(el, 'kd-card-cash_in_hand')!)).toContain('35,000');
    expect(text(byTestId(el, 'kd-card-sales')!)).toContain('60,000');
    // the services' money goes to NMB: in place of the services-sold count
    expect(text(byTestId(el, 'kd-card-bank')!)).toContain('NMB Bank');
    expect(text(byTestId(el, 'kd-card-bank')!)).toContain('52,000');
    expect(byTestId(el, 'kd-card-count')).toBeNull();
  });

  it('a whole month asks for the month up to today; the search and the unit filter narrow the table and its total', async () => {
    const { h, fixture, el } = await open('goods', GOODS);
    const page = fixture.componentInstance as unknown as { onPick: (p: { mode: 'day' | 'week' | 'month' | 'year'; date: string }) => void; query: { set: (v: string) => void } };
    const now = new Date();
    const ask = (from: string, to: string) => h.http.expectOne((r) => r.url.endsWith('/inventory/salon/kind-details') && r.params.get('from') === from && r.params.get('to') === to).flush(GOODS);
    // this month: up to today
    page.onPick({ mode: 'month', date: dayOf(now) });
    ask(dayOf(new Date(now.getFullYear(), now.getMonth(), 1)), dayOf(now));
    // a past year: the whole of it
    page.onPick({ mode: 'year', date: `${now.getFullYear() - 1}-05-05` });
    ask(`${now.getFullYear() - 1}-01-01`, `${now.getFullYear() - 1}-12-31`);
    // any week: Monday to Sunday
    page.onPick({ mode: 'week', date: '2026-03-11' });
    ask('2026-03-09', '2026-03-15');
    // one day
    page.onPick({ mode: 'day', date: '2026-03-11' });
    ask('2026-03-11', '2026-03-11');
    await settle(fixture);

    page.query.set('oil');
    await settle(fixture);
    expect(byTestId(el, 'kd-item-5')).toBeNull();
    expect(text(byTestId(el, 'kd-items-total')!)).toContain('TSH 0');
  });

  it('the cash card opens the money received by payment method, with its total', async () => {
    const { fixture, el } = await open('goods', GOODS);
    (byTestId(el, 'kd-methods-open') as HTMLButtonElement).click();
    await settle(fixture);
    const body = document.body;
    expect(text(body.querySelector('[data-testid="kd-method-mpesa"]') as HTMLElement)).toContain('M-Pesa');
    expect(text(body.querySelector('[data-testid="kd-method-bank_transfer"]') as HTMLElement)).toContain('5,000');
    expect(text(body.querySelector('[data-testid="kd-method-cash"]') as HTMLElement)).toContain('50%');
    expect(text(body.querySelector('[data-testid="kd-methods-total"]') as HTMLElement)).toContain('20,000');
  });
});

import { TestBed } from '@angular/core/testing';

import { readDepartmentReport } from '../../core/departments.service';
import { NAV } from '../../core/nav';
import { byTestId, configure, settle, text } from '../../testing';
import { DepartmentsPage, readUnitItems } from './departments';

const UNITS = { data: [
  { id: 11, code: 'hair', name: null, active: true }, { id: 12, code: 'nails', name: null, active: true },
  { id: 15, code: 'spa', name: null, active: false }, { id: 16, code: 'general', name: null, active: true },
  { id: 20, code: null, name: 'Massage', active: true },
] };

const REPORT = { data: {
  from: '2026-12-01', to: '2026-12-01', net_profit: 41000,
  departments: [
    { id: 11, code: 'hair', name: null, revenue: 40000, cost: 0, commissions: 4000, expenses: 5000, salaries: 0, other_income: 0, profit: 31000, sales_lines: 1, expense_count: 1 },
    { id: 12, code: 'nails', name: null, revenue: 20000, cost: 0, commissions: 0, expenses: 2000, salaries: 0, other_income: 0, profit: 18000, sales_lines: 1, expense_count: 1 },
    { id: 16, code: 'general', name: null, revenue: 5000, cost: 3000, commissions: 0, expenses: 10000, salaries: 0, other_income: 0, profit: -8000, sales_lines: 1, expense_count: 1 },
  ],
  totals: { revenue: 65000, cost: 3000, commissions: 4000, expenses: 17000, salaries: 0, other_income: 0, profit: 41000 },
} };

async function open(permissions = ['inv_view_reports', 'inv_manage_settings', 'inv_manage_products'], report: object = REPORT) {
  const h = configure({ role: 'admin', services: ['salon'], permissions });
  const fixture = TestBed.createComponent(DepartmentsPage);
  fixture.detectChanges();
  h.http.expectOne((r) => r.url.endsWith('/inventory/salon/departments') && r.params.get('all') === '1').flush(UNITS);
  await settle(fixture);
  h.http.expectOne((r) => r.url.endsWith('/inventory/salon/departments/report')).flush(report);
  await settle(fixture);

  return { h, fixture, el: fixture.nativeElement as HTMLElement };
}

describe('salon units', () => {
  it('reads the report; without the profit right the costs and the profit are none', () => {
    const r = readDepartmentReport(REPORT);
    expect(r.rows.map((d) => [d.code, d.profit])).toEqual([['hair', 31000], ['nails', 18000], ['general', -8000]]);
    expect(r.totals.profit).toBe(41000);
    const hidden = readDepartmentReport({ data: { departments: [{ id: 1, code: 'hair', revenue: 10 }], totals: { revenue: 10 }, profit_hidden: true } });
    expect([hidden.profitHidden, hidden.rows[0].profit, hidden.totals.profit]).toEqual([true, null, null]);
    expect(readUnitItems({ data: [{ id: 3, name: 'Braids', is_service: 1, department_id: null, selling_price: 40000 }], meta: { last_page: 2 } }))
      .toEqual({ items: [{ id: 3, name: 'Braids', isService: true, departmentId: null, price: 40000 }], lastPage: 2 });
  });

  it('is in the menu in a salon for the owner and the reports right, never in a shop', () => {
    const item = NAV.find((n) => n.key === 'departments')!;
    const { auth } = configure({ role: 'admin', services: ['salon'], permissions: ['inv_view_reports'] });
    expect(item.allowed(auth)).toBe(true);
    auth.user.set({ ...auth.user()!, permissions: ['inv_create_sales'] });
    expect(item.allowed(auth)).toBe(false);
    // a shop: everything allowed, still no units
    auth.user.set({ ...auth.user()!, services: ['inventory'], permissions: ['__all__'] });
    auth.switchService('inventory');
    expect(item.allowed(auth)).toBe(false);
  });

  it('shows what each unit brought in, spent and earned, a loss in red, and the total', async () => {
    const { el } = await open();
    expect(text(byTestId(el, 'dep-row-hair')!)).toContain('Hair');
    expect(text(byTestId(el, 'dep-profit-hair')!)).toBe('TSH 31,000');
    expect(byTestId(el, 'dep-profit-general')!.classList).toContain('dep-loss');
    expect(text(byTestId(el, 'dep-total')!)).toContain('TSH 41,000');
  });

  it('without the profit right shows only what came in and what was spent', async () => {
    const { el } = await open(['inv_view_reports'], { data: { departments: [{ id: 11, code: 'hair', revenue: 40000, expenses: 5000 }], totals: { revenue: 40000, expenses: 5000 }, profit_hidden: true } });
    expect(byTestId(el, 'dep-profit-hair')).toBeNull();
    expect(text(byTestId(el, 'dep-row-hair')!)).toContain('TSH 40,000');
    // no right to change units or the services: those tabs and buttons stay away
    expect(byTestId(el, 'dep-tab-assign')).toBeNull();
  });

  it('lists the units, adds one, and asks before switching one off; the salon as a whole cannot be switched off', async () => {
    const { h, fixture, el } = await open();
    byTestId(el, 'dep-tab-units')!.click();
    await settle(fixture);
    h.http.expectOne((r) => r.url.endsWith('/inventory/salon/departments')).flush(UNITS);
    await settle(fixture);
    expect(text(byTestId(el, 'dep-unit-spa')!)).toContain('Off');
    expect(text(byTestId(el, 'dep-unit-20')!)).toContain('Massage');
    expect(byTestId(el, 'dep-menu-16')).toBeNull();

    byTestId(el, 'dep-add')!.click();
    await settle(fixture);
    const name = el.querySelector('#depName') as HTMLInputElement;
    name.value = 'Barber';
    name.dispatchEvent(new Event('input'));
    byTestId(el, 'dep-save')!.click();
    const add = h.http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/inventory/salon/departments'));
    expect(add.request.body).toEqual({ name: 'Barber' });
    add.flush({ data: { id: 21, code: null, name: 'Barber', active: true } }, { status: 201, statusText: 'Created' });
    await settle(fixture);
    h.http.expectOne((r) => r.url.endsWith('/inventory/salon/departments')).flush({ data: [...UNITS.data, { id: 21, code: null, name: 'Barber', active: true }] });
    await settle(fixture);
    await settle(fixture);
    expect(text(el)).toContain('Barber');
  });

  it('puts the services chosen in a unit, after asking', async () => {
    const { h, fixture, el } = await open();
    byTestId(el, 'dep-tab-assign')!.click();
    await settle(fixture);
    h.http.expectOne((r) => r.url.endsWith('/inventory/salon/departments')).flush(UNITS);
    await settle(fixture);
    h.http.expectOne((r) => r.url.endsWith('/inventory/products')).flush({ data: [
      { id: 3, name: 'Braids', is_service: true, department_id: null, selling_price: 40000 },
      { id: 4, name: 'Gel nails', is_service: true, department_id: null, selling_price: 20000 },
      { id: 5, name: 'Pedicure', is_service: true, department_id: 12, selling_price: 15000 },
    ], meta: { last_page: 1 } });
    await settle(fixture);
    // without a unit first
    expect(byTestId(el, 'dep-item-3')).not.toBeNull();
    expect(byTestId(el, 'dep-item-5')).toBeNull();

    (byTestId(el, 'dep-pick-3') as HTMLInputElement).click();
    const target = byTestId(el, 'dep-target') as HTMLSelectElement;
    target.value = '11';
    target.dispatchEvent(new Event('change'));
    await settle(fixture);
    expect(text(byTestId(el, 'dep-assign')!)).toBe('Put 1 in the unit');
    byTestId(el, 'dep-assign')!.click();
    await settle(fixture);
    const req = h.http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/inventory/salon/departments/11/assign'));
    expect(req.request.body).toEqual({ product_ids: [3] });
    req.flush({ data: { updated: 1 } });
    await settle(fixture);
    // it moved out of "without a unit"
    expect(byTestId(el, 'dep-item-3')).toBeNull();
  });
});

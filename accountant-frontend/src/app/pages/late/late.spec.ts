import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { byTestId, configure, settle } from '../../testing';
import { LatePage, readLate, readLateOne } from './late';

describe('late in/out page', () => {
  it('reads the totals, each service, each staff member and the services marked', () => {
    const r = readLate({
      totals: { collected: 6000, count: 3, paid: 1500, balance: 4500 },
      services: [{ product_id: 90, name: 'Nywele ya mkono', count: 2, amount: '4000' }],
      marked: [{ product_id: 90, name: 'Nywele ya mkono', price: 2000 }, { product_id: 95, name: 'Kutinda nyusi', price: 2000 }],
      staff: [{ staff_id: 'a1', name: 'Asha', services: 3, earned: 6000, paid: 1500, balance: 4500 }],
    });
    expect(r).toMatchObject({ collected: 6000, count: 3, paid: 1500, balance: 4500 });
    expect(r.services[0]).toEqual({ name: 'Nywele ya mkono', count: 2, amount: 4000 });
    expect(r.marked.map((m) => m.name)).toEqual(['Nywele ya mkono', 'Kutinda nyusi']);
    expect(r.staff[0]).toEqual({ staffId: 'a1', name: 'Asha', services: 3, earned: 6000, paid: 1500, balance: 4500 });
    expect(readLate({}).staff).toEqual([]);
  });

  it('reads every line received in the period: when, from which client, for which service, done by whom', () => {
    const r = readLate({
      entries: [{ id: 9, at: '2026-12-05 19:54:00', client: 'RAHEL', service: 'Kutinda nyusi', quantity: 1, staff: 'Naza', staff_id: 'a1', amount: '2000', method: '' }],
    });
    expect(r.entries[0]).toEqual({ id: 9, at: '2026-12-05 19:54:00', client: 'RAHEL', service: 'Kutinda nyusi', quantity: 1, staff: 'Naza', staffId: 'a1', amount: 2000, method: 'cash' });
    expect(readLate({}).entries).toEqual([]);
  });

  it('reads one staff member: what they did and what they were paid', () => {
    const o = readLateOne({
      staff_id: 'a1', name: 'Asha', earned: 2000, paid: 0, balance: 2000,
      entries: [{ id: 5, number: 'L-20261203-0005', at: '2026-12-03 18:40:00', service: 'Kuchambua', quantity: 1, amount: 2000, client: null }],
      payments: [{ id: 2, paid_on: '2026-12-03', amount: '1000', method: '', reference: null, note: null }],
    });
    expect(o.entries[0]).toEqual({ id: 5, number: 'L-20261203-0005', at: '2026-12-03 18:40:00', service: 'Kuchambua', quantity: 1, amount: 2000, client: '' });
    expect(o.payments[0]).toEqual({ id: 2, paidOn: '2026-12-03', amount: 1000, method: 'cash', reference: '', note: '' });
    expect(readLateOne({}).entries).toEqual([]);
  });

  it('each line received has its own columns, and the totals of a staff member span their lines', async () => {
    const h = configure({});
    const fixture = TestBed.createComponent(LatePage);
    fixture.detectChanges();
    h.http.match(() => true).filter((r) => r.request.url.endsWith('/inventory/salon/late')).forEach((r) =>
      r.flush({ data: {
        totals: { collected: 4000, count: 2, paid: 0, balance: 4000 }, services: [], marked: [],
        staff: [{ staff_id: 'a1', name: 'Esther', services: 2, earned: 4000, paid: 0, balance: 4000 }, { staff_id: 'b2', name: 'Daudi', services: 0, earned: 0, paid: 0, balance: 0 }],
        entries: [
          { id: 2, at: '2026-12-05 20:17:00', client: 'REST', service: 'Kufumua', quantity: 1, staff: 'Esther', staff_id: 'a1', amount: 2000, method: 'cash' },
          { id: 1, at: '2026-12-03 20:59:00', client: 'Dr mwanaidy', service: 'Kuchambua', quantity: 1, staff: 'Esther', staff_id: 'a1', amount: 2000, method: 'cash' },
        ],
      } }));
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    const head = Array.from(el.querySelectorAll('[data-testid=li-staff] thead th')).map((th) => th.textContent?.trim());
    expect(head).toEqual(['#', 'Date', 'Name', 'Client', 'Service', 'Amount (TZS)', 'Services', 'Brought in', 'Paid to staff', 'Actions']);

    const first = byTestId(el, 'li-staff-a1') as HTMLElement;
    expect(first.querySelector('td[rowspan="2"]')).not.toBeNull();
    expect(first.textContent).toContain('REST');
    expect(first.textContent).toContain('Kufumua');
    expect((byTestId(el, 'li-recv-1') as HTMLElement).textContent).toContain('Dr mwanaidy');
    expect((byTestId(el, 'li-recv-1') as HTMLElement).querySelectorAll('td').length).toBe(4);
    expect((byTestId(el, 'li-staff-b2') as HTMLElement).textContent).toContain('—');
  });
});

import { describe, expect, it } from 'vitest';

import { readLate, readLateOne } from './late';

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
});

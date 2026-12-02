import { describe, expect, it } from 'vitest';

import { notificationTarget } from './notification-target';

describe('where a message of the bell leads', () => {
  it('each kind opens the page where it is acted on, at the item when there is one', () => {
    expect(notificationTarget({ type: 'salon_expense_pending', data: { expense_id: 33 } })).toEqual({ path: '/expenses', query: { focus: '33' } });
    expect(notificationTarget({ type: 'return_pending', data: { sale_return_id: 3, sale_id: 127 } })).toEqual({ path: '/sales', query: { focus: '3' } });
    expect(notificationTarget({ type: 'return_decided', data: { sale_return_id: 3 } })?.path).toBe('/sales');
    expect(notificationTarget({ type: 'salon_new_booking', data: { appointment_id: 9 } })?.path).toBe('/appointments');
    expect(notificationTarget({ type: 'salon_payout', data: { payout_id: 1 } })?.path).toBe('/payroll');
    expect(notificationTarget({ type: 'salon_branch_low_stock', data: {} })?.path).toBe('/branch-stock');
    expect(notificationTarget({ type: 'salon_cash_discrepancy', data: {} })?.path).toBe('/cashbook');
    expect(notificationTarget({ type: 'inventory_month_report', data: { month: '2026-11' } })?.path).toBe('/dashboard');
    // no record named: the page, without an item
    expect(notificationTarget({ type: 'salon_expense_pending', data: null })).toEqual({ path: '/expenses', query: undefined });
    // only the phone app has these, and an unknown kind goes nowhere
    expect(notificationTarget({ type: 'salon_dayoff_request', data: { request_id: 4 } })).toBeNull();
    expect(notificationTarget({ type: 'something_new', data: {} })).toBeNull();
  });
});

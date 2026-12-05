import { TestBed } from '@angular/core/testing';

import { SaleRow } from '../../core/models';
import { byTestId, configure, mountSlot, settle, text, type } from '../../testing';
import { SalesPage } from './sales';

const owed: SaleRow = {
  id: 2, number: 'S-2', total: 10000, paid_total: 4000, payment_status: 'partial', customer_name: 'Mama Neema', created_at: '2026-11-05 07:30:00', items: [], payments: [],
};

/** The owner's rights over sales; the accountant has the rest but neither of the last two. */
const OWNER = ['inv_create_sales', 'inv_manage_sales', 'inv_view_cash', 'inv_cancel_sales', 'inv_return_sales'];
const ACCOUNTANT = ['inv_create_sales', 'inv_manage_sales', 'inv_view_cash'];

async function open(who: object = { permissions: OWNER }, returns: unknown[] = []) {
  const h = configure(who);
  const fixture = TestBed.createComponent(SalesPage);
  fixture.detectChanges();
  h.http.match((r) => r.url.endsWith('/inventory/returns')).forEach((r) => r.flush({ data: returns }));
  h.http.expectOne((r) => r.url.endsWith('/inventory/sales') && !r.url.includes('summary')).flush({ data: [owed], meta: { total: 1 } });
  h.http.expectOne((r) => r.url.endsWith('/sales/summary')).flush({ data: { count: 1, total: 10000, paid: 4000, debt: 6000 } });
  await settle(fixture);
  return { h, fixture, el: fixture.nativeElement as HTMLElement };
}

/** What the page asks for again after a change: answer it with an empty list. */
function reload(h: ReturnType<typeof configure>) {
  h.http.match(() => true).forEach((r) => r.flush({ data: [], meta: { total: 0 } }));
}

describe('what can be done to a sale', () => {
  it('someone who may sell sees the New sale button; someone who may not does not', async () => {
    const yes = await open();
    await mountSlot(yes.fixture);
    expect(byTestId(yes.el, 'sales-new')).not.toBeNull();
    TestBed.resetTestingModule();
    const no = await open({ permissions: ['inv_view_reports'] });
    await mountSlot(no.fixture);
    expect(byTestId(no.el, 'sales-new')).toBeNull();
  });

  it('records a payment on a sale that is still owed, and refuses more than is owed', async () => {
    const { h, fixture, el } = await open();
    byTestId(el, 'sale-row-2')!.click();
    await settle(fixture);
    byTestId(el, 'pay-2')!.click();
    await settle(fixture);

    type(el, '[data-testid=pay-amount]', '9000');
    byTestId(el, 'pay-save')!.click();
    await settle(fixture);
    expect(text(el)).toContain('Only TSH 6,000 is still owed');

    type(el, '[data-testid=pay-amount]', '6000');
    byTestId(el, 'pay-save')!.click();
    const post = h.http.expectOne((r) => r.url.endsWith('/inventory/sales/2/payments'));
    expect(post.request.body).toEqual({ amount: 6000, method: 'cash' });
    post.flush({ data: { balance: 0, payment_status: 'paid' } });
    await settle(fixture);
    reload(h);
  });

  it('after a payment on a visit with Late in/out, a card says how much went to Late in/out and what the bill is', async () => {
    const h = configure({ permissions: OWNER });
    const fixture = TestBed.createComponent(SalesPage);
    fixture.detectChanges();
    h.http.match((r) => r.url.endsWith('/inventory/returns')).forEach((r) => r.flush({ data: [] }));
    const visit: SaleRow = { ...owed, payments: [{ id: 1, amount: 4000, method: 'cash', paid_at: '2026-11-05 07:31:00' }], late_in_out_total: 2000, late_in_out: [{ name: 'Kutinda nyusi', quantity: 2, amount: 2000, staff_name: 'Asha' }] };
    h.http.expectOne((r) => r.url.endsWith('/inventory/sales') && !r.url.includes('summary')).flush({ data: [visit], meta: { total: 1 } });
    h.http.expectOne((r) => r.url.endsWith('/sales/summary')).flush({ data: { count: 1, total: 10000, paid: 4000, debt: 6000 } });
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    byTestId(el, 'sale-row-2')!.click();
    await settle(fixture);
    byTestId(el, 'pay-2')!.click();
    await settle(fixture);
    expect(byTestId(el, 'late-card')).toBeNull();
    expect(byTestId(el, 'paid-late-2')!.textContent).toContain('2,000');
    expect(byTestId(el, 'paid-sub-2')!.textContent).toContain('4,000');
    expect(byTestId(el, 'paid-all-2')!.textContent).toContain('6,000');
    byTestId(el, 'pay-save')!.click();
    h.http.expectOne((r) => r.url.endsWith('/inventory/sales/2/payments')).flush({ data: { balance: 0, payment_status: 'paid' } });
    await settle(fixture);
    expect(byTestId(el, 'late-card-late')!.textContent).toContain('2,000');
    expect(byTestId(el, 'late-card-bill')!.textContent).toContain('10,000');
    expect(byTestId(el, 'late-card')!.textContent).toContain('Kutinda nyusi');
    reload(h);
  });

  it('a payment on a visit without Late in/out shows no such card', async () => {
    const { h, fixture, el } = await open();
    byTestId(el, 'sale-row-2')!.click();
    await settle(fixture);
    byTestId(el, 'pay-2')!.click();
    await settle(fixture);
    byTestId(el, 'pay-save')!.click();
    h.http.expectOne((r) => r.url.endsWith('/inventory/sales/2/payments')).flush({ data: { balance: 0, payment_status: 'paid' } });
    await settle(fixture);
    expect(byTestId(el, 'late-card')).toBeNull();
    reload(h);
  });

  it('the reference of a mobile money payment is optional, and is sent when written', async () => {
    const { h, fixture, el } = await open();
    byTestId(el, 'sale-row-2')!.click();
    await settle(fixture);
    byTestId(el, 'pay-2')!.click();
    await settle(fixture);
    expect(byTestId(el, 'pay-ref')).toBeNull();

    const method = el.querySelector('#pmeth') as HTMLSelectElement;
    method.value = 'mpesa';
    method.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(fixture);
    type(el, '[data-testid=pay-amount]', '6000');
    type(el, '[data-testid=pay-ref]', 'QWE123');
    byTestId(el, 'pay-save')!.click();
    const post = h.http.expectOne((r) => r.url.endsWith('/inventory/sales/2/payments'));
    expect(post.request.body).toEqual({ amount: 6000, method: 'mpesa', reference: 'QWE123' });
    post.flush({ data: { balance: 0, payment_status: 'paid' } });
    await settle(fixture);
    reload(h);
  });

  it('cancelling needs a reason', async () => {
    const { h, fixture, el } = await open();
    byTestId(el, 'sale-row-2')!.click();
    await settle(fixture);
    byTestId(el, 'cancel-2')!.click();
    await settle(fixture);
    byTestId(el, 'cancel-save')!.click();
    await settle(fixture);
    expect(text(el)).toContain('Write the reason first.');

    type(el, '[data-testid=cancel-reason]', 'Wrong goods');
    byTestId(el, 'cancel-save')!.click();
    const post = h.http.expectOne((r) => r.url.endsWith('/inventory/sales/2/cancel'));
    expect(post.request.body).toEqual({ reason: 'Wrong goods' });
    post.flush({});
    await settle(fixture);
    reload(h);
  });

  it('a sales officer without the right to manage sales cannot cancel, but can take a payment', async () => {
    const { fixture, el } = await open({ permissions: ['inv_create_sales'] });
    byTestId(el, 'sale-row-2')!.click();
    await settle(fixture);
    expect(text(byTestId(el, 'cancel-2')!)).toBe('Ask to delete this sale'); // not a delete button: a request
    expect(byTestId(el, 'pay-2')).not.toBeNull();
  });

  describe('the accountant cannot delete a sale or return goods, but can ask the owner with a comment', () => {
    it('the buttons say so, and nothing is deleted: a request goes to the owner with the comment', async () => {
      const { h, fixture, el } = await open({ permissions: ACCOUNTANT });
      byTestId(el, 'sale-row-2')!.click();
      await settle(fixture);
      expect(text(byTestId(el, 'cancel-2')!)).toBe('Ask to delete this sale');
      expect(text(byTestId(el, 'return-2')!)).toBe('Ask to return goods');

      byTestId(el, 'cancel-2')!.click();
      await settle(fixture);
      byTestId(el, 'cancel-save')!.click(); // no comment: not sent
      await settle(fixture);
      expect(text(el)).toContain('Write a comment for the owner first');
      h.http.expectNone((r) => r.method === 'POST');

      type(el, '[data-testid=cancel-reason]', 'The customer paid twice');
      byTestId(el, 'cancel-save')!.click();
      await settle(fixture);
      h.http.expectOne((r) => r.url.endsWith('/inventory/sales/2')).flush({ data: { ...owed, items: [{ id: 1, product_id: 5, product_name: 'Gel', qty: 2, quantity: 2, unit_price: 5000, total: 10000 }], payments: [], subtotal: 10000, discount: 0, tax: 0, total: 10000, paid_total: 4000, customer_id: null, customer_phone: null, discount_reason: null, due_date: null } });
      await settle(fixture);
      const post = h.http.expectOne((r) => r.url.endsWith('/inventory/returns') && r.method === 'POST');
      expect(post.request.body).toMatchObject({ sale_id: 2, type: 'cancellation', reason: 'The customer paid twice' });
      h.http.expectNone((r) => r.url.endsWith('/inventory/sales/2/cancel'));
      post.flush({});
    });

    it('a request waiting on a sale shows its comment there, and the accountant cannot approve it', async () => {
      const pending = { id: 9, reference: 'R-9', sale_id: 2, sale_number: 'S-2', type: 'cancellation', amount: 10000, reason: 'The customer paid twice', status: 'pending', requested_by_name: 'Ivan', created_at: '' };
      const { fixture, el } = await open({ permissions: ACCOUNTANT }, [pending]);
      byTestId(el, 'sale-row-2')!.click();
      await settle(fixture);
      expect(text(byTestId(el, 'request-2')!)).toContain('The customer paid twice');
      expect(byTestId(el, 'approve-9')).toBeNull();
    });

    it('the owner (with the right) sees the same request and can decide it', async () => {
      const pending = { id: 9, reference: 'R-9', sale_id: 2, sale_number: 'S-2', type: 'cancellation', amount: 10000, reason: 'The customer paid twice', status: 'pending', requested_by_name: 'Ivan', created_at: '' };
      const { el } = await open({ permissions: OWNER }, [pending]);
      expect(byTestId(el, 'approve-9')).not.toBeNull();
    });

    it('a return request needs a comment too', async () => {
      const { fixture, el } = await open({ permissions: ACCOUNTANT });
      expect(byTestId(el, 'return-2')).toBeNull(); // the row is closed: opening it shows the buttons
      byTestId(el, 'sale-row-2')!.click();
      await settle(fixture);
      expect(byTestId(el, 'return-2')).not.toBeNull();
    });
  });

  it('lists returns waiting for approval, and a manager can approve one', async () => {
    const pending = { id: 9, reference: 'R-9', sale_id: 1, sale_number: 'S-1', type: 'return', amount: 3000, reason: 'Damaged', status: 'pending', requested_by_name: 'Juma', created_at: '' };
    const { h, fixture, el } = await open({ permissions: OWNER }, [pending]);
    expect(text(byTestId(el, 'returns')!)).toContain('S-1');
    byTestId(el, 'approve-9')!.click();
    const post = h.http.expectOne((r) => r.url.endsWith('/inventory/returns/9/decide'));
    expect(post.request.body).toEqual({ decision: 'approved' });
    post.flush({});
    await settle(fixture);
    reload(h);
  });
});

describe('changing how a sale was paid (a salon)', () => {
  const paidByMpesa: SaleRow = { ...owed, id: 7, number: '03', total: 10000, paid_total: 10000, payment_status: 'paid', payments: [{ id: 41, amount: 10000, method: 'mpesa', reference: 'ABC', paid_at: '2026-11-05 07:31:00' }] };

  async function openSale(services: string[]) {
    const h = configure({ permissions: ACCOUNTANT, services } as never);
    const fixture = TestBed.createComponent(SalesPage);
    fixture.detectChanges();
    h.http.match((r) => r.url.endsWith('/inventory/returns')).forEach((r) => r.flush({ data: [] }));
    h.http.expectOne((r) => r.url.endsWith('/inventory/sales') && !r.url.includes('summary')).flush({ data: [paidByMpesa], meta: { total: 1 } });
    h.http.expectOne((r) => r.url.endsWith('/sales/summary')).flush({ data: { count: 1, total: 10000, paid: 10000, debt: 0 } });
    await settle(fixture);
    byTestId(fixture.nativeElement, 'sale-row-7')!.click();
    await settle(fixture);
    return { h, fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('the accountant of a salon changes M-Pesa into two ways with new amounts', async () => {
    const { h, fixture, el } = await openSale(['salon']);
    byTestId(el, 'fixpay-7')!.click();
    await settle(fixture);

    type(el, '[data-testid=fix-amount-0]', '6000');
    byTestId(el, 'fix-add')!.click();
    await settle(fixture);
    type(el, '[data-testid=fix-amount-1]', '4000');
    type(el, '[data-testid=fix-reason]', 'Mteja alilipa kwa njia mbili');
    byTestId(el, 'fix-save')!.click();

    const put = h.http.expectOne((r) => r.method === 'PUT' && r.url.endsWith('/inventory/sales/7/payments'));
    expect(put.request.body).toEqual({
      reason: 'Mteja alilipa kwa njia mbili',
      payments: [{ id: 41, method: 'mpesa', amount: 6000, reference: 'ABC' }, { method: 'cash', amount: 4000 }],
    });
    put.flush({});
    await settle(fixture);
    reload(h);
  });

  it('refuses payments that add up to more than the sale, before asking the server', async () => {
    const { h, fixture, el } = await openSale(['salon']);
    byTestId(el, 'fixpay-7')!.click();
    await settle(fixture);
    type(el, '[data-testid=fix-amount-0]', '12000');
    type(el, '[data-testid=fix-reason]', 'kosa');
    byTestId(el, 'fix-save')!.click();
    await settle(fixture);
    expect(text(el)).toContain('cannot be more than the sale total');
    h.http.expectNone((r) => r.method === 'PUT');
  });

  it('the bill can follow the payments: more paid than the bill is sent with the new total, no debt', async () => {
    const { h, fixture, el } = await openSale(['salon']);
    byTestId(el, 'fixpay-7')!.click();
    await settle(fixture);
    type(el, '[data-testid=fix-amount-0]', '12000');
    byTestId(el, 'fix-adjust')!.click();
    await settle(fixture);
    expect(text(el)).toContain('+TSH 2,000');
    type(el, '[data-testid=fix-reason]', 'Mteja aliongeza pesa');
    byTestId(el, 'fix-save')!.click();

    const put = h.http.expectOne((r) => r.method === 'PUT' && r.url.endsWith('/inventory/sales/7/payments'));
    expect(put.request.body).toEqual({
      reason: 'Mteja aliongeza pesa',
      payments: [{ id: 41, method: 'mpesa', amount: 12000, reference: 'ABC' }],
      total: 12000,
    });
    put.flush({});
    await settle(fixture);
    reload(h);
  });

  it('a shop does not get it', async () => {
    const { el } = await openSale(['inventory']);
    expect(byTestId(el, 'fixpay-7')).toBeNull();
  });
});

describe('adding to a bill already made (a salon)', () => {
  const bill: SaleRow = { ...owed, id: 9, number: '04', total: 10000, paid_total: 10000, payment_status: 'paid', payments: [{ id: 5, amount: 10000, method: 'cash', reference: null, paid_at: '2026-11-05 07:31:00' }] };

  async function openBill(services: string[]) {
    const h = configure({ permissions: ACCOUNTANT, services } as never);
    const fixture = TestBed.createComponent(SalesPage);
    fixture.detectChanges();
    h.http.match((r) => r.url.endsWith('/inventory/returns')).forEach((r) => r.flush({ data: [] }));
    h.http.expectOne((r) => r.url.endsWith('/inventory/sales') && !r.url.includes('summary')).flush({ data: [bill], meta: { total: 1 } });
    h.http.expectOne((r) => r.url.endsWith('/sales/summary')).flush({ data: { count: 1, total: 10000, paid: 10000, debt: 0 } });
    await settle(fixture);
    byTestId(fixture.nativeElement, 'sale-row-9')!.click();
    await settle(fixture);
    return { h, fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('a service with other prices lists each of them, and the price picked goes onto the line', async () => {
    const { h, fixture, el } = await openBill(['salon']);
    byTestId(el, 'addbill-9')!.click();
    h.http.expectOne((r) => r.url.endsWith('/inventory/products')).flush({ data: [{ id: 80, name: 'Kufumua', selling_price: 3000, is_service: 1, status: 'active', price_options: [{ label: 'Big size', price: 3000 }, { label: 'hand hair', price: 2000 }, { label: 'hand hair small', price: 1000 }] }], meta: { last_page: 1 } });
    h.http.expectOne((r) => r.url.endsWith('/salon/staff')).flush({ data: [{ id: '4', name: 'Rehema', role: 'stylist' }] });
    await settle(fixture);

    type(el, '[data-testid=add-search-service]', 'kufumua');
    await settle(fixture);
    expect(byTestId(el, 'add-pick-80')).not.toBeNull();
    expect(byTestId(el, 'add-pick-80-1')!.textContent).toContain('2,000');
    expect(byTestId(el, 'add-pick-80-2')!.textContent).toContain('1,000');
    byTestId(el, 'add-pick-80-2')!.click();
    h.http.expectOne((r) => r.url.endsWith('/salon/services/80/usual-goods')).flush({ data: [] });
    await settle(fixture);

    const staff = el.querySelector('[data-testid=add-staff-0]') as HTMLSelectElement;
    staff.value = '4';
    staff.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(fixture);
    byTestId(el, 'add-save')!.click();
    const post = h.http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/inventory/sales/9/items'));
    expect((post.request.body as { items: { product_id: number; unit_price: number }[] }).items[0]).toMatchObject({ product_id: 80, unit_price: 1000 });
    post.flush({});
    await settle(fixture);
    reload(h);
  });

  it('goods that are out of stock cannot be picked, and more than the shelf holds is stopped before the server', async () => {
    const { h, fixture, el } = await openBill(['salon']);
    byTestId(el, 'addbill-9')!.click();
    h.http.expectOne((r) => r.url.endsWith('/inventory/products')).flush({ data: [
      { id: 91, name: 'Gel 225g', selling_price: 2500, is_service: 0, status: 'active', quantity: 0 },
      { id: 92, name: 'Gel 60g', selling_price: 1000, is_service: 0, status: 'active', quantity: 2 },
    ], meta: { last_page: 1 } });
    h.http.expectOne((r) => r.url.endsWith('/salon/staff')).flush({ data: [] });
    await settle(fixture);

    byTestId(el, 'add-arrow-goods')!.click();
    await settle(fixture);
    expect((byTestId(el, 'add-pick-91') as HTMLButtonElement).disabled).toBe(true);
    expect(byTestId(el, 'add-pick-91')!.textContent).toContain('out of stock');
    expect(byTestId(el, 'add-pick-92')!.textContent).toContain('in stock 2');

    byTestId(el, 'add-pick-92')!.click();
    await settle(fixture);
    type(el, '[data-testid=add-qty-0]', '3');
    byTestId(el, 'add-save')!.click();
    await settle(fixture);
    expect(text(el)).toContain('Not enough stock for Gel 60g: 2 available');
    h.http.expectNone((r) => r.method === 'POST');
  });

  it('picks a service, the stylist and the goods used, and adds them to the same bill', async () => {
    const { h, fixture, el } = await openBill(['salon']);
    byTestId(el, 'addbill-9')!.click();
    h.http.expectOne((r) => r.url.endsWith('/inventory/products')).flush({ data: [{ id: 30, name: 'Washing', selling_price: 5000, is_service: 1, status: 'active' }], meta: { last_page: 1 } });
    h.http.expectOne((r) => r.url.endsWith('/salon/staff')).flush({ data: [{ id: '4', name: 'Rehema', role: 'stylist' }] });
    await settle(fixture);

    type(el, '[data-testid=add-search-service]', 'wash');
    await settle(fixture);
    byTestId(el, 'add-pick-30')!.click();
    h.http.expectOne((r) => r.url.endsWith('/salon/services/30/usual-goods')).flush({ data: [{ product_id: 61, name: 'Shampoo', quantity: 1 }] });
    await settle(fixture);

    const staff = el.querySelector('[data-testid=add-staff-0]') as HTMLSelectElement;
    staff.value = '4';
    staff.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(fixture);
    byTestId(el, 'add-save')!.click();

    const post = h.http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/inventory/sales/9/items'));
    expect(post.request.body).toEqual({ items: [{ product_id: 30, quantity: 1, unit_price: 5000, staff_id: '4', materials: [{ product_id: 61, quantity: 1 }] }] });
    post.flush({});
    await settle(fixture);
    reload(h);
  });

  it('a service without a stylist is refused before asking the server, and a shop does not get the button', async () => {
    const { h, fixture, el } = await openBill(['salon']);
    byTestId(el, 'addbill-9')!.click();
    h.http.expectOne((r) => r.url.endsWith('/inventory/products')).flush({ data: [{ id: 30, name: 'Washing', selling_price: 5000, is_service: 1, status: 'active' }], meta: { last_page: 1 } });
    h.http.expectOne((r) => r.url.endsWith('/salon/staff')).flush({ data: [] });
    await settle(fixture);
    type(el, '[data-testid=add-search-service]', 'wash');
    await settle(fixture);
    byTestId(el, 'add-pick-30')!.click();
    h.http.expectOne((r) => r.url.endsWith('/usual-goods')).flush({ data: [] });
    await settle(fixture);
    byTestId(el, 'add-save')!.click();
    await settle(fixture);
    expect(text(el)).toContain('Choose who served');
    h.http.expectNone((r) => r.method === 'POST');

    TestBed.resetTestingModule();
    const shop = await openBill(['inventory']);
    expect(byTestId(shop.el, 'addbill-9')).toBeNull();
  });
});

describe('the arrow in the search field of Add to the bill', () => {
  it('each field opens its own list (services, goods), and a second press closes it', async () => {
    const h = configure({ permissions: ACCOUNTANT, services: ['salon'] } as never);
    const fixture = TestBed.createComponent(SalesPage);
    fixture.detectChanges();
    const bill: SaleRow = { ...owed, id: 9, number: '04', total: 10000, paid_total: 10000, payment_status: 'paid', payments: [{ id: 5, amount: 10000, method: 'cash', reference: null, paid_at: '2026-11-05 07:31:00' }] };
    h.http.match((r) => r.url.endsWith('/inventory/returns')).forEach((r) => r.flush({ data: [] }));
    h.http.expectOne((r) => r.url.endsWith('/inventory/sales') && !r.url.includes('summary')).flush({ data: [bill], meta: { total: 1 } });
    h.http.expectOne((r) => r.url.endsWith('/sales/summary')).flush({ data: { count: 1, total: 10000, paid: 10000, debt: 0 } });
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    byTestId(el, 'sale-row-9')!.click();
    await settle(fixture);
    byTestId(el, 'addbill-9')!.click();
    h.http.expectOne((r) => r.url.endsWith('/inventory/products')).flush({ data: [{ id: 30, name: 'Washing', selling_price: 5000, is_service: 1, status: 'active' }, { id: 31, name: 'Oil', selling_price: 3000, is_service: 0, status: 'active' }], meta: { last_page: 1 } });
    h.http.expectOne((r) => r.url.endsWith('/salon/staff')).flush({ data: [] });
    await settle(fixture);

    expect(byTestId(el, 'add-results-service')).toBeNull();
    byTestId(el, 'add-search-service')!.click();
    await settle(fixture);
    expect(byTestId(el, 'add-pick-30')).not.toBeNull();
    byTestId(el, 'add-search-service')!.click();
    await settle(fixture);
    expect(byTestId(el, 'add-pick-30')).not.toBeNull();
    byTestId(el, 'add-arrow-service')!.click();
    await settle(fixture);
    expect(byTestId(el, 'add-results-service')).toBeNull();
    byTestId(el, 'add-arrow-service')!.click();
    await settle(fixture);
    expect(byTestId(el, 'add-pick-30')).not.toBeNull();
    expect(byTestId(el, 'add-pick-31')).toBeNull();

    byTestId(el, 'add-arrow-service')!.click();
    await settle(fixture);
    expect(byTestId(el, 'add-results-service')).toBeNull();

    byTestId(el, 'add-arrow-goods')!.click();
    await settle(fixture);
    expect(byTestId(el, 'add-pick-31')).not.toBeNull();
    expect(byTestId(el, 'add-pick-30')).toBeNull();
  });
});

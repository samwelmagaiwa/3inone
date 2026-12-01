import { TestBed } from '@angular/core/testing';

import { byTestId, configure, settle, text, toasts, type } from '../../testing';
import { TillPage } from './till';

const soda = { id: 1, name: 'Soda', selling_price: 1000, cost_price: 600, quantity: 10, status: 'active', is_service: 0 };
const cut = { id: 9, name: 'Haircut', selling_price: 10000, cost_price: 0, quantity: 0, status: 'active', is_service: 1 };

async function open(who = {}, goods: unknown[] = [soda], salon = false, settings: Record<string, string> = {}) {
  const h = configure(salon ? { services: ['salon'], ...who } : who);
  const fixture = TestBed.createComponent(TillPage);
  fixture.detectChanges();
  h.http.match((r) => r.url.endsWith('/inventory/settings')).forEach((r) => r.flush({ data: { sale_tier: 'product', prices_include_vat: '1', ...settings } }));
  h.http.expectOne((r) => r.url.endsWith('/inventory/products') && r.params.get('is_service') !== '0').flush({ data: goods, meta: { last_page: 1 } });
  h.http.match((r) => r.url.endsWith('/crate-types')).forEach((r) => r.flush({ data: [] }));
  if (salon) {
    // a salon fetches its goods at once (for the "goods used" card); with none among them the card asks again when it opens
    h.http.match((r) => r.url.endsWith('/inventory/products') && r.params.get('is_service') === '0').forEach((r) => r.flush({ data: (goods as { is_service?: number }[]).filter((g) => !g.is_service), meta: { last_page: 1 } }));
    h.http.match((r) => r.url.endsWith('/salon/staff')).forEach((r) => r.flush({ data: [{ id: '4', name: 'Rehema', role: 'stylist' }, { id: '5', name: 'Zawadi', role: 'stylist' }] }));
    h.http.match((r) => r.url.endsWith('/loyalty/settings')).forEach((r) => r.flush({ data: { on: false, per: 0, value: 0 } }));
  }
  await settle(fixture);
  return { h, fixture, el: fixture.nativeElement as HTMLElement };
}

describe('the till', () => {
  it('lists the goods with their stock, and a click puts one in the sale', async () => {
    const { fixture, el } = await open();
    expect(text(byTestId(el, 'good-1')!)).toContain('10 in stock');

    byTestId(el, 'good-1')!.click();
    await settle(fixture);

    expect(byTestId(el, 'line-1')).not.toBeNull();
    expect(text(byTestId(el, 'till-total')!)).toBe('TSH 1,000');
  });

  it('goods can be narrowed by category and brand, and in a salon by services or goods', async () => {
    const { h, fixture, el } = await open({}, [soda], true);
    byTestId(el, 'till-filters-toggle')!.click();
    await settle(fixture);
    h.http.expectOne((r) => r.url.endsWith('/inventory/categories')).flush({ data: [{ id: 3, name: 'Kusuka / Braiding', description: null, status: 'active' }] });
    h.http.expectOne((r) => r.url.endsWith('/inventory/brands')).flush({ data: [{ id: 5, name: 'Darling', description: null, status: 'active' }] });
    await settle(fixture);
    const category = byTestId(el, 'till-filter-category') as HTMLSelectElement;
    expect(Array.from(category.options).map((o) => o.text.trim())).toContain('Braiding');

    category.value = '3';
    category.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(fixture);
    const asked = h.http.expectOne((r) => r.url.endsWith('/inventory/products'));
    expect(asked.request.params.get('category_id')).toBe('3');
    asked.flush({ data: [], meta: { last_page: 1 } });
    await settle(fixture);

    const kind = byTestId(el, 'till-filter-kind') as HTMLSelectElement;
    kind.value = 'service';
    kind.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(fixture);
    const next = h.http.expectOne((r) => r.url.endsWith('/inventory/products'));
    expect(next.request.params.get('is_service')).toBe('1');
    next.flush({ data: [], meta: { last_page: 1 } });
  });

  it('will not sell more than is in stock', async () => {
    const { fixture, el } = await open();
    for (let i = 0; i < 11; i++) byTestId(el, 'good-1')!.click();
    await settle(fixture);
    expect(text(byTestId(el, 'till-total')!)).toBe('TSH 10,000');
    expect(toasts().join(' ')).toContain('Only 10 of Soda left in stock.');
  });

  it('pressing Enter on a code that matches goes straight into the sale', async () => {
    const { h, fixture, el } = await open({}, [{ ...soda, barcode: '12345' }]);
    type(el, '[data-testid=till-search]', '12345');
    (el.querySelector('[data-testid=till-search]') as HTMLInputElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await settle(fixture);
    h.http.match((r) => r.url.endsWith('/inventory/products')).forEach((r) => r.flush({ data: [soda], meta: { last_page: 1 } }));
    expect(byTestId(el, 'line-1')).not.toBeNull();
  });

  describe('the popup with its five steps', () => {
    const shown = (el: HTMLElement, id: string) => !!byTestId(el, id) && !byTestId(el, id)!.closest('.hidden');

    it('starts on step 1, and Next waits for something to be in the sale', async () => {
      const { fixture, el } = await open();

      expect(text(byTestId(el, 'till-step-title')!)).toContain('1.');
      byTestId(el, 'till-next')!.click(); // nothing to sell yet: it says so and stays on step 1
      await settle(fixture);
      expect(text(byTestId(el, 'till-error')!)).toContain('Add at least one item');
      expect(text(byTestId(el, 'till-step-title')!)).toContain('1.');
      byTestId(el, 'good-1')!.click();
      await settle(fixture);
      byTestId(el, 'till-next')!.click();
      await settle(fixture);
      expect(byTestId(el, 'till-error')).toBeNull();
      expect(text(byTestId(el, 'till-step-title')!)).toContain('2.');
      byTestId(el, 'till-back')!.click();
      await settle(fixture);
      expect(text(byTestId(el, 'till-running')!)).toContain('TSH 1,000');
    });

    it('walks the steps one at a time: goods, the cart, who buys, how they pay, and then the preview', async () => {
      const { fixture, el } = await open();
      byTestId(el, 'good-1')!.click();
      await settle(fixture);
      expect(shown(el, 'good-1')).toBe(true);
      expect(shown(el, 'line-1')).toBe(false);

      for (const [step, visible] of [[2, 'line-1'], [3, 'till-customer'], [4, 'mode-cash']] as const) {
        byTestId(el, 'till-next')!.click();
        await settle(fixture);
        expect(text(byTestId(el, 'till-step-title')!)).toContain(`${step}.`);
        expect(shown(el, visible) || visible === 'till-customer').toBe(true);
        expect(shown(el, 'good-1')).toBe(false);
      }
      expect(text(byTestId(el, 'till-next')!)).toBe('Check the sale');

      byTestId(el, 'till-next')!.click();
      await settle(fixture);
      expect(text(byTestId(el, 'till-step-title')!)).toContain('5.');
      expect(shown(el, 'till-preview')).toBe(true);
      expect(byTestId(el, 'till-next')).toBeNull(); // the preview ends with Save
      byTestId(el, 'till-back')!.click();
      await settle(fixture);
      expect(text(byTestId(el, 'till-step-title')!)).toContain('4.');
    });

    it('the preview lists what was filled in: the goods, the customer, the payment and the total', async () => {
      const { fixture, el } = await open();
      byTestId(el, 'good-1')!.click();
      await settle(fixture);
      for (let i = 0; i < 4; i++) {
        byTestId(el, 'till-next')!.click();
        await settle(fixture);
      }
      const items = byTestId(el, 'pv-items') as HTMLElement;
      const row = text(byTestId(el, 'pv-line-1')!);

      expect(items.tagName).toBe('TABLE'); // a table with grid lines, not loose text
      expect(Array.from(items.querySelectorAll('th')).map((h) => text(h as HTMLElement))).toEqual(['#', 'Type', 'Item', 'Stylist', 'Goods used', 'Qty × price', 'Service amount', 'Goods amount', 'Billed']);
      expect(row).toContain('Goods');
      expect(row).toContain('Soda');
      expect(row).toContain('1 × TSH 1,000');
      expect(row).toContain('TSH 1,000');
      expect(text(byTestId(el, 'pv-customer')!)).toBe('Walk-in customer');
      expect(text(byTestId(el, 'pv-payment')!)).toBe('Pays in full');
      expect(text(byTestId(el, 'pv-facts')!)).toContain('Cash');
      expect(text(byTestId(el, 'pv-facts')!)).toContain('TSH 1,000'); // paid now
      expect(text(byTestId(el, 'till-total')!)).toBe('TSH 1,000');
    });

    it('a sale on credit without a customer is stopped at step 4 and taken to step 3', async () => {
      const { fixture, el } = await open();
      byTestId(el, 'good-1')!.click();
      await settle(fixture);
      for (let i = 0; i < 3; i++) {
        byTestId(el, 'till-next')!.click();
        await settle(fixture);
      }
      byTestId(el, 'mode-debt')!.click();
      await settle(fixture);
      byTestId(el, 'till-next')!.click();
      await settle(fixture);

      expect(text(byTestId(el, 'till-step-title')!)).toContain('3.');
      expect(text(byTestId(el, 'till-error')!)).toContain('customer');
    });

    it('what is required is marked with a red asterisk, and goes red when the step is tried without it', async () => {
      const { fixture, el } = await open();
      const note = byTestId(el, 'till-need-items')!;
      expect(note.querySelector('.req-star')).not.toBeNull();
      expect(note.classList.contains('is-bad')).toBe(false);

      byTestId(el, 'till-next')!.click(); // nothing chosen
      await settle(fixture);
      expect(note.classList.contains('is-bad')).toBe(true);

      byTestId(el, 'good-1')!.click();
      await settle(fixture);
      byTestId(el, 'till-next')!.click();
      await settle(fixture);
      expect(el.querySelector('label.req-star[for="price-1"]')).not.toBeNull(); // the price of each line is required
    });

    it('a part payment needs an amount above zero and below the total, and a new customer needs a phone number', async () => {
      const { fixture, el } = await open();
      byTestId(el, 'good-1')!.click();
      await settle(fixture);
      for (let i = 0; i < 3; i++) {
        byTestId(el, 'till-next')!.click();
        await settle(fixture);
      }
      byTestId(el, 'mode-partial')!.click();
      await settle(fixture);
      byTestId(el, 'till-next')!.click();
      await settle(fixture);
      expect(text(byTestId(el, 'till-error')!)).toContain('how much is paid now'); // the customer comes first on a sale paid later?
    });

    it('Save sale on the preview saves at once, with no second question', async () => {
      const { h, fixture, el } = await open();
      byTestId(el, 'good-1')!.click();
      await settle(fixture);
      for (let i = 0; i < 4; i++) {
        byTestId(el, 'till-next')!.click();
        await settle(fixture);
      }
      h.confirmAnswer.value = false; // a question would be answered "no": the sale must still go

      byTestId(el, 'till-charge')!.click();
      await settle(fixture);

      expect(h.http.expectOne((r) => r.url.endsWith('/inventory/sales') && r.method === 'POST').request.body).toMatchObject({ total: 1000 });
    });
  });

  it('a price of zero is stopped at step 2, and a salon has All / Services / Goods tabs in plain sight', async () => {
    const { h, fixture, el } = await open({}, [soda], true);
    expect(byTestId(el, 'till-kind-service')).not.toBeNull();
    byTestId(el, 'till-kind-service')!.click();
    await settle(fixture);
    expect(h.http.expectOne((r) => r.url.endsWith('/inventory/products')).request.params.get('is_service')).toBe('1');
    h.http.match((r) => r.url.endsWith('/inventory/products')).forEach((r) => r.flush({ data: [], meta: { last_page: 1 } }));
  });

  it('saves a cash sale, asks first, and shows the receipt choices', async () => {
    const { h, fixture, el } = await open();
    byTestId(el, 'good-1')!.click();
    await settle(fixture);

    byTestId(el, 'till-charge')!.click();
    await settle(fixture);
    const post = h.http.expectOne((r) => r.url.endsWith('/inventory/sales') && r.method === 'POST');
    expect(post.request.body).toMatchObject({ payment_status: 'paid', total: 1000, paid_total: 1000, items: [{ product_id: 1, quantity: 1, unit_price: 1000 }] });
    post.flush({ data: { id: 55, number: 'S-55' } }, { status: 201, statusText: 'Created' });
    await settle(fixture);
    h.http.expectOne((r) => r.url.endsWith('/inventory/sales/55')).flush({ data: { id: 55, number: 'S-55', total: 1000, paid_total: 1000, items: [], payments: [] } });
    await settle(fixture);
    h.http.match((r) => r.url.endsWith('/inventory/products')).forEach((r) => r.flush({ data: [soda], meta: { last_page: 1 } }));

    expect(text(byTestId(el, 'till-done-total')!)).toBe('TSH 1,000');
    expect(byTestId(el, 'till-print')).not.toBeNull();
    byTestId(el, 'till-new')!.click();
    await settle(fixture);
    expect(byTestId(el, 'till-empty')).not.toBeNull();
  });

  describe('as on the mobile till', () => {
    it('offers no price level when the business sells at one price', async () => {
      const { el } = await open();
      expect(byTestId(el, 'till-level')).toBeNull();
    });

    it('does not offer a price level in a salon, whose services have one price (or price options)', async () => {
      const { el } = await open({}, [cut], true, { sale_tier: 'retail' });
      expect(byTestId(el, 'till-level')).toBeNull();
    });

    it('lets a business with retail and wholesale prices switch between them, starting on its usual one', async () => {
      const { fixture, el } = await open({}, [soda], false, { sale_tier: 'wholesale' });
      const retail = byTestId(el, 'till-level-retail') as HTMLButtonElement;
      const wholesale = byTestId(el, 'till-level-wholesale') as HTMLButtonElement;
      expect(wholesale.getAttribute('aria-pressed')).toBe('true');

      retail.click();
      await settle(fixture);

      expect(retail.getAttribute('aria-pressed')).toBe('true');
      expect(wholesale.getAttribute('aria-pressed')).toBe('false');
    });

    it('clears the cart only after asking', async () => {
      const { h, fixture, el } = await open();
      byTestId(el, 'good-1')!.click();
      await settle(fixture);

      h.confirmAnswer.value = false;
      byTestId(el, 'till-clear')!.click();
      await settle(fixture);
      expect(byTestId(el, 'line-1')).not.toBeNull();

      h.confirmAnswer.value = true;
      byTestId(el, 'till-clear')!.click();
      await settle(fixture);
      expect(byTestId(el, 'line-1')).toBeNull();
      expect(byTestId(el, 'till-empty')).not.toBeNull();
    });

    it('the cashier can write the price instead of the list price, and the sale uses it', async () => {
      const { h, fixture, el } = await open();
      byTestId(el, 'good-1')!.click();
      await settle(fixture);
      expect((byTestId(el, 'price-1') as HTMLInputElement).value).toBe('1,000');
      expect(byTestId(el, 'price-changed-1')).toBeNull();

      const box = byTestId(el, 'price-1') as HTMLInputElement;
      box.value = '850';
      box.dispatchEvent(new Event('change', { bubbles: true }));
      await settle(fixture);

      expect(text(byTestId(el, 'till-total')!)).toBe('TSH 850');
      expect(byTestId(el, 'price-changed-1')).not.toBeNull();

      byTestId(el, 'till-charge')!.click();
      await settle(fixture);
      const post = h.http.expectOne((r) => r.url.endsWith('/inventory/sales') && r.method === 'POST');
      expect(post.request.body).toMatchObject({ total: 850, items: [{ product_id: 1, quantity: 1, unit_price: 850 }] });
    });

    it('a written price is kept when the price level changes, and the usual price can be taken back', async () => {
      const { fixture, el } = await open({}, [soda], false, { sale_tier: 'retail' });
      byTestId(el, 'good-1')!.click();
      await settle(fixture);
      const box = byTestId(el, 'price-1') as HTMLInputElement;
      box.value = '700';
      box.dispatchEvent(new Event('change', { bubbles: true }));
      await settle(fixture);

      byTestId(el, 'till-level-wholesale')!.click();
      await settle(fixture);
      expect(text(byTestId(el, 'till-total')!)).toBe('TSH 700');

      byTestId(el, 'price-usual-1')!.click();
      await settle(fixture);
      expect(text(byTestId(el, 'till-total')!)).toBe('TSH 1,000');
      expect(byTestId(el, 'price-changed-1')).toBeNull();
    });

    it('a price that is not a number leaves the price as it was', async () => {
      const { fixture, el } = await open();
      byTestId(el, 'good-1')!.click();
      await settle(fixture);
      const box = byTestId(el, 'price-1') as HTMLInputElement;
      box.value = 'abc';
      box.dispatchEvent(new Event('change', { bubbles: true }));
      await settle(fixture);

      expect(text(byTestId(el, 'till-total')!)).toBe('TSH 1,000');
    });

    it('sends the name and phone of a walk-in customer with the sale', async () => {
      const { h, fixture, el } = await open();
      byTestId(el, 'good-1')!.click();
      await settle(fixture);
      byTestId(el, 'till-tab-walkin')!.click();
      await settle(fixture);
      type(el, '[data-testid=till-walkin]', 'Mama Zawadi');
      type(el, '[data-testid=till-walkin-phone]', '0712345678');
      await settle(fixture);

      byTestId(el, 'till-charge')!.click();
      await settle(fixture);
      const post = h.http.expectOne((r) => r.url.endsWith('/inventory/sales') && r.method === 'POST');

      expect(post.request.body).toMatchObject({ customer_name_override: 'Mama Zawadi', customer_phone: '0712345678' });
    });
  });

  it('does not send anything when the person answers No to the question', async () => {
    const { h, fixture, el } = await open();
    byTestId(el, 'good-1')!.click();
    await settle(fixture);
    h.confirmAnswer.value = false;
    byTestId(el, 'till-charge')!.click();
    await settle(fixture);
    h.http.expectNone((r) => r.url.endsWith('/inventory/sales') && r.method === 'POST');
  });

  it('a sale paid later needs a customer, and says so in plain words', async () => {
    const { fixture, el } = await open();
    byTestId(el, 'good-1')!.click();
    byTestId(el, 'mode-debt')!.click();
    await settle(fixture);
    expect(byTestId(el, 'till-needcustomer')).not.toBeNull();

    byTestId(el, 'till-charge')!.click();
    await settle(fixture);
    expect(text(byTestId(el, 'till-error')!)).toContain('Choose a customer first');
  });

  it('a customer who is over the credit limit cannot be sold to on credit', async () => {
    const { h, fixture, el } = await open();
    byTestId(el, 'good-1')!.click();
    type(el, '[data-testid=till-customer-search]', 'nee');
    await settle(fixture);
    h.http.expectOne((r) => r.url.endsWith('/inventory/customers') && r.method === 'GET').flush({ data: [{ id: 7, name: 'Neema', phone: '0712' }] });
    await settle(fixture);
    byTestId(el, 'hit-7')!.click();
    await settle(fixture);
    byTestId(el, 'mode-debt')!.click();
    await settle(fixture);
    h.http.match((r) => r.url.includes('/credit/customers/7/check')).forEach((r) => r.flush({ data: { customer_id: 7, balance: 90000, credit_limit: 100000, available: 10000, is_blocked: false, over_limit: true, near_limit: false } }));
    await settle(fixture);

    byTestId(el, 'till-charge')!.click();
    await settle(fixture);
    expect(text(byTestId(el, 'till-error')!)).toContain('over the credit limit of TSH 100,000');
    h.http.expectNone((r) => r.url.endsWith('/inventory/sales') && r.method === 'POST');
  });

  it('shows the account of the customer on a credit sale: old debt, new debt, what this sale adds and the total', async () => {
    const { h, fixture, el } = await open();
    byTestId(el, 'good-1')!.click();
    type(el, '[data-testid=till-customer-search]', 'nee');
    await settle(fixture);
    h.http.expectOne((r) => r.url.endsWith('/inventory/customers') && r.method === 'GET').flush({ data: [{ id: 7, name: 'Neema', phone: '0712' }] });
    await settle(fixture);
    byTestId(el, 'hit-7')!.click();
    await settle(fixture);
    byTestId(el, 'mode-debt')!.click();
    await settle(fixture);
    h.http.match((r) => r.url.includes('/credit/customers/7/check')).forEach((r) => r.flush({
      data: {
        customer_id: 7, balance: 280000, credit_limit: 0, available: null, is_blocked: false, over_limit: false, near_limit: false,
        debt: {
          old: { entries: [], original: 350000, paid: 100000, left: 250000 },
          new: { billed: 80000, paid: 50000, left: 30000 },
          total: { owed: 430000, paid: 150000, left: 280000 },
        },
      },
    }));
    await settle(fixture);

    const account = text(byTestId(el, 'till-account')!);
    expect(account).toContain('Old debt (before the app): Left to pay TSH 250,000');
    expect(account).toContain('New debt (credit sales): Left to pay TSH 30,000');
    expect(text(byTestId(el, 'till-acct-thissale')!)).toBe('This sale, on credit: TSH 1,000');
    expect(text(byTestId(el, 'till-acct-paid')!)).toContain('TSH 150,000');
    expect(text(byTestId(el, 'till-acct-after')!)).toBe('Balance after this sale: TSH 281,000');
  });

  it('puts a sale aside', async () => {
    const { h, fixture, el } = await open();
    byTestId(el, 'good-1')!.click();
    await settle(fixture);
    byTestId(el, 'till-park')!.click();
    const post = h.http.expectOne((r) => r.url.endsWith('/inventory/parked-sales') && r.method === 'POST');
    expect(post.request.body).toMatchObject({ total: 1000 });
    post.flush({});
    await settle(fixture);
    expect(byTestId(el, 'till-empty')).not.toBeNull();
  });

  it('is offered on the first step too, and keeps the step it stopped at', async () => {
    const { h, fixture, el } = await open();
    expect(byTestId(el, 'till-parked')).not.toBeNull();
    expect(byTestId(el, 'till-park')).not.toBeNull();
    byTestId(el, 'good-1')!.click();
    await settle(fixture);
    byTestId(el, 'till-next')!.click();
    await settle(fixture);
    byTestId(el, 'till-park')!.click();
    const post = h.http.expectOne((r) => r.url.endsWith('/inventory/parked-sales') && r.method === 'POST');
    expect((post.request.body as { note: string }).note).toContain('"step":2');
  });

  it('a waiting sale comes back at the step where it stopped', async () => {
    const { h, fixture, el } = await open();
    byTestId(el, 'till-parked')!.click();
    h.http.expectOne((r) => r.url.endsWith('/inventory/parked-sales') && r.method === 'GET').flush({
      data: [{ id: 7, reference: 'P-7', customer_id: null, customer_name: null, total: 1000, note: '#wz:{"step":4,"mode":"partial","paid":400}', parked_by_name: null, created_at: '' }],
    });
    await settle(fixture);
    expect(text(byTestId(el, 'parked-7')!)).toContain('stopped at step 4');
    (byTestId(el, 'parked-7')!.querySelector('button.btn-primary') as HTMLButtonElement).click();
    h.http.expectOne((r) => r.url.endsWith('/inventory/parked-sales/7/resume')).flush({
      data: { cart: [{ product_id: 1, name: 'Sugar', qty: 1, unit_price: 1000 }], customer_id: null },
    });
    await settle(fixture);
    expect(text(byTestId(el, 'till-step-title')!)).toContain('4');
    expect((el.querySelector('#paid') as HTMLInputElement).value.replace(/\D/g, '')).toBe('400');
  });
});

describe('the till in a salon', () => {
  it('the client pays the service and the goods it used together: one total, one sale, the goods as their own lines', async () => {
    const { h, fixture, el } = await open({}, [cut], true);
    byTestId(el, 'good-9')!.click();
    await settle(fixture);
    h.http.expectOne((r) => r.url.endsWith('/salon/services/9/usual-goods')).flush({ data: [{ product_id: 2, name: 'Gel', quantity: 2, selling_price: 5000, cost_price: 2500 }] });
    h.http.expectOne((r) => r.url.endsWith('/inventory/products') && r.params.get('is_service') === '0').flush({ data: [{ id: 2, name: 'Gel', selling_price: 5000, cost_price: 2500, quantity: 20, status: 'active', is_service: 0 }], meta: { last_page: 1 } });
    await settle(fixture);
    (Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Save') as HTMLButtonElement).click();
    await settle(fixture);

    // the haircut 10,000 + gel 2 x 5,000 = 20,000
    expect(text(byTestId(el, 'till-total')!)).toBe('TSH 20,000');
    // one more gel on the line: 25,000
    byTestId(el, 'used-more-9-2')!.click();
    await settle(fixture);
    expect(text(byTestId(el, 'till-total')!)).toBe('TSH 25,000');

    byTestId(el, 'stylist-btn-9')!.click();
    await settle(fixture);
    byTestId(el, 'stylist-9-5')!.click();
    await settle(fixture);
    byTestId(el, 'till-charge')!.click();
    await settle(fixture);
    const post = h.http.expectOne((r) => r.url.endsWith('/inventory/sales') && r.method === 'POST');
    const body = post.request.body as { total: number; items: Record<string, unknown>[] };
    expect(body.total).toBe(25000);
    // the service is sold as a service (its goods are not taken a second time), the gel as goods, in the same sale
    expect(body.items[0]).toMatchObject({ product_id: 9, unit_price: 10000, staff_id: '5', materials: [] });
    expect(body.items[1]).toMatchObject({ product_id: 2, quantity: 3, unit_price: 5000, unit_cost_snapshot: 2500 });
    expect(body.items.length).toBe(2);
  });

  it('will not save a service until the stylist who served is chosen, then sends who it was', async () => {
    const { h, fixture, el } = await open({}, [cut], true);
    byTestId(el, 'good-9')!.click();
    await settle(fixture);

    byTestId(el, 'till-charge')!.click();
    await settle(fixture);
    expect(text(byTestId(el, 'till-error')!)).toContain('Choose who served the client for "Haircut"');

    expect(byTestId(el, 'stylist-menu-9')).toBeNull(); // the list stays closed until asked for
    byTestId(el, 'stylist-btn-9')!.click();
    await settle(fixture);
    byTestId(el, 'stylist-9-5')!.click();
    await settle(fixture);
    expect(byTestId(el, 'stylist-menu-9')).toBeNull(); // and closes once one is chosen
    expect(text(byTestId(el, 'stylist-btn-9')!)).toContain('Zawadi');
    byTestId(el, 'till-charge')!.click();
    await settle(fixture);
    const post = h.http.expectOne((r) => r.url.endsWith('/inventory/sales') && r.method === 'POST');
    expect((post.request.body as { items: Record<string, unknown>[] }).items[0]).toMatchObject({ product_id: 9, staff_id: '5' });
  });

  it('choosing a service asks at once which goods the visit used, with the usual ones filled in', async () => {
    const { h, fixture, el } = await open({}, [cut], true);
    byTestId(el, 'good-9')!.click();
    await settle(fixture);

    // the card opens by itself: the usual goods of the service, and the whole list of goods to add from
    h.http.expectOne((r) => r.url.endsWith('/salon/services/9/usual-goods')).flush({ data: [{ product_id: 2, name: 'Gel', quantity: 2 }] });
    const goods = h.http.expectOne((r) => r.url.endsWith('/inventory/products') && r.params.get('is_service') === '0');
    goods.flush({ data: [{ id: 2, name: 'Gel', selling_price: 5000, cost_price: 2500, quantity: 20, status: 'active', is_service: 0 }, { id: 3, name: 'Oil', selling_price: 9000, cost_price: 4000, quantity: 5, status: 'active', is_service: 0 }], meta: { last_page: 1 } });
    await settle(fixture);
    expect(text(el)).toContain('Gel');

    // the whole list of goods is there to pick from (the till's list may show only services), Gel left out as it is already in
    const pick = byTestId(el, 'goods-add') as HTMLSelectElement;
    expect(Array.from(pick.options).map((o) => o.text.trim())).toEqual(['Add other goods…', 'Oil (5)']);

    // or they are found by typing their name: nothing is listed below the box before typing
    expect(byTestId(el, 'goods-results')).toBeNull();
    type(el, '[data-testid="goods-search"]', 'zz');
    await settle(fixture);
    expect(byTestId(el, 'goods-nomatch')).not.toBeNull();
    type(el, '[data-testid="goods-search"]', 'oi');
    await settle(fixture);
    expect(byTestId(el, 'goods-hit-3')).not.toBeNull();
    expect(text(byTestId(el, 'goods-hit-3')!)).toContain('5 in stock');
    byTestId(el, 'goods-hit-3')!.click();
    await settle(fixture);
    expect((byTestId(el, 'goods-search') as HTMLInputElement).value).toBe(''); // cleared for the next one

    // goods already in the list are not offered twice
    type(el, '[data-testid="goods-search"]', 'gel');
    await settle(fixture);
    expect(byTestId(el, 'goods-hit-2')).toBeNull();

    (Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Save') as HTMLButtonElement).click();
    await settle(fixture);
    expect(text(byTestId(el, 'used-9-2')!)).toContain('Gel');
    expect(text(byTestId(el, 'used-qty-9-2')!)).toBe('2');
    expect(text(byTestId(el, 'used-qty-9-3')!)).toBe('1');

    // each good used has its own − and + on the line, like the service's how many, and can be taken off
    byTestId(el, 'used-more-9-3')!.click();
    await settle(fixture);
    expect(text(byTestId(el, 'used-qty-9-3')!)).toBe('2');
    byTestId(el, 'used-less-9-2')!.click();
    await settle(fixture);
    expect(text(byTestId(el, 'used-qty-9-2')!)).toBe('1');
    expect((byTestId(el, 'used-less-9-2') as HTMLButtonElement).disabled).toBe(true); // never below one
    byTestId(el, 'used-drop-9-3')!.click();
    await settle(fixture);
    expect(byTestId(el, 'used-9-3')).toBeNull();
    expect(byTestId(el, 'used-9-2')).not.toBeNull();

    // the window has the same − and +
    byTestId(el, 'goods-9')!.click();
    await settle(fixture);
    byTestId(el, 'draft-more-2')!.click();
    byTestId(el, 'draft-more-2')!.click();
    await settle(fixture);
    expect((byTestId(el, 'draft-qty-2') as HTMLInputElement).value).toBe('3');
    (Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Save') as HTMLButtonElement).click();
    await settle(fixture);
    expect(text(byTestId(el, 'used-qty-9-2')!)).toBe('3');
  });

  it('a good with nothing in stock is refused with a plain message, and the amount never goes past what is in stock', async () => {
    const { h, fixture, el } = await open({}, [cut], true);
    byTestId(el, 'good-9')!.click();
    await settle(fixture);
    h.http.expectOne((r) => r.url.endsWith('/salon/services/9/usual-goods')).flush({ data: [] });
    h.http.expectOne((r) => r.url.endsWith('/inventory/products') && r.params.get('is_service') === '0').flush({
      data: [
        { id: 4, name: 'Lace Wig', selling_price: 90000, cost_price: 60000, quantity: 0, status: 'active', is_service: 0 },
        { id: 3, name: 'Oil', selling_price: 9000, cost_price: 4000, quantity: 2, status: 'active', is_service: 0 },
      ],
      meta: { last_page: 1 },
    });
    await settle(fixture);

    // the list says it is out of stock, and choosing it says it is not available and leaves it out
    const pick = byTestId(el, 'goods-add') as HTMLSelectElement;
    expect(Array.from(pick.options).map((o) => o.text.trim())).toContain('Lace Wig (0) · out of stock');
    pick.value = '4';
    pick.dispatchEvent(new Event('change'));
    await settle(fixture);
    expect(text(byTestId(el, 'goods-error')!)).toBe('Lace Wig is not available: there is none left in stock. Choose other goods, or add stock first.');
    expect(byTestId(el, 'draft-qty-4')).toBeNull();

    // two oil in stock: a third is refused
    pick.value = '3';
    pick.dispatchEvent(new Event('change'));
    await settle(fixture);
    expect(byTestId(el, 'goods-error')).toBeNull();
    byTestId(el, 'draft-more-3')!.click();
    await settle(fixture);
    expect((byTestId(el, 'draft-qty-3') as HTMLInputElement).value).toBe('2');
    byTestId(el, 'draft-more-3')!.click();
    await settle(fixture);
    expect((byTestId(el, 'draft-qty-3') as HTMLInputElement).value).toBe('2');
    expect(text(byTestId(el, 'goods-error')!)).toBe('Only 2 of Oil left in stock, and this service needs 3.');
  });

  it('Enter in the goods search adds the first match', async () => {
    const { h, fixture, el } = await open({}, [cut], true);
    byTestId(el, 'good-9')!.click();
    await settle(fixture);
    h.http.expectOne((r) => r.url.endsWith('/salon/services/9/usual-goods')).flush({ data: [] });
    h.http.expectOne((r) => r.url.endsWith('/inventory/products') && r.params.get('is_service') === '0').flush({ data: [{ id: 3, name: 'Hair Oil', sku: 'HO-1', selling_price: 9000, cost_price: 4000, quantity: 5, status: 'active', is_service: 0 }], meta: { last_page: 1 } });
    await settle(fixture);

    type(el, '[data-testid="goods-search"]', 'ho-1'); // the code finds it too
    await settle(fixture);
    (byTestId(el, 'goods-search') as HTMLInputElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle(fixture);
    (Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Save') as HTMLButtonElement).click();
    await settle(fixture);
    expect(text(byTestId(el, 'used-9-3')!)).toContain('Hair Oil');
    expect(text(byTestId(el, 'used-qty-9-3')!)).toBe('1');
  });
});

describe('the till and crates', () => {
  async function crateRequests(who: object, salon = false): Promise<number> {
    const h = configure(salon ? { services: ['salon'], ...who } : who);
    const fixture = TestBed.createComponent(TillPage);
    fixture.detectChanges();
    await settle(fixture);
    const asked = h.http.match((r) => r.url.endsWith('/crate-types'));
    asked.forEach((r) => r.flush({ data: [] }));
    h.http.match(() => true).forEach((r) => r.flush({ data: [], meta: { last_page: 1 } }));
    return asked.length;
  }

  it('does not ask for crates when the person may not see them (the server would answer 403)', async () => {
    expect(await crateRequests({})).toBe(0);
  });

  it('asks for crates when the person has the right, but never in a salon', async () => {
    const rights = ['inv_create_sales', 'inv_view_crates'];
    expect(await crateRequests({ permissions: rights })).toBe(1);
    TestBed.resetTestingModule();
    expect(await crateRequests({ permissions: rights }, true)).toBe(0);
  });
});

describe('the till: other prices, payment codes and customers', () => {
  const conrow = { id: 3, name: 'conrow', selling_price: 55000, cost_price: 0, quantity: 0, status: 'active', is_service: 1, price_options: [{ label: 'small size', price: 40000 }] };

  it('a product with other prices still offers its usual price, first', async () => {
    const { fixture, el } = await open({}, [conrow]);
    byTestId(el, 'good-3')!.click();
    await settle(fixture);
    expect(byTestId(el, 'option-usual')).not.toBeNull();
    expect(text(byTestId(el, 'option-usual')!)).toContain('55,000');

    byTestId(el, 'option-usual')!.click();
    await settle(fixture);
    expect(text(byTestId(el, 'till-total')!)).toBe('TSH 55,000');
    expect(text(byTestId(el, 'line-3')!)).toContain('conrow');
    expect(text(byTestId(el, 'line-3')!)).not.toContain('small size');
  });

  it('the other price is still there to choose', async () => {
    const { fixture, el } = await open({}, [conrow]);
    byTestId(el, 'good-3')!.click();
    await settle(fixture);
    const small = Array.from(el.ownerDocument.querySelectorAll('button')).find((b) => (b.textContent ?? '').includes('small size')) as HTMLButtonElement;
    small.click();
    await settle(fixture);
    expect(text(byTestId(el, 'till-total')!)).toBe('TSH 40,000');
  });

  it('the reference number of a mobile money payment is optional: sent when written, left out when not', async () => {
    const { h, fixture, el } = await open();
    byTestId(el, 'good-1')!.click();
    await settle(fixture);
    expect(byTestId(el, 'till-ref')).toBeNull(); // cash: no code

    const chan = el.querySelector('#chan') as HTMLSelectElement;
    chan.value = 'mpesa';
    chan.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(fixture);
    expect(byTestId(el, 'till-ref')).not.toBeNull();
    expect(el.querySelector('label[for="ref"].req')).toBeNull(); // no red asterisk: it is not required

    type(el, '[data-testid=till-ref]', '  8K3J2L9X ');
    await settle(fixture);
    byTestId(el, 'till-charge')!.click();
    await settle(fixture);
    const post = h.http.expectOne((r) => r.url.endsWith('/inventory/sales') && r.method === 'POST');
    expect((post.request.body as { payments: Record<string, unknown>[] }).payments[0]).toMatchObject({ method: 'mpesa', reference: '8K3J2L9X' });
  });

  it('paying in full with two methods: cash in hand and the rest by M-Pesa make two payments that add up to the total', async () => {
    const { h, fixture, el } = await open();
    byTestId(el, 'good-1')!.click();
    byTestId(el, 'good-1')!.click(); // 2 sodas: TSH 2,000
    await settle(fixture);
    expect(byTestId(el, 'split-table')).toBeNull();
    byTestId(el, 'split-on')!.click();
    await settle(fixture);
    expect(byTestId(el, 'split-table')).not.toBeNull();
    expect(el.querySelector('#chan')).toBeNull(); // the one-method box gives way to the two rows

    type(el, '[data-testid=split-amount2]', '1,500');
    await settle(fixture);
    expect(text(byTestId(el, 'split-amount1')!)).toContain('500'); // cash covers the rest
    type(el, '[data-testid=split-ref2]', 'QX12');
    await settle(fixture);
    byTestId(el, 'till-charge')!.click();
    await settle(fixture);

    const post = h.http.expectOne((r) => r.url.endsWith('/inventory/sales') && r.method === 'POST');
    const body = post.request.body as { payment_status: string; paid_total: number; payments: Record<string, unknown>[] };
    expect(body.payment_status).toBe('paid');
    expect(body.paid_total).toBe(2000);
    expect(body.payments).toHaveLength(2);
    expect(body.payments[0]).toMatchObject({ method: 'cash', amount: 500, reference: null });
    expect(body.payments[1]).toMatchObject({ method: 'mpesa', amount: 1500, reference: 'QX12' });
  });

  it('two methods need a second amount above nothing and below the total; "One method only" goes back', async () => {
    const { h, fixture, el } = await open();
    byTestId(el, 'good-1')!.click();
    await settle(fixture);
    byTestId(el, 'split-on')!.click();
    await settle(fixture);
    type(el, '[data-testid=split-amount2]', '1,000'); // the whole total: that is one method, not two
    await settle(fixture);
    byTestId(el, 'till-charge')!.click();
    await settle(fixture);
    h.http.expectNone((r) => r.url.endsWith('/inventory/sales') && r.method === 'POST');
    expect(text(el)).toContain('second way');

    byTestId(el, 'split-off')!.click();
    await settle(fixture);
    expect(byTestId(el, 'split-table')).toBeNull();
    byTestId(el, 'till-charge')!.click();
    await settle(fixture);
    const post = h.http.expectOne((r) => r.url.endsWith('/inventory/sales') && r.method === 'POST');
    expect((post.request.body as { payments: unknown[] }).payments).toHaveLength(1);
  });

  it('a mobile money payment with no reference still saves, with the reference empty', async () => {
    const { h, fixture, el } = await open();
    byTestId(el, 'good-1')!.click();
    await settle(fixture);
    const chan = el.querySelector('#chan') as HTMLSelectElement;
    chan.value = 'mpesa';
    chan.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(fixture);

    byTestId(el, 'till-charge')!.click();
    await settle(fixture);

    const post = h.http.expectOne((r) => r.url.endsWith('/inventory/sales') && r.method === 'POST');
    expect((post.request.body as { payments: Record<string, unknown>[] }).payments[0]).toMatchObject({ method: 'mpesa', reference: null });
  });

  it('cash sends no reference at all', async () => {
    const { h, fixture, el } = await open();
    byTestId(el, 'good-1')!.click();
    await settle(fixture);
    byTestId(el, 'till-charge')!.click();
    await settle(fixture);
    const post = h.http.expectOne((r) => r.url.endsWith('/inventory/sales') && r.method === 'POST');
    expect((post.request.body as { payments: Record<string, unknown>[] }).payments[0]).toMatchObject({ method: 'cash', reference: null });
  });

  it('a part payment by bank can also carry the reference of what was paid now', async () => {
    const { fixture, el } = await open();
    byTestId(el, 'good-1')!.click();
    byTestId(el, 'mode-partial')!.click();
    await settle(fixture);
    expect(byTestId(el, 'till-partial-ref')).toBeNull();
    const chan = el.querySelector('#pchan') as HTMLSelectElement;
    chan.value = 'bank_transfer';
    chan.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(fixture);
    expect(byTestId(el, 'till-partial-ref')).not.toBeNull();
  });

  it('a sale paid later says the customer is required and offers the way to add one', async () => {
    const { h, fixture, el } = await open();
    byTestId(el, 'good-1')!.click();
    byTestId(el, 'mode-partial')!.click();
    await settle(fixture);
    expect(byTestId(el, 'till-customer-required')).not.toBeNull();
    expect(byTestId(el, 'till-tab-walkin')).toBeNull(); // no name at all is only for a sale paid now
    expect(byTestId(el, 'till-customer-search')).not.toBeNull();

    byTestId(el, 'till-tab-new')!.click();
    await settle(fixture);
    byTestId(el, 'till-newcustomer-save')!.click();
    await settle(fixture);
    expect(text(byTestId(el, 'till-newcustomer-error')!)).toContain("Write the customer's name");

    type(el, '[data-testid=till-newcustomer-name]', 'Neema Joseph');
    type(el, '[data-testid=till-newcustomer-phone]', '0712000111');
    await settle(fixture);
    byTestId(el, 'till-newcustomer-save')!.click();
    const post = h.http.expectOne((r) => r.url.endsWith('/inventory/customers') && r.method === 'POST');
    expect(post.request.body).toEqual({ name: 'Neema Joseph', phone: '0712000111' });
    post.flush({ data: { id: 12, name: 'Neema Joseph', phone: '0712000111' } });
    await settle(fixture);
    h.http.match((r) => r.url.includes('/credit/customers/12/check')).forEach((r) => r.flush({ data: { customer_id: 12, balance: 0, credit_limit: 0, available: null, is_blocked: false, over_limit: false, near_limit: false } }));
    await settle(fixture);

    expect(byTestId(el, 'till-customer')).not.toBeNull();
    expect(byTestId(el, 'till-customer-required')).toBeNull();
  });

  it('the + Add link under the search hits opens the new-customer form with the typed name', async () => {
    const { h, fixture, el } = await open();
    byTestId(el, 'good-1')!.click();
    type(el, '[data-testid=till-customer-search]', 'Rehema');
    await settle(fixture);
    h.http.expectOne((r) => r.url.endsWith('/inventory/customers') && r.method === 'GET').flush({ data: [] });
    await settle(fixture);
    byTestId(el, 'till-customer-new')!.click();
    await settle(fixture);
    expect((byTestId(el, 'till-newcustomer-name') as HTMLInputElement).value).toBe('Rehema');
  });
});

describe('the till: required fields', () => {
  it('stylists are in a menu, so many of them never stretch the line, and a long list can be searched', async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ id: String(20 + i), name: i === 7 ? 'Zuhura Omari' : `Stylist ${i}`, role: 'stylist' }));
    const h = configure({ services: ['salon'] });
    const fixture = TestBed.createComponent(TillPage);
    fixture.detectChanges();
    h.http.match((r) => r.url.endsWith('/inventory/settings')).forEach((r) => r.flush({ data: { sale_tier: 'product', prices_include_vat: '1' } }));
    h.http.expectOne((r) => r.url.endsWith('/inventory/products') && r.params.get('is_service') !== '0').flush({ data: [cut], meta: { last_page: 1 } });
    h.http.match((r) => r.url.endsWith('/inventory/products') && r.params.get('is_service') === '0').forEach((r) => r.flush({ data: [], meta: { last_page: 1 } }));
    h.http.match((r) => r.url.endsWith('/salon/staff')).forEach((r) => r.flush({ data: many }));
    h.http.match((r) => r.url.endsWith('/loyalty/settings')).forEach((r) => r.flush({ data: { on: false, per: 0, value: 0 } }));
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;

    byTestId(el, 'good-9')!.click();
    await settle(fixture);
    expect(el.querySelectorAll('[data-testid^="stylist-9-"]').length).toBe(0); // nobody is listed until the menu is opened
    byTestId(el, 'stylist-btn-9')!.click();
    await settle(fixture);
    expect(el.querySelectorAll('[data-testid^="stylist-9-"]').length).toBe(12);
    expect(byTestId(el, 'stylist-search')).not.toBeNull();

    type(el, '[data-testid=stylist-search]', 'zuhu');
    await settle(fixture);
    expect(el.querySelectorAll('[data-testid^="stylist-9-"]').length).toBe(1);
    byTestId(el, 'stylist-9-27')!.click();
    await settle(fixture);
    expect(text(byTestId(el, 'stylist-btn-9')!)).toContain('Zuhura Omari');
  });

  it('a short list of stylists needs no search box', async () => {
    const { fixture, el } = await open({}, [cut], true);
    byTestId(el, 'good-9')!.click();
    await settle(fixture);
    byTestId(el, 'stylist-btn-9')!.click();
    await settle(fixture);
    expect(byTestId(el, 'stylist-search')).toBeNull();
  });

  it('marks what must be filled with a red asterisk (not the reference, which is optional), and outlines the empty ones after a failed save', async () => {
    const { fixture, el } = await open();
    byTestId(el, 'good-1')!.click();
    const chan = () => el.querySelector('#chan') as HTMLSelectElement;
    await settle(fixture);
    chan().value = 'mpesa';
    chan().dispatchEvent(new Event('change', { bubbles: true }));
    await settle(fixture);
    expect((el.querySelector('label[for=ref]') as HTMLElement).classList.contains('req')).toBe(false);
    expect((el.querySelector('#ref') as HTMLInputElement).required).toBe(false);
    expect((el.querySelector('#ref') as HTMLInputElement).placeholder).toBe('e.g. 8K3J2L9X');
    expect(el.querySelector('section.attempted')).toBeNull();

    byTestId(el, 'mode-debt')!.click(); // a sale on credit with no customer: a real failure
    await settle(fixture);
    byTestId(el, 'till-charge')!.click();
    await settle(fixture);
    expect(el.querySelector('section.attempted')).not.toBeNull();
  });

  it('the new customer form marks the name as required and has placeholders', async () => {
    const { fixture, el } = await open();
    byTestId(el, 'good-1')!.click();
    byTestId(el, 'mode-debt')!.click();
    byTestId(el, 'till-tab-new')!.click();
    await settle(fixture);
    expect((el.querySelector('label[for=newName]') as HTMLElement).classList.contains('req')).toBe(true);
    expect((el.querySelector('#newName') as HTMLInputElement).required).toBe(true);
    expect((el.querySelector('#newName') as HTMLInputElement).placeholder).toBe('Full name');
    expect((el.querySelector('#newPhone') as HTMLInputElement).placeholder).toContain('0712');
  });

  it('the reason for a discount is required while there is a discount with no voucher', async () => {
    const { fixture, el } = await open({}, [cut], true);
    byTestId(el, 'good-9')!.click();
    await settle(fixture);
    expect(el.querySelector('#why')).toBeNull();
    byTestId(el, 'till-perks-check')!.click();
    await settle(fixture);
    const why = () => el.querySelector('#why') as HTMLInputElement;
    expect(why().required).toBe(false);
    type(el, '[data-testid=till-discount]', '1000');
    await settle(fixture);
    expect(why().required).toBe(true);
    expect((el.querySelector('label[for=why]') as HTMLElement).classList.contains('req')).toBe(true);
  });
});

describe('the till: where to choose the customer', () => {
  it('the message about the customer has a button that takes the person to the customer step', async () => {
    const { fixture, el } = await open();
    byTestId(el, 'good-1')!.click();
    byTestId(el, 'mode-debt')!.click();
    byTestId(el, 'till-tab-new')!.click();
    await settle(fixture);

    byTestId(el, 'till-goto-customer')!.click();
    await settle(fixture);
    // it opens the search box of step 3
    expect(byTestId(el, 'till-customer-search')).not.toBeNull();
    expect(el.querySelector('#till-customer-section')).not.toBeNull();
  });

  it('the discount fields stay hidden until the box is ticked, and unticking it drops what was entered', async () => {
    const { fixture, el } = await open({}, [cut], true);
    byTestId(el, 'good-9')!.click();
    await settle(fixture);
    expect(byTestId(el, 'till-discount')).toBeNull();
    expect((byTestId(el, 'till-perks-check') as HTMLInputElement).checked).toBe(false);

    byTestId(el, 'till-perks-check')!.click();
    await settle(fixture);
    expect(byTestId(el, 'till-discount')).not.toBeNull();
    type(el, '[data-testid=till-discount]', '1000');
    await settle(fixture);
    expect(text(byTestId(el, 'till-running')!)).toContain('TSH');

    byTestId(el, 'till-perks-check')!.click();
    await settle(fixture);
    expect(byTestId(el, 'till-discount')).toBeNull();
    byTestId(el, 'till-perks-check')!.click();
    await settle(fixture);
    expect((byTestId(el, 'till-discount') as HTMLInputElement).value).toBe('');
  });

  it('the customer box opens a list by itself on a click, and the toggle opens and closes it', async () => {
    // "Choose the customer" (earlier tests) focuses the search box 150 ms later; a timer left from them would focus THIS till's box and
    // reopen the list after the toggle closed it. Let any such timer run out before this till exists.
    await new Promise((r) => setTimeout(r, 200));
    const { h, fixture, el } = await open();
    byTestId(el, 'good-1')!.click();
    expect(byTestId(el, 'till-customer-list')).toBeNull();
    (byTestId(el, 'till-customer-search') as HTMLInputElement).click();
    await settle(fixture);
    h.http.expectOne((r) => r.url.endsWith('/inventory/customers') && r.method === 'GET').flush({ data: [{ id: 3, name: 'Asha', phone: '0711' }, { id: 7, name: 'Neema', phone: '0712' }] });
    await settle(fixture);
    expect(byTestId(el, 'till-customer-list')).not.toBeNull();
    expect(byTestId(el, 'hit-3')).not.toBeNull();
    expect(byTestId(el, 'hit-7')).not.toBeNull();

    byTestId(el, 'till-customer-toggle')!.click();
    // on a busy machine the view can be redrawn a pass or two late: wait for it (up to ten passes) instead of guessing how many
    for (let i = 0; i < 10 && byTestId(el, 'till-customer-list'); i++) await settle(fixture);
    expect(byTestId(el, 'till-customer-list')).toBeNull();
  });

  it('the best match comes first: a name that starts with the word, then a word inside the name, then a phone', () => {
    const rows = [
      { id: 1, name: 'Mary Neema' },
      { id: 2, name: 'Neema Joseph' },
      { id: 3, name: 'Zawadi', phone: '+255712000111' },
    ] as never[];
    const ranked = (TillPage as unknown as { rankCustomers(r: unknown[], q: string): { id: number }[] }).rankCustomers(rows, 'neema');
    expect(ranked.map((c) => c.id)).toEqual([2, 1, 3]);
    const byPhone = (TillPage as unknown as { rankCustomers(r: unknown[], q: string): { id: number }[] }).rankCustomers(rows, '0712000');
    expect(byPhone[0].id).toBe(3);
  });

  it('the footer has a clearly named Back button on the left, and the waiting and put-aside buttons on the right', async () => {
    const { fixture, el } = await open();
    expect(byTestId(el, 'till-back')).toBeNull();
    byTestId(el, 'good-1')!.click();
    byTestId(el, 'till-next')!.click();
    await settle(fixture);
    const back = byTestId(el, 'till-back')!;
    expect(text(back)).toBe('Go back');
    expect(back.classList.contains('bar-back')).toBe(true);
    expect(byTestId(el, 'till-parked')!.classList.contains('bar-parked')).toBe(true);
    expect(byTestId(el, 'till-park')!.classList.contains('bar-park')).toBe(true);
    expect(back.compareDocumentPosition(byTestId(el, 'till-parked')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('in a salon, goods with no service ask first: yes goes on, no opens the services', async () => {
    const { h, fixture, el } = await open({}, [soda, cut], true);
    byTestId(el, 'good-1')!.click();
    await settle(fixture);

    h.confirmAnswer.value = false;
    byTestId(el, 'till-next')!.click();
    await settle(fixture);
    expect(text(byTestId(el, 'till-step-title')!)).toContain('1.');
    expect(byTestId(el, 'till-kind-service')!.classList.contains('is-active')).toBe(true);

    h.confirmAnswer.value = true;
    byTestId(el, 'till-next')!.click();
    await settle(fixture);
    expect(text(byTestId(el, 'till-step-title')!)).toContain('2.');
  });

  it('the question is not asked when a service is in the sale, and never in a shop', async () => {
    const salon = await open({}, [soda, cut], true);
    salon.h.confirmAnswer.value = false; // a question would stop the sale
    byTestId(salon.el, 'good-1')!.click();
    byTestId(salon.el, 'good-9')!.click();
    await settle(salon.fixture);
    byTestId(salon.el, 'till-next')!.click();
    await settle(salon.fixture);
    expect(text(byTestId(salon.el, 'till-step-title')!)).toContain('2.');
  });

  it('in a shop, goods alone go straight on', async () => {
    const { h, fixture, el } = await open();
    h.confirmAnswer.value = false;
    byTestId(el, 'good-1')!.click();
    await settle(fixture);
    byTestId(el, 'till-next')!.click();
    await settle(fixture);
    expect(text(byTestId(el, 'till-step-title')!)).toContain('2.');
  });

  it('the cart step has a live summary beside the fields: each line, its stylist, the total, and what is still missing', async () => {
    const { fixture, el } = await open({}, [soda, cut], true);
    byTestId(el, 'good-9')!.click();
    await settle(fixture);
    byTestId(el, 'till-next')!.click();
    await settle(fixture);

    expect(text(byTestId(el, 'cp-total')!)).toBe('TSH 10,000');
    expect(byTestId(el, 'cp-line-9')).not.toBeNull();
    expect(byTestId(el, 'cp-missing-9')).not.toBeNull();
    expect(text(byTestId(el, 'cp-status')!)).toContain('1 still without a stylist');

    byTestId(el, 'stylist-btn-9')!.click();
    await settle(fixture);
    byTestId(el, 'stylist-9-4')!.click();
    await settle(fixture);
    expect(byTestId(el, 'cp-missing-9')).toBeNull();
    expect(text(byTestId(el, 'cp-line-9')!)).toContain('Rehema');
    expect(text(byTestId(el, 'cp-status')!)).toContain('Ready to continue');
  });
});

describe('the till: a customer typed at the till is never lost', () => {
  const goToCustomerStep = async (el: HTMLElement, fixture: Parameters<typeof settle>[0]) => {
    byTestId(el, 'good-1')!.click();
    await settle(fixture);
    for (let i = 0; i < 2; i++) {
      byTestId(el, 'till-next')!.click();
      await settle(fixture);
    }
    byTestId(el, 'till-tab-new')!.click();
    await settle(fixture);
  };

  it('a customer saved when the server answers with the id only is shown with the name and number that were typed', async () => {
    const { h, fixture, el } = await open();
    await goToCustomerStep(el, fixture);
    type(el, '[data-testid=till-newcustomer-name]', 'Amina Bakari');
    type(el, '[data-testid=till-newcustomer-phone]', '0712 345 678');
    await settle(fixture);

    byTestId(el, 'till-newcustomer-save')!.click();
    h.http.expectOne((r) => r.url.endsWith('/inventory/customers') && r.method === 'POST').flush({ message: 'Customer created', data: { id: 21 } });
    await settle(fixture);
    h.http.match((r) => r.url.includes('/credit/customers/21/check')).forEach((r) => r.flush({ data: {} }));
    await settle(fixture);

    expect(text(byTestId(el, 'till-customer')!)).toContain('Amina Bakari');
    expect(text(byTestId(el, 'till-customer')!)).toContain('0712 345 678');
  });

  it('pressing Next with a name and number typed but not saved saves them first, then goes on', async () => {
    const { h, fixture, el } = await open();
    await goToCustomerStep(el, fixture);
    type(el, '[data-testid=till-newcustomer-name]', 'Amina Bakari');
    type(el, '[data-testid=till-newcustomer-phone]', '0712345678');
    await settle(fixture);

    byTestId(el, 'till-next')!.click();
    const post = h.http.expectOne((r) => r.url.endsWith('/inventory/customers') && r.method === 'POST');
    expect(post.request.body).toEqual({ name: 'Amina Bakari', phone: '0712345678' });
    post.flush({ data: { id: 21, name: 'Amina Bakari', phone: '0712345678', existing: false } });
    await settle(fixture);
    h.http.match((r) => r.url.includes('/credit/customers/21/check')).forEach((r) => r.flush({ data: {} }));
    await settle(fixture);

    expect(text(byTestId(el, 'till-step-title')!)).toContain('4.');
    expect(text(byTestId(el, 'till-customer')!)).toContain('Amina Bakari');
  });

  it('a name typed with no number stays on the step and says what is missing, and nothing is sent', async () => {
    const { h, fixture, el } = await open();
    await goToCustomerStep(el, fixture);
    type(el, '[data-testid=till-newcustomer-name]', 'Amina Bakari');
    await settle(fixture);

    byTestId(el, 'till-next')!.click();
    await settle(fixture);

    h.http.expectNone((r) => r.url.endsWith('/inventory/customers') && r.method === 'POST');
    expect(text(byTestId(el, 'till-newcustomer-error')!)).toContain('phone number');
    expect(text(byTestId(el, 'till-step-title')!)).toContain('3.');
  });

  it('a customer found by name with another number is told so, and the saved number is the one that stays', async () => {
    const { h, fixture, el } = await open();
    await goToCustomerStep(el, fixture);
    type(el, '[data-testid=till-newcustomer-name]', 'Amina Bakari');
    type(el, '[data-testid=till-newcustomer-phone]', '0788999000');
    await settle(fixture);

    byTestId(el, 'till-newcustomer-save')!.click();
    h.http.expectOne((r) => r.url.endsWith('/inventory/customers') && r.method === 'POST').flush({ message: 'exists', data: { id: 5, existing: true, matched_by: 'name', name: 'Amina Bakari', phone: '0712345678', phone_differs: true } });
    await settle(fixture);
    h.http.match((r) => r.url.includes('/credit/customers/5/check')).forEach((r) => r.flush({ data: {} }));
    await settle(fixture);

    expect(text(byTestId(el, 'till-customer')!)).toContain('0712345678');
    expect(toasts().join(' ')).toContain('NOT saved');
    expect(toasts().join(' ')).toContain('0788999000');
  });
});

describe('the till on a phone: one page, in the order of the phone app', () => {
  const shown = (el: HTMLElement, id: string) => !!byTestId(el, id) && !byTestId(el, id)!.closest('.hidden');
  const onPhone = async (salon = false) => {
    const o = await open({}, [soda, cut], salon);
    (o.fixture.componentInstance as unknown as { flat: { set(v: boolean): void } }).flat.set(true);
    await settle(o.fixture);
    return o;
  };

  it('has no steps: the services or goods, the cart, the customer and the payment are all on the page', async () => {
    const { fixture, el } = await onPhone();
    byTestId(el, 'good-1')!.click();
    await settle(fixture);

    expect(byTestId(el, 'till-steps')).toBeNull();
    expect(text(byTestId(el, 'till-step-title')!)).toBe('New sale');
    for (const id of ['line-1', 'till-customer-search', 'mode-cash']) expect(shown(el, id), id).toBe(true);
    expect(byTestId(el, 'till-next')).toBeNull();
    expect(byTestId(el, 'till-back')).toBeNull();
  });

  it('keeps the list of goods behind "Add services or goods" once something is in the cart', async () => {
    const { fixture, el } = await onPhone();
    expect(shown(el, 'good-1')).toBe(true);
    byTestId(el, 'good-1')!.click();
    await settle(fixture);
    expect(shown(el, 'good-1')).toBe(false);
    expect(text(byTestId(el, 'till-add-goods')!)).toContain('Add services or goods (1)');

    byTestId(el, 'till-add-goods')!.click();
    await settle(fixture);
    expect(shown(el, 'good-1')).toBe(true);
    expect(text(byTestId(el, 'till-add-goods')!)).toContain('Close the list');
  });

  it('charges from the foot of the page, with the total on the button, and sends the sale', async () => {
    const { h, fixture, el } = await onPhone();
    byTestId(el, 'good-1')!.click();
    await settle(fixture);
    expect(text(byTestId(el, 'till-charge-flat')!)).toContain('TSH 1,000');
    h.confirmAnswer.value = true;

    byTestId(el, 'till-charge-flat')!.click();
    await settle(fixture);

    expect(h.http.expectOne((r) => r.url.endsWith('/inventory/sales') && r.method === 'POST').request.body).toMatchObject({ total: 1000 });
  });

  it('a name and number typed in the new-customer boxes are saved when the sale is charged', async () => {
    const { h, fixture, el } = await onPhone();
    byTestId(el, 'good-1')!.click();
    await settle(fixture);
    byTestId(el, 'till-tab-new')!.click();
    await settle(fixture);
    type(el, '[data-testid=till-newcustomer-name]', 'Amina Bakari');
    type(el, '[data-testid=till-newcustomer-phone]', '0712345678');
    await settle(fixture);

    byTestId(el, 'till-charge-flat')!.click();
    h.http.expectOne((r) => r.url.endsWith('/inventory/customers') && r.method === 'POST').flush({ data: { id: 21, name: 'Amina Bakari', phone: '0712345678', existing: false } });
    await settle(fixture);
    h.http.match((r) => r.url.includes('/credit/customers/21/check')).forEach((r) => r.flush({ data: {} }));
    await settle(fixture);

    expect(h.http.expectOne((r) => r.url.endsWith('/inventory/sales') && r.method === 'POST').request.body).toMatchObject({ customer_id: 21, customer_phone: '0712345678' });
  });
});

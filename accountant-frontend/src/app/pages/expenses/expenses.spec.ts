import { TestBed } from '@angular/core/testing';

import { Expense, ExpenseSummary } from '../../core/models';
import { byTestId, configure, mountSlot, settle, text, toasts, type } from '../../testing';
import { ExpensesPage } from './expenses';

const rows: Expense[] = [
  { id: 1, category: 'rent', description: 'Shop rent', amount: 100000, expense_date: '2026-11-02', is_personal: false, created_by_name: 'Amina' },
  { id: 2, category: 'family', description: 'School fees', amount: 40000, expense_date: '2026-11-03', is_personal: true },
  { id: 3, category: 'transport', description: 'Fuel', amount: 20000, expense_date: '2026-11-04', is_personal: false, status: 'pending' },
];

const summary: ExpenseSummary = {
  revenue: 500000, cogs: 250000, gross_profit: 250000, total_expenses: 120000, net_profit: 130000, personal_total: 40000,
  by_category: [{ category: 'rent', total: 100000, count: 1 }, { category: 'transport', total: 20000, count: 1 }],
};

async function open(who = {}) {
  const h = configure(who);
  const fixture = TestBed.createComponent(ExpensesPage);
  fixture.detectChanges();
  h.http.expectOne((r) => r.url.endsWith('/expenses/categories')).flush({ data: ['rent', 'transport', 'drawings', 'family', 'other'] });
  h.http.expectOne((r) => r.url.endsWith('/expenses') && r.params.get('period') === 'custom').flush({ data: rows });
  h.http.expectOne((r) => r.url.endsWith('/expenses/summary')).flush({ data: summary });
  await mountSlot(fixture);
  await settle(fixture);

  return { h, fixture, el: fixture.nativeElement as HTMLElement };
}

describe('expenses', () => {
  it('asks for this month, from the first day to today', async () => {
    const h = configure({});
    const fixture = TestBed.createComponent(ExpensesPage);
    fixture.detectChanges();
    const list = h.http.expectOne((r) => r.url.endsWith('/expenses') && r.params.get('period') === 'custom');
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    expect(list.request.params.get('from')).toBe(`${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`);
    expect(list.request.params.get('to')).toBe(`${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`);
    list.flush({ data: [] });
    h.http.expectOne((r) => r.url.endsWith('/expenses/summary')).flush({ data: summary });
    h.http.expectOne((r) => r.url.endsWith('/expenses/categories')).flush({ data: [] });
    await settle(fixture);
  });

  it('shows business spending apart from personal spending, and the profit of the period', async () => {
    const { el } = await open();

    expect(text(byTestId(el, 'exp-business')!)).toBe('TSH 120,000');
    expect(text(byTestId(el, 'exp-personal')!)).toBe('TSH 40,000');
    expect(text(byTestId(el, 'exp-net')!)).toBe('TSH 130,000');
  });

  it('lists each expense with its kind, marks personal ones and ones waiting for approval', async () => {
    const { el } = await open();

    expect(text(byTestId(el, 'exp-row-1')!)).toContain('Shop rent');
    expect(text(byTestId(el, 'exp-row-1')!)).toContain('Rent');
    expect(text(byTestId(el, 'exp-row-1')!)).toContain('02/11/2026');
    expect(text(byTestId(el, 'exp-row-2')!)).toContain('personal');
    expect(text(byTestId(el, 'exp-row-3')!)).toContain('Waiting for approval');
  });

  it('shows a bordered grid with a Showing bar, a per-page choice, and headers that sort', async () => {
    const { fixture, el } = await open();

    expect(text(byTestId(el, 'list-showing')!)).toBe('Showing 1–3 of 3');
    expect(byTestId(el, 'list-size')).not.toBeNull();
    expect(el.querySelector('table.grid-table')).not.toBeNull();
    const amount = Array.from(el.querySelectorAll('.grid-sort')).find((b) => text(b as HTMLElement).startsWith('Amount')) as HTMLElement;
    amount.click();
    amount.click(); // biggest first
    await settle(fixture);
    expect(Array.from(el.querySelectorAll('[data-testid^="exp-row-"]')).map((r) => r.getAttribute('data-testid'))).toEqual(['exp-row-1', 'exp-row-2', 'exp-row-3']);
    amount.click(); // smallest first
    await settle(fixture);
    expect(Array.from(el.querySelectorAll('[data-testid^="exp-row-"]')).map((r) => r.getAttribute('data-testid'))).toEqual(['exp-row-3', 'exp-row-2', 'exp-row-1']);
  });

  it('a period button asks again for that period', async () => {
    const { h, fixture, el } = await open();

    (fixture.componentInstance as unknown as { onPick: (p: { mode: 'day'; date: string }) => void }).onPick({ mode: 'day', date: new Date().toISOString().slice(0, 10) });
    const list = h.http.expectOne((r) => r.url.endsWith('/expenses') && r.params.get('period') === 'custom');
    expect(list.request.params.get('from')).toBe(list.request.params.get('to'));
    list.flush({ data: [] });
    h.http.expectOne((r) => r.url.endsWith('/expenses/summary')).flush({ data: { ...summary, total_expenses: 0, by_category: [] } });
    await settle(fixture);
    expect(text(byTestId(el, 'exp-empty')!)).toContain('No expenses in this period.');
  });

  describe('writing one down', () => {
    async function openForm() {
      const o = await open();
      byTestId(o.el, 'exp-add')!.click();
      await settle(o.fixture);

      return o;
    }

    it('asks for what it was for, then the amount, before it asks the server', async () => {
      const { h, fixture, el } = await openForm();

      byTestId(el, 'exp-save')!.click();
      await settle(fixture);
      expect(text(byTestId(el, 'exp-error')!)).toBe('Write what the money was spent on.');

      type(el, '#expDesc', 'Charcoal');
      byTestId(el, 'exp-save')!.click();
      await settle(fixture);
      expect(text(byTestId(el, 'exp-error')!)).toContain('Write the amount in numbers');
      h.http.expectNone((r) => r.method === 'POST');
    });

    it('sends a business expense as the business\'s, and says it was saved', async () => {
      const { h, fixture, el } = await openForm();

      type(el, '#expDesc', 'Charcoal');
      type(el, '#expAmount', '15,000');
      byTestId(el, 'exp-save')!.click();
      const req = h.http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/inventory/expenses'));
      expect(req.request.body).toMatchObject({ category: 'other', description: 'Charcoal', amount: 15000, is_personal: false });
      expect(req.request.body.expense_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      req.flush({ message: 'Expense recorded' }, { status: 201, statusText: 'Created' });
      await settle(fixture);
      h.http.expectOne((r) => r.url.endsWith('/expenses') && r.params.get('period') === 'custom').flush({ data: rows });
      h.http.expectOne((r) => r.url.endsWith('/expenses/summary')).flush({ data: summary });
      await settle(fixture);

      expect(toasts()).toContain('The expense of TSH 15,000 was saved.');
    });

    it('family and drawings are always personal, and the switch cannot be turned off for them', async () => {
      const { h, fixture, el } = await openForm();

      const select = el.querySelector('#expCategory') as HTMLSelectElement;
      select.value = 'family';
      select.dispatchEvent(new Event('change', { bubbles: true }));
      await settle(fixture);
      const sw = el.querySelector('[data-testid="exp-personal-switch"]') as HTMLInputElement;
      expect(sw.disabled).toBe(true);
      expect(sw.checked).toBe(true);
      expect(text(el)).toContain('Family and drawings are always personal.');

      type(el, '#expDesc', 'School fees');
      type(el, '#expAmount', '40000');
      byTestId(el, 'exp-save')!.click();
      const req = h.http.expectOne((r) => r.method === 'POST');
      expect(req.request.body).toMatchObject({ category: 'family', is_personal: true });
      req.flush({}, { status: 201, statusText: 'Created' });
      await settle(fixture);
    });

    it('any other kind can be marked personal with the switch', async () => {
      const { h, fixture, el } = await openForm();

      const sw = el.querySelector('[data-testid="exp-personal-switch"]') as HTMLInputElement;
      sw.checked = true;
      sw.dispatchEvent(new Event('change', { bubbles: true }));
      type(el, '#expDesc', 'Phone bill at home');
      type(el, '#expAmount', '5000');
      byTestId(el, 'exp-save')!.click();
      expect(h.http.expectOne((r) => r.method === 'POST').request.body).toMatchObject({ is_personal: true });
      await settle(fixture);
    });
  });

  it('someone who may only look is not offered to add or delete', async () => {
    const { el } = await open({ permissions: ['inv_view_expenses'] });
    expect(byTestId(el, 'exp-add')).toBeNull();
    expect(byTestId(el, 'exp-del-1')).toBeNull();
    expect(byTestId(el, 'exp-row-1')).not.toBeNull();
  });

  it('exports the list: print opens a page with every expense and the total', async () => {
    const { fixture, el } = await open();
    let html = '';
    const win = { document: { write: (h: string) => (html += h), close: () => undefined } };
    const spy = vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window);
    byTestId(el, 'export-menu')!.click();
    TestBed.tick();
    byTestId(el, 'export-print')!.click();
    await settle(fixture);
    spy.mockRestore();

    expect(html).toContain('Shop rent');
    expect(html).toContain('Expenses');
    expect(html).toContain('class="total"');
    expect(html).toContain('TSH 160,000'); // 100,000 + 40,000 + 20,000
  });

  it('delete asks first; the server\'s refusal (not your own expense) is shown as a message', async () => {
    const { h, fixture, el } = await open();

    h.confirmAnswer.value = false;
    byTestId(el, 'exp-menu-1')!.click();
    TestBed.tick();
    byTestId(el, 'exp-del-1')!.click();
    await settle(fixture);
    h.http.expectNone((r) => r.method === 'DELETE');

    h.confirmAnswer.value = true;
    byTestId(el, 'exp-menu-1')!.click();
    TestBed.tick();
    byTestId(el, 'exp-del-1')!.click();
    await settle(fixture);
    h.http.expectOne((r) => r.method === 'DELETE' && r.url.endsWith('/expenses/1')).flush({ message: 'You can only delete your own expenses.' }, { status: 403, statusText: 'Forbidden' });
    await settle(fixture);
    expect(toasts()).toContain('You can only delete your own expenses.');
  });

  it('in Swahili it is Swahili, including the kinds of expense', async () => {
    const h = configure({});
    h.i18n.setLang('sw');
    const fixture = TestBed.createComponent(ExpensesPage);
    fixture.detectChanges();
    h.http.match((r) => r.url.endsWith('/expenses/categories')).forEach((r) => r.flush({ data: [] }));
    h.http.expectOne((r) => r.url.endsWith('/expenses') && r.params.get('period') === 'custom').flush({ data: rows });
    h.http.expectOne((r) => r.url.endsWith('/expenses/summary')).flush({ data: summary });
    await mountSlot(fixture);
    await settle(fixture);
    const all = text(fixture.nativeElement);

    expect(all).toContain('Matumizi ya biashara');
    expect(all).toContain('Kodi');
    expect(all).toContain('binafsi');
    expect(all).toContain('Andika matumizi');
  });
});

describe('the expense form: required fields', () => {
  it('shows a red asterisk on what must be filled, placeholders, and outlines the empty ones once Save is pressed', async () => {
    const { fixture, el } = await open();
    byTestId(el, 'exp-add')!.click();
    await settle(fixture);

    for (const id of ['expDesc', 'expAmount', 'expDate', 'expCategory']) {
      expect(el.querySelector(`label[for=${id}]`)!.classList.contains('req')).toBe(true);
      expect((el.querySelector(`#${id}`) as HTMLInputElement).required).toBe(true);
    }
    expect(el.querySelector('label[for=expSupplier]')!.classList.contains('req')).toBe(false); // optional
    expect((el.querySelector('#expAmount') as HTMLInputElement).placeholder).toBe('e.g. 15,000');
    expect((el.querySelector('#expSupplier') as HTMLInputElement).placeholder).toContain('optional');
    expect(el.querySelector('.modal-panel.attempted')).toBeNull();

    byTestId(el, 'exp-save')!.click();
    await settle(fixture);
    expect(el.querySelector('.modal-panel.attempted')).not.toBeNull();
    expect(text(byTestId(el, 'exp-error')!)).not.toBe('');
  });

  it('the outline is forgotten when the form is opened again', async () => {
    const { fixture, el } = await open();
    byTestId(el, 'exp-add')!.click();
    await settle(fixture);
    byTestId(el, 'exp-save')!.click();
    await settle(fixture);
    expect(el.querySelector('.modal-panel.attempted')).not.toBeNull();

    (el.querySelector('.modal-close-btn') as HTMLElement).click();
    await settle(fixture);
    byTestId(el, 'exp-add')!.click();
    await settle(fixture);
    expect(el.querySelector('.modal-panel.attempted')).toBeNull();
  });

  it('has no "where did the money go" section, and a Share column after the amount with each approved business spend as a part of the total', async () => {
    const { el } = await open();

    expect(text(el)).not.toContain('Where did the money go');
    const heads = Array.from(el.querySelectorAll('th')).map((h) => text(h as HTMLElement));
    expect(heads.findIndex((h) => h.startsWith('Share'))).toBe(heads.findIndex((h) => h.startsWith('Amount')) + 1);
    expect(text(byTestId(el, 'exp-share-1')!)).toContain('83.3%'); // 100,000 of 120,000
    expect(byTestId(el, 'exp-share-1')!.querySelector('.is-high')).not.toBeNull();
    expect(text(byTestId(el, 'exp-share-2')!)).toBe('—'); // the owner's own spending
    expect(text(byTestId(el, 'exp-share-3')!)).toBe('—'); // still waiting for approval
  });

  describe('who approves in a salon', () => {
    const decide = (fixture: { componentInstance: unknown }) => (fixture.componentInstance as { menuFor(e: Expense): { id: string }[] }).menuFor(rows[2]).map((m) => m.id);

    it('the accountant records spending but cannot approve it', async () => {
      const { fixture } = await open({ services: ['salon'], permissions: ['inv_view_expenses', 'inv_manage_expenses', 'inv_manage_sales'] });
      expect(decide(fixture)).not.toContain('approve');
      expect(decide(fixture)).not.toContain('reject');
    });

    it('the owner and managers (who hold the approve right) can', async () => {
      const { fixture } = await open({ services: ['salon'], permissions: ['inv_view_expenses', 'inv_manage_expenses', 'inv_approve_expenses'] });
      expect(decide(fixture)).toEqual(expect.arrayContaining(['approve', 'reject']));
    });
  });
});

describe('expenses in a salon: every one goes against a unit', () => {
  const UNITS = { data: [
    { id: 11, code: 'hair', name: null, active: true }, { id: 12, code: 'nails', name: null, active: true },
    { id: 16, code: 'general', name: null, active: true }, { id: 20, code: null, name: 'Massage', active: true },
  ] };

  async function openSalon() {
    const h = configure({ services: ['salon'], permissions: ['inv_view_expenses', 'inv_manage_expenses', 'inv_approve_expenses'] });
    const fixture = TestBed.createComponent(ExpensesPage);
    fixture.detectChanges();
    h.http.expectOne((r) => r.url.endsWith('/expenses/categories')).flush({ data: ['rent', 'supplies', 'other'] });
    h.http.expectOne((r) => r.url.endsWith('/inventory/salon/departments')).flush(UNITS);
    h.http.expectOne((r) => r.url.endsWith('/expenses') && r.params.get('period') === 'custom').flush({ data: [
      { ...rows[0], department_id: 16 }, { id: 7, category: 'supplies', description: 'Gel polish', amount: 30000, expense_date: '2026-11-05', is_personal: false, department_id: 12 },
    ] });
    h.http.expectOne((r) => r.url.endsWith('/expenses/summary')).flush({ data: summary });
    await mountSlot(fixture);
    await settle(fixture);

    return { h, fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('shows the unit of each expense, and filters by unit', async () => {
    const { fixture, el } = await openSalon();
    expect(text(byTestId(el, 'exp-unit-7')!)).toBe('Nails');
    expect(text(byTestId(el, 'exp-unit-1')!)).toBe('Salon (general)');

    const filter = byTestId(el, 'exp-unit-filter') as HTMLSelectElement;
    filter.value = '12';
    filter.dispatchEvent(new Event('change'));
    await settle(fixture);
    expect(byTestId(el, 'exp-row-7')).not.toBeNull();
    expect(byTestId(el, 'exp-row-1')).toBeNull();
  });

  it('will not save until the unit is chosen, then sends it', async () => {
    const { h, fixture, el } = await openSalon();
    byTestId(el, 'exp-add')!.click();
    await settle(fixture);
    const unit = byTestId(el, 'exp-unit') as HTMLSelectElement;
    expect(Array.from(unit.options).map((o) => o.textContent?.trim())).toEqual(['Choose the unit...', 'Hair', 'Nails', 'Salon (general)', 'Massage']);

    type(el, '#expDesc', 'Acetone');
    type(el, '#expAmount', '8000');
    byTestId(el, 'exp-save')!.click();
    await settle(fixture);
    expect(text(byTestId(el, 'exp-error')!)).toBe('Choose the unit this expense belongs to.');
    h.http.expectNone((r) => r.method === 'POST');

    unit.value = '12';
    unit.dispatchEvent(new Event('change'));
    await settle(fixture);
    byTestId(el, 'exp-save')!.click();
    const req = h.http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/inventory/expenses'));
    expect(req.request.body).toMatchObject({ description: 'Acetone', amount: 8000, department_id: 12 });
  });
});

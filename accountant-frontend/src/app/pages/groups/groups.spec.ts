import { TestBed } from '@angular/core/testing';

import { environment } from '../../../environments/environment';
import { GroupsContext } from '../../core/groups/groups-context.service';
import { ConfirmService } from '../../core/services/confirm.service';
import { GroupsApi } from '../../core/groups/groups-api.service';
import { groupHasMember, groupRights, groupViewAsMember } from '../../core/groups/groups-rights';
import { allowedPages, homePath } from '../../core/nav';
import { TRANSLATIONS } from '../../core/translations';
import { byTestId, configure, settle, text, toasts, type } from '../../testing';
import { GContributionsPage } from './contributions';
import { GDashboardPage, G_WAITING } from './dashboard';
import { GLoansPage } from './loans';
import { GMeetingsPage } from './meetings';
import { GMePage } from './me';
import { GMembersPage } from './members';
import { GPaymentsPage } from './payments';
import { GExpensesPage } from './expenses';
import { MemberPick } from './member-pick';
import { GPreviousDialog } from './previous';
import { GReportsPage } from './reports';
import { GSettingsPage } from './settings';

const API = `${environment.apiUrl}/groups`;
/** Opens a section of My account as the side menu does (/groups/me/<section>). */
async function openSection(fixture: { componentInstance: unknown; detectChanges(): void }, section: string): Promise<void> {
  const c = fixture.componentInstance as { section: { set(v: string): void }; sectionTabs(): string[]; pick(t: string): Promise<void> };
  c.section.set(section);
  await c.pick(c.sectionTabs()[0]);
  fixture.detectChanges();
}

const ALL = [
  'view_members', 'manage_members', 'approve_members', 'manage_offices', 'view_finance', 'record_payments', 'verify_payments', 'reverse_payments',
  'record_payouts', 'manage_contributions', 'grant_exemptions', 'view_loans', 'recommend_loans', 'approve_loans', 'view_benefits', 'approve_benefits',
  'manage_settings', 'view_expenses', 'request_expenses', 'approve_expenses', 'manage_assets', 'view_projects', 'manage_projects', 'call_meetings',
  'record_meetings', 'approve_minutes', 'post_announcements', 'send_texts', 'manage_votings', 'prepare_dividends', 'approve_dividends', 'view_audit',
];

/** A signed-in business admin working in Groups, with these rights in the group. */
function asGroups(rights: string[], waiting: Record<string, number> = {}) {
  const h = configure({ role: 'admin', services: ['groups'], permissions: [] });
  groupRights.set(new Set(rights));
  TestBed.inject(GroupsContext).me.set({ is_owner: true, rights, waiting, group: { name: 'MEG', logo_url: null } });
  return h;
}

describe('Groups (Vikundi) on the web: the menu', () => {
  afterEach(() => groupRights.set(new Set()));

  it('the business admin sees every Groups page and none of the shop pages; Groups starts at its own start page', () => {
    const h = asGroups(ALL);
    const keys = allowedPages(h.auth).map((p) => p.key);
    expect(keys).toEqual(expect.arrayContaining(['g_dashboard', 'g_members', 'g_payments', 'g_contributions', 'g_loans', 'g_welfare', 'g_expenses', 'g_dividends', 'g_assets', 'g_projects', 'g_meetings', 'g_votings', 'g_reports', 'g_settings']));
    expect(keys).not.toContain('products');
    expect(keys).not.toContain('sales');
    expect(homePath(h.auth)).toBe('/groups');
  });

  it('a secretary (members, meetings) sees only those pages; nobody sees Groups pages in the shop', () => {
    const h = asGroups(['view_members', 'manage_members', 'call_meetings', 'record_meetings']);
    const keys = allowedPages(h.auth).map((p) => p.key).filter((k) => k.startsWith('g_'));
    expect(keys.sort()).toEqual(['g_dashboard', 'g_meetings', 'g_members', 'g_reports', 'g_settings'].sort());
    h.auth.service.set('inventory');
    expect(allowedPages(h.auth).some((p) => p.key.startsWith('g_'))).toBe(false);
  });
});

describe('Groups: a business admin whose business has only Groups', () => {
  afterEach(() => groupRights.set(new Set()));

  it('sees no shop page even though the server gives the admin every shop right (mprosper806, 2026-11-28)', () => {
    const shop = ['inv_view_reports', 'inv_view_products', 'inv_create_sales', 'inv_view_credit', 'inv_view_expenses', 'inv_manage_expenses', 'inv_manage_settings', 'inv_salon_branch_stock', 'inv_salon_branch_sales'];
    const h = configure({ role: 'admin', services: ['groups'], permissions: shop });
    groupRights.set(new Set(ALL));
    TestBed.inject(GroupsContext).me.set({ is_owner: true, rights: ALL, waiting: {} });
    const keys = allowedPages(h.auth).map((p) => p.key);
    expect(keys.filter((k) => !k.startsWith('g_') && k !== 'assistant')).toEqual([]);
    expect(keys).toContain('g_dashboard');
    expect(homePath(h.auth)).toBe('/groups');
  });
});

describe('Groups texts', () => {
  it('every value the server sends has its words in both languages', () => {
    const families: Record<string, string[]> = {
      'g.st.': ['submitted', 'active', 'suspended', 'exited', 'rejected', 'deceased', 'pending', 'verified', 'reversed', 'approved', 'declined', 'cancelled', 'paid', 'paying', 'completed', 'closed', 'done', 'returned', 'overdue', 'issued', 'requested', 'proposed', 'scheduled', 'held', 'draft', 'open', 'paused', 'posted', 'discarded', 'due', 'exempt', 'kept', 'under_review', 'awaiting_guarantors', 'recommended', 'repaid', 'accepted', 'queued', 'sent', 'failed'],
      'g.cat.': ['joining_fee', 'shares', 'savings', 'contribution', 'expense', 'loan_disbursement', 'loan_repayment', 'welfare', 'hire', 'dividend', 'opening_balance'],
      'g.method.': ['cash', 'mpesa', 'mixx', 'airtel_money', 'halopesa', 'bank_transfer', 'other'],
      'g.office.': ['mwenyekiti', 'makamu_mwenyekiti', 'mweka_hazina', 'mweka_hazina_msaidizi', 'katibu', 'katibu_msaidizi', 'mwenyekiti_miradi', 'kamati_miradi', 'none'],
      'g.wait.': Object.keys(G_WAITING),
      'g.rel.': ['self', 'parent', 'spouse', 'child', 'parent_in_law', 'other'],
      'g.repay.': ['daily', 'weekly', 'every_2_weeks', 'monthly', 'every_2_months', 'quarterly', 'every_6_months', 'custom'],
      'g.setv.': ['none', 'loans', 'membership', 'off', 'on', 'flat', 'reducing', 'daily', 'weekly', 'every_2_weeks', 'monthly', 'every_2_months', 'quarterly', 'every_6_months', 'custom', 'both', 'between'],
      'g.ev.': ['maintenance', 'repair', 'damage', 'loss', 'adjust', 'retire', 'custody'],
      'g.e.cat.': ['project', 'office', 'meeting', 'transport', 'event', 'other'],
      'g.v.cat.': ['leadership', 'project', 'financial', 'policy', 'proposal', 'general'],
      'g.nk.': ['general', 'meeting', 'event', 'bereavement', 'contribution', 'loan', 'asset', 'emergency'],
      'service.': ['groups'],
    };
    for (const [prefix, values] of Object.entries(families)) {
      for (const v of values) {
        expect(prefix + v in TRANSLATIONS.en, prefix + v).toBe(true);
        expect(prefix + v in TRANSLATIONS.sw, prefix + v).toBe(true);
      }
    }
  });
});

describe('Groups payments page', () => {
  afterEach(() => groupRights.set(new Set()));

  async function open() {
    const h = asGroups(ALL);
    const fixture = TestBed.createComponent(GPaymentsPage);
    fixture.detectChanges();
    h.http.expectOne((r) => r.url === `${API}/transactions` && r.params.get('status') === 'pending').flush({
      data: { transactions: [{ id: 5, member_name: 'Asha Juma', member_number: 'MEG-0001', category: 'savings', direction: 'in', amount: 20000, method: 'mpesa', external_ref: 'QX12', paid_on: '2026-11-20', status: 'pending', reference: 'TRX-1', submitted_by_name: 'Mweka Hazina' }] },
      meta: { pagination: { page: 1, total: 1, has_more: false } },
    });
    h.http.expectOne(`${API}/transactions/summary`).flush({ data: { cash_on_record: 1250000, pending_count: 1, pending_amount: 20000, verified: { savings: 800000, shares: 240000 }, expenses_in_month: 15000 } });
    h.http.expectOne(`${API}/payment-methods`).flush({ data: { configured: true, methods: [{ method: 'mpesa' }, { method: 'cash' }] } });
    await settle(fixture);

    return { h, fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('shows the cash on record and the waiting payments, and verifies one after a yes', async () => {
    const { h, fixture, el } = await open();
    expect(text(byTestId(el, 'g-p-cash')!)).toContain('1,250,000');
    const list = el.querySelector('[data-testid="g-p-list"] table.grid-table') as HTMLElement;
    expect(list).not.toBeNull();
    expect(text(list)).toContain('Asha Juma');
    expect(text(list)).toContain('QX12');
    expect(Array.from(list.querySelectorAll('thead th')).map((th) => text(th as HTMLElement))).toContain('Actions');

    // the actions are behind the row's three dots
    expect(byTestId(el, 'g-p-verify-5')).toBeNull();
    (el.querySelector('[data-testid="g-p-menu-5"]') as HTMLButtonElement).click();
    await settle(fixture);
    (byTestId(el, 'g-p-verify-5') as HTMLButtonElement).click();
    await settle(fixture);
    const req = h.http.expectOne(`${API}/transactions/5/verify`);
    expect(req.request.method).toBe('POST');
    req.flush({ data: { transaction: {} } });
    await settle(fixture);
    h.http.match(() => true).forEach((r) => r.flush({ data: {} }));
  });

  it('records an opening balance for the group (no member) on an earlier day', async () => {
    const { h, fixture, el } = await open();
    // the four kinds of record are behind one "Record" button
    (el.querySelector('[data-testid="g-p-record"]') as HTMLButtonElement).click();
    await settle(fixture);
    (byTestId(el, 'g-p-opening') as HTMLButtonElement).click();
    await settle(fixture);
    const amount = byTestId(el, 'g-pf-amount') as HTMLInputElement;
    amount.value = '500,000';
    amount.dispatchEvent(new Event('input'));
    const date = byTestId(el, 'g-pf-date') as HTMLInputElement;
    date.value = '2026-10-01';
    date.dispatchEvent(new Event('input'));
    const method = byTestId(el, 'g-pf-method') as HTMLSelectElement;
    method.value = 'cash';
    method.dispatchEvent(new Event('change'));
    await settle(fixture);
    (byTestId(el, 'g-pf-save') as HTMLButtonElement).click();
    await settle(fixture);
    const req = h.http.expectOne((r) => r.url === `${API}/transactions` && r.method === 'POST');
    expect(req.request.body).toEqual({ amount: 500000, method: 'cash', paid_on: '2026-10-01', category: 'opening_balance' });
    req.flush({ data: { transaction: {} } });
    await settle(fixture);
    h.http.match(() => true).forEach((r) => r.flush({ data: {} }));
  });
});

describe('Groups members page', () => {
  afterEach(() => groupRights.set(new Set()));

  it('adds someone who was a member before the app, with their old number and the day they joined', async () => {
    const h = asGroups(ALL);
    const fixture = TestBed.createComponent(GMembersPage);
    fixture.detectChanges();
    h.http.expectOne((r) => r.url === `${API}/members`).flush({ data: { members: [] }, meta: { pagination: { page: 1, total: 0, has_more: false } } });
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;

    (byTestId(el, 'g-m-new') as HTMLButtonElement).click();
    await settle(fixture);
    const type = (id: string, v: string) => {
      const box = byTestId(el, id) as HTMLInputElement;
      box.value = v;
      box.dispatchEvent(new Event('input'));
    };
    type('g-f-name', 'Rehema Said');
    type('g-f-phone', '0713000002');
    const existing = byTestId(el, 'g-f-existing') as HTMLInputElement;
    existing.click();
    await settle(fixture);
    const number = el.querySelector('input[name="fmn"]') as HTMLInputElement;
    number.value = 'MEG-0007';
    number.dispatchEvent(new Event('input'));
    const joined = el.querySelector('input[name="fj"]') as HTMLInputElement;
    joined.value = '2024-03-01';
    joined.dispatchEvent(new Event('input'));
    await settle(fixture);
    (byTestId(el, 'g-f-save') as HTMLButtonElement).click();
    await settle(fixture);

    const req = h.http.expectOne((r) => r.url === `${API}/members` && r.method === 'POST');
    expect(req.request.body).toEqual({ full_name: 'Rehema Said', phone: '0713000002', existing: true, member_number: 'MEG-0007', joined_on: '2024-03-01', joining_paid: false });
    req.flush({ data: { member: { id: 9 } } });
    await settle(fixture);
    h.http.match(() => true).forEach((r) => r.flush({ data: { members: [] }, meta: { pagination: {} } }));

    // paid back then: amount, day, method and (not cash) a reference are needed before anything is sent
    await settle(fixture);
    await settle(fixture);
    (byTestId(el, 'g-m-new') as HTMLButtonElement).click();
    await settle(fixture);
    await settle(fixture);
    type('g-f-name', 'Juma Old');
    type('g-f-phone', '0713000003');
    (byTestId(el, 'g-f-existing') as HTMLInputElement).click();
    await settle(fixture);
    const j2 = el.querySelector('input[name="fj"]') as HTMLInputElement;
    j2.value = '2023-01-10';
    j2.dispatchEvent(new Event('input'));
    (byTestId(el, 'g-f-paid') as HTMLInputElement).click();
    await settle(fixture);
    (byTestId(el, 'g-f-save') as HTMLButtonElement).click();
    await settle(fixture);
    h.http.expectNone((r) => r.url === `${API}/members` && r.method === 'POST');
    type('g-f-paid-amount', '50,000');
    type('g-f-paid-on', '2023-01-10');
    const how = byTestId(el, 'g-f-paid-method') as HTMLSelectElement;
    how.value = 'mpesa';
    how.dispatchEvent(new Event('change'));
    await settle(fixture);
    (byTestId(el, 'g-f-save') as HTMLButtonElement).click();
    await settle(fixture);
    h.http.expectNone((r) => r.url === `${API}/members` && r.method === 'POST');
    type('g-f-paid-ref', 'QX9');
    await settle(fixture);
    (byTestId(el, 'g-f-save') as HTMLButtonElement).click();
    await settle(fixture);
    const req2 = h.http.expectOne((r) => r.url === `${API}/members` && r.method === 'POST');
    expect(req2.request.body).toEqual({
      full_name: 'Juma Old', phone: '0713000003', existing: true, joined_on: '2023-01-10', joining_paid: true,
      joining_amount: 50000, joining_paid_on: '2023-01-10', joining_method: 'mpesa', joining_ref: 'QX9',
    });
    req2.flush({ data: { member: { id: 10, status: 'active' } } });
    await settle(fixture);
    h.http.match(() => true).forEach((r) => r.flush({ data: { members: [] }, meta: { pagination: {} } }));
  });
});

describe('Groups dashboard', () => {
  afterEach(() => groupRights.set(new Set()));

  it('lists what waits for the leader, each leading to its page, with the month in figures', async () => {
    const h = asGroups(ALL, { payments_to_verify: 3, loans_to_approve: 1, applications: 0 });
    const fixture = TestBed.createComponent(GDashboardPage);
    fixture.detectChanges();
    h.http.match((r) => r.url === `${API}/me`).forEach((r) => r.flush({ data: { is_owner: true, rights: ALL, waiting: { payments_to_verify: 3, loans_to_approve: 1, applications: 0 } } }));
    h.http.expectOne((r) => r.url === `${API}/dashboard`).flush({
      data: {
        members: { active: 24, applications: 2, joined_in_month: 1 },
        money: { cash_on_record: 1250000, month_in: 400000, month_out: 90000, savings: 800000, shares: 240000, pending_count: 3, contributions: { expected: 200000, collected: 150000 }, loans: {}, year: {}, trend: [], mix: [] },
      },
    });
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;

    expect(text(byTestId(el, 'g-cash')!)).toContain('1,250,000');
    expect(text(byTestId(el, 'g-collection')!)).toContain('75%');
    expect(byTestId(el, 'g-wait-payments_to_verify')!.getAttribute('href')).toContain('/groups/payments');
    expect(byTestId(el, 'g-wait-loans_to_approve')).not.toBeNull();
    expect(byTestId(el, 'g-wait-applications')).toBeNull();
  });
});

describe('Groups ME (a leader looking as an ordinary member)', () => {
  afterEach(() => {
    groupRights.set(new Set());
    groupViewAsMember.set(false);
    groupHasMember.set(false);
  });

  it('with ME on the menu is what an ordinary member has (My account and its sections); with it off a leader starts on the dashboard and still has My account', () => {
    const h = asGroups([]);
    groupHasMember.set(true);
    expect(allowedPages(h.auth).map((p) => p.key).filter((k) => k.startsWith('g_')).sort()).toEqual(
      ['g_me', 'g_my_dividends', 'g_my_hires', 'g_my_loans', 'g_my_meetings', 'g_my_projects', 'g_my_votings', 'g_my_welfare'].sort(),
    );

    groupRights.set(new Set(ALL));
    const keys = allowedPages(h.auth).map((p) => p.key).filter((k) => k.startsWith('g_'));
    expect(keys[0]).toBe('g_dashboard');
    expect(keys).toContain('g_me');
    expect(keys.some((k) => k.startsWith('g_my_'))).toBe(false); // a leader's own pages cover these until ME is on
  });

  it('every Groups call says "member view" while ME is on, and only Groups calls', async () => {
    const h = asGroups(ALL);
    const api = TestBed.inject(GroupsApi);
    groupViewAsMember.set(true);
    void api.get('/me');
    const on = h.http.expectOne(`${API}/me`);
    expect(on.request.headers.get('X-Group-View')).toBe('member');
    on.flush({ data: {} });

    groupViewAsMember.set(false);
    void api.get('/me');
    const off = h.http.expectOne(`${API}/me`);
    expect(off.request.headers.has('X-Group-View')).toBe(false);
    off.flush({ data: {} });
  });

  it('turning ME on is remembered for this person and reads the group again in that view', async () => {
    const h = asGroups(ALL);
    const ctx = TestBed.inject(GroupsContext);
    const done = ctx.setViewAsMember(true);
    const req = h.http.expectOne(`${API}/me`);
    expect(req.request.headers.get('X-Group-View')).toBe('member');
    req.flush({ data: { is_owner: false, rights: [], can_switch_view: true, member: { id: 1, full_name: 'Juma' } } });
    await done;
    expect(ctx.viewingAsMember()).toBe(true);
    expect(groupHasMember()).toBe(true);
    expect(localStorage.getItem(`groups_me_view_${h.auth.user()!.id}`)).toBe('1');
  });
});

describe('Groups: previous data (before the app)', () => {
  afterEach(() => groupRights.set(new Set()));

  it('a leader enters a member’s totals as of a date, each kind of contribution by its own amount, and sees what was entered', async () => {
    const h = asGroups(ALL);
    const fixture = TestBed.createComponent(GPreviousDialog);
    fixture.componentRef.setInput('member', { id: 7, full_name: 'Michael Prosper Shirima' });
    fixture.detectChanges();
    const types = [{ id: 1, name: 'JAMII', refundable: false, active: true }, { id: 2, name: 'MRADI', refundable: true, active: true }];
    h.http.expectOne(`${API}/members/7/previous`).flush({ data: { types, entries: [], loans: [] } });
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    expect(text(byTestId(el, 'g-previous') as HTMLElement)).toContain('MRADI');
    expect(el.querySelectorAll('.ph-badge.ph-good').length).toBe(1);

    const type = (id: string, v: string) => {
      const box = byTestId(el, id) as HTMLInputElement;
      box.value = v;
      box.dispatchEvent(new Event('input'));
    };
    type('g-prev-as-of', '2026-06-30');
    type('g-prev-savings', '1,300,000');
    type('g-prev-c-1', '180,000');
    type('g-prev-c-2', '200000');
    await settle(fixture);
    (byTestId(el, 'g-prev-save') as HTMLButtonElement).click();
    await settle(fixture);

    const req = h.http.expectOne((r) => r.url === `${API}/members/7/previous` && r.method === 'POST');
    expect(req.request.body).toEqual({ as_of: '2026-06-30', savings: 1300000, contributions: [{ type_id: 1, amount: 180000 }, { type_id: 2, amount: 200000 }] });
    req.flush({ data: { created: 3 } });
    await settle(fixture);
    h.http.expectOne(`${API}/members/7/previous`).flush({ data: { types, entries: [{ id: 50, category: 'savings', amount: 1300000, paid_on: '2026-06-30', brought_forward: true }], loans: [] } });
    await settle(fixture);
    expect(text(byTestId(el, 'g-prev-list') as HTMLElement)).toContain('1,300,000');
  });

  it('a running loan is entered from what is still owed; owing more than was borrowed is stopped before it is sent', async () => {
    const h = asGroups(ALL);
    const fixture = TestBed.createComponent(GPreviousDialog);
    fixture.componentRef.setInput('member', { id: 7, full_name: 'Michael Prosper Shirima' });
    fixture.detectChanges();
    h.http.expectOne(`${API}/members/7/previous`).flush({ data: { types: [], entries: [], loans: [] } });
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    const type = (id: string, v: string) => {
      const box = byTestId(el, id) as HTMLInputElement;
      box.value = v;
      box.dispatchEvent(new Event('input'));
    };
    type('g-prev-l-amount', '500,000');
    type('g-prev-l-left', '600,000');
    type('g-prev-l-inst', '100,000');
    type('g-prev-l-next', '2026-12-05');
    await settle(fixture);
    (byTestId(el, 'g-prev-l-save') as HTMLButtonElement).click();
    await settle(fixture);
    expect(h.http.match((r) => r.method === 'POST')).toEqual([]);

    type('g-prev-l-left', '250,000');
    await settle(fixture);
    (byTestId(el, 'g-prev-l-save') as HTMLButtonElement).click();
    await settle(fixture);
    const req = h.http.expectOne((r) => r.url === `${API}/members/7/previous/loan`);
    expect(req.request.body).toEqual({ amount: 500000, remaining: 250000, instalment: 100000, next_due: '2026-12-05' });
    req.flush({ data: { loan: { id: 3 } } });
    await settle(fixture);
    h.http.match(() => true).forEach((r) => r.flush({ data: { types: [], entries: [], loans: [] } }));
  });
});

describe('Groups dashboard charts', () => {
  afterEach(() => groupRights.set(new Set()));

  it('draws the month by kind, the contributions pie, the loans ring and the year ring from the figures', async () => {
    const h = asGroups(ALL);
    const fixture = TestBed.createComponent(GDashboardPage);
    fixture.detectChanges();
    h.http.match((r) => r.url === `${API}/me`).forEach((r) => r.flush({ data: { is_owner: true, rights: ALL, waiting: {} } }));
    h.http.expectOne((r) => r.url === `${API}/dashboard`).flush({
      data: {
        members: { active: 24 },
        money: {
          cash_on_record: 1, month_in: 1, month_out: 1, savings: 1, shares: 1, pending_count: 0, trend: [],
          contributions: { expected: 420000, collected: 200000, overdue_amount: 540000, overdue_members: 17 },
          loans: { principal: 300000, interest: 48000, arrears: 292000, running: 2, overdue: 2 },
          year: { welfare_paid: 550000, dividends: 2400000, hire_income: 844000, expenses: 2875000 },
          mix: [{ category: 'savings', in: 868000, out: 150000 }, { category: 'hire', in: 36000, out: 0 }],
        },
      },
    });
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    const mix = text(byTestId(el, 'g-mix') as HTMLElement);
    expect(mix).toContain('SAVINGS');
    expect(mix).toContain('(868K)');
    expect(mix).toContain('150,000');
    const pie = text(byTestId(el, 'g-collection') as HTMLElement);
    expect(pie).toContain('200K');
    expect(pie).toContain('47.6%');
    expect(pie).toContain('220K');
    const loans = text(byTestId(el, 'g-loans-chart') as HTMLElement);
    expect(loans).toContain('348,000');
    expect(loans).toContain('292K');
    // net of the year: 844,000 - 550,000 - 2,875,000, shown in red
    expect(text(byTestId(el, 'g-year') as HTMLElement)).toContain('2,581,000');
    expect(el.querySelector('[data-testid="g-year"] .g-cbig.g-cbad')).not.toBeNull();
  });
});

describe('Groups: the next meeting', () => {
  afterEach(() => groupRights.set(new Set()));

  it('shows on the Meetings page as one line, and no longer on the dashboard', async () => {
    const h = asGroups(ALL);
    TestBed.inject(GroupsContext).me.set({ is_owner: true, rights: ALL, waiting: {}, next_meeting: { id: 1, title: 'Kikao cha kufunga mwaka', starts_at: '2026-12-05 17:00:00', venue: 'Ukumbi wa Kanisa' } });
    const fixture = TestBed.createComponent(GMeetingsPage);
    fixture.detectChanges();
    await settle(fixture);
    const line = byTestId(fixture.nativeElement as HTMLElement, 'g-next-meeting') as HTMLElement;
    expect(text(line)).toContain('Kikao cha kufunga mwaka');
    expect(text(line)).toContain('Ukumbi wa Kanisa');
    h.http.match(() => true).forEach((r) => r.flush({ data: {} }));

    const dash = TestBed.createComponent(GDashboardPage);
    dash.detectChanges();
    h.http.match((r) => r.url === `${API}/dashboard`).forEach((r) => r.flush({ data: { members: { active: 1 }, next_meeting: { id: 1, title: 'Kikao', starts_at: '2026-12-05 17:00:00' } } }));
    await settle(dash);
    expect(byTestId(dash.nativeElement as HTMLElement, 'g-next-meeting')).toBeNull();
    h.http.match(() => true).forEach((r) => r.flush({ data: {} }));
  });
});

describe('Groups: the owner adds himself as a member', () => {
  afterEach(() => groupRights.set(new Set()));

  it('fills in his own name and phone, ties the file to his account, and reloads his membership (My account and ME)', async () => {
    const h = configure({ role: 'admin', services: ['groups'], permissions: [], name: 'Michael Prosper', phone: '0713000555' });
    groupRights.set(new Set(ALL));
    TestBed.inject(GroupsContext).me.set({ is_owner: true, rights: ALL, waiting: {}, member: null });
    const fixture = TestBed.createComponent(GMembersPage);
    fixture.detectChanges();
    h.http.expectOne((r) => r.url === `${API}/members`).flush({ data: { members: [] }, meta: { pagination: { page: 1, total: 0, has_more: false } } });
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;

    (byTestId(el, 'g-m-add-me') as HTMLButtonElement).click();
    await settle(fixture);
    expect((byTestId(el, 'g-f-name') as HTMLInputElement).value).toBe('Michael Prosper');
    expect((byTestId(el, 'g-f-phone') as HTMLInputElement).value).toBe('0713000555');
    expect((byTestId(el, 'g-f-existing') as HTMLInputElement).checked).toBe(false);

    (byTestId(el, 'g-f-save') as HTMLButtonElement).click();
    await settle(fixture);
    const add = h.http.expectOne((r) => r.url === `${API}/members` && r.method === 'POST');
    expect(add.request.body).toEqual({ full_name: 'Michael Prosper', phone: '0713000555' });
    add.flush({ data: { member: { id: 41 } } });
    await settle(fixture);
    await settle(fixture);
    h.http.expectOne((r) => r.url === `${API}/members/41/sign-in`).flush({ data: { linked_owner: true, login: null, temporary_password: null } });
    await settle(fixture);
    expect(h.http.match((r) => r.url === `${API}/me`).length).toBeGreaterThan(0);
    h.http.match(() => true).forEach((r) => r.flush({ data: { members: [] }, meta: { pagination: {} } }));
  });
});

describe('Groups: roles and permissions live in Settings (one table, yes/no before each change)', () => {
  afterEach(() => groupRights.set(new Set()));

  const role = ['view_members', 'record_meetings', 'send_texts'];
  const leaders = [
    { id: 1, full_name: 'Juma Mwenyekiti', member_number: 'UWM-0001', status: 'active', office: 'mwenyekiti', office_rights: ALL, rights: ALL, extra_rights: [], removed_rights: [] },
    { id: 5, full_name: 'Neema Katibu', member_number: 'UWM-0005', status: 'active', office: 'katibu', office_rights: role, rights: role, extra_rights: [], removed_rights: [] },
  ];

  async function openRights() {
    const h = asGroups(ALL);
    const fixture = TestBed.createComponent(GSettingsPage);
    fixture.detectChanges();
    h.http.match(() => true).forEach((r) => r.flush({ data: { settings: {}, keys: {} } }));
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    (byTestId(el, 'g-s-tab-rights') as HTMLButtonElement).click();
    await settle(fixture);
    const list = h.http.expectOne((r) => r.url === `${API}/members` && r.params.get('office') === 'any');
    list.flush({ data: { members: leaders }, meta: { pagination: { page: 1, total: 2, has_more: false } } });
    await settle(fixture);
    return { h, fixture, el };
  }

  it('lists every leader in a grid table, and changes one leader\'s permissions after a yes', async () => {
    const { h, fixture, el } = await openRights();
    const table = byTestId(el, 'g-s-rights')!;
    expect(table.querySelector('table.grid-table')).not.toBeNull();
    expect(text(table)).toContain('Juma Mwenyekiti');
    expect(text(byTestId(el, 'g-r-row-5')!)).toContain('3 / ');

    (el.querySelector('[data-testid="g-r-menu-5"]') as HTMLButtonElement).click();
    await settle(fixture);
    (byTestId(el, 'g-r-rights-5') as HTMLButtonElement).click();
    await settle(fixture);
    expect((byTestId(el, 'g-r-perm-send_texts') as HTMLInputElement).checked).toBe(true);
    (byTestId(el, 'g-r-perm-send_texts') as HTMLInputElement).click();
    (byTestId(el, 'g-r-perm-record_payments') as HTMLInputElement).click();
    await settle(fixture);
    (byTestId(el, 'g-r-save') as HTMLButtonElement).click();
    await settle(fixture);
    const put = h.http.expectOne(`${API}/members/5/rights`);
    expect(put.request.method).toBe('PUT');
    expect([...put.request.body.rights].sort()).toEqual(['record_meetings', 'record_payments', 'view_members']);
    put.flush({ data: { member: {} } });
    await settle(fixture);
    h.http.match(() => true).forEach((r) => r.flush({ data: { members: leaders }, meta: { pagination: { page: 1, total: 2, has_more: false } } }));
  });

  it('the chair hands the chair to someone else: the window says the holder gives it up, and nothing is sent after a no', async () => {
    const { h, fixture, el } = await openRights();
    (el.querySelector('[data-testid="g-r-menu-5"]') as HTMLButtonElement).click();
    await settle(fixture);
    (byTestId(el, 'g-r-office-5') as HTMLButtonElement).click();
    await settle(fixture);
    const to = byTestId(el, 'g-r-office-to') as HTMLSelectElement;
    to.value = 'mwenyekiti';
    to.dispatchEvent(new Event('change'));
    await settle(fixture);
    expect(text(byTestId(el, 'g-r-handover')!)).toContain('Juma Mwenyekiti');

    h.confirmAnswer.value = false;
    (byTestId(el, 'g-r-office-save') as HTMLButtonElement).click();
    await settle(fixture);
    h.http.expectNone(`${API}/members/5/office`);

    h.confirmAnswer.value = true;
    (byTestId(el, 'g-r-office-save') as HTMLButtonElement).click();
    await settle(fixture);
    const put = h.http.expectOne(`${API}/members/5/office`);
    expect(put.request.body).toEqual({ office: 'mwenyekiti', replace: true });
    put.flush({ data: { member: {} } });
    await settle(fixture);
    h.http.match(() => true).forEach((r) => r.flush({ data: { members: leaders }, meta: { pagination: { page: 1, total: 2, has_more: false } } }));
  });

  it('the member file no longer changes offices or permissions: it points to Settings', async () => {
    const h = asGroups(ALL);
    const fixture = TestBed.createComponent(GMembersPage);
    fixture.detectChanges();
    h.http.expectOne((r) => r.url === `${API}/members`).flush({ data: { members: [leaders[1]] }, meta: { pagination: { page: 1, total: 1, has_more: false } } });
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    const comp = fixture.componentInstance as unknown as { open(id: number): Promise<void> };
    const opening = comp.open(5);
    h.http.expectOne(`${API}/members/5`).flush({ data: { member: leaders[1], events: [], dependants: [] } });
    await opening;
    await settle(fixture);
    expect(byTestId(el, 'g-m-office')).toBeNull();
    expect(byTestId(el, 'g-m-perms')).toBeNull();
    expect(text(byTestId(el, 'g-m-roles-where')!)).toContain('Roles & permissions');
    // the file is grid-line tables: details (two pairs to a row), dependants and history
    for (const id of ['g-m-details', 'g-m-deps', 'g-m-history']) expect(byTestId(el, id)!.querySelector('table.grid-table'), id).not.toBeNull();
    expect(text(byTestId(el, 'g-m-details')!)).toContain('UWM-0005');
    expect(text(byTestId(el, 'g-m-details')!)).toContain('Secretary');

    // "Change details" opens above the file (later in the page), and the place picker is made for this member when the form opens
    expect(el.querySelector('app-g-place-fields')).toBeNull();
    (byTestId(el, 'g-m-edit') as HTMLButtonElement).click();
    await settle(fixture);
    const dialogs = Array.from(el.querySelectorAll('app-modal-dialog'));
    const fileAt = dialogs.findIndex((d) => !!d.querySelector('[data-testid="g-m-file"]'));
    const formAt = dialogs.findIndex((d) => !!d.querySelector('[data-testid="g-f-name"]'));
    expect(formAt).toBeGreaterThan(fileAt);
    expect(el.querySelector('app-g-place-fields')).not.toBeNull();
    h.http.match(() => true).forEach((r) => r.flush({ data: {} }));
  });
});

describe('Groups: approve many at once, and receipts on paper (Shirima, 2026-11-30)', () => {
  afterEach(() => groupRights.set(new Set()));

  it('the waiting applications can be ticked and approved together, as members from before the app; the window says who was not and why', async () => {
    const h = asGroups(ALL);
    const fixture = TestBed.createComponent(GMembersPage);
    fixture.detectChanges();
    h.http.expectOne((r) => r.url === `${API}/members`).flush({ data: { members: [] }, meta: { pagination: { page: 1, total: 0, has_more: false } } });
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    expect(byTestId(el, 'g-m-bulk')).toBeNull(); // only on the waiting ones

    (byTestId(el, 'g-mst-submitted') as HTMLButtonElement).click();
    await settle(fixture);
    const waiting = [
      { id: 7, full_name: 'Juma Ali', status: 'submitted', phone: '0713000007' },
      { id: 8, full_name: 'Neema Said', status: 'submitted', phone: '0713000008' },
    ];
    h.http.expectOne((r) => r.url === `${API}/members` && r.params.get('status') === 'submitted').flush({ data: { members: waiting }, meta: { pagination: { page: 1, total: 2, has_more: false } } });
    await settle(fixture);
    expect((byTestId(el, 'g-m-bulk') as HTMLButtonElement).disabled).toBe(true);
    (byTestId(el, 'g-m-pick-all') as HTMLInputElement).click();
    await settle(fixture);
    expect(text(byTestId(el, 'g-m-bulk')!)).toContain('(2)');
    (byTestId(el, 'g-m-bulk') as HTMLButtonElement).click();
    await settle(fixture);
    (byTestId(el, 'g-m-bulk-existing') as HTMLInputElement).click();
    await settle(fixture);
    // old members: the day joined is needed, and a paid fee needs amount, day, method and (not cash) a reference
    (byTestId(el, 'g-m-bulk-save') as HTMLButtonElement).click();
    await settle(fixture);
    h.http.expectNone(`${API}/members/approve`);
    expect(byTestId(el, 'g-m-old-joined-7')!.classList).toContain('is-bad');

    const type = async (id: string, v: string) => {
      const i = byTestId(el, id) as HTMLInputElement | HTMLSelectElement;
      i.value = v;
      i.dispatchEvent(new Event(i.tagName === 'SELECT' ? 'change' : 'input'));
      await settle(fixture);
    };
    await type('g-m-old-joined-7', '2024-03-01');
    (byTestId(el, 'g-m-old-paid-7') as HTMLInputElement).click();
    await settle(fixture);
    await type('g-m-old-amount-7', '50,000');
    await type('g-m-old-on-7', '2024-03-02');
    await type('g-m-old-method-7', 'mpesa');
    (byTestId(el, 'g-m-old-copy') as HTMLButtonElement).click();
    await settle(fixture);
    (byTestId(el, 'g-m-bulk-save') as HTMLButtonElement).click();
    await settle(fixture);
    h.http.expectNone(`${API}/members/approve`);
    expect(byTestId(el, 'g-m-old-ref-7')!.classList).toContain('is-bad');
    await type('g-m-old-ref-7', 'QX1');
    await type('g-m-old-ref-8', 'QX2');
    (byTestId(el, 'g-m-bulk-save') as HTMLButtonElement).click();
    await settle(fixture);

    const req = h.http.expectOne(`${API}/members/approve`);
    const paid = { joined_on: '2024-03-01', joining_paid: true, joining_amount: 50000, joining_paid_on: '2024-03-02', joining_method: 'mpesa' };
    expect(req.request.body).toEqual({ ids: [7, 8], existing: true, members: [{ id: 7, ...paid, joining_ref: 'QX1' }, { id: 8, ...paid, joining_ref: 'QX2' }] });
    req.flush({ data: { approved: [{ id: 7, name: 'Juma Ali' }], skipped: [{ id: 8, name: 'Neema Said', code: 'approval_blocked', blockers: ['joining_fee_unpaid'] }] } });
    await settle(fixture);
    h.http.match((r) => r.url === `${API}/members`).forEach((r) => r.flush({ data: { members: [] }, meta: { pagination: { page: 1, total: 0, has_more: false } } }));
    await settle(fixture);
    const result = text(byTestId(el, 'g-m-bulk-result')!);
    expect(result).toContain('Approved: 1');
    expect(result).toContain('Neema Said');
    expect(result).toContain('joining fee');
  });

  it('a verified payment prints its receipt, and a loan repayment shows the balance left', async () => {
    const h = asGroups(ALL);
    const written: string[] = [];
    const open = vi.spyOn(window, 'open').mockReturnValue({ document: { write: (s: string) => written.push(s), close: () => undefined } } as unknown as Window);
    const fixture = TestBed.createComponent(GPaymentsPage);
    fixture.detectChanges();
    h.http.expectOne((r) => r.url === `${API}/transactions`).flush({
      data: { transactions: [{ id: 9, member_name: 'Asha Juma', member_number: 'MEG-0001', category: 'loan_repayment', direction: 'in', amount: 60000, method: 'cash', paid_on: '2026-11-20', status: 'verified', receipt_number: 'RC-000009' }] },
      meta: { pagination: { page: 1, total: 1, has_more: false } },
    });
    h.http.match(() => true).forEach((r) => r.flush({ data: {} }));
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    (el.querySelector('[data-testid="g-p-menu-9"]') as HTMLButtonElement).click();
    await settle(fixture);
    (byTestId(el, 'g-p-receipt-9') as HTMLButtonElement).click();
    await settle(fixture);
    h.http.expectOne(`${API}/receipts/9`).flush({ data: { receipt: {
      group: 'MEG', verify_url: 'https://x.test/r/abc',
      transaction: { member_name: 'Asha Juma', member_number: 'MEG-0001', category: 'loan_repayment', amount: 60000, method: 'cash', paid_on: '2026-11-20', receipt_number: 'RC-000009', verified_by_name: 'Msaidizi' },
      loan: { id: 3, reference: 'LN-3', amount: 100000, total_due: 102000, paid: 60000, balance: 42000, cleared: false },
    } } });
    await settle(fixture);
    await new Promise((r) => setTimeout(r, 0));
    await settle(fixture);

    expect(open).toHaveBeenCalled();
    const html = written.join('');
    expect(html).toContain('RC-000009');
    expect(html).toContain('Asha Juma');
    expect(html).toContain('102,000');
    expect(html).toContain('42,000'); // the balance left
    expect(html).toContain('https://x.test/r/abc');
    open.mockRestore();
  });
});

describe('Groups: the Record button is always in sight (a chair without the right is told who records)', () => {
  afterEach(() => groupRights.set(new Set()));

  it('a chair without "record payments" still sees Record, and pressing it says who records and where old totals go', async () => {
    const chair = ALL.filter((r) => r !== 'record_payments' && r !== 'record_payouts');
    const h = asGroups(chair);
    const fixture = TestBed.createComponent(GPaymentsPage);
    fixture.detectChanges();
    h.http.match(() => true).forEach((r) => r.flush({ data: { transactions: [] }, meta: { pagination: { page: 1, total: 0, has_more: false } } }));
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    expect(byTestId(el, 'g-p-record')).toBeNull();
    (byTestId(el, 'g-p-record-none') as HTMLButtonElement).click();
    await settle(fixture);
    expect(toasts().join(' ')).toContain('Previous data');
  });
});

describe('Groups reports: figures pinned on top and grid-line tables (like My account)', () => {
  afterEach(() => groupRights.set(new Set()));

  it('shows money by kind with in, out and the net, a total row, members by status and loans now', async () => {
    const h = asGroups(ALL);
    const fixture = TestBed.createComponent(GReportsPage);
    fixture.detectChanges();
    h.http.expectOne((r) => r.url === `${API}/reports/summary`).flush({ data: {
      members: { joined: 3, by_status: { active: 20, submitted: 2 } }, meetings_held: 4,
      contributions: { expected: 500000, collected: 420000, overdue_now: 80000 },
      money: { savings: { in: 300000, out: 0 }, expense: { in: 0, out: 50000 } },
      loans_now: { running: 2, outstanding: 340000 },
    } });
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    expect(byTestId(el, 'g-r-tiles')).not.toBeNull();
    const money = byTestId(el, 'g-r-money')!;
    expect(money.querySelector('table.grid-table')).not.toBeNull();
    expect(text(money)).toContain('300,000');
    expect(text(money.querySelector('tfoot') as HTMLElement)).toContain('250,000'); // 300,000 in less 50,000 out
    expect(byTestId(el, 'g-r-members')!.querySelector('table.grid-table')).not.toBeNull();
    expect(byTestId(el, 'g-r-loans')!.querySelector('table.grid-table')).not.toBeNull();

    (byTestId(el, 'g-r-tab-statement') as HTMLButtonElement).click();
    await settle(fixture);
    expect(text(byTestId(el, 'g-r-statement')!)).toContain('Choose a member');
  });
});

describe('Groups loan window: grid-line tables and a full schedule (each instalment total and status)', () => {
  afterEach(() => groupRights.set(new Set()));

  it('shows the schedule if paid out today with each total, what is left, the status and a total row', async () => {
    const h = asGroups(ALL);
    const fixture = TestBed.createComponent(GLoansPage);
    fixture.detectChanges();
    h.http.match(() => true).forEach((r) => r.flush({ data: { loans: [] }, meta: { pagination: { page: 1, total: 0, has_more: false } } }));
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    const comp = fixture.componentInstance as unknown as { open(id: number): Promise<void> };
    const opening = comp.open(7);
    const instalments = ['2026-12-30', '2027-01-30', '2027-02-28', '2027-03-30', '2027-04-30'].map((d, i) => ({ number: i + 1, due_date: d, principal_due: 60000, interest_due: 6000 }));
    h.http.expectOne(`${API}/loans/7`).flush({ data: { loan: {
      id: 7, reference: 'LN-A15DXF', member_name: 'Upendo Isaya Mchome', status: 'approved', state: 'approved', amount_requested: 300000, amount_approved: 300000,
      purpose: 'Vifaa vya ofisi', term_months: 5, interest_rate: 2, interest_method: 'flat', repayment_every: 'monthly', guarantors: [{ id: 1, name: 'Juma Hamisi Mrema', status: 'accepted', note: 'Namjua vizuri' }],
      position: null, preview: { instalments, total: 330000, total_interest: 30000 },
    } } });
    await opening;
    await settle(fixture);

    for (const id of ['g-l-details', 'g-l-guarantors', 'g-l-schedule']) expect(byTestId(el, id)!.querySelector('table.grid-table'), id).not.toBeNull();
    // the status is a coloured badge (approved = green) and the approved amount is green too, inside the cell where the table cannot whiten it
    const approved = byTestId(el, 'g-l-details')!.querySelector('span.ph-badge.ph-good') as HTMLElement;
    expect(text(approved)).toBe('Approved');
    expect(byTestId(el, 'g-l-details')!.querySelectorAll('td > span.ph-good').length).toBeGreaterThanOrEqual(2);
    const first = text(byTestId(el, 'g-l-inst-1')!);
    expect(first).toContain('66,000'); // 60,000 + 6,000
    expect(first).toContain('To come');
    const foot = text(byTestId(el, 'g-l-schedule')!.querySelector('tfoot') as HTMLElement);
    expect(foot).toContain('300,000');
    expect(foot).toContain('30,000');
    expect(foot).toContain('330,000');
    expect(foot).toContain('0 of 5 paid');
    h.http.match(() => true).forEach((r) => r.flush({ data: {} }));
  });
});

describe('Groups My account: what an ordinary member sees on the phone (dividends and the rest)', () => {
  afterEach(() => groupRights.set(new Set()));

  it('has a My dividends tab with each share-out and the total, and the other member lists as tabs', async () => {
    const h = asGroups([]);
    const me = { is_owner: false, rights: [], waiting: {}, group: { name: 'UWM' }, member: { id: 1, full_name: 'Juma Hamisi Mrema', member_number: 'UWM-0001', status: 'active' }, balances: { savings: 1577591, shares: 200000 }, owing: [] };
    TestBed.inject(GroupsContext).me.set(me);
    const fixture = TestBed.createComponent(GMePage);
    fixture.detectChanges();
    h.http.match((r) => r.url === `${API}/me`).forEach((r) => r.flush({ data: me }));
    await settle(fixture);
    h.http.match((r) => r.url === `${API}/me/transactions`).forEach((r) => r.flush({ data: { transactions: [] } }));
    h.http.match((r) => r.url === `${API}/me/loans`).forEach((r) => r.flush({ data: { loans: [] } }));
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    // My account keeps its own four tabs; the other sections are pages of their own in the side menu
    expect(Array.from(el.querySelectorAll('[data-testid^="g-me-tab-"]')).map((b) => b.getAttribute('data-testid'))).toEqual(['g-me-tab-payments', 'g-me-tab-receipts', 'g-me-tab-statement', 'g-me-tab-owing']);
    expect(byTestId(el, 'g-me-tab-dividends')).toBeNull();

    void openSection(fixture, 'dividends');
    await settle(fixture);
    h.http.expectOne(`${API}/me/dividends`).flush({ data: { dividends: [
      { run_id: 3, period_from: '2026-01-01', period_to: '2026-09-30', base: 'closing', method: 'rate', rate: 2, my_base: 11379550, amount: 227591, posted_at: '2026-10-20 10:00:00' },
    ] } });
    await settle(fixture);
    const table = byTestId(el, 'g-me-dividends')!;
    expect(table.querySelector('table.grid-table')).not.toBeNull();
    expect(text(table)).toContain('227,591');
    expect(text(table.querySelector('tfoot') as HTMLElement)).toContain('227,591');
  });
});

describe('Groups My account: a member pays, applies for a loan and votes on the web (as on the phone)', () => {
  afterEach(() => groupRights.set(new Set()));

  const me = { is_owner: false, rights: [], waiting: {}, group: { name: 'UWM' }, member: { id: 1, full_name: 'Juma Hamisi Mrema', member_number: 'UWM-0001', status: 'active' },
    balances: { savings: 500000 }, owing: [{ id: 44, label: 'JAMII 2026-12', amount_due: 20000, paid: 0, remaining: 20000, state: 'owing' }] };

  async function openMe() {
    const h = asGroups([]);
    TestBed.inject(GroupsContext).me.set(me);
    const fixture = TestBed.createComponent(GMePage);
    fixture.detectChanges();
    h.http.match((r) => r.url === `${API}/me`).forEach((r) => r.flush({ data: me }));
    await settle(fixture);
    h.http.match((r) => r.url === `${API}/me/transactions`).forEach((r) => r.flush({ data: { transactions: [] } }));
    h.http.match((r) => r.url === `${API}/me/loans`).forEach((r) => r.flush({ data: { loans: [] } }));
    await settle(fixture);
    return { h, fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('pays what they owe for a contribution, after a yes', async () => {
    const { h, fixture, el } = await openMe();
    (byTestId(el, 'g-me-pay') as HTMLButtonElement).click();
    await settle(fixture);
    h.http.match((r) => r.url === `${API}/me/hires`).forEach((r) => r.flush({ data: { hires: [] } }));
    await settle(fixture);
    h.http.match((r) => r.url === `${API}/payment-methods`).forEach((r) => r.flush({ data: { methods: [{ method: 'cash' }, { method: 'mpesa' }] } }));
    await settle(fixture);
    const what = byTestId(el, 'g-me-pay-for') as HTMLSelectElement;
    what.value = what.options[1].value;
    what.dispatchEvent(new Event('change'));
    await settle(fixture);
    expect((byTestId(el, 'g-me-pay-amount') as HTMLInputElement).value).toBe('20000');
    (byTestId(el, 'g-me-action-send') as HTMLButtonElement).click();
    await settle(fixture);
    const post = h.http.expectOne(`${API}/me/payments`);
    expect(post.request.body).toMatchObject({ category: 'contribution', obligation_id: 44, amount: 20000, method: 'cash' });
    post.flush({ data: { transaction: {} } });
    await settle(fixture);
    h.http.match(() => true).forEach((r) => r.flush({ data: {} }));
  });

  it('applies for a loan within the terms, with the guarantors the group asks for', async () => {
    const { h, fixture, el } = await openMe();
    await openSection(fixture, 'loans');
    await settle(fixture);
    (byTestId(el, 'g-me-apply-loan') as HTMLButtonElement).click();
    await settle(fixture);
    h.http.expectOne(`${API}/me/loan-eligibility`).flush({ data: { eligible: true, reasons: [], ceiling: 1500000, terms: { rate: 2, method: 'flat', max_months: 12, guarantors: 1 } } });
    const dir = h.http.expectOne((r) => r.url === `${API}/members/directory`);
    expect(dir.request.params.get('all')).toBe('1');
    dir.flush({ data: { members: [{ id: 1, full_name: 'Juma Hamisi Mrema', member_number: 'UWM-0001' }, { id: 9, full_name: 'Rehema Salim Kimaro', member_number: 'UWM-0002' }] } });
    await new Promise((r) => setTimeout(r, 0));
    await settle(fixture);
    // the guarantor is chosen from the group's own members, never the borrower themself
    const pick = byTestId(el, 'g-me-loan-guarantor') as HTMLSelectElement;
    expect(Array.from(pick.options).map((o) => o.text.trim())).toEqual(['Choose a guarantor from the members…', 'Rehema Salim Kimaro · UWM-0002']);
    expect(text(byTestId(el, 'g-me-loan-ceiling')!)).toContain('1,500,000');
    type(el, '[data-testid=g-me-loan-amount]', '300000');
    type(el, '[data-testid=g-me-loan-months]', '5');
    type(el, '[data-testid=g-me-loan-purpose]', 'Vifaa vya ofisi');
    await settle(fixture);
    (byTestId(el, 'g-me-action-send') as HTMLButtonElement).click();
    await settle(fixture);
    h.http.expectNone((r) => r.url === `${API}/me/loans` && r.method === 'POST'); // one guarantor is needed first
    const choose = byTestId(el, 'g-me-loan-guarantor') as HTMLSelectElement;
    choose.value = '9';
    choose.dispatchEvent(new Event('change'));
    await settle(fixture);
    (byTestId(el, 'g-me-action-send') as HTMLButtonElement).click();
    await settle(fixture);
    const post = h.http.expectOne((r) => r.url === `${API}/me/loans` && r.method === 'POST');
    expect(post.request.body).toEqual({ amount: 300000, term_months: 5, purpose: 'Vifaa vya ofisi', guarantor_ids: [9] });
    post.flush({ data: { loan: {} } });
    await settle(fixture);
    h.http.match(() => true).forEach((r) => r.flush({ data: {} }));
  });

  it('votes in an open voting', async () => {
    const { h, fixture, el } = await openMe();
    void openSection(fixture, 'votings');
    await settle(fixture);
    h.http.expectOne(`${API}/votings`).flush({ data: { votings: [{ id: 5, reference: 'VT-5', title: 'Mwenyekiti 2027', status: 'open', state: 'open', my: { eligible: true, voted: false, can_vote: true } }] } });
    await settle(fixture);
    (byTestId(el, 'g-me-vote-5') as HTMLButtonElement).click();
    await settle(fixture);
    h.http.expectOne(`${API}/votings/5`).flush({ data: { voting: { id: 5, title: 'Mwenyekiti 2027', secret: true, options: [{ id: 51, label: 'Juma' }, { id: 52, label: 'Rehema' }] } } });
    await settle(fixture);
    (byTestId(el, 'g-me-vote-opt-52') as HTMLInputElement).click();
    await settle(fixture);
    (byTestId(el, 'g-me-action-send') as HTMLButtonElement).click();
    await settle(fixture);
    const post = h.http.expectOne(`${API}/votings/5/vote`);
    expect(post.request.body).toEqual({ option_id: 52 });
    post.flush({ data: {} });
    await settle(fixture);
    h.http.match(() => true).forEach((r) => r.flush({ data: {} }));
  });
});

describe('Groups settings: the payment methods are chosen in Values (M-Koba among them)', () => {
  afterEach(() => groupRights.set(new Set()));

  it('ticks M-Koba, asks for its number and name, and saves the methods with the reason after a yes', async () => {
    const h = asGroups(ALL);
    const fixture = TestBed.createComponent(GSettingsPage);
    fixture.detectChanges();
    h.http.expectOne(`${API}/settings`).flush({ data: { settings: { payment_instructions: 'Lipa kwa M-Pesa' }, keys: { payment_instructions: { type: 'text' } }, history: [] } });
    h.http.expectOne(`${API}/payment-methods`).flush({ data: { configured: true, can_manage: true, methods: [{ method: 'cash' }] } });
    await settle(fixture);
    await new Promise((r) => setTimeout(r, 0));
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    expect(byTestId(el, 'g-s-tab-methods')).toBeNull(); // no separate tab any more
    expect(byTestId(el, 'g-s-methods')).not.toBeNull();
    expect((byTestId(el, 'g-pm-on-cash') as HTMLInputElement).checked).toBe(true);
    expect(byTestId(el, 'g-pm-mkoba')).not.toBeNull();

    (byTestId(el, 'g-pm-on-mkoba') as HTMLInputElement).click();
    await settle(fixture);
    type(el, '[data-testid=g-s-reason]', 'Uamuzi wa kikao');
    await settle(fixture);
    (byTestId(el, 'g-s-save') as HTMLButtonElement).click();
    await settle(fixture);
    h.http.expectNone((r) => r.url === `${API}/payment-methods` && r.method === 'PUT'); // M-Koba needs its number and name

    type(el, '[data-testid=g-pm-no-mkoba]', '0754100200');
    type(el, '[data-testid=g-pm-name-mkoba]', 'UWM M-Koba');
    await settle(fixture);
    (byTestId(el, 'g-s-save') as HTMLButtonElement).click();
    await settle(fixture);
    const put = h.http.expectOne((r) => r.url === `${API}/payment-methods` && r.method === 'PUT');
    expect(put.request.body).toEqual({ methods: [{ method: 'mkoba', number: '0754100200', account_name: 'UWM M-Koba' }, { method: 'cash' }], reason: 'Uamuzi wa kikao' });
    put.flush({ data: {} });
    await settle(fixture);
    h.http.match(() => true).forEach((r) => r.flush({ data: { settings: {}, keys: {}, methods: [] } }));
  });
});

describe('Groups My account: my guarantees (asked, answered, and how the loans are repaid)', () => {
  afterEach(() => groupRights.set(new Set()));

  it('accepts a request after a yes, and shows how a loan already guaranteed is being repaid', async () => {
    const h = asGroups([]);
    const me = { is_owner: false, rights: [], waiting: {}, group: { name: 'UWM' }, member: { id: 9, full_name: 'Rehema Salim Kimaro', member_number: 'UWM-0002', status: 'active' }, balances: {}, owing: [] };
    TestBed.inject(GroupsContext).me.set(me);
    const fixture = TestBed.createComponent(GMePage);
    fixture.detectChanges();
    h.http.match((r) => r.url === `${API}/me`).forEach((r) => r.flush({ data: me }));
    await new Promise((r) => setTimeout(r, 0));
    await settle(fixture);
    h.http.match((r) => r.url === `${API}/me/transactions`).forEach((r) => r.flush({ data: { transactions: [] } }));
    h.http.match((r) => r.url === `${API}/me/loans`).forEach((r) => r.flush({ data: { loans: [], guarantees: [
      { id: 31, borrower: 'Juma Hamisi Mrema', borrower_number: 'UWM-0001', reference: 'LN-31', amount_requested: 300000, purpose: 'Ofisi', status: 'pending', loan_status: 'awaiting_guarantors', loan_state: 'awaiting_guarantors', can_answer: true },
      { id: 20, borrower: 'Upendo Isaya Mchome', reference: 'LN-20', amount_requested: 100000, amount_approved: 100000, purpose: 'Mtaji', status: 'accepted', loan_status: 'active', loan_state: 'overdue', total_due: 102000, paid: 51000, outstanding: 51000, arrears: 25500, paid_percent: 50, can_answer: false },
    ] } }));
    await new Promise((r) => setTimeout(r, 0));
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    await openSection(fixture, 'loans');
    await settle(fixture);
    expect(text(byTestId(el, 'g-me-tab-guarantees')!)).toContain('1'); // one request waits
    (byTestId(el, 'g-me-tab-guarantees') as HTMLButtonElement).click();
    await settle(fixture);
    const progress = text(byTestId(el, 'g-me-g-20')!);
    expect(progress).toContain('51,000');
    expect(progress).toContain('25,500');
    expect(progress).toContain('50%');
    // the actions sit behind the row's three dots; an answered one has nothing to do
    (el.querySelector('[data-testid="g-me-g-menu-20"]') as HTMLButtonElement).click();
    await settle(fixture);
    expect(byTestId(el, 'g-me-g-yes-20')).toBeNull();
    (el.querySelector('[data-testid="g-me-g-menu-31"]') as HTMLButtonElement).click();
    await settle(fixture);
    expect(byTestId(el, 'g-me-g-no-31')).not.toBeNull();
    (byTestId(el, 'g-me-g-yes-31') as HTMLButtonElement).click();
    await settle(fixture);
    const post = h.http.expectOne(`${API}/guarantees/31/respond`);
    expect(post.request.body).toEqual({ accept: true });
    post.flush({ data: { loan: {} } });
    await settle(fixture);
    h.http.match(() => true).forEach((r) => r.flush({ data: {} }));
  });
});

describe('Groups My account: my receipts and my statement', () => {
  afterEach(() => groupRights.set(new Set()));

  it('lists every receipt and the paid-off loan receipt, prints one with what it was for and the balance after, and shows the statement', async () => {
    const h = asGroups([]);
    const written: string[] = [];
    const open = vi.spyOn(window, 'open').mockReturnValue({ document: { write: (x: string) => written.push(x), close: () => undefined } } as unknown as Window);
    const me = { is_owner: false, rights: [], waiting: {}, group: { name: 'UWM' }, member: { id: 1, full_name: 'Juma Hamisi Mrema', member_number: 'UWM-0001', status: 'active' }, balances: {}, owing: [] };
    TestBed.inject(GroupsContext).me.set(me);
    const fixture = TestBed.createComponent(GMePage);
    fixture.detectChanges();
    h.http.match((r) => r.url === `${API}/me`).forEach((r) => r.flush({ data: me }));
    await new Promise((r) => setTimeout(r, 0));
    await settle(fixture);
    h.http.match((r) => r.url === `${API}/me/transactions`).forEach((r) => r.flush({ data: { transactions: [
      { id: 463, receipt_number: 'RC-000463', status: 'verified', category: 'savings', direction: 'in', amount: 90000, paid_on: '2026-11-11', verified_at: '2026-11-11 10:00:00' },
      { id: 470, receipt_number: null, status: 'pending', category: 'savings', direction: 'in', amount: 5000, paid_on: '2026-11-30' },
    ] } }));
    h.http.match((r) => r.url === `${API}/me/loans`).forEach((r) => r.flush({ data: { loans: [{ id: 3, reference: 'LN-3', purpose: 'Mtaji', status: 'active', state: 'repaid', amount_approved: 100000 }], guarantees: [] } }));
    await new Promise((r) => setTimeout(r, 0));
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    // the cards: no name card (the name is at the top already); the account number and its balance come first
    const tiles = byTestId(el, 'g-me-tiles')!;
    expect(text(tiles)).not.toContain('Name');
    expect(text(byTestId(el, 'g-me-number')!)).toContain('Account number');
    expect(text(byTestId(el, 'g-me-number')!)).toContain('UWM-0001');
    expect(text(byTestId(el, 'g-me-account')!)).toContain('Account balance');

    (byTestId(el, 'g-me-tab-receipts') as HTMLButtonElement).click();
    await settle(fixture);
    const list = byTestId(el, 'g-me-receipts')!;
    expect(text(list)).toContain('RC-000463');
    expect(text(list)).not.toContain('5,000'); // a payment still waiting has no receipt
    expect(byTestId(el, 'g-me-rc-loan-3')).not.toBeNull(); // the paid-off loan has its receipt here

    (byTestId(el, 'g-me-rc-print-463') as HTMLButtonElement).click();
    await settle(fixture);
    h.http.expectOne(`${API}/receipts/463`).flush({ data: { receipt: { group: 'UWM', verify_url: 'https://x.test/r/1',
      transaction: { member_name: 'Juma Hamisi Mrema', category: 'savings', amount: 90000, method: 'mixx', external_ref: 'JMBV9', paid_on: '2026-11-11', receipt_number: 'RC-000463', note: 'Akiba ya mwezi' },
      after: { category: 'savings', total_of_kind: 1577591 } } } });
    await new Promise((r) => setTimeout(r, 0));
    await settle(fixture);
    const html = written.join('');
    expect(html).toContain('Your savings'); // what it was for
    expect(html).toContain('Akiba ya mwezi'); // the note
    expect(html).toContain('1,577,591'); // savings right after this payment

    (byTestId(el, 'g-me-tab-statement') as HTMLButtonElement).click();
    await settle(fixture);
    h.http.expectOne(`${API}/me/statement`).flush({ data: { account: 1777591, owing_total: 0, period: { in: 1777591, out: 0 }, member: me.member,
      lines: [{ id: 463, date: '2026-11-11', category: 'savings', direction: 'in', amount: 90000, receipt_number: 'RC-000463', account_after: 1777591 }] } });
    await new Promise((r) => setTimeout(r, 0));
    await settle(fixture);
    expect(text(byTestId(el, 'g-me-statement')!)).toContain('1,777,591');
    open.mockRestore();
    h.http.match(() => true).forEach((r) => r.flush({ data: {} }));
  });
});


describe("Groups: the chair's suggestions (Shirima, 2026-12)", () => {
  afterEach(() => groupRights.set(new Set()));

  async function openContributions() {
    const h = asGroups(ALL);
    const fixture = TestBed.createComponent(GContributionsPage);
    fixture.detectChanges();
    h.http.expectOne(`${API}/contribution-types`).flush({ data: { types: [
      { id: 18, name: 'SHEREHE', amount: 10000, frequency: 'event', active: true, calls: 0 },
      { id: 16, name: 'JAMII', amount: 15000, frequency: 'monthly', due_day: 5, active: true, calls: 1 },
    ] } });
    h.http.expectOne((r) => r.url === `${API}/obligations`).flush({ data: { obligations: [] }, meta: { pagination: { page: 1, total: 0, has_more: false } } });
    await settle(fixture);
    return { h, fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('a new event contribution is called with it (due date and whom it is for), and a name already in use is stopped', async () => {
    const { h, fixture, el } = await openContributions();
    (byTestId(el, 'g-c-tab-types') as HTMLButtonElement).click();
    await settle(fixture);
    h.http.expectOne(`${API}/contribution-types`).flush({ data: { types: [
      { id: 18, name: 'SHEREHE', amount: 10000, frequency: 'event', active: true, calls: 0 },
      { id: 16, name: 'JAMII', amount: 15000, frequency: 'monthly', due_day: 5, active: true, calls: 1 },
    ] } });
    await settle(fixture);
    expect(text(byTestId(el, 'g-c-not-called-18')!)).toBe('Not called yet'); // created but never called: nobody owes it
    expect(byTestId(el, 'g-c-not-called-16')).toBeNull();

    const page = fixture.componentInstance as unknown as { openType(t: null): void; tf: Record<string, unknown>; saveType(): Promise<void> };
    page.openType(null);
    page.tf = { ...page.tf, name: 'sherehe', amount: '10000', frequency: 'event' };
    await page.saveType();
    expect(toasts().join(' ')).toContain('already exists');
    h.http.expectNone(`${API}/contribution-types`);

    page.tf = { ...page.tf, name: 'Harusi', amount: '20,000', frequency: 'event', call_now: true, call_due_date: '2026-12-20', call_label: '' };
    await page.saveType();
    h.http.expectNone(`${API}/contribution-types`); // what it is for is missing

    page.tf = { ...page.tf, call_label: 'Harusi ya Juma' };
    const saving = page.saveType();
    const post = h.http.expectOne((r) => r.method === 'POST' && r.url === `${API}/contribution-types`);
    expect(post.request.body).toEqual(expect.objectContaining({ name: 'Harusi', amount: 20000, frequency: 'event', call_now: true, call_due_date: '2026-12-20', call_label: 'Harusi ya Juma' }));
    post.flush({ data: { type: { id: 26 }, created: 22 } });
    await settle(fixture);
    expect(toasts().join(' ')).toContain('22 members now owe it.');
    for (let i = 0; i < 3; i++) {
      h.http.match(() => true).forEach((r) => r.flush({ data: { types: [], obligations: [] }, meta: { pagination: { page: 1, total: 0, has_more: false } } }));
      await settle(fixture);
    }
    await saving;
  });

  it('the Debts tab lists each member with unpaid contributions and loans, most first, with the totals', async () => {
    const { h, fixture, el } = await openContributions();
    (byTestId(el, 'g-c-tab-debts') as HTMLButtonElement).click();
    await settle(fixture);
    h.http.expectOne(`${API}/debts`).flush({ data: {
      debts: [
        { member_id: 3, member_name: 'Juma Ali', member_number: 'MEG-0003', contributions: 10000, contributions_count: 1, overdue_count: 1, loans: 50000, total: 60000 },
        { member_id: 2, member_name: 'Asha Juma', member_number: 'MEG-0002', contributions: 25000, contributions_count: 2, overdue_count: 0, loans: 0, total: 25000 },
      ],
      totals: { contributions: 35000, loans: 50000, total: 85000, members: 2 },
    } });
    await settle(fixture);
    const table = byTestId(el, 'g-c-debts')!;
    expect(table.querySelector('table.grid-table')).not.toBeNull();
    const rows = Array.from(table.querySelectorAll('tbody tr')).map((r) => text(r as HTMLElement));
    expect(rows[0]).toContain('Juma Ali');
    expect(rows[0]).toContain('60,000');
    expect(text(table.querySelector('tfoot') as HTMLElement)).toContain('85,000');
    expect(text(byTestId(el, 'g-c-debts-total')!)).toContain('85,000');
  });

  it('Settings > Year close lists the years and closes one after a yes', async () => {
    const h = asGroups(ALL);
    const fixture = TestBed.createComponent(GSettingsPage);
    fixture.detectChanges();
    h.http.match(() => true).forEach((r) => r.flush({ data: { settings: {}, keys: {} } }));
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    (byTestId(el, 'g-s-tab-years') as HTMLButtonElement).click();
    await settle(fixture);
    const years = [
      { year: 2026, status: 'open', can_close: true, can_reopen: false, blocked_by: null, summary: null },
      { year: 2025, status: 'closed', can_close: false, can_reopen: true, closed_at: '2026-01-10 10:00:00', note: 'AGM', summary: { cash_start: 0, money_in: 900000, money_out: 100000, cash_end: 800000, savings_total: 600000, owing_contributions: 30000, owing_loans: 70000, members: [] } },
    ];
    h.http.expectOne(`${API}/years`).flush({ data: { years } });
    await settle(fixture);
    expect(text(byTestId(el, 'g-y-status-2025')!)).toBe('Closed');
    expect(text(byTestId(el, 'g-y-status-2026')!)).toBe('Open');
    expect(text(byTestId(el, 'g-s-years')!)).toContain('800,000');

    (el.querySelector('[data-testid="g-y-menu-2026"]') as HTMLButtonElement).click();
    await settle(fixture);
    (byTestId(el, 'g-y-close-2026') as HTMLButtonElement).click();
    await settle(fixture);
    const close = h.http.expectOne(`${API}/years/2026/close`);
    expect(close.request.method).toBe('POST');
    close.flush({ data: { summary: {}, years } });
    await settle(fixture);
    h.http.match(() => true).forEach((r) => r.flush({ data: { years } }));
  });
});

describe('Groups: the business owner puts mistakes right (edit and delete, after a yes)', () => {
  afterEach(() => groupRights.set(new Set()));

  const tx = { id: 9, member_id: 3, member_name: 'Asha Juma', category: 'contribution', direction: 'in', amount: 5000, method: 'cash', paid_on: '2026-12-01', status: 'verified', receipt_number: 'RC-9' };

  async function openPayments(owner = true, rights: string[] = ALL, memberId?: number) {
    const h = asGroups(rights);
    if (!owner) TestBed.inject(GroupsContext).me.set({ is_owner: false, rights, waiting: {}, member: memberId ? { id: memberId } : null });
    const fixture = TestBed.createComponent(GPaymentsPage);
    fixture.detectChanges();
    h.http.expectOne((r) => r.url === `${API}/transactions`).flush({ data: { transactions: [tx] }, meta: { pagination: { page: 1, total: 1, has_more: false } } });
    h.http.match(() => true).forEach((r) => r.flush({ data: {} }));
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    (el.querySelector('[data-testid="g-p-menu-9"]') as HTMLButtonElement).click();
    await settle(fixture);
    return { h, fixture, el };
  }

  it('a leader sees Edit and Delete only with "correct records" (Roles & permissions), never on their own payment', async () => {
    const { el } = await openPayments(false);
    expect(byTestId(el, 'g-p-edit-9')).toBeNull();
    expect(byTestId(el, 'g-p-delete-9')).toBeNull();
  });

  it("the chair (correct_records with the office) sees Edit and Delete on a member's payment", async () => {
    const { el } = await openPayments(false, [...ALL, 'correct_records'], 1);
    expect(byTestId(el, 'g-p-edit-9')).not.toBeNull();
    expect(byTestId(el, 'g-p-delete-9')).not.toBeNull();
  });

  it('but not on their own payment', async () => {
    const { el } = await openPayments(false, [...ALL, 'correct_records'], 3);
    expect(byTestId(el, 'g-p-edit-9')).toBeNull();
  });

  it('a payment is changed: checked first, asked yes/no, then sent', async () => {
    const { h, fixture, el } = await openPayments();
    (byTestId(el, 'g-p-edit-9') as HTMLButtonElement).click();
    await settle(fixture);
    type(el, '[data-testid="g-fx-amount"]', '0');
    await settle(fixture);
    (byTestId(el, 'g-fx-save') as HTMLButtonElement).click();
    await settle(fixture);
    expect(toasts().join(' ')).toContain('valid amount');
    h.http.expectNone(`${API}/transactions/9`);

    // said no: nothing is sent
    h.confirmAnswer.value = false;
    type(el, '[data-testid="g-fx-amount"]', '8,000');
    await settle(fixture);
    (byTestId(el, 'g-fx-save') as HTMLButtonElement).click();
    await settle(fixture);
    h.http.expectNone(`${API}/transactions/9`);

    h.confirmAnswer.value = true;
    (byTestId(el, 'g-fx-save') as HTMLButtonElement).click();
    await settle(fixture);
    const put = h.http.expectOne((r) => r.method === 'PUT' && r.url === `${API}/transactions/9`);
    expect(put.request.body).toEqual({ amount: 8000, paid_on: '2026-12-01', method: 'cash', external_ref: null, note: null });
    put.flush({ data: { transaction: { ...tx, amount: 8000 } } });
    await settle(fixture);
    expect(toasts().join(' ')).toContain('Payment changed.');
    h.http.match(() => true).forEach((r) => r.flush({ data: { transactions: [] }, meta: { pagination: { page: 1, total: 0, has_more: false } } }));
  });

  it('a payment is deleted with the reason written in the yes/no card', async () => {
    const { h, fixture, el } = await openPayments();
    const confirm = TestBed.inject(ConfirmService) as unknown as { askText: () => Promise<string | null> };
    confirm.askText = async () => null; // cancelled
    (byTestId(el, 'g-p-delete-9') as HTMLButtonElement).click();
    await settle(fixture);
    h.http.expectNone(`${API}/transactions/9`);

    (el.querySelector('[data-testid="g-p-menu-9"]') as HTMLButtonElement).click();
    await settle(fixture);
    confirm.askText = async () => 'Nilikosea';
    (byTestId(el, 'g-p-delete-9') as HTMLButtonElement).click();
    await settle(fixture);
    const del = h.http.expectOne((r) => r.method === 'DELETE' && r.url === `${API}/transactions/9`);
    expect(del.request.body).toEqual({ reason: 'Nilikosea' });
    del.flush({ data: { deleted: [9] } });
    await settle(fixture);
    expect(toasts().join(' ')).toContain('Deleted.');
    h.http.match(() => true).forEach((r) => r.flush({ data: { transactions: [] }, meta: { pagination: { page: 1, total: 0, has_more: false } } }));
  });

  it('a contribution made by mistake is deleted after a yes, and one member\'s charge is changed', async () => {
    const h = asGroups(ALL);
    const fixture = TestBed.createComponent(GContributionsPage);
    fixture.detectChanges();
    h.http.expectOne(`${API}/contribution-types`).flush({ data: { types: [{ id: 18, name: 'SHEREHE YA SHANI KIUSI', amount: 10000, frequency: 'event', active: true, calls: 0 }] } });
    h.http.expectOne((r) => r.url === `${API}/obligations`).flush({ data: { obligations: [
      { id: 40, member_name: 'Juma Ali', type_name: 'HARUSI', label: 'Harusi ya Juma', amount_due: 20000, paid: 5000, remaining: 15000, due_date: '2026-12-20', state: 'due' },
    ] }, meta: { pagination: { page: 1, total: 1, has_more: false } } });
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;

    (el.querySelector('[data-testid="g-c-menu-40"]') as HTMLButtonElement).click();
    await settle(fixture);
    (byTestId(el, 'g-c-fix-40') as HTMLButtonElement).click();
    await settle(fixture);
    type(el, '[data-testid="g-cf-amount"]', '4000'); // below what is paid
    await settle(fixture);
    (byTestId(el, 'g-cf-save') as HTMLButtonElement).click();
    await settle(fixture);
    expect(toasts().join(' ')).toContain('less than what is paid');
    h.http.expectNone(`${API}/obligations/40`);
    type(el, '[data-testid="g-cf-amount"]', '15,000');
    await settle(fixture);
    (byTestId(el, 'g-cf-save') as HTMLButtonElement).click();
    await settle(fixture);
    const put = h.http.expectOne((r) => r.method === 'PUT' && r.url === `${API}/obligations/40`);
    expect(put.request.body).toEqual({ amount_due: 15000, due_date: '2026-12-20', label: 'Harusi ya Juma' });
    put.flush({ data: {} });
    await settle(fixture);
    h.http.match(() => true).forEach((r) => r.flush({ data: { obligations: [], types: [] }, meta: { pagination: { page: 1, total: 0, has_more: false } } }));
    await settle(fixture);

    (byTestId(el, 'g-c-tab-types') as HTMLButtonElement).click();
    await settle(fixture);
    h.http.match(() => true).forEach((r) => r.flush({ data: { types: [{ id: 18, name: 'SHEREHE YA SHANI KIUSI', amount: 10000, frequency: 'event', active: true, calls: 0 }] } }));
    await settle(fixture);
    (el.querySelector('[data-testid="g-c-type-menu-18"]') as HTMLButtonElement).click();
    await settle(fixture);
    (byTestId(el, 'g-c-type-delete-18') as HTMLButtonElement).click();
    await settle(fixture);
    const del = h.http.expectOne((r) => r.method === 'DELETE' && r.url === `${API}/contribution-types/18`);
    del.flush({ data: { charges_deleted: 0 } });
    await settle(fixture);
    expect(toasts().join(' ')).toContain('Deleted.');
    h.http.match(() => true).forEach((r) => r.flush({ data: { types: [] } }));
  });
});

describe('Groups: page numbers on Payments and Contributions, and a list in the member field', () => {
  afterEach(() => groupRights.set(new Set()));

  it('Payments shows 1–10 of 23 with the page numbers; a number, Next and the rows per page ask the server for that page', async () => {
    const h = asGroups(ALL);
    const fixture = TestBed.createComponent(GPaymentsPage);
    fixture.detectChanges();
    const rows = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ id: from + i, member_name: 'M' + (from + i), category: 'savings', direction: 'in', amount: 1000, method: 'cash', paid_on: '2026-12-01', status: 'pending' }));
    const first = h.http.expectOne((r) => r.url === `${API}/transactions`);
    expect(first.request.params.get('per_page')).toBe('10');
    first.flush({ data: { transactions: rows(1, 10) }, meta: { pagination: { page: 1, total: 23, has_more: true } } });
    h.http.match(() => true).forEach((r) => r.flush({ data: {} }));
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    expect(text(byTestId(el, 'g-p-pager-range')!)).toBe('1–10 of 23');
    expect(byTestId(el, 'g-p-pager-1')).not.toBeNull();
    expect(byTestId(el, 'g-p-pager-3')).not.toBeNull();
    expect(byTestId(el, 'g-p-pager-4')).toBeNull();

    (byTestId(el, 'g-p-pager-3') as HTMLButtonElement).click();
    const third = h.http.expectOne((r) => r.url === `${API}/transactions`);
    expect(third.request.params.get('page')).toBe('3');
    third.flush({ data: { transactions: rows(21, 3) }, meta: { pagination: { page: 3, total: 23, has_more: false } } });
    await settle(fixture);
    expect(text(byTestId(el, 'g-p-pager-range')!)).toBe('21–23 of 23');
    expect(text(el.querySelector('tbody tr td.no-col') as HTMLElement)).toBe('21'); // the row number goes on from the pages before
    expect((byTestId(el, 'g-p-pager-next') as HTMLButtonElement).disabled).toBe(true);

    const size = byTestId(el, 'g-p-pager-size') as HTMLSelectElement;
    size.value = '25';
    size.dispatchEvent(new Event('change'));
    const all = h.http.expectOne((r) => r.url === `${API}/transactions`);
    expect(all.request.params.get('per_page')).toBe('25');
    expect(all.request.params.get('page')).toBe('1');
    all.flush({ data: { transactions: rows(1, 23) }, meta: { pagination: { page: 1, total: 23, has_more: false } } });
    await settle(fixture);
    expect(text(byTestId(el, 'g-p-pager-range')!)).toBe('1–23 of 23');
  });

  it('Contributions pages what is owed by the server, and the kinds on the screen', async () => {
    const h = asGroups(ALL);
    const fixture = TestBed.createComponent(GContributionsPage);
    fixture.detectChanges();
    const types = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, name: 'KIND ' + (i + 1), amount: 1000, frequency: 'monthly', active: true, calls: 1 }));
    h.http.expectOne(`${API}/contribution-types`).flush({ data: { types } });
    const owing = h.http.expectOne((r) => r.url === `${API}/obligations`);
    expect(owing.request.params.get('per_page')).toBe('10');
    owing.flush({ data: { obligations: [] }, meta: { pagination: { page: 1, total: 49, has_more: true } } });
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    expect(text(byTestId(el, 'g-c-pager-range')!)).toBe('1–10 of 49');
    expect(byTestId(el, 'g-c-pager-5')).not.toBeNull();

    (byTestId(el, 'g-c-tab-types') as HTMLButtonElement).click();
    await settle(fixture);
    h.http.match(() => true).forEach((r) => r.flush({ data: { types } }));
    await settle(fixture);
    expect(byTestId(el, 'g-c-types')!.querySelectorAll('tbody tr').length).toBe(10);
    expect(text(byTestId(el, 'g-c-pager-types-range')!)).toBe('1–10 of 12');
    (byTestId(el, 'g-c-pager-types-2') as HTMLButtonElement).click();
    await settle(fixture);
    expect(byTestId(el, 'g-c-types')!.querySelectorAll('tbody tr').length).toBe(2);
    expect(text(byTestId(el, 'g-c-types')!)).toContain('KIND 12');
  });

  it('the member field opens a list with its arrow (typing still searches), and a pick fills it', async () => {
    const h = asGroups(ALL);
    const fixture = TestBed.createComponent(MemberPick);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    (byTestId(el, 'g-pick-list') as HTMLButtonElement).click();
    const list = h.http.expectOne((r) => r.url === `${API}/members`);
    expect(list.request.params.get('per_page')).toBe('100');
    expect(list.request.params.get('status')).toBe('active');
    list.flush({ data: { members: [
      { id: 1, full_name: 'Amina Rashid', member_number: 'UWM-0015', phone: '0711' },
      { id: 2, full_name: 'Rajabu Mohamed', member_number: 'UWM-0018', phone: '0712' },
    ] }, meta: { pagination: { page: 1, total: 120, has_more: true } } });
    await settle(fixture);
    expect(byTestId(el, 'g-pick-1')).not.toBeNull();
    expect(text(el)).toContain('There are more');

    type(el, '[data-testid="g-pick-q"]', 'Raj');
    const narrowed = h.http.expectOne((r) => r.url === `${API}/members`);
    expect(narrowed.request.params.get('q')).toBe('Raj');
    narrowed.flush({ data: { members: [{ id: 2, full_name: 'Rajabu Mohamed', member_number: 'UWM-0018', phone: '0712' }] }, meta: { pagination: { page: 1, total: 1, has_more: false } } });
    await settle(fixture);
    let picked: unknown = null;
    fixture.componentInstance.picked$.subscribe((p) => (picked = p));
    (byTestId(el, 'g-pick-2') as HTMLButtonElement).click();
    await settle(fixture);
    expect(picked).toEqual({ id: 2, name: 'Rajabu Mohamed', number: 'UWM-0018' });
    expect(text(byTestId(el, 'g-pick')!)).toContain('Rajabu Mohamed');
  });
});

describe('Groups: a date filter and page numbers on every list (all dates, or a day, week, month or year)', () => {
  afterEach(() => groupRights.set(new Set()));

  it('Payments asks the server for the period picked, and All dates takes it off', async () => {
    const h = asGroups(ALL);
    const fixture = TestBed.createComponent(GPaymentsPage);
    fixture.detectChanges();
    const first = h.http.expectOne((r) => r.url === `${API}/transactions`);
    expect(first.request.params.get('from')).toBeNull(); // the page opens on all dates
    first.flush({ data: { transactions: [] }, meta: { pagination: { page: 1, total: 0, has_more: false } } });
    h.http.match(() => true).forEach((r) => r.flush({ data: {} }));
    await settle(fixture);
    const page = fixture.componentInstance as unknown as { onDates(p: { mode: string; date: string } | null): void };
    page.onDates({ mode: 'month', date: '2026-11-15' });
    const month = h.http.expectOne((r) => r.url === `${API}/transactions`);
    expect(month.request.params.get('from')).toBe('2026-11-01');
    expect(month.request.params.get('to')).toBe('2026-11-30');
    expect(month.request.params.get('page')).toBe('1');
    month.flush({ data: { transactions: [] }, meta: { pagination: { page: 1, total: 0, has_more: false } } });
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    (byTestId(el, 'g-p-dates-all') as HTMLButtonElement).click();
    const all = h.http.expectOne((r) => r.url === `${API}/transactions`);
    expect(all.request.params.get('from')).toBeNull();
    all.flush({ data: { transactions: [] }, meta: { pagination: { page: 1, total: 0, has_more: false } } });
  });

  it('Group spending (a list held on the screen) is narrowed by the dates and shown ten to a page', async () => {
    const h = asGroups(ALL);
    const fixture = TestBed.createComponent(GExpensesPage);
    fixture.detectChanges();
    const requests = Array.from({ length: 14 }, (_, i) => ({ id: i + 1, reference: 'EX-' + (i + 1), purpose: 'Item ' + (i + 1), payee: 'Duka', amount_requested: 1000, status: 'approved', created_at: i < 12 ? '2026-11-10 09:00:00' : '2026-10-05 09:00:00' }));
    h.http.match((r) => r.url === `${API}/expenses`).forEach((r) => r.flush({ data: { requests } }));
    h.http.match(() => true).forEach((r) => r.flush({ data: {} }));
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('tbody tr').length).toBe(10);
    expect(text(byTestId(el, 'g-e-pager-range')!)).toBe('1–10 of 14');
    (byTestId(el, 'g-e-pager-2') as HTMLButtonElement).click();
    await settle(fixture);
    expect(el.querySelectorAll('tbody tr').length).toBe(4);
    expect(text(el.querySelector('tbody tr td.no-col') as HTMLElement)).toBe('11');

    (fixture.componentInstance as unknown as { onDates(p: { mode: string; date: string }): void }).onDates({ mode: 'month', date: '2026-10-20' });
    await settle(fixture);
    expect(text(byTestId(el, 'g-e-pager-range')!)).toBe('1–2 of 2'); // October only, back on page 1
  });
});

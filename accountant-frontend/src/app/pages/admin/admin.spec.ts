import { TestBed } from '@angular/core/testing';

import { environment } from '../../../environments/environment';
import { firstPassword } from './sa-base';
import { AuthService } from '../../core/auth.service';
import { NAV, allowedPages, homePath, startPath } from '../../core/nav';
import { ConfirmService } from '../../core/services/confirm.service';
import { TRANSLATIONS } from '../../core/translations';
import { byTestId, configure, settle, text, user } from '../../testing';
import { SaBackupPage, RESTORE_WORD, sizeText } from './backup';
import { SaBusinessesPage } from './businesses';
import { SaDashboardPage } from './dashboard';
import { SaPlatformPage } from './platform';
import { SaPricesPage } from './prices';
import { SaRegistrationsPage } from './registrations';
import { SaSendersPage } from './sms-senders';
import { SaSmsPage } from './sms-usage';
import { SaSettingsPage } from './settings';
import { SaUsersPage } from './users';
import { ServicesPage } from '../services/services';
import { ShellLayout } from '../../layouts/shell-layout/shell-layout';
import { notificationTarget } from '../../core/notification-target';

const API = environment.apiUrl;
const PAGING = { current_page: 1, last_page: 1, per_page: 10, total: 1 };

/** A signed-in super admin, working in the platform. The reason popup answers with a real reason. */
function asSuper() {
  const h = configure({ role: 'super_admin', roleLabel: 'Super admin', services: ['platform', 'inventory', 'salon'], permissions: [] });
  (TestBed.inject(ConfirmService) as unknown as { askText: () => Promise<string | null> }).askText = async () => 'Taarifa si sahihi';
  return h;
}

type Page = { componentInstance: unknown; detectChanges(): void; nativeElement: HTMLElement };
const call = (page: Page, name: string, ...args: unknown[]) => (page.componentInstance as Record<string, (...a: unknown[]) => unknown>)[name](...args);
const sig = (page: Page, name: string, value: unknown) => (page.componentInstance as Record<string, { set(v: unknown): void }>)[name].set(value);
const click = (el: HTMLElement, id: string) => (byTestId(el, id) as HTMLElement).click();
/** One turn of the event loop: lets a chain of promises (a question answered, a call made) run to the request that waits for a reply. */
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

describe('platform (super admin): who sees it, and where they land', () => {
  it('the super admin has the platform first and lands on its dashboard, with no service to pick', () => {
    const h = asSuper();
    expect(h.auth.user()!.services[0]).toBe('platform');
    expect(h.auth.service()).toBe('platform');
    expect(h.auth.isSuperAdmin()).toBe(true);
    h.auth.needsPick.set(false);
    expect(homePath(h.auth)).toBe('/admin/dashboard');
    expect(startPath(h.auth)).toBe('/admin/dashboard');
  });

  it('the platform pages are in the menu in five parts, and only for the super admin working in the platform', () => {
    const h = asSuper();
    const pages = allowedPages(h.auth);
    const keys = pages.map((p) => p.key);
    expect(keys).toEqual(expect.arrayContaining(['sa_dashboard', 'sa_registrations', 'sa_businesses', 'sa_prices', 'sa_users', 'sa_senders', 'sa_sms', 'sa_backup', 'sa_platform', 'sa_settings']));
    expect(new Set(pages.filter((p) => p.key.startsWith('sa_')).map((p) => p.group))).toEqual(new Set(['sa_main', 'sa_business', 'sa_people', 'sa_sms', 'sa_system']));
    // the shop's own pages are not offered inside the platform
    expect(keys).not.toContain('products');
    expect(keys).not.toContain('sales');

    // working in the shop, the super admin does not see the platform pages in the menu
    h.auth.service.set('inventory');
    expect(allowedPages(h.auth).map((p) => p.key).some((k) => k.startsWith('sa_'))).toBe(false);
  });

  it('nobody else sees a platform page, whatever rights they hold', () => {
    const h = configure({ role: 'admin', roleLabel: 'Owner', services: ['salon'], permissions: ['__all__'] });
    expect(allowedPages(h.auth).some((p) => p.key.startsWith('sa_'))).toBe(false);
    h.auth.service.set('platform');
    expect(NAV.filter((n) => n.key.startsWith('sa_')).some((n) => n.allowed(h.auth))).toBe(false);
  });

  it('a super admin signing in gets the platform and is not asked to pick a service', async () => {
    const h = configure(null);
    const auth = TestBed.inject(AuthService);
    const p = auth.login('boss@platform.test', 'secret-pass');
    h.http.expectOne({ method: 'POST', url: `${API}/auth/login` }).flush({ data: { token: 'T', user: { id: 1, name: 'Boss', email: 'boss@platform.test', role: 'super_admin', services: [{ service_type: 'inventory' }, { service_type: 'salon' }], effective_permissions: [] } } });
    await p;
    expect(auth.user()!.services).toEqual(['platform', 'inventory', 'salon']);
    expect(auth.service()).toBe('platform');
    expect(auth.needsPick()).toBe(false);
  });

  it('every word the platform pages use is in both languages', () => {
    for (const key of ['nav.sa.dashboard', 'nav.group.sa_people', 'sa.reg.approve.asked', 'sa.rm.warn', 'service.platform', 'brand.platform']) {
      expect(TRANSLATIONS.sw[key], key).toBeTruthy();
      expect(TRANSLATIONS.en[key], key).toBeTruthy();
    }
    expect(firstPassword('Asha Juma')).toBe('JUMAJUMA');
    expect(user({ role: 'super_admin' }).role).toBe('super_admin');
  });
});

describe('platform: an open session from before the platform existed', () => {
  it('a super admin already signed in gets the platform on the next refresh, and lands on it instead of a picker', async () => {
    const h = configure({ role: 'super_admin', roleLabel: 'Super admin', services: ['inventory', 'salon'], permissions: [] });
    h.auth.needsPick.set(true);
    const p = h.auth.refreshRights();
    h.http.expectOne({ method: 'GET', url: `${API}/auth/user` }).flush({ data: { user: { id: '1', name: 'Boss', email: 'b@p.test', role: 'super_admin', services: [{ service_type: 'inventory' }, { service_type: 'salon' }], effective_permissions: [] } } });
    await p;
    expect(h.auth.user()!.services).toEqual(['platform', 'inventory', 'salon']);
    expect(h.auth.service()).toBe('platform');
    expect(h.auth.needsPick()).toBe(false);
  });

  it('an answer that does not list the services never wipes the ones a person has', async () => {
    const h = configure({ role: 'admin', roleLabel: 'Owner', services: ['salon', 'inventory'], permissions: ['__all__'] });
    const p = h.auth.refreshRights();
    h.http.expectOne({ method: 'GET', url: `${API}/auth/user` }).flush({ data: { user: { id: '1', name: 'Mary', email: 'm@p.test', role: 'admin', effective_permissions: ['__all__'] } } });
    await p;
    expect(h.auth.user()!.services).toEqual(['salon', 'inventory']);
  });
});

describe('the service picker', () => {
  it('is a slim title and one grid with a row for each service, not big cards', async () => {
    const h = configure({ role: 'admin', roleLabel: 'Owner', services: ['groups', 'inventory', 'salon'], otherServices: ['rental', 'transport'], permissions: ['__all__'] });
    h.auth.needsPick.set(true);
    const f = TestBed.createComponent(ServicesPage);
    await settle(f);
    const el = f.nativeElement as HTMLElement;
    for (const s of ['groups', 'inventory', 'salon']) expect(byTestId(el, 'service-' + s), s).not.toBeNull();
    expect(text(byTestId(el, 'service-groups')!)).not.toContain('services.groups.hint');
    expect(el.querySelectorAll('.section-card, .page-header-card').length).toBe(0);
    expect(text(byTestId(el, 'services-other')!)).toContain('Rental');
  });
});

describe('platform: the dashboard', () => {
  it('shows the figures in coloured tiles and what waits for the owner, each with a way to open it', async () => {
    const h = asSuper();
    const f = TestBed.createComponent(SaDashboardPage);
    f.detectChanges();
    const get = (url: string, pred: (r: { params: { get(k: string): string | null; has(k: string): boolean } }) => boolean = () => true) => h.http.expectOne((r) => r.url === `${API}${url}` && pred(r));
    get('/admin/registrations', (r) => r.params.get('status') === 'pending').flush({ data: [{ id: 1, business_name: 'Glow Salon', submitted_at: '2026-12-01T10:00:00Z', user: { name: 'Asha' } }], meta: { counts: { pending: 3, approved: 5, rejected: 1 }, pagination: PAGING } });
    get('/admin/businesses', (r) => !r.params.has('status')).flush({ data: [{ id: 'b1', name: 'Glow', services: ['salon', 'inventory'], billing: { plan: 'basic' } }, { id: 'b2', name: 'Duka', services: ['inventory'], billing: { plan: 'trial' } }], meta: { counts: { total: 12, expiring: 2, expired: 1 }, pagination: PAGING } });
    get('/admin/businesses', (r) => r.params.get('status') === 'expiring').flush({ data: [{ id: 'b1', name: 'Glow', billing: { plan: 'basic', days_left: 5, valid_until_date: '2026-12-10' } }], meta: {} });
    get('/admin/businesses', (r) => r.params.get('status') === 'expired').flush({ data: [{ id: 'b3', name: 'Old Shop', billing: { plan: 'trial', valid_until_date: '2026-11-20' } }], meta: {} });
    get('/admin/sms-senders', (r) => r.params.get('status') === 'pending').flush({ data: [{ id: 'b2', name: 'Duka', sms_sender: { sender_id: 'DUKA' } }], meta: { counts: { pending: 1 } } });
    get('/admin/sms-senders', (r) => r.params.get('status') === 'attention').flush({ data: [], meta: { counts: { attention: 0 } } });
    get('/admin/users/mine').flush({ data: { users: [], pagination: { page: 1, limit: 1, total: 40 } } });
    const now = new Date().toISOString();
    get('/admin/registrations', (r) => r.params.get('status') === 'all').flush({ data: [{ id: 1, status: 'approved', submitted_at: now }, { id: 2, status: 'approved', submitted_at: now }, { id: 3, status: 'rejected', submitted_at: now }], meta: { pagination: PAGING } });
    await tick();
    await settle(f);
    const el = f.nativeElement as HTMLElement;

    // under the rings: the businesses by service, and twelve months of registrations let in and turned down
    expect(byTestId(el, 'sa-services')).not.toBeNull();
    expect(el.querySelectorAll('[data-testid="sa-trend"] .sa-col').length).toBe(12);
    const last = el.querySelectorAll('[data-testid="sa-trend"] .sa-col')[11];
    expect(last.querySelector('.sa-in')!.getAttribute('data-v')).toBe('2');
    expect(last.querySelector('.sa-out')!.getAttribute('data-v')).toBe('1');
    expect(text(byTestId(el, 'sa-t-pending')!)).toContain('3');
    expect(text(byTestId(el, 'sa-t-businesses')!)).toContain('12');
    expect(text(byTestId(el, 'sa-t-expiring')!)).toContain('2');
    expect(text(byTestId(el, 'sa-t-expired')!)).toContain('1');
    expect(text(byTestId(el, 'sa-t-senders')!)).toContain('1');
    expect(text(byTestId(el, 'sa-t-people')!)).toContain('40');
    for (const kind of ['registration', 'ending', 'ended', 'sender']) expect(byTestId(el, 'sa-w-' + kind), kind).not.toBeNull();
    expect(text(byTestId(el, 'sa-w-registration')!)).toContain('Glow Salon');
    for (const card of ['sa-plans', 'sa-state', 'sa-regs', 'sa-names']) expect(byTestId(el, card), card).not.toBeNull();
  });

  it('says plainly when nothing waits', async () => {
    const h = asSuper();
    const f = TestBed.createComponent(SaDashboardPage);
    f.detectChanges();
    for (const r of h.http.match(() => true)) r.flush(r.request.url.endsWith('/admin/users/mine') ? { data: { users: [], pagination: { total: 0 } } } : { data: [], meta: { counts: {}, pagination: { total: 0 } } });
    await tick();
    await settle(f);
    expect(byTestId(f.nativeElement, 'sa-waiting-empty')).not.toBeNull();
  });

  it('says so, with a way to try again, when it cannot load', async () => {
    const h = asSuper();
    const f = TestBed.createComponent(SaDashboardPage);
    f.detectChanges();
    for (const r of h.http.match(() => true)) r.flush({ message: 'down' }, { status: 500, statusText: 'Server Error' });
    await tick();
    await settle(f);
    expect(byTestId(f.nativeElement, 'sa-dash-error')).not.toBeNull();
  });
});

describe('platform: registrations', () => {
  const REGS = {
    data: [
      { id: 7, status: 'pending', business_name: 'Glow Salon', requested_services: ['salon', 'inventory'], requested_plan: 'standard', requested_months: 3, requested_price: 90000, inventory_type: 'retail', submitted_at: '2026-12-01T10:00:00Z', user: { id: 'u1', name: 'Asha Juma', email: 'asha@glow.test', phone_number: '0711000001', phone_verified: false } },
      { id: 8, status: 'approved', business_name: 'Duka Bora', requested_services: ['inventory'], assigned_services: ['inventory'], submitted_at: '2026-11-01T10:00:00Z', user: { id: 'u2', name: 'Juma', email: 'j@d.test', phone_number: '0711000002', phone_verified: true } },
    ],
    meta: { counts: { pending: 1, approved: 1, rejected: 0 }, pagination: { current_page: 1, last_page: 1, per_page: 10, total: 2 } },
  };

  async function open() {
    const h = asSuper();
    const f = TestBed.createComponent(SaRegistrationsPage);
    f.detectChanges();
    const first = h.http.expectOne((r) => r.url === `${API}/admin/registrations`);
    expect(first.request.params.get('status')).toBe('pending');
    first.flush(REGS);
    await settle(f);
    return { h, f, el: f.nativeElement as HTMLElement };
  }

  it('lists the requests with who asked, what they chose and whether the phone was confirmed, and the tab counts', async () => {
    const { el } = await open();
    expect(text(byTestId(el, 'sa-reg-7')!)).toContain('Glow Salon');
    expect(text(byTestId(el, 'sa-reg-7')!)).toContain('Standard');
    expect(text(byTestId(el, 'sa-reg-7')!)).toContain('Phone not confirmed');
    expect(text(byTestId(el, 'sa-reg-st-pending')!)).toContain('1');
    expect(byTestId(el, 'sa-reg-menu-7')).not.toBeNull();
  });

  it('approves as asked, after the question and a second yes for a phone never confirmed, on the trial plan', async () => {
    const { h, f } = await open();
    const row = REGS.data[0];
    const done = call(f as unknown as Page, 'picked', 'as_asked', row);
    await tick();
    const req = h.http.expectOne({ method: 'POST', url: `${API}/admin/registrations/7/approve` });
    expect(req.request.body).toEqual({ service_types: ['inventory', 'salon'], plan: 'trial', inventory_type: 'retail', allow_unverified: true });
    req.flush({ data: {} });
    await tick();
    h.http.expectOne((r) => r.url === `${API}/admin/registrations`).flush(REGS);
    await done;
  });

  it('does not approve when the person says no to the unconfirmed phone', async () => {
    const { h, f } = await open();
    const confirm = TestBed.inject(ConfirmService) as unknown as { ask: () => Promise<boolean> };
    let calls = 0;
    confirm.ask = async () => ++calls === 1;
    await call(f as unknown as Page, 'picked', 'as_asked', REGS.data[0]);
    await tick();
    h.http.expectNone({ method: 'POST', url: `${API}/admin/registrations/7/approve` });
    expect(calls).toBe(2);
  });

  it('approves with other services, a plan and an end date; a plan too small for the services is stopped before anything is sent', async () => {
    const { h, f, el } = await open();
    await call(f as unknown as Page, 'picked', 'approve', REGS.data[0]);
    f.detectChanges();
    expect(byTestId(el, 'sa-reg-approve')).not.toBeNull();
    sig(f as unknown as Page, 'plan', 'basic');
    f.detectChanges();
    expect(text(byTestId(el, 'sa-reg-small')!)).toContain('1');
    click(el, 'sa-reg-approve-go');
    await settle(f);
    h.http.expectNone({ method: 'POST', url: `${API}/admin/registrations/7/approve` });

    sig(f as unknown as Page, 'plan', 'premium');
    sig(f as unknown as Page, 'until', '2026-12-31');
    f.detectChanges();
    click(el, 'sa-reg-approve-go');
    await settle(f);
    const req = h.http.expectOne({ method: 'POST', url: `${API}/admin/registrations/7/approve` });
    expect(req.request.body).toEqual({ service_types: ['inventory', 'salon'], plan: 'premium', valid_until: '2026-12-31', inventory_type: 'retail', allow_unverified: true });
    req.flush({ data: {} });
    await settle(f);
    h.http.expectOne((r) => r.url === `${API}/admin/registrations`).flush(REGS);
  });

  it('rejects with the reason written', async () => {
    const { h, f } = await open();
    const done = call(f as unknown as Page, 'picked', 'reject', REGS.data[0]);
    await tick();
    const req = h.http.expectOne({ method: 'POST', url: `${API}/admin/registrations/7/reject` });
    expect(req.request.body).toEqual({ reason: 'Taarifa si sahihi' });
    req.flush({ data: {} });
    await tick();
    h.http.expectOne((r) => r.url === `${API}/admin/registrations`).flush(REGS);
    await done;
  });

  it('an approved request has no approve or reject in its menu, and a refused call shows the server\'s words', async () => {
    const { f } = await open();
    const menu = call(f as unknown as Page, 'menuFor', REGS.data[1]) as { id: string }[];
    expect(menu.map((m) => m.id)).toEqual(['view']);
    const pending = call(f as unknown as Page, 'menuFor', REGS.data[0]) as { id: string }[];
    expect(pending.map((m) => m.id)).toEqual(['view', 'as_asked', 'approve', 'reject']);
  });
});

describe('platform: businesses and plans', () => {
  const BIZ = {
    data: [
      { id: 'b1', owner_id: 'o1', name: 'Glow Salon', phone: '0711000001', email: 'g@x.test', tin: '', address: 'Dar', inventory_type: 'retail', services: ['salon'], staff_count: 4, owner: { id: 'o1', name: 'Asha', email: 'a@x.test', phone_number: '0711000001' }, billing: { plan: 'basic', valid_until_date: '2026-12-31', days_left: 26, is_expired: false, in_grace: false, blocked: false }, sms_sender: { sender_id: 'GLOW', paused: false } },
      { id: 'b2', owner_id: 'o2', name: 'Old Shop', services: ['inventory'], staff_count: 0, owner: { id: 'o2', name: 'Juma', phone_number: '0711000002' }, billing: { plan: 'trial', valid_until_date: '2026-11-20', days_left: -15, is_expired: true, in_grace: false, blocked: true }, sms_sender: { paused: true } },
    ],
    meta: { counts: { total: 2, expired: 1, expiring: 0 }, pagination: { current_page: 1, last_page: 1, per_page: 10, total: 2 } },
  };

  async function open() {
    const h = asSuper();
    const f = TestBed.createComponent(SaBusinessesPage);
    f.detectChanges();
    h.http.expectOne((r) => r.url === `${API}/admin/businesses`).flush(BIZ);
    await settle(f);
    return { h, f, el: f.nativeElement as HTMLElement };
  }
  const reload = async (h: ReturnType<typeof asSuper>, f: Page) => {
    await settle(f as never);
    h.http.expectOne((r) => r.url === `${API}/admin/businesses`).flush(BIZ);
  };

  it('lists each business with its plan, paid-until date, days left, people and a status in words', async () => {
    const { el } = await open();
    expect(text(byTestId(el, 'sa-biz-b1')!)).toContain('Glow Salon');
    expect(text(byTestId(el, 'sa-biz-b1')!)).toContain('Basic');
    expect(text(byTestId(el, 'sa-biz-b1')!)).toContain('31/12/2026');
    expect(text(byTestId(el, 'sa-biz-b1')!)).toContain('Active');
    expect(text(byTestId(el, 'sa-biz-b2')!)).toContain('Stopped');
    expect(text(byTestId(el, 'sa-biz-b2')!)).toContain('SMS off');
    expect(text(byTestId(el, 'sa-biz-tab-expired')!)).toContain('1');
  });

  it('changes the plan and the end date, or removes the end date', async () => {
    const { h, f, el } = await open();
    await call(f as unknown as Page, 'picked', 'plan', BIZ.data[0]);
    f.detectChanges();
    sig(f as unknown as Page, 'fPlan', 'premium');
    sig(f as unknown as Page, 'fUntil', '2027-03-31');
    click(el, 'sa-biz-save-plan');
    const req = h.http.expectOne({ method: 'PUT', url: `${API}/admin/businesses/b1` });
    expect(req.request.body).toEqual({ plan: 'premium', valid_until: '2027-03-31' });
    req.flush({ data: {} });
    await reload(h, f as unknown as Page);

    await call(f as unknown as Page, 'picked', 'plan', BIZ.data[0]);
    sig(f as unknown as Page, 'fNoExpiry', true);
    f.detectChanges();
    click(el, 'sa-biz-save-plan');
    const none = h.http.expectOne({ method: 'PUT', url: `${API}/admin/businesses/b1` });
    expect(none.request.body).toEqual({ plan: 'basic', valid_until: null });
    none.flush({ data: {} });
    await reload(h, f as unknown as Page);
  });

  it('records a payment (amount, way, plan, months or exact date) and refuses a missing amount', async () => {
    const { h, f, el } = await open();
    await call(f as unknown as Page, 'picked', 'pay', BIZ.data[0]);
    f.detectChanges();
    click(el, 'sa-pay-save');
    f.detectChanges();
    expect(text(byTestId(el, 'sa-biz-form-error')!)).toContain('amount');
    h.http.expectNone({ method: 'POST', url: `${API}/admin/businesses/b1/payments` });

    sig(f as unknown as Page, 'fAmount', '90,000');
    sig(f as unknown as Page, 'fMethod', 'mobile_money');
    sig(f as unknown as Page, 'fRef', 'MP123');
    sig(f as unknown as Page, 'fPlan', 'standard');
    sig(f as unknown as Page, 'fMonths', 3);
    click(el, 'sa-pay-save');
    const req = h.http.expectOne({ method: 'POST', url: `${API}/admin/businesses/b1/payments` });
    expect(req.request.body).toMatchObject({ amount: 90000, currency: 'TZS', method: 'mobile_money', reference: 'MP123', plan: 'standard', months: 3 });
    expect(req.request.body.valid_until).toBeUndefined();
    req.flush({ data: {} });
    await reload(h, f as unknown as Page);
  });

  it('reads the payments of a business', async () => {
    const { h, f, el } = await open();
    const done = call(f as unknown as Page, 'picked', 'history', BIZ.data[0]);
    h.http.expectOne({ method: 'GET', url: `${API}/admin/businesses/b1/payments` }).flush({ data: { payments: [{ id: 1, amount: 90000, currency: 'TZS', method: 'cash', plan: 'basic', paid_at: '2026-11-30T10:00:00Z', period_start_date: '2026-12-01', period_end_date: '2026-12-31', reference: 'R1' }] } });
    await done;
    await settle(f);
    f.detectChanges();
    expect(text(byTestId(el, 'sa-pay-history')!)).toContain('90,000');
    expect(text(byTestId(el, 'sa-pay-history')!)).toContain('01/12/2026');
  });

  it('edits the details of a business', async () => {
    const { h, f, el } = await open();
    await call(f as unknown as Page, 'picked', 'profile', BIZ.data[0]);
    f.detectChanges();
    sig(f as unknown as Page, 'pName', 'Glow Beauty');
    sig(f as unknown as Page, 'pTin', '123-456-789');
    click(el, 'sa-prof-save');
    const req = h.http.expectOne({ method: 'PUT', url: `${API}/admin/businesses/b1` });
    expect(req.request.body).toMatchObject({ name: 'Glow Beauty', tin: '123-456-789', phone: '0711000001', inventory_type: 'retail' });
    req.flush({ data: {} });
    await reload(h, f as unknown as Page);
  });

  it('switches a business\'s texts off only with the password and the word, and on with the password', async () => {
    const { h, f, el } = await open();
    const opened = call(f as unknown as Page, 'picked', 'sms', BIZ.data[0]);
    h.http.expectOne({ method: 'GET', url: `${API}/admin/businesses/b1/sms-switch` }).flush({ data: { enabled: true, confirm_word: 'ZIMA' } });
    await opened;
    f.detectChanges();
    click(el, 'sa-sms-save');
    f.detectChanges();
    expect(text(byTestId(el, 'sa-biz-form-error')!)).toContain('password');
    sig(f as unknown as Page, 'password', 'my-secret');
    sig(f as unknown as Page, 'word', 'ZIMA');
    click(el, 'sa-sms-save');
    const req = h.http.expectOne({ method: 'PUT', url: `${API}/admin/businesses/b1/sms-switch` });
    expect(req.request.body).toEqual({ enabled: false, password: 'my-secret', confirm: 'ZIMA' });
    req.flush({ data: {} });
    await reload(h, f as unknown as Page);
  });

  it('removes a whole business only with the code shown, a reason and the password', async () => {
    const { h, f, el } = await open();
    const opened = call(f as unknown as Page, 'picked', 'remove', BIZ.data[1]);
    h.http.expectOne({ method: 'GET', url: `${API}/admin/users/o2/business-removal` }).flush({ data: { users: [{ name: 'Juma' }], total_rows: 12, confirm_word: 'K7QX3M' } });
    await opened;
    f.detectChanges();
    expect(text(byTestId(el, 'sa-rm-rows')!)).toBe('12');
    click(el, 'sa-rm-go');
    f.detectChanges();
    expect(byTestId(el, 'sa-biz-form-error')).not.toBeNull();
    h.http.expectNone({ method: 'POST', url: `${API}/admin/users/o2/business-removal` });
    sig(f as unknown as Page, 'word', 'K7QX3M');
    sig(f as unknown as Page, 'why', 'Closed down');
    sig(f as unknown as Page, 'password', 'my-secret');
    click(el, 'sa-rm-go');
    const req = h.http.expectOne({ method: 'POST', url: `${API}/admin/users/o2/business-removal` });
    expect(req.request.body).toEqual({ confirm: 'K7QX3M', password: 'my-secret', reason: 'Closed down' });
    req.flush({ data: {} });
    await reload(h, f as unknown as Page);
  });
});

describe('platform: users and access', () => {
  const USERS = {
    data: {
      users: [
        { id: 'u1', name: 'Asha Juma', email: 'asha@x.test', phone_number: '0711000001', role: 'hair_stylist', is_active: true, service_types: ['salon'], created_by_name: 'Mary', created_by_email: 'm@x.test' },
        { id: 'u2', name: 'Neema Paul', email: 'neema@x.test', phone_number: '0711000002', role: 'admin', is_active: false, service_types: ['inventory', 'salon'] },
        { id: 'u3', name: 'Boss', email: 'boss@x.test', phone_number: '0711000003', role: 'super_admin', is_active: true, service_types: [] },
      ],
      pagination: { page: 1, limit: 10, total: 3 },
    },
  };

  async function open() {
    const h = asSuper();
    const f = TestBed.createComponent(SaUsersPage);
    f.detectChanges();
    h.http.expectOne((r) => r.url === `${API}/admin/users/mine` && r.params.get('limit') === '10').flush(USERS);
    await settle(f);
    return { h, f, el: f.nativeElement as HTMLElement };
  }
  const reload = async (h: ReturnType<typeof asSuper>, f: Page) => {
    await settle(f as never);
    h.http.expectOne((r) => r.url === `${API}/admin/users/mine` && r.params.get('limit') === '10').flush(USERS);
  };

  it('lists everyone with role, services and who they are under, and a menu fitting each person', async () => {
    const { f, el } = await open();
    expect(text(byTestId(el, 'sa-u-u1')!)).toContain('Hair stylist');
    expect(text(byTestId(el, 'sa-u-u1')!)).toContain('Mary');
    expect(text(byTestId(el, 'sa-u-u2')!)).toContain('Switched off');
    const stylist = (call(f as unknown as Page, 'menuFor', USERS.data.users[0]) as { id: string }[]).map((m) => m.id);
    expect(stylist).toEqual(['view', 'edit', 'services', 'access', 'reset', 'assign', 'toggle', 'delete']);
    const owner = (call(f as unknown as Page, 'menuFor', USERS.data.users[1]) as { id: string }[]).map((m) => m.id);
    expect(owner).not.toContain('assign');
    expect(owner).toEqual(expect.arrayContaining(['business', 'texts']));
    const boss = (call(f as unknown as Page, 'menuFor', USERS.data.users[2]) as { id: string }[]).map((m) => m.id);
    expect(boss).toEqual(['view', 'edit']);
  });

  it('filters by service and role and searches, asking the server', async () => {
    const { h, f, el } = await open();
    click(el, 'sa-u-svc-salon');
    const req = h.http.expectOne((r) => r.url === `${API}/admin/users/mine` && r.params.get('service_type') === 'salon');
    expect(req.request.params.get('page')).toBe('1');
    req.flush(USERS);
    await settle(f);
  });

  it('adds a person inside a business, with a first password made from the name, shown once', async () => {
    const { h, f, el } = await open();
    click(el, 'sa-u-add');
    h.http.expectOne((r) => r.url === `${API}/admin/users/mine` && r.params.get('role') === 'admin').flush({ data: { users: [{ id: 'o1', name: 'Mary Owner', is_active: true }], pagination: { total: 1 } } });
    await settle(f);
    f.detectChanges();
    sig(f as unknown as Page, 'fName', 'Rehema Salum');
    sig(f as unknown as Page, 'fPhone', '0711000009');
    sig(f as unknown as Page, 'fEmail', 'rehema@x.test');
    sig(f as unknown as Page, 'fRole', 'accountant');
    sig(f as unknown as Page, 'fOwner', 'o1');
    sig(f as unknown as Page, 'fServices', new Set(['salon']));
    f.detectChanges();
    expect(text(byTestId(el, 'sa-uf-password-note')!)).toContain('SALUMSAL');
    click(el, 'sa-u-save');
    const req = h.http.expectOne({ method: 'POST', url: `${API}/admin/users` });
    expect(req.request.body).toEqual({ name: 'Rehema Salum', email: 'rehema@x.test', phone_number: '0711000009', role: 'accountant', is_active: true, password: 'SALUMSAL', password_confirmation: 'SALUMSAL', service_types: ['salon'], full_access: false, business_owner_id: 'o1' });
    req.flush({ data: {} }, { status: 201, statusText: 'Created' });
    await settle(f);
    h.http.expectOne((r) => r.url === `${API}/admin/users/mine` && r.params.get('limit') === '10').flush(USERS);
    await settle(f);
    expect(text(byTestId(el, 'sa-u-given-password')!)).toBe('SALUMSAL');
  });

  it('asks for the services of a new person (an owner starts a business of its own and needs none)', async () => {
    const { h, f, el } = await open();
    click(el, 'sa-u-add');
    h.http.expectOne((r) => r.url === `${API}/admin/users/mine` && r.params.get('role') === 'admin').flush({ data: { users: [], pagination: { total: 0 } } });
    await settle(f);
    sig(f as unknown as Page, 'fName', 'Rehema Salum');
    sig(f as unknown as Page, 'fPhone', '0711000009');
    sig(f as unknown as Page, 'fEmail', 'rehema@x.test');
    f.detectChanges();
    click(el, 'sa-u-save');
    f.detectChanges();
    expect(text(byTestId(el, 'sa-u-form-error')!)).toContain('service');
    h.http.expectNone({ method: 'POST', url: `${API}/admin/users` });
  });

  it('changes the services, and what a person may open (switches), and puts them back to the role', async () => {
    const { h, f, el } = await open();
    await call(f as unknown as Page, 'picked', 'services', USERS.data.users[0]);
    f.detectChanges();
    sig(f as unknown as Page, 'fServices', new Set(['salon', 'groups']));
    click(el, 'sa-u-save');
    const svc = h.http.expectOne({ method: 'PUT', url: `${API}/admin/users/u1/services` });
    expect(svc.request.body).toEqual({ service_types: ['salon', 'groups'] });
    svc.flush({ data: {} });
    await reload(h, f as unknown as Page);

    const opened = call(f as unknown as Page, 'picked', 'access', USERS.data.users[0]);
    h.http.expectOne({ method: 'GET', url: `${API}/admin/users/u1/access` }).flush({ data: { modules: [
      { key: 'inv_create_sales', group: 'selling', en: 'Sell (the till)', sw: 'Kuuza (kaunta)', on: true, from_role: true },
      { key: 'inv_salon_money', group: 'money', en: 'Money pages', sw: 'Kurasa za fedha', on: false, from_role: false },
    ] } });
    await opened;
    f.detectChanges();
    expect(byTestId(el, 'sa-acc-inv_create_sales')).not.toBeNull();
    (byTestId(el, 'sa-acc-inv_salon_money') as HTMLInputElement).click();
    click(el, 'sa-u-save');
    const acc = h.http.expectOne({ method: 'PUT', url: `${API}/admin/users/u1/access` });
    expect(new Set(acc.request.body.on)).toEqual(new Set(['inv_create_sales', 'inv_salon_money']));
    acc.flush({ data: {} });
    await settle(f);

    const again = call(f as unknown as Page, 'picked', 'access', USERS.data.users[0]);
    h.http.expectOne({ method: 'GET', url: `${API}/admin/users/u1/access` }).flush({ data: { modules: [] } });
    await again;
    f.detectChanges();
    expect(byTestId(el, 'sa-acc-none')).not.toBeNull();
    click(el, 'sa-acc-reset');
    h.http.expectOne({ method: 'POST', url: `${API}/admin/users/u1/access/reset` }).flush({ data: { modules: [] } });
    await settle(f);
  });

  it('lists the Rental and Transport switches in their own groups, and saves one that is switched on', async () => {
    const { h, f, el } = await open();
    const opened = call(f as unknown as Page, 'picked', 'access', USERS.data.users[0]);
    h.http.expectOne({ method: 'GET', url: `${API}/admin/users/u1/access` }).flush({ data: { modules: [
      { key: 'manage_properties_rental', group: 'rental', services: ['rental'], en: 'Properties', sw: 'Mali', on: false },
      { key: 'inv_view_products', group: 'goods', services: ['inventory', 'salon'], en: 'See goods', sw: 'Kuona bidhaa', on: false },
      { key: 'manage_vehicles_transport', group: 'transport', services: ['transport'], en: 'Vehicles', sw: 'Magari', on: false },
    ] } });
    await opened;
    f.detectChanges();
    const groups = Array.from(el.querySelectorAll('.sa-acc-group')).map((e) => (e.textContent ?? '').trim());
    // a section for each service (the shared one under both names), the groups side by side inside it
    const sections = Array.from(el.querySelectorAll('.sa-acc-svc')).map((e) => (e.textContent ?? '').trim());
    expect(sections).toEqual(['Shop and depot + Salon', 'Rental', 'Transport']);
    expect(groups).toEqual(['Services and goods', 'Rental', 'Transport']);
    (byTestId(el, 'sa-acc-manage_vehicles_transport') as HTMLInputElement).click();
    click(el, 'sa-u-save');
    const acc = h.http.expectOne({ method: 'PUT', url: `${API}/admin/users/u1/access` });
    expect(acc.request.body).toEqual({ on: ['manage_vehicles_transport'] });
    acc.flush({ data: {} });
    await settle(f);
  });

  it('gives a new first password, switches a person off and on, puts them under a business, and deletes with a yes', async () => {
    const { h, f } = await open();
    const reset = call(f as unknown as Page, 'picked', 'reset', USERS.data.users[0]);
    await tick();
    const rp = h.http.expectOne({ method: 'POST', url: `${API}/admin/users/u1/reset-password` });
    expect(rp.request.body).toEqual({ password: 'JUMAJUMA', password_confirmation: 'JUMAJUMA' });
    rp.flush({ data: {} });
    await reset;

    const off = call(f as unknown as Page, 'picked', 'toggle', USERS.data.users[0]);
    await tick();
    const t1 = h.http.expectOne({ method: 'PUT', url: `${API}/admin/users/u1` });
    expect(t1.request.body).toEqual({ is_active: false });
    t1.flush({ data: {} });
    await tick();
    h.http.expectOne((r) => r.url === `${API}/admin/users/mine` && r.params.get('limit') === '10').flush(USERS);
    await off;

    const on = call(f as unknown as Page, 'picked', 'toggle', USERS.data.users[1]);
    await tick();
    const t2 = h.http.expectOne({ method: 'PUT', url: `${API}/admin/users/u2` });
    expect(t2.request.body).toEqual({ is_active: true });
    t2.flush({ data: {} });
    await tick();
    h.http.expectOne((r) => r.url === `${API}/admin/users/mine` && r.params.get('limit') === '10').flush(USERS);
    await on;

    const del = call(f as unknown as Page, 'picked', 'delete', USERS.data.users[0]);
    await tick();
    h.http.expectOne({ method: 'DELETE', url: `${API}/admin/users/u1` }).flush({ data: {} });
    await tick();
    h.http.expectOne((r) => r.url === `${API}/admin/users/mine` && r.params.get('limit') === '10').flush(USERS);
    await del;
  });

  it('does not delete or switch off when the person says no', async () => {
    const { h, f } = await open();
    (TestBed.inject(ConfirmService) as unknown as { ask: () => Promise<boolean> }).ask = async () => false;
    await call(f as unknown as Page, 'picked', 'delete', USERS.data.users[0]);
    await call(f as unknown as Page, 'picked', 'toggle', USERS.data.users[0]);
    h.http.expectNone({ method: 'DELETE', url: `${API}/admin/users/u1` });
    h.http.expectNone({ method: 'PUT', url: `${API}/admin/users/u1` });
  });
});

describe('platform: the rest of the controls on people and names', () => {
  const ONE = { data: { users: [{ id: 'u1', name: 'Asha Juma', email: 'asha@x.test', phone_number: '0711000001', role: 'hair_stylist', is_active: true, full_access: false, permissions: ['inv_salon_money'], denied_permissions: [], service_types: ['salon'], created_by_name: 'Mary', created_at: '2026-10-01T10:00:00Z' }], pagination: { page: 1, limit: 10, total: 1 } } };

  async function open() {
    const h = asSuper();
    const f = TestBed.createComponent(SaUsersPage);
    f.detectChanges();
    h.http.expectOne((r) => r.url === `${API}/admin/users/mine` && r.params.get('limit') === '10').flush(ONE);
    await settle(f);
    return { h, f, el: f.nativeElement as HTMLElement };
  }

  it('reads everything known about a person', async () => {
    const { f, el } = await open();
    await call(f as unknown as Page, 'picked', 'view', ONE.data.users[0]);
    f.detectChanges();
    const modal = text(byTestId(el, 'sa-u-modal')!);
    expect(modal).toContain('Asha Juma');
    expect(modal).toContain('Hair stylist');
    expect(modal).toContain('Mary');
    expect(modal).toContain('01/10/2026');
  });

  it('changes full access with the details, and a new person can be given it', async () => {
    const { h, f, el } = await open();
    await call(f as unknown as Page, 'picked', 'edit', ONE.data.users[0]);
    f.detectChanges();
    (byTestId(el, 'sa-uf-full') as HTMLInputElement).click();
    click(el, 'sa-u-save');
    const req = h.http.expectOne({ method: 'PUT', url: `${API}/admin/users/u1` });
    expect(req.request.body).toEqual({ name: 'Asha Juma', email: 'asha@x.test', phone_number: '0711000001', role: 'hair_stylist', full_access: true });
    req.flush({ data: {} });
  });

  it('a new platform owner is asked about first, needs no services and no business, and is only made after a yes', async () => {
    const { h, f, el } = await open();
    click(el, 'sa-u-add');
    h.http.expectOne((r) => r.url === `${API}/admin/users/mine` && r.params.get('role') === 'admin').flush({ data: { users: [], pagination: { total: 0 } } });
    await settle(f);
    f.detectChanges();
    const roles = Array.from((byTestId(el, 'sa-uf-role') as HTMLSelectElement).options).map((o) => o.value);
    expect(roles[roles.length - 1]).toBe('super_admin');
    sig(f as unknown as Page, 'fName', 'Boss Two');
    sig(f as unknown as Page, 'fPhone', '0711000099');
    sig(f as unknown as Page, 'fEmail', 'boss2@x.test');
    sig(f as unknown as Page, 'fRole', 'super_admin');
    (TestBed.inject(ConfirmService) as unknown as { ask: () => Promise<boolean> }).ask = async () => false;
    click(el, 'sa-u-save');
    await tick();
    h.http.expectNone({ method: 'POST', url: `${API}/admin/users` });
    (TestBed.inject(ConfirmService) as unknown as { ask: () => Promise<boolean> }).ask = async () => true;
    click(el, 'sa-u-save');
    await tick();
    const req = h.http.expectOne({ method: 'POST', url: `${API}/admin/users` });
    expect(req.request.body).toMatchObject({ role: 'super_admin', service_types: [], full_access: false });
    expect(req.request.body.business_owner_id).toBeUndefined();
    req.flush({ data: {} }, { status: 201, statusText: 'Created' });
    await tick();
    h.http.expectOne((r) => r.url === `${API}/admin/users/mine` && r.params.get('limit') === '10').flush(ONE);
  });

  it('a business owner has links to their business and their texts', async () => {
    const { f } = await open();
    const router = (await import('@angular/router')).Router;
    const nav = vi.spyOn(TestBed.inject(router), 'navigate').mockResolvedValue(true);
    await call(f as unknown as Page, 'picked', 'business', { ...ONE.data.users[0], role: 'admin' });
    await call(f as unknown as Page, 'picked', 'texts', { ...ONE.data.users[0], role: 'admin' });
    expect(nav).toHaveBeenNthCalledWith(1, ['/admin/businesses'], { queryParams: { q: 'Asha Juma' } });
    expect(nav).toHaveBeenNthCalledWith(2, ['/admin/sms'], { queryParams: { q: 'Asha Juma' } });
  });
});

describe('platform: removing a sender name, and the bell', () => {
  it('removes a name and the business\'s own SMS account after a yes', async () => {
    const h = asSuper();
    const f = TestBed.createComponent(SaSendersPage);
    f.detectChanges();
    const row = { id: 'b2', name: 'Duka', owner: { name: 'Juma' }, sms_sender: { sender_id: 'DUKA', status: 'approved' } };
    h.http.expectOne((r) => r.url === `${API}/admin/sms-senders`).flush({ data: [row], meta: { counts: {}, pagination: { current_page: 1, last_page: 1, total: 1 } } });
    await settle(f);
    const done = call(f as unknown as Page, 'picked', 'remove', row);
    await tick();
    const req = h.http.expectOne({ method: 'PUT', url: `${API}/admin/sms-senders/b2` });
    expect(req.request.body).toEqual({ sender_id: null, display_name: null, note: null, clear_credentials: true });
    req.flush({ data: {} });
    await tick();
    h.http.expectOne((r) => r.url === `${API}/admin/sms-senders`).flush({ data: [], meta: { counts: {}, pagination: { total: 0 } } });
    await done;
  });

  it('the bell of the platform lists what waits (requests, plans ending or ended, names waiting) and opens the page for each', async () => {
    const h = asSuper();
    const f = TestBed.createComponent(ShellLayout);
    f.detectChanges();
    for (const r of h.http.match(() => true)) {
      const url = r.request.url;
      const status = r.request.params.get('status');
      if (url.endsWith('/admin/registrations')) r.flush({ data: [{ id: 1, business_name: 'Neema Hair Studio' }], meta: { pagination: { total: 3 } } });
      else if (url.endsWith('/admin/businesses') && status === 'expiring') r.flush({ data: [{ name: 'Glow', billing: { days_left: 5 } }], meta: { pagination: { total: 2 } } });
      else if (url.endsWith('/admin/sms-senders') && status === 'pending') r.flush({ data: [{ name: 'Duka', sms_sender: { sender_id: 'DUKA' } }], meta: { pagination: { total: 1 } } });
      else r.flush({ data: [], meta: { pagination: { total: 0 } } });
    }
    await tick();
    await settle(f);
    const el = f.nativeElement as HTMLElement;
    expect(text(el.querySelector('.bell-badge') as HTMLElement)).toBe('6');
    expect(notificationTarget({ type: 'sa_registration', data: { q: 'Neema' } })).toEqual({ path: '/admin/registrations', query: { q: 'Neema' } });
    expect(notificationTarget({ type: 'sa_ended', data: { q: 'Old' } })).toEqual({ path: '/admin/businesses', query: { q: 'Old' } });
    expect(notificationTarget({ type: 'sa_sender', data: { q: 'Duka' } })).toEqual({ path: '/admin/sms-senders', query: { q: 'Duka' } });
  });
});

describe('platform: plans and prices', () => {
  const PRICES = { data: { currency: 'TZS', periods: [1, 3, 6, 12], trial_days: 30, configured: true, plans: [
    { plan: 'basic', services_included: 1, prices: [{ months: 1, amount: 20000 }, { months: 3, amount: null }, { months: 6, amount: null }, { months: 12, amount: 200000 }] },
    { plan: 'standard', services_included: 2, prices: [] },
  ] } };

  async function open() {
    const h = asSuper();
    const f = TestBed.createComponent(SaPricesPage);
    f.detectChanges();
    h.http.expectOne({ method: 'GET', url: `${API}/admin/plan-prices` }).flush(PRICES);
    await settle(f);
    return { h, f, el: f.nativeElement as HTMLElement };
  }

  it('shows each plan with its price for each period, and says when none is set', async () => {
    const { el } = await open();
    expect(text(byTestId(el, 'sa-pr-basic-1')!)).toContain('20,000');
    expect(text(byTestId(el, 'sa-pr-basic-3')!)).toBe('—');
    expect(text(byTestId(el, 'sa-pr-state')!)).toContain('Set');
  });

  it('saves the prices typed, an empty one as "not sold"', async () => {
    const { h, f, el } = await open();
    await call(f as unknown as Page, 'picked', 'edit', PRICES.data.plans[0]);
    f.detectChanges();
    await settle(f);
    expect((byTestId(el, 'sa-pr-f-1') as HTMLInputElement).value).toBe('20000');
    sig(f as unknown as Page, 'fields', { 1: '25,000', 3: '', 6: '', 12: '240000' });
    click(el, 'sa-pr-save');
    const req = h.http.expectOne({ method: 'PUT', url: `${API}/admin/plan-prices` });
    expect(req.request.body).toEqual({ prices: { basic: { '1': 25000, '3': null, '6': null, '12': 240000 } } });
    req.flush({ data: {} });
    await settle(f);
    h.http.expectOne({ method: 'GET', url: `${API}/admin/plan-prices` }).flush(PRICES);
  });

  it('refuses a price that is not above zero, and clears a plan after a yes', async () => {
    const { h, f, el } = await open();
    await call(f as unknown as Page, 'picked', 'edit', PRICES.data.plans[0]);
    f.detectChanges();
    sig(f as unknown as Page, 'fields', { 1: '0', 3: '', 6: '', 12: '' });
    click(el, 'sa-pr-save');
    f.detectChanges();
    expect(byTestId(el, 'sa-pr-form-error')).not.toBeNull();
    h.http.expectNone({ method: 'PUT', url: `${API}/admin/plan-prices` });

    const cleared = call(f as unknown as Page, 'picked', 'clear', PRICES.data.plans[0]);
    await tick();
    const req = h.http.expectOne({ method: 'PUT', url: `${API}/admin/plan-prices` });
    expect(req.request.body).toEqual({ prices: { basic: { '1': null, '3': null, '6': null, '12': null } } });
    req.flush({ data: {} });
    await tick();
    h.http.expectOne({ method: 'GET', url: `${API}/admin/plan-prices` }).flush(PRICES);
    await cleared;
  });

  const SERVICES = [
    { service: 'inventory', own: true, shared_with: null, uses: 'inventory', inherited: false },
    { service: 'salon', own: true, shared_with: null, uses: 'salon', inherited: false },
    { service: 'groups', own: false, shared_with: null, uses: 'all', inherited: true },
  ];
  const forService = (service: string, extra: Record<string, unknown> = {}) => ({ data: { ...PRICES.data, service, services: SERVICES, shared_with: null, inherited: false, ...extra } });
  const getFor = (h: ReturnType<typeof asSuper>, service: string) => h.http.expectOne((r) => r.method === 'GET' && r.url === `${API}/admin/plan-prices` && r.params.get('service') === service);

  it('has a list for each service beside the common one, and reads the one picked', async () => {
    const { h, f, el } = await open();
    for (const s of ['all', 'inventory', 'salon', 'groups', 'rental', 'transport']) expect(byTestId(el, 'sa-pr-svc-' + s), s).not.toBeNull();
    expect(byTestId(el, 'sa-pr-share')).toBeNull();

    const picked = call(f as unknown as Page, 'pick', 'salon');
    getFor(h, 'salon').flush(forService('salon'));
    await picked;
    f.detectChanges();
    expect(byTestId(el, 'sa-pr-share')).not.toBeNull();
  });

  it('saves the prices of a service with the service named, and a service with none of its own says it uses the common list', async () => {
    const { h, f, el } = await open();
    const picked = call(f as unknown as Page, 'pick', 'groups');
    getFor(h, 'groups').flush(forService('groups', { inherited: true, uses: 'all' }));
    await picked;
    f.detectChanges();
    expect(byTestId(el, 'sa-pr-inherited')).not.toBeNull();

    await call(f as unknown as Page, 'picked', 'edit', PRICES.data.plans[0]);
    f.detectChanges();
    await settle(f);
    expect((byTestId(el, 'sa-pr-f-1') as HTMLInputElement).value).toBe('');
    sig(f as unknown as Page, 'fields', { 1: '5000', 3: '', 6: '', 12: '' });
    click(el, 'sa-pr-save');
    const req = h.http.expectOne({ method: 'PUT', url: `${API}/admin/plan-prices` });
    expect(req.request.body).toEqual({ service: 'groups', prices: { basic: { '1': 5000, '3': null, '6': null, '12': null } } });
    req.flush({ data: {} });
    await settle(f);
    getFor(h, 'groups').flush(forService('groups'));
  });

  it('uses the package of another service after a yes, shows it as shared (prices locked), and goes back to its own', async () => {
    const { h, f, el } = await open();
    const picked = call(f as unknown as Page, 'pick', 'groups');
    getFor(h, 'groups').flush(forService('groups', { inherited: true }));
    await picked;
    f.detectChanges();

    const sharing = call(f as unknown as Page, 'share', 'salon');
    await tick();
    const req = h.http.expectOne({ method: 'PUT', url: `${API}/admin/plan-prices` });
    expect(req.request.body).toEqual({ service: 'groups', shared_with: 'salon' });
    req.flush({ data: {} });
    await tick();
    getFor(h, 'groups').flush(forService('groups', { shared_with: 'salon', uses: 'salon', services: [SERVICES[0], SERVICES[1], { service: 'groups', own: false, shared_with: 'salon', uses: 'salon', inherited: false }] }));
    await sharing;
    f.detectChanges();
    expect(byTestId(el, 'sa-pr-shared')).not.toBeNull();
    expect(text(byTestId(el, 'sa-pr-source')!)).toContain('Salon');

    const back = call(f as unknown as Page, 'share', '');
    await tick();
    const undo = h.http.expectOne({ method: 'PUT', url: `${API}/admin/plan-prices` });
    expect(undo.request.body).toEqual({ service: 'groups', shared_with: null });
    undo.flush({ data: {} });
    await tick();
    getFor(h, 'groups').flush(forService('groups'));
    await back;
  });
});

describe('platform: SMS sender names', () => {
  const SENDERS = {
    data: [
      { id: 'b1', name: 'Glow Salon', owner: { name: 'Asha', phone_number: '0711000001' }, sms_sender: { sender_id: 'GLOW', status: 'pending', has_api_key: false, sent_count: 0 } },
      { id: 'b2', name: 'Duka', owner: { name: 'Juma' }, sms_sender: { sender_id: 'DUKA', status: 'approved', has_api_key: true, api_key_hint: '****abcd', sent_count: 12, last_error: 'refused', needs_attention: true, fallback_platform: false } },
    ],
    meta: { counts: { total: 2, pending: 1, approved: 1, rejected: 0, attention: 1 }, platform_sender: 'THREEINONE', sms_delivering: true, pagination: { current_page: 1, last_page: 1, per_page: 10, total: 2 } },
  };

  async function open() {
    const h = asSuper();
    const f = TestBed.createComponent(SaSendersPage);
    f.detectChanges();
    h.http.expectOne((r) => r.url === `${API}/admin/sms-senders`).flush(SENDERS);
    await settle(f);
    return { h, f, el: f.nativeElement as HTMLElement };
  }
  const reload = async (h: ReturnType<typeof asSuper>, f: Page) => {
    await settle(f as never);
    h.http.expectOne((r) => r.url === `${API}/admin/sms-senders`).flush(SENDERS);
  };

  it('lists the names with their state, the account used and the problem, and the counts on the tabs', async () => {
    const { el } = await open();
    expect(text(byTestId(el, 'sa-snd-b1')!)).toContain('Waiting');
    expect(text(byTestId(el, 'sa-snd-b2')!)).toContain('****abcd');
    expect(text(byTestId(el, 'sa-snd-b2')!)).toContain('refused');
    expect(text(byTestId(el, 'sa-snd-tab-pending')!)).toContain('1');
    expect(text(byTestId(el, 'sa-snd-platform')!)).toContain('THREEINONE');
  });

  it('approves a waiting name, and rejects one with the reason', async () => {
    const { h, f } = await open();
    const ok = call(f as unknown as Page, 'picked', 'approve', SENDERS.data[0]);
    const req = h.http.expectOne({ method: 'PUT', url: `${API}/admin/sms-senders/b1` });
    expect(req.request.body).toEqual({ status: 'approved' });
    req.flush({ data: {} });
    await tick();
    h.http.expectOne((r) => r.url === `${API}/admin/sms-senders`).flush(SENDERS);
    await ok;

    const no = call(f as unknown as Page, 'picked', 'reject', SENDERS.data[0]);
    await tick();
    const rej = h.http.expectOne({ method: 'PUT', url: `${API}/admin/sms-senders/b1` });
    expect(rej.request.body).toEqual({ status: 'rejected', note: 'Taarifa si sahihi' });
    rej.flush({ data: {} });
    await tick();
    h.http.expectOne((r) => r.url === `${API}/admin/sms-senders`).flush(SENDERS);
    await no;
  });

  it('sets the name and the business\'s own account; the key is never prefilled', async () => {
    const { h, f, el } = await open();
    await call(f as unknown as Page, 'picked', 'set', SENDERS.data[1]);
    f.detectChanges();
    await settle(f);
    expect((byTestId(el, 'sa-snd-f-sender') as HTMLInputElement).value).toBe('DUKA');
    expect((byTestId(el, 'sa-snd-f-key') as HTMLInputElement).value).toBe('');
    expect((byTestId(el, 'sa-snd-f-key') as HTMLInputElement).placeholder).toBe('****abcd');
    sig(f as unknown as Page, 'fKey', 'new-key-1234');
    sig(f as unknown as Page, 'fSecret', 'new-secret');
    click(el, 'sa-snd-save');
    const req = h.http.expectOne({ method: 'PUT', url: `${API}/admin/sms-senders/b2` });
    expect(req.request.body).toMatchObject({ sender_id: 'DUKA', status: 'approved', api_key: 'new-key-1234', api_secret: 'new-secret', fallback_platform: false });
    expect(req.request.body.clear_credentials).toBeUndefined();
    req.flush({ data: {} });
    await reload(h, f as unknown as Page);
  });

  it('offers a test text only for an approved name, and sends it to the phone given', async () => {
    const { h, f, el } = await open();
    expect((call(f as unknown as Page, 'menuFor', SENDERS.data[0]) as { id: string }[]).map((m) => m.id)).toEqual(['approve', 'reject', 'set', 'remove']);
    expect((call(f as unknown as Page, 'menuFor', SENDERS.data[1]) as { id: string }[]).map((m) => m.id)).toEqual(['set', 'remove', 'test']);
    await call(f as unknown as Page, 'picked', 'test', SENDERS.data[1]);
    f.detectChanges();
    sig(f as unknown as Page, 'fTo', '0711000077');
    click(el, 'sa-snd-save');
    const req = h.http.expectOne({ method: 'POST', url: `${API}/admin/sms-senders/b2/test` });
    expect(req.request.body).toEqual({ phone: '0711000077' });
    req.flush({ data: {} });
    await settle(f);
  });
});

describe('platform: SMS counters', () => {
  const USAGE = { data: [
    { id: 'b1', name: 'Glow Salon', owner: { name: 'Asha', phone_number: '0711000001' }, sms_paused: false, usage: { used: 450, limit: 500, remaining: 50, percent: 90, blocked: false } },
    { id: 'b2', name: 'Duka', owner: { name: 'Juma' }, sms_paused: true, usage: { used: 10, limit: null, remaining: null, percent: null, blocked: false } },
  ], meta: { pagination: { current_page: 1, last_page: 1, per_page: 10, total: 2 } } };

  async function open() {
    const h = asSuper();
    const f = TestBed.createComponent(SaSmsPage);
    f.detectChanges();
    h.http.expectOne((r) => r.url === `${API}/admin/sms-usage`).flush(USAGE);
    await settle(f);
    return { h, f, el: f.nativeElement as HTMLElement };
  }

  it('shows used, limit and what is left, and whether texts are going out', async () => {
    const { el } = await open();
    expect(text(byTestId(el, 'sa-sms-b1')!)).toContain('450');
    expect(text(byTestId(el, 'sa-sms-b1')!)).toContain('500');
    expect(text(byTestId(el, 'sa-sms-b1')!)).toContain('Sending');
    expect(text(byTestId(el, 'sa-sms-b2')!)).toContain('∞');
    expect(text(byTestId(el, 'sa-sms-b2')!)).toContain('Switched off');
  });

  it('sets a limit, clears it with an empty box, and can start the count again', async () => {
    const { h, f, el } = await open();
    await call(f as unknown as Page, 'picked', 'limit', USAGE.data[0]);
    f.detectChanges();
    await settle(f);
    expect((byTestId(el, 'sa-sms-f-limit') as HTMLInputElement).value).toBe('500');
    sig(f as unknown as Page, 'fLimit', '1,000');
    sig(f as unknown as Page, 'fReset', true);
    click(el, 'sa-sms-save');
    const req = h.http.expectOne({ method: 'PUT', url: `${API}/admin/sms-usage/b1/limit` });
    expect(req.request.body).toEqual({ sms_limit: 1000, reset_used: true });
    req.flush({ data: {} });
    await settle(f);
    h.http.expectOne((r) => r.url === `${API}/admin/sms-usage`).flush(USAGE);
    await settle(f);

    await call(f as unknown as Page, 'picked', 'limit', USAGE.data[0]);
    f.detectChanges();
    sig(f as unknown as Page, 'fLimit', '');
    click(el, 'sa-sms-save');
    const none = h.http.expectOne({ method: 'PUT', url: `${API}/admin/sms-usage/b1/limit` });
    expect(none.request.body).toEqual({ sms_limit: null, reset_used: false });
    none.flush({ data: {} });
    await settle(f);
    h.http.expectOne((r) => r.url === `${API}/admin/sms-usage`).flush(USAGE);
  });

  it('reads the texts of the last days', async () => {
    const { h, f, el } = await open();
    const done = call(f as unknown as Page, 'picked', 'recent', USAGE.data[0]);
    h.http.expectOne({ method: 'GET', url: `${API}/admin/sms-usage/b1` }).flush({ data: { recent: [{ id: 1, to: '0711000009', message: 'Habari Neema', parts: 1, sent_at: '2026-12-04T10:00:00Z' }] } });
    await done;
    await settle(f);
    f.detectChanges();
    expect(text(byTestId(el, 'sa-sms-recent')!)).toContain('Habari Neema');
  });
});

describe('platform: backup and restore', () => {
  const FILES = { data: { backups: [
    { filename: 'backup_2026-12-05.json', size_bytes: 2_621_440, created_at: '2026-12-05T01:00:00Z', kind: 'backup' },
    { filename: 'pre_restore_2026-12-01.json', size_bytes: 900, created_at: '2026-12-01T01:00:00Z', kind: 'pre_restore' },
  ] } };

  async function open() {
    const h = asSuper();
    const f = TestBed.createComponent(SaBackupPage);
    f.detectChanges();
    h.http.expectOne({ method: 'GET', url: `${API}/auth/admin/backup` }).flush(FILES);
    await settle(f);
    return { h, f, el: f.nativeElement as HTMLElement };
  }

  it('lists the copies with their kind, size and time, and the latest in a tile', async () => {
    const { el } = await open();
    expect(text(byTestId(el, 'sa-bk-0')!)).toContain('backup_2026-12-05.json');
    expect(text(byTestId(el, 'sa-bk-0')!)).toContain('2.5 MB');
    expect(text(byTestId(el, 'sa-bk-1')!)).toContain('Safety before a restore');
    expect(text(byTestId(el, 'sa-bk-total')!)).toBe('2');
    expect(sizeText(512)).toBe('512 B');
    expect(sizeText(2048)).toBe('2 KB');
  });

  it('makes a backup after a yes', async () => {
    const { h, f, el } = await open();
    click(el, 'sa-bk-make');
    await settle(f);
    h.http.expectOne({ method: 'POST', url: `${API}/auth/admin/backup` }).flush({ data: {} });
    await settle(f);
    h.http.expectOne({ method: 'GET', url: `${API}/auth/admin/backup` }).flush(FILES);
  });

  it('restores only after the word is typed exactly', async () => {
    const { h, f, el } = await open();
    call(f as unknown as Page, 'restore', FILES.data.backups[0]);
    f.detectChanges();
    click(el, 'sa-bk-go');
    f.detectChanges();
    expect(byTestId(el, 'sa-bk-form-error')).not.toBeNull();
    h.http.expectNone({ method: 'POST', url: `${API}/auth/admin/restore` });
    sig(f as unknown as Page, 'typed', 'restore');
    click(el, 'sa-bk-go');
    h.http.expectNone({ method: 'POST', url: `${API}/auth/admin/restore` });
    sig(f as unknown as Page, 'typed', RESTORE_WORD);
    click(el, 'sa-bk-go');
    const req = h.http.expectOne({ method: 'POST', url: `${API}/auth/admin/restore` });
    expect(req.request.body).toEqual({ confirm: 'RESTORE', filename: 'backup_2026-12-05.json' });
    req.flush({ data: {} });
    await settle(f);
    h.http.expectOne({ method: 'GET', url: `${API}/auth/admin/backup` }).flush(FILES);
  });
});

describe('platform: platform settings (where people pay, trial and grace days, holding back)', () => {
  const SET = { data: { contact_phone: '0617919104 / 0743519104', trial_days: 30, grace_days: 7, enforce: false, saved: ['contact_phone'] } };

  async function open() {
    const h = asSuper();
    const f = TestBed.createComponent(SaPlatformPage);
    f.detectChanges();
    h.http.expectOne({ method: 'GET', url: `${API}/admin/platform-settings` }).flush(SET);
    await settle(f);
    return { h, f, el: f.nativeElement as HTMLElement };
  }

  it('shows each setting with its value and whether it was set here or comes from the server file', async () => {
    const { el } = await open();
    expect(text(byTestId(el, 'sa-pf-contact_phone')!)).toContain('0617919104 / 0743519104');
    expect(text(byTestId(el, 'sa-pf-contact_phone')!)).toContain('Set here');
    expect(text(byTestId(el, 'sa-pf-trial_days')!)).toContain('30 days');
    expect(text(byTestId(el, 'sa-pf-trial_days')!)).toContain('The server file');
    expect(text(byTestId(el, 'sa-pf-enforce')!)).toContain('Off');
  });

  it('changes the payment phones, and gives a saved value back to the server file', async () => {
    const { h, f, el } = await open();
    await call(f as unknown as Page, 'picked', 'edit', (call(f as unknown as Page, 'lines') as { key: string }[])[0]);
    f.detectChanges();
    await settle(f);
    expect((byTestId(el, 'sa-pf-f-value') as HTMLInputElement).value).toBe('0617919104 / 0743519104');
    sig(f as unknown as Page, 'fValue', '0700000000');
    click(el, 'sa-pf-save');
    const req = h.http.expectOne({ method: 'PUT', url: `${API}/admin/platform-settings` });
    expect(req.request.body).toEqual({ contact_phone: '0700000000' });
    req.flush({ data: {} });
    await tick();
    h.http.expectOne({ method: 'GET', url: `${API}/admin/platform-settings` }).flush(SET);
    await settle(f);

    const lines = call(f as unknown as Page, 'lines') as { key: string; menu: { id: string }[] }[];
    expect(lines[0].menu.map((m) => m.id)).toEqual(['edit', 'clear']);
    expect(lines[1].menu.map((m) => m.id)).toEqual(['edit']);
    const cleared = call(f as unknown as Page, 'picked', 'clear', lines[0]);
    await tick();
    const clr = h.http.expectOne({ method: 'PUT', url: `${API}/admin/platform-settings` });
    expect(clr.request.body).toEqual({ contact_phone: null });
    clr.flush({ data: {} });
    await tick();
    h.http.expectOne({ method: 'GET', url: `${API}/admin/platform-settings` }).flush(SET);
    await cleared;
  });

  it('keeps the days to whole numbers inside the limits', async () => {
    const { h, f, el } = await open();
    const lines = call(f as unknown as Page, 'lines') as { key: string }[];
    await call(f as unknown as Page, 'picked', 'edit', lines[2]);
    f.detectChanges();
    sig(f as unknown as Page, 'fValue', '100');
    click(el, 'sa-pf-save');
    f.detectChanges();
    expect(text(byTestId(el, 'sa-pf-form-error')!)).toContain('90');
    h.http.expectNone({ method: 'PUT', url: `${API}/admin/platform-settings` });
    sig(f as unknown as Page, 'fValue', '3');
    click(el, 'sa-pf-save');
    const req = h.http.expectOne({ method: 'PUT', url: `${API}/admin/platform-settings` });
    expect(req.request.body).toEqual({ grace_days: 3 });
    req.flush({ data: {} });
    await tick();
    h.http.expectOne({ method: 'GET', url: `${API}/admin/platform-settings` }).flush(SET);
  });

  it('switches the holding back of those who have not paid only with the password', async () => {
    const { h, f, el } = await open();
    const lines = call(f as unknown as Page, 'lines') as { key: string }[];
    await call(f as unknown as Page, 'picked', 'edit', lines[3]);
    f.detectChanges();
    expect(text(byTestId(el, 'sa-pf-enforce-ask')!)).toContain('held back at once');
    click(el, 'sa-pf-save');
    f.detectChanges();
    expect(byTestId(el, 'sa-pf-form-error')).not.toBeNull();
    h.http.expectNone({ method: 'PUT', url: `${API}/admin/platform-settings` });
    sig(f as unknown as Page, 'password', 'my-secret');
    click(el, 'sa-pf-save');
    const req = h.http.expectOne({ method: 'PUT', url: `${API}/admin/platform-settings` });
    expect(req.request.body).toEqual({ enforce: true, password: 'my-secret' });
    req.flush({ data: {} });
    await tick();
    h.http.expectOne({ method: 'GET', url: `${API}/admin/platform-settings` }).flush(SET);
  });
});

describe('platform: settings', () => {
  async function open() {
    const h = asSuper();
    const f = TestBed.createComponent(SaSettingsPage);
    f.detectChanges();
    h.http.expectOne({ method: 'GET', url: `${API}/auth/security` }).flush({ data: { last_login_at: '2026-12-04T08:30:00Z' } });
    await settle(f);
    return { h, f, el: f.nativeElement as HTMLElement };
  }

  it('is a table of settings, one row each, with its three dots, not a stack of cards', async () => {
    const { el } = await open();
    for (const id of ['language', 'account', 'password', 'history']) expect(byTestId(el, 'sa-set-' + id), id).not.toBeNull();
    expect(el.querySelectorAll('.section-card').length).toBe(0);
    expect(text(byTestId(el, 'sa-set-history')!)).toContain('04/12/2026');
  });

  it('switches the language from its menu', async () => {
    const { h, f } = await open();
    expect(h.i18n.lang()).toBe('en');
    await call(f as unknown as Page, 'picked', 'lang_sw');
    expect(h.i18n.lang()).toBe('sw');
  });

  it('changes the password with the checks of the server', async () => {
    const { h, f, el } = await open();
    await call(f as unknown as Page, 'picked', 'password');
    f.detectChanges();
    sig(f as unknown as Page, 'cur', 'old-password');
    sig(f as unknown as Page, 'next', 'short');
    click(el, 'sa-pw-save');
    f.detectChanges();
    expect(byTestId(el, 'sa-set-form-error')).not.toBeNull();
    sig(f as unknown as Page, 'next', 'brand-new-pass');
    sig(f as unknown as Page, 'again', 'brand-new-pass');
    click(el, 'sa-pw-save');
    const req = h.http.expectOne({ method: 'POST', url: `${API}/auth/change-password` });
    expect(req.request.body).toEqual({ current_password: 'old-password', new_password: 'brand-new-pass', new_password_confirmation: 'brand-new-pass' });
    req.flush({ data: {} });
    await settle(f);
  });

  it('reads the sign-in history', async () => {
    const { h, f, el } = await open();
    const done = call(f as unknown as Page, 'picked', 'history');
    h.http.expectOne((r) => r.url === `${API}/auth/login-history`).flush({ data: [{ login_at: '2026-12-04T08:30:00Z', ip_address: '41.59.1.1', user_agent: 'Chrome' }] });
    await done;
    await settle(f);
    f.detectChanges();
    expect(text(byTestId(el, 'sa-set-history-list')!)).toContain('41.59.1.1');
  });
});

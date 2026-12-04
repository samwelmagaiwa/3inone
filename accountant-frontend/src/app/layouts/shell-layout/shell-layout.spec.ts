import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { environment } from '../../../environments/environment';
import { GroupsContext } from '../../core/groups/groups-context.service';
import { byTestId, configure, settle, text, toasts } from '../../testing';
import { ShellLayout } from './shell-layout';

async function open(who = {}, notifications: { id: number; title: string; body: string; read_at: string | null; created_at: string; type: string }[] = []) {
  const h = configure(who);
  const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  const fixture = TestBed.createComponent(ShellLayout);
  fixture.detectChanges();
  // the shop's bell (Groups asks for none)
  h.http.match(`${environment.apiUrl}/inventory/notifications`).forEach((r) => r.flush({ data: notifications, meta: { unread_count: notifications.filter((n) => !n.read_at).length } }));
  await settle(fixture);

  return { h, navigate, fixture, el: fixture.nativeElement as HTMLElement };
}

/** The work pages of the menu (the assistant, which is for everyone, has its own test below). */
const nav = (el: HTMLElement) => Array.from(el.querySelectorAll('.sidebar-nav a.nav-item .nav-label')).map((e) => text(e as HTMLElement)).filter((l) => l !== 'AI assistant' && l !== 'Msaidizi wa AI');

describe('the frame', () => {
  it('shows only the pages this person\'s rights open, in the template\'s sidebar', async () => {
    const { el } = await open();
    expect(nav(el)).toEqual(['This month', 'Goods by branch', 'Sales by branch', 'Sales', 'Customers & credit', 'Debts', 'Expenses']);
    expect(el.querySelector('aside.sidebar')).not.toBeNull();
  });

  it('has a labelled AI assistant button in the top bar and a menu entry, for everyone, even with no rights', async () => {
    const full = await open();
    const chip = full.el.querySelector('[data-testid="header-ai"]') as HTMLAnchorElement;
    expect(text(chip)).toBe('AI assistant');
    expect(chip.getAttribute('href')).toBe('/assistant');
    expect(chip.getAttribute('aria-label')).toBe('AI assistant');
    expect(Array.from(full.el.querySelectorAll('.sidebar-nav a.nav-item .nav-label')).map((e) => text(e as HTMLElement))).toContain('AI assistant');

    TestBed.resetTestingModule();
    const none = await open({ permissions: [] });
    expect(text(none.el.querySelector('[data-testid="header-ai"]') as HTMLElement)).toBe('AI assistant');
  });

  it('asks for the plan only when the person belongs to a business (no business, no plan, no failed request)', async () => {
    const withBusiness = await open();
    withBusiness.h.http.expectOne(`${environment.apiUrl}/business/subscription`);

    TestBed.resetTestingModule();
    const without = await open({ business: '' });
    without.h.http.expectNone(`${environment.apiUrl}/business/subscription`);
  });

  it('offers a choice of branch in the top bar only when the business has branches, and choosing one is remembered and sent to the server', async () => {
    localStorage.clear();
    const none = await open();
    none.h.http.expectOne(`${environment.apiUrl}/inventory/branches`).flush({ data: [] });
    await settle(none.fixture);
    expect(none.el.querySelector('[data-testid="header-branch"]')).toBeNull();

    TestBed.resetTestingModule();
    localStorage.clear();
    const some = await open();
    some.h.http.expectOne(`${environment.apiUrl}/inventory/branches`).flush({ data: [{ id: 4, name: 'Kariakoo', address: null, phone: null, active: true }, { id: 5, name: 'Off', address: null, phone: null, active: false }] });
    await settle(some.fixture);
    const select = some.el.querySelector('[data-testid="header-branch"]') as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => text(o as HTMLElement))).toEqual(['All branches', 'Kariakoo']);

    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    select.value = '4';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(some.fixture);
    expect(localStorage.getItem('accountant_branch_1_inventory')).toBe('4');
    expect(navigate).toHaveBeenCalled();
  });

  it('fewer rights, fewer pages', async () => {
    const some = await open({ permissions: ['inv_view_expenses'] });
    expect(nav(some.el)).toEqual(['Expenses']);
  });

  it('no rights at all says so instead of showing an empty menu', async () => {
    const none = await open({ permissions: [] });
    expect(nav(none.el)).toEqual([]);
    expect(text(none.el.querySelector('.sidebar-nav') as HTMLElement)).toContain('Nothing to open yet');
  });

  it('shows the business and the person', async () => {
    const { el } = await open();
    expect(text(el.querySelector('.sidebar-logo-text') as HTMLElement)).toContain('Mama Shop');
    expect(text(el.querySelector('.profile-name') as HTMLElement)).toBe('Amina Hassan');
  });

  it('the shop / salon switch is not shown to someone who works in one service only', async () => {
    const one = await open();
    expect(one.el.querySelector('.svc-switch')).toBeNull();
  });

  it('for someone who works in both the switch changes what the menu offers', async () => {
    const both = await open({ services: ['inventory', 'salon'] });
    expect(both.el.querySelector('.svc-switch')).not.toBeNull();
    const buttons = Array.from(both.el.querySelectorAll('.svc-btn')) as HTMLButtonElement[];
    expect(buttons.map((b) => text(b))).toEqual(['Shop', 'Salon']);

    buttons[1].click();
    both.h.http.expectOne(`${environment.apiUrl}/inventory/notifications`).flush({ data: [], meta: { unread_count: 0 } });
    await settle(both.fixture);
    expect(both.h.auth.service()).toBe('salon');
    expect(nav(both.el)).toEqual(['Salon dashboard', 'All service details', 'All goods details', 'Sales', 'Customers & credit', 'Debts', 'Expenses', 'Units']);
    expect(both.navigate).toHaveBeenCalledWith(['/dashboard']);
  });

  it('the language button switches the menu between Swahili and English', async () => {
    const { h, fixture, el } = await open();
    (el.querySelector('button.top-chip') as HTMLButtonElement).click();
    await settle(fixture);

    expect(h.i18n.lang()).toBe('sw');
    expect(nav(el)).toEqual(['Mwezi huu', 'Bidhaa kwa tawi', 'Mauzo kwa tawi', 'Mauzo', 'Wateja na mikopo', 'Madeni', 'Matumizi']);
    expect(document.documentElement.lang).toBe('sw');
  });

  it('the bell shows how many messages are new, lists them, and marks one read when it is opened', async () => {
    const now = new Date().toISOString();
    const items = [
      { id: 1, type: 'x', title: 'The October report is ready', body: 'Profit TSh 5,000', read_at: null, created_at: now },
      { id: 2, type: 'x', title: 'Old news', body: 'Already read', read_at: now, created_at: now },
    ];
    const { h, fixture, el } = await open({}, items);
    expect(text(el.querySelector('.bell-badge') as HTMLElement)).toBe('1');

    (el.querySelector('.bell-btn') as HTMLButtonElement).click();
    h.http.expectOne(`${environment.apiUrl}/inventory/notifications`).flush({ data: items, meta: { unread_count: 1 } });
    await settle(fixture);
    const panel = text(el.querySelector('.bell-panel') as HTMLElement);
    expect(panel).toContain('The October report is ready');
    expect(panel).toContain('Old news');

    (el.querySelector('.bell-item--unread') as HTMLButtonElement).click();
    expect(h.http.expectOne(`${environment.apiUrl}/inventory/notifications/1/read`).request.method).toBe('POST');
    await settle(fixture);
    expect(el.querySelector('.bell-badge')).toBeNull();
  });

  it('a message opens the page where it is acted on: an expense to approve opens Expenses at that expense', async () => {
    const now = new Date().toISOString();
    const items = [
      { id: 7, type: 'salon_expense_pending', title: 'An expense is waiting', body: 'Daudi: 3,000 TSh', read_at: null, created_at: now, data: { expense_id: 33 } },
      { id: 8, type: 'salon_dayoff_request', title: 'A day off is asked for', body: 'Amos', read_at: null, created_at: now, data: { request_id: 4 } },
    ];
    const { h, navigate, fixture, el } = await open({}, items);
    (el.querySelector('.bell-btn') as HTMLButtonElement).click();
    h.http.expectOne(`${environment.apiUrl}/inventory/notifications`).flush({ data: items, meta: { unread_count: 2 } });
    await settle(fixture);

    (el.querySelectorAll('.bell-item--unread')[0] as HTMLButtonElement).click();
    expect(navigate).toHaveBeenCalledWith(['/expenses'], { queryParams: { focus: '33' } });
    h.http.expectOne(`${environment.apiUrl}/inventory/notifications/7/read`).flush({});
    await settle(fixture);

    // one only the phone app handles says so, and is still marked read
    navigate.mockClear();
    (el.querySelector('.bell-btn') as HTMLButtonElement).click();
    h.http.match(`${environment.apiUrl}/inventory/notifications`).forEach((r) => r.flush({ data: items.map((n) => (n.id === 7 ? { ...n, read_at: now } : n)), meta: { unread_count: 1 } }));
    await settle(fixture);
    (el.querySelector('.bell-item--unread') as HTMLButtonElement).click();
    expect(navigate).not.toHaveBeenCalled();
    h.http.expectOne(`${environment.apiUrl}/inventory/notifications/8/read`).flush({});
    await settle(fixture);
    expect(toasts().join(' ')).toContain('phone app');
  });

  it('signing out asks first; "no" keeps the person signed in', async () => {
    const { h, fixture, el } = await open();
    const logout = vi.spyOn(h.auth, 'logout').mockImplementation(() => undefined);

    h.confirmAnswer.value = false;
    (el.querySelector('.signout-btn') as HTMLButtonElement).click();
    await settle(fixture);
    expect(logout).not.toHaveBeenCalled();

    h.confirmAnswer.value = true;
    (el.querySelector('.signout-btn') as HTMLButtonElement).click();
    await settle(fixture);
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('"My profile" says in words what the person can do, not codes', async () => {
    const { fixture, el } = await open({ permissions: ['inv_view_reports', 'inv_view_credit'] });
    (el.querySelector('.profile-btn') as HTMLButtonElement).click();
    await settle(fixture);
    (el.querySelector('.pm-item') as HTMLButtonElement).click();
    await settle(fixture);

    const modal = Array.from(el.querySelectorAll('app-modal-dialog')).map((m) => text(m as HTMLElement)).join(' ');
    expect(modal).toContain('See the reports page');
    expect(modal).toContain('See and write down debts');
    expect(modal).not.toContain('inv_view_reports');
  });

  describe('changing my own password, from the profile menu, whenever I want', () => {
    async function openForm(who = { role: 'admin', services: ['salon'] }) {
      const opened = await open(who);
      (opened.el.querySelector('.profile-btn') as HTMLButtonElement).click();
      await settle(opened.fixture);
      (opened.el.querySelector('[data-testid="pm-password"]') as HTMLButtonElement).click();
      await settle(opened.fixture);
      return opened;
    }
    const fill = (el: HTMLElement, id: string, v: string) => {
      const i = el.querySelector(`[data-testid="${id}"]`) as HTMLInputElement;
      i.value = v;
      i.dispatchEvent(new Event('input'));
    };
    const save = (el: HTMLElement) => (el.querySelector('[data-testid="pw-save"]') as HTMLButtonElement).click();
    const problem = (el: HTMLElement) => text(el.querySelector('[data-testid="pw-problem"]') as HTMLElement);

    it('checks before asking the server: the current one, 8 or more, the same twice, not the old one', async () => {
      const { h, fixture, el } = await openForm();
      expect(el.querySelector('[data-testid="pw-form"]')).not.toBeNull();
      save(el);
      await settle(fixture);
      expect(problem(el)).toBe('Write the password you use now.');
      fill(el, 'pw-current', 'OLDPASS1');
      fill(el, 'pw-new', 'short');
      save(el);
      await settle(fixture);
      expect(problem(el)).toBe('The new password needs 8 or more characters.');
      fill(el, 'pw-new', 'NewSecret9');
      fill(el, 'pw-again', 'NewSecret8');
      save(el);
      await settle(fixture);
      expect(problem(el)).toBe('The two new passwords are not the same.');
      fill(el, 'pw-new', 'OLDPASS1');
      fill(el, 'pw-again', 'OLDPASS1');
      save(el);
      await settle(fixture);
      expect(problem(el)).toBe('Choose a password different from the one you use now.');
      h.http.expectNone((r) => r.url.endsWith('/auth/change-password'));
    });

    it('sends the current and the new one, closes and says it is saved', async () => {
      const { h, fixture, el } = await openForm();
      fill(el, 'pw-current', 'OLDPASS1');
      fill(el, 'pw-new', 'NewSecret9');
      fill(el, 'pw-again', 'NewSecret9');
      save(el);
      const req = h.http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/auth/change-password'));
      expect(req.request.body).toEqual({ current_password: 'OLDPASS1', new_password: 'NewSecret9', new_password_confirmation: 'NewSecret9' });
      req.flush({ success: true });
      await settle(fixture);
      expect(el.querySelector('[data-testid="pw-form"]')).toBeNull();
    });

    it('a wrong current password is said plainly, and the form stays open', async () => {
      const { h, fixture, el } = await openForm();
      fill(el, 'pw-current', 'WRONGPAS');
      fill(el, 'pw-new', 'NewSecret9');
      fill(el, 'pw-again', 'NewSecret9');
      save(el);
      h.http.expectOne((r) => r.url.endsWith('/auth/change-password')).flush(
        { message: 'Current password is incorrect.', errors: { current_password: ['wrong'] } }, { status: 422, statusText: 'Unprocessable' });
      await settle(fixture);
      expect(problem(el)).toBe('The current password is not correct.');
      expect(el.querySelector('[data-testid="pw-form"]')).not.toBeNull();
    });

    it('is offered to everyone signed in, a shop worker too', async () => {
      const { el } = await openForm({ role: 'sales_officer', services: ['inventory'] } as never);
      expect(el.querySelector('[data-testid="pw-form"]')).not.toBeNull();
    });

    it('the salon accountant changes her own password too, with only her own rights', async () => {
      const { h, fixture, el } = await openForm({ role: 'accountant', services: ['salon'], permissions: ['inv_view_expenses', 'inv_manage_expenses'] } as never);
      fill(el, 'pw-current', 'AccPass11');
      fill(el, 'pw-new', 'AccNew999');
      fill(el, 'pw-again', 'AccNew999');
      save(el);
      const req = h.http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/auth/change-password'));
      expect(req.request.body).toEqual({ current_password: 'AccPass11', new_password: 'AccNew999', new_password_confirmation: 'AccNew999' });
      req.flush({ success: true });
      await settle(fixture);
      expect(el.querySelector('[data-testid="pw-form"]')).toBeNull();
    });
  });

  it('there is a help window written for someone new to computers', async () => {
    const { fixture, el } = await open();
    (el.querySelector('.sidebar-nav button.nav-item') as HTMLButtonElement).click();
    await settle(fixture);

    const modals = Array.from(el.querySelectorAll('app-modal-dialog')).map((m) => text(m as HTMLElement)).join(' ');
    expect(modals).toContain('You do not need to know computers');
    expect(modals).toContain('Sign out');
    expect(modals).toContain('Nothing you do here can be lost');
  });
});

describe('the menu of the business admin, on a phone and on a computer', () => {
  const ADMIN = { role: 'admin', name: 'Mary Owner', services: ['salon' as const], permissions: ['inv_view_products', 'inv_create_sales', 'inv_view_credit', 'inv_view_reports', 'inv_view_dashboard', 'inv_view_kind_details', 'inv_view_expenses', 'inv_manage_settings', 'inv_salon_appointments', 'inv_salon_stylists', 'inv_salon_money', 'inv_salon_team'] };

  it('the hamburger button opens the whole menu as a drawer on a phone, and closes it again', async () => {
    const { fixture, el } = await open(ADMIN);
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(375);
    const aside = el.querySelector('aside.sidebar') as HTMLElement;
    expect(aside.classList.contains('sidebar--open')).toBe(false);

    (el.querySelector('[data-testid=menu-toggle]') as HTMLButtonElement).click();
    await settle(fixture);
    expect(aside.classList.contains('sidebar--open')).toBe(true);
    expect(aside.classList.contains('sidebar--collapsed')).toBe(false); // the drawer shows the names, not only icons

    (el.querySelector('.mobile-overlay') as HTMLElement).click(); // a tap outside closes it
    await settle(fixture);
    expect(aside.classList.contains('sidebar--open')).toBe(false);
  });

  it('on a computer the same button only narrows the menu to icons', async () => {
    const { fixture, el } = await open(ADMIN);
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1440);
    (el.querySelector('[data-testid=menu-toggle]') as HTMLButtonElement).click();
    await settle(fixture);
    const aside = el.querySelector('aside.sidebar') as HTMLElement;
    expect(aside.classList.contains('sidebar--collapsed')).toBe(true);
    expect(aside.classList.contains('sidebar--open')).toBe(false);
  });

  it('on a laptop or a zoomed screen (900 px) the menu stays beside the page: the button narrows it, it never slides over the page', async () => {
    const { fixture, el } = await open(ADMIN);
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(900);
    const aside = el.querySelector('aside.sidebar') as HTMLElement;
    (el.querySelector('[data-testid=menu-toggle]') as HTMLButtonElement).click();
    await settle(fixture);
    expect(aside.classList.contains('sidebar--open')).toBe(false);
    expect(el.querySelector('.mobile-overlay')).toBeNull(); // no cover over the page
  });

  it('a drawer opened on a phone closes when the window grows wider, and with Escape', async () => {
    const { fixture, el } = await open(ADMIN);
    const width = vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(375);
    const aside = el.querySelector('aside.sidebar') as HTMLElement;
    const toggle = el.querySelector('[data-testid=menu-toggle]') as HTMLButtonElement;
    toggle.click();
    await settle(fixture);
    expect(aside.classList.contains('sidebar--open')).toBe(true);

    width.mockReturnValue(1100);
    window.dispatchEvent(new Event('resize'));
    await settle(fixture);
    expect(aside.classList.contains('sidebar--open')).toBe(false);

    width.mockReturnValue(375);
    toggle.click();
    await settle(fixture);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await settle(fixture);
    expect(aside.classList.contains('sidebar--open')).toBe(false);
  });

  it("lists the phone's menus that the web does not have yet, marked as on the phone, for the rights held", async () => {
    const { el } = await open(ADMIN);
    expect(text(el.querySelector('[data-testid=nav-phone-title]') as HTMLElement)).toBe('On the phone');
    for (const k of ['offers']) expect(el.querySelector(`[data-testid=nav-phone-${k}]`)).not.toBeNull();
    expect(el.querySelector('[data-testid=nav-phone-feedback]')).toBeNull(); // a real page now
    expect(el.querySelector('[data-testid=nav-phone-money]')).toBeNull(); // Money is a real page now
    expect(nav(el)).toContain('Money');
    expect(text(el.querySelector('[data-testid=nav-phone-offers]') as HTMLElement)).toContain('Phone');
    expect(el.querySelector('[data-testid=nav-phone-offers]')!.tagName).toBe('SPAN'); // not a link: nothing to open yet
    expect(el.querySelector('[data-testid=nav-phone-appointments]')).toBeNull(); // real pages now
    expect(el.querySelector('[data-testid=nav-phone-stylists]')).toBeNull();
    expect(el.querySelector('[data-testid=nav-phone-team]')).toBeNull();
    expect(el.querySelector('[data-testid=nav-phone-rebook]')).toBeNull();
    expect(el.querySelector('[data-testid=nav-phone-business]')).toBeNull();
    expect(el.querySelector('[data-testid=nav-phone-settings]')).toBeNull();
  });

  it('the accountant is not shown the phone-only list', async () => {
    const { el } = await open({ ...ADMIN, role: 'accountant' });
    expect(el.querySelector('[data-testid=nav-phone-title]')).toBeNull();
  });

  it('the business admin sees the dark teal colours of the phone', async () => {
    const { el } = await open(ADMIN);
    expect(el.querySelector('.shell-wrap')!.classList.contains('theme-phone')).toBe(true);
  });

  it('the accountant sees the same dark teal colours as the business admin', async () => {
    const { el } = await open({ ...ADMIN, role: 'accountant' });
    expect(el.querySelector('.shell-wrap')!.classList.contains('theme-phone')).toBe(true);
  });

  it('other staff keep the light look', async () => {
    const { el } = await open({ ...ADMIN, role: 'sales_officer' });
    expect(el.querySelector('.shell-wrap')!.classList.contains('theme-phone')).toBe(false);
  });

  it('the dashboard is called the salon dashboard in a salon', async () => {
    const { el } = await open(ADMIN);
    expect(nav(el)).toContain('Salon dashboard');
  });
});

describe('the look of Groups (Vikundi)', () => {
  it('a group leader (not the business admin) gets the dark teal look in Groups, as on the phone; shop staff keep the light look', async () => {
    const leader = await open({ role: 'group_member', roleLabel: 'Member', services: ['groups'], permissions: [] });
    expect(leader.el.querySelector('.shell-wrap')!.classList.contains('theme-phone')).toBe(true);
    // the app's name is the group's, never "Accountant", for a leader in Groups
    expect(text(leader.el.querySelector('.sidebar-logo-name') as HTMLElement)).toBe('3inone Groups');

    TestBed.resetTestingModule();
    const staff = await open({ role: 'sales_officer', roleLabel: 'Sales officer', services: ['inventory'] });
    expect(staff.el.querySelector('.shell-wrap')!.classList.contains('theme-phone')).toBe(false);
    expect(text(staff.el.querySelector('.sidebar-logo-name') as HTMLElement)).toBe('3inone');

    TestBed.resetTestingModule();
    const accountant = await open();
    expect(text(accountant.el.querySelector('.sidebar-logo-name') as HTMLElement)).toBe('3inone Accountant');
  });
});

describe('Groups asks nothing of the shop', () => {
  it('the frame of a group leader never calls the shop bell, branches or settings (they were refused as forbidden)', async () => {
    const leader = await open({ role: 'group_member', roleLabel: 'Member', services: ['groups'], permissions: [] });
    const shop = (r: { url: string }) => r.url.includes('/inventory/');
    expect(leader.h.http.match(shop)).toEqual([]);
    await settle(leader.fixture);
    expect(leader.h.http.match(shop)).toEqual([]);
  });

  it('loads the leader’s group rights on any page, so the menu is full even when the assistant is opened first', async () => {
    const leader = await open({ role: 'group_member', roleLabel: 'Member', services: ['groups'], permissions: [] });
    leader.h.http.expectOne(`${environment.apiUrl}/groups/me`).flush({ data: { rights: ['view_members', 'view_finance'], is_owner: false, member: { id: 1 }, can_switch_view: true } });
    await settle(leader.fixture);
    expect(nav(leader.el).length).toBeGreaterThan(1);
  });
});

describe('the breadcrumb', () => {
  it('names the page itself, not another page whose address starts the same ("/groups/members" is Members, not My account)', async () => {
    const leader = await open({ role: 'group_member', roleLabel: 'Member', services: ['groups'], permissions: [] });
    const shell = leader.fixture.componentInstance as unknown as { currentUrl: { set(v: string): void }; breadcrumb(): string };
    shell.currentUrl.set('/groups/members?page=2');
    expect(shell.breadcrumb()).toBe('Members');
    shell.currentUrl.set('/groups/me');
    expect(shell.breadcrumb()).toBe('My account');
    shell.currentUrl.set('/sales/new');
    expect(shell.breadcrumb()).toBe('Sales');
  });
});

describe('the ME switch (Groups)', () => {
  it('is offered to a leader in Groups, and to nobody in the shop', async () => {
    const leader = await open({ role: 'group_member', roleLabel: 'Member', services: ['groups'], permissions: [] });
    TestBed.inject(GroupsContext).me.set({ can_switch_view: true, rights: [] });
    await settle(leader.fixture);
    expect(text(leader.el.querySelector('[data-testid="header-me"]') as HTMLElement)).toBe('ME');

    TestBed.inject(GroupsContext).me.set({ can_switch_view: false, rights: [] });
    await settle(leader.fixture);
    expect(leader.el.querySelector('[data-testid="header-me"]')).toBeNull();

    TestBed.resetTestingModule();
    const staff = await open();
    expect(staff.el.querySelector('[data-testid="header-me"]')).toBeNull();
  });
});

describe('the SMS chip in the top bar', () => {
  it('says how many were used and how many are left, or only the used ones without a limit', async () => {
    const usage = (limit: number | null, remaining: number | null) => ({ data: { used: 21, limit, remaining, percent: 0, blocked: false, warned: false, counted_in: 'parts' } });
    const owner = { role: 'admin', services: ['salon'] };

    let o = await open(owner);
    o.h.http.match(`${environment.apiUrl}/business/sms-usage`).forEach((r) => r.flush(usage(2941, 2920)));
    await settle(o.fixture);
    expect(text(byTestId(o.el, 'header-sms-badge')!)).toBe('21 used · 2,920 left');

    TestBed.resetTestingModule();
    o = await open(owner);
    o.h.http.match(`${environment.apiUrl}/business/sms-usage`).forEach((r) => r.flush(usage(null, null)));
    await settle(o.fixture);
    expect(text(byTestId(o.el, 'header-sms-badge')!)).toBe('21 used');
  });
});

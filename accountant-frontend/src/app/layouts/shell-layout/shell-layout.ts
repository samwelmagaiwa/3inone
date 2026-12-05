import { HttpClient } from '@angular/common/http';
import { SmsUsage, readSmsUsage } from '../../pages/sms-usage/sms-usage';
import { NgTemplateOutlet } from '@angular/common';
import { Component, HostListener, OnDestroy, computed, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { filter, firstValueFrom } from 'rxjs';

import { environment } from '../../../environments/environment';
import { AccountantApi } from '../../core/accountant-api.service';
import { AuthService } from '../../core/auth.service';
import { GroupsContext } from '../../core/groups/groups-context.service';
import { BranchesService } from '../../core/branches.service';
import { serverDate, serverMessage } from '../../core/format';
import { I18nService } from '../../core/i18n.service';
import { ConfirmService } from '../../core/services/confirm.service';
import { IdleService } from '../../core/idle.service';
import { HeaderSlotService } from '../../core/services/header-slot.service';
import { ToastService } from '../../core/services/toast.service';
import { AppNotification, ServiceName } from '../../core/models';
import { NAV, NavItem, allowedPages, phoneOnlyPages } from '../../core/nav';
import { PHONE_ONLY_NOTIFICATIONS, notificationTarget } from '../../core/notification-target';
import { ModalDialogComponent } from '../../shared/components/modal-dialog/modal-dialog';

/** Narrower than this is a phone: the only width where the menu slides OVER the page (see the 767px rules in the template). */
const PHONE_MAX = 768;

/**
 * The frame around every signed-in page: the sidebar (only the pages this person may open), the top bar (search, language,
 * the shop/salon switch when they work in both, the bell, their menu) and the page itself.
 */
@Component({
  selector: 'app-shell-layout',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, FormsModule, NgTemplateOutlet, ModalDialogComponent],
  templateUrl: './shell-layout.html',
})
export class ShellLayout implements OnDestroy {
  protected readonly auth = inject(AuthService);
  protected readonly slot = inject(HeaderSlotService);
  private readonly idle = inject(IdleService);
  protected readonly i18n = inject(I18nService);
  protected readonly toastService = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly api = inject(AccountantApi);
  private readonly http = inject(HttpClient);
  protected readonly branches = inject(BranchesService);
  private readonly router = inject(Router);
  protected readonly groups = inject(GroupsContext);
  protected readonly meBusy = signal(false);

  /** The name at the top of the menu: the accountant's app, the group's (Vikundi), or plain 3inone for everyone else. */
  protected readonly appName_ = computed(() => {
    if ((this.auth.user()?.role ?? '').toLowerCase() === 'accountant') return this.i18n.t('brand.accountant');
    if (this.auth.service() === 'groups') return this.i18n.t('brand.groups');
    if (this.auth.service() === 'platform') return this.i18n.t('brand.platform');
    return environment.appName;
  });
  protected get appName(): string {
    return this.appName_();
  }

  /** The pages in each part of the sidebar. */
  protected readonly pages = computed(() => {
    this.auth.service(); // the list changes when the person switches between shop and salon
    // While the person is choosing which service to open, no menu is shown: it would belong to a service they have not chosen yet.
    if (/^\/services(\/|$)/.test(this.currentUrl().split(/[?#]/)[0])) return [];

    return allowedPages(this.auth);
  });
  protected readonly overview = computed(() => this.pages().filter((p) => p.group === 'overview'));
  protected readonly money = computed(() => this.pages().filter((p) => p.group === 'money'));
  /** The platform's menu (the super admin): its pages in five parts, in this order. */
  protected readonly platformGroups = computed(() => {
    if (this.auth.service() !== 'platform') return [];
    const parts: { key: NavItem['group']; title: string }[] = [
      { key: 'sa_main', title: 'nav.group.sa_main' },
      { key: 'sa_business', title: 'nav.group.sa_business' },
      { key: 'sa_people', title: 'nav.group.sa_people' },
      { key: 'sa_sms', title: 'nav.group.sa_sms' },
      { key: 'sa_system', title: 'nav.group.sa_system' },
    ];

    return parts.map((g) => ({ ...g, items: this.pages().filter((p) => p.group === g.key) })).filter((g) => g.items.length);
  });
  protected readonly helpPages = computed(() => this.pages().filter((p) => p.group === 'help'));
  /**
   * The business admin and the accountant see every page in the phone app's own look (dark teal glass): the same pages in the same colours
   * for both. Other staff keep the light look.
   */
  protected readonly phoneTheme = computed(() => {
    // Groups (Vikundi) is dark teal on the phone for everyone (the owner and the group's leaders alike), so it is here too.
    if (this.auth.service() === 'groups' || this.auth.service() === 'platform') return true;
    // The platform's owner sees every service in the same dark look.
    if (this.auth.isSuperAdmin()) return true;

    return this.auth.isBusinessAdmin() || (this.auth.user()?.role ?? '').toLowerCase() === 'accountant';
  });
  /** The business admin also sees the phone's menus that the web does not have yet, marked as such. */
  protected readonly phoneOnly = computed(() => {
    this.auth.service();

    return phoneOnlyPages(this.auth);
  });

  /** A page's name in the menu: a salon sees "Services & goods" where a shop sees "Products". */
  protected label(item: NavItem): string {
    return this.i18n.t(this.auth.service() === 'salon' && item.salonLabelKey ? item.salonLabelKey : item.labelKey);
  }

  protected readonly sidebarOpen = signal(false); // phone drawer
  /** Icons only. A computer screen that shows less than 1366 px starts with the narrow menu so the pages have the room (the button opens it). */
  /**
   * The menu narrowed to icons. A laptop (or a screen zoomed to 125-150%) starts narrowed, so the page keeps its room; the menu
   * then always sits BESIDE the page and pushes it, never over it (only a phone gets the sliding drawer).
   */
  protected readonly sidebarCollapsed = signal(typeof window !== 'undefined' && window.innerWidth >= PHONE_MAX && window.innerWidth < 1366);
  protected readonly profileOpen = signal(false);
  protected readonly searchQuery = signal('');
  protected readonly searchOpen = signal(false);
  protected readonly currentUrl = signal(this.router.url);
  protected readonly showProfile = signal(false);
  protected readonly showHelp = signal(false);
  // change my password (from the profile menu)
  protected readonly showPassword = signal(false);
  protected readonly pwBusy = signal(false);
  protected readonly pwProblem = signal('');
  protected pwCurrent = '';
  protected pwNew = '';
  protected pwAgain = '';

  // the bell
  protected readonly notifications = signal<AppNotification[]>([]);
  protected readonly unreadCount = signal(0);
  protected readonly bellOpen = signal(false);
  // the business owner's SMS counter beside the bell (null = not the owner, or not read yet)
  protected readonly sms = signal<SmsUsage | null>(null);
  /** The top bar's SMS chip: how many were used and how many are left ("21 used · 2,920 left"), or only the used ones without a limit. */
  protected readonly smsBadgeText = computed(() => {
    const u = this.sms();
    if (!u) return '';
    const n = (x: number) => x.toLocaleString('en-US');
    return u.limit === null ? this.i18n.t('sms.chip.used', n(u.used)) : this.i18n.t('sms.chip.left', n(u.used), n(u.remaining ?? Math.max(0, u.limit - u.used)));
  });
  private bellTimer: ReturnType<typeof setInterval> | null = null;
  private payTimer: ReturnType<typeof setInterval> | null = null;

  protected readonly user = computed(() => this.auth.user()!);

  // the business's plan: a warning as the end comes near, and a cover while the server holds the business back
  protected readonly blocked = this.auth.blocked;
  protected readonly checking = signal(false);
  protected readonly stillUnpaid = signal(false);
  protected readonly planBanner = computed(() => {
    const s = this.auth.subscription();
    if (!s || this.blocked()) return null;
    if (s.status === 'expiring') return { tone: 'warn', text: this.i18n.t('sub.expiring', s.days_left ?? 0) };
    if (s.status === 'grace') return { tone: 'warn', text: this.i18n.t('sub.grace') };
    if (s.status === 'expired') return { tone: 'bad', text: this.i18n.t('sub.expired') };
    return null;
  });
  protected readonly payPhone = computed(() => this.auth.subscription()?.contact_phone ?? '');
  protected readonly initials = computed(() => (this.user().name || '?').trim().slice(0, 2).toUpperCase());
  protected readonly serviceNames: Record<ServiceName, string> = { inventory: 'service.inventory', salon: 'service.salon', groups: 'service.groups', platform: 'service.platform' };

  /** The salon's service and goods details pages carry their own bar (tabs, search, the date): no breadcrumb row above them. */
  protected readonly noCrumb = computed(() => /^\/(salon\/(services|goods)-details|late)(\/|$)/.test(this.currentUrl().split(/[?#]/)[0]));

  protected readonly breadcrumb = computed(() => {
    // the page whose address is this one, or the longest that holds it as a whole folder ("/groups/members" is not "/groups/me")
    const url = this.currentUrl().split(/[?#]/)[0];
    const page = NAV.filter((n) => url === n.path || url.startsWith(n.path.endsWith('/') ? n.path : n.path + '/'))
      .sort((a, b) => b.path.length - a.path.length)[0];
    return page ? this.label(page) : this.i18n.t('nav.welcome');
  });

  protected readonly today = computed(() => new Date().toLocaleDateString(this.i18n.locale(), { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }));

  /** Every page this person can open, found by what they type in the box above the page. */
  protected readonly searchResults = computed(() => {
    const q = this.searchQuery().toLowerCase().trim();
    if (!q) return [];
    return this.pages()
      .filter((p) => `${this.i18n.t(p.labelKey)} ${this.i18n.t(p.hintKey)}`.toLowerCase().includes(q))
      .slice(0, 6);
  });

  constructor() {
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd)).subscribe((e) => {
      this.currentUrl.set((e as NavigationEnd).urlAfterRedirects);
      this.sidebarOpen.set(false);
    });
    if (typeof window !== 'undefined') {
      // ten minutes of doing nothing signs the person out (keeping where they were)
      this.idle.start();
      void this.loadNotifications();
      void this.loadSms();
      void this.auth.refreshRights();
      void this.loadSubscription();
      void this.loadBranches();
      // Groups: the person's office rights fill the menu on EVERY page (opening the assistant first left the menu empty)
      if (this.auth.service() === 'groups') void this.groups.ensure();
      this.bellTimer = setInterval(() => {
        void this.loadNotifications();
        void this.loadSms();
        void this.auth.refreshRights();
      }, 60_000);
      // while the business is held back for an unpaid plan, ask again now and then: the cover goes by itself once a payment is recorded
      this.payTimer = setInterval(() => {
        if (this.blocked()) void this.recheckPlan(false);
      }, 30_000);
    }
  }

  ngOnDestroy(): void {
    this.idle.stop();
    if (this.bellTimer) clearInterval(this.bellTimer);
    if (this.payTimer) clearInterval(this.payTimer);
  }

  /** The branches this business has, for the choice in the top bar. A person who may not see them (or a business with none) simply gets no choice. */
  protected async loadBranches(): Promise<void> {
    // a group has no shop branches (and the platform none): asking the shop's server only earns a "forbidden"
    if (this.auth.service() === 'groups' || this.auth.service() === 'platform') {
      this.branches.list.set([]);
      return;
    }
    try {
      const all = (await firstValueFrom(this.branches.branches())).filter((b) => b.active);
      this.branches.list.set(all);
      const chosen = this.branches.selected();
      if (chosen !== null && !all.some((b) => b.id === chosen)) this.branches.select(null);
    } catch {
      this.branches.list.set([]);
    }
  }

  /** Look at one branch (or all): every page is drawn again from the server, in that branch. */
  protected chooseBranch(value: string): void {
    this.branches.select(value === '' ? null : Number(value));
    const url = this.router.url;
    void this.router.navigateByUrl('/welcome', { skipLocationChange: true }).then(() => this.router.navigateByUrl(url));
  }

  protected async loadSubscription(): Promise<void> {
    // An account with no business (the platform admin) has no plan: the server would only answer 404, which shows as a red line in the browser console.
    if (!this.user().business) return;
    try {
      const s = await firstValueFrom(this.api.subscription());
      this.auth.subscription.set(s);
      this.auth.blocked.set(s.blocked);
    } catch {
      // no plan information (or no connection): nothing is shown
    }
  }

  /** "I have paid": ask the server at once whether the business is open again. */
  protected async recheckPlan(manual: boolean): Promise<void> {
    if (this.checking()) return;
    if (manual) this.checking.set(true);
    await this.loadSubscription();
    this.checking.set(false);
    this.stillUnpaid.set(manual && this.blocked());
  }

  protected toggleSidebar(): void {
    this.sidebarOpen.update((v) => !v);
  }

  /**
   * Only on a phone (narrower than 768 px) is the menu a drawer that slides in over the page, with a dark cover behind it that closes
   * it. Wider, the menu is part of the page: the same button narrows it to icons or opens it, and the page moves over to make room.
   */
  protected phoneWidth(): boolean {
    return typeof window !== 'undefined' && window.innerWidth < PHONE_MAX;
  }

  /** The window grew past a phone's width (rotated, resized, zoomed out): a drawer left open would cover the page, so it closes. */
  @HostListener('window:resize')
  protected onResize(): void {
    if (this.sidebarOpen() && !this.phoneWidth()) this.sidebarOpen.set(false);
  }

  /** The hamburger button: on a phone it opens (and closes) the whole menu; on a computer it narrows it. */
  protected toggleMenu(): void {
    if (this.phoneWidth()) {
      this.sidebarCollapsed.set(false); // the drawer always shows the names
      this.toggleSidebar();
    } else {
      this.toggleCollapse();
    }
  }

  protected toggleCollapse(): void {
    this.sidebarCollapsed.update((v) => !v);
  }

  protected toggleProfile(): void {
    this.bellOpen.set(false);
    this.profileOpen.update((v) => !v);
  }

  protected openSearchResult(item: NavItem): void {
    void this.router.navigate([item.path]);
    this.searchQuery.set('');
    this.searchOpen.set(false);
  }

  protected searchEnter(): void {
    const first = this.searchResults()[0];
    if (first) this.openSearchResult(first);
  }

  /** ME on or off (Groups): the group is read again in that view, and the person goes to their first page in it. */
  protected async toggleMe(): Promise<void> {
    if (this.meBusy()) return;
    this.meBusy.set(true);
    try {
      await this.groups.setViewAsMember(!this.groups.viewingAsMember());
      await this.router.navigateByUrl('/groups');
    } finally {
      this.meBusy.set(false);
    }
  }

  /** Switch between the shop and the salon (only for people who work in both): the whole app then reads that service. */
  protected switchService(service: ServiceName): void {
    if (this.auth.service() === service) return;
    this.auth.switchService(service);
    void this.loadNotifications();
    // go to the first page of that service; a page the person may not open there would only show an error
    // Groups loads its own rights first: its start page then opens the first page they allow
    const first = service === 'groups' ? '/groups' : service === 'platform' ? '/admin/dashboard' : allowedPages(this.auth)[0]?.path;
    void this.router.navigate([first ?? '/welcome']);
  }

  // ------------------------------------------------------------------ the SMS counter
  /** Read with the bell, for the business owner of a salon / shop only (the server refuses anyone else; the chip then stays away). */
  protected async loadSms(): Promise<void> {
    if (!this.auth.isBusinessAdmin() || !this.auth.sells() || this.auth.service() === 'groups' || this.auth.service() === 'platform') {
      this.sms.set(null);
      return;
    }
    try {
      this.sms.set(readSmsUsage(await firstValueFrom(this.http.get(`${environment.apiUrl}/business/sms-usage`))));
    } catch {
      // a courtesy: the chip keeps what it showed; the next round tries again
    }
  }

  // ------------------------------------------------------------------ the bell
  protected async loadNotifications(): Promise<void> {
    // the platform's owner: the bell lists what waits for them (new requests, plans ending or ended, SMS names to approve)
    if (this.auth.service() === 'platform') {
      await this.loadPlatformBell();
      return;
    }
    // the bell reads the shop's notifications; a group has none there (its waiting work is on the Groups dashboard)
    if (this.auth.service() === 'groups') {
      this.notifications.set([]);
      this.unreadCount.set(0);
      return;
    }
    try {
      const res = await firstValueFrom(this.api.notifications());
      this.notifications.set(res.items);
      this.unreadCount.set(res.unread);
    } catch {
      // the bell stays as it was; the next round tries again
    }
  }

  private daysLeftText(r: Record<string, any>): string {
    const left = Number(r['billing']?.['days_left'] ?? 0);

    return this.i18n.t('sa.days.left', left);
  }

  /** What waits for the platform's owner, as messages: they open the page where it is dealt with. Nothing is stored: it is read again each time. */
  private async loadPlatformBell(): Promise<void> {
    const read = async (path: string, status: string): Promise<{ rows: Record<string, any>[]; count: number }> => {
      try {
        const r = await firstValueFrom(this.http.get<{ data?: Record<string, any>[]; meta?: { counts?: Record<string, number>; pagination?: { total?: number } } }>(`${environment.apiUrl}${path}`, { params: { status, per_page: '5' } }));
        const rows = Array.isArray(r.data) ? r.data : [];

        return { rows, count: r.meta?.pagination?.total ?? rows.length };
      } catch {
        return { rows: [], count: 0 };
      }
    };
    const [regs, ending, ended, senders, down] = await Promise.all([
      read('/admin/registrations', 'pending'),
      read('/admin/businesses', 'expiring'),
      read('/admin/businesses', 'expired'),
      read('/admin/sms-senders', 'pending'),
      read('/admin/sms-senders', 'attention'),
    ]);
    const now = new Date().toISOString();
    let n = 0;
    const make = (type: string, rows: Record<string, any>[], name: (r: Record<string, any>) => string, body: (r: Record<string, any>) => string): AppNotification[] =>
      rows.map((r) => ({ id: ++n, type, title: this.i18n.t('sa.w.' + type.slice(3)), body: body(r), read_at: null, created_at: now, data: { q: name(r) } }));
    const items = [
      ...make('sa_registration', regs.rows, (r) => String(r['business_name'] ?? ''), (r) => String(r['business_name'] ?? '')),
      ...make('sa_ended', ended.rows, (r) => String(r['name'] ?? ''), (r) => String(r['name'] ?? '')),
      ...make('sa_ending', ending.rows, (r) => String(r['name'] ?? ''), (r) => `${r['name'] ?? ''} · ${this.daysLeftText(r)}`),
      ...make('sa_sender', senders.rows, (r) => String(r['name'] ?? ''), (r) => `${r['name'] ?? ''} · ${r['sms_sender']?.['sender_id'] ?? ''}`),
      ...make('sa_sender_down', down.rows, (r) => String(r['name'] ?? ''), (r) => String(r['name'] ?? '')),
    ];
    this.notifications.set(items.slice(0, 30));
    this.unreadCount.set(regs.count + ending.count + ended.count + senders.count + down.count);
  }

  protected toggleBell(): void {
    this.profileOpen.set(false);
    this.bellOpen.update((v) => !v);
    if (this.bellOpen()) void this.loadNotifications();
  }

  /** A message opens the page where what it asks for is done (an expense to approve, a sale to undo ...), marked read on the way. */
  protected async openNotification(n: AppNotification): Promise<void> {
    this.bellOpen.set(false);
    const target = notificationTarget(n);
    if (target) void this.router.navigate([target.path], { queryParams: target.query ?? {} });
    else if (PHONE_ONLY_NOTIFICATIONS.has(n.type)) this.toastService.info(this.i18n.t('bell.phone.only'));
    // the platform's messages are made fresh each time: nothing to mark read on the server
    if (n.read_at || n.type.startsWith('sa_')) return;
    this.notifications.update((l) => l.map((x) => (x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x)));
    this.unreadCount.update((c) => Math.max(0, c - 1));
    try {
      await firstValueFrom(this.api.markNotificationRead(n.id));
    } catch {
      // shown as read until the next refresh
    }
  }

  protected async markAllRead(): Promise<void> {
    if (this.auth.service() === 'platform') return;
    this.notifications.update((l) => l.map((x) => ({ ...x, read_at: x.read_at ?? new Date().toISOString() })));
    this.unreadCount.set(0);
    try {
      await firstValueFrom(this.api.markAllNotificationsRead());
    } catch {
      // ignore
    }
  }

  protected timeAgo(iso: string): string {
    const seconds = Math.max(0, Math.round((Date.now() - (serverDate(iso)?.getTime() ?? Date.now())) / 1000));
    if (seconds < 60) return this.i18n.t('time.now');
    if (seconds < 3600) return this.i18n.t('time.min', Math.floor(seconds / 60));
    if (seconds < 86400) return this.i18n.t('time.hour', Math.floor(seconds / 3600));
    return this.i18n.t('time.day', Math.floor(seconds / 86400));
  }

  // ------------------------------------------------------------------ the person
  protected openProfile(): void {
    this.profileOpen.set(false);
    this.showProfile.set(true);
  }

  protected openPassword(): void {
    this.profileOpen.set(false);
    this.pwCurrent = '';
    this.pwNew = '';
    this.pwAgain = '';
    this.pwProblem.set('');
    this.showPassword.set(true);
  }

  /** The same checks as the server (8 or more, typed twice, not the old one); the server checks the current password and keeps this device signed in. */
  protected async savePassword(): Promise<void> {
    if (this.pwBusy()) return;
    const t = (k: string) => this.i18n.t(k);
    this.pwProblem.set('');
    if (!this.pwCurrent) return this.pwProblem.set(t('pw.err.current'));
    if (this.pwNew.length < 8) return this.pwProblem.set(t('cp.err.short'));
    if (this.pwNew !== this.pwAgain) return this.pwProblem.set(t('cp.err.match'));
    if (this.pwNew === this.pwCurrent) return this.pwProblem.set(t('pw.err.same'));
    this.pwBusy.set(true);
    try {
      await firstValueFrom(this.http.post(`${environment.apiUrl}/auth/change-password`, { current_password: this.pwCurrent, new_password: this.pwNew, new_password_confirmation: this.pwAgain }));
      this.showPassword.set(false);
      this.pwCurrent = this.pwNew = this.pwAgain = '';
      this.toastService.success(t('cp.done'), t('common.done'));
    } catch (e) {
      const err = e as { status?: number; error?: { errors?: Record<string, string[]> } };
      // a wrong current password is said in the person's own language
      this.pwProblem.set(err?.error?.errors?.['current_password'] ? t('pw.err.wrong') : (serverMessage(e) ?? t('error.generic')));
    } finally {
      this.pwBusy.set(false);
    }
  }

  protected openHelp(): void {
    this.profileOpen.set(false);
    this.showHelp.set(true);
  }

  /** What the person may do, in words they know (not the system's codes). */
  protected readonly rightsInWords = computed(() => {
    const labels: [string, string][] = [
      ['inv_view_dashboard', 'right.dashboard'],
      ['inv_view_reports', 'right.reports'],
      ['inv_view_kind_details', 'right.kind_details'],
      ['inv_view_monthly_report', 'right.monthly'],
      ['inv_view_credit', 'right.debts'],
      ['inv_create_sales', 'right.sell'],
      ['inv_manage_sales', 'right.sales'],
      ['inv_view_expenses', 'right.expenses.view'],
      ['inv_manage_expenses', 'right.expenses.manage'],
    ];
    return labels.filter(([code]) => this.auth.can(code)).map(([, key]) => this.i18n.t(key));
  });

  protected async signOut(): Promise<void> {
    this.profileOpen.set(false);
    const yes = await this.confirm.ask({
      title: this.i18n.t('signout.title'),
      message: this.i18n.t('signout.message'),
      confirmLabel: this.i18n.t('signout.yes'),
      cancelLabel: this.i18n.t('common.stay'),
    });
    if (yes) this.auth.logout();
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    this.sidebarOpen.set(false);
    this.searchOpen.set(false);
    this.bellOpen.set(false);
    this.profileOpen.set(false);
  }

  @HostListener('document:click', ['$event'])
  protected onDocumentClick(e: MouseEvent): void {
    const target = e.target as HTMLElement;
    if (!target.closest('.topbar-search')) this.searchOpen.set(false);
    if (!target.closest('.bell-wrap')) this.bellOpen.set(false);
    if (!target.closest('.profile-menu-wrap')) this.profileOpen.set(false);
  }
}

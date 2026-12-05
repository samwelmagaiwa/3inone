import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { Row } from '../../core/admin/admin-api.service';
import { GPieChart, GSlice } from '../groups/g-charts';
import { MenuItem, RowMenuComponent } from '../../shared/components/row-menu/row-menu';
import { SaBase } from './sa-base';

/** One thing that waits for the platform's owner: what kind, which business, the detail and the page where it is dealt with. */
export interface Waiting {
  kind: 'registration' | 'ending' | 'ended' | 'sender' | 'sender_down';
  business: string;
  detail: string;
  when: string;
  path: string;
  q: string;
}

const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

/**
 * The platform at a glance (the super admin's home): the figures that matter in one pinned row of coloured tiles (new registrations,
 * businesses, plans ending and ended, SMS names waiting, people), the businesses by plan, and the list of what waits for the owner today.
 * Every tile and row opens the page where it is dealt with.
 */
@Component({
  selector: 'app-sa-dashboard',
  imports: [RouterLink, RowMenuComponent, GPieChart],
  template: `
    <div class="ad ph-page" data-testid="sa-dashboard">
      @if (error()) {
        <section class="ph-card"><p data-testid="sa-dash-error">{{ error() }}</p><button type="button" class="btn-outline ph-btn" (click)="load()">{{ i18n.t('pl.retry') }}</button></section>
      } @else if (loading() && !loaded()) {
        <section class="ph-card"><p class="ph-muted">{{ i18n.t('pl.loading') }}</p></section>
      } @else {
        <div class="g-pin" data-testid="sa-pin">
          <div class="ph-tiles g-tiles-row" data-testid="sa-tiles">
            <a class="ph-tile g-link g-t-yellow" routerLink="/admin/registrations" data-testid="sa-t-pending"><span class="ph-muted">{{ i18n.t('sa.d.pending') }}</span><b [class.ph-warn]="pending() > 0">{{ pending() }}</b></a>
            <a class="ph-tile g-link g-t-blue" routerLink="/admin/businesses" data-testid="sa-t-businesses"><span class="ph-muted">{{ i18n.t('sa.d.businesses') }}</span><b>{{ total() }}</b></a>
            <a class="ph-tile g-link g-t-yellow" routerLink="/admin/businesses" [queryParams]="{ status: 'expiring' }" data-testid="sa-t-expiring"><span class="ph-muted">{{ i18n.t('sa.d.expiring') }}</span><b [class.ph-warn]="expiring() > 0">{{ expiring() }}</b></a>
            <a class="ph-tile g-link g-t-red" routerLink="/admin/businesses" [queryParams]="{ status: 'expired' }" data-testid="sa-t-expired"><span class="ph-muted">{{ i18n.t('sa.d.expired') }}</span><b [class.ph-bad]="expired() > 0">{{ expired() }}</b></a>
            <a class="ph-tile g-link g-t-purple" routerLink="/admin/sms-senders" data-testid="sa-t-senders"><span class="ph-muted">{{ i18n.t('sa.d.senders') }}</span><b [class.ph-warn]="sendersPending() > 0">{{ sendersPending() }}</b></a>
            <a class="ph-tile g-link g-t-teal" routerLink="/admin/users" data-testid="sa-t-people"><span class="ph-muted">{{ i18n.t('sa.d.people') }}</span><b>{{ people() }}</b></a>
          </div>
        </div>

        <div class="sa-cards" data-testid="sa-cards">
          <section class="sa-ccard" data-testid="sa-plans">
            <h3 class="sa-ctitle">{{ i18n.t('sa.d.by.plan') }}</h3>
            <app-g-pie [slices]="planSlices()" [ring]="true" [label]="i18n.t('sa.d.by.plan')" [empty]="i18n.t('sa.d.none')" />
            @if (total() > sample()) { <p class="sa-cfoot">{{ i18n.t('sa.d.sample', sample(), total()) }}</p> }
          </section>
          <section class="sa-ccard" data-testid="sa-state">
            <h3 class="sa-ctitle">{{ i18n.t('sa.d.by.state') }}</h3>
            <app-g-pie [slices]="stateSlices()" [ring]="true" [label]="i18n.t('sa.d.by.state')" [empty]="i18n.t('sa.d.none')" />
          </section>
          <section class="sa-ccard" data-testid="sa-regs">
            <h3 class="sa-ctitle">{{ i18n.t('sa.d.registrations') }}</h3>
            <app-g-pie [slices]="regSlices()" [ring]="true" [label]="i18n.t('sa.d.registrations')" [empty]="i18n.t('sa.d.none')" />
          </section>
          <section class="sa-ccard" data-testid="sa-names">
            <h3 class="sa-ctitle">{{ i18n.t('sa.d.names') }}</h3>
            <app-g-pie [slices]="nameSlices()" [ring]="true" [label]="i18n.t('sa.d.names')" [empty]="i18n.t('sa.d.none')" />
          </section>
        </div>

        <div class="sa-cards sa-cards-2" data-testid="sa-cards-2">
          <section class="sa-ccard" data-testid="sa-services">
            <h3 class="sa-ctitle">{{ i18n.t('sa.d.by.service') }}</h3>
            <app-g-pie [slices]="serviceSlices()" [ring]="true" [label]="i18n.t('sa.d.by.service')" [empty]="i18n.t('sa.d.none')" />
          </section>
          <section class="sa-ccard sa-trend-card" data-testid="sa-trend">
            <h3 class="sa-ctitle">{{ i18n.t('sa.d.trend') }}</h3>
            <div class="sa-chart">
              @for (t of trend(); track t.month) {
                <div class="sa-col" [title]="t.month + ': ' + t.approved + ' / ' + t.rejected">
                  <div class="sa-pair">
                    <i class="sa-in" [style.height.%]="pct(t.approved)" [attr.data-v]="t.approved > 0 ? t.approved : null"></i>
                    <i class="sa-out" [style.height.%]="pct(t.rejected)" [attr.data-v]="t.rejected > 0 ? t.rejected : null"></i>
                  </div>
                  <span>{{ t.month.slice(5) }}</span>
                </div>
              }
            </div>
            <p class="sa-ckeys"><span><i class="sa-in"></i>{{ i18n.t('sa.reg.approved') }}</span><span><i class="sa-out"></i>{{ i18n.t('sa.reg.rejected') }}</span></p>
          </section>
        </div>

        <p class="sa-title">{{ i18n.t('sa.d.waiting') }}</p>
        <div class="table-scroll-container fit-page" data-testid="sa-waiting">
          <table class="grid-table g-grid">
            <thead>
              <tr>
                <th class="no-col">#</th>
                <th>{{ i18n.t('sa.d.kind') }}</th>
                <th>{{ i18n.t('sa.business') }}</th>
                <th>{{ i18n.t('sa.d.detail') }}</th>
                <th>{{ i18n.t('sa.d.when') }}</th>
                <th class="text-right">{{ i18n.t('g.actions') }}</th>
              </tr>
            </thead>
            <tbody>
              @for (w of waiting(); track $index) {
                <tr [attr.data-testid]="'sa-w-' + w.kind">
                  <td class="no-col">{{ $index + 1 }}</td>
                  <td><span class="ph-badge" [class]="tone(w.kind)">{{ i18n.t('sa.w.' + w.kind) }}</span></td>
                  <td class="font-bold g-long" [title]="w.business">{{ w.business }}</td>
                  <td class="g-long" [title]="w.detail">{{ w.detail }}</td>
                  <td>{{ w.when }}</td>
                  <td class="text-right"><app-row-menu [items]="menu()" [testid]="'sa-w-menu-' + $index" (picked)="open(w)" /></td>
                </tr>
              } @empty {
                <tr><td colspan="6" class="ph-muted" data-testid="sa-waiting-empty">{{ i18n.t('sa.d.nothing') }}</td></tr>
              }
            </tbody>
          </table>
        </div>
      }
    </div>
  `,
  styles: [
    `
      /* The same dark glass cards as the Groups dashboard: white text on a clear panel, four across */
      .sa-cards { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin: 10px 0 14px; }
      .sa-ccard { background: rgba(255, 255, 255, 0.1); border: 1px solid rgba(255, 255, 255, 0.18); border-radius: 10px; padding: 16px 14px 14px; color: #fff; min-width: 0; text-align: center; }
      .sa-ccard h3.sa-ctitle { margin: 0 0 6px; font-size: 17px; font-weight: 800; color: #fff !important; letter-spacing: -0.01em; }
      .sa-cfoot { margin: 6px 0 0; font-size: 13px; color: rgba(255, 255, 255, 0.72); }
      .sa-title { margin: 6px 0 0; font-size: 14px; font-weight: 900; }
      .sa-trend-card { grid-column: span 3; display: flex; flex-direction: column; }
      .sa-chart { display: grid; grid-template-columns: repeat(12, 1fr); gap: 8px; align-items: end; flex: 1; min-height: 240px; margin-top: 26px; }
      .sa-col { display: grid; grid-template-rows: 1fr auto; height: 100%; gap: 6px; text-align: center; font-size: 14px; font-weight: 800; color: #fff; }
      .sa-pair { display: flex; align-items: flex-end; justify-content: center; gap: 3px; height: 100%; }
      .sa-pair i { position: relative; display: block; width: 40%; min-height: 2px; border-radius: 5px 5px 0 0; }
      .sa-pair i[data-v]::before { content: attr(data-v); position: absolute; bottom: 100%; left: 50%; transform: translateX(-50%); margin-bottom: 3px; font-size: 11.5px; font-weight: 800; font-style: normal; white-space: nowrap; }
      .sa-pair i.sa-in::before { color: #8ee6a8; }
      .sa-pair i.sa-out::before { color: #ffa3a3; }
      .sa-in { background: #6fd08c; border: 1.5px solid #3fba68; }
      .sa-out { background: #ee8585; border: 1.5px solid #e46262; }
      .sa-ckeys { display: flex; justify-content: center; gap: 16px; margin: 10px 0 0; font-size: 14px; font-weight: 700; color: rgba(255, 255, 255, 0.8); }
      .sa-ckeys span { display: inline-flex; align-items: center; gap: 6px; }
      .sa-ckeys i { display: inline-block; width: 18px; height: 18px; border-radius: 50%; }
      @media (max-width: 1280px) { .sa-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); } .sa-trend-card { grid-column: 1 / -1; } }
      @media (max-width: 760px) { .sa-cards { grid-template-columns: 1fr; } .sa-trend-card { grid-column: auto; } }
    `,
  ],
})
export class SaDashboardPage extends SaBase implements OnInit {
  private readonly router = inject(Router);

  protected readonly loaded = signal(false);
  protected readonly pending = signal(0);
  protected readonly regCounts = signal<Row>({});
  protected readonly senderCounts = signal<Row>({});
  protected readonly total = signal(0);
  protected readonly expiring = signal(0);
  protected readonly expired = signal(0);
  protected readonly sendersPending = signal(0);
  protected readonly sendersDown = signal(0);
  protected readonly people = signal(0);
  protected readonly sample = signal(0);
  protected readonly plans = signal<Record<string, number>>({});
  protected readonly waiting = signal<Waiting[]>([]);
  protected readonly services = signal<Record<string, number>>({});
  protected readonly trend = signal<{ month: string; approved: number; rejected: number }[]>([]);

  protected readonly serviceSlices = computed<GSlice[]>(() => {
    const colours: Record<string, GSlice['color']> = { inventory: 'blue', salon: 'purple', groups: 'green', rental: 'yellow', transport: 'teal' };

    return Object.entries(this.services()).map(([s, value]) => ({ label: this.i18n.t('sa.svc.' + s), value, color: colours[s] ?? 'gray' }));
  });

  protected readonly planSlices = computed<GSlice[]>(() => {
    const colours: Record<string, GSlice['color']> = { trial: 'yellow', free: 'gray', basic: 'blue', standard: 'purple', premium: 'green' };

    return Object.entries(this.plans()).map(([plan, value]) => ({ label: this.i18n.t('sa.plan.' + plan), value, color: colours[plan] ?? 'teal' }));
  });
  protected readonly stateSlices = computed<GSlice[]>(() => {
    const ending = this.expiring();
    const ended = this.expired();
    const active = Math.max(this.total() - ending - ended, 0);

    return [
      { label: this.i18n.t('sa.biz.st.active'), value: active, color: 'green' as const },
      { label: this.i18n.t('sa.biz.st.ending'), value: ending, color: 'yellow' as const },
      { label: this.i18n.t('sa.biz.st.ended'), value: ended, color: 'red' as const },
    ].filter((s) => s.value > 0);
  });
  protected readonly nameSlices = computed<GSlice[]>(() => {
    const c = this.senderCounts();

    return [
      { label: this.i18n.t('sa.snd.st.approved'), value: this.n(c['approved']), color: 'green' as const },
      { label: this.i18n.t('sa.snd.st.pending'), value: this.n(c['pending']), color: 'yellow' as const },
      { label: this.i18n.t('sa.snd.st.rejected'), value: this.n(c['rejected']), color: 'red' as const },
      { label: this.i18n.t('sa.snd.st.none'), value: this.n(c['none']), color: 'gray' as const },
    ].filter((s) => s.value > 0);
  });
  protected readonly regSlices = computed<GSlice[]>(() => {
    const c = this.regCounts();

    return [
      { label: this.i18n.t('sa.reg.pending'), value: this.n(c['pending']), color: 'yellow' as const },
      { label: this.i18n.t('sa.reg.approved'), value: this.n(c['approved']), color: 'green' as const },
      { label: this.i18n.t('sa.reg.rejected'), value: this.n(c['rejected']), color: 'red' as const },
    ].filter((s) => s.value > 0);
  });

  ngOnInit(): void {
    void this.load();
  }

  /** The height of a bar as a share of the tallest month. */
  protected pct(v: number): number {
    const top = Math.max(1, ...this.trend().map((t) => Math.max(t.approved, t.rejected)));

    return Math.round((v / top) * 100);
  }

  protected tone(kind: string): string {
    return kind === 'ended' || kind === 'sender_down' ? 'ph-bad' : kind === 'registration' ? 'ph-good' : 'ph-warn';
  }

  protected menu(): MenuItem[] {
    return [{ id: 'open', label: this.i18n.t('sa.open'), primary: true }];
  }

  protected open(w: Waiting): void {
    void this.router.navigate([w.path], { queryParams: w.q ? { q: w.q } : {} });
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      const [regs, biz, ending, ended, senders, down, users, everyReg] = await Promise.all([
        this.api.list('/admin/registrations', { status: 'pending', per_page: 8 }),
        this.api.list('/admin/businesses', { per_page: 100 }),
        this.api.list('/admin/businesses', { status: 'expiring', per_page: 8 }),
        this.api.list('/admin/businesses', { status: 'expired', per_page: 8 }),
        this.api.list('/admin/sms-senders', { status: 'pending', per_page: 8 }),
        this.api.list('/admin/sms-senders', { status: 'attention', per_page: 8 }),
        this.api.users({ limit: 1 }),
        this.api.list('/admin/registrations', { status: 'all', per_page: 100 }),
      ]);
      const counts = (biz.meta['counts'] ?? {}) as Row;
      const sc = (senders.meta['counts'] ?? {}) as Row;
      this.regCounts.set((regs.meta['counts'] ?? {}) as Row);
      this.pending.set(this.n(this.regCounts()['pending'], regs.total));
      this.total.set(this.n(counts['total'], biz.total));
      this.expiring.set(this.n(counts['expiring']));
      this.expired.set(this.n(counts['expired']));
      this.senderCounts.set(sc);
      this.sendersPending.set(this.n(sc['pending'], senders.total));
      this.sendersDown.set(this.n(sc['attention'], down.total));
      this.people.set(users.total);
      // every business counts in the plan mix: the other pages are read too (100 at a time, up to a thousand businesses)
      const all = [...biz.items];
      if (biz.lastPage > 1) {
        const more = await Promise.all(Array.from({ length: Math.min(biz.lastPage, 10) - 1 }, (_, i) => this.api.list('/admin/businesses', { per_page: 100, page: i + 2 })));
        for (const p of more) all.push(...p.items);
      }
      this.sample.set(all.length);
      const mix: Record<string, number> = {};
      for (const b of all) {
        const plan = text((b['billing'] ?? {})['plan']) || 'trial';
        mix[plan] = (mix[plan] ?? 0) + 1;
      }
      this.plans.set(mix);
      const bySvc: Record<string, number> = {};
      for (const b of all) for (const s of (b['services'] ?? []) as string[]) bySvc[s] = (bySvc[s] ?? 0) + 1;
      this.services.set(bySvc);

      // registrations by month for the last twelve months: those let in and those turned down (the first hundred, newest first)
      const months: string[] = [];
      const now = new Date();
      for (let i = 11; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
      }
      this.trend.set(months.map((month) => {
        const of = everyReg.items.filter((r) => text(r['submitted_at']).slice(0, 7) === month);

        return { month, approved: of.filter((r) => r['status'] === 'approved').length, rejected: of.filter((r) => r['status'] === 'rejected').length };
      }));

      const list: Waiting[] = [];
      for (const r of regs.items) list.push({ kind: 'registration', business: text(r['business_name']), detail: text((r['user'] ?? {})['name']), when: this.day(text(r['submitted_at']).slice(0, 10)), path: '/admin/registrations', q: text(r['business_name']) });
      for (const b of ended.items) list.push({ kind: 'ended', business: text(b['name']), detail: this.i18n.t('sa.plan.' + text((b['billing'] ?? {})['plan'])), when: this.day(text((b['billing'] ?? {})['valid_until_date'])), path: '/admin/businesses', q: text(b['name']) });
      for (const b of ending.items) list.push({ kind: 'ending', business: text(b['name']), detail: this.i18n.t('sa.days.left', this.n((b['billing'] ?? {})['days_left'])), when: this.day(text((b['billing'] ?? {})['valid_until_date'])), path: '/admin/businesses', q: text(b['name']) });
      for (const b of senders.items) list.push({ kind: 'sender', business: text(b['name']), detail: text((b['sms_sender'] ?? {})['sender_id']), when: '', path: '/admin/sms-senders', q: text(b['name']) });
      for (const b of down.items) list.push({ kind: 'sender_down', business: text(b['name']), detail: text((b['sms_sender'] ?? {})['sender_id']), when: '', path: '/admin/sms-senders', q: text(b['name']) });
      this.waiting.set(list);
      this.loaded.set(true);
    } catch (e) {
      this.error.set(this.failed(e));
    } finally {
      this.loading.set(false);
    }
  }
}

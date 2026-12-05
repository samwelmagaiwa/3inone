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
      @media (max-width: 1280px) { .sa-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      @media (max-width: 760px) { .sa-cards { grid-template-columns: 1fr; } }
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
      const [regs, biz, ending, ended, senders, down, users] = await Promise.all([
        this.api.list('/admin/registrations', { status: 'pending', per_page: 8 }),
        this.api.list('/admin/businesses', { per_page: 100 }),
        this.api.list('/admin/businesses', { status: 'expiring', per_page: 8 }),
        this.api.list('/admin/businesses', { status: 'expired', per_page: 8 }),
        this.api.list('/admin/sms-senders', { status: 'pending', per_page: 8 }),
        this.api.list('/admin/sms-senders', { status: 'attention', per_page: 8 }),
        this.api.users({ limit: 1 }),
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

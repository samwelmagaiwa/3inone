import { CategoryProfitComponent } from '../../shared/components/category-profit/category-profit';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { AccountantApi } from '../../core/accountant-api.service';
import { AuthService } from '../../core/auth.service';
import { dayLabel, dayOf, tsh } from '../../core/format';
import { I18nService } from '../../core/i18n.service';
import { ByCategoryData, MonthlyReport } from '../../core/models';
import { Product } from '../../core/products.models';
import { ProductsApi } from '../../core/products-api.service';
import { PeriodMode, PeriodPick, PeriodPickerComponent, periodOf } from '../../shared/components/period-picker/period-picker';
import { SalonHomeApi, SalonOverview, TodayKpis } from '../../core/salon-home.service';

type Period = 'today' | 'week' | 'month' | 'year' | 'custom';

/**
 * The business admin's dashboard in a salon, as the phone shows it and in the phone's own look (dark teal glass cards): today's sales with
 * the filter, cash, credit and expenses, services and goods, the month against the last (and the target), the business overview, the sales
 * by day, the best earners and the services. Each part is read on its own and only for what the person may see, so a part the server
 * refuses is simply left out. It is one column, so it reads the same on a phone as on a computer.
 */
@Component({
  selector: 'app-admin-home',
  imports: [FormsModule, RouterLink, CategoryProfitComponent, PeriodPickerComponent],
  templateUrl: './admin-home.html',
})
export class AdminHomeComponent implements OnInit {
  private readonly api = inject(SalonHomeApi);
  private readonly accountant = inject(AccountantApi);
  private readonly products = inject(ProductsApi);
  protected readonly auth = inject(AuthService);
  protected readonly i18n = inject(I18nService);

  protected readonly tsh = tsh;
  protected readonly dayLabel = dayLabel;
  protected readonly Math = Math;

  protected readonly kpis = signal<TodayKpis | null>(null);
  protected readonly overview = signal<SalonOverview | null>(null);
  protected readonly report = signal<MonthlyReport | null>(null);
  protected readonly yesterday = signal<number | null>(null);
  protected readonly services = signal<number | null>(null);
  protected readonly goods = signal<number | null>(null);
  protected readonly low = signal<number | null>(null);
  protected readonly serviceList = signal<Product[]>([]);
  protected readonly days = signal<number[]>([]);
  protected readonly chartLoading = signal(false);
  protected readonly custom = signal<{ total: number; count: number } | null>(null);
  /** The chosen period's figures (the overview for its dates) and the same length of time just before it, for the comparison. */
  protected readonly before = signal<SalonOverview | null>(null);
  /** What each category earned in the chosen period. */
  protected readonly cats = signal<ByCategoryData | null>(null);
  /** Answers for an older choice are dropped (the filter can change before they come back). */
  private periodRun = 0;

  // the filter
  protected readonly period = signal<Period>('today');
  // the one date field: a day, a week, a month or a year around one date (it opens on today)
  protected readonly ppMode = signal<PeriodMode>('day');
  protected readonly ppDate = signal(dayOf(new Date()));
  protected from = dayOf(new Date());
  protected to = dayOf(new Date());
  protected readonly todayIso = dayOf(new Date());

  // the chart's month (this year)
  protected readonly year = new Date().getFullYear();
  protected readonly month = signal(new Date().getMonth() + 1);

  protected readonly periods: Period[] = ['today', 'week', 'month', 'year'];

  protected readonly can = (k: string): boolean => this.auth.can(k);
  protected readonly name = computed(() => this.auth.user()?.name ?? '');

  /** The dates of the chosen period: today, this week (from Monday), this month, this year, or the dates picked. */
  protected readonly range = computed(() => {
    const p = this.period();
    const now = new Date();
    const today = dayOf(now);
    if (p === 'custom') return { from: this.from, to: this.to };
    if (p === 'week') {
      const d = new Date(now);
      d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      return { from: dayOf(d), to: today };
    }
    if (p === 'month') return { from: `${today.slice(0, 7)}-01`, to: today };
    if (p === 'year') return { from: `${today.slice(0, 4)}-01-01`, to: today };
    return { from: today, to: today };
  });

  /** The same number of days just before the chosen period (yesterday for today, the same days of last month for this month ...). */
  private previousRange(r: { from: string; to: string }): { from: string; to: string } {
    const at = (s: string) => new Date(`${s}T12:00:00`);
    const p = this.period();
    if (p === 'month' || p === 'year') {
      const f = at(r.from);
      const t = at(r.to);
      const back = p === 'month' ? (d: Date) => new Date(d.getFullYear(), d.getMonth() - 1, Math.min(d.getDate(), new Date(d.getFullYear(), d.getMonth(), 0).getDate()), 12) : (d: Date) => new Date(d.getFullYear() - 1, d.getMonth(), d.getDate(), 12);
      return { from: dayOf(back(f)), to: dayOf(back(t)) };
    }
    const days = Math.round((at(r.to).getTime() - at(r.from).getTime()) / 86_400_000) + 1;
    const end = at(r.from);
    end.setDate(end.getDate() - 1);
    const start = new Date(end);
    start.setDate(start.getDate() - (days - 1));
    return { from: dayOf(start), to: dayOf(end) };
  }

  /** The figures of the chosen period, from the overview for its dates. */
  protected readonly figures = computed(() => {
    const p = this.period();
    const o = this.overview();
    if (o?.selected) return { sales: o.selected.revenue, count: o.selected.sales, profit: o.selected.net_profit ?? null };
    if (p === 'custom') {
      const c = this.custom();

      return c ? { sales: c.total, count: c.count, profit: null as number | null } : null;
    }
    const f = o?.periods[p];
    if (f) return { sales: f.revenue, count: f.sales, profit: f.net_profit ?? null };
    // The overview is refused for some people: today's total still comes from the till's own figures.
    if (p === 'today' && this.kpis()) return { sales: this.kpis()!.total, count: null as number | null, profit: null as number | null };

    return null;
  });

  /** The period against the one just before it (today against yesterday ...), for the bar and its words ("↑", "↓ 40%", "0%"). */
  protected readonly versus = computed(() => {
    const y = this.before()?.selected?.revenue ?? (this.period() === 'today' ? this.yesterday() : null);
    const today = this.figures()?.sales ?? 0;
    if (y === null) return null;
    const pct = y === 0 ? (today > 0 ? 1 : 0) : Math.max(0, Math.min(1, today / y));
    const ahead = today >= y;
    const label = y === 0 ? (today > 0 ? '↑' : '0%') : `${ahead ? '↑' : '↓'} ${Math.round(pct * 100)}%`;

    return { pct: pct * 100, ahead, label };
  });

  protected readonly periodLabel = computed(() => {
    const p = this.period();
    if (p === 'custom') return `${dayLabel(this.from)} – ${dayLabel(this.to)}`;

    return this.i18n.t(`period.${p}`);
  });

  /** The cash received and the spending in the chosen period (today's when the overview cannot be read). */
  protected readonly cash = computed(() => {
    const o = this.overview();
    return o?.selected ? (o.month.collections.find((c) => c.method === 'cash')?.amount ?? 0) : (this.kpis()?.cash ?? 0);
  });
  protected readonly spent = computed(() => this.overview()?.selected?.expenses ?? this.kpis()?.expenses ?? 0);

  /**
   * The profit card: this month's (with the target) on "This month", otherwise the chosen period's profit against the same length of
   * time just before it. Only with the profit right.
   */
  protected readonly monthCard = computed(() => {
    const words = (now: number, before: number) => {
      const dir = now === before ? 'same' : now > before ? 'up' : 'down';
      const pct = dir === 'same' ? this.i18n.t('trend.same') : before === 0 ? this.i18n.t('trend.new') : `${Math.abs(((now - before) / Math.abs(before)) * 100).toFixed(Math.abs(((now - before) / Math.abs(before)) * 100) >= 10 ? 0 : 1)}%`;
      return { sign: dir === 'same' ? '' : dir === 'up' ? '▲' : '▼', pct, good: dir !== 'down' };
    };
    const r = this.report();
    // this month (with its target), or any period on a server that cannot tell a period's figures
    if ((this.period() === 'month' || !this.overview()?.selected) && r && r.owner_figures !== false) {
      const c = r.compare.net_profit;
      const sign = c.direction === 'same' ? '' : c.direction === 'up' ? '▲' : '▼';
      const pct = c.direction === 'same' ? this.i18n.t('trend.same') : c.percent === null ? this.i18n.t('trend.new') : `${Math.abs(c.percent).toFixed(Math.abs(c.percent) >= 10 ? 0 : 1)}%`;

      return { title: this.i18n.t('ad.month.title'), profit: c.now, before: c.before, beforeText: this.i18n.t('ad.month.before', tsh(c.before)), sign, pct, good: c.good, target: r.target };
    }
    const now = this.overview()?.selected?.net_profit;
    if (now === null || now === undefined) return null;
    const before = this.before()?.selected?.net_profit ?? 0;

    return { title: this.periodLabel(), profit: now, before, beforeText: this.i18n.t('ad.p.before', tsh(before)), ...words(now, before), target: null };
  });

  /** The four periods of the overview, in the order the phone shows them. */
  protected readonly periodTiles = computed(() => {
    const o = this.overview();
    if (!o) return [];
    const row = (key: 'today' | 'week' | 'month' | 'year') => ({ key, revenue: o.periods[key].revenue, profit: o.periods[key].net_profit ?? null });

    return [row('today'), row('week'), row('month'), row('year')];
  });

  protected readonly maxDay = computed(() => Math.max(1, ...this.days()));
  protected readonly chartTotal = computed(() => this.days().reduce((s, v) => s + v, 0));
  protected readonly monthName = computed(() => new Date(this.year, this.month() - 1, 1).toLocaleString(this.i18n.locale(), { month: 'long' }));

  /** The best earners of the month (the report's list: profit for the owner, sales for anyone else). */
  protected readonly top = computed(() => {
    const r = this.report();
    if (!r) return { profit: false, rows: [] as { name: string; value: number }[] };
    const owner = r.owner_figures !== false;
    const rows = (r.top_products ?? [])
      .map((p) => ({ name: p.name, value: owner ? p.profit : p.sales }))
      .filter((p) => p.value > 0)
      .slice(0, 6);

    return { profit: owner, rows };
  });

  ngOnInit(): void {
    void this.load();
  }

  /** Each part on its own: one that is refused or fails leaves the others standing. */
  private async load(): Promise<void> {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const day = dayOf(yesterday);
    const month = `${this.year}-${String(this.month()).padStart(2, '0')}`;
    await Promise.all([
      this.part(() => firstValueFrom(this.api.kpis()), (v) => this.kpis.set(v)),
      this.loadPeriod(),
      this.part(() => firstValueFrom(this.accountant.salesSummary({ from: day, to: day })), (v) => this.yesterday.set(v.total)),
      this.part(() => firstValueFrom(this.api.count({ kind: 'services' })), (v) => this.services.set(v)),
      this.part(() => firstValueFrom(this.api.count({ kind: 'goods' })), (v) => this.goods.set(v)),
      this.part(() => firstValueFrom(this.api.count({ low: true })), (v) => this.low.set(v)),
      this.part(() => firstValueFrom(this.accountant.monthlyReport(month)), (v) => this.report.set(v)),
      this.part(() => firstValueFrom(this.products.products({ q: '', status: 'active', kind: 'services', lowStock: false, categoryId: null, page: 1 })), (v) => this.serviceList.set(v.items.slice(0, 5))),
      this.loadChart(),
    ]);
  }

  /** Everything that follows the filter: the period's figures, cash, spending, clients, best stylists and services, money received,
   *  categories, and the period just before it for the comparisons. */
  private async loadPeriod(): Promise<void> {
    const run = ++this.periodRun;
    const r = this.range();
    const p = this.previousRange(r);
    const mine = <T>(put: (v: T) => void) => (v: T) => {
      if (run === this.periodRun) put(v);
    };
    this.before.set(null);
    this.cats.set(null);
    await Promise.all([
      this.part(() => firstValueFrom(this.api.overview(r)), mine((v: SalonOverview) => this.overview.set(v))),
      this.part(() => firstValueFrom(this.api.overview(p)), mine((v: SalonOverview) => this.before.set(v))),
      this.part(() => firstValueFrom(this.accountant.salesByCategory(r.from, r.to)), mine((v: ByCategoryData) => this.cats.set(v))),
    ]);
  }

  private async loadChart(): Promise<void> {
    this.chartLoading.set(true);
    await this.part(() => firstValueFrom(this.api.monthlyChart(this.year, this.month())), (v) => this.days.set(v));
    this.chartLoading.set(false);
  }

  private async part<T>(read: () => Promise<T>, put: (v: T) => void): Promise<void> {
    try {
      put(await read());
    } catch {
      // not allowed, or not reachable: this part is left out
    }
  }

  // ------------------------------------------------------------------ the filter
  protected pick(p: Period): void {
    this.period.set(p);
    if (p !== 'custom') void this.loadPeriod();
  }

  /** What was picked in the date field. Today, this week, this month and this year are the named periods (so the month keeps its
   *  target); any other day, week, month or year is its dates, never past today. */
  protected onPick(p: PeriodPick): void {
    const today = dayOf(new Date());
    const date = p.date > today ? today : p.date;
    this.ppMode.set(p.mode);
    this.ppDate.set(date);
    const [from, to] = periodOf(p.mode, date);
    const now = from <= today && today <= to;
    if (now) {
      this.pick(p.mode === 'day' ? 'today' : p.mode);
      return;
    }
    this.from = from;
    this.to = to > today ? today : to;
    void this.applyCustom();
  }

  protected async applyCustom(): Promise<void> {
    if (!this.from || !this.to) return;
    if (this.to < this.from) [this.from, this.to] = [this.to, this.from];
    this.period.set('custom');
    void this.loadPeriod();
    await this.part(
      () => firstValueFrom(this.accountant.salesSummary({ from: this.from, to: this.to })),
      (v) => this.custom.set({ total: v.total, count: v.count }),
    );
  }

  protected async moveMonth(by: number): Promise<void> {
    const next = this.month() + by;
    if (next < 1 || next > 12) return;
    this.month.set(next);
    await this.loadChart();
  }

  protected canNextMonth(): boolean {
    return this.month() < new Date().getMonth() + 1;
  }

  /** Where a day's bar sits, as a share of the tallest day (never invisible when there was a sale). */
  protected bar(v: number): number {
    return v <= 0 ? 0 : Math.max(3, (v / this.maxDay()) * 100);
  }

  protected barOf(value: number, best: number): number {
    return best <= 0 ? 0 : Math.max(4, Math.min(100, (value / best) * 100));
  }

  protected channel(method: string): string {
    const key = `pay.${method}`;
    const label = this.i18n.t(key);

    return label === key ? method : label;
  }

  protected top3<T>(rows: T[]): T[] {
    return rows.slice(0, 3);
  }
}

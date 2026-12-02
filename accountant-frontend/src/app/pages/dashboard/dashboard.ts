import { NgTemplateOutlet } from '@angular/common';
import { AfterViewInit, Component, OnDestroy, OnInit, TemplateRef, ViewChild, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { AccountantApi } from '../../core/accountant-api.service';
import { AuthService } from '../../core/auth.service';
import { dayLabel, dayOf, monthKey, monthName, offline, parseAmount, serverMessage, shiftMonth, shortMoney, tsh } from '../../core/format';
import { I18nService } from '../../core/i18n.service';
import { Advice, Comparison, MonthlyReport } from '../../core/models';
import { HeaderSlotService } from '../../core/services/header-slot.service';
import { MotionService } from '../../core/services/motion.service';
import { ToastService } from '../../core/services/toast.service';
import { ModalDialogComponent } from '../../shared/components/modal-dialog/modal-dialog';
import { DashRange, SalonHomeComponent } from './salon-home';
import { CategoryProfitComponent } from '../../shared/components/category-profit/category-profit';
import { ChartItem, TopChartComponent } from '../../shared/components/top-chart/top-chart';
import { CountUpDirective } from '../../shared/ui/count-up.directive';
import { MoneyDirective } from '../../shared/ui/money.directive';

/**
 * The month on one page, from the same report the mobile app shows: is it better or worse than last month, how close the profit
 * target is, the money figures, where the business stands (stock, debts, capital), spending, the products and customers behind
 * the numbers, and advice on where to do better.
 */
@Component({
  selector: 'app-dashboard',
  imports: [NgTemplateOutlet, FormsModule, RouterLink, ModalDialogComponent, CountUpDirective, MoneyDirective, SalonHomeComponent, TopChartComponent, CategoryProfitComponent],
  templateUrl: './dashboard.html',
})
export class DashboardPage implements OnInit, AfterViewInit, OnDestroy {
  private readonly api = inject(AccountantApi);
  private readonly toast = inject(ToastService);
  protected readonly auth = inject(AuthService);
  protected readonly i18n = inject(I18nService);
  protected readonly motion = inject(MotionService);
  private readonly slot = inject(HeaderSlotService);

  /** The month switch lives in the breadcrumb row at the top of the page; this page hands them over. */
  @ViewChild('headerBar', { static: true }) private headerBar!: TemplateRef<unknown>;

  protected readonly month = signal(monthKey(new Date()));
  /** A whole month, or one day (yesterday, any date): chosen in the bar at the top. */
  // a salon opens on today (its sales, cash and spending of the day); the month, or any other day, is a tap away
  protected readonly mode = signal<'month' | 'day'>(inject(AuthService).service() === 'salon' ? 'day' : 'month');
  protected readonly day = signal(dayOf(new Date()));
  protected readonly today = dayOf(new Date());
  protected readonly yesterday = dayOf(new Date(Date.now() - 86_400_000));
  protected readonly report = signal<MonthlyReport | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly lastUpdated = signal('');

  protected readonly advice = signal<Advice | null>(null);
  protected readonly adviceLoading = signal(false);
  protected readonly adviceError = signal<string | null>(null);

  // the profit target window
  protected readonly targetOpen = signal(false);
  protected targetText = '';
  protected readonly targetError = signal('');
  protected readonly targetSaving = signal(false);

  protected readonly Math = Math;
  protected readonly tsh = tsh;

  /** The colour of a card's border: one per kind of figure. */
  protected toneColor(tone: string): string {
    return { primary: '#3b61e2', success: '#16a34a', warning: '#f59e0b', danger: '#dc2626', purple: '#7c3aed' }[tone] ?? '#cbd5e1';
  }
  protected readonly shortMoney = shortMoney;
  protected readonly dayLabel = dayLabel;

  /** The latest month the page can show: the month after this one, so a target can be set before it begins. */
  private readonly lastMonth = shiftMonth(monthKey(new Date()), 1);
  protected readonly canNext = computed(() => (this.mode() === 'day' ? this.day() < this.today : this.month() < this.lastMonth));
  /** The period the salon part of the page follows: the day, or the month up to today. */
  protected readonly range = computed<DashRange>(() => {
    if (this.mode() === 'day') return { from: this.day(), to: this.day(), label: this.periodTitle(), day: true };
    const m = this.month();
    const last = dayOf(new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0));
    return { from: `${m}-01`, to: last > this.today ? (`${m}-01` > this.today ? `${m}-01` : this.today) : last, label: this.periodTitle(), day: false };
  });

  /** "Tuesday, 1 December 2026" for a day, "December 2026" for a month. */
  protected readonly periodTitle = computed(() =>
    this.mode() === 'day'
      ? new Date(`${this.day()}T12:00:00`).toLocaleDateString(this.i18n.locale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
      : this.monthTitle(),
  );

  protected readonly canSetTarget = computed(() => this.auth.can('inv_manage_settings'));
  protected readonly monthTitle = computed(() => monthName(this.month(), this.i18n.locale()));

  ngOnInit(): void {
    void this.load();
  }

  ngAfterViewInit(): void {
    queueMicrotask(() => this.slot.show(this.headerBar));
  }

  ngOnDestroy(): void {
    this.slot.clear(this.headerBar);
  }

  protected move(by: number): void {
    if (this.mode() === 'day') {
      const d = new Date(`${this.day()}T12:00:00`);
      d.setDate(d.getDate() + by);
      const next = dayOf(d);
      this.day.set(next > this.today ? this.today : next);
      this.month.set(this.day().slice(0, 7));
    } else {
      this.month.set(shiftMonth(this.month(), by));
    }
    void this.load();
  }

  /** Look at a whole month or at one day; a day starts at today (or the chosen month's last day already gone). */
  protected setMode(m: 'month' | 'day'): void {
    if (m === this.mode()) return;
    if (m === 'day') {
      const last = dayOf(new Date(Number(this.month().slice(0, 4)), Number(this.month().slice(5, 7)), 0));
      this.day.set(this.month() === monthKey(new Date()) || last > this.today ? this.today : last);
      this.month.set(this.day().slice(0, 7));
    }
    this.mode.set(m);
    void this.load();
  }

  /** Today or yesterday in one tap. */
  protected goDay(d: string): void {
    this.mode.set('day');
    this.day.set(d);
    this.month.set(d.slice(0, 7));
    void this.load();
  }

  /** The month or the day chosen in the calendar that opens when the title is tapped. */
  protected picked(value: string): void {
    if (!value) return;
    if (this.mode() === 'day') {
      this.goDay(value > this.today ? this.today : value);
    } else {
      this.month.set(value.slice(0, 7) > this.lastMonth ? this.lastMonth : value.slice(0, 7));
      void this.load();
    }
  }

  /** Open the calendar of the hidden date or month box (a tap on the title does it). */
  protected openPicker(input: HTMLInputElement): void {
    try {
      (input as HTMLInputElement & { showPicker?: () => void }).showPicker?.();
    } catch {
      input.focus();
    }
  }

  protected async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    this.advice.set(null);
    try {
      const r = await firstValueFrom(this.api.monthlyReport(this.month(), this.mode() === 'day' ? this.day() : undefined));
      this.report.set(r);
      this.lastUpdated.set(new Date().toLocaleTimeString(this.i18n.locale(), { hour: '2-digit', minute: '2-digit' }));
      this.motion.tick.update((n) => n + 1);
      this.loading.set(false);
      // the advice is written for a month
      if (this.mode() === 'month' && !r.is_future && this.ownerFigures(r)) void this.loadAdvice(false);
    } catch (err) {
      this.error.set(offline(err) ? this.i18n.t('error.offline') : (serverMessage(err) ?? this.i18n.t('error.generic')));
      this.loading.set(false);
    }
  }

  protected async loadAdvice(refresh: boolean): Promise<void> {
    this.adviceLoading.set(true);
    this.adviceError.set(null);
    try {
      this.advice.set(await firstValueFrom(this.api.advice(this.month(), this.i18n.lang(), refresh)));
    } catch (err) {
      this.adviceError.set(offline(err) ? this.i18n.t('error.offline') : (serverMessage(err) ?? this.i18n.t('error.generic')));
    } finally {
      this.adviceLoading.set(false);
    }
  }

  // ------------------------------------------------------------------ words built from numbers
  protected percent(c: Comparison): string {
    if (c.direction === 'same') return this.i18n.t('trend.same');
    if (c.percent === null) return this.i18n.t('trend.new');
    return `${c.percent > 0 ? '+' : '-'}${Math.abs(c.percent).toFixed(Math.abs(c.percent) >= 10 ? 0 : 1)}%`;
  }

  protected categoryName(c: string): string {
    const key = `cat.${c}`;
    const label = this.i18n.t(key);
    return label === key ? c : label;
  }

  protected barWidth(part: number, whole: number): number {
    return whole <= 0 ? 0 : Math.max(2, Math.min(100, (part / whole) * 100));
  }

  /** Profit, the target, capital and advice are the owner's: the server leaves them out for anyone else. */
  /** The best earners as bars: profit for the owner, sales for those who may not see profit (the same figure the table shows). */
  protected topItems(r: MonthlyReport): ChartItem[] {
    const owner = this.ownerFigures(r);

    return r.top_products.map((p) => ({ name: p.name, value: Number(owner ? p.profit : p.sales) || 0 })).filter((i) => i.value > 0);
  }

  protected ownerFigures(r: MonthlyReport): boolean {
    return r.owner_figures !== false;
  }

  protected targetBar(r: MonthlyReport): number {
    return Math.max(0, Math.min(100, r.target?.progress_percent ?? 0));
  }

  protected targetMarker(r: MonthlyReport): number {
    const t = r.target;
    return t && t.profit_target > 0 ? Math.max(0, Math.min(100, (t.expected_by_today / t.profit_target) * 100)) : 0;
  }

  protected targetSentence(r: MonthlyReport): string {
    const t = r.target!;
    if (t.status === 'reached') return this.i18n.t('target.reached.line', tsh(t.over_by));
    if (t.status === 'missed') return this.i18n.t('target.missed.line', tsh(t.left));
    const parts = [this.i18n.t('target.togo', tsh(t.left))];
    if (t.days_left > 0) parts.push(this.i18n.t('target.days', t.days_left));
    if (r.is_current) parts.push(this.i18n.t('target.pace', tsh(t.expected_by_today)));
    return parts.join('  ·  ');
  }

  protected kpis = computed(() => {
    const r = this.report();
    if (!r) return [];
    const c = r.compare;
    const all = [
      { label: this.i18n.t('kpi.sales'), value: tsh(c.sales.now), cmp: c.sales, tone: 'primary', icon: 'M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z', hint: this.i18n.t('kpi.sales.hint', r.figures.sales_count) },
      { label: this.i18n.t('kpi.gross'), value: tsh(c.gross_profit.now), cmp: c.gross_profit, tone: 'success', icon: 'M13 7h8m0 0v8m0-8l-8 8-4-4-6 6', hint: r.figures.margin_percent === null ? this.i18n.t('kpi.gross.hint') : this.i18n.t('kpi.margin', r.figures.margin_percent) },
      { label: this.i18n.t('kpi.expenses'), value: tsh(c.expenses.now), cmp: c.expenses, tone: 'warning', icon: 'M9 14l6-6m-5.5.5h.01m4.99 5h.01M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16l3.5-2 3.5 2 3.5-2 3.5 2z', hint: this.i18n.t('kpi.expenses.hint') },
      { label: this.i18n.t('kpi.net'), value: tsh(c.net_profit.now), cmp: c.net_profit, tone: c.net_profit.now < 0 ? 'danger' : 'purple', icon: 'M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z', hint: this.i18n.t('kpi.net.hint') },
    ];

    // A salon reads its two kinds of sales in place of "Sales" and "Business expenses" (both are already in the cards above):
    // what its services sold and what its goods sold, each against the period before.
    const f = r.figures;
    if (this.auth.service() === 'salon' && c.services && c.goods && f.services_sales !== undefined && f.goods_sales !== undefined) {
      const servicesDone = f.services_qty || 0;
      const goodsSold = f.goods_qty || 0;
      all[0] = { label: this.i18n.t('kpi.services'), value: tsh(f.services_sales), cmp: c.services, tone: 'primary', icon: 'M6 9a3 3 0 100-6 3 3 0 000 6zm0 12a3 3 0 100-6 3 3 0 000 6zM20 4L8.12 15.88M14.47 14.48L20 20M8.12 8.12L12 12', hint: this.i18n.t('kpi.services.hint', servicesDone) };
      all[2] = { label: this.i18n.t('kpi.goods'), value: tsh(f.goods_sales), cmp: c.goods, tone: 'warning', icon: 'M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10', hint: this.i18n.t('kpi.goods.hint', goodsSold) };
      // the two kinds of sales side by side, then the profit cards
      return r.owner_figures === false ? [all[0], all[2]] : [all[0], all[2], all[1], all[3]];
    }

    // Without the owner's rights only what was sold and spent is shown: no profit cards.
    return r.owner_figures === false ? all.filter((_, i) => i === 0 || i === 2) : all;
  });

  protected adviceIcon(level: string): string {
    return level === 'warning'
      ? 'M12 9v2m0 4h.01M5.07 19h13.86c1.54 0 2.5-1.67 1.73-3L13.73 4c-.77-1.33-2.69-1.33-3.46 0L3.34 16c-.77 1.33.19 3 1.73 3z'
      : level === 'good'
        ? 'M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z'
        : 'M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z';
  }

  // ------------------------------------------------------------------ the profit target
  protected openTarget(): void {
    const t = this.report()?.target;
    this.targetText = t ? String(Math.round(t.profit_target)) : '';
    this.targetError.set('');
    this.targetOpen.set(true);
  }

  protected async saveTarget(): Promise<void> {
    const value = this.targetText.trim() === '' ? 0 : parseAmount(this.targetText);
    if (Number.isNaN(value)) {
      this.targetError.set(this.i18n.t('target.invalid'));
      return;
    }
    this.targetSaving.set(true);
    this.targetError.set('');
    try {
      await firstValueFrom(this.api.setTarget(this.month(), value));
      this.targetOpen.set(false);
      this.toast.success(this.i18n.t(value > 0 ? 'target.saved' : 'target.cleared'), this.i18n.t('common.done'));
      await this.load();
    } catch (err) {
      this.targetError.set(offline(err) ? this.i18n.t('error.offline') : (serverMessage(err) ?? this.i18n.t('error.generic')));
    } finally {
      this.targetSaving.set(false);
    }
  }
}

import { HttpClient } from '@angular/common/http';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../../environments/environment';
import { CapabilitiesService } from '../../core/capabilities.service';
import { ExportSection, ExportSheet, SheetColumn } from '../../core/export';
import { dayLabel, dayOf, tsh } from '../../core/format';
import { I18nService } from '../../core/i18n.service';
import { ExportMenuComponent } from '../../shared/components/export-menu/export-menu';
import { PeriodMode, PeriodPick, PeriodPickerComponent, periodOf } from '../../shared/components/period-picker/period-picker';

type Period = 'today' | 'week' | 'month' | 'year';

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map(obj) : []);

/** The salon's whole report for a period, read the way the phone reads it (every part may be missing: the server leaves out what a person may not see). */
export interface SalonReport {
  hidden: boolean;
  summary: Record<string, unknown>;
  byService: { name: string; times: number; revenue: number; commission: number; materials: number; profit: number }[];
  goodsSold: { name: string; qty: number; revenue: number; cost: number; profit: number }[];
  byStylist: { name: string; services: number; clients: number; revenue: number }[];
  byMethod: { method: string; amount: number }[];
  byBranch: { name: string; sales: number; revenue: number }[];
  expenses: { category: string; total: number }[];
  diary: Record<string, unknown>;
  clients: Record<string, unknown>;
  topSpenders: { name: string; visits: number; spent: number }[];
  owedTotal: number;
  owed: { client: string; days: number; due: number }[];
  stock: Record<string, unknown>;
  /** The sub-totals: what the services and the goods each sold for and earned in the period (profit only for someone who may see it). */
  totals: ReportTotals;
}

export interface ReportTotals {
  services: { times: number; revenue: number; profit: number };
  goods: { qty: number; revenue: number; cost: number; profit: number };
  /** The share of the profit of goods and services together that each earned, in whole percent (0 when there is no profit to share). */
  goodsShare: number;
  servicesShare: number;
}

export function reportTotals(byService: SalonReport['byService'], goodsSold: SalonReport['goodsSold']): ReportTotals {
  const services = byService.reduce((a, r) => ({ times: a.times + r.times, revenue: a.revenue + r.revenue, profit: a.profit + r.profit }), { times: 0, revenue: 0, profit: 0 });
  const goods = goodsSold.reduce((a, r) => ({ qty: a.qty + r.qty, revenue: a.revenue + r.revenue, cost: a.cost + r.cost, profit: a.profit + r.profit }), { qty: 0, revenue: 0, cost: 0, profit: 0 });
  const both = goods.profit + services.profit;

  return {
    services,
    goods,
    goodsShare: both > 0 ? Math.round((goods.profit / both) * 100) : 0,
    servicesShare: both > 0 ? Math.round((services.profit / both) * 100) : 0,
  };
}

export function readSalonReport(j: Record<string, unknown>): SalonReport {
  const clients = obj(j['clients']);
  const owed = obj(j['owed']);
  const byService = list(j['by_service']).map((r) => ({ name: text(r['name']), times: num(r['times']), revenue: num(r['revenue']), commission: num(r['commission']), materials: num(r['materials_cost']), profit: num(r['profit']) }));
  const goodsSold = list(j['goods_sold']).map((r) => ({ name: text(r['name']), qty: num(r['qty']), revenue: num(r['revenue']), cost: num(r['cost']), profit: num(r['profit']) }));

  return {
    hidden: j['profit_hidden'] === true,
    summary: obj(j['summary']),
    byService,
    goodsSold,
    totals: reportTotals(byService, goodsSold),
    byStylist: list(j['by_stylist']).map((r) => ({ name: text(r['name']), services: num(r['services']), clients: num(r['clients']), revenue: num(r['revenue']) })),
    byMethod: list(j['by_method']).map((r) => ({ method: text(r['method']), amount: num(r['amount']) })),
    byBranch: list(j['by_branch']).map((r) => ({ name: text(r['name']), sales: num(r['sales']), revenue: num(r['revenue']) })),
    expenses: list(j['expenses_by_category']).map((r) => ({ category: text(r['category']), total: num(r['total']) })),
    diary: obj(j['diary']),
    clients,
    topSpenders: list(clients['top_spenders']).map((r) => ({ name: text(r['name']), visits: num(r['visits']), spent: num(r['spent']) })),
    owedTotal: num(owed['total']),
    owed: list(owed['list']).map((r) => ({ client: text(r['client']), days: num(r['days']), due: num(r['due']) })),
    stock: obj(j['stock']),
  };
}

/** The first and last day of the phone's four report periods (weeks start on Monday). */
export function reportRange(p: Period, now: Date): [string, string] {
  const t = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  switch (p) {
    case 'today':
      return [dayOf(t), dayOf(t)];
    case 'week':
      return [dayOf(new Date(t.getFullYear(), t.getMonth(), t.getDate() - ((t.getDay() + 6) % 7))), dayOf(t)];
    case 'year':
      return [dayOf(new Date(t.getFullYear(), 0, 1)), dayOf(t)];
    default:
      return [dayOf(new Date(t.getFullYear(), t.getMonth(), 1)), dayOf(t)];
  }
}

@Component({
  selector: 'app-reports',
  imports: [PeriodPickerComponent, ExportMenuComponent],
  styles: `
    .rp-bar { display: flex; align-items: center; gap: 6px; margin-bottom: 10px; }
    .rp-refresh { display: inline-flex; align-items: center; justify-content: center; width: 38px; height: 38px; border: 1px solid rgba(255,255,255,.25); border-radius: 10px; background: rgba(255,255,255,.08); color: #fff; cursor: pointer; }
    .rp-range { margin-left: auto; font-size: 12.5px; font-weight: 700; opacity: .75; white-space: nowrap; }
    .rp-t { width: 100%; margin-top: 6px; }
    .rp-note { margin-top: 6px; font-size: 12px; }
    /* two flowing columns: each part sits right under the one before it (a grid made every row as tall as its taller part, leaving gaps) */
    @media (min-width: 1100px) {
      .rp-cols { display: block; column-count: 2; column-gap: 0; column-rule: 1px solid rgba(127, 140, 170, .22); }
      .rp-cols > .ph-sec { break-inside: avoid; display: block; overflow-x: auto; }
      /* the tables with many columns take the whole width, so they never run into the other column */
      .rp-cols > .ph-sec.rp-wide { column-span: all; border-top: 1px solid rgba(127, 140, 170, .22); border-bottom: 1px solid rgba(127, 140, 170, .22) !important; }
    }
  `,
  template: `
    <div class="ad ph-page" data-testid="reports-page">
      <!-- The period: the one date field of the other pages (a day, a week, a month or a year) -->
      <div class="rp-bar" data-testid="rp-bar">
        <app-period-picker [mode]="mode()" [date]="anchor()" (picked)="onPick($event)" />
        <button type="button" class="rp-refresh" (click)="load()" [title]="i18n.t('common.refresh')" [attr.aria-label]="i18n.t('common.refresh')">
          <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/></svg>
        </button>
        <span class="rp-range" data-testid="rp-range">{{ rangeLabel() }}</span>
        @if (data()) { <app-export-menu [build]="sheet" /> }
      </div>

      @if (error()) {
        <section class="ph-card"><p data-testid="rp-error">{{ error() }}</p><button type="button" class="btn-outline ph-btn" (click)="load()">{{ i18n.t('pl.retry') }}</button></section>
      } @else if (!data()) {
        <section class="ph-card"><p class="ph-muted">{{ i18n.t('pl.loading') }}</p></section>
      } @else {
        @let d = data()!;
        <!-- One card; each part a grid-line table -->
        <div class="ph-card ph-joined rp-cols" data-testid="rp-joined">
          <section class="ph-sec" data-testid="rp-summary">
            <h3>{{ i18n.t('rp.summary') }}</h3>
            <table class="grid-table g-grid rp-t"><tbody>
              <tr><td>{{ i18n.t('pl.revenue') }}</td><td class="text-right font-black" data-testid="rp-revenue">{{ money(d.summary['revenue']) }}</td></tr>
              <tr><td>{{ i18n.t('st.services') }}</td><td class="text-right">{{ money(d.summary['service_revenue']) }}</td></tr>
              <tr><td>{{ i18n.t('rp.goods') }}</td><td class="text-right">{{ money(d.summary['goods_revenue']) }}</td></tr>
              <tr><td>{{ i18n.t('rp.discounts') }}</td><td class="text-right">{{ money(d.summary['discounts']) }}</td></tr>
              <tr><td>{{ i18n.t('pl.expenses') }}</td><td class="text-right">{{ money(d.summary['expenses']) }}</td></tr>
              @if (!d.hidden) {
                <tr><td>{{ i18n.t('rp.commissions') }}</td><td class="text-right">{{ money(d.summary['commissions']) }}</td></tr>
                <tr class="font-black"><td>{{ i18n.t('pl.net.profit') }}</td><td class="text-right" data-testid="rp-profit">{{ money(d.summary['net_profit']) }}</td></tr>
              }
              <tr><td>{{ i18n.t('rp.sales.clients') }}</td><td class="text-right">{{ d.summary['sales'] ?? 0 }} / {{ d.summary['clients'] ?? 0 }}</td></tr>
            </tbody></table>
          </section>

          @if (!d.hidden && (d.byService.length || d.goodsSold.length)) {
            <section class="ph-sec" data-testid="rp-versus">
              <h3>{{ i18n.t('rp.versus') }}</h3>
              <table class="grid-table g-grid rp-t">
                <thead><tr><th></th><th class="text-right">{{ i18n.t('pl.profit') }}</th><th class="text-right">%</th></tr></thead>
                <tbody>
                  <tr><td>{{ i18n.t('rp.goods.profit') }}</td><td class="text-right">{{ tsh(d.totals.goods.profit) }}</td><td class="text-right">{{ d.totals.goodsShare }}%</td></tr>
                  <tr><td>{{ i18n.t('rp.services.profit') }}</td><td class="text-right">{{ tsh(d.totals.services.profit) }}</td><td class="text-right">{{ d.totals.servicesShare }}%</td></tr>
                </tbody>
                <tfoot><tr class="font-black"><td>{{ i18n.t('rp.both.profit') }}</td><td class="text-right" data-testid="rp-both-profit">{{ tsh(d.totals.goods.profit + d.totals.services.profit) }}</td><td class="text-right">100%</td></tr></tfoot>
              </table>
              <p class="ph-muted rp-note">{{ i18n.t('rp.versus.note') }}</p>
            </section>
          }

          <section class="ph-sec rp-wide">
            <h3>{{ i18n.t('rp.by.service') }}</h3>
            <table class="grid-table g-grid rp-t">
              <thead><tr>
                <th class="no-col">#</th><th>{{ i18n.t('st.services') }}</th><th class="text-right">×</th><th class="text-right">{{ i18n.t('pl.revenue') }}</th>
                @if (!d.hidden) { <th class="text-right">{{ i18n.t('st.commission') }}</th><th class="text-right">{{ i18n.t('rp.goods.used') }}</th><th class="text-right">{{ i18n.t('pl.profit') }}</th> }
              </tr></thead>
              <tbody>
                @for (r of d.byService; track r.name) {
                  <tr>
                    <td class="no-col">{{ $index + 1 }}</td><td class="font-bold">{{ r.name }}</td><td class="text-right">{{ r.times }}</td><td class="text-right font-black">{{ tsh(r.revenue) }}</td>
                    @if (!d.hidden) { <td class="text-right">{{ tsh(r.commission) }}</td><td class="text-right">{{ tsh(r.materials) }}</td><td class="text-right ph-good">{{ tsh(r.profit) }}</td> }
                  </tr>
                } @empty { <tr><td colspan="7" class="ph-muted">{{ i18n.t('rp.none') }}</td></tr> }
              </tbody>
              @if (d.byService.length) {
                <tfoot><tr class="font-black">
                  <td></td><td>{{ i18n.t('rp.services.total') }}</td><td class="text-right">{{ d.totals.services.times }}</td><td class="text-right" data-testid="rp-services-total">{{ tsh(d.totals.services.revenue) }}</td>
                  @if (!d.hidden) { <td></td><td></td><td class="text-right ph-good" data-testid="rp-services-profit">{{ tsh(d.totals.services.profit) }}</td> }
                </tr></tfoot>
              }
            </table>
          </section>

          @if (d.goodsSold.length) {
            <section class="ph-sec rp-wide">
              <h3>{{ i18n.t('rp.goods.sold') }}</h3>
              <table class="grid-table g-grid rp-t">
                <thead><tr>
                  <th class="no-col">#</th><th>{{ i18n.t('rp.goods') }}</th><th class="text-right">×</th><th class="text-right">{{ i18n.t('pl.revenue') }}</th>
                  @if (!d.hidden) { <th class="text-right">{{ i18n.t('rp.cost') }}</th><th class="text-right">{{ i18n.t('pl.profit') }}</th> }
                </tr></thead>
                <tbody>
                  @for (r of d.goodsSold; track r.name) {
                    <tr>
                      <td class="no-col">{{ $index + 1 }}</td><td class="font-bold">{{ r.name }}</td><td class="text-right">{{ r.qty }}</td><td class="text-right font-black">{{ tsh(r.revenue) }}</td>
                      @if (!d.hidden) { <td class="text-right">{{ tsh(r.cost) }}</td><td class="text-right ph-good">{{ tsh(r.profit) }}</td> }
                    </tr>
                  }
                </tbody>
                <tfoot><tr class="font-black">
                  <td></td><td>{{ i18n.t('rp.goods.total') }}</td><td class="text-right">{{ d.totals.goods.qty }}</td><td class="text-right" data-testid="rp-goods-total">{{ tsh(d.totals.goods.revenue) }}</td>
                  @if (!d.hidden) { <td class="text-right">{{ tsh(d.totals.goods.cost) }}</td><td class="text-right ph-good" data-testid="rp-goods-profit">{{ tsh(d.totals.goods.profit) }}</td> }
                </tr></tfoot>
              </table>
            </section>
          }

          <section class="ph-sec">
            <h3>{{ i18n.t('rp.by.stylist') }}</h3>
            <table class="grid-table g-grid rp-t">
              <thead><tr><th class="no-col">#</th><th>{{ i18n.t('rp.by.stylist') }}</th><th class="text-right">{{ i18n.t('st.services') }}</th><th class="text-right">{{ i18n.t('st.clients') }}</th><th class="text-right">{{ i18n.t('pl.revenue') }}</th></tr></thead>
              <tbody>
                @for (r of d.byStylist; track r.name) {
                  <tr><td class="no-col">{{ $index + 1 }}</td><td class="font-bold">{{ r.name }}</td><td class="text-right">{{ r.services }}</td><td class="text-right">{{ r.clients }}</td><td class="text-right font-black">{{ tsh(r.revenue) }}</td></tr>
                } @empty { <tr><td colspan="5" class="ph-muted">{{ i18n.t('rp.none') }}</td></tr> }
              </tbody>
            </table>
          </section>

          <section class="ph-sec">
            <h3>{{ i18n.t('rp.by.method') }}</h3>
            <table class="grid-table g-grid rp-t">
              <tbody>
                @for (r of d.byMethod; track r.method) { <tr><td>{{ channel(r.method) }}</td><td class="text-right font-black">{{ tsh(r.amount) }}</td></tr> }
                @empty { <tr><td colspan="2" class="ph-muted">{{ i18n.t('rp.none') }}</td></tr> }
              </tbody>
              @if (d.byMethod.length) { <tfoot><tr class="font-black"><td>{{ i18n.t('rp.total') }}</td><td class="text-right">{{ tsh(sum(d.byMethod, 'amount')) }}</td></tr></tfoot> }
            </table>
          </section>

          @if (d.byBranch.length) {
            <section class="ph-sec">
              <h3>{{ i18n.t('rp.by.branch') }}</h3>
              <table class="grid-table g-grid rp-t">
                <thead><tr><th>{{ i18n.t('rp.by.branch') }}</th><th class="text-right">{{ i18n.t('rp.sales') }}</th><th class="text-right">{{ i18n.t('pl.revenue') }}</th></tr></thead>
                <tbody>
                  @for (r of d.byBranch; track r.name) { <tr><td class="font-bold">{{ r.name }}</td><td class="text-right">{{ r.sales }}</td><td class="text-right font-black">{{ tsh(r.revenue) }}</td></tr> }
                </tbody>
              </table>
            </section>
          }

          <section class="ph-sec">
            <h3>{{ i18n.t('rp.by.category') }}</h3>
            <table class="grid-table g-grid rp-t">
              <tbody>
                @for (r of d.expenses; track r.category) { <tr><td>{{ r.category }}</td><td class="text-right font-black">{{ tsh(r.total) }}</td></tr> }
                @empty { <tr><td colspan="2" class="ph-muted">{{ i18n.t('rp.none') }}</td></tr> }
              </tbody>
              @if (d.expenses.length) { <tfoot><tr class="font-black"><td>{{ i18n.t('rp.total') }}</td><td class="text-right">{{ tsh(sum(d.expenses, 'total')) }}</td></tr></tfoot> }
            </table>
          </section>

          <section class="ph-sec" data-testid="rp-diary">
            <h3>{{ i18n.t('nav.ph.appointments') }}</h3>
            <table class="grid-table g-grid rp-t"><tbody>
              <tr><td>{{ i18n.t('rp.booked') }}</td><td class="text-right">{{ d.diary['booked'] ?? 0 }}</td></tr>
              <tr><td>{{ i18n.t('ap.s.done') }}</td><td class="text-right">{{ d.diary['done'] ?? 0 }}</td></tr>
              <tr><td>{{ i18n.t('rp.noshows') }}</td><td class="text-right">{{ d.diary['no_show'] ?? 0 }}@if (d.diary['no_show_rate'] !== null && d.diary['no_show_rate'] !== undefined) { ({{ d.diary['no_show_rate'] }}%) }</td></tr>
              <tr><td>{{ i18n.t('ap.s.cancelled') }}</td><td class="text-right">{{ d.diary['cancelled'] ?? 0 }}</td></tr>
              <tr><td>{{ i18n.t('rp.open') }}</td><td class="text-right">{{ d.diary['still_open'] ?? 0 }}</td></tr>
              <tr><td>{{ i18n.t('rp.online') }}</td><td class="text-right">{{ d.diary['online'] ?? 0 }}</td></tr>
              <tr><td>{{ i18n.t('rp.deposits.kept') }}</td><td class="text-right">{{ money(d.diary['deposits_kept']) }}</td></tr>
            </tbody></table>
          </section>

          <section class="ph-sec">
            <h3>{{ i18n.t('st.clients') }}</h3>
            <table class="grid-table g-grid rp-t"><tbody>
              <tr><td>{{ i18n.t('rp.came') }}</td><td class="text-right">{{ d.clients['active'] ?? 0 }}</td></tr>
              <tr><td>{{ i18n.t('rp.new') }}</td><td class="text-right">{{ d.clients['new'] ?? 0 }}</td></tr>
              <tr><td>{{ i18n.t('rp.returning') }}</td><td class="text-right">{{ d.clients['returning'] ?? 0 }}</td></tr>
              <tr><td>{{ i18n.t('rp.not.seen', weeks(d)) }}</td><td class="text-right">{{ d.clients['stopped_coming'] ?? 0 }}</td></tr>
              <tr><td>{{ i18n.t('rp.birthdays') }}</td><td class="text-right">{{ d.clients['birthdays_this_month'] ?? 0 }}</td></tr>
            </tbody></table>
            @if (d.topSpenders.length) {
              <h4 class="ph-accent">{{ i18n.t('rp.best') }}</h4>
              <table class="grid-table g-grid rp-t"><tbody>
                @for (r of d.topSpenders; track r.name) { <tr><td class="no-col">{{ $index + 1 }}</td><td class="font-bold">{{ r.name }}</td><td class="text-right">{{ r.visits }}</td><td class="text-right font-black">{{ tsh(r.spent) }}</td></tr> }
              </tbody></table>
            }
          </section>

          <section class="ph-sec">
            <h3>{{ i18n.t('pl.owed') }}</h3>
            <table class="grid-table g-grid rp-t">
              <tbody>
                @for (r of d.owed; track r.client) { <tr><td class="font-bold">{{ r.client }}</td><td class="text-right">{{ r.days }} {{ i18n.t('rp.days') }}</td><td class="text-right">{{ tsh(r.due) }}</td></tr> }
              </tbody>
              <tfoot><tr class="font-black"><td>{{ i18n.t('rp.total') }}</td><td></td><td class="text-right" data-testid="rp-owed">{{ tsh(d.owedTotal) }}</td></tr></tfoot>
            </table>
          </section>

          <section class="ph-sec">
            <h3>{{ i18n.t('rp.shelves') }}</h3>
            <table class="grid-table g-grid rp-t"><tbody>
              <tr><td>{{ i18n.t('rp.items') }}</td><td class="text-right">{{ d.stock['items'] ?? 0 }}</td></tr>
              <tr><td>{{ i18n.t('rp.at.cost') }}</td><td class="text-right">{{ money(d.stock['at_cost']) }}</td></tr>
              <tr><td>{{ i18n.t('rp.at.price') }}</td><td class="text-right">{{ money(d.stock['at_price']) }}</td></tr>
              <tr><td>{{ i18n.t('rp.low') }}</td><td class="text-right">{{ d.stock['low'] ?? 0 }}</td></tr>
            </tbody></table>
          </section>
        </div>
      }
    </div>
  `,
})
export class ReportsPage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly caps = inject(CapabilitiesService);
  protected readonly i18n = inject(I18nService);
  protected readonly tsh = tsh;

  // the period: a day, a week, a month or a year around one date (it opens on this month, as before); never past today
  private readonly today = dayOf(new Date());
  protected readonly mode = signal<PeriodMode>('month');
  protected readonly anchor = signal(this.today);
  protected readonly data = signal<SalonReport | null>(null);
  protected readonly error = signal('');
  private asked = 0;

  protected readonly range = computed<[string, string]>(() => {
    const [from, to] = periodOf(this.mode(), this.anchor());
    return [from, to > this.today ? this.today : to];
  });
  protected readonly rangeLabel = computed(() => {
    const [a, b] = this.range();

    return a === b ? dayLabel(a) : `${dayLabel(a)} – ${dayLabel(b)}`;
  });

  ngOnInit(): void {
    void this.load();
  }

  /** The whole report as it is on the page (the same parts, in the same order), for the PDF and the Excel workbook: the figures that sum it up on top, then each part as its own table. */
  protected readonly sheet = (): ExportSheet => {
    const d = this.data()!;
    const t = (k: string, ...a: (string | number)[]) => this.i18n.t(k, ...a);
    const sm = d.summary;
    const name: SheetColumn = { label: '', width: 34 };
    const no: SheetColumn = { label: '#', align: 'center', width: 6 };
    const money = (label: string): SheetColumn => ({ label, type: 'money', align: 'right' });
    const count = (label: string): SheetColumn => ({ label, type: 'number', align: 'right' });
    const pairs = (title: string, rows: [string, number | string][], kind: 'money' | 'number' = 'money', totals?: [string, number]): ExportSection => ({
      title,
      columns: [{ ...name, label: title }, kind === 'money' ? money(t('export.amount')) : count(t('export.count'))],
      rows,
      totals,
    });
    const hidden = d.hidden;
    const sections: ExportSection[] = [];

    sections.push(pairs(t('rp.summary'), [
      [t('pl.revenue'), num(sm['revenue'])],
      [t('st.services'), num(sm['service_revenue'])],
      [t('rp.goods'), num(sm['goods_revenue'])],
      [t('rp.discounts'), num(sm['discounts'])],
      [t('pl.expenses'), num(sm['expenses'])],
      ...(hidden ? [] : ([[t('rp.commissions'), num(sm['commissions'])], [t('pl.net.profit'), num(sm['net_profit'])]] as [string, number][])),
      [t('rp.sales.clients'), `${num(sm['sales'])} / ${num(sm['clients'])}`],
    ]));
    if (!hidden && (d.byService.length || d.goodsSold.length)) {
      sections.push({
        title: t('rp.versus'),
        columns: [{ ...name, label: t('rp.versus') }, money(t('pl.profit')), { label: '%', align: 'right', width: 8 }],
        rows: [[t('rp.goods.profit'), d.totals.goods.profit, `${d.totals.goodsShare}%`], [t('rp.services.profit'), d.totals.services.profit, `${d.totals.servicesShare}%`]],
        totals: [t('rp.both.profit'), d.totals.goods.profit + d.totals.services.profit, '100%'],
        note: t('rp.versus.note'),
      });
    }
    sections.push({
      title: t('rp.by.service'),
      columns: [no, { ...name, label: t('st.services') }, count(t('export.times')), money(t('pl.revenue')), ...(hidden ? [] : [money(t('st.commission')), money(t('rp.goods.used')), money(t('pl.profit'))])],
      rows: d.byService.map((r, i) => [i + 1, r.name, r.times, r.revenue, ...(hidden ? [] : [r.commission, r.materials, r.profit])]),
      totals: d.byService.length ? [null, t('rp.services.total'), d.totals.services.times, d.totals.services.revenue, ...(hidden ? [] : [null, null, d.totals.services.profit])] : undefined,
    });
    if (d.goodsSold.length) {
      sections.push({
        title: t('rp.goods.sold'),
        columns: [no, { ...name, label: t('rp.goods') }, count(t('export.qty')), money(t('pl.revenue')), ...(hidden ? [] : [money(t('rp.cost')), money(t('pl.profit'))])],
        rows: d.goodsSold.map((r, i) => [i + 1, r.name, r.qty, r.revenue, ...(hidden ? [] : [r.cost, r.profit])]),
        totals: [null, t('rp.goods.total'), d.totals.goods.qty, d.totals.goods.revenue, ...(hidden ? [] : [d.totals.goods.cost, d.totals.goods.profit])],
      });
    }
    sections.push({
      title: t('rp.by.stylist'),
      columns: [no, { ...name, label: t('rp.by.stylist') }, count(t('st.services')), count(t('st.clients')), money(t('pl.revenue'))],
      rows: d.byStylist.map((r, i) => [i + 1, r.name, r.services, r.clients, r.revenue]),
      totals: d.byStylist.length ? [null, t('rp.total'), this.sum(d.byStylist, 'services'), null, this.sum(d.byStylist, 'revenue')] : undefined,
    });
    sections.push(pairs(t('rp.by.method'), d.byMethod.map((r) => [this.channel(r.method), r.amount]), 'money', d.byMethod.length ? [t('rp.total'), this.sum(d.byMethod, 'amount')] : undefined));
    if (d.byBranch.length) {
      sections.push({
        title: t('rp.by.branch'),
        columns: [{ ...name, label: t('rp.by.branch') }, count(t('rp.sales')), money(t('pl.revenue'))],
        rows: d.byBranch.map((r) => [r.name, r.sales, r.revenue]),
        totals: [t('rp.total'), this.sum(d.byBranch, 'sales'), this.sum(d.byBranch, 'revenue')],
      });
    }
    sections.push(pairs(t('rp.by.category'), d.expenses.map((r) => [r.category, r.total]), 'money', d.expenses.length ? [t('rp.total'), this.sum(d.expenses, 'total')] : undefined));
    const rate = d.diary['no_show_rate'];
    sections.push({
      title: t('nav.ph.appointments'),
      columns: [{ ...name, label: t('nav.ph.appointments') }, count(t('export.count'))],
      rows: [
        [t('rp.booked'), num(d.diary['booked'])],
        [t('ap.s.done'), num(d.diary['done'])],
        [rate === null || rate === undefined ? t('rp.noshows') : `${t('rp.noshows')} (${rate}%)`, num(d.diary['no_show'])],
        [t('ap.s.cancelled'), num(d.diary['cancelled'])],
        [t('rp.open'), num(d.diary['still_open'])],
        [t('rp.online'), num(d.diary['online'])],
      ],
      totals: [t('rp.deposits.kept'), tsh(num(d.diary['deposits_kept']))],
    });
    sections.push(pairs(t('st.clients'), [
      [t('rp.came'), num(d.clients['active'])],
      [t('rp.new'), num(d.clients['new'])],
      [t('rp.returning'), num(d.clients['returning'])],
      [t('rp.not.seen', this.weeks(d)), num(d.clients['stopped_coming'])],
      [t('rp.birthdays'), num(d.clients['birthdays_this_month'])],
    ], 'number'));
    if (d.topSpenders.length) {
      sections.push({
        title: t('rp.best'),
        columns: [no, { ...name, label: t('rp.best') }, count(t('export.visits')), money(t('export.spent'))],
        rows: d.topSpenders.map((r, i) => [i + 1, r.name, r.visits, r.spent]),
      });
    }
    sections.push({
      title: t('pl.owed'),
      columns: [{ ...name, label: t('pl.owed') }, count(t('rp.days')), money(t('export.amount'))],
      rows: d.owed.map((r) => [r.client, r.days, r.due]),
      totals: [t('rp.total'), null, d.owedTotal],
    });
    sections.push({
      title: t('rp.shelves'),
      columns: [{ ...name, label: t('rp.shelves') }, { label: t('export.amount'), align: 'right', width: 18 }],
      rows: [
        [t('rp.items'), String(num(d.stock['items']))],
        [t('rp.at.cost'), tsh(num(d.stock['at_cost']))],
        [t('rp.at.price'), tsh(num(d.stock['at_price']))],
        [t('rp.low'), String(num(d.stock['low']))],
      ],
    });

    const business = this.caps.receiptHeader().business;
    const profit = num(sm['net_profit']);

    return {
      business,
      title: t('nav.ph.reports'),
      facts: [this.rangeLabel(), `${t('rp.sales.clients')}: ${num(sm['sales'])} / ${num(sm['clients'])}`],
      highlights: [
        { label: t('pl.revenue'), value: num(sm['revenue']), money: true },
        { label: t('pl.expenses'), value: num(sm['expenses']), money: true, tone: 'bad' },
        ...(hidden ? [] : [{ label: t('pl.net.profit'), value: profit, money: true, tone: profit < 0 ? ('bad' as const) : ('good' as const) }]),
        { label: t('pl.owed'), value: d.owedTotal, money: true },
      ],
      columns: [],
      rows: [],
      sections,
      footer: business,
    };
  };

  protected weeks(d: SalonReport): number {
    return num(d.clients['stopped_after_weeks']) || 8;
  }

  protected money(v: unknown): string {
    return tsh(num(v));
  }

  protected channel(method: string): string {
    switch (method) {
      case 'cash': return this.i18n.t('pl.ch.cash');
      case 'mpesa': return 'M-Pesa';
      case 'airtel_money': return 'Airtel Money';
      case 'tigo_pesa': return 'Tigo Pesa';
      case 'halopesa': return 'HaloPesa';
      case 'bank': return this.i18n.t('pl.ch.bank');
      case 'card': return this.i18n.t('pl.ch.card');
      default: return method.replace(/_/g, ' ');
    }
  }

  protected onPick(p: PeriodPick): void {
    this.mode.set(p.mode);
    this.anchor.set(p.date > this.today ? this.today : p.date);
    void this.load();
  }

  protected sum<T>(rows: T[], key: keyof T): number {
    return rows.reduce((a, r) => a + Number(r[key] ?? 0), 0);
  }

  async load(): Promise<void> {
    const [from, to] = this.range();
    const ticket = ++this.asked;
    this.error.set('');
    try {
      const r = await firstValueFrom(this.http.get<{ data: Record<string, unknown> }>(`${environment.apiUrl}/inventory/salon/reports`, { params: { from, to } }));
      if (ticket !== this.asked) return;
      this.data.set(readSalonReport(r.data ?? {}));
    } catch {
      if (ticket !== this.asked) return;
      this.data.set(null);
      this.error.set(this.i18n.t('pl.error'));
    }
  }
}

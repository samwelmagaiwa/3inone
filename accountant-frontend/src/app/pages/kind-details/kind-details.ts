import { HttpClient, HttpParams } from '@angular/common/http';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../../environments/environment';
import { DepartmentsService } from '../../core/departments.service';
import { dayOf, offline, serverMessage, tsh } from '../../core/format';
import { I18nService } from '../../core/i18n.service';
import { MotionService } from '../../core/services/motion.service';
import { StickyRowDirective } from '../../shared/ui/sticky-row.directive';

const API = environment.apiUrl;

export type Kind = 'services' | 'goods';
type Tab = 'items' | 'lines' | 'expenses' | 'units';
type Period = 'today' | 'week' | 'month' | 'year' | 'custom';

export interface KindUnit { id: number; code: string | null; name: string | null; label: string; sales: number; qty: number; expenses: number; balance: number; profit: number | null }
export interface KindItem {
  id: number; name: string; category: string | null; departmentId: number | null; unitLabel: string | null; price: number; active: boolean; qty: number; sales: number;
  durationMinutes: number | null; stock: number | null; minStock: number | null; measure: string | null; costPrice: number | null; stockValue: number | null; cost: number | null; profit: number | null;
}
export interface KindLine { id: number; receipt: string; at: string; client: string | null; item: string; staff: string | null; qty: number; price: number; amount: number; status: string; cost: number | null; profit: number | null }
export interface KindExpense { id: number; date: string; category: string; description: string; amount: number; method: string; departmentId: number | null; unitLabel: string | null }
export interface KindCards {
  sales: number; qty: number; lines: number; expenses: number; expenseCount: number; cashReceived: number; cashExpenses: number; cashInHand: number;
  count: number; lowStock: number; stockValue: number | null; cost: number | null; profit: number | null;
}
export interface KindDetails {
  kind: Kind; from: string; to: string; cards: KindCards; units: KindUnit[]; items: KindItem[]; lines: KindLine[]; expenses: KindExpense[];
  profitHidden: boolean; truncatedLines: boolean; truncatedExpenses: boolean;
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);
const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : num(v));
const strOrNull = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v));
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map(obj) : []);

/** The server's /inventory/salon/kind-details answer. Without the profit right the costs and the profit are not sent: they read as null. */
export function readKindDetails(j: unknown): KindDetails {
  const d = obj(obj(j)['data']);
  const c = obj(d['cards']);
  const kind: Kind = d['kind'] === 'goods' ? 'goods' : 'services';
  return {
    kind,
    from: String(d['from'] ?? ''),
    to: String(d['to'] ?? ''),
    cards: {
      sales: num(c['sales']), qty: num(c['qty']), lines: num(c['lines']), expenses: num(c['expenses']), expenseCount: num(c['expense_count']),
      cashReceived: num(c['cash_received']), cashExpenses: num(c['cash_expenses']), cashInHand: num(c['cash_in_hand']),
      count: num(kind === 'goods' ? c['products_count'] : c['services_count']), lowStock: num(c['low_stock']),
      stockValue: numOrNull(c['stock_value']), cost: numOrNull(c['cost']), profit: numOrNull(c['profit']),
    },
    units: list(d['units']).map((u) => ({
      id: num(u['id']), code: strOrNull(u['code']), name: strOrNull(u['name']), label: String(u['label'] ?? ''),
      sales: num(u['sales']), qty: num(u['qty']), expenses: num(u['expenses']), balance: num(u['balance']), profit: numOrNull(u['profit']),
    })),
    items: list(d['items']).map((i) => ({
      id: num(i['id']), name: String(i['name'] ?? ''), category: strOrNull(i['category']), departmentId: numOrNull(i['department_id']), unitLabel: strOrNull(i['unit_label']),
      price: num(i['price']), active: i['active'] !== false, qty: num(i['qty']), sales: num(i['sales']), durationMinutes: numOrNull(i['duration_minutes']),
      stock: numOrNull(i['stock']), minStock: numOrNull(i['min_stock']), measure: strOrNull(i['measure']), costPrice: numOrNull(i['cost_price']),
      stockValue: numOrNull(i['stock_value']), cost: numOrNull(i['cost']), profit: numOrNull(i['profit']),
    })),
    lines: list(d['lines']).map((l) => ({
      id: num(l['id']), receipt: String(l['receipt'] ?? ''), at: String(l['at'] ?? ''), client: strOrNull(l['client']), item: String(l['item'] ?? ''),
      staff: strOrNull(l['staff']), qty: num(l['qty']), price: num(l['price']), amount: num(l['amount']), status: String(l['status'] ?? ''),
      cost: numOrNull(l['cost']), profit: numOrNull(l['profit']),
    })),
    expenses: list(d['expenses']).map((e) => ({
      id: num(e['id']), date: String(e['date'] ?? ''), category: String(e['category'] ?? ''), description: String(e['description'] ?? ''), amount: num(e['amount']),
      method: String(e['method'] ?? 'cash'), departmentId: numOrNull(e['department_id']), unitLabel: strOrNull(e['unit_label']),
    })),
    profitHidden: d['profit_hidden'] === true,
    truncatedLines: obj(d['truncated'])['lines'] === true,
    truncatedExpenses: obj(d['truncated'])['expenses'] === true,
  };
}

interface Card { key: string; label: string; value: string; hint: string; tone: string; bad?: boolean }

/**
 * "All service details" and "All goods details" (the salon, beside its dashboard, which stays as it is): what the services, or the goods,
 * sold, what was spent on them (an expense in the Shop unit is the goods', any other the services'), and the cash in hand (the cash
 * received less the expenses paid in cash). Every service or product with its figures, each line sold, each expense, and each unit.
 */
@Component({
  selector: 'app-kind-details',
  imports: [FormsModule, StickyRowDirective],
  template: `
    @for (k of [motion.tick()]; track k) {
    <div class="space-y-4 animate-fade-in-up">
      <div class="g-toolbar">
        <div class="g-seg" role="tablist">
          @for (t of tabs; track t) {
            <button type="button" role="tab" class="pill-tab" [class.is-active]="tab() === t" [attr.aria-selected]="tab() === t" (click)="tab.set(t)" [attr.data-testid]="'kd-tab-' + t">{{ tabLabel(t) }}</button>
          }
        </div>
        <span class="g-grow"></span>
        @for (p of periods; track p) {
          <button type="button" class="pill-tab slim-tab" [class.is-active]="period() === p" (click)="setPeriod(p)" [attr.data-testid]="'kd-period-' + p">{{ periodLabel(p) }}</button>
        }
        @if (period() === 'custom') {
          <input type="date" class="filter-select" [ngModel]="from()" (ngModelChange)="from.set($event)" [attr.aria-label]="i18n.t('kd.from')" data-testid="kd-from">
          <input type="date" class="filter-select" [ngModel]="to()" (ngModelChange)="to.set($event)" [attr.aria-label]="i18n.t('kd.to')" data-testid="kd-to">
          <button type="button" class="btn-primary ph-btn" (click)="load()" data-testid="kd-apply">{{ i18n.t('ad.apply') }}</button>
        }
      </div>

      @if (error(); as message) {
        <div class="section-card p-6 text-center space-y-3" role="alert">
          <p class="text-slate-500 text-sm">{{ message }}</p>
          <button type="button" class="btn-primary" (click)="load()">{{ i18n.t('common.retry') }}</button>
        </div>
      } @else if (data(); as d) {
        <div appStickyRow class="kpi-row kd-cards" data-testid="kd-cards">
          @for (c of cards(); track c.key) {
            <div class="kpi-card kpi-slim g-look kd-card" [class]="c.tone" [attr.data-testid]="'kd-card-' + c.key">
              <p class="label-eyebrow">{{ c.label }}</p>
              <h3 class="font-black tracking-tight kd-num" [class.kd-bad]="c.bad">{{ c.value }}</h3>
              <p class="kd-hint">{{ c.hint }}</p>
            </div>
          }
        </div>

        @if (tab() === 'items') {
          <div class="table-scroll-container fit-page">
            <table class="grid-table g-grid" data-testid="kd-items">
              <thead><tr>
                <th class="no-col">#</th>
                <th>{{ i18n.t(goods() ? 'kd.col.product' : 'kd.col.service') }}</th>
                <th>{{ i18n.t('dep.col.unit') }}</th>
                <th>{{ i18n.t('kd.col.category') }}</th>
                <th class="text-right">{{ i18n.t('dep.col.price') }}</th>
                @if (goods()) {
                  <th class="text-right">{{ i18n.t('kd.col.stock') }}</th>
                  @if (!d.profitHidden) { <th class="text-right">{{ i18n.t('kd.col.cost_price') }}</th><th class="text-right">{{ i18n.t('kd.col.stock_value') }}</th> }
                } @else {
                  <th class="text-right">{{ i18n.t('kd.col.duration') }}</th>
                }
                <th class="text-right">{{ i18n.t(goods() ? 'kd.col.qty_sold' : 'kd.col.times_done') }}</th>
                <th class="text-right">{{ i18n.t('kd.col.sales') }}</th>
                @if (goods() && !d.profitHidden) { <th class="text-right">{{ i18n.t('dep.col.profit') }}</th> }
                <th>{{ i18n.t('g.status') }}</th>
              </tr></thead>
              <tbody>
                @for (i of d.items; track i.id) {
                  <tr [attr.data-testid]="'kd-item-' + i.id">
                    <td class="no-col">{{ $index + 1 }}</td>
                    <td class="font-bold">{{ i.name }}</td>
                    <td>{{ unitName(i.departmentId, i.unitLabel) }}</td>
                    <td>{{ i.category ?? '—' }}</td>
                    <td class="text-right">{{ tsh(i.price) }}</td>
                    @if (goods()) {
                      <td class="text-right" [class.kd-bad]="i.active && (i.stock ?? 0) <= (i.minStock ?? 0)">{{ i.stock ?? 0 }} {{ i.measure ?? '' }}</td>
                      @if (!d.profitHidden) { <td class="text-right">{{ tsh(i.costPrice ?? 0) }}</td><td class="text-right">{{ tsh(i.stockValue ?? 0) }}</td> }
                    } @else {
                      <td class="text-right">{{ i.durationMinutes ? i18n.t('kd.minutes', i.durationMinutes) : '—' }}</td>
                    }
                    <td class="text-right">{{ i.qty }}</td>
                    <td class="text-right font-black">{{ tsh(i.sales) }}</td>
                    @if (goods() && !d.profitHidden) { <td class="text-right" [class.kd-bad]="(i.profit ?? 0) < 0" [class.kd-good]="(i.profit ?? 0) > 0">{{ tsh(i.profit ?? 0) }}</td> }
                    <td><span class="ph-badge" [class.ph-good]="i.active" [class.ph-bad]="!i.active">{{ i18n.t(i.active ? 'dep.on' : 'dep.off') }}</span></td>
                  </tr>
                } @empty {
                  <tr><td [attr.colspan]="12" class="ph-muted" data-testid="kd-items-empty">{{ i18n.t('kd.empty') }}</td></tr>
                }
              </tbody>
              <tfoot><tr class="font-black">
                <td></td><td>{{ i18n.t('export.total') }}</td><td></td><td></td><td></td>
                @if (goods()) {
                  <td></td>
                  @if (!d.profitHidden) { <td></td><td class="text-right">{{ tsh(d.cards.stockValue ?? 0) }}</td> }
                } @else { <td></td> }
                <td class="text-right">{{ d.cards.qty }}</td>
                <td class="text-right" data-testid="kd-items-total">{{ tsh(d.cards.sales) }}</td>
                @if (goods() && !d.profitHidden) { <td class="text-right">{{ tsh(d.cards.sales - (d.cards.cost ?? 0)) }}</td> }
                <td></td>
              </tr></tfoot>
            </table>
          </div>
        } @else if (tab() === 'lines') {
          <div class="table-scroll-container fit-page">
            <table class="grid-table g-grid" data-testid="kd-lines">
              <thead><tr>
                <th class="no-col">#</th><th>{{ i18n.t('kd.col.when') }}</th><th>{{ i18n.t('kd.col.receipt') }}</th><th>{{ i18n.t('kd.col.client') }}</th>
                <th>{{ i18n.t(goods() ? 'kd.col.product' : 'kd.col.service') }}</th>
                @if (!goods()) { <th>{{ i18n.t('kd.col.staff') }}</th> }
                <th class="text-right">{{ i18n.t('kd.col.qty') }}</th><th class="text-right">{{ i18n.t('dep.col.price') }}</th><th class="text-right">{{ i18n.t('kd.col.amount') }}</th>
                @if (goods() && !d.profitHidden) { <th class="text-right">{{ i18n.t('dep.col.profit') }}</th> }
              </tr></thead>
              <tbody>
                @for (l of d.lines; track l.id) {
                  <tr [attr.data-testid]="'kd-line-' + l.id">
                    <td class="no-col">{{ $index + 1 }}</td>
                    <td>{{ l.at }}</td>
                    <td>{{ l.receipt }}</td>
                    <td>{{ l.client ?? '—' }}</td>
                    <td class="font-bold">{{ l.item }}</td>
                    @if (!goods()) { <td>{{ l.staff ?? '—' }}</td> }
                    <td class="text-right">{{ l.qty }}</td>
                    <td class="text-right">{{ tsh(l.price) }}</td>
                    <td class="text-right font-black">{{ tsh(l.amount) }}</td>
                    @if (goods() && !d.profitHidden) { <td class="text-right" [class.kd-bad]="(l.profit ?? 0) < 0">{{ tsh(l.profit ?? 0) }}</td> }
                  </tr>
                } @empty {
                  <tr><td [attr.colspan]="10" class="ph-muted" data-testid="kd-lines-empty">{{ i18n.t('kd.empty') }}</td></tr>
                }
              </tbody>
              <tfoot><tr class="font-black">
                <td></td><td>{{ i18n.t('export.total') }}</td><td></td><td></td><td></td>
                @if (!goods()) { <td></td> }
                <td class="text-right">{{ d.cards.qty }}</td><td></td>
                <td class="text-right" data-testid="kd-lines-total">{{ tsh(d.cards.sales) }}</td>
                @if (goods() && !d.profitHidden) { <td></td> }
              </tr></tfoot>
            </table>
          </div>
          @if (d.truncatedLines) { <p class="ph-muted text-xs">{{ i18n.t('kd.truncated') }}</p> }
        } @else if (tab() === 'expenses') {
          <div class="table-scroll-container fit-page">
            <table class="grid-table g-grid" data-testid="kd-expenses">
              <thead><tr>
                <th class="no-col">#</th><th>{{ i18n.t('kd.col.date') }}</th><th>{{ i18n.t('dep.col.unit') }}</th><th>{{ i18n.t('kd.col.category') }}</th>
                <th>{{ i18n.t('kd.col.description') }}</th><th>{{ i18n.t('kd.col.method') }}</th><th class="text-right">{{ i18n.t('kd.col.amount') }}</th>
              </tr></thead>
              <tbody>
                @for (e of d.expenses; track e.id) {
                  <tr [attr.data-testid]="'kd-expense-' + e.id">
                    <td class="no-col">{{ $index + 1 }}</td>
                    <td>{{ e.date }}</td>
                    <td>{{ unitName(e.departmentId, e.unitLabel) }}</td>
                    <td>{{ e.category }}</td>
                    <td>{{ e.description }}</td>
                    <td><span class="ph-badge" [class.ph-good]="e.method === 'cash'">{{ methodLabel(e.method) }}</span></td>
                    <td class="text-right font-black">{{ tsh(e.amount) }}</td>
                  </tr>
                } @empty {
                  <tr><td colspan="7" class="ph-muted" data-testid="kd-expenses-empty">{{ i18n.t(goods() ? 'kd.expenses.empty.goods' : 'kd.empty') }}</td></tr>
                }
              </tbody>
              <tfoot><tr class="font-black">
                <td></td><td>{{ i18n.t('export.total') }}</td><td></td><td></td><td></td>
                <td>{{ i18n.t('kd.cash.part', tsh(d.cards.cashExpenses)) }}</td>
                <td class="text-right" data-testid="kd-expenses-total">{{ tsh(d.cards.expenses) }}</td>
              </tr></tfoot>
            </table>
          </div>
          @if (d.truncatedExpenses) { <p class="ph-muted text-xs">{{ i18n.t('kd.truncated') }}</p> }
        } @else {
          <div class="table-scroll-container fit-page">
            <table class="grid-table g-grid" data-testid="kd-units">
              <thead><tr>
                <th class="no-col">#</th><th>{{ i18n.t('dep.col.unit') }}</th><th class="text-right">{{ i18n.t('kd.col.qty') }}</th>
                <th class="text-right">{{ i18n.t('kd.col.sales') }}</th><th class="text-right">{{ i18n.t('dep.col.expenses') }}</th><th class="text-right">{{ i18n.t('kd.col.balance') }}</th>
              </tr></thead>
              <tbody>
                @for (u of d.units; track u.id) {
                  <tr [attr.data-testid]="'kd-unit-' + (u.code ?? u.id)">
                    <td class="no-col">{{ $index + 1 }}</td>
                    <td class="font-bold">{{ unitName(u.id, u.label) }}</td>
                    <td class="text-right">{{ u.qty }}</td>
                    <td class="text-right">{{ tsh(u.sales) }}</td>
                    <td class="text-right">{{ tsh(u.expenses) }}</td>
                    <td class="text-right font-black" [class.kd-bad]="u.balance < 0" [class.kd-good]="u.balance > 0">{{ tsh(u.balance) }}</td>
                  </tr>
                }
              </tbody>
              <tfoot><tr class="font-black">
                <td></td><td>{{ i18n.t('export.total') }}</td><td class="text-right">{{ d.cards.qty }}</td>
                <td class="text-right">{{ tsh(d.cards.sales) }}</td><td class="text-right">{{ tsh(d.cards.expenses) }}</td>
                <td class="text-right" [class.kd-bad]="d.cards.sales - d.cards.expenses < 0">{{ tsh(d.cards.sales - d.cards.expenses) }}</td>
              </tr></tfoot>
            </table>
          </div>
        }
        <p class="ph-muted text-xs">{{ i18n.t(goods() ? 'kd.note.goods' : 'kd.note.services') }}</p>
      } @else {
        <div class="skeleton-box" style="height: 160px; border-radius: 10px;"></div>
      }
    </div>
    }
  `,
  styles: [`
    .kd-cards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
    @media (min-width: 900px) { .kd-cards { grid-template-columns: none; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); } }
    .kd-card { min-width: 0; border-top: 3px solid var(--g-t, #cbd5e1); }
    .kd-num { font-size: clamp(14px, 1.15vw, 20px); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .kd-hint { font-size: 10.5px; opacity: .7; margin-top: 1px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .kd-bad { color: #dc2626 !important; }
    .kd-good { color: #059669; }
  `],
})
export class KindDetailsPage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  protected readonly deps = inject(DepartmentsService);
  protected readonly i18n = inject(I18nService);
  protected readonly motion = inject(MotionService);
  protected readonly tsh = tsh;
  protected readonly kind = signal<Kind>('services');
  protected readonly goods = computed(() => this.kind() === 'goods');
  protected readonly tabs: Tab[] = ['items', 'lines', 'expenses', 'units'];
  protected readonly periods: Period[] = ['today', 'week', 'month', 'year', 'custom'];
  protected readonly tab = signal<Tab>('items');
  protected readonly period = signal<Period>('month');
  protected readonly from = signal(dayOf(new Date(new Date().getFullYear(), new Date().getMonth(), 1)));
  protected readonly to = signal(dayOf(new Date()));
  protected readonly data = signal<KindDetails | null>(null);
  protected readonly error = signal<string | null>(null);

  protected readonly cards = computed<Card[]>(() => {
    const d = this.data();
    if (!d) return [];
    const c = d.cards;
    const goods = d.kind === 'goods';
    const out: Card[] = [
      { key: 'sales', label: this.i18n.t(goods ? 'kd.card.goods_sales' : 'kd.card.services_sales'), value: tsh(c.sales), hint: this.i18n.t(goods ? 'kd.hint.items_sold' : 'kd.hint.services_done', c.qty), tone: 'g-t-green' },
      { key: 'expenses', label: this.i18n.t('kd.card.expenses'), value: tsh(c.expenses), hint: this.i18n.t('kd.hint.expenses', c.expenseCount), tone: 'g-t-red' },
      { key: 'cash_received', label: this.i18n.t('kd.card.cash_received'), value: tsh(c.cashReceived), hint: this.i18n.t('kd.hint.cash_received'), tone: 'g-t-teal' },
      { key: 'cash_expenses', label: this.i18n.t('kd.card.cash_expenses'), value: tsh(c.cashExpenses), hint: this.i18n.t('kd.hint.cash_expenses'), tone: 'g-t-yellow' },
      { key: 'cash_in_hand', label: this.i18n.t('kd.card.cash_in_hand'), value: tsh(c.cashInHand), hint: this.i18n.t('kd.hint.cash_in_hand'), tone: 'g-t-purple', bad: c.cashInHand < 0 },
    ];
    if (goods) {
      out.push({ key: 'stock', label: this.i18n.t('kd.card.products'), value: String(c.count), hint: this.i18n.t('kd.hint.low_stock', c.lowStock), tone: 'g-t-blue' });
      if (c.profit !== null) out.push({ key: 'profit', label: this.i18n.t('kd.card.profit'), value: tsh(c.profit), hint: this.i18n.t('kd.hint.profit'), tone: 'g-t-violet', bad: c.profit < 0 });
    } else {
      out.push({ key: 'count', label: this.i18n.t('kd.card.services'), value: String(c.count), hint: this.i18n.t('kd.hint.services'), tone: 'g-t-blue' });
    }
    return out;
  });

  ngOnInit(): void {
    this.kind.set(this.route.snapshot.data['kind'] === 'goods' ? 'goods' : 'services');
    void this.load();
  }

  protected tabLabel(t: Tab): string {
    if (t === 'items') return this.i18n.t(this.goods() ? 'kd.tab.goods' : 'kd.tab.services');
    return this.i18n.t('kd.tab.' + t);
  }

  protected periodLabel(p: Period): string {
    return p === 'custom' ? this.i18n.t('kd.period.custom') : this.i18n.t('period.' + p);
  }

  protected setPeriod(p: Period): void {
    this.period.set(p);
    if (p === 'custom') return;
    const now = new Date();
    const to = dayOf(now);
    let from = to;
    if (p === 'week') {
      const monday = new Date(now);
      monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
      from = dayOf(monday);
    } else if (p === 'month') {
      from = dayOf(new Date(now.getFullYear(), now.getMonth(), 1));
    } else if (p === 'year') {
      from = dayOf(new Date(now.getFullYear(), 0, 1));
    }
    this.from.set(from);
    this.to.set(to);
    void this.load();
  }

  protected async load(): Promise<void> {
    this.error.set(null);
    this.data.set(null);
    try {
      const params = new HttpParams().set('kind', this.kind()).set('from', this.from()).set('to', this.to());
      this.data.set(readKindDetails(await firstValueFrom(this.http.get(`${API}/inventory/salon/kind-details`, { params }))));
    } catch (err) {
      this.error.set(offline(err) ? this.i18n.t('error.offline') : (serverMessage(err) ?? this.i18n.t('error.generic')));
    }
  }

  /** A unit in the reader's language (a built-in one by its code), else what the server called it. */
  protected unitName(id: number | null, fallback: string | null): string {
    const u = id === null ? undefined : this.data()?.units.find((x) => x.id === id);
    if (u) return this.deps.label(u);
    // a unit with nothing in the period: the server's own "sw / en" name, in the language on screen
    const parts = (fallback ?? '').split(' / ');
    return parts.length === 2 ? parts[this.i18n.lang() === 'sw' ? 0 : 1] : (fallback ?? '—');
  }

  protected methodLabel(m: string): string {
    const key = 'cr.method.' + m;
    const t = this.i18n.t(key);
    return t === key ? m : t;
  }
}

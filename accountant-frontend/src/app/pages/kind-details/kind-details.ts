import { HttpClient, HttpParams } from '@angular/common/http';
import { AfterViewInit, Component, ElementRef, OnDestroy, OnInit, ViewChild, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../../environments/environment';
import { DepartmentsService } from '../../core/departments.service';
import { dayOf, offline, serverMessage, tsh } from '../../core/format';
import { I18nService } from '../../core/i18n.service';
import { MotionService } from '../../core/services/motion.service';
import { ModalDialogComponent } from '../../shared/components/modal-dialog/modal-dialog';
import { PeriodMode, PeriodPick, PeriodPickerComponent, periodOf } from '../../shared/components/period-picker/period-picker';

const API = environment.apiUrl;

export type Kind = 'services' | 'goods';
type Tab = 'items' | 'lines' | 'expenses' | 'units';
export type Mode = PeriodMode;
export { periodOf };

export interface KindUnit { id: number; code: string | null; name: string | null; label: string; sales: number; qty: number; expenses: number; balance: number; profit: number | null }
export interface KindItem {
  id: number; name: string; category: string | null; departmentId: number | null; unitLabel: string | null; price: number; active: boolean; qty: number; sales: number;
  durationMinutes: number | null; stock: number | null; minStock: number | null; measure: string | null; costPrice: number | null; stockValue: number | null; cost: number | null; profit: number | null;
}
export interface KindLine { id: number; departmentId: number | null; receipt: string; at: string; client: string | null; item: string; staff: string | null; qty: number; price: number; amount: number; status: string; cost: number | null; profit: number | null }
export interface KindExpense { id: number; date: string; category: string; description: string; amount: number; method: string; departmentId: number | null; unitLabel: string | null }
export interface KindCards {
  sales: number; qty: number; lines: number; expenses: number; expenseCount: number; cashReceived: number; cashExpenses: number; cashInHand: number; receivedTotal: number; bank: number;
  count: number; lowStock: number; stockValue: number | null; cost: number | null; profit: number | null;
}
export interface KindDetails {
  kind: Kind; from: string; to: string; cards: KindCards; units: KindUnit[]; items: KindItem[]; lines: KindLine[]; expenses: KindExpense[];
  /** All the money received in the period, by how it was paid (cash, bank, M-Pesa ...). */
  received: { method: string; amount: number }[];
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
      cashReceived: num(c['cash_received']), cashExpenses: num(c['cash_expenses']), cashInHand: num(c['cash_in_hand']), receivedTotal: num(c['received_total']), bank: num(c['bank']),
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
      id: num(l['id']), departmentId: numOrNull(l['department_id']), receipt: String(l['receipt'] ?? ''), at: String(l['at'] ?? ''), client: strOrNull(l['client']), item: String(l['item'] ?? ''),
      staff: strOrNull(l['staff']), qty: num(l['qty']), price: num(l['price']), amount: num(l['amount']), status: String(l['status'] ?? ''),
      cost: numOrNull(l['cost']), profit: numOrNull(l['profit']),
    })),
    expenses: list(d['expenses']).map((e) => ({
      id: num(e['id']), date: String(e['date'] ?? ''), category: String(e['category'] ?? ''), description: String(e['description'] ?? ''), amount: num(e['amount']),
      method: String(e['method'] ?? 'cash'), departmentId: numOrNull(e['department_id']), unitLabel: strOrNull(e['unit_label']),
    })),
    received: list(d['received']).map((m) => ({ method: String(m['method'] ?? 'cash'), amount: num(m['amount']) })),
    profitHidden: d['profit_hidden'] === true,
    truncatedLines: obj(d['truncated'])['lines'] === true,
    truncatedExpenses: obj(d['truncated'])['expenses'] === true,
  };
}

interface Card { key: string; label: string; value: string; hint: string; tone: string; bad?: boolean; byMethod?: boolean }

/**
 * "All service details" and "All goods details" (the salon, beside its dashboard, which stays as it is): what the services, or the goods,
 * sold, what was spent on them (an expense in the Shop unit is the goods', any other the services'), and the cash in hand (the cash
 * received less the expenses paid in cash). Every service or product with its figures, each line sold, each expense, and each unit.
 * The period is one simple filter in the bar at the top of the page (Day, Week, Month or Year around one date picked, opening on today); the table
 * scrolls inside its own box, the page itself stays put.
 */
@Component({
  selector: 'app-kind-details',
  imports: [FormsModule, PeriodPickerComponent, ModalDialogComponent],
  template: `
    @for (k of [motion.tick()]; track k) {
    <div class="kd-page animate-fade-in-up">
      @if (error(); as message) {
        <div class="section-card p-6 text-center space-y-3" role="alert">
          <p class="text-slate-500 text-sm">{{ message }}</p>
          <button type="button" class="btn-primary" (click)="load()">{{ i18n.t('common.retry') }}</button>
        </div>
      } @else if (data(); as d) {
        <div class="kpi-row kd-cards" data-testid="kd-cards">
          @for (c of cards(); track c.key) {
            <div class="kpi-card kpi-slim g-look kd-card" [class]="c.tone" [attr.data-testid]="'kd-card-' + c.key">
              <p class="label-eyebrow">{{ c.label }}</p>
              <h3 class="font-black tracking-tight kd-num" [class.kd-bad]="c.bad">{{ c.value }}</h3>
              <p class="kd-hint" [title]="c.hint">{{ c.hint }}</p>
              @if (c.byMethod) {
                <!-- all the money received, by how it was paid (cash, bank, M-Pesa ...) -->
                <button type="button" class="kd-card-btn" (click)="methodsOpen.set(true)" [title]="i18n.t('kd.methods.open')" [attr.aria-label]="i18n.t('kd.methods.open')" data-testid="kd-methods-open">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="6" width="20" height="13" rx="2"/><path d="M2 10h20M6 15h4M15 15h3"/></svg>
                  <span>{{ i18n.t('kd.methods.btn') }}</span>
                </button>
              }
            </div>
          }
        </div>

        <!-- the table's own bar, touching it: the tabs, the search, the unit, the period (one date field) -->
        <div class="kd-bar" data-testid="kd-bar">
          <div class="kd-tabs" role="tablist">
            @for (t of tabs; track t) {
              <button type="button" role="tab" class="kd-tab" [class.on]="tab() === t" [attr.aria-selected]="tab() === t" (click)="openTab(t)" [attr.data-testid]="'kd-tab-' + t">{{ tabLabel(t) }}</button>
            }
          </div>
          <input class="kd-input kd-search" type="search" [ngModel]="query()" (ngModelChange)="query.set($event)" [placeholder]="i18n.t('kd.search')" [attr.aria-label]="i18n.t('kd.search')" data-testid="kd-search">
          @if (tab() !== 'units') {
            <select class="kd-input kd-unit" [ngModel]="unitFilter()" (ngModelChange)="unitFilter.set($event)" [attr.aria-label]="i18n.t('dep.col.unit')" data-testid="kd-unit">
              <option value="">{{ i18n.t('kd.unit.all') }}</option>
              @for (u of d.units; track u.id) { <option [value]="'' + u.id">{{ unitName(u.id, u.label) }}</option> }
            </select>
          }
          <app-period-picker [mode]="mode()" [date]="anchor()" (picked)="onPick($event)" />
          <button type="button" (click)="load()" [disabled]="loading()" class="kd-refresh" [title]="i18n.t('common.refresh')" [attr.aria-label]="i18n.t('common.refresh')">
            <svg class="w-4 h-4" [class.animate-spin]="loading()" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/></svg>
          </button>
          <div class="kd-pager" data-testid="kd-pager">
            <select class="kd-input kd-size" [ngModel]="'' + pageSize()" (ngModelChange)="setPageSize(+$event)" [attr.aria-label]="i18n.t('table.rows')" [title]="i18n.t('table.rows')" data-testid="kd-size">
              @for (n of pageSizes; track n) { <option [value]="'' + n">{{ n }}</option> }
            </select>
            <span class="kd-range" data-testid="kd-range">{{ rangeFrom() }}–{{ rangeTo() }} {{ i18n.t('table.of') }} {{ shownCount() }}</span>
            <button type="button" class="kd-refresh" (click)="goPage(pageNow() - 1)" [disabled]="pageNow() <= 1" [title]="i18n.t('table.prev')" [attr.aria-label]="i18n.t('table.prev')" data-testid="kd-prev">
              <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5"><path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7"/></svg>
            </button>
            <button type="button" class="kd-refresh" (click)="goPage(pageNow() + 1)" [disabled]="pageNow() >= pages()" [title]="i18n.t('table.next')" [attr.aria-label]="i18n.t('table.next')" data-testid="kd-next">
              <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5"><path stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7"/></svg>
            </button>
          </div>
        </div>
        <div #box class="table-scroll-container kd-scroll" [style.max-height.px]="boxHeight()" data-testid="kd-box">
        @if (tab() === 'items') {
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
                @for (i of paged(items()); track i.id) {
                  <tr [attr.data-testid]="'kd-item-' + i.id">
                    <td class="no-col">{{ offset() + $index + 1 }}</td>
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
                  @if (!d.profitHidden) { <td></td><td class="text-right">{{ tsh(itemTotals().stockValue) }}</td> }
                } @else { <td></td> }
                <td class="text-right">{{ itemTotals().qty }}</td>
                <td class="text-right" data-testid="kd-items-total">{{ tsh(itemTotals().sales) }}</td>
                @if (goods() && !d.profitHidden) { <td class="text-right">{{ tsh(itemTotals().profit) }}</td> }
                <td></td>
              </tr></tfoot>
            </table>
        } @else if (tab() === 'lines') {
            <table class="grid-table g-grid" data-testid="kd-lines">
              <thead><tr>
                <th class="no-col">#</th><th>{{ i18n.t('kd.col.when') }}</th><th>{{ i18n.t('kd.col.receipt') }}</th><th>{{ i18n.t('kd.col.client') }}</th>
                <th>{{ i18n.t(goods() ? 'kd.col.product' : 'kd.col.service') }}</th><th>{{ i18n.t('dep.col.unit') }}</th>
                @if (!goods()) { <th>{{ i18n.t('kd.col.staff') }}</th> }
                <th class="text-right">{{ i18n.t('kd.col.qty') }}</th><th class="text-right">{{ i18n.t('dep.col.price') }}</th><th class="text-right">{{ i18n.t('kd.col.amount') }}</th>
                @if (goods() && !d.profitHidden) { <th class="text-right">{{ i18n.t('dep.col.profit') }}</th> }
              </tr></thead>
              <tbody>
                @for (l of paged(lines()); track l.id) {
                  <tr [attr.data-testid]="'kd-line-' + l.id">
                    <td class="no-col">{{ offset() + $index + 1 }}</td>
                    <td>{{ l.at }}</td>
                    <td>{{ l.receipt }}</td>
                    <td>{{ l.client ?? '—' }}</td>
                    <td class="font-bold">{{ l.item }}</td>
                    <td>{{ unitName(l.departmentId, null) }}</td>
                    @if (!goods()) { <td>{{ l.staff ?? '—' }}</td> }
                    <td class="text-right">{{ l.qty }}</td>
                    <td class="text-right">{{ tsh(l.price) }}</td>
                    <td class="text-right font-black">{{ tsh(l.amount) }}</td>
                    @if (goods() && !d.profitHidden) { <td class="text-right" [class.kd-bad]="(l.profit ?? 0) < 0">{{ tsh(l.profit ?? 0) }}</td> }
                  </tr>
                } @empty {
                  <tr><td [attr.colspan]="11" class="ph-muted" data-testid="kd-lines-empty">{{ i18n.t('kd.empty') }}</td></tr>
                }
              </tbody>
              <tfoot><tr class="font-black">
                <td></td><td>{{ i18n.t('export.total') }}</td><td></td><td></td><td></td><td></td>
                @if (!goods()) { <td></td> }
                <td class="text-right">{{ lineTotals().qty }}</td><td></td>
                <td class="text-right" data-testid="kd-lines-total">{{ tsh(lineTotals().amount) }}</td>
                @if (goods() && !d.profitHidden) { <td class="text-right">{{ tsh(lineTotals().profit) }}</td> }
              </tr></tfoot>
            </table>
        } @else if (tab() === 'expenses') {
            <table class="grid-table g-grid" data-testid="kd-expenses">
              <thead><tr>
                <th class="no-col">#</th><th>{{ i18n.t('kd.col.date') }}</th><th>{{ i18n.t('dep.col.unit') }}</th><th>{{ i18n.t('kd.col.category') }}</th>
                <th>{{ i18n.t('kd.col.description') }}</th><th>{{ i18n.t('kd.col.method') }}</th><th class="text-right">{{ i18n.t('kd.col.amount') }}</th>
              </tr></thead>
              <tbody>
                @for (e of paged(expenses()); track e.id) {
                  <tr [attr.data-testid]="'kd-expense-' + e.id">
                    <td class="no-col">{{ offset() + $index + 1 }}</td>
                    <td>{{ e.date }}</td>
                    <td>{{ unitName(e.departmentId, e.unitLabel) }}</td>
                    <td>{{ e.category }}</td>
                    <td class="g-long" [title]="e.description">{{ e.description }}</td>
                    <td><span class="ph-badge" [class.ph-good]="e.method === 'cash'">{{ methodLabel(e.method) }}</span></td>
                    <td class="text-right font-black">{{ tsh(e.amount) }}</td>
                  </tr>
                } @empty {
                  <tr><td colspan="7" class="ph-muted" data-testid="kd-expenses-empty">{{ i18n.t(goods() ? 'kd.expenses.empty.goods' : 'kd.empty') }}</td></tr>
                }
              </tbody>
              <tfoot><tr class="font-black">
                <td></td><td>{{ i18n.t('export.total') }}</td><td></td><td></td><td></td>
                <td>{{ i18n.t('kd.cash.part', tsh(expenseTotals().cash)) }}</td>
                <td class="text-right" data-testid="kd-expenses-total">{{ tsh(expenseTotals().amount) }}</td>
              </tr></tfoot>
            </table>
        } @else {
            <table class="grid-table g-grid" data-testid="kd-units">
              <thead><tr>
                <th class="no-col">#</th><th>{{ i18n.t('dep.col.unit') }}</th><th class="text-right">{{ i18n.t('kd.col.qty') }}</th>
                <th class="text-right">{{ i18n.t('kd.col.sales') }}</th><th class="text-right">{{ i18n.t('dep.col.expenses') }}</th><th class="text-right">{{ i18n.t('kd.col.balance') }}</th>
              </tr></thead>
              <tbody>
                @for (u of paged(units()); track u.id) {
                  <tr [attr.data-testid]="'kd-unit-' + (u.code ?? u.id)">
                    <td class="no-col">{{ offset() + $index + 1 }}</td>
                    <td class="font-bold">{{ unitName(u.id, u.label) }}</td>
                    <td class="text-right">{{ u.qty }}</td>
                    <td class="text-right">{{ tsh(u.sales) }}</td>
                    <td class="text-right">{{ tsh(u.expenses) }}</td>
                    <td class="text-right font-black" [class.kd-bad]="u.balance < 0" [class.kd-good]="u.balance > 0">{{ tsh(u.balance) }}</td>
                  </tr>
                } @empty {
                  <tr><td colspan="6" class="ph-muted">{{ i18n.t('kd.empty') }}</td></tr>
                }
              </tbody>
              <tfoot><tr class="font-black">
                <td></td><td>{{ i18n.t('export.total') }}</td><td class="text-right">{{ d.cards.qty }}</td>
                <td class="text-right">{{ tsh(d.cards.sales) }}</td><td class="text-right">{{ tsh(d.cards.expenses) }}</td>
                <td class="text-right" [class.kd-bad]="d.cards.sales - d.cards.expenses < 0">{{ tsh(d.cards.sales - d.cards.expenses) }}</td>
              </tr></tfoot>
            </table>
        }
        </div>
        <p class="ph-muted kd-note">{{ i18n.t(goods() ? 'kd.note.goods' : 'kd.note.services') }}@if (d.truncatedLines || d.truncatedExpenses) { {{ ' ' + i18n.t('kd.truncated') }} }</p>
      } @else {
        <div class="skeleton-box" style="height: 160px; border-radius: 10px;"></div>
      }
    </div>
    }

    <app-modal-dialog [show]="methodsOpen()" [eyebrow]="i18n.t(goods() ? 'kd.tab.goods' : 'kd.tab.services')" [title]="i18n.t('kd.methods.title')" size="sm" (close)="methodsOpen.set(false)">
      <div slot="body" class="space-y-2" data-testid="kd-methods">
        <p class="ph-muted text-xs">{{ i18n.t('kd.methods.note', methodsPeriod()) }}</p>
        <table class="grid-table g-grid kd-methods">
          <thead><tr><th class="no-col">#</th><th>{{ i18n.t('kd.col.method') }}</th><th class="text-right">{{ i18n.t('kd.col.amount') }}</th><th class="text-right">%</th></tr></thead>
          <tbody>
            @for (m of data()?.received ?? []; track m.method) {
              <tr [attr.data-testid]="'kd-method-' + m.method">
                <td class="no-col">{{ $index + 1 }}</td>
                <td class="font-bold">{{ methodName(m.method) }}</td>
                <td class="text-right font-black">{{ tsh(m.amount) }}</td>
                <td class="text-right">{{ share(m.amount) }}</td>
              </tr>
            } @empty {
              <tr><td colspan="4" class="ph-muted">{{ i18n.t('kd.methods.none') }}</td></tr>
            }
          </tbody>
          <tfoot><tr class="font-black"><td></td><td>{{ i18n.t('export.total') }}</td><td class="text-right" data-testid="kd-methods-total">{{ tsh(data()?.cards?.receivedTotal ?? 0) }}</td><td class="text-right">100%</td></tr></tfoot>
        </table>
      </div>
      <div slot="footer" class="flex justify-end">
        <button type="button" class="modal-cancel-btn" (click)="methodsOpen.set(false)">{{ i18n.t('common.close') }}</button>
      </div>
    </app-modal-dialog>
  `,
  styles: [`
    .kd-page { display: flex; flex-direction: column; gap: 12px; }
    /* every card in one row (two per row on a phone); the amounts get smaller with the screen so they always show in full, never cut with "..." */
    .kd-cards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; position: static; padding: 0; }
    @media (min-width: 900px) { .kd-cards { grid-template-columns: none; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); } }
    .kd-cards .kd-card.kpi-slim { padding: 7px 9px !important; }
    .kd-card { position: relative; min-width: 0; border-top: 3px solid var(--g-t, #cbd5e1); }
    .kd-card-btn { position: absolute; right: 8px; bottom: 8px; display: inline-flex; align-items: center; gap: 5px; height: 26px; padding: 0 8px; border-radius: 8px; border: 1.5px solid var(--g-t, #14b8a6); background: color-mix(in srgb, var(--g-t, #14b8a6) 18%, transparent); color: var(--g-tl, #0f766e); font-size: 11px; font-weight: 800; cursor: pointer; }
    .kd-card-btn:hover { background: color-mix(in srgb, var(--g-t, #14b8a6) 32%, transparent); }
    .kd-card-btn:focus-visible { outline: 2px solid var(--g-t, #14b8a6); outline-offset: 2px; }
    .kd-methods { width: 100%; }
    .kd-card:has(.kd-card-btn) .kd-hint { padding-right: 92px; }
    .kd-cards .kd-card h3.kd-num { font-size: clamp(11px, 0.9vw, 18px) !important; margin-top: 2px !important; white-space: nowrap; overflow: visible; letter-spacing: -.02em; line-height: 1.2; }
    .kd-cards .kd-card .label-eyebrow { font-size: 9.5px; white-space: normal; overflow-wrap: anywhere; }
    .kd-hint { font-size: 10.5px; opacity: .7; margin-top: 1px; white-space: normal; overflow-wrap: anywhere; }
    .kd-bad { color: #dc2626 !important; }
    .kd-good { color: #059669; }
    .kd-search { max-width: 240px; height: 36px; }
    .kd-check { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 700; cursor: pointer; white-space: nowrap; }
    .kd-note { font-size: 11.5px; margin: 0; }
    .kd-bar { display: flex; flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; align-items: center; gap: 4px; padding: 6px; margin-bottom: -12px; border: 1px solid #cbd5e1; border-bottom: 0; border-radius: 10px 10px 0 0; background: #f1f5f9; }
    .kd-bar + .kd-scroll { border-top-left-radius: 0; border-top-right-radius: 0; }
    .kd-tabs { display: inline-flex; gap: 2px; padding: 2px; border-radius: 10px; background: #e2e8f0; }
    .kd-tab { padding: 0 12px; height: 34px; border-radius: 8px; font-size: 13px; font-weight: 800; color: #475569; cursor: pointer; white-space: nowrap; }
    .kd-tab.on { background: #1d4ed8; color: #fff; }
    .kd-input { height: 38px; padding: 0 10px; border: 1px solid #cbd5e1; border-radius: 10px; background: #fff; font-size: 13.5px; font-weight: 700; }
    .kd-search { flex: 1 1 120px; width: 120px; min-width: 80px; max-width: 170px; }
    .kd-unit { flex: 0 1 140px; width: 140px; min-width: 96px; }
    .kd-bar > * { flex-shrink: 0; }
    .kd-bar > .kd-search, .kd-bar > .kd-unit { flex-shrink: 1; }
    .kd-bar::-webkit-scrollbar { display: none; }
    .kd-bar ::ng-deep .pp-field { min-width: 0; }
    .kd-refresh { display: inline-flex; align-items: center; justify-content: center; width: 38px; height: 38px; border: 1px solid #cbd5e1; border-radius: 10px; background: #fff; color: #334155; cursor: pointer; }
    .kd-refresh:disabled { opacity: .6; cursor: not-allowed; }
    .kd-pager { margin-left: auto; display: flex; align-items: center; gap: 4px; }
    .kd-size { width: 58px; padding: 0 4px; cursor: pointer; }
    .kd-range { padding: 0 6px; font-size: 12px; font-weight: 700; opacity: .75; white-space: nowrap; }
    .kd-pager .kd-refresh { width: 32px; }
    .kd-refresh:disabled { opacity: .45; cursor: not-allowed; }
    :host-context(.theme-phone) .kd-bar { background: rgba(255,255,255,.06); border-color: rgba(255,255,255,.18); }
    :host-context(.theme-phone) .kd-tabs { background: rgba(255,255,255,.08); }
    :host-context(.theme-phone) .kd-tab { color: rgba(255,255,255,.8); }
    :host-context(.theme-phone) .kd-tab.on { background: #20b8ce; color: #04202a; }
    :host-context(.theme-phone) .kd-input, :host-context(.theme-phone) .kd-refresh { background: rgba(255,255,255,.08); border-color: rgba(255,255,255,.25); color: #fff; }
    :host-context(.theme-phone) .kd-input option { background: #0d3d4d; color: #fff; }
    /* only the table scrolls: its box reaches the bottom of the window, the header row stays on top */
    .table-scroll-container.kd-scroll { overflow: auto !important; min-height: 160px; }
    .kd-scroll thead th { position: sticky; top: 0; z-index: 2; }
    /* the totals row stays at the bottom of the box, on a solid ground so the rows scroll under it, not through it */
    .kd-scroll tfoot td { position: sticky; bottom: 0; z-index: 2; background: #eef1f6; border-top: 2px solid #cbd5e1; }
    :host-context(.theme-phone) .kd-scroll tfoot td { background: #0d3a4a !important; border-top-color: rgba(255,255,255,.3); }
    .dash-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
    .dash-refresh { display: inline-flex; align-items: center; justify-content: center; width: 38px; height: 38px; border: 1px solid #cbd5e1; border-radius: 10px; background: #fff; color: #334155; cursor: pointer; }
    .dash-refresh:disabled { opacity: .6; cursor: not-allowed; }
  `],
})
export class KindDetailsPage implements OnInit, AfterViewInit, OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  protected readonly deps = inject(DepartmentsService);
  protected readonly i18n = inject(I18nService);
  protected readonly motion = inject(MotionService);
  protected readonly tsh = tsh;

  /** The period bar lives in the breadcrumb row at the top of the page, as on the dashboard. */
  @ViewChild('box') private box?: ElementRef<HTMLElement>;
  /** The window with the money received by how it was paid. */
  protected readonly methodsOpen = signal(false);

  protected readonly kind = signal<Kind>('services');
  protected readonly goods = computed(() => this.kind() === 'goods');
  protected readonly tabs: Tab[] = ['items', 'lines', 'expenses', 'units'];
  protected readonly tab = signal<Tab>('items');

  // the period: a day, a week (Monday to Sunday), a month or a year, around one date; it opens on today, as the dashboard
  protected readonly today = dayOf(new Date());
  protected readonly mode = signal<Mode>('day');
  protected readonly anchor = signal(this.today);
  /** The days asked for: the whole period the date falls in, never past today. */
  protected readonly range = computed<[string, string]>(() => {
    const [from, to] = periodOf(this.mode(), this.anchor());
    return [from, to > this.today ? this.today : to];
  });

  // the filters
  protected readonly query = signal('');
  protected readonly unitFilter = signal('');

  protected readonly data = signal<KindDetails | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly boxHeight = signal(480);
  private loadId = 0;
  private readonly fit = () => this.measure();

  private readonly q = computed(() => this.query().toLowerCase().trim());
  private readonly unitId = computed(() => (this.unitFilter() === '' ? null : Number(this.unitFilter())));
  private readonly has = (...parts: (string | null | undefined)[]) => !this.q() || parts.some((p) => (p ?? '').toLowerCase().includes(this.q()));

  protected readonly items = computed(() => (this.data()?.items ?? []).filter((i) =>
    (this.unitId() === null || i.departmentId === this.unitId()) && this.has(i.name, i.category)));
  protected readonly lines = computed(() => (this.data()?.lines ?? []).filter((l) =>
    (this.unitId() === null || l.departmentId === this.unitId()) && this.has(l.item, l.client, l.staff, l.receipt)));
  protected readonly expenses = computed(() => (this.data()?.expenses ?? []).filter((e) =>
    (this.unitId() === null || e.departmentId === this.unitId()) && this.has(e.category, e.description)));
  protected readonly units = computed(() => (this.data()?.units ?? []).filter((u) => this.has(this.unitName(u.id, u.label))));

  protected readonly itemTotals = computed(() => this.items().reduce((t, i) => ({
    qty: t.qty + i.qty, sales: t.sales + i.sales, profit: t.profit + (i.profit ?? 0), stockValue: t.stockValue + (i.stockValue ?? 0),
  }), { qty: 0, sales: 0, profit: 0, stockValue: 0 }));
  protected readonly lineTotals = computed(() => this.lines().reduce((t, l) => ({ qty: t.qty + l.qty, amount: t.amount + l.amount, profit: t.profit + (l.profit ?? 0) }), { qty: 0, amount: 0, profit: 0 }));
  protected readonly expenseTotals = computed(() => this.expenses().reduce((t, e) => ({ amount: t.amount + e.amount, cash: t.cash + (e.method === 'cash' ? e.amount : 0) }), { amount: 0, cash: 0 }));
  // one page of the table at a time; the page goes back to the first when the tab, the search, the unit or the data change
  protected readonly pageSizes = [10, 25, 50, 100];
  protected readonly pageSize = signal(25);
  private readonly page = signal(1);
  private readonly pageKey = computed(() => [this.tab(), this.q(), this.unitFilter(), this.data()]);
  private lastKey: unknown[] = [];
  protected readonly pages = computed(() => Math.max(1, Math.ceil(this.shownCount() / this.pageSize())));
  protected readonly pageNow = computed(() => {
    const key = this.pageKey();
    const page = this.page(); // always read, so a new page is seen even right after a tab change
    const fresh = key.some((k, i) => k !== this.lastKey[i]);
    return fresh ? 1 : Math.min(page, this.pages());
  });
  protected readonly offset = computed(() => (this.pageNow() - 1) * this.pageSize());
  protected readonly rangeFrom = computed(() => (this.shownCount() === 0 ? 0 : this.offset() + 1));
  protected readonly rangeTo = computed(() => Math.min(this.offset() + this.pageSize(), this.shownCount()));
  protected paged<T>(rows: T[]): T[] {
    return rows.slice(this.offset(), this.offset() + this.pageSize());
  }
  protected goPage(n: number): void {
    this.lastKey = this.pageKey();
    this.page.set(Math.min(Math.max(1, n), this.pages()));
  }
  protected setPageSize(n: number): void {
    this.lastKey = this.pageKey();
    this.pageSize.set(n);
    this.page.set(1);
  }

  protected readonly shownCount = computed(() => {
    const t = this.tab();
    return t === 'items' ? this.items().length : t === 'lines' ? this.lines().length : t === 'expenses' ? this.expenses().length : this.units().length;
  });

  protected readonly cards = computed<Card[]>(() => {
    const d = this.data();
    if (!d) return [];
    const c = d.cards;
    const goods = d.kind === 'goods';
    const out: Card[] = [
      { key: 'sales', label: this.i18n.t(goods ? 'kd.card.goods_sales' : 'kd.card.services_sales'), value: tsh(c.sales), hint: this.i18n.t(goods ? 'kd.hint.items_sold' : 'kd.hint.services_done', c.qty), tone: 'g-t-green' },
      { key: 'expenses', label: this.i18n.t('kd.card.expenses'), value: tsh(c.expenses), hint: this.i18n.t('kd.hint.expenses', c.expenseCount), tone: 'g-t-red' },
      { key: 'cash_received', label: this.i18n.t('kd.card.cash_received'), value: tsh(c.cashReceived), hint: this.i18n.t('kd.hint.cash_received'), tone: 'g-t-teal', byMethod: true },
      { key: 'cash_expenses', label: this.i18n.t('kd.card.cash_expenses'), value: tsh(c.cashExpenses), hint: this.i18n.t('kd.hint.cash_expenses'), tone: 'g-t-yellow' },
      { key: 'cash_in_hand', label: this.i18n.t('kd.card.cash_in_hand'), value: tsh(c.cashInHand), hint: this.i18n.t('kd.hint.cash_in_hand'), tone: 'g-t-purple', bad: c.cashInHand < 0 },
    ];
    if (goods) {
      // what goes to the bank: the goods' money to NBC (all received, any way, less the expenses)
      out.push({ key: 'bank', label: this.i18n.t('kd.card.bank_nbc'), value: tsh(c.bank), hint: this.i18n.t('kd.hint.bank'), tone: 'g-t-blue', bad: c.bank < 0 });
      if (c.profit !== null) out.push({ key: 'profit', label: this.i18n.t('kd.card.profit'), value: tsh(c.profit), hint: this.i18n.t('kd.hint.profit'), tone: 'g-t-violet', bad: c.profit < 0 });
    } else {
      // the services' money to NMB (all received, any way, less the expenses)
      out.push({ key: 'bank', label: this.i18n.t('kd.card.bank_nmb'), value: tsh(c.bank), hint: this.i18n.t('kd.hint.bank'), tone: 'g-t-blue', bad: c.bank < 0 });
    }
    return out;
  });

  ngOnInit(): void {
    this.kind.set(this.route.snapshot.data['kind'] === 'goods' ? 'goods' : 'services');
    void this.load();
  }

  ngAfterViewInit(): void {
    if (typeof window !== 'undefined') window.addEventListener('resize', this.fit);
  }

  ngOnDestroy(): void {
    if (typeof window !== 'undefined') window.removeEventListener('resize', this.fit);
  }

  protected tabLabel(t: Tab): string {
    if (t === 'items') return this.i18n.t(this.goods() ? 'kd.tab.goods' : 'kd.tab.services');
    return this.i18n.t('kd.tab.' + t);
  }

  protected openTab(t: Tab): void {
    this.tab.set(t);
    setTimeout(this.fit);
  }

  /** What was picked in the date field: that day, week, month or year. */
  protected onPick(p: PeriodPick): void {
    this.mode.set(p.mode);
    this.anchor.set(p.date > this.today ? this.today : p.date);
    void this.load();
  }

  protected async load(): Promise<void> {
    const id = ++this.loadId;
    const [from, to] = this.range();
    this.error.set(null);
    this.loading.set(true);
    try {
      const params = new HttpParams().set('kind', this.kind()).set('from', from).set('to', to);
      const res = readKindDetails(await firstValueFrom(this.http.get(`${API}/inventory/salon/kind-details`, { params })));
      // a slower answer for a period left behind never replaces the one on screen
      if (id !== this.loadId) return;
      this.data.set(res);
      setTimeout(this.fit);
    } catch (err) {
      if (id !== this.loadId) return;
      this.data.set(null);
      this.error.set(offline(err) ? this.i18n.t('error.offline') : (serverMessage(err) ?? this.i18n.t('error.generic')));
    } finally {
      if (id === this.loadId) this.loading.set(false);
    }
  }

  /** The table's box ends at the bottom of the window (less the note under it), so the page never scrolls, the table does. */
  private measure(): void {
    const el = this.box?.nativeElement;
    if (!el || typeof window === 'undefined') return;
    const top = el.getBoundingClientRect().top;
    this.boxHeight.set(Math.max(220, Math.floor(window.innerHeight - top - 44)));
  }

  /** A unit in the reader's language (a built-in one by its code), else what the server called it. */
  protected unitName(id: number | null, fallback: string | null): string {
    const u = id === null ? undefined : this.data()?.units.find((x) => x.id === id);
    if (u) return this.deps.label(u);
    if (id === null && fallback === null) return '—';
    // a unit with nothing in the period: the server's own "sw / en" name, in the language on screen
    const parts = (fallback ?? '').split(' / ');
    return parts.length === 2 ? parts[this.i18n.lang() === 'sw' ? 0 : 1] : (fallback ?? '—');
  }

  /** A way of paying in the reader's language: cash, bank, M-Pesa, Mixx by Yas, Airtel Money ... */
  protected methodName(m: string): string {
    const key = 'pay.' + m;
    const t = this.i18n.t(key);
    return t === key ? m : t;
  }

  protected share(amount: number): string {
    const total = this.data()?.cards.receivedTotal ?? 0;
    return total > 0 ? `${Math.round((amount / total) * 100)}%` : '—';
  }

  protected methodsPeriod(): string {
    const [from, to] = this.range();
    return from === to ? from : `${from} – ${to}`;
  }

  protected methodLabel(m: string): string {
    const key = 'cr.method.' + m;
    const t = this.i18n.t(key);
    return t === key ? m : t;
  }
}

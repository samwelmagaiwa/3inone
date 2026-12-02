import { HttpClient, HttpParams } from '@angular/common/http';
import { AfterViewInit, Component, ElementRef, OnDestroy, OnInit, TemplateRef, ViewChild, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../../environments/environment';
import { DepartmentsService } from '../../core/departments.service';
import { dayOf, monthKey, monthName, offline, serverMessage, shiftMonth, tsh } from '../../core/format';
import { I18nService } from '../../core/i18n.service';
import { HeaderSlotService } from '../../core/services/header-slot.service';
import { MotionService } from '../../core/services/motion.service';

const API = environment.apiUrl;

export type Kind = 'services' | 'goods';
type Tab = 'items' | 'lines' | 'expenses' | 'units';

export interface KindUnit { id: number; code: string | null; name: string | null; label: string; sales: number; qty: number; expenses: number; balance: number; profit: number | null }
export interface KindItem {
  id: number; name: string; category: string | null; departmentId: number | null; unitLabel: string | null; price: number; active: boolean; qty: number; sales: number;
  durationMinutes: number | null; stock: number | null; minStock: number | null; measure: string | null; costPrice: number | null; stockValue: number | null; cost: number | null; profit: number | null;
}
export interface KindLine { id: number; departmentId: number | null; receipt: string; at: string; client: string | null; item: string; staff: string | null; qty: number; price: number; amount: number; status: string; cost: number | null; profit: number | null }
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
      id: num(l['id']), departmentId: numOrNull(l['department_id']), receipt: String(l['receipt'] ?? ''), at: String(l['at'] ?? ''), client: strOrNull(l['client']), item: String(l['item'] ?? ''),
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
 * The period is chosen as on the dashboard (a whole month or one day, opening on today), in the bar at the top of the page; the table
 * scrolls inside its own box, the page itself stays put.
 */
@Component({
  selector: 'app-kind-details',
  imports: [FormsModule],
  template: `
    @for (k of [motion.tick()]; track k) {
    <div class="kd-page animate-fade-in-up">
      <div class="g-toolbar">
        <div class="g-seg" role="tablist">
          @for (t of tabs; track t) {
            <button type="button" role="tab" class="pill-tab" [class.is-active]="tab() === t" [attr.aria-selected]="tab() === t" (click)="openTab(t)" [attr.data-testid]="'kd-tab-' + t">{{ tabLabel(t) }}</button>
          }
        </div>
        <input class="modal-input kd-search" type="search" [ngModel]="query()" (ngModelChange)="query.set($event)" [placeholder]="i18n.t('kd.search')" [attr.aria-label]="i18n.t('kd.search')" data-testid="kd-search">
        @if (tab() !== 'units') {
          <select class="filter-select" [ngModel]="unitFilter()" (ngModelChange)="unitFilter.set($event)" [attr.aria-label]="i18n.t('dep.col.unit')" data-testid="kd-unit">
            <option value="">{{ i18n.t('kd.unit.all') }}</option>
            @for (u of data()?.units ?? []; track u.id) { <option [value]="'' + u.id">{{ unitName(u.id, u.label) }}</option> }
          </select>
        }
        @if (goods() && tab() === 'items') {
          <label class="kd-check"><input type="checkbox" [ngModel]="onlySold()" (ngModelChange)="onlySold.set($event)" data-testid="kd-only-sold"> {{ i18n.t('kd.only.sold') }}</label>
          <label class="kd-check"><input type="checkbox" [ngModel]="onlyLow()" (ngModelChange)="onlyLow.set($event)" data-testid="kd-only-low"> {{ i18n.t('kd.only.low') }}</label>
        } @else if (tab() === 'items') {
          <label class="kd-check"><input type="checkbox" [ngModel]="onlySold()" (ngModelChange)="onlySold.set($event)" data-testid="kd-only-sold"> {{ i18n.t('kd.only.done') }}</label>
        }
        <span class="g-grow"></span>
        <span class="ph-muted text-xs" data-testid="kd-count">{{ i18n.t('kd.count', shownCount()) }}</span>
      </div>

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
            </div>
          }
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
                @for (i of items(); track i.id) {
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
                @for (l of lines(); track l.id) {
                  <tr [attr.data-testid]="'kd-line-' + l.id">
                    <td class="no-col">{{ $index + 1 }}</td>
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
                @for (e of expenses(); track e.id) {
                  <tr [attr.data-testid]="'kd-expense-' + e.id">
                    <td class="no-col">{{ $index + 1 }}</td>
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
                @for (u of units(); track u.id) {
                  <tr [attr.data-testid]="'kd-unit-' + (u.code ?? u.id)">
                    <td class="no-col">{{ $index + 1 }}</td>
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

    <!-- The period, chosen as on the dashboard: a whole Month or one Day, the calendar, ‹ ›, Today / Yesterday (in the breadcrumb row) -->
    <ng-template #headerBar>
      <div class="dash-bar" data-testid="kd-bar">
        <div class="dash-seg" role="group" [attr.aria-label]="i18n.t('dash.mode')">
          <button type="button" [class.on]="mode() === 'month'" (click)="setMode('month')" data-testid="kd-mode-month">{{ i18n.t('dash.mode.month') }}</button>
          <button type="button" [class.on]="mode() === 'day'" (click)="setMode('day')" data-testid="kd-mode-day">{{ i18n.t('dash.mode.day') }}</button>
        </div>
        <div class="dash-nav">
          <button type="button" (click)="move(-1)" [disabled]="loading()" class="month-arrow" [attr.aria-label]="i18n.t(mode() === 'day' ? 'day.prev' : 'month.prev')" [title]="i18n.t(mode() === 'day' ? 'day.prev' : 'month.prev')">‹</button>
          <button type="button" class="dash-title" (click)="openPicker(pick)" [title]="i18n.t(mode() === 'day' ? 'dash.pick.day' : 'dash.pick.month')" data-testid="kd-title">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>
            {{ periodTitle() }}
          </button>
          <input #pick class="dash-pick" [type]="mode() === 'day' ? 'date' : 'month'" [value]="mode() === 'day' ? day() : month()" [max]="mode() === 'day' ? today : thisMonth"
            (change)="picked($any($event.target).value)" [attr.aria-label]="i18n.t(mode() === 'day' ? 'dash.pick.day' : 'dash.pick.month')" data-testid="kd-pick" tabindex="-1">
          <button type="button" (click)="move(1)" [disabled]="loading() || !canNext()" class="month-arrow" [attr.aria-label]="i18n.t(mode() === 'day' ? 'day.next' : 'month.next')" [title]="i18n.t(mode() === 'day' ? 'day.next' : 'month.next')">›</button>
        </div>
        <div class="dash-quick">
          <button type="button" [class.on]="mode() === 'day' && day() === today" (click)="goDay(today)" data-testid="kd-today">{{ i18n.t('dash.today') }}</button>
          <button type="button" [class.on]="mode() === 'day' && day() === yesterday" (click)="goDay(yesterday)" data-testid="kd-yesterday">{{ i18n.t('dash.yesterday') }}</button>
        </div>
        <button type="button" (click)="load()" [disabled]="loading()" class="dash-refresh" [title]="i18n.t('common.refresh')" [attr.aria-label]="i18n.t('common.refresh')">
          <svg class="w-4 h-4" [class.animate-spin]="loading()" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/></svg>
        </button>
      </div>
    </ng-template>
  `,
  styles: [`
    .kd-page { display: flex; flex-direction: column; gap: 12px; }
    .kd-cards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; position: static; padding: 0; }
    @media (min-width: 900px) { .kd-cards { grid-template-columns: none; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); } }
    .kd-card { min-width: 0; border-top: 3px solid var(--g-t, #cbd5e1); }
    .kd-num { font-size: clamp(14px, 1.15vw, 20px); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .kd-hint { font-size: 10.5px; opacity: .7; margin-top: 1px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .kd-bad { color: #dc2626 !important; }
    .kd-good { color: #059669; }
    .kd-search { max-width: 240px; height: 36px; }
    .kd-check { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 700; cursor: pointer; white-space: nowrap; }
    .kd-note { font-size: 11.5px; margin: 0; }
    /* only the table scrolls: its box reaches the bottom of the window, the header row stays on top */
    .table-scroll-container.kd-scroll { overflow: auto !important; min-height: 160px; }
    .kd-scroll thead th { position: sticky; top: 0; z-index: 2; }
    .kd-scroll tfoot td { position: sticky; bottom: 0; z-index: 2; background: inherit; }
    .dash-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
    .dash-seg, .dash-nav, .dash-quick { display: inline-flex; align-items: center; gap: 2px; padding: 2px; border: 1px solid #cbd5e1; border-radius: 10px; background: #fff; }
    .dash-seg button, .dash-quick button { padding: 5px 10px; border-radius: 8px; font-size: 12px; font-weight: 800; color: #475569; cursor: pointer; }
    .dash-seg button.on, .dash-quick button.on { background: #1d4ed8; color: #fff; }
    .dash-title { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 8px; font-size: 13px; font-weight: 900; color: #0f172a; cursor: pointer; white-space: nowrap; }
    .dash-title:hover { background: #eef2ff; }
    .dash-pick { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
    .dash-nav { position: relative; }
    .dash-refresh { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border: 1px solid #cbd5e1; border-radius: 10px; background: #fff; color: #334155; cursor: pointer; }
    .dash-refresh:disabled { opacity: .6; cursor: not-allowed; }
    .month-arrow { width: 36px; height: 34px; font-size: 22px; font-weight: 900; line-height: 1; color: #1a2f6e; border-radius: 8px; cursor: pointer; }
    .month-arrow:disabled { opacity: .35; cursor: not-allowed; }
  `],
})
export class KindDetailsPage implements OnInit, AfterViewInit, OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly slot = inject(HeaderSlotService);
  protected readonly deps = inject(DepartmentsService);
  protected readonly i18n = inject(I18nService);
  protected readonly motion = inject(MotionService);
  protected readonly tsh = tsh;

  /** The period bar lives in the breadcrumb row at the top of the page, as on the dashboard. */
  @ViewChild('headerBar', { static: true }) private headerBar!: TemplateRef<unknown>;
  @ViewChild('box') private box?: ElementRef<HTMLElement>;

  protected readonly kind = signal<Kind>('services');
  protected readonly goods = computed(() => this.kind() === 'goods');
  protected readonly tabs: Tab[] = ['items', 'lines', 'expenses', 'units'];
  protected readonly tab = signal<Tab>('items');

  // the period, as on the dashboard: a salon opens on today; a whole month (up to today) or any other day is a tap away
  protected readonly today = dayOf(new Date());
  protected readonly yesterday = dayOf(new Date(Date.now() - 86_400_000));
  protected readonly thisMonth = monthKey(new Date());
  protected readonly mode = signal<'month' | 'day'>('day');
  protected readonly day = signal(this.today);
  protected readonly month = signal(this.thisMonth);
  protected readonly canNext = computed(() => (this.mode() === 'day' ? this.day() < this.today : this.month() < this.thisMonth));
  protected readonly periodTitle = computed(() =>
    this.mode() === 'day'
      ? new Date(`${this.day()}T12:00:00`).toLocaleDateString(this.i18n.locale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
      : monthName(this.month(), this.i18n.locale()),
  );
  /** The days asked for: the day, or the month up to today. */
  protected readonly range = computed<[string, string]>(() => {
    if (this.mode() === 'day') return [this.day(), this.day()];
    const m = this.month();
    const last = dayOf(new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0));
    return [`${m}-01`, last > this.today ? this.today : last];
  });

  // the filters
  protected readonly query = signal('');
  protected readonly unitFilter = signal('');
  protected readonly onlySold = signal(false);
  protected readonly onlyLow = signal(false);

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
    (this.unitId() === null || i.departmentId === this.unitId()) && (!this.onlySold() || i.qty > 0)
    && (!this.onlyLow() || (i.active && (i.stock ?? 0) <= (i.minStock ?? 0))) && this.has(i.name, i.category)));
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

  ngAfterViewInit(): void {
    queueMicrotask(() => this.slot.show(this.headerBar));
    if (typeof window !== 'undefined') window.addEventListener('resize', this.fit);
  }

  ngOnDestroy(): void {
    this.slot.clear(this.headerBar);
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

  protected move(by: number): void {
    if (this.mode() === 'day') {
      const d = new Date(`${this.day()}T12:00:00`);
      d.setDate(d.getDate() + by);
      const next = dayOf(d);
      this.day.set(next > this.today ? this.today : next);
      this.month.set(this.day().slice(0, 7));
    } else {
      const next = shiftMonth(this.month(), by);
      this.month.set(next > this.thisMonth ? this.thisMonth : next);
    }
    void this.load();
  }

  /** A whole month or one day; a day starts at today (or the chosen month's last day already gone). */
  protected setMode(m: 'month' | 'day'): void {
    if (m === this.mode()) return;
    if (m === 'day') {
      const last = dayOf(new Date(Number(this.month().slice(0, 4)), Number(this.month().slice(5, 7)), 0));
      this.day.set(last > this.today ? this.today : last);
      this.month.set(this.day().slice(0, 7));
    }
    this.mode.set(m);
    void this.load();
  }

  protected goDay(d: string): void {
    this.mode.set('day');
    this.day.set(d);
    this.month.set(d.slice(0, 7));
    void this.load();
  }

  protected picked(value: string): void {
    if (!value) return;
    if (this.mode() === 'day') {
      this.goDay(value > this.today ? this.today : value);
    } else {
      this.month.set(value.slice(0, 7) > this.thisMonth ? this.thisMonth : value.slice(0, 7));
      void this.load();
    }
  }

  protected openPicker(input: HTMLInputElement): void {
    try {
      (input as HTMLInputElement & { showPicker?: () => void }).showPicker?.();
    } catch {
      input.focus();
    }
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

  protected methodLabel(m: string): string {
    const key = 'cr.method.' + m;
    const t = this.i18n.t(key);
    return t === key ? m : t;
  }
}

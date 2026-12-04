import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';

import { monthKey } from '../../core/format';
import { Row } from '../../core/groups/groups-api.service';
import { ModalDialogComponent } from '../../shared/components/modal-dialog/modal-dialog';
import { MenuItem, RowMenuComponent } from '../../shared/components/row-menu/row-menu';
import { GBase } from './g-base';
import { GDates } from './g-dates';
import { GPager } from './g-pager';

type Tab = 'owing' | 'debts' | 'types' | 'promises';
const STATES = ['owing', 'overdue', 'paid', 'exempt', 'all'];
const FREQUENCIES = ['monthly', 'one_time', 'event'];

/**
 * Contributions: what every member owes and has paid (with udhuru, an excuse, given by whoever may and always with a reason), the kinds
 * of contribution the group has (monthly, once, or for an event) and calling them, and the promises members made to pay.
 */
@Component({
  selector: 'app-g-contributions',
  imports: [RowMenuComponent, FormsModule, ModalDialogComponent, GPager, GDates],
  template: `
    <div class="ad ph-page" data-testid="g-contributions">
      <div class="g-toolbar" data-testid="g-c-toolbar">
        <div class="ph-chips g-seg">
          <button type="button" class="pill-tab" [class.is-active]="tab() === 'owing'" (click)="go('owing')" data-testid="g-c-tab-owing">{{ i18n.t('g.c.owing') }}</button>
          <button type="button" class="pill-tab" [class.is-active]="tab() === 'debts'" (click)="go('debts')" data-testid="g-c-tab-debts">{{ i18n.t('g.c.debts') }}</button>
          <button type="button" class="pill-tab" [class.is-active]="tab() === 'types'" (click)="go('types')" data-testid="g-c-tab-types">{{ i18n.t('g.c.types') }}</button>
          <button type="button" class="pill-tab" [class.is-active]="tab() === 'promises'" (click)="go('promises')" data-testid="g-c-tab-promises">{{ i18n.t('g.c.promises') }}</button>
        </div>
        @if (tab() === 'owing') {
          <span class="g-sep"></span>
          <div class="ph-chips g-seg">
            @for (s of states; track s) {
              <button type="button" class="pill-tab" [class.is-active]="state() === s" (click)="state.set(s); loadOwing(1)">{{ s === 'all' ? i18n.t('g.all') : status(s) }}</button>
            }
          </div>
          <input class="g-search" [ngModel]="q()" (ngModelChange)="q.set($event)" (keyup.enter)="loadOwing(1)" [placeholder]="i18n.t('g.pick.ph')" [attr.aria-label]="i18n.t('g.search')" />
          <app-g-dates [on]="dOn()" [mode]="dMode()" [date]="dDate()" (picked)="onDates($event)" testid="g-c-dates" />
          <select class="g-select" [ngModel]="typeId()" (ngModelChange)="typeId.set($event); loadOwing(1)" [attr.aria-label]="i18n.t('g.c.type')">
            <option [ngValue]="null">{{ i18n.t('g.c.all.types') }}</option>
            @for (t of types(); track t['id']) { <option [ngValue]="t['id']">{{ t['name'] }}</option> }
          </select>
          <button type="button" class="btn-outline ph-btn" (click)="loadOwing(1)">{{ i18n.t('ad.apply') }}</button>
          <button type="button" class="btn-primary is-success ph-btn" (click)="recordPayment()" data-testid="g-c-record">+ {{ i18n.t('g.p.record') }}</button>
          @if (can('manage_contributions')) {
            <button type="button" class="btn-primary ph-btn" (click)="go('types'); openType(null)" data-testid="g-c-type-new-owing">+ {{ i18n.t('g.c.type.new') }}</button>
          }
          <span class="g-count">{{ i18n.t('g.count', total()) }}</span>
        }
        @if (tab() !== 'owing') {
        <input class="g-search" [ngModel]="find()" (ngModelChange)="find.set($event)" [placeholder]="i18n.t('g.find.ph')" [attr.aria-label]="i18n.t('g.search')" />
        <button type="button" class="btn-outline ph-btn" (click)="reload()">{{ i18n.t('ad.apply') }}</button>
          @if (tab() === 'promises') { <app-g-dates [on]="dOn()" [mode]="dMode()" [date]="dDate()" (picked)="onDates($event)" testid="g-c-promise-dates" /> }
          @if (tab() === 'types' && can('manage_contributions')) {
            <button type="button" class="btn-primary ph-btn" (click)="openType(null)" data-testid="g-c-type-new">+ {{ i18n.t('g.c.type.new') }}</button>
          }
        <span class="g-count">{{ i18n.t('g.count', shownCount()) }}</span>
        }
        @if (tab() === 'debts') {
          <span class="g-count ph-bad" data-testid="g-c-debts-total">{{ i18n.t('g.c.debts.total', tsh(debtTotals()['total'] ?? 0)) }}</span>
        }
      </div>

      @if (error()) {
        <section class="ph-card"><p>{{ error() }}</p><button type="button" class="btn-outline ph-btn" (click)="reload()">{{ i18n.t('pl.retry') }}</button></section>
      }

      @switch (tab()) {
        @case ('owing') {
          <div class="table-scroll-container fit-page" data-testid="g-c-owing">
            <table class="grid-table g-grid">
              <thead>
                <tr>
                <th class="no-col">#</th>
                <th>{{ i18n.t('g.member') }}</th>
                <th>{{ i18n.t('g.number') }}</th>
                <th>{{ i18n.t('g.c.type') }}</th>
                <th>{{ i18n.t('g.c.period') }}</th>
                <th>{{ i18n.t('g.c.due.date') }}</th>
                <th class="text-right">{{ i18n.t('g.c.amount.due') }}</th>
                <th class="text-right">{{ i18n.t('g.paid') }}</th>
                <th class="text-right">{{ i18n.t('g.l.left') }}</th>
                <th>{{ i18n.t('g.status') }}</th>
                <th>{{ i18n.t('g.note') }}</th>
                <th class="text-right">{{ i18n.t('g.actions') }}</th>
                </tr>
              </thead>
              <tbody>
                @for (o of owing(); track o['id']) {
                  <tr>
                    <td class="no-col">{{ rowNo($index, page(), size()) }}</td>
                    <td class="font-bold g-long" [title]="o['member_name']">{{ o['member_name'] }}</td>
                    <td>{{ o['member_number'] || '—' }}</td>
                    <td class="g-long" [title]="o['label'] || o['type_name']">{{ o['label'] || o['type_name'] }}</td>
                    <td>{{ o['period'] || '—' }}</td>
                    <td [class.ph-bad]="o['days_overdue'] > 0" [title]="o['days_overdue'] > 0 ? i18n.t('g.c.late.days', o['days_overdue']) : ''">{{ day(o['due_date']) }}</td>
                    <td class="text-right">{{ tsh(o['amount_due']) }}</td>
                    <td class="text-right">{{ tsh(o['paid']) }}</td>
                    <td class="text-right"><b [class.ph-bad]="o['remaining'] > 0">{{ tsh(o['remaining']) }}</b></td>
                    <td><span class="ph-badge" [class]="tone(o['state'])">{{ status(o['state']) }}</span></td>
                    <td class="g-long" [title]="o['exempt_reason'] || '—'">{{ o['exempt_reason'] || '—' }}</td>
                    <td class="text-right"><app-row-menu [items]="orNone(owingMenu(o))" [testid]="'g-c-menu-' + o['id']" (picked)="owingPicked($event, o)" /></td>
                  </tr>
                } @empty {
                  <tr><td colspan="12" class="ph-muted">{{ i18n.t('g.c.none') }}</td></tr>
                }
              </tbody>
            </table>
          </div>
          <app-g-pager [total]="total()" [page]="page()" [size]="size()" testid="g-c-pager" (pageChange)="loadOwing($event)" (sizeChange)="size.set($event); loadOwing(1)" />
        }
        @case ('types') {
          <div class="table-scroll-container fit-page" data-testid="g-c-types">
            <table class="grid-table g-grid">
              <thead>
                <tr>
                <th class="no-col">#</th>
                <th>{{ i18n.t('g.name') }}</th>
                <th class="text-right">{{ i18n.t('g.c.amount.each') }}</th>
                <th>{{ i18n.t('g.c.frequency') }}</th>
                <th>{{ i18n.t('g.c.due.day.short') }}</th>
                <th class="text-right">{{ i18n.t('g.c.calls') }}</th>
                <th>{{ i18n.t('g.c.mandatory') }}</th>
                <th>{{ i18n.t('g.c.refundable') }}</th>
                <th>{{ i18n.t('g.status') }}</th>
                <th>{{ i18n.t('g.description') }}</th>
                <th class="text-right">{{ i18n.t('g.actions') }}</th>
                </tr>
              </thead>
              <tbody>
                @for (t of paged(filtered(types(), typeKeys)); track t['id']) {
                  <tr>
                    <td class="no-col">{{ rowNo($index, curPage(filtered(types(), typeKeys)), lsize()) }}</td>
                    <td class="font-bold g-long" [title]="t['name']">{{ t['name'] }}</td>
                    <td class="text-right">{{ tsh(t['amount']) }}</td>
                    <td>{{ i18n.t('g.freq.' + t['frequency']) }}</td>
                    <td>{{ t['frequency'] === 'monthly' ? t['due_day'] : '—' }}</td>
                    <td class="text-right">
                      @if (t['active'] && !t['calls']) {
                        <span class="ph-badge ph-warn" [title]="i18n.t('g.c.not.called.hint')" [attr.data-testid]="'g-c-not-called-' + t['id']">{{ i18n.t('g.c.not.called') }}</span>
                      } @else { {{ t['calls'] ?? 0 }} }
                    </td>
                    <td>{{ t['mandatory'] ? i18n.t('g.yes') : i18n.t('g.no') }}</td>
                    <td [class.ph-good]="t['refundable']">{{ t['refundable'] ? i18n.t('g.yes') : i18n.t('g.no') }}</td>
                    <td><span class="ph-badge" [class]="t['active'] ? 'ph-good' : 'ph-bad'">{{ t['active'] ? i18n.t('g.running') : i18n.t('g.stopped') }}</span></td>
                    <td class="g-long" [title]="t['description'] || '—'">{{ t['description'] || '—' }}</td>
                    <td class="text-right"><app-row-menu [items]="orNone(typeMenu(t))" [testid]="'g-c-type-menu-' + t['id']" (picked)="typePicked($event, t)" /></td>
                  </tr>
                } @empty {
                  <tr><td colspan="11" class="ph-muted">{{ i18n.t('g.c.types.none') }}</td></tr>
                }
              </tbody>
            </table>
          </div>
          <app-g-pager [total]="filtered(types(), typeKeys).length" [page]="curPage(filtered(types(), typeKeys))" [size]="lsize()" [testid]="'g-c-pager-' + 'types'" (pageChange)="lpage.set($event)" (sizeChange)="lsize.set($event); lpage.set(1)" />
        }
        @case ('debts') {
          <div class="table-scroll-container fit-page" data-testid="g-c-debts">
            <table class="grid-table g-grid">
              <thead>
                <tr>
                <th class="no-col">#</th>
                <th>{{ i18n.t('g.member') }}</th>
                <th>{{ i18n.t('g.number') }}</th>
                <th class="text-right">{{ i18n.t('g.c.debts.contrib') }}</th>
                <th class="text-right">{{ i18n.t('g.c.debts.overdue') }}</th>
                <th class="text-right">{{ i18n.t('g.c.debts.loans') }}</th>
                <th class="text-right">{{ i18n.t('g.c.debts.sum') }}</th>
                </tr>
              </thead>
              <tbody>
                @for (d of paged(filtered(debts(), debtKeys)); track d['member_id']) {
                  <tr>
                    <td class="no-col">{{ rowNo($index, curPage(filtered(debts(), debtKeys)), lsize()) }}</td>
                    <td class="font-bold g-long" [title]="d['member_name']">{{ d['member_name'] }}</td>
                    <td>{{ d['member_number'] || '—' }}</td>
                    <td class="text-right">{{ tsh(d['contributions']) }} <span class="ph-muted">({{ d['contributions_count'] }})</span></td>
                    <td class="text-right" [class.ph-bad]="d['overdue_count'] > 0">{{ d['overdue_count'] }}</td>
                    <td class="text-right">{{ tsh(d['loans']) }}</td>
                    <td class="text-right"><b class="ph-bad">{{ tsh(d['total']) }}</b></td>
                  </tr>
                } @empty {
                  <tr><td colspan="7" class="ph-muted">{{ i18n.t('g.c.debts.none') }}</td></tr>
                }
              </tbody>
              @if (debts().length) {
                <tfoot>
                  <tr>
                    <td></td><td class="font-bold" colspan="2">{{ i18n.t('g.total') }}</td>
                    <td class="text-right font-bold">{{ tsh(debtTotals()['contributions'] ?? 0) }}</td><td></td>
                    <td class="text-right font-bold">{{ tsh(debtTotals()['loans'] ?? 0) }}</td>
                    <td class="text-right font-bold">{{ tsh(debtTotals()['total'] ?? 0) }}</td>
                  </tr>
                </tfoot>
              }
            </table>
          </div>
          <app-g-pager [total]="filtered(debts(), debtKeys).length" [page]="curPage(filtered(debts(), debtKeys))" [size]="lsize()" [testid]="'g-c-pager-' + 'debts'" (pageChange)="lpage.set($event)" (sizeChange)="lsize.set($event); lpage.set(1)" />
        }
        @case ('promises') {
          <div class="table-scroll-container fit-page" data-testid="g-c-promises">
            <table class="grid-table g-grid">
              <thead>
                <tr>
                <th class="no-col">#</th>
                <th>{{ i18n.t('g.member') }}</th>
                <th>{{ i18n.t('g.c.for') }}</th>
                <th class="text-right">{{ i18n.t('g.amount') }}</th>
                <th>{{ i18n.t('g.c.promise.day') }}</th>
                <th>{{ i18n.t('g.note') }}</th>
                <th>{{ i18n.t('g.status') }}</th>
                <th class="text-right">{{ i18n.t('g.actions') }}</th>
                </tr>
              </thead>
              <tbody>
                @for (p of paged(filtered(promises(), promiseKeys, 'promised_on')); track p['id']) {
                  <tr>
                    <td class="no-col">{{ rowNo($index, curPage(filtered(promises(), promiseKeys, 'promised_on')), lsize()) }}</td>
                    <td class="font-bold g-long" [title]="p['member_name']">{{ p['member_name'] }}</td>
                    <td>{{ p['obligation_label'] || i18n.t('g.c.any') }}</td>
                    <td class="text-right">{{ tsh(p['amount']) }}</td>
                    <td>{{ day(p['promised_on']) }}</td>
                    <td class="g-long" [title]="p['note'] || '—'">{{ p['note'] || '—' }}</td>
                    <td><span class="ph-badge" [class]="tone(p['state'])">{{ status(p['state']) }}</span></td>
                    <td class="text-right"><app-row-menu [items]="orNone(promiseMenu(p))" [testid]="'g-c-promise-menu-' + p['id']" (picked)="cancelPromise(p)" /></td>
                  </tr>
                } @empty {
                  <tr><td colspan="8" class="ph-muted">{{ i18n.t('g.c.promises.none') }}</td></tr>
                }
              </tbody>
            </table>
          </div>
          <app-g-pager [total]="filtered(promises(), promiseKeys, 'promised_on').length" [page]="curPage(filtered(promises(), promiseKeys, 'promised_on'))" [size]="lsize()" [testid]="'g-c-pager-' + 'promises'" (pageChange)="lpage.set($event)" (sizeChange)="lsize.set($event); lpage.set(1)" />
        }
      }
    </div>

    <!-- a kind of contribution -->
    <app-modal-dialog [show]="typeOpen()" [eyebrow]="i18n.t('nav.g.contributions')" [title]="tf['id'] ? i18n.t('g.edit') : i18n.t('g.c.type.new')" size="md" (close)="typeOpen.set(false)">
      <div slot="body" class="ph-page" style="gap: 10px">
        <label class="ph-field">{{ i18n.t('g.name') }} *<input class="modal-input" [(ngModel)]="tf['name']" name="tn" [placeholder]="i18n.t('g.c.name.ph')" data-testid="g-ct-name" /></label>
        <label class="ph-field">{{ i18n.t('g.c.amount.each') }} *<input class="modal-input" inputmode="numeric" [(ngModel)]="tf['amount']" name="ta" data-testid="g-ct-amount" /></label>
        <label class="ph-field">{{ i18n.t('g.c.frequency') }}
          <select class="modal-input" [(ngModel)]="tf['frequency']" name="tfq">@for (f of frequencies; track f) { <option [value]="f">{{ i18n.t('g.freq.' + f) }}</option> }</select></label>
        @if (tf['frequency'] === 'monthly') {
          <label class="ph-field">{{ i18n.t('g.c.due.day') }}<input class="modal-input" type="number" min="1" max="31" [(ngModel)]="tf['due_day']" name="td" /></label>
        }
        <label class="ph-field">{{ i18n.t('g.description') }}<input class="modal-input" [(ngModel)]="tf['description']" name="tds" /></label>
        <label class="ph-row"><span>{{ i18n.t('g.c.mandatory') }}</span><input type="checkbox" [(ngModel)]="tf['mandatory']" name="tm" /></label>
        <label class="ph-row" [title]="i18n.t('g.c.refundable.hint')"><span>{{ i18n.t('g.c.refundable') }}</span><input type="checkbox" [(ngModel)]="tf['refundable']" name="trf" data-testid="g-c-refundable" /></label>
        @if (tf['id']) { <label class="ph-row"><span>{{ i18n.t('g.running') }}</span><input type="checkbox" [(ngModel)]="tf['active']" name="tac" /></label> }
        @if (!tf['id']) {
          <!-- a new contribution is called at once, so members owe it and it shows in the payment form -->
          <label class="ph-row" [title]="i18n.t('g.c.call.now.hint')"><span>{{ i18n.t('g.c.call.now') }}</span><input type="checkbox" [(ngModel)]="tf['call_now']" name="tcn" data-testid="g-ct-call-now" /></label>
          @if (tf['call_now']) {
            @if (tf['frequency'] === 'monthly') {
              <p class="ph-muted">{{ i18n.t('g.c.call.now.month') }}</p>
            } @else {
              <label class="ph-field">{{ i18n.t('g.c.due.date') }} *<input class="modal-input" type="date" [(ngModel)]="tf['call_due_date']" name="tcd" data-testid="g-ct-call-due" /></label>
              @if (tf['frequency'] === 'event') {
                <label class="ph-field">{{ i18n.t('g.c.event.for') }} *<input class="modal-input" [(ngModel)]="tf['call_label']" name="tcl" maxlength="120" [placeholder]="i18n.t('g.c.event.ph')" data-testid="g-ct-call-label" /></label>
              }
            }
          }
        }
      </div>
      <div slot="footer" class="flex gap-2">
        <button type="button" class="btn-outline ph-btn" (click)="typeOpen.set(false)">{{ i18n.t('common.cancel') }}</button>
        <button type="button" class="btn-primary is-success ph-btn" [disabled]="busy()" (click)="saveType()" data-testid="g-ct-save">{{ i18n.t('g.save') }}</button>
      </div>
    </app-modal-dialog>

    <!-- call a contribution -->
    <app-modal-dialog [show]="!!raising()" [eyebrow]="raising()?.['name'] ?? ''" [title]="i18n.t('g.c.raise')" size="sm" (close)="raising.set(null)">
      <div slot="body" class="ph-page" style="gap: 10px">
        @if (raising()?.['frequency'] === 'monthly') {
          <label class="ph-field">{{ i18n.t('g.month') }}<input class="modal-input" type="month" [(ngModel)]="raiseMonth" name="rm" data-testid="g-cr-month" /></label>
          <p class="ph-muted">{{ i18n.t('g.c.raise.month.hint') }}</p>
        } @else {
          <label class="ph-field">{{ i18n.t('g.c.due.date') }}<input class="modal-input" type="date" [(ngModel)]="raiseDue" name="rd" /></label>
          @if (raising()?.['frequency'] === 'event') {
            <label class="ph-field">{{ i18n.t('g.c.event.for') }}<input class="modal-input" [(ngModel)]="raiseLabel" name="rl" [placeholder]="i18n.t('g.c.event.ph')" /></label>
          }
        }
      </div>
      <div slot="footer" class="flex gap-2">
        <button type="button" class="btn-outline ph-btn" (click)="raising.set(null)">{{ i18n.t('common.cancel') }}</button>
        <button type="button" class="btn-primary is-success ph-btn" [disabled]="busy()" (click)="raise()" data-testid="g-cr-save">{{ i18n.t('g.c.raise') }}</button>
      </div>
    </app-modal-dialog>

    <!-- a member's promise -->
    <app-modal-dialog [show]="!!promising()" [eyebrow]="promising()?.['member_name'] ?? ''" [title]="i18n.t('g.c.promise')" size="sm" (close)="promising.set(null)">
      <div slot="body" class="ph-page" style="gap: 10px">
        <label class="ph-field">{{ i18n.t('g.amount') }}<input class="modal-input" inputmode="numeric" [(ngModel)]="pAmount" name="pa" /></label>
        <label class="ph-field">{{ i18n.t('g.c.promise.day') }}<input class="modal-input" type="date" [(ngModel)]="pDay" [min]="today()" name="pd" /></label>
        <label class="ph-field">{{ i18n.t('g.note') }}<input class="modal-input" [(ngModel)]="pNote" name="pn" /></label>
      </div>
      <div slot="footer" class="flex gap-2">
        <button type="button" class="btn-outline ph-btn" (click)="promising.set(null)">{{ i18n.t('common.cancel') }}</button>
        <button type="button" class="btn-primary ph-btn" [disabled]="busy()" (click)="savePromise()">{{ i18n.t('g.save') }}</button>
      </div>
    </app-modal-dialog>

    <!-- the business owner changes one member's charge (asked yes/no before it is saved) -->
    <app-modal-dialog [show]="!!charging()" [eyebrow]="charging() ? charging()!['member_name'] + ' · ' + (charging()!['label'] || charging()!['type_name']) : ''" [title]="i18n.t('g.fix.edit.charge')" size="sm" (close)="charging.set(null)">
      <div slot="body" class="ph-page" style="gap: 10px">
        <label class="ph-field">{{ i18n.t('g.fix.amount.due') }} *<input class="modal-input" inputmode="numeric" [(ngModel)]="cf.amount" name="cfa" data-testid="g-cf-amount" /></label>
        <label class="ph-field">{{ i18n.t('g.fix.due') }} *<input class="modal-input" type="date" [(ngModel)]="cf.due" name="cfd" data-testid="g-cf-due" /></label>
        <label class="ph-field">{{ i18n.t('g.fix.for') }}<input class="modal-input" [(ngModel)]="cf.label" name="cfl" maxlength="120" /></label>
        <p class="ph-muted">{{ i18n.t('g.fix.owner.hint') }}</p>
      </div>
      <div slot="footer" class="flex gap-2">
        <button type="button" class="btn-outline ph-btn" (click)="charging.set(null)">{{ i18n.t('common.cancel') }}</button>
        <button type="button" class="btn-primary ph-btn" [disabled]="busy()" (click)="saveCharge()" data-testid="g-cf-save">{{ i18n.t('g.save') }}</button>
      </div>
    </app-modal-dialog>
  `,
  styles: [`.g-acts { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }`],
})
export class GContributionsPage extends GBase implements OnInit {
  private readonly router = inject(Router);

  /** A member's payment (a contribution, savings, shares or a repayment) is recorded on Payments: the form opens there at once. */
  protected recordPayment(): void {
    if (!this.can('record_payments')) return this.noRecordRight();
    void this.router.navigate(['/groups/payments'], { queryParams: { record: 'member' } });
  }

  protected readonly states = STATES;
  protected readonly frequencies = FREQUENCIES;
  protected readonly tab = signal<Tab>('owing');
  protected readonly error = signal('');

  protected readonly state = signal('owing');
  protected readonly q = signal('');
  protected readonly typeId = signal<number | null>(null);
  protected readonly owing = signal<Row[]>([]);
  protected readonly page = signal(1);
  protected readonly more = signal(false);
  protected readonly total = signal(0);
  /** Rows per page of what is owed (paged by the server). */
  protected readonly size = signal(10);
  protected readonly types = signal<Row[]>([]);
  protected readonly promises = signal<Row[]>([]);
  protected readonly debts = signal<Row[]>([]);
  protected readonly debtTotals = signal<Row>({});
  protected readonly debtKeys = ['member_name', 'member_number'];

  protected readonly typeOpen = signal(false);
  protected tf: Row = {};
  /** One member's charge the business owner is changing, and its form. */
  protected readonly charging = signal<Row | null>(null);
  protected cf = { amount: '', due: '', label: '' };
  protected readonly raising = signal<Row | null>(null);
  protected raiseMonth = monthKey(new Date());
  protected raiseDue = '';
  protected raiseLabel = '';
  protected readonly promising = signal<Row | null>(null);
  protected pAmount = '';
  protected pDay = '';
  protected pNote = '';

  protected readonly typeKeys = ['name', 'description'];
  protected readonly promiseKeys = ['member_name', 'obligation_label', 'note'];

  protected shownCount(): number {
    if (this.tab() === 'debts') return this.filtered(this.debts(), this.debtKeys).length;
    return this.tab() === 'types' ? this.filtered(this.types(), this.typeKeys).length : this.filtered(this.promises(), this.promiseKeys).length;
  }

  ngOnInit(): void {
    void this.loadTypes();
    void this.loadOwing(1);
  }

  protected owingMenu(o: Row): MenuItem[] {
    if (!(o['remaining'] > 0) || o['state'] === 'exempt') return this.chargeFixes(o);
    const items: MenuItem[] = [...this.chargeFixes(o)];
    if (this.can('grant_exemptions')) items.push({ id: 'exempt', label: this.i18n.t('g.c.exempt'), testid: 'g-c-exempt-' + o['id'] });
    if (this.can('record_payments')) items.push({ id: 'promise', label: this.i18n.t('g.c.promise') });
    return items;
  }

  /** The business owner's corrections of one member's charge (any state but excused). */
  private chargeFixes(o: Row): MenuItem[] {
    if (!this.mayCorrect(o['member_id']) || o['state'] === 'exempt' || o['status'] === 'exempt' || o['status'] === 'cancelled') return [];
    return [
      { id: 'fix', label: this.i18n.t('g.fix.edit.charge'), testid: 'g-c-fix-' + o['id'] },
      { id: 'drop', label: this.i18n.t('g.fix.delete.charge'), danger: true, testid: 'g-c-drop-' + o['id'] },
    ];
  }

  protected owingPicked(id: string, o: Row): void {
    if (id === 'exempt') void this.exempt(o);
    if (id === 'promise') this.openPromise(o);
    if (id === 'fix') this.openCharge(o);
    if (id === 'drop') void this.dropCharge(o);
  }

  protected openCharge(o: Row): void {
    this.cf = { amount: String(Math.round(this.n(o['amount_due']))), due: String(o['due_date'] ?? '').slice(0, 10), label: String(o['label'] ?? '') };
    this.charging.set(o);
  }

  /** Checked here (never below what is paid), asked yes/no, then saved. */
  protected async saveCharge(): Promise<void> {
    const o = this.charging();
    if (!o) return;
    const amount = this.amount(this.cf.amount);
    if (amount < 1) return this.stop(this.i18n.t('g.need.amount'));
    if (amount < this.n(o['paid'])) return this.stop(this.i18n.t('g.fix.less.paid', this.tsh(o['paid'])));
    if (!this.cf.due) return this.stop(this.i18n.t('g.need.due'));
    if (!(await this.sure(this.i18n.t('g.fix.edit.charge'), this.i18n.t('g.fix.edit.charge.sure', o['member_name'], `${this.tsh(amount)} · ${this.day(this.cf.due)}`), this.i18n.t('g.save')))) return;
    const body: Row = { amount_due: amount, due_date: this.cf.due, label: this.cf.label.trim() || null };
    if (await this.act(() => this.api.put(`/obligations/${o['id']}`, body), this.i18n.t('g.saved'))) {
      this.charging.set(null);
      await this.reload();
    }
  }

  protected async dropCharge(o: Row): Promise<void> {
    const msg = this.i18n.t('g.fix.delete.charge.sure', o['member_name'], o['label'] || o['type_name'], this.tsh(o['amount_due']));
    if (!(await this.sure(this.i18n.t('g.fix.delete.charge'), msg, this.i18n.t('g.fix.delete'), true))) return;
    if (await this.act(() => this.api.del(`/obligations/${o['id']}`), this.i18n.t('g.fix.deleted'))) await this.reload();
  }

  protected async dropType(t: Row): Promise<void> {
    if (!(await this.sure(this.i18n.t('g.fix.delete.type'), this.i18n.t('g.fix.delete.type.sure', t['name']), this.i18n.t('g.fix.delete'), true))) return;
    if (await this.act(() => this.api.del(`/contribution-types/${t['id']}`), this.i18n.t('g.fix.deleted'))) await this.reload();
  }

  protected typeMenu(t: Row): MenuItem[] {
    if (!this.can('manage_contributions')) return [];
    const items: MenuItem[] = [{ id: 'edit', label: this.i18n.t('g.edit') }];
    if (t['active']) items.push({ id: 'raise', label: this.i18n.t('g.c.raise'), primary: true, testid: 'g-c-raise-' + t['id'] });
    if (this.mayCorrect()) items.push({ id: 'delete', label: this.i18n.t('g.fix.delete'), danger: true, testid: 'g-c-type-delete-' + t['id'] });
    return items;
  }

  protected typePicked(id: string, t: Row): void {
    if (id === 'edit') this.openType(t);
    if (id === 'raise') this.openRaise(t);
    if (id === 'delete') void this.dropType(t);
  }

  protected promiseMenu(p: Row): MenuItem[] {
    return (p['state'] === 'due' || p['state'] === 'open' || p['state'] === 'upcoming') && this.can('record_payments')
      ? [{ id: 'cancel', label: this.i18n.t('g.c.promise.cancel'), danger: true }]
      : [];
  }

  protected go(t: Tab): void {
    this.tab.set(t);
    this.lpage.set(1);
    void this.reload();
  }

  protected override datesChanged(): void {
    if (this.tab() === 'owing') void this.loadOwing(1);
  }

  protected reload(): Promise<void> {
    switch (this.tab()) {
      case 'types': return this.loadTypes();
      case 'promises': return this.loadPromises();
      case 'debts': return this.loadDebts();
      default: return this.loadOwing(this.page());
    }
  }

  async loadOwing(page: number): Promise<void> {
    this.error.set('');
    try {
      const p = await this.api.page('/obligations', 'obligations', { state: this.state(), type_id: this.typeId(), q: this.q() || null, page, per_page: this.size(), from: this.dRange()?.[0] ?? null, to: this.dRange()?.[1] ?? null });
      this.owing.set(p.items);
      this.page.set(p.page);
      this.more.set(p.hasMore);
      this.total.set(p.total);
    } catch (e) {
      this.error.set(this.failed(e));
    }
  }

  async loadTypes(): Promise<void> {
    try {
      this.types.set(((await this.api.get('/contribution-types'))['types'] as Row[]) ?? []);
    } catch (e) {
      this.error.set(this.failed(e));
    }
  }

  /** Everyone who owes the group: unpaid contributions and what is left on loans, most first. */
  async loadDebts(): Promise<void> {
    this.error.set('');
    try {
      const d = await this.api.get('/debts');
      this.debts.set((d['debts'] as Row[]) ?? []);
      this.debtTotals.set((d['totals'] as Row) ?? {});
    } catch (e) {
      this.error.set(this.failed(e));
    }
  }

  async loadPromises(): Promise<void> {
    this.error.set('');
    try {
      this.promises.set(((await this.api.get('/promises'))['promises'] as Row[]) ?? []);
    } catch (e) {
      this.error.set(this.failed(e));
    }
  }

  protected async exempt(o: Row): Promise<void> {
    const why = await this.reason(this.i18n.t('g.c.exempt'), `${o['member_name']} · ${o['label'] || o['type_name']} · ${this.tsh(o['remaining'])}\n${this.i18n.t('g.c.exempt.why')}`, this.i18n.t('g.c.exempt'), false);
    if (why === null) return;
    if (await this.act(() => this.api.post(`/obligations/${o['id']}/exempt`, { reason: why }), this.i18n.t('g.saved'))) await this.loadOwing(this.page());
  }

  protected openType(t: Row | null): void {
    this.tf = t ? { ...t, amount: String(t['amount'] ?? '') } : { frequency: 'monthly', due_day: 5, mandatory: true, active: true, amount: '', call_now: true, call_due_date: this.today(), call_label: '' };
    this.typeOpen.set(true);
  }

  protected async saveType(): Promise<void> {
    const amount = this.amount(this.tf['amount']);
    if (String(this.tf['name'] ?? '').trim().length < 2) return this.stop(this.i18n.t('g.need.name'));
    if (amount < 1) return this.stop(this.i18n.t('g.need.amount'));
    const body: Row = {
      name: String(this.tf['name']).trim(),
      amount,
      frequency: this.tf['frequency'],
      mandatory: !!this.tf['mandatory'],
      refundable: !!this.tf['refundable'],
      description: String(this.tf['description'] ?? '').trim() || null,
    };
    if (this.tf['frequency'] === 'monthly') body['due_day'] = Number(this.tf['due_day']) || 1;
    if (this.tf['id']) body['active'] = !!this.tf['active'];
    const id = this.tf['id'];
    const name = String(body['name']).toLowerCase();
    if (this.types().some((t) => t['active'] && t['id'] !== id && String(t['name']).trim().toLowerCase() === name)) return this.stop(this.i18n.t('g.c.name.taken'));
    if (!id && this.tf['call_now']) {
      body['call_now'] = true;
      if (this.tf['frequency'] !== 'monthly') {
        if (!this.tf['call_due_date']) return this.stop(this.i18n.t('g.need.due'));
        body['call_due_date'] = this.tf['call_due_date'];
      }
      if (this.tf['frequency'] === 'event') {
        const label = String(this.tf['call_label'] ?? '').trim();
        if (!label) return this.stop(this.i18n.t('g.need.event'));
        body['call_label'] = label;
      }
    }
    let created = 0;
    if (await this.act(async () => {
      const res = id ? await this.api.put(`/contribution-types/${id}`, body) : await this.api.post('/contribution-types', body);
      created = Number(res['created'] ?? 0);
      return res;
    })) {
      this.typeOpen.set(false);
      this.done(created > 0 ? this.i18n.t('g.c.raised', created) : this.i18n.t('g.saved'));
      await this.loadTypes();
      if (created > 0) await this.loadOwing(1);
    }
  }

  protected openRaise(t: Row): void {
    this.raiseMonth = monthKey(new Date());
    this.raiseDue = this.today();
    this.raiseLabel = '';
    this.raising.set(t);
  }

  protected async raise(): Promise<void> {
    const t = this.raising();
    if (!t) return;
    const body: Row = t['frequency'] === 'monthly' ? { month: this.raiseMonth } : { due_date: this.raiseDue, ...(this.raiseLabel.trim() ? { label: this.raiseLabel.trim() } : {}) };
    if (t['frequency'] === 'event' && !this.raiseLabel.trim()) return this.stop(this.i18n.t('g.need.event'));
    let created = 0;
    if (await this.act(async () => (created = Number((await this.api.post(`/contribution-types/${t['id']}/raise`, body))['created'] ?? 0)))) {
      this.raising.set(null);
      this.done(this.i18n.t('g.c.raised', created));
      await this.loadOwing(1);
    }
  }

  protected openPromise(o: Row): void {
    this.pAmount = String(o['remaining'] ?? '');
    this.pDay = this.today();
    this.pNote = '';
    this.promising.set(o);
  }

  protected async savePromise(): Promise<void> {
    const o = this.promising();
    if (!o) return;
    const amount = this.amount(this.pAmount);
    if (amount < 1) return this.stop(this.i18n.t('g.need.amount'));
    const body: Row = { member_id: o['member_id'], obligation_id: o['id'], amount, promised_on: this.pDay || this.today(), ...(this.pNote.trim() ? { note: this.pNote.trim() } : {}) };
    if (await this.act(() => this.api.post('/promises', body), this.i18n.t('g.saved'))) this.promising.set(null);
  }

  protected async cancelPromise(p: Row): Promise<void> {
    if (!(await this.sure(this.i18n.t('g.c.promise.cancel'), `${p['member_name']} · ${this.tsh(p['amount'])}`, this.i18n.t('g.c.promise.cancel'), true))) return;
    if (await this.act(() => this.api.post(`/promises/${p['id']}/cancel`), this.i18n.t('g.saved'))) await this.loadPromises();
  }
}

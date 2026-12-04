import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { FormsModule } from '@angular/forms';

import { Row } from '../../core/groups/groups-api.service';
import { ModalDialogComponent } from '../../shared/components/modal-dialog/modal-dialog';
import { MenuItem, RowMenuComponent } from '../../shared/components/row-menu/row-menu';
import { GBase } from './g-base';
import { PickedMember } from './member-pick';
import { printSlip } from '../../core/groups/print';

/**
 * My account: the signed-in person's own membership, as the phone's Home shows it to a member: who they are in the group, what they
 * hold (savings, shares, fees paid), what they owe and by when, their payments (waiting, verified or turned down) and their loans.
 * Everyone with a member record has it; with ME on it is the whole menu, exactly what an ordinary member sees.
 */
type More = 'dividends' | 'welfare' | 'hires' | 'meetings' | 'notices' | 'votings' | 'projects';
type Tab = 'payments' | 'receipts' | 'statement' | 'owing' | 'loans' | 'guarantees' | More;

/** Where each of the member's lists comes from, and under which key the answer holds it. */
const SOURCES: Record<More, [path: string, key: string]> = {
  dividends: ['/me/dividends', 'dividends'],
  welfare: ['/me/benefits', 'requests'],
  hires: ['/me/hires', 'hires'],
  meetings: ['/meetings', 'meetings'],
  notices: ['/announcements', 'announcements'],
  votings: ['/votings', 'votings'],
  projects: ['/projects', 'projects'],
};

/** The tabs of each part of the member's account: My account itself, and each section the side menu opens. */
const SECTIONS: Record<string, Tab[]> = {
  '': ['payments', 'receipts', 'statement', 'owing'],
  loans: ['loans', 'guarantees'],
  dividends: ['dividends'],
  welfare: ['welfare'],
  hires: ['hires'],
  meetings: ['meetings', 'notices'],
  votings: ['votings'],
  projects: ['projects'],
};

@Component({
  selector: 'app-g-me',
  imports: [FormsModule, ModalDialogComponent, RowMenuComponent],
  template: `
    <div class="ad ph-page" data-testid="g-me">
      <!-- the toolbar and the figures stay in place while the list scrolls under them -->
      <div class="g-pin" data-testid="g-me-pin">
      <div class="g-toolbar">
        <div class="ph-chips g-seg">
          @for (x of sectionTabs(); track x) {
            <button type="button" class="pill-tab" [class.is-active]="tab() === x" (click)="pick(x)" [attr.data-testid]="'g-me-tab-' + x">{{ i18n.t(tabLabel(x)) }}@if (x === 'guarantees' && asked()) { <span class="ph-badge ph-warn" style="margin-left: 6px">{{ asked() }}</span> }</button>
          }
        </div>
        <input class="g-search" [ngModel]="find()" (ngModelChange)="find.set($event)" [placeholder]="i18n.t('g.find.ph')" [attr.aria-label]="i18n.t('g.search')" />
        <button type="button" class="btn-outline ph-btn" (click)="load()">{{ i18n.t('ad.apply') }}</button>
        @if (member()) {
          <button type="button" class="btn-primary is-success ph-btn" (click)="start('pay')" data-testid="g-me-pay">+ {{ i18n.t('g.me3.pay') }}</button>
          @if (tab() === 'loans') { <button type="button" class="btn-primary ph-btn" (click)="start('loan')" data-testid="g-me-apply-loan">+ {{ i18n.t('g.me3.loan') }}</button> }
          @if (tab() === 'welfare') { <button type="button" class="btn-primary ph-btn" (click)="start('welfare')" data-testid="g-me-apply-welfare">+ {{ i18n.t('g.me3.welfare') }}</button> }
          @if (tab() === 'hires') { <button type="button" class="btn-primary ph-btn" (click)="start('hire')" data-testid="g-me-apply-hire">+ {{ i18n.t('g.me3.hire') }}</button> }
        }
        <span class="g-count">{{ i18n.t('g.count', shownCount()) }}</span>
      </div>

      @if (member(); as m) {
        <div class="ph-tiles g-tiles-row" data-testid="g-me-tiles">
          <!-- the account: its number and balance first (the name is already at the top of the page) -->
          <div class="ph-tile g-t-gray" data-testid="g-me-number"><span class="ph-muted">{{ i18n.t('g.me6.number') }}</span><b>{{ m['member_number'] || m['application_ref'] || '—' }}</b></div>
          <div class="ph-tile g-t-teal" data-testid="g-me-account"><span class="ph-muted">{{ i18n.t('g.me6.balance') }}</span><b class="ph-accent">{{ tsh(account()) }}</b></div>
          <div class="ph-tile g-t-green"><span class="ph-muted">{{ i18n.t('g.status') }}</span><b [class]="tone(m['status'])">{{ status(m['status']) }}</b></div>
          <div class="ph-tile g-t-blue"><span class="ph-muted">{{ i18n.t('g.savings') }}</span><b>{{ tsh(n(balances()['savings'])) }}</b></div>
          <div class="ph-tile g-t-purple"><span class="ph-muted">{{ i18n.t('g.shares') }}</span><b>{{ tsh(n(balances()['shares'])) }}</b></div>
          <div class="ph-tile g-t-yellow"><span class="ph-muted">{{ i18n.t('g.cat.joining_fee') }}</span><b>{{ tsh(n(balances()['joining_fee'])) }}</b></div>
          <div class="ph-tile g-t-red" [title]="i18n.t('g.me.owe.hint')" data-testid="g-me-owe"><span class="ph-muted">{{ i18n.t('g.me.owe') }}</span><b [class.ph-bad]="owedTotal() > 0">{{ tsh(owedTotal()) }}</b></div>
          @if (loansOwed() > 0) { <div class="ph-tile g-t-red" data-testid="g-me-owe-loans"><span class="ph-muted">{{ i18n.t('g.c.debts.loans') }}</span><b class="ph-bad">{{ tsh(loansOwed()) }}</b></div> }
          @if (n(ctx.me()?.['pending']) > 0) { <div class="ph-tile g-t-violet"><span class="ph-muted">{{ i18n.t('g.pending') }}</span><b class="ph-warn">{{ n(ctx.me()?.['pending']) }}</b></div> }
        </div>
      } @else {
        <section class="ph-card"><p class="ph-muted">{{ i18n.t('g.me.none') }}</p></section>
      }
      </div>

      @if (error()) { <section class="ph-card"><p>{{ error() }}</p></section> }

      @switch (tab()) {
        @case ('payments') {
          <div class="table-scroll-container fit-page" data-testid="g-me-payments">
            <table class="grid-table g-grid">
              <thead><tr>
                <th class="no-col">#</th><th>{{ i18n.t('g.paid.on') }}</th><th>{{ i18n.t('g.kind') }}</th><th>{{ i18n.t('g.p.for') }}</th><th>{{ i18n.t('g.method.col') }}</th>
                <th>{{ i18n.t('g.ref.col') }}</th><th class="text-right">{{ i18n.t('g.amount') }}</th><th>{{ i18n.t('g.status') }}</th><th>{{ i18n.t('g.receipt') }}</th><th>{{ i18n.t('g.note') }}</th>
              </tr></thead>
              <tbody>
                @for (t of filtered(payments(), paymentKeys); track t['id']) {
                  <tr>
                    <td class="no-col">{{ $index + 1 }}</td>
                    <td>{{ day(t['paid_on']) }}</td>
                    <td class="font-bold">{{ cat(t['category']) }}</td>
                    <td class="g-long" [title]="t['obligation_label'] || '—'">{{ t['obligation_label'] || '—' }}</td>
                    <td>{{ method(t['method']) }}</td>
                    <td>{{ t['external_ref'] || '—' }}</td>
                    <td class="text-right"><b [class.ph-good]="t['direction'] === 'in'" [class.ph-bad]="t['direction'] === 'out'">{{ t['direction'] === 'out' ? '-' : '+' }}{{ tsh(t['amount']) }}</b></td>
                    <td><span class="ph-badge" [class]="t['reversed_by_id'] ? 'ph-bad' : tone(t['status'])">{{ t['reversed_by_id'] ? status('reversed') : status(t['status']) }}</span></td>
                    <td>@if (t['receipt_number'] && t['status'] === 'verified') { <button type="button" class="link-btn" (click)="printReceipt(+t['id'])" [title]="i18n.t('g.r.print')" [attr.data-testid]="'g-me-receipt-' + t['id']">{{ t['receipt_number'] }}</button> } @else { {{ t['receipt_number'] || '—' }} }</td>
                    <td class="g-long" [title]="t['reject_reason'] || t['note'] || '—'">{{ t['reject_reason'] || t['note'] || '—' }}</td>
                  </tr>
                } @empty {
                  <tr><td colspan="10" class="ph-muted">{{ i18n.t('g.p.empty') }}</td></tr>
                }
              </tbody>
            </table>
          </div>
        }
        @case ('owing') {
          <div class="table-scroll-container fit-page" data-testid="g-me-owing">
            <table class="grid-table g-grid">
              <thead><tr>
                <th class="no-col">#</th><th>{{ i18n.t('g.c.type') }}</th><th>{{ i18n.t('g.c.due.date') }}</th><th class="text-right">{{ i18n.t('g.c.amount.due') }}</th>
                <th class="text-right">{{ i18n.t('g.paid') }}</th><th class="text-right">{{ i18n.t('g.l.left') }}</th><th>{{ i18n.t('g.status') }}</th>
              </tr></thead>
              <tbody>
                @for (o of filtered(owing(), owingKeys); track o['id']) {
                  <tr>
                    <td class="no-col">{{ $index + 1 }}</td>
                    <td class="font-bold g-long" [title]="o['label'] || o['type_name']">{{ o['label'] || o['type_name'] }}</td>
                    <td>{{ day(o['due_date']) }}</td>
                    <td class="text-right">{{ tsh(n(o['amount_due'])) }}</td>
                    <td class="text-right">{{ tsh(n(o['paid'])) }}</td>
                    <td class="text-right"><b [class.ph-bad]="n(o['remaining']) > 0">{{ tsh(n(o['remaining'])) }}</b></td>
                    <td><span class="ph-badge" [class]="tone(o['state'])">{{ status(o['state']) }}</span></td>
                  </tr>
                } @empty {
                  <tr><td colspan="7" class="ph-muted">{{ i18n.t('g.p.nothing.owed') }}</td></tr>
                }
              </tbody>
            </table>
          </div>
        }
        @case ('loans') {
          <div class="table-scroll-container fit-page" data-testid="g-me-loans">
            <table class="grid-table g-grid">
              <thead><tr>
                <th class="no-col">#</th><th>{{ i18n.t('g.reference') }}</th><th>{{ i18n.t('g.l.purpose') }}</th><th class="text-right">{{ i18n.t('g.amount') }}</th>
                <th>{{ i18n.t('g.l.months') }}</th><th class="text-right">{{ i18n.t('g.l.owed') }}</th><th class="text-right">{{ i18n.t('g.loans.arrears') }}</th><th>{{ i18n.t('g.status') }}</th>
              </tr></thead>
              <tbody>
                @for (l of filtered(loans(), loanKeys); track l['id']) {
                  <tr>
                    <td class="no-col">{{ $index + 1 }}</td>
                    <td>{{ l['reference'] }}</td>
                    <td class="font-bold g-long" [title]="l['purpose']">{{ l['purpose'] }}</td>
                    <td class="text-right">{{ tsh(n(l['amount_approved'], n(l['amount_requested']))) }}</td>
                    <td>{{ l['term_months'] }}</td>
                    <td class="text-right">{{ l['outstanding'] === null || l['outstanding'] === undefined ? '—' : tsh(n(l['outstanding'])) }}</td>
                    <td class="text-right"><span [class.ph-bad]="n(l['arrears']) > 0">{{ n(l['arrears']) ? tsh(n(l['arrears'])) : '—' }}</span></td>
                    <td><span class="ph-badge" [class]="tone(l['state'] === 'overdue' ? 'overdue' : l['status'])">{{ l['state'] === 'overdue' ? status('overdue') : status(l['status']) }}</span></td>
                  </tr>
                } @empty {
                  <tr><td colspan="8" class="ph-muted">{{ i18n.t('g.l.none') }}</td></tr>
                }
              </tbody>
            </table>
          </div>
        }
        @case ('receipts') {
          <!-- every receipt the member has: each verified payment, and each loan paid off -->
          <div class="table-scroll-container fit-page" data-testid="g-me-receipts">
            <table class="grid-table g-grid">
              <thead><tr><th class="no-col">#</th><th>{{ i18n.t('g.receipt') }}</th><th>{{ i18n.t('g.date') }}</th><th>{{ i18n.t('g.r.kind') }}</th><th>{{ i18n.t('g.r.for') }}</th><th class="text-right">{{ i18n.t('g.amount') }}</th><th class="text-right">{{ i18n.t('g.actions') }}</th></tr></thead>
              <tbody>
                @for (l of clearedLoans(); track l['id']) {
                  <tr [attr.data-testid]="'g-me-rc-loan-' + l['id']">
                    <td class="no-col">★</td>
                    <td class="font-bold">{{ l['reference'] }}</td>
                    <td>—</td>
                    <td><span class="ph-badge ph-good">{{ i18n.t('g.r.cleared.title') }}</span></td>
                    <td class="g-long" [title]="l['purpose']">{{ l['purpose'] }}</td>
                    <td class="text-right">{{ tsh(n(l['amount_approved'], n(l['amount_requested']))) }}</td>
                    <td class="text-right"><button type="button" class="btn-primary is-success ph-btn" (click)="printLoanCleared(+l['id'])" [attr.data-testid]="'g-me-rc-loan-print-' + l['id']">{{ i18n.t('g.r.print.short') }}</button></td>
                  </tr>
                }
                @for (t of filtered(receipts(), paymentKeys); track t['id']) {
                  <tr>
                    <td class="no-col">{{ $index + 1 }}</td>
                    <td class="font-bold">{{ t['receipt_number'] }}</td>
                    <td>{{ day(String(t['verified_at'] || t['paid_on']).slice(0, 10)) }}</td>
                    <td>{{ cat(t['category']) }}</td>
                    <td class="g-long" [title]="t['obligation_label'] || '—'">{{ t['obligation_label'] || '—' }}</td>
                    <td class="text-right"><b [class.ph-good]="t['direction'] === 'in'" [class.ph-bad]="t['direction'] === 'out'">{{ tsh(n(t['amount'])) }}</b></td>
                    <td class="text-right"><button type="button" class="btn-outline ph-btn" (click)="printReceipt(+t['id'])" [attr.data-testid]="'g-me-rc-print-' + t['id']">{{ i18n.t('g.r.print.short') }}</button></td>
                  </tr>
                } @empty {
                  @if (!clearedLoans().length) { <tr><td colspan="7" class="ph-muted">{{ i18n.t('g.me5.no.receipts') }}</td></tr> }
                }
              </tbody>
            </table>
          </div>
        }
        @case ('statement') {
          <!-- the member's statement: every verified payment in and out, with what the group holds for them after each -->
          @if (statement(); as st) {
            <div class="g-acts" style="margin: 0">
              <span class="ph-badge">{{ i18n.t('g.me5.in') }}: {{ tsh(n(st['period']?.['in'])) }}</span>
              <span class="ph-badge">{{ i18n.t('g.me5.out') }}: {{ tsh(n(st['period']?.['out'])) }}</span>
              <span class="ph-badge ph-good">{{ i18n.t('g.me.account') }}: {{ tsh(n(st['account'])) }}</span>
              <span style="flex: 1"></span>
              <button type="button" class="btn-primary is-info ph-btn" (click)="printStatement()" data-testid="g-me-st-print">{{ i18n.t('g.me5.print') }}</button>
            </div>
          }
          <div class="table-scroll-container fit-page" data-testid="g-me-statement">
            <table class="grid-table g-grid">
              <thead><tr><th class="no-col">#</th><th>{{ i18n.t('g.date') }}</th><th>{{ i18n.t('g.r.kind') }}</th><th>{{ i18n.t('g.r.for') }}</th><th>{{ i18n.t('g.receipt') }}</th><th class="text-right">{{ i18n.t('g.in') }}</th><th class="text-right">{{ i18n.t('g.out') }}</th><th class="text-right">{{ i18n.t('g.me5.balance') }}</th></tr></thead>
              <tbody>
                @for (l of statementLines(); track $index) {
                  <tr>
                    <td class="no-col">{{ $index + 1 }}</td>
                    <td>{{ day(l['date'] || l['paid_on']) }}</td>
                    <td>{{ cat(l['category']) }}</td>
                    <td class="g-long" [title]="l['obligation_label'] || '—'">{{ l['obligation_label'] || '—' }}</td>
                    <td>@if (l['receipt_number']) { <button type="button" class="link-btn" (click)="printReceipt(+l['id'])">{{ l['receipt_number'] }}</button> } @else { — }</td>
                    <td class="text-right"><span class="ph-good">{{ l['direction'] === 'in' ? tsh(n(l['amount'])) : '' }}</span></td>
                    <td class="text-right"><span class="ph-bad">{{ l['direction'] === 'out' ? tsh(n(l['amount'])) : '' }}</span></td>
                    <td class="text-right font-bold">{{ l['account_after'] !== null && l['account_after'] !== undefined ? tsh(n(l['account_after'])) : '—' }}</td>
                  </tr>
                } @empty { <tr><td colspan="8" class="ph-muted">{{ i18n.t('g.r.no.lines') }}</td></tr> }
              </tbody>
            </table>
          </div>
        }
        @case ('guarantees') {
          <!-- the loans I stand behind: the requests waiting for my answer, and how each loan I accepted is being repaid -->
          <div class="table-scroll-container fit-page" data-testid="g-me-guarantees">
            <table class="grid-table g-grid">
              <thead><tr>
                <th class="no-col">#</th><th>{{ i18n.t('g.me4.borrower') }}</th><th>{{ i18n.t('g.reference') }}</th><th class="text-right">{{ i18n.t('g.amount') }}</th><th>{{ i18n.t('g.l.purpose') }}</th>
                <th>{{ i18n.t('g.me4.loan.state') }}</th><th>{{ i18n.t('g.me4.my.answer') }}</th><th class="text-right">{{ i18n.t('g.paid') }}</th><th class="text-right">{{ i18n.t('g.l.owed') }}</th>
                <th class="text-right">{{ i18n.t('g.loans.arrears') }}</th><th class="text-right">{{ i18n.t('g.me2.progress') }}</th><th class="text-right">{{ i18n.t('g.actions') }}</th>
              </tr></thead>
              <tbody>
                @for (g of filtered(guarantees(), ['borrower', 'reference', 'purpose']); track g['id']) {
                  <tr [attr.data-testid]="'g-me-g-' + g['id']">
                    <td class="no-col">{{ $index + 1 }}</td>
                    <td class="font-bold g-long" [title]="g['borrower']">{{ g['borrower'] }}@if (g['borrower_number']) { <span class="ph-muted"> · {{ g['borrower_number'] }}</span> }</td>
                    <td>{{ g['reference'] }}</td>
                    <td class="text-right">{{ tsh(n(g['amount_approved'], n(g['amount_requested']))) }}</td>
                    <td class="g-long" [title]="g['purpose']">{{ g['purpose'] }}</td>
                    <td><span class="ph-badge" [class]="tone(g['loan_state'] || g['loan_status'])">{{ status(g['loan_state'] || g['loan_status']) }}</span></td>
                    <td><span class="ph-badge" [class]="g['status'] === 'accepted' ? 'ph-good' : g['status'] === 'declined' ? 'ph-bad' : 'ph-warn'">{{ status(g['status']) }}</span></td>
                    <td class="text-right">{{ g['paid'] === null || g['paid'] === undefined ? '—' : tsh(n(g['paid'])) }}</td>
                    <td class="text-right">{{ g['outstanding'] === null || g['outstanding'] === undefined ? '—' : tsh(n(g['outstanding'])) }}</td>
                    <td class="text-right"><span [class.ph-bad]="n(g['arrears']) > 0">{{ n(g['arrears']) ? tsh(n(g['arrears'])) : '—' }}</span></td>
                    <td class="text-right">@if (g['paid_percent'] !== null && g['paid_percent'] !== undefined) { <span [class.ph-good]="n(g['paid_percent']) >= 100">{{ g['paid_percent'] }}%</span> } @else { — }</td>
                    <td class="text-right"><app-row-menu [items]="orNone(guaranteeMenu(g))" [testid]="'g-me-g-menu-' + g['id']" (picked)="guaranteePicked($event, g)" /></td>
                  </tr>
                } @empty { <tr><td colspan="12" class="ph-muted">{{ i18n.t('g.me4.none') }}</td></tr> }
              </tbody>
            </table>
          </div>
        }
        @case ('dividends') {
          <div class="table-scroll-container fit-page" data-testid="g-me-dividends">
            <table class="grid-table g-grid">
              <thead><tr><th class="no-col">#</th><th>{{ i18n.t('g.me2.period') }}</th><th>{{ i18n.t('g.me2.how') }}</th><th class="text-right">{{ i18n.t('g.me2.my.base') }}</th><th class="text-right">{{ i18n.t('g.me2.dividend') }}</th><th>{{ i18n.t('g.me2.posted') }}</th></tr></thead>
              <tbody>
                @for (d of filtered(list('dividends'), ['base', 'method']); track d['run_id']) {
                  <tr>
                    <td class="no-col">{{ $index + 1 }}</td>
                    <td>{{ day(d['period_from']) }} – {{ day(d['period_to']) }}</td>
                    <td>{{ d['rate'] !== null && d['rate'] !== undefined ? d['rate'] + '%' : '—' }}</td>
                    <td class="text-right">{{ tsh(n(d['my_base'])) }}</td>
                    <td class="text-right"><span class="ph-good font-bold">+{{ tsh(n(d['amount'])) }}</span></td>
                    <td>{{ d['posted_at'] ? day(String(d['posted_at']).slice(0, 10)) : '—' }}</td>
                  </tr>
                } @empty { <tr><td colspan="6" class="ph-muted">{{ i18n.t('g.me2.none.dividends') }}</td></tr> }
              </tbody>
              @if (list('dividends').length) {
                <tfoot><tr><td></td><td colspan="3">{{ i18n.t('g.total') }}</td><td class="text-right">{{ tsh(total('dividends', 'amount')) }}</td><td></td></tr></tfoot>
              }
            </table>
          </div>
        }
        @case ('welfare') {
          <div class="table-scroll-container fit-page" data-testid="g-me-welfare">
            <table class="grid-table g-grid">
              <thead><tr><th class="no-col">#</th><th>{{ i18n.t('g.reference') }}</th><th>{{ i18n.t('g.kind') }}</th><th>{{ i18n.t('g.me2.for.whom') }}</th><th>{{ i18n.t('g.me2.event') }}</th><th class="text-right">{{ i18n.t('g.l.asked') }}</th><th class="text-right">{{ i18n.t('g.l.approved') }}</th><th>{{ i18n.t('g.status') }}</th></tr></thead>
              <tbody>
                @for (w of filtered(list('welfare'), ['reference', 'type_name', 'beneficiary']); track w['id']) {
                  <tr>
                    <td class="no-col">{{ $index + 1 }}</td>
                    <td>{{ w['reference'] }}</td>
                    <td class="font-bold">{{ w['type_name'] }}</td>
                    <td class="g-long" [title]="w['beneficiary'] || '—'">{{ w['beneficiary'] || '—' }}</td>
                    <td>{{ w['event_date'] ? day(w['event_date']) : '—' }}</td>
                    <td class="text-right">{{ tsh(n(w['amount_requested'])) }}</td>
                    <td class="text-right">{{ w['amount_approved'] !== null && w['amount_approved'] !== undefined ? tsh(n(w['amount_approved'])) : '—' }}</td>
                    <td><span class="ph-badge" [class]="tone(w['state'])">{{ status(w['state']) }}</span></td>
                  </tr>
                } @empty { <tr><td colspan="8" class="ph-muted">{{ i18n.t('g.me2.none') }}</td></tr> }
              </tbody>
            </table>
          </div>
        }
        @case ('hires') {
          <div class="table-scroll-container fit-page" data-testid="g-me-hires">
            <table class="grid-table g-grid">
              <thead><tr><th class="no-col">#</th><th>{{ i18n.t('g.reference') }}</th><th>{{ i18n.t('g.me2.thing') }}</th><th>{{ i18n.t('g.me2.dates') }}</th><th class="text-right">{{ i18n.t('g.total') }}</th><th class="text-right">{{ i18n.t('g.paid') }}</th><th class="text-right">{{ i18n.t('g.l.left') }}</th><th>{{ i18n.t('g.status') }}</th></tr></thead>
              <tbody>
                @for (x of filtered(list('hires'), ['reference', 'asset_name', 'purpose']); track x['id']) {
                  <tr>
                    <td class="no-col">{{ $index + 1 }}</td>
                    <td>{{ x['reference'] }}</td>
                    <td class="font-bold">{{ x['asset_name'] }} ×{{ x['quantity'] }}</td>
                    <td>{{ day(x['start_date']) }} – {{ day(x['end_date']) }}</td>
                    <td class="text-right">{{ tsh(n(x['total'])) }}</td>
                    <td class="text-right">{{ tsh(n(x['paid'])) }}</td>
                    <td class="text-right"><span [class.ph-bad]="n(x['balance']) > 0">{{ tsh(n(x['balance'])) }}</span></td>
                    <td><span class="ph-badge" [class]="tone(x['state'] || x['status'])">{{ status(x['state'] || x['status']) }}</span></td>
                  </tr>
                } @empty { <tr><td colspan="8" class="ph-muted">{{ i18n.t('g.me2.none') }}</td></tr> }
              </tbody>
            </table>
          </div>
        }
        @case ('meetings') {
          <div class="table-scroll-container fit-page" data-testid="g-me-meetings">
            <table class="grid-table g-grid">
              <thead><tr><th class="no-col">#</th><th>{{ i18n.t('g.me2.meeting') }}</th><th>{{ i18n.t('g.when') }}</th><th>{{ i18n.t('g.me2.venue') }}</th><th>{{ i18n.t('g.status') }}</th><th>{{ i18n.t('g.me2.attended') }}</th></tr></thead>
              <tbody>
                @for (m of filtered(list('meetings'), ['title', 'venue', 'agenda']); track m['id']) {
                  <tr>
                    <td class="no-col">{{ $index + 1 }}</td>
                    <td class="font-bold g-long" [title]="m['agenda'] || m['title']">{{ m['title'] }}</td>
                    <td>{{ when(m['starts_at']) }}</td>
                    <td class="g-long" [title]="m['venue'] || '—'">{{ m['venue'] || '—' }}</td>
                    <td><span class="ph-badge" [class]="tone(m['status'])">{{ status(m['status']) }}</span></td>
                    <td>{{ m['status'] === 'held' || m['status'] === 'recorded' ? (m['i_was_there'] ? i18n.t('g.yes') : i18n.t('g.no')) : '—' }}</td>
                  </tr>
                } @empty { <tr><td colspan="6" class="ph-muted">{{ i18n.t('g.me2.none') }}</td></tr> }
              </tbody>
            </table>
          </div>
        }
        @case ('notices') {
          <div class="table-scroll-container fit-page" data-testid="g-me-notices">
            <table class="grid-table g-grid">
              <thead><tr><th class="no-col">#</th><th>{{ i18n.t('g.me2.title') }}</th><th>{{ i18n.t('g.me2.message') }}</th><th>{{ i18n.t('g.by') }}</th><th>{{ i18n.t('g.date') }}</th></tr></thead>
              <tbody>
                @for (a of filtered(list('notices'), ['title', 'body', 'author_name']); track a['id']) {
                  <tr>
                    <td class="no-col">{{ $index + 1 }}</td>
                    <td class="font-bold">{{ a['title'] }}</td>
                    <td class="g-long" style="max-width: 420px" [title]="a['body']">{{ a['body'] }}</td>
                    <td>{{ a['author_name'] || '—' }}</td>
                    <td>{{ when(a['created_at']) }}</td>
                  </tr>
                } @empty { <tr><td colspan="5" class="ph-muted">{{ i18n.t('g.me2.none') }}</td></tr> }
              </tbody>
            </table>
          </div>
        }
        @case ('votings') {
          <div class="table-scroll-container fit-page" data-testid="g-me-votings">
            <table class="grid-table g-grid">
              <thead><tr><th class="no-col">#</th><th>{{ i18n.t('g.reference') }}</th><th>{{ i18n.t('g.me2.title') }}</th><th>{{ i18n.t('g.me2.closes') }}</th><th>{{ i18n.t('g.status') }}</th><th>{{ i18n.t('g.me2.my.vote') }}</th></tr></thead>
              <tbody>
                @for (v of filtered(list('votings'), ['reference', 'title']); track v['id']) {
                  <tr>
                    <td class="no-col">{{ $index + 1 }}</td>
                    <td>{{ v['reference'] }}</td>
                    <td class="font-bold g-long" [title]="v['title']">{{ v['title'] }}</td>
                    <td>{{ v['closes_at'] ? when(v['closes_at']) : '—' }}</td>
                    <td><span class="ph-badge" [class]="tone(v['state'] || v['status'])">{{ status(v['state'] || v['status']) }}</span></td>
                    <td>
                      @if (!v['my']?.['eligible']) { — }
                      @else if (v['my']?.['voted'] && v['my']?.['can_vote']) { <button type="button" class="btn-outline ph-btn" (click)="startVote(v)">{{ i18n.t('g.me3.change.vote') }}</button> }
                      @else if (v['my']?.['voted']) { <span class="ph-good">{{ i18n.t('g.me2.voted') }}</span> }
                      @else if (v['my']?.['can_vote']) { <button type="button" class="btn-primary is-success ph-btn" (click)="startVote(v)" [attr.data-testid]="'g-me-vote-' + v['id']">{{ i18n.t('g.me3.vote') }}</button> }
                      @else { <span class="ph-muted">{{ i18n.t('g.me2.not.voted') }}</span> }
                    </td>
                  </tr>
                } @empty { <tr><td colspan="6" class="ph-muted">{{ i18n.t('g.me2.none') }}</td></tr> }
              </tbody>
            </table>
          </div>
        }
        @case ('projects') {
          <div class="table-scroll-container fit-page" data-testid="g-me-projects">
            <table class="grid-table g-grid">
              <thead><tr><th class="no-col">#</th><th>{{ i18n.t('g.reference') }}</th><th>{{ i18n.t('g.me2.project') }}</th><th class="text-right">{{ i18n.t('g.me2.budget') }}</th><th class="text-right">{{ i18n.t('g.me2.spent') }}</th><th class="text-right">{{ i18n.t('g.me2.progress') }}</th><th>{{ i18n.t('g.status') }}</th></tr></thead>
              <tbody>
                @for (pr of filtered(list('projects'), ['reference', 'title']); track pr['id']) {
                  <tr>
                    <td class="no-col">{{ $index + 1 }}</td>
                    <td>{{ pr['reference'] }}</td>
                    <td class="font-bold g-long" [title]="pr['description'] || pr['title']">{{ pr['title'] }}</td>
                    <td class="text-right">{{ tsh(n(pr['budget'])) }}</td>
                    <td class="text-right">{{ tsh(n(pr['spent'])) }}</td>
                    <td class="text-right">{{ n(pr['progress']) }}%</td>
                    <td><span class="ph-badge" [class]="tone(pr['status'])">{{ status(pr['status']) }}</span></td>
                  </tr>
                } @empty { <tr><td colspan="7" class="ph-muted">{{ i18n.t('g.me2.none') }}</td></tr> }
              </tbody>
            </table>
          </div>
        }
      }
    </div>

    <!-- the member's own actions: pay, apply for a loan, ask for welfare, ask to hire, vote -->
    <app-modal-dialog [show]="!!action()" [eyebrow]="i18n.t('nav.g.me')" [title]="action() ? i18n.t('g.me3.' + action()) : ''" size="lg" (close)="action.set(null)">
      <div slot="body" class="g-form-wrap" data-testid="g-me-action">
        <div class="g-form">
          @switch (action()) {
            @case ('pay') {
              <label class="g-cell"><span class="g-cell-label">{{ i18n.t('g.kind') }} <span class="g-req">*</span></span>
                <select class="modal-input" [(ngModel)]="f['category']" name="pc" data-testid="g-me-pay-kind">
                  @for (k of payKinds(); track k) { <option [value]="k">{{ cat(k) }}</option> }
                </select></label>
              @if (f['category'] === 'contribution') {
                <label class="g-cell g-wide"><span class="g-cell-label">{{ i18n.t('g.p.for') }} <span class="g-req">*</span></span>
                  <select class="modal-input" [(ngModel)]="f['obligation_id']" (ngModelChange)="fillFrom('obligation', $event)" name="po" data-testid="g-me-pay-for">
                    <option [ngValue]="null">—</option>
                    @for (o of owing(); track o['id']) { <option [ngValue]="o['id']">{{ o['label'] || o['type_name'] }} · {{ tsh(n(o['remaining'])) }}</option> }
                  </select></label>
              }
              @if (f['category'] === 'loan_repayment') {
                <label class="g-cell g-wide"><span class="g-cell-label">{{ i18n.t('g.p.which.loan') }} <span class="g-req">*</span></span>
                  <select class="modal-input" [(ngModel)]="f['loan_id']" name="pl">
                    <option [ngValue]="null">—</option>
                    @for (l of runningLoans(); track l['id']) { <option [ngValue]="l['id']">{{ l['reference'] }} · {{ tsh(n(l['outstanding'])) }}</option> }
                  </select></label>
              }
              @if (f['category'] === 'hire') {
                <label class="g-cell g-wide"><span class="g-cell-label">{{ i18n.t('g.me2.thing') }} <span class="g-req">*</span></span>
                  <select class="modal-input" [(ngModel)]="f['hire_id']" name="ph">
                    <option [ngValue]="null">—</option>
                    @for (x of hiresOwing(); track x['id']) { <option [ngValue]="x['id']">{{ x['reference'] }} · {{ x['asset_name'] }} · {{ tsh(n(x['balance'])) }}</option> }
                  </select></label>
              }
              <label class="g-cell"><span class="g-cell-label">{{ i18n.t('g.amount') }} <span class="g-req">*</span></span>
                <input class="modal-input" inputmode="numeric" [(ngModel)]="f['amount']" name="pa" data-testid="g-me-pay-amount" /></label>
              <label class="g-cell"><span class="g-cell-label">{{ i18n.t('g.method') }} <span class="g-req">*</span></span>
                <select class="modal-input" [(ngModel)]="f['method']" name="pm" data-testid="g-me-pay-method">
                  @for (m of payMethods(); track m) { <option [value]="m">{{ method(m) }}</option> }
                </select></label>
              @if (f['method'] !== 'cash') {
                <label class="g-cell"><span class="g-cell-label">{{ i18n.t('g.ref') }}</span>
                  <input class="modal-input" [(ngModel)]="f['external_ref']" name="pr" data-testid="g-me-pay-ref" /></label>
              }
              <label class="g-cell"><span class="g-cell-label">{{ i18n.t('g.paid.on') }}</span>
                <input class="modal-input" type="date" [max]="today()" [(ngModel)]="f['paid_on']" name="pd" /></label>
              <label class="g-cell g-full"><span class="g-cell-label">{{ i18n.t('g.note') }}</span>
                <input class="modal-input" [(ngModel)]="f['note']" name="pn" /></label>
              <div class="g-form-sub"><span class="g-form-sub-note">{{ i18n.t('g.me3.pay.hint') }}</span></div>
            }
            @case ('loan') {
              @if (elig(); as e) {
                <div class="g-cell"><span class="g-cell-label">{{ i18n.t('g.l.ceiling') }}</span><b class="ph-accent" data-testid="g-me-loan-ceiling">{{ tsh(n(e['ceiling'])) }}</b></div>
                <div class="g-cell"><span class="g-cell-label">{{ i18n.t('g.l.rate') }}</span><b>{{ e['terms']?.['rate'] ?? '—' }}% · {{ e['terms']?.['method'] ? i18n.t('g.l.method.' + e['terms']['method']) : '—' }}</b></div>
                <div class="g-cell"><span class="g-cell-label">{{ i18n.t('g.me3.max.months') }}</span><b>{{ e['terms']?.['max_months'] ?? '—' }}</b></div>
                <div class="g-cell"><span class="g-cell-label">{{ i18n.t('g.l.guarantors') }}</span><b>{{ e['terms']?.['guarantors'] ?? 0 }}</b></div>
                @if (!e['eligible']) {
                  <div class="g-form-sub" data-testid="g-me-loan-not"><span class="ph-bad">{{ i18n.t('g.me3.not.eligible') }}: @for (r of e['reasons'] ?? []; track r) { {{ i18n.t('g.me3.why.' + r) }}. }</span></div>
                }
              }
              <label class="g-cell"><span class="g-cell-label">{{ i18n.t('g.amount') }} <span class="g-req">*</span></span>
                <input class="modal-input" inputmode="numeric" [(ngModel)]="f['amount']" name="la" data-testid="g-me-loan-amount" /></label>
              <label class="g-cell"><span class="g-cell-label">{{ i18n.t('g.l.months') }} <span class="g-req">*</span></span>
                <input class="modal-input" inputmode="numeric" [(ngModel)]="f['term_months']" name="lm" data-testid="g-me-loan-months" /></label>
              <label class="g-cell g-wide"><span class="g-cell-label">{{ i18n.t('g.l.purpose') }} <span class="g-req">*</span></span>
                <input class="modal-input" [(ngModel)]="f['purpose']" name="lp" data-testid="g-me-loan-purpose" /></label>
              <div class="g-cell g-full">
                <span class="g-cell-label">{{ i18n.t('g.l.guarantors') }} ({{ guarantors().length }})</span>
                <div class="g-acts" style="margin: 0">
                  @for (g of guarantors(); track g.id) { <span class="ph-badge">{{ g.name }} <button type="button" class="link-btn danger" (click)="dropGuarantor(g.id)">×</button></span> }
                </div>
                @if (guarantors().length < 5) {
                  <select class="modal-input" (change)="pickGuarantor($any($event.target).value); $any($event.target).value = ''" [attr.aria-label]="i18n.t('g.l.add.guarantor')" data-testid="g-me-loan-guarantor">
                    <option value="">{{ i18n.t('g.me4.choose') }}</option>
                    @for (m of guarantorChoices(); track m['id']) { <option [value]="m['id']">{{ m['full_name'] }}@if (m['member_number']) { · {{ m['member_number'] }} }</option> }
                  </select>
                }
                <span class="g-cell-hint">{{ i18n.t('g.me4.how') }}</span>
              </div>
            }
            @case ('welfare') {
              <label class="g-cell"><span class="g-cell-label">{{ i18n.t('g.kind') }} <span class="g-req">*</span></span>
                <select class="modal-input" [(ngModel)]="f['type_id']" name="wt" data-testid="g-me-w-type">
                  <option [ngValue]="null">—</option>
                  @for (t of benefitTypes(); track t['id']) { <option [ngValue]="t['id']">{{ t['name'] }}</option> }
                </select></label>
              <!-- for whom: oneself or a dependant registered in the file (the entitlement goes ahead only for them) -->
              <label class="g-cell"><span class="g-cell-label">{{ i18n.t('g.me2.for.whom') }} <span class="g-req">*</span></span>
                <select class="modal-input" [(ngModel)]="f['who']" name="wb" data-testid="g-me-w-who">
                  <option [ngValue]="'self'">{{ i18n.t('g.w.myself') }}</option>
                  @for (d of dependants(); track d['id']) { <option [ngValue]="d['id']">{{ d['name'] }} · {{ i18n.t('g.rel.' + d['relationship']) }}</option> }
                </select></label>
              @if (!dependants().length) { <p class="ph-muted g-wide" data-testid="g-me-w-no-deps">{{ i18n.t('g.w.no.dependants') }}</p> }
              <label class="g-cell"><span class="g-cell-label">{{ i18n.t('g.me2.event') }} <span class="g-req">*</span></span>
                <input class="modal-input" type="date" [(ngModel)]="f['event_date']" name="we" data-testid="g-me-w-date" /></label>
              <label class="g-cell"><span class="g-cell-label">{{ i18n.t('g.l.asked') }}</span>
                <input class="modal-input" inputmode="numeric" [(ngModel)]="f['amount']" name="wa" /></label>
              <label class="g-cell g-wide"><span class="g-cell-label">{{ i18n.t('g.note') }}</span>
                <input class="modal-input" [(ngModel)]="f['description']" name="wd" /></label>
            }
            @case ('hire') {
              <label class="g-cell g-wide"><span class="g-cell-label">{{ i18n.t('g.me2.thing') }} <span class="g-req">*</span></span>
                <select class="modal-input" [(ngModel)]="f['asset_id']" name="ha" data-testid="g-me-h-asset">
                  <option [ngValue]="null">—</option>
                  @for (a of assets(); track a['id']) { <option [ngValue]="a['id']">{{ a['name'] }} · {{ i18n.t('g.me3.free', n(a['free_today'], n(a['quantity']))) }} · {{ tsh(n(a['hire_rate'])) }}</option> }
                </select></label>
              <label class="g-cell"><span class="g-cell-label">{{ i18n.t('g.me3.quantity') }} <span class="g-req">*</span></span>
                <input class="modal-input" inputmode="numeric" [(ngModel)]="f['quantity']" name="hq" data-testid="g-me-h-qty" /></label>
              <div class="g-cell"></div>
              <label class="g-cell"><span class="g-cell-label">{{ i18n.t('ad.from') }} <span class="g-req">*</span></span>
                <input class="modal-input" type="date" [min]="today()" [(ngModel)]="f['start_date']" name="hs" data-testid="g-me-h-start" /></label>
              <label class="g-cell"><span class="g-cell-label">{{ i18n.t('ad.to') }} <span class="g-req">*</span></span>
                <input class="modal-input" type="date" [min]="f['start_date'] || today()" [(ngModel)]="f['end_date']" name="he" data-testid="g-me-h-end" /></label>
              <label class="g-cell g-wide"><span class="g-cell-label">{{ i18n.t('g.l.purpose') }}</span>
                <input class="modal-input" [(ngModel)]="f['purpose']" name="hp" /></label>
            }
            @case ('vote') {
              @if (voting(); as v) {
                <div class="g-cell g-full"><span class="g-cell-label">{{ v['title'] }}</span>@if (v['description']) { <span class="g-cell-hint">{{ v['description'] }}</span> }</div>
                @for (o of v['options'] ?? []; track o['id']) {
                  <label class="g-cell g-wide" style="flex-direction: row; align-items: center; cursor: pointer">
                    <input type="radio" name="vo" [value]="o['id']" [(ngModel)]="f['option_id']" [attr.data-testid]="'g-me-vote-opt-' + o['id']" />
                    <span><b>{{ o['label'] }}</b>@if (o['description']) { <span class="g-cell-hint"> · {{ o['description'] }}</span> }</span>
                  </label>
                }
                @if (v['secret']) { <div class="g-form-sub"><span class="g-form-sub-note">{{ i18n.t('g.me3.secret') }}</span></div> }
              } @else { <div class="g-cell g-full ph-muted">{{ i18n.t('pl.loading') }}</div> }
            }
          }
        </div>
      </div>
      <div slot="footer" class="flex gap-2">
        <button type="button" class="btn-outline ph-btn" (click)="action.set(null)">{{ i18n.t('common.cancel') }}</button>
        <button type="button" class="btn-primary is-success ph-btn" [disabled]="busy()" (click)="send()" data-testid="g-me-action-send">{{ i18n.t('g.me3.send.' + action()) }}</button>
      </div>
    </app-modal-dialog>
  `,
})
export class GMePage extends GBase implements OnInit {
  private readonly route = inject(ActivatedRoute);
  /** The section the page is opened on ('' = My account). */
  protected readonly section = signal('');
  protected readonly sectionTabs = computed<Tab[]>(() => SECTIONS[this.section()] ?? SECTIONS['']);
  protected readonly tab = signal<Tab>('payments');
  /** What an ordinary member sees on the phone, besides their payments, what they owe and their loans. */
  protected readonly moreTabs: More[] = ['dividends', 'welfare', 'hires', 'meetings', 'notices', 'votings', 'projects'];
  private readonly lists = signal<Record<string, Row[]>>({});
  protected readonly String = String;

  // ---- the member's own actions (the same as on the phone)
  protected readonly action = signal<'pay' | 'loan' | 'welfare' | 'hire' | 'vote' | null>(null);
  protected f: Row = {};
  protected readonly elig = signal<Row | null>(null);
  protected readonly guarantors = signal<PickedMember[]>([]);
  /** The group's active members, for choosing guarantors (a guarantor is always one of the group's own members). */
  protected readonly fellows = signal<Row[]>([]);
  /** The loans I was asked to guarantee, and how each one is being repaid. */
  protected readonly guarantees = signal<Row[]>([]);
  /** The member's statement (read when its tab is first opened). */
  protected readonly statement = signal<Row | null>(null);
  /** How many of them wait for my answer. */
  protected readonly asked = computed(() => this.guarantees().filter((g) => g['can_answer']).length);
  protected readonly benefitTypes = signal<Row[]>([]);
  protected readonly assets = signal<Row[]>([]);
  protected readonly voting = signal<Row | null>(null);
  protected readonly authorised = signal<string[]>([]);
  protected readonly payments = signal<Row[]>([]);
  protected readonly loans = signal<Row[]>([]);
  protected readonly error = signal('');
  protected readonly paymentKeys = ['category', 'obligation_label', 'external_ref', 'receipt_number', 'reference', 'status'];
  protected readonly owingKeys = ['label', 'type_name', 'state'];
  protected readonly loanKeys = ['reference', 'purpose', 'status'];

  protected readonly member = computed<Row | null>(() => this.ctx.me()?.['member'] ?? null);
  protected readonly balances = computed<Row>(() => this.ctx.me()?.['balances'] ?? {});
  protected readonly owing = computed<Row[]>(() => this.ctx.me()?.['owing'] ?? []);
  /** What the group holds for them: savings and shares (fees and contributions are paid to the group, not held). */
  protected readonly account = computed(() => this.n(this.balances()['savings']) + this.n(this.balances()['shares']));
  /** Everything they owe: contributions called and not paid, and what is left on their loans (the server adds them; older servers: contributions). */
  protected readonly owedTotal = computed(() => {
    const d = this.ctx.me()?.['debts'] as Row | null | undefined;
    return d ? this.n(d['total']) : this.owing().reduce((a, o) => a + this.n(o['remaining']), 0);
  });
  protected readonly loansOwed = computed(() => this.n((this.ctx.me()?.['debts'] as Row | null | undefined)?.['loans']));
  /** Their dependants registered in the file: help is asked only for them or for oneself. */
  protected readonly dependants = computed<Row[]>(() => (this.ctx.me()?.['dependants'] as Row[] | undefined) ?? []);

  ngOnInit(): void {
    // the side menu opens a section: its first tab, read when needed; the same page follows the menu from one section to the next
    this.route.paramMap.subscribe((pm) => {
      const sec = pm.get('section') ?? '';
      this.section.set(SECTIONS[sec] ? sec : '');
      void this.pick(this.sectionTabs()[0]);
    });
    void this.load();
  }

  /** The word on a tab's chip. */
  protected tabLabel(t: Tab): string {
    return ({ payments: 'g.me.payments', owing: 'g.me.owing', loans: 'g.me.loans', guarantees: 'g.me4.tab', receipts: 'g.me5.receipts', statement: 'g.me5.statement' } as Record<string, string>)[t] ?? 'g.me2.tab.' + t;
  }

  /** Open a tab: the lists that are read on demand are read now. */
  protected async pick(t: Tab): Promise<void> {
    if (t === 'statement') return this.openStatement();
    if ((this.moreTabs as string[]).includes(t)) return this.openTab(t as More);
    this.tab.set(t);
  }

  protected shownCount(): number {
    switch (this.tab()) {
      case 'owing': return this.filtered(this.owing(), this.owingKeys).length;
      case 'loans': return this.filtered(this.loans(), this.loanKeys).length;
      case 'payments': return this.filtered(this.payments(), this.paymentKeys).length;
      case 'guarantees': return this.filtered(this.guarantees(), ['borrower', 'reference', 'purpose']).length;
      case 'receipts': return this.filtered(this.receipts(), this.paymentKeys).length + this.clearedLoans().length;
      case 'statement': return this.statementLines().length;
      default: return this.list(this.tab()).length;
    }
  }

  protected list(tab: string): Row[] {
    return this.lists()[tab] ?? [];
  }

  protected total(tab: string, key: string): number {
    return this.list(tab).reduce((t, r) => t + this.n(r[key]), 0);
  }

  /** What a member may pay: what they owe for, and what they hold (savings, shares), their loans and hires. */
  protected payKinds(): string[] {
    const k = ['savings', 'shares', 'joining_fee'];
    if (this.owing().length) k.unshift('contribution');
    if (this.runningLoans().length) k.push('loan_repayment');
    if (this.hiresOwing().length) k.push('hire');
    return k;
  }

  protected runningLoans(): Row[] {
    return this.loans().filter((l) => l['status'] === 'active' && this.n(l['outstanding']) > 0);
  }

  protected hiresOwing(): Row[] {
    return this.list('hires').filter((h) => this.n(h['balance']) > 0);
  }

  protected payMethods(): string[] {
    return this.authorised().length ? this.authorised() : this.methods.filter((m) => m !== 'other');
  }

  /** A contribution chosen: its amount still owed is filled in. */
  protected fillFrom(kind: 'obligation', id: unknown): void {
    if (kind === 'obligation') {
      const o = this.owing().find((x) => Number(x['id']) === Number(id));
      if (o) this.f['amount'] = String(this.n(o['remaining']));
    }
  }

  protected addGuarantor(g: PickedMember | null): void {
    const mine = Number(this.member()?.['id'] ?? 0);
    if (!g || g.id === mine || this.guarantors().some((x) => x.id === g.id)) return;
    this.guarantors.set([...this.guarantors(), g]);
  }

  /** Every verified payment of mine that has a receipt (newest first, as the list comes). */
  protected receipts(): Row[] {
    return this.payments().filter((t) => t['status'] === 'verified' && !!t['receipt_number']);
  }

  /** My loans paid off in full: each has its own paid-off receipt. */
  protected clearedLoans(): Row[] {
    return this.loans().filter((l) => l['state'] === 'repaid');
  }

  protected statementLines(): Row[] {
    return this.filtered((this.statement()?.['lines'] as Row[] | undefined) ?? [], ['category', 'obligation_label', 'receipt_number']);
  }

  protected async openStatement(): Promise<void> {
    this.tab.set('statement');
    if (this.statement()) return;
    try {
      this.statement.set(await this.api.get('/me/statement'));
    } catch (e) {
      this.error.set(this.failed(e));
    }
  }

  /** My statement on paper: who I am, the totals, and every line with the balance after it. */
  protected printStatement(): void {
    const st = this.statement();
    const m: Row = st?.['member'] ?? this.member() ?? {};
    if (!st) return;
    printSlip({
      group: String(this.ctx.me()?.['group']?.['name'] ?? ''), logo: this.ctx.logoUrl(), printLabel: this.i18n.t('receipt.print'),
      title: this.i18n.t('g.me5.statement'), number: m['member_number'] ?? null,
      lines: [
        [this.i18n.t('g.member'), [m['full_name'], m['member_number']].filter(Boolean).join(' · ')],
        [this.i18n.t('g.me5.in'), this.tsh(this.n(st['period']?.['in']))],
        [this.i18n.t('g.me5.out'), this.tsh(this.n(st['period']?.['out']))],
        [this.i18n.t('g.me.account'), this.tsh(this.n(st['account']))],
        [this.i18n.t('g.me.owe'), this.tsh(this.n(st['owing_total']))],
      ],
      table: {
        head: [this.i18n.t('g.date'), this.i18n.t('g.r.kind'), this.i18n.t('g.receipt'), this.i18n.t('g.in'), this.i18n.t('g.out'), this.i18n.t('g.me5.balance')],
        rows: ((st['lines'] as Row[] | undefined) ?? []).map((l) => [
          this.day(l['date'] || l['paid_on']), this.cat(l['category']) + (l['obligation_label'] ? ` · ${l['obligation_label']}` : ''), l['receipt_number'] || '—',
          l['direction'] === 'in' ? this.tsh(this.n(l['amount'])) : '', l['direction'] === 'out' ? this.tsh(this.n(l['amount'])) : '',
          l['account_after'] !== null && l['account_after'] !== undefined ? this.tsh(this.n(l['account_after'])) : '—',
        ]),
      },
    });
  }

  /** Members who can still be chosen: not me, not one already chosen. */
  protected guarantorChoices(): Row[] {
    const mine = Number(this.member()?.['id'] ?? 0);
    const taken = new Set(this.guarantors().map((g) => g.id));
    return this.fellows().filter((m) => Number(m['id']) !== mine && !taken.has(Number(m['id'])));
  }

  protected pickGuarantor(id: string): void {
    const m = this.fellows().find((x) => String(x['id']) === id);
    if (m) this.addGuarantor({ id: Number(m['id']), name: String(m['full_name']), number: String(m['member_number'] ?? '') });
  }

  /** The three dots of a guarantee: accept or decline while it waits for my answer (nothing to do otherwise). */
  protected guaranteeMenu(g: Row): MenuItem[] {
    if (!g['can_answer']) return [];
    return [
      { id: 'yes', label: this.i18n.t('g.me4.accept'), primary: true, testid: 'g-me-g-yes-' + g['id'] },
      { id: 'no', label: this.i18n.t('g.me4.decline'), danger: true, testid: 'g-me-g-no-' + g['id'] },
    ];
  }

  protected guaranteePicked(id: string, g: Row): void {
    if (id === 'yes') void this.answer(g, true);
    if (id === 'no') void this.answer(g, false);
  }

  /** My answer to a request to guarantee: yes after a yes/no question; no needs a reason, which the borrower is told. */
  protected async answer(g: Row, accept: boolean): Promise<void> {
    const what = `${g['borrower']} · ${g['reference']} · ${this.tsh(this.n(g['amount_requested']))}`;
    let note: string | null = '';
    if (accept) {
      if (!(await this.sure(this.i18n.t('g.me4.accept'), `${what}\n${this.i18n.t('g.me4.accept.sure')}`, this.i18n.t('g.me4.accept')))) return;
    } else {
      note = await this.reason(this.i18n.t('g.me4.decline'), what, this.i18n.t('g.me4.decline'));
      if (note === null) return;
    }
    if (await this.act(() => this.api.post(`/guarantees/${g['id']}/respond`, { accept, ...(note ? { note } : {}) }), this.i18n.t(accept ? 'g.me4.accepted' : 'g.me4.declined'))) {
      await this.load();
    }
  }

  protected dropGuarantor(id: number): void {
    this.guarantors.set(this.guarantors().filter((g) => g.id !== id));
  }

  /** Open one of the actions, with what it needs read first (the loan terms, the kinds of welfare, the things to hire). */
  protected async start(a: 'pay' | 'loan' | 'welfare' | 'hire'): Promise<void> {
    this.f = {};
    this.guarantors.set([]);
    try {
      if (a === 'pay') {
        if (!this.lists()['hires']) await this.loadList('hires');
        this.f = { category: this.payKinds()[0], method: 'cash', paid_on: this.today(), obligation_id: null, loan_id: null, hire_id: null };
        void this.api.get('/payment-methods').then((d) => this.authorised.set(((d['methods'] as Row[]) ?? []).map((m) => String(m['method'])))).catch(() => undefined);
      }
      if (a === 'loan') {
        const [e, d] = await Promise.all([this.api.get('/me/loan-eligibility'), this.api.get('/members/directory', { all: 1 })]);
        this.elig.set(e);
        this.fellows.set((d['members'] as Row[]) ?? []);
      }
      if (a === 'welfare') {
        this.benefitTypes.set((((await this.api.get('/benefit-types'))['types'] as Row[]) ?? []).filter((t) => t['active'] !== false));
        this.f = { type_id: null, who: 'self', event_date: this.today() };
      }
      if (a === 'hire') {
        this.assets.set(((await this.api.get('/assets'))['assets'] as Row[]) ?? []);
        this.f = { asset_id: null, quantity: '1', start_date: this.today(), end_date: this.today() };
      }
    } catch (e) {
      this.stop(this.failed(e));
      return;
    }
    this.action.set(a);
  }

  protected async startVote(v: Row): Promise<void> {
    this.f = { option_id: v['my']?.['choice'] ?? null };
    this.voting.set(null);
    this.action.set('vote');
    try {
      this.voting.set((await this.api.get(`/votings/${v['id']}`))['voting'] ?? null);
    } catch (e) {
      this.action.set(null);
      this.stop(this.failed(e));
    }
  }

  /** Check, ask yes or no with what will be sent, send, then read the lists again. */
  protected async send(): Promise<void> {
    const a = this.action();
    if (!a) return;
    const f = this.f;
    let path = '';
    let body: Row = {};
    let summary = '';
    if (a === 'pay') {
      const amount = this.amount(f['amount']);
      if (amount <= 0) return this.stop(this.i18n.t('g.need.amount'));
      if (f['category'] === 'contribution' && !f['obligation_id']) return this.stop(this.i18n.t('g.me3.need.what'));
      if (f['category'] === 'loan_repayment' && !f['loan_id']) return this.stop(this.i18n.t('g.need.loan'));
      if (f['category'] === 'hire' && !f['hire_id']) return this.stop(this.i18n.t('g.me3.need.what'));
      path = '/me/payments';
      body = { category: f['category'], amount, method: f['method'], ...(f['obligation_id'] && f['category'] === 'contribution' ? { obligation_id: f['obligation_id'] } : {}),
        ...(f['loan_id'] && f['category'] === 'loan_repayment' ? { loan_id: f['loan_id'] } : {}), ...(f['hire_id'] && f['category'] === 'hire' ? { hire_id: f['hire_id'] } : {}),
        ...(f['method'] !== 'cash' && String(f['external_ref'] ?? '').trim() ? { external_ref: String(f['external_ref']).trim() } : {}),
        ...(f['paid_on'] ? { paid_on: f['paid_on'] } : {}), ...(String(f['note'] ?? '').trim() ? { note: String(f['note']).trim() } : {}) };
      summary = `${this.cat(f['category'])} · ${this.tsh(amount)} · ${this.method(f['method'])}\n${this.i18n.t('g.me3.pay.hint')}`;
    }
    if (a === 'loan') {
      const amount = this.amount(f['amount']);
      const months = Math.floor(Number(f['term_months']) || 0);
      if (amount <= 0) return this.stop(this.i18n.t('g.need.amount'));
      if (months < 1) return this.stop(this.i18n.t('g.me3.need.months'));
      if (String(f['purpose'] ?? '').trim().length < 3) return this.stop(this.i18n.t('g.me3.need.purpose'));
      const need = this.n(this.elig()?.['terms']?.['guarantors']);
      if (this.guarantors().length < need) return this.stop(this.i18n.t('g.me3.need.guarantors', need));
      path = '/me/loans';
      body = { amount, term_months: months, purpose: String(f['purpose']).trim(), guarantor_ids: this.guarantors().map((g) => g.id) };
      summary = `${this.tsh(amount)} · ${months} · ${String(f['purpose']).trim()}` + (this.guarantors().length ? `\n${this.i18n.t('g.l.guarantors')}: ${this.guarantors().map((g) => g.name).join(', ')}` : '');
    }
    if (a === 'welfare') {
      if (!f['type_id']) return this.stop(this.i18n.t('g.me3.need.what'));
      const dep = f['who'] === 'self' ? null : this.dependants().find((d) => Number(d['id']) === Number(f['who']));
      if (f['who'] !== 'self' && !dep) return this.stop(this.i18n.t('g.me3.need.who'));
      if (!f['event_date']) return this.stop(this.i18n.t('g.me3.need.date'));
      path = '/me/benefits';
      body = { type_id: f['type_id'], ...(dep ? { dependant_id: dep['id'] } : { relationship: 'self' }), event_date: f['event_date'],
        ...(this.amount(f['amount']) > 0 ? { amount: this.amount(f['amount']) } : {}), ...(String(f['description'] ?? '').trim() ? { description: String(f['description']).trim() } : {}) };
      summary = `${this.benefitTypes().find((t) => Number(t['id']) === Number(f['type_id']))?.['name'] ?? ''} · ${dep ? dep['name'] : this.i18n.t('g.w.myself')}`;
    }
    if (a === 'hire') {
      const qty = Math.floor(Number(f['quantity']) || 0);
      if (!f['asset_id']) return this.stop(this.i18n.t('g.me3.need.what'));
      if (qty < 1) return this.stop(this.i18n.t('g.me3.need.qty'));
      if (!f['start_date'] || !f['end_date'] || f['end_date'] < f['start_date']) return this.stop(this.i18n.t('g.me3.need.date'));
      path = '/me/hires';
      body = { asset_id: f['asset_id'], quantity: qty, start_date: f['start_date'], end_date: f['end_date'], ...(String(f['purpose'] ?? '').trim() ? { purpose: String(f['purpose']).trim() } : {}) };
      summary = `${this.assets().find((x) => Number(x['id']) === Number(f['asset_id']))?.['name'] ?? ''} ×${qty} · ${this.day(f['start_date'])} – ${this.day(f['end_date'])}`;
    }
    if (a === 'vote') {
      const v = this.voting();
      const o = (v?.['options'] as Row[] | undefined)?.find((x) => Number(x['id']) === Number(f['option_id']));
      if (!v || !o) return this.stop(this.i18n.t('g.me3.need.choice'));
      path = `/votings/${v['id']}/vote`;
      body = { option_id: o['id'] };
      summary = `${v['title']}\n${this.i18n.t('g.me3.your.choice')}: ${o['label']}`;
    }
    if (!(await this.sure(this.i18n.t('g.me3.' + a), summary, this.i18n.t('g.me3.send.' + a)))) return;
    if (await this.act(() => this.api.post(path, body), this.i18n.t('g.me3.done.' + a))) {
      this.action.set(null);
      this.lists.set({});
      await this.load();
      if (a === 'welfare' || a === 'hire' || a === 'vote') await this.openTab(a === 'vote' ? 'votings' : a === 'hire' ? 'hires' : 'welfare');
    }
  }

  /** A tab of the member's other lists: read when first opened (and again with Show). */
  protected async openTab(t: More): Promise<void> {
    this.tab.set(t);
    if (!this.lists()[t]) await this.loadList(t);
  }

  private async loadList(t: More): Promise<void> {
    const [path, key] = SOURCES[t];
    try {
      const d = await this.api.get(path);
      this.lists.set({ ...this.lists(), [t]: (d[key] as Row[]) ?? [] });
    } catch (e) {
      this.error.set(this.failed(e));
    }
  }

  async load(): Promise<void> {
    this.error.set('');
    await this.ctx.reload();
    if (!this.member()) return;
    try {
      const [t, l] = await Promise.all([this.api.get('/me/transactions'), this.api.get('/me/loans')]);
      this.payments.set((t['transactions'] as Row[]) ?? []);
      this.loans.set((l['loans'] as Row[]) ?? []);
      this.guarantees.set((l['guarantees'] as Row[]) ?? []);
      if (this.tab() === 'statement') this.statement.set(await this.api.get('/me/statement'));
      else this.statement.set(null);
      // Show reloads the open one of the other lists too
      const open = this.tab();
      if ((this.moreTabs as string[]).includes(open)) await this.loadList(open as More);
    } catch (e) {
      this.error.set(this.failed(e));
    }
  }
}

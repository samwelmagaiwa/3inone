import { Component, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { Row } from '../../core/groups/groups-api.service';
import { ModalDialogComponent } from '../../shared/components/modal-dialog/modal-dialog';
import { MenuItem, RowMenuComponent } from '../../shared/components/row-menu/row-menu';
import { GBase } from './g-base';
import { GDates } from './g-dates';
import { GPager } from './g-pager';
import { MemberPick, PickedMember } from './member-pick';

const STATUSES = ['open', 'awaiting_guarantors', 'under_review', 'recommended', 'approved', 'active', 'rejected', 'cancelled', ''];

/**
 * Loans: each one's road (guarantors, the projects committee's recommendation, the chair's approval, the treasurer's payout, which
 * someone else verifies), what is owed and late, the repayment schedule, and an application entered for a member. Nobody takes a step
 * on their own loan; the server refuses it too.
 */
@Component({
  selector: 'app-g-loans',
  imports: [RowMenuComponent, FormsModule, ModalDialogComponent, MemberPick, GPager, GDates],
  template: `
    <div class="ad ph-page" data-testid="g-loans">
      <div class="g-toolbar">
        <div class="ph-chips g-seg">
          @for (s of statuses; track s) {
            <button type="button" class="pill-tab" [class.is-active]="filter() === s" (click)="filter.set(s); load(1)" [attr.data-testid]="'g-l-st-' + (s || 'all')">{{ s === 'open' ? i18n.t('g.l.open') : s ? status(s) : i18n.t('g.all') }}</button>
          }
        </div>
        <input class="g-search" [ngModel]="find()" (ngModelChange)="find.set($event)" [placeholder]="i18n.t('g.find.ph')" [attr.aria-label]="i18n.t('g.search')" />
        <app-g-dates [on]="dOn()" [mode]="dMode()" [date]="dDate()" (picked)="onDates($event)" testid="g-l-dates" />
        <button type="button" class="btn-outline ph-btn" (click)="load(1)">{{ i18n.t('ad.apply') }}</button>
        @if (can('record_payments')) {
          <button type="button" class="btn-primary ph-btn" (click)="openApply()" data-testid="g-l-new" [title]="i18n.t('g.l.apply')">{{ i18n.t('g.l.new') }}</button>
        }
        <span class="g-count">{{ i18n.t('g.count', shownCount()) }}</span>
      </div>

      @if (error()) {
        <section class="ph-card"><p>{{ error() }}</p><button type="button" class="btn-outline ph-btn" (click)="load(page())">{{ i18n.t('pl.retry') }}</button></section>
      } @else {
        <div class="table-scroll-container fit-page" data-testid="g-l-list">
          <table class="grid-table g-grid">
            <thead>
              <tr>
              <th class="no-col">#</th>
              <th>{{ i18n.t('g.reference') }}</th>
              <th>{{ i18n.t('g.member') }}</th>
              <th>{{ i18n.t('g.l.purpose') }}</th>
              <th class="text-right">{{ i18n.t('g.amount') }}</th>
              <th>{{ i18n.t('g.l.months') }}</th>
              <th>{{ i18n.t('g.l.rate') }}</th>
              <th class="text-right">{{ i18n.t('g.l.owed') }}</th>
              <th class="text-right">{{ i18n.t('g.loans.arrears') }}</th>
              <th>{{ i18n.t('g.status') }}</th>
              <th class="text-right">{{ i18n.t('g.actions') }}</th>
              </tr>
            </thead>
            <tbody>
              @for (l of filtered(rows(), keys); track l['id']) {
                <tr>
                  <td class="no-col">{{ rowNo($index, page(), size()) }}</td>
                  <td>{{ l['reference'] }}</td>
                  <td class="font-bold g-long" [title]="l['member_name']">{{ l['member_name'] }}</td>
                  <td class="g-long" [title]="l['purpose']">{{ l['purpose'] }}</td>
                  <td class="text-right">{{ tsh(l['amount_approved'] ?? l['amount_requested']) }}</td>
                  <td>{{ l['term_months'] }}</td>
                  <td>{{ l['interest_rate'] }}%@if (l['interest_method']) { · {{ i18n.t('g.l.method.' + l['interest_method']) }} }</td>
                  <td class="text-right">{{ l['outstanding'] === null || l['outstanding'] === undefined ? '—' : tsh(l['outstanding']) }}</td>
                  <td class="text-right"><span [class.ph-bad]="l['arrears'] > 0">{{ l['arrears'] ? tsh(l['arrears']) : '—' }}</span></td>
                  <td><span class="ph-badge" [class]="tone(l['state'] === 'overdue' ? 'overdue' : l['status'])">{{ l['state'] === 'overdue' ? status('overdue') : status(l['status']) }}</span></td>
                  <td class="text-right"><app-row-menu [items]="orNone(menuFor(l))" [testid]="'g-l-menu-' + l['id']" (picked)="picked($event, l)" /></td>
                </tr>
              } @empty {
                <tr><td colspan="11" class="ph-muted">{{ i18n.t('g.l.none') }}</td></tr>
              }
            </tbody>
          </table>
        </div>
        <app-g-pager [total]="total()" [page]="page()" [size]="size()" testid="g-l-pager" (pageChange)="load($event)" (sizeChange)="size.set($event); load(1)" />
      }
    </div>

    <!-- one loan -->
    <app-modal-dialog [show]="!!loan()" [eyebrow]="loan()?.['reference'] ?? ''" [title]="loan()?.['member_name'] ?? ''" size="xl" (close)="loan.set(null)">
      <div slot="body">
        @if (loan(); as l) {
          <div class="g-file" data-testid="g-l-file">
            <!-- what may be done with this loan now: one row of buttons -->
            <div class="g-acts" data-testid="g-l-actions">
              @if (l['status'] === 'under_review' && can('recommend_loans')) {
                <button type="button" class="btn-primary is-success ph-btn" (click)="recommend(l)" data-testid="g-l-recommend">{{ i18n.t('g.l.recommend') }}</button>
              }
              @if (l['status'] === 'recommended' && can('approve_loans')) {
                <button type="button" class="btn-primary is-success ph-btn" (click)="approve(l)" data-testid="g-l-approve">{{ i18n.t('g.approve') }}</button>
              }
              @if ((l['status'] === 'under_review' || l['status'] === 'recommended') && can('approve_loans', 'recommend_loans')) {
                <button type="button" class="btn-primary is-danger ph-btn" (click)="reject(l)" data-testid="g-l-reject">{{ i18n.t('g.turn.down') }}</button>
              }
              @if (l['status'] === 'approved' && can('record_payouts')) {
                <button type="button" class="btn-primary is-warn ph-btn" (click)="payOut.set(l)" data-testid="g-l-disburse">{{ i18n.t('g.l.pay.out') }}</button>
              }
              @if (l['state'] === 'repaid') {
                <button type="button" class="btn-primary is-success ph-btn" (click)="printLoanCleared(+l['id'])" data-testid="g-l-cleared">{{ i18n.t('g.r.cleared.print') }}</button>
              }
            </div>

            <!-- the loan: two label / value pairs to a row -->
            <div class="table-scroll-container fit-page" data-testid="g-l-details">
              <table class="grid-table g-grid g-kv">
                <thead><tr><th colspan="4">{{ i18n.t('g.details') }}</th></tr></thead>
                <tbody>
                  @for (row of loanRows(l); track $index) {
                    <tr>
                      @for (f of row; track $index) { <th>{{ f[0] }}</th><td class="font-bold">@if (f[2]) { <span [class]="f[2]">{{ f[1] }}</span> } @else { {{ f[1] }} }</td> }
                      @if (row.length === 1) { <th></th><td></td> }
                    </tr>
                  }
                </tbody>
              </table>
            </div>

            <!-- the guarantors -->
            <div class="table-scroll-container fit-page" data-testid="g-l-guarantors">
              <table class="grid-table g-grid">
                <thead><tr><th class="no-col">#</th><th>{{ i18n.t('g.l.guarantors') }}</th><th>{{ i18n.t('g.note') }}</th><th>{{ i18n.t('g.status') }}</th></tr></thead>
                <tbody>
                  @for (g of l['guarantors'] ?? []; track g['id']) {
                    <tr>
                      <td class="no-col">{{ $index + 1 }}</td>
                      <td class="font-bold">{{ g['name'] }}</td>
                      <td class="g-long" [title]="g['note'] || '—'">{{ g['note'] || '—' }}</td>
                      <td><span class="ph-badge" [class]="tone(g['status'] === 'accepted' ? 'approved' : g['status'])">{{ status(g['status']) }}</span></td>
                    </tr>
                  } @empty {
                    <tr><td colspan="4" class="ph-muted">{{ i18n.t('g.none') }}</td></tr>
                  }
                </tbody>
              </table>
            </div>

            <!-- the instalments: what each one is (principal, interest, its total), what was paid, what is left, and where it stands -->
            @let sched = l['position']?.['instalments'] ?? l['preview']?.['instalments'] ?? [];
            @if (sched.length) {
              <div class="table-scroll-container fit-page" data-testid="g-l-schedule">
                <table class="grid-table g-grid">
                  <thead>
                    <tr><th colspan="8">{{ l['position'] ? i18n.t('g.l.schedule') : i18n.t('g.l.preview') }}</th></tr>
                    <tr>
                      <th class="no-col">#</th>
                      <th>{{ i18n.t('g.l.due') }}</th>
                      <th class="text-right">{{ i18n.t('g.l.principal') }}</th>
                      <th class="text-right">{{ i18n.t('g.l.interest') }}</th>
                      <th class="text-right">{{ i18n.t('g.l.inst.total') }}</th>
                      <th class="text-right">{{ i18n.t('g.paid') }}</th>
                      <th class="text-right">{{ i18n.t('g.l.left') }}</th>
                      <th>{{ i18n.t('g.status') }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (i of sched; track i['number']) {
                      @let due = n(i['principal_due']) + n(i['interest_due']);
                      @let st = instState(i, !!l['position']);
                      <tr [attr.data-testid]="'g-l-inst-' + i['number']">
                        <td class="no-col"><span class="ph-badge">#{{ i['number'] }}</span></td>
                        <td>{{ day(i['due_date']) }}</td>
                        <td class="text-right">{{ tsh(n(i['principal_due'])) }}</td>
                        <td class="text-right">{{ tsh(n(i['interest_due'])) }}</td>
                        <td class="text-right font-bold">{{ tsh(due) }}</td>
                        <td class="text-right">{{ tsh(n(i['paid'])) }}</td>
                        <td class="text-right" [class.ph-bad]="st === 'overdue'">{{ tsh(i['left'] !== undefined ? n(i['left']) : due) }}</td>
                        <td><span class="ph-badge" [class]="st === 'paid' ? 'ph-good' : st === 'overdue' ? 'ph-bad' : ''">{{ i18n.t('g.l.st.' + st) }}</span></td>
                      </tr>
                    }
                  </tbody>
                  <tfoot>
                    <tr>
                      <td></td><td>{{ i18n.t('g.total') }}</td>
                      <td class="text-right">{{ tsh(sum(sched, 'principal_due')) }}</td>
                      <td class="text-right">{{ tsh(sum(sched, 'interest_due')) }}</td>
                      <td class="text-right">{{ tsh(sum(sched, 'principal_due') + sum(sched, 'interest_due')) }}</td>
                      <td class="text-right">{{ tsh(sum(sched, 'paid')) }}</td>
                      <td class="text-right">{{ tsh(sumLeft(sched)) }}</td>
                      <td>{{ i18n.t('g.l.paid.of', paidCount(sched), sched.length) }}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            }
          </div>
        }
      </div>
      <div slot="footer" class="flex gap-2"><button type="button" class="btn-outline ph-btn" (click)="loan.set(null)">{{ i18n.t('common.close') }}</button></div>
    </app-modal-dialog>

    <!-- pay a loan out -->
    <app-modal-dialog [show]="!!payOut()" [eyebrow]="payOut()?.['member_name'] ?? ''" [title]="i18n.t('g.l.pay.out')" size="sm" variant="danger" (close)="payOut.set(null)">
      <div slot="body" class="ph-page" style="gap: 10px">
        <p><b>{{ tsh(payOut()?.['amount_approved'] ?? 0) }}</b></p>
        <label class="ph-field">{{ i18n.t('g.method') }}<select class="modal-input" [(ngModel)]="payMethod" name="pm">@for (m of chosenMethods(); track m) { <option [value]="m">{{ method(m) }}</option> }</select></label>
        @if (payMethod !== 'cash') { <label class="ph-field">{{ i18n.t('g.ref') }}<input class="modal-input" [(ngModel)]="payRef" name="pr" /></label> }
        <p class="ph-muted">{{ i18n.t('g.p.waits') }}</p>
      </div>
      <div slot="footer" class="flex gap-2">
        <button type="button" class="btn-outline ph-btn" (click)="payOut.set(null)">{{ i18n.t('common.cancel') }}</button>
        <button type="button" class="btn-primary is-warn ph-btn" [disabled]="busy()" (click)="disburse()" data-testid="g-l-disburse-save">{{ i18n.t('g.l.pay.out') }}</button>
      </div>
    </app-modal-dialog>

    <!-- the projects committee's recommendation -->
    <app-modal-dialog [show]="!!recommending()" [eyebrow]="recommending()?.['member_name'] ?? ''" [title]="i18n.t('g.l.recommend')" size="sm" (close)="recommending.set(null)">
      <div slot="body" class="ph-page" style="gap: 10px">
        <p class="ph-muted">{{ i18n.t('g.l.asked') }}: {{ tsh(recommending()?.['amount_requested'] ?? 0) }}@if (recommending()?.['ceiling'] !== null) { · {{ i18n.t('g.l.ceiling') }}: {{ tsh(recommending()?.['ceiling'] ?? 0) }} }</p>
        <label class="ph-field">{{ i18n.t('g.l.recommend.amount') }}<input class="modal-input" inputmode="numeric" [(ngModel)]="rAmount" name="ra" data-testid="g-lr-amount" /></label>
        <label class="ph-field">{{ i18n.t('g.reason') }} *<textarea class="modal-input" rows="2" [(ngModel)]="rNote" name="rn" data-testid="g-lr-note"></textarea></label>
      </div>
      <div slot="footer" class="flex gap-2">
        <button type="button" class="btn-outline ph-btn" (click)="recommending.set(null)">{{ i18n.t('common.cancel') }}</button>
        <button type="button" class="btn-primary is-success ph-btn" [disabled]="busy()" (click)="saveRecommendation()" data-testid="g-lr-save">{{ i18n.t('g.l.recommend') }}</button>
      </div>
    </app-modal-dialog>

    <!-- an application for a member -->
    <app-modal-dialog [show]="applyOpen()" [eyebrow]="i18n.t('nav.g.loans')" [title]="i18n.t('g.l.apply')" size="md" (close)="applyOpen.set(false)">
      <div slot="body" class="ph-page" style="gap: 10px">
        <app-g-member-pick [value]="borrower()" (picked$)="borrower.set($event)" />
        <label class="ph-field">{{ i18n.t('g.amount') }} *<input class="modal-input" inputmode="numeric" [(ngModel)]="aAmount" name="aa" data-testid="g-la-amount" /></label>
        <label class="ph-field">{{ i18n.t('g.l.purpose') }} *<input class="modal-input" [(ngModel)]="aPurpose" name="ap" data-testid="g-la-purpose" /></label>
        <label class="ph-field">{{ i18n.t('g.l.months') }} *<input class="modal-input" type="number" min="1" max="120" [(ngModel)]="aMonths" name="am" /></label>
        <p class="ph-field">{{ i18n.t('g.l.guarantors') }}</p>
        @for (g of guarantors(); track g.id) {
          <div class="ph-row ph-card" style="padding: 6px 12px"><span>{{ g.name }}</span><button type="button" class="link-btn danger" (click)="dropGuarantor(g.id)">{{ i18n.t('common.delete') }}</button></div>
        }
        @if (guarantors().length < 5) { <app-g-member-pick [label]="i18n.t('g.l.add.guarantor')" [value]="null" (picked$)="addGuarantor($event)" /> }
      </div>
      <div slot="footer" class="flex gap-2">
        <button type="button" class="btn-outline ph-btn" (click)="applyOpen.set(false)">{{ i18n.t('common.cancel') }}</button>
        <button type="button" class="btn-primary ph-btn" [disabled]="busy()" (click)="apply()" data-testid="g-la-save">{{ i18n.t('g.l.send') }}</button>
      </div>
    </app-modal-dialog>
  `,
  styles: [
    `
      .g-acts { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
      .g-file { display: grid; gap: 10px; }
      .g-file .g-acts { margin-top: 0; }
      table.g-kv th { width: 18%; text-align: left; font-weight: 600; white-space: nowrap; padding-left: 12px !important; }
      table.g-kv thead th { width: auto; font-weight: 900; }
      table.g-kv td { white-space: normal !important; }
      .g-table { display: grid; gap: 2px; margin-top: 6px; font-size: 13px; overflow-x: auto; }
      .g-tr { display: grid; grid-template-columns: 40px repeat(5, minmax(90px, 1fr)); gap: 8px; padding: 4px 0; border-bottom: 1px solid rgba(255, 255, 255, 0.08); }
      .g-th { font-weight: 900; opacity: 0.8; }
    `,
  ],
})
export class GLoansPage extends GBase implements OnInit {
  protected readonly statuses = STATUSES;
  protected readonly filter = signal('open');
  protected readonly rows = signal<Row[]>([]);
  protected readonly page = signal(1);
  protected readonly more = signal(false);
  protected readonly total = signal(0);
  /** Rows per page. */
  protected readonly size = signal(10);
  protected readonly error = signal('');

  protected readonly loan = signal<Row | null>(null);
  protected readonly payOut = signal<Row | null>(null);
  protected readonly recommending = signal<Row | null>(null);
  protected rAmount = '';
  protected rNote = '';
  protected payMethod = 'cash';
  protected payRef = '';

  protected readonly applyOpen = signal(false);
  protected readonly borrower = signal<PickedMember | null>(null);
  protected readonly guarantors = signal<PickedMember[]>([]);
  protected aAmount = '';
  protected aPurpose = '';
  protected aMonths: number | string = 6;

  protected readonly keys = ['member_name', 'member_number', 'reference', 'purpose'];

  protected shownCount(): number {
    return this.find().trim() ? this.filtered(this.rows(), this.keys).length : this.total();
  }

  ngOnInit(): void {
    void this.load(1);
  }

  async load(page: number): Promise<void> {
    this.error.set('');
    try {
      const p = await this.api.page('/loans', 'loans', { status: this.filter() || null, page, per_page: this.size(), from: this.dRange()?.[0] ?? null, to: this.dRange()?.[1] ?? null });
      this.rows.set(p.items);
      this.page.set(p.page);
      this.more.set(p.hasMore);
      this.total.set(p.total);
    } catch (e) {
      this.error.set(this.failed(e));
    }
  }

  protected override datesChanged(): void {
    void this.load(1);
  }

  protected menuFor(l: Row): MenuItem[] {
    const items: MenuItem[] = [{ id: 'open', label: this.i18n.t('g.open'), testid: 'g-l-open-' + l['id'] }];
    if (l['status'] === 'under_review' && this.can('recommend_loans')) items.push({ id: 'recommend', label: this.i18n.t('g.l.recommend'), primary: true });
    if (l['status'] === 'recommended' && this.can('approve_loans')) items.push({ id: 'approve', label: this.i18n.t('g.approve'), primary: true });
    if ((l['status'] === 'under_review' || l['status'] === 'recommended') && this.can('approve_loans', 'recommend_loans')) items.push({ id: 'reject', label: this.i18n.t('g.turn.down'), danger: true });
    if (l['status'] === 'approved' && this.can('record_payouts')) items.push({ id: 'payout', label: this.i18n.t('g.l.pay.out') });
    return items;
  }

  protected picked(id: string, l: Row): void {
    switch (id) {
      case 'open': void this.open(Number(l['id'])); break;
      case 'recommend': this.recommend(l); break;
      case 'approve': void this.approve(l); break;
      case 'reject': void this.reject(l); break;
      case 'payout': this.payOut.set(l); break;
    }
  }

  /** The loan's facts as [label, value, class] pairs, two to a table row. */
  protected loanRows(l: Row): [string, string, string?][][] {
    const p: Row | null = l['position'] ?? null;
    const f: [string, string, string?][] = [
      [this.i18n.t('g.status'), this.status(l['state'] || l['status']), 'ph-badge ' + this.tone(l['state'] || l['status'])],
      [this.i18n.t('g.member'), [l['member_name'], l['member_number']].filter(Boolean).join(' · ')],
      [this.i18n.t('g.l.asked'), this.tsh(this.n(l['amount_requested']))],
    ];
    if (l['amount_approved'] !== null && l['amount_approved'] !== undefined) f.push([this.i18n.t('g.l.approved'), this.tsh(this.n(l['amount_approved'])), 'ph-good']);
    if (l['ceiling'] !== null && l['ceiling'] !== undefined) f.push([this.i18n.t('g.l.ceiling'), this.tsh(this.n(l['ceiling']))]);
    if (p) {
      f.push([this.i18n.t('g.l.owed'), this.tsh(this.n(p['outstanding'])), 'ph-accent']);
      f.push([this.i18n.t('g.loans.arrears'), this.tsh(this.n(p['arrears'])), this.n(p['arrears']) > 0 ? 'ph-bad' : '']);
      if (p['next']) f.push([this.i18n.t('g.l.next'), `${this.day(p['next']['due_date'])} · ${this.tsh(this.n(p['next']['amount']))}`]);
    }
    f.push([this.i18n.t('g.l.purpose'), l['purpose'] || '—']);
    f.push([this.i18n.t('g.l.months'), String(l['term_months'] ?? '—')]);
    f.push([this.i18n.t('g.l.rate'), `${l['interest_rate']}% · ${l['interest_method'] ? this.i18n.t('g.l.method.' + l['interest_method']) : '—'}`]);
    f.push([this.i18n.t('g.l.repay'), this.i18n.t('g.repay.' + (l['repayment_every'] || 'monthly'))]);
    if (l['disbursed_on']) f.push([this.i18n.t('g.l.paid.out'), this.day(l['disbursed_on'])]);
    const rec = this.recommendation(l);
    if (rec) f.push([this.i18n.t('g.l.recommendation'), rec]);
    if (l['reject_reason']) f.push([this.i18n.t('g.reason'), l['reject_reason'], 'ph-bad']);
    const rows: [string, string, string?][][] = [];
    for (let i = 0; i < f.length; i += 2) rows.push(f.slice(i, i + 2));
    return rows;
  }

  /** Where an instalment stands: paid, overdue or due; before the payout every one is still to come. */
  protected instState(i: Row, running: boolean): string {
    if (!running) return 'upcoming';
    return i['state'] === 'paid' ? 'paid' : i['state'] === 'overdue' ? 'overdue' : 'due';
  }

  protected sum(rows: Row[], key: string): number {
    return rows.reduce((t, r) => t + this.n(r[key]), 0);
  }

  /** What is left over all instalments (before the payout, all of it). */
  protected sumLeft(rows: Row[]): number {
    return rows.reduce((t, r) => t + (r['left'] !== undefined ? this.n(r['left']) : this.n(r['principal_due']) + this.n(r['interest_due'])), 0);
  }

  protected paidCount(rows: Row[]): number {
    return rows.filter((r) => r['state'] === 'paid').length;
  }

  protected recommendation(l: Row): string {
    const r = l['recommendation'];
    if (!r) return '';
    if (typeof r === 'string') return r;
    return [r['amount'] !== undefined ? this.tsh(Number(r['amount'])) : '', r['note'] ?? '', r['by_name'] ?? ''].filter((x) => !!x).join(' · ');
  }

  protected async open(id: number): Promise<void> {
    try {
      this.loan.set((await this.api.get(`/loans/${id}`))['loan'] ?? null);
    } catch (e) {
      this.error.set(this.failed(e));
    }
  }

  private async refresh(l: Row): Promise<void> {
    await Promise.all([this.open(Number(l['id'])), this.load(this.page()), this.ctx.reload()]);
  }

  protected recommend(l: Row): void {
    this.rAmount = String(l['amount_requested'] ?? '');
    this.rNote = '';
    this.recommending.set(l);
  }

  protected async saveRecommendation(): Promise<void> {
    const l = this.recommending();
    if (!l) return;
    const amount = this.amount(this.rAmount);
    if (amount < 1) return this.stop(this.i18n.t('g.need.amount'));
    if (this.rNote.trim().length < 3) return this.stop(this.i18n.t('g.need.reason'));
    if (await this.act(() => this.api.post(`/loans/${l['id']}/recommend`, { amount, note: this.rNote.trim() }), this.i18n.t('g.saved'))) {
      this.recommending.set(null);
      await this.refresh(l);
    }
  }

  protected async approve(l: Row): Promise<void> {
    if (!(await this.sure(this.i18n.t('g.approve'), `${l['member_name']} · ${this.tsh(l['amount_approved'] ?? l['amount_requested'])}`, this.i18n.t('g.approve')))) return;
    if (await this.act(() => this.api.post(`/loans/${l['id']}/approve`), this.i18n.t('g.saved'))) await this.refresh(l);
  }

  protected async reject(l: Row): Promise<void> {
    const why = await this.reason(this.i18n.t('g.turn.down'), this.i18n.t('g.l.reject.why'), this.i18n.t('g.turn.down'));
    if (why === null) return;
    if (await this.act(() => this.api.post(`/loans/${l['id']}/reject`, { reason: why }), this.i18n.t('g.saved'))) await this.refresh(l);
  }

  protected async disburse(): Promise<void> {
    const l = this.payOut();
    if (!l) return;
    const body: Row = { method: this.payMethod, ...(this.payRef.trim() ? { external_ref: this.payRef.trim() } : {}) };
    if (await this.act(() => this.api.post(`/loans/${l['id']}/disburse`, body), this.i18n.t('g.l.paid.waits'))) {
      this.payOut.set(null);
      this.payRef = '';
      await this.refresh(l);
    }
  }

  protected openApply(): void {
    this.borrower.set(null);
    this.guarantors.set([]);
    this.aAmount = '';
    this.aPurpose = '';
    this.aMonths = 6;
    this.applyOpen.set(true);
  }

  protected addGuarantor(m: PickedMember | null): void {
    if (!m || this.guarantors().some((g) => g.id === m.id) || this.borrower()?.id === m.id) return;
    this.guarantors.set([...this.guarantors(), m]);
  }

  protected dropGuarantor(id: number): void {
    this.guarantors.set(this.guarantors().filter((g) => g.id !== id));
  }

  protected async apply(): Promise<void> {
    const b = this.borrower();
    const amount = this.amount(this.aAmount);
    if (!b) return this.stop(this.i18n.t('g.need.member'));
    if (amount < 1000) return this.stop(this.i18n.t('g.need.amount'));
    if (this.aPurpose.trim().length < 3) return this.stop(this.i18n.t('g.need.purpose'));
    const body: Row = { member_id: b.id, amount, purpose: this.aPurpose.trim(), term_months: Number(this.aMonths) || 1, guarantor_ids: this.guarantors().map((g) => g.id) };
    if (await this.act(() => this.api.post('/loans', body), this.i18n.t('g.l.sent'))) {
      this.applyOpen.set(false);
      await this.load(1);
    }
  }
}

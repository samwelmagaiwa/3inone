import { Component, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { Row } from '../../core/groups/groups-api.service';
import { GBase } from './g-base';
import { MemberPick, PickedMember } from './member-pick';

/**
 * Reports: the group in numbers for a period (members, money in and out by kind, contributions, loans now, meetings held), one member's
 * statement with every payment and the balance after it, and the exports (the member register and the period's verified payments, as
 * CSV files a spreadsheet opens).
 */
@Component({
  selector: 'app-g-reports',
  imports: [FormsModule, MemberPick],
  template: `
    <div class="ad ph-page" data-testid="g-reports">
      <!-- the toolbar and the figures stay in place while the tables scroll under them -->
      <div class="g-pin" data-testid="g-r-pin">
        <div class="g-toolbar">
          <div class="ph-chips g-seg">
            @if (can('view_finance')) {
              <button type="button" class="pill-tab" [class.is-active]="tab() === 'summary'" (click)="tab.set('summary')" data-testid="g-r-tab-summary">{{ i18n.t('g.r.tab.summary') }}</button>
            }
            <button type="button" class="pill-tab" [class.is-active]="tab() === 'statement'" (click)="tab.set('statement')" data-testid="g-r-tab-statement">{{ i18n.t('g.r.statement') }}</button>
          </div>
          @if (tab() === 'summary') {
            <input class="g-select" type="date" [(ngModel)]="from" name="rf" [attr.aria-label]="i18n.t('ad.from')" [title]="i18n.t('ad.from')" />
            <input class="g-select" type="date" [(ngModel)]="to" name="rt" [attr.aria-label]="i18n.t('ad.to')" [title]="i18n.t('ad.to')" />
            <button type="button" class="btn-outline ph-btn" (click)="load()" data-testid="g-r-show">{{ i18n.t('ad.apply') }}</button>
          } @else {
            <div style="flex: 1; min-width: 240px"><app-g-member-pick [value]="who()" (picked$)="pick($event)" status="" /></div>
          }
          <span style="flex: 1"></span>
          @if (can('view_finance')) { <button type="button" class="btn-primary is-info ph-btn" (click)="exportPayments()" data-testid="g-r-csv-pay">{{ i18n.t('g.r.csv.payments') }}</button> }
          @if (can('view_members')) { <button type="button" class="btn-primary is-info ph-btn" (click)="exportMembers()" data-testid="g-r-csv-members">{{ i18n.t('g.r.csv.members') }}</button> }
        </div>

        @if (tab() === 'summary' && r(); as r) {
          <div class="ph-tiles g-tiles-row" data-testid="g-r-tiles">
            <div class="ph-tile g-t-teal"><span class="ph-muted">{{ i18n.t('g.r.joined') }}</span><b>{{ r['members']?.['joined'] ?? 0 }}</b></div>
            <div class="ph-tile g-t-gray"><span class="ph-muted">{{ i18n.t('g.r.meetings') }}</span><b>{{ r['meetings_held'] ?? 0 }}</b></div>
            <div class="ph-tile g-t-blue"><span class="ph-muted">{{ i18n.t('g.r.expected') }}</span><b>{{ tsh(r['contributions']?.['expected'] ?? 0) }}</b></div>
            <div class="ph-tile g-t-green"><span class="ph-muted">{{ i18n.t('g.r.collected') }}</span><b class="ph-good">{{ tsh(r['contributions']?.['collected'] ?? 0) }}</b></div>
            <div class="ph-tile g-t-red"><span class="ph-muted">{{ i18n.t('g.overdue.amount') }}</span><b class="ph-bad">{{ tsh(r['contributions']?.['overdue_now'] ?? 0) }}</b></div>
          </div>
        }
        @if (tab() === 'statement' && statement(); as s) {
          <div class="ph-tiles g-tiles-row" data-testid="g-r-st-tiles">
            <div class="ph-tile g-t-teal"><span class="ph-muted">{{ i18n.t('g.r.account') }}</span><b class="ph-accent">{{ tsh(s['account'] ?? 0) }}</b></div>
            @for (b of keys(s['balances']); track b; let i = $index) { <div class="ph-tile" [class]="tileColour(i)"><span class="ph-muted">{{ cat(b) }}</span><b>{{ tsh(s['balances'][b]) }}</b></div> }
            <div class="ph-tile g-t-red"><span class="ph-muted">{{ i18n.t('g.r.owes') }}</span><b class="ph-bad">{{ tsh(s['owing_total'] ?? 0) }}</b></div>
          </div>
        }
      </div>

      @if (error()) { <section class="ph-card"><p>{{ error() }}</p></section> }

      @if (tab() === 'summary' && r(); as r) {
        <!-- money in and out by kind -->
        <div class="table-scroll-container fit-page" data-testid="g-r-money">
          <table class="grid-table g-grid">
            <thead><tr><th class="no-col">#</th><th>{{ i18n.t('g.r.money') }}</th><th class="text-right">{{ i18n.t('g.in') }}</th><th class="text-right">{{ i18n.t('g.out') }}</th><th class="text-right">{{ i18n.t('g.r.net') }}</th></tr></thead>
            <tbody>
              @for (k of keys(r['money']); track k) {
                @let inn = n(r['money'][k]['in']);
                @let out = n(r['money'][k]['out']);
                <tr>
                  <td class="no-col">{{ $index + 1 }}</td>
                  <td class="font-bold">{{ cat(k) }}</td>
                  <td class="text-right ph-good">{{ inn ? tsh(inn) : '—' }}</td>
                  <td class="text-right ph-bad">{{ out ? tsh(out) : '—' }}</td>
                  <td class="text-right font-bold" [class.ph-bad]="inn - out < 0">{{ tsh(inn - out) }}</td>
                </tr>
              } @empty {
                <tr><td colspan="5" class="ph-muted">{{ i18n.t('g.none') }}</td></tr>
              }
            </tbody>
            @if (keys(r['money']).length) {
              <tfoot><tr><td></td><td>{{ i18n.t('g.total') }}</td><td class="text-right">{{ tsh(moneyTotal(r, 'in')) }}</td><td class="text-right">{{ tsh(moneyTotal(r, 'out')) }}</td><td class="text-right">{{ tsh(moneyTotal(r, 'in') - moneyTotal(r, 'out')) }}</td></tr></tfoot>
            }
          </table>
        </div>

        <!-- members by status, and loans now: two tables side by side -->
        <div class="g-r-two">
          <div class="table-scroll-container fit-page" data-testid="g-r-members">
            <table class="grid-table g-grid">
              <thead><tr><th class="no-col">#</th><th>{{ i18n.t('g.r.members') }}</th><th class="text-right">{{ i18n.t('g.r.how.many') }}</th></tr></thead>
              <tbody>
                @for (k of keys(r['members']?.['by_status']); track k) {
                  <tr><td class="no-col">{{ $index + 1 }}</td><td class="font-bold">{{ status(k) }}</td><td class="text-right">{{ r['members']['by_status'][k] }}</td></tr>
                } @empty {
                  <tr><td colspan="3" class="ph-muted">{{ i18n.t('g.none') }}</td></tr>
                }
              </tbody>
            </table>
          </div>
          <div class="table-scroll-container fit-page" data-testid="g-r-loans">
            <table class="grid-table g-grid">
              <thead><tr><th class="no-col">#</th><th>{{ i18n.t('g.loans.now') }}</th><th class="text-right">{{ i18n.t('g.r.value') }}</th></tr></thead>
              <tbody>
                @for (k of keys(r['loans_now']); track k) {
                  <tr><td class="no-col">{{ $index + 1 }}</td><td class="font-bold">{{ i18n.t('g.r.loan.' + k) }}</td>
                    <td class="text-right">{{ k === 'running' || k === 'overdue' || k === 'count' ? r['loans_now'][k] : tsh(r['loans_now'][k]) }}</td></tr>
                } @empty {
                  <tr><td colspan="3" class="ph-muted">{{ i18n.t('g.none') }}</td></tr>
                }
              </tbody>
            </table>
          </div>
        </div>
      }

      @if (tab() === 'statement') {
        <div class="table-scroll-container fit-page" data-testid="g-r-statement">
          <table class="grid-table g-grid" data-testid="g-r-lines">
            <thead>
              <tr>
                <th class="no-col">#</th>
                <th>{{ i18n.t('g.paid.on') }}</th>
                <th>{{ i18n.t('g.kind') }}</th>
                <th>{{ i18n.t('g.p.for') }}</th>
                <th>{{ i18n.t('g.receipt') }}</th>
                <th class="text-right">{{ i18n.t('g.in') }}</th>
                <th class="text-right">{{ i18n.t('g.out') }}</th>
              </tr>
            </thead>
            <tbody>
              @if (statement(); as s) {
                @for (l of s['lines'] ?? []; track l['id']) {
                  <tr>
                    <td class="no-col">{{ $index + 1 }}</td>
                    <td>{{ day(l['paid_on'] || l['date']) }}</td>
                    <td>{{ cat(l['category']) }}</td>
                    <td class="g-long" [title]="l['obligation_label'] || '—'">{{ l['obligation_label'] || '—' }}</td>
                    <td>{{ l['receipt_number'] || l['reference'] }}</td>
                    <td class="text-right"><span class="ph-good">{{ l['direction'] === 'in' ? tsh(l['amount']) : '' }}</span></td>
                    <td class="text-right"><span class="ph-bad">{{ l['direction'] === 'out' ? tsh(l['amount']) : '' }}</span></td>
                  </tr>
                } @empty {
                  <tr><td colspan="7" class="ph-muted">{{ i18n.t('g.r.no.lines') }}</td></tr>
                }
              } @else {
                <tr><td colspan="7" class="ph-muted">{{ i18n.t('g.r.pick.member') }}</td></tr>
              }
            </tbody>
          </table>
        </div>
      }
    </div>
  `,
  styles: [`.g-r-two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
    @media (max-width: 900px) { .g-r-two { grid-template-columns: minmax(0, 1fr); } }`],
})
export class GReportsPage extends GBase implements OnInit {
  protected from = `${new Date().getFullYear()}-01-01`;
  protected to = this.today();
  protected readonly r = signal<Row | null>(null);
  protected readonly error = signal('');
  protected readonly who = signal<PickedMember | null>(null);
  protected readonly statement = signal<Row | null>(null);
  /** The summary of a period (for whoever sees the money), or one member's statement. */
  protected readonly tab = signal<'summary' | 'statement'>('summary');

  ngOnInit(): void {
    if (this.can('view_finance')) void this.load();
    else this.tab.set('statement');
  }

  /** The total of money in (or out) over every kind. */
  protected moneyTotal(r: Row, side: 'in' | 'out'): number {
    return this.keys(r['money']).reduce((t, k) => t + this.n(r['money'][k]?.[side]), 0);
  }

  /** The figure cards take turns of colour, as on My account. */
  protected tileColour(i: number): string {
    return ['ph-tile', ['g-t-blue', 'g-t-purple', 'g-t-yellow', 'g-t-green', 'g-t-gray', 'g-t-violet'][i % 6]].join(' ');
  }

  protected keys(o: unknown): string[] {
    return o && typeof o === 'object' ? Object.keys(o as Row) : [];
  }

  async load(): Promise<void> {
    if (!this.can('view_finance')) return;
    this.error.set('');
    try {
      this.r.set(await this.api.get('/reports/summary', { from: this.from, to: this.to }));
    } catch (e) {
      this.error.set(this.failed(e));
    }
  }

  protected async pick(m: PickedMember | null): Promise<void> {
    this.who.set(m);
    this.statement.set(null);
    if (!m) return;
    try {
      this.statement.set(await this.api.get(`/members/${m.id}/statement`));
    } catch (e) {
      this.error.set(this.failed(e));
    }
  }

  protected exportPayments(): Promise<boolean> {
    return this.act(() => this.api.download('/reports/transactions.csv', `payments-${this.from}-${this.to}.csv`, { from: this.from, to: this.to }));
  }

  protected exportMembers(): Promise<boolean> {
    return this.act(() => this.api.download('/reports/members.csv', `members-${this.today()}.csv`));
  }
}

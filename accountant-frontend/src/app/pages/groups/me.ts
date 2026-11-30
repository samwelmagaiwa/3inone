import { Component, OnInit, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { Row } from '../../core/groups/groups-api.service';
import { GBase } from './g-base';

/**
 * My account: the signed-in person's own membership, as the phone's Home shows it to a member: who they are in the group, what they
 * hold (savings, shares, fees paid), what they owe and by when, their payments (waiting, verified or turned down) and their loans.
 * Everyone with a member record has it; with ME on it is the whole menu, exactly what an ordinary member sees.
 */
type More = 'dividends' | 'welfare' | 'hires' | 'meetings' | 'notices' | 'votings' | 'projects';
type Tab = 'payments' | 'owing' | 'loans' | More;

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

@Component({
  selector: 'app-g-me',
  imports: [FormsModule],
  template: `
    <div class="ad ph-page" data-testid="g-me">
      <!-- the toolbar and the figures stay in place while the list scrolls under them -->
      <div class="g-pin" data-testid="g-me-pin">
      <div class="g-toolbar">
        <div class="ph-chips g-seg">
          <button type="button" class="pill-tab" [class.is-active]="tab() === 'payments'" (click)="tab.set('payments')" data-testid="g-me-tab-payments">{{ i18n.t('g.me.payments') }}</button>
          <button type="button" class="pill-tab" [class.is-active]="tab() === 'owing'" (click)="tab.set('owing')" data-testid="g-me-tab-owing">{{ i18n.t('g.me.owing') }}</button>
          <button type="button" class="pill-tab" [class.is-active]="tab() === 'loans'" (click)="tab.set('loans')" data-testid="g-me-tab-loans">{{ i18n.t('g.me.loans') }}</button>
          @for (x of moreTabs; track x) {
            <button type="button" class="pill-tab" [class.is-active]="tab() === x" (click)="openTab(x)" [attr.data-testid]="'g-me-tab-' + x">{{ i18n.t('g.me2.tab.' + x) }}</button>
          }
        </div>
        <input class="g-search" [ngModel]="find()" (ngModelChange)="find.set($event)" [placeholder]="i18n.t('g.find.ph')" [attr.aria-label]="i18n.t('g.search')" />
        <button type="button" class="btn-outline ph-btn" (click)="load()">{{ i18n.t('ad.apply') }}</button>
        <span class="g-count">{{ i18n.t('g.count', shownCount()) }}</span>
      </div>

      @if (member(); as m) {
        <div class="ph-tiles g-tiles-row" data-testid="g-me-tiles">
          <div class="ph-tile g-t-teal"><span class="ph-muted">{{ i18n.t('g.name') }}</span><b [title]="m['full_name']">{{ m['full_name'] }}</b></div>
          <div class="ph-tile g-t-gray"><span class="ph-muted">{{ i18n.t('g.number') }}</span><b>{{ m['member_number'] || m['application_ref'] || '—' }}</b></div>
          <div class="ph-tile g-t-green"><span class="ph-muted">{{ i18n.t('g.status') }}</span><b [class]="tone(m['status'])">{{ status(m['status']) }}</b></div>
          <div class="ph-tile g-t-teal" data-testid="g-me-account"><span class="ph-muted">{{ i18n.t('g.me.account') }}</span><b class="ph-accent">{{ tsh(account()) }}</b></div>
          <div class="ph-tile g-t-blue"><span class="ph-muted">{{ i18n.t('g.savings') }}</span><b>{{ tsh(n(balances()['savings'])) }}</b></div>
          <div class="ph-tile g-t-purple"><span class="ph-muted">{{ i18n.t('g.shares') }}</span><b>{{ tsh(n(balances()['shares'])) }}</b></div>
          <div class="ph-tile g-t-yellow"><span class="ph-muted">{{ i18n.t('g.cat.joining_fee') }}</span><b>{{ tsh(n(balances()['joining_fee'])) }}</b></div>
          <div class="ph-tile g-t-red"><span class="ph-muted">{{ i18n.t('g.me.owe') }}</span><b [class.ph-bad]="owedTotal() > 0">{{ tsh(owedTotal()) }}</b></div>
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
                      @else if (v['my']?.['voted']) { <span class="ph-good">{{ i18n.t('g.me2.voted') }}</span> }
                      @else if (v['my']?.['can_vote']) { <span class="ph-warn">{{ i18n.t('g.me2.not.voted') }}</span> }
                      @else { <span class="ph-muted">{{ i18n.t('g.me2.not.voted') }}</span> }
                    </td>
                  </tr>
                } @empty { <tr><td colspan="6" class="ph-muted">{{ i18n.t('g.me2.none') }}</td></tr> }
              </tbody>
            </table>
          </div>
          <p class="ph-muted" style="margin: 0">{{ i18n.t('g.me2.vote.phone') }}</p>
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
  `,
})
export class GMePage extends GBase implements OnInit {
  protected readonly tab = signal<Tab>('payments');
  /** What an ordinary member sees on the phone, besides their payments, what they owe and their loans. */
  protected readonly moreTabs: More[] = ['dividends', 'welfare', 'hires', 'meetings', 'notices', 'votings', 'projects'];
  private readonly lists = signal<Record<string, Row[]>>({});
  protected readonly String = String;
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
  protected readonly owedTotal = computed(() => this.owing().reduce((a, o) => a + this.n(o['remaining']), 0));

  ngOnInit(): void {
    void this.load();
  }

  protected shownCount(): number {
    switch (this.tab()) {
      case 'owing': return this.filtered(this.owing(), this.owingKeys).length;
      case 'loans': return this.filtered(this.loans(), this.loanKeys).length;
      case 'payments': return this.filtered(this.payments(), this.paymentKeys).length;
      default: return this.list(this.tab()).length;
    }
  }

  protected list(tab: string): Row[] {
    return this.lists()[tab] ?? [];
  }

  protected total(tab: string, key: string): number {
    return this.list(tab).reduce((t, r) => t + this.n(r[key]), 0);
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
      // Show reloads the open one of the other lists too
      const open = this.tab();
      if ((this.moreTabs as string[]).includes(open)) await this.loadList(open as More);
    } catch (e) {
      this.error.set(this.failed(e));
    }
  }
}

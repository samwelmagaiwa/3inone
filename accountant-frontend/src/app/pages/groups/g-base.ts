import { Directive, inject, signal } from '@angular/core';

import { dayLabel, eatDateTime, serverMessage, today, tsh } from '../../core/format';
import { GroupsApi, Row } from '../../core/groups/groups-api.service';
import { GroupsContext } from '../../core/groups/groups-context.service';
import { printSlip } from '../../core/groups/print';
import { I18nService } from '../../core/i18n.service';
import { ConfirmService } from '../../core/services/confirm.service';
import { PeriodMode, PeriodPick, periodOf } from '../../shared/components/period-picker/period-picker';
import { MenuItem } from '../../shared/components/row-menu/row-menu';
import { ToastService } from '../../core/services/toast.service';

/** The ways money moves, as the server knows them. */
export const G_METHODS = ['cash', 'mpesa', 'mkoba', 'mixx', 'airtel_money', 'halopesa', 'bank_transfer', 'other'];

/**
 * What every Groups (Vikundi) page shares: the calls, who the person is in the group, the two languages, the yes/no and reason popups,
 * and one way to run an action (busy while it runs, the server's own words when it is refused, a short "done" when it worked).
 */
@Directive()
export abstract class GBase {
  protected readonly api = inject(GroupsApi);
  protected readonly ctx = inject(GroupsContext);
  protected readonly i18n = inject(I18nService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);

  protected readonly tsh = tsh;
  protected readonly day = dayLabel;
  protected readonly when = eatDateTime;
  protected readonly today = today;
  protected readonly methods = G_METHODS;
  protected readonly busy = signal(false);

  /** What is typed in the page's search box (the toolbar). Lists the server cannot search are narrowed here, as one types. */
  protected readonly find = signal('');

  /** The rows whose [keys] hold what was typed (all of them when nothing was), and, given [dateKey], whose date is in the period chosen. */
  protected filtered(rows: Row[] | null | undefined, keys: string[], dateKey?: string | string[]): Row[] {
    const q = this.find().trim().toLowerCase();
    const list = dateKey ? this.dated(rows ?? [], dateKey) : rows ?? [];
    if (!q) return list;
    return list.filter((r) => keys.some((k) => String(r[k] ?? '').toLowerCase().includes(q)));
  }

  // ---- the page's date filter: all dates, or a day, week, month or year (the toolbar's app-g-dates)
  protected readonly dOn = signal(false);
  protected readonly dMode = signal<PeriodMode>('month');
  protected readonly dDate = signal(today());

  /** The rows whose date ([key], or the first of [keys] a row has) is in the period chosen; all of them for all dates. */
  protected dated(rows: Row[], key: string | string[]): Row[] {
    const range = this.dRange();
    if (!range) return rows;
    const keys = Array.isArray(key) ? key : [key];
    return rows.filter((r) => {
      const k = keys.find((x) => r[x]);
      const d = k ? String(r[k]).slice(0, 10) : '';
      return d !== '' && d >= range[0] && d <= range[1];
    });
  }

  /** The first and last day chosen, or null for all dates. */
  protected dRange(): [string, string] | null {
    return this.dOn() ? periodOf(this.dMode(), this.dDate()) : null;
  }

  /** A period picked (or null: all dates again); the list starts again at its first page. */
  protected onDates(p: PeriodPick | null): void {
    this.dOn.set(p !== null);
    if (p) {
      this.dMode.set(p.mode);
      this.dDate.set(p.date);
    }
    this.lpage.set(1);
    this.datesChanged();
  }

  /** A page whose list the server filters by date asks again here. */
  protected datesChanged(): void {
    // lists held on the screen are filtered as they are drawn
  }

  // ---- the page numbers of a list held on the screen (app-g-pager)
  protected readonly lpage = signal(1);
  protected readonly lsize = signal(10);

  /** The page shown of [rows] (never past its last page, e.g. after a search narrowed it). */
  protected curPage(rows: unknown[]): number {
    return Math.min(this.lpage(), Math.max(1, Math.ceil(rows.length / this.lsize())));
  }

  /** The rows of the page shown. */
  protected paged<T>(rows: T[]): T[] {
    const p = this.curPage(rows);
    return rows.slice((p - 1) * this.lsize(), p * this.lsize());
  }

  /** A row's menu as shown: when this person may do nothing with the row, one greyed line says so (the three dots are always there). */
  protected orNone(items: MenuItem[]): MenuItem[] {
    return items.length ? items : [{ id: 'none', label: this.i18n.t('g.no.actions'), disabled: true }];
  }

  /** A row's number in a paged list (page 1 starts at 1). */
  protected rowNo(i: number, page = 1, size = 50): number {
    return (page - 1) * size + i + 1;
  }

  /** A count or figure from the server, 0 when it is missing. */
  protected n(v: unknown, fallback = 0): number {
    const x = Number(v);
    return v === null || v === undefined || v === '' || !Number.isFinite(x) ? fallback : x;
  }

  /** A whole number of shillings from what was typed ("1,500,000" or "1500000"); 0 when it is not one. */
  protected amount(v: unknown): number {
    const n = Number(String(v ?? '').replace(/[,\s]/g, ''));
    return Number.isFinite(n) ? n : 0;
  }

  /** Runs [fn]; true when it worked. A refusal shows the server's words; [done] is shown when it worked. */
  protected async act(fn: () => Promise<unknown>, done?: string): Promise<boolean> {
    if (this.busy()) return false;
    this.busy.set(true);
    try {
      await fn();
      if (done) this.toast.success(done, this.i18n.t('g.ok'));
      return true;
    } catch (e) {
      this.toast.error(serverMessage(e) ?? this.i18n.t('pl.error'), this.i18n.t('g.refused'));
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  /** A short "done" note. */
  protected done(message: string): void {
    this.toast.success(message, this.i18n.t('g.ok'));
  }

  /** Something is missing in a form: say what, and do nothing else. */
  protected stop(message: string): void {
    this.toast.warning(message, this.i18n.t('g.check'));
  }

  /** The error of a page that could not load: the server's words, else the plain "could not load". */
  protected failed(e: unknown): string {
    return serverMessage(e) ?? this.i18n.t('pl.error');
  }

  /** A yes/no question before something is done. */
  protected sure(title: string, message: string, yes: string, danger = false): Promise<boolean> {
    return this.confirm.ask({ title, message, danger, confirmLabel: yes, cancelLabel: this.i18n.t('common.cancel') });
  }

  /** A question that needs a reason written; null when cancelled. */
  protected reason(title: string, message: string, yes: string, danger = true): Promise<string | null> {
    return this.confirm.askText({ title, message, danger, confirmLabel: yes, cancelLabel: this.i18n.t('common.cancel'), placeholder: this.i18n.t('g.reason.ph') });
  }

  protected can(...rights: string[]): boolean {
    return this.ctx.can(...rights);
  }

  /** May this person correct (change or delete) a record: the business owner always; a leader with correct_records, never for their own money. */
  protected mayCorrect(memberId?: unknown): boolean {
    if (this.ctx.isOwner()) return true;
    if (!this.can('correct_records')) return false;
    const mine = this.ctx.me()?.['member'] as Record<string, unknown> | null | undefined;
    return memberId == null || !mine || Number(mine['id']) !== Number(memberId);
  }

  /** The methods the group takes money by (chosen in Settings); every method until the group has chosen. */
  protected chosenMethods(): string[] {
    const chosen = ((this.ctx.me()?.['payment_methods'] as Row[] | undefined) ?? []).map((m) => String(m['method']));
    return chosen.length ? chosen : this.methods.filter((m) => m !== 'other');
  }

  /** A leader without the right to record payments presses Record: who records, how to be given the right, and where old totals go. */
  protected noRecordRight(): void {
    this.stop(this.i18n.t('g.p.no.right'));
  }

  // ---------------------------------------------------------------- receipts on paper
  /**
   * Print the receipt of a verified payment: who paid, what for, how, when, who checked it, and for a loan repayment what was due in
   * all, paid so far and the balance left (or "paid in full").
   */
  protected async printReceipt(txId: number): Promise<void> {
    let r: Row = {};
    if (!(await this.act(async () => (r = (await this.api.get(`/receipts/${txId}`))['receipt'] ?? {})))) return;
    const t: Row = r['transaction'] ?? {};
    const loan: Row | null = r['loan'] ?? null;
    const after: Row | null = r['after'] ?? null;
    const lines: [string, string][] = [
      [this.i18n.t('g.member'), [t['member_name'], t['member_number']].filter(Boolean).join(' · ') || t['payee'] || '—'],
      [this.i18n.t('g.r.kind'), this.cat(t['category'])],
      [this.i18n.t('g.r.for'), t['obligation_label'] || (loan ? `${this.i18n.t('g.r.loan')} ${loan['reference'] ?? ''}` : this.i18n.t('g.r.for.' + t['category']))],
      [this.i18n.t('g.amount'), this.tsh(this.n(t['amount']))],
      [this.i18n.t('g.method'), this.method(t['method']) + (t['external_ref'] ? ` · ${t['external_ref']}` : '')],
      [this.i18n.t('g.r.paid.on'), this.day(String(t['paid_on'] ?? '').slice(0, 10))],
      [this.i18n.t('g.r.verified.by'), [t['verified_by_name'], t['verified_at'] ? this.day(String(t['verified_at']).slice(0, 10)) : ''].filter(Boolean).join(' · ') || '—'],
    ];
    if (t['note']) lines.push([this.i18n.t('g.note'), String(t['note'])]);
    if (after?.['obligation']) {
      const o: Row = after['obligation'];
      lines.push([this.i18n.t('g.r.ob.due'), this.tsh(this.n(o['amount_due']))]);
      lines.push([this.i18n.t('g.r.ob.paid'), this.tsh(this.n(o['paid']))]);
      lines.push([this.i18n.t('g.r.ob.left'), this.n(o['left']) > 0 ? this.tsh(this.n(o['left'])) : this.i18n.t('g.r.cleared')]);
    }
    if (after && after['total_of_kind'] !== undefined) lines.push([this.i18n.t('g.r.after.' + after['category']), this.tsh(this.n(after['total_of_kind']))]);
    if (loan) {
      lines.push([this.i18n.t('g.r.loan'), `${loan['reference'] ?? '#' + loan['id']} · ${this.tsh(this.n(loan['amount']))}`]);
      lines.push([this.i18n.t('g.r.loan.due'), this.tsh(this.n(loan['total_due']))]);
      lines.push([this.i18n.t('g.r.loan.paid'), this.tsh(this.n(loan['paid']))]);
    }
    if (r['reversed']) lines.push([this.i18n.t('g.status'), this.i18n.t('g.r.reversed')]);
    this.openSlip({
      title: this.i18n.t('g.receipt'),
      number: t['receipt_number'],
      lines,
      highlight: loan ? (loan['cleared'] ? { label: this.i18n.t('g.r.loan.balance'), value: this.i18n.t('g.r.cleared'), good: true } : { label: this.i18n.t('g.r.loan.balance'), value: this.tsh(this.n(loan['balance'])), good: false }) : null,
      note: r['verify_url'] ? this.i18n.t('g.r.check', r['verify_url']) : null,
    }, r['group']);
  }

  /** Print the receipt of a loan paid off in full: the loan, every repayment with its receipt number, and the day it was cleared. */
  protected async printLoanCleared(loanId: number): Promise<void> {
    let r: Row = {};
    if (!(await this.act(async () => (r = (await this.api.get(`/loans/${loanId}/cleared-receipt`))['receipt'] ?? {})))) return;
    const l: Row = r['loan'] ?? {};
    this.openSlip({
      title: this.i18n.t('g.r.cleared.title'),
      number: l['reference'],
      lines: [
        [this.i18n.t('g.member'), [l['member_name'], l['member_number']].filter(Boolean).join(' · ')],
        [this.i18n.t('g.r.loan'), this.tsh(this.n(l['amount']))],
        [this.i18n.t('g.l.interest'), this.tsh(this.n(l['interest']))],
        [this.i18n.t('g.r.loan.due'), this.tsh(this.n(l['total']))],
        [this.i18n.t('g.r.loan.paid'), this.tsh(this.n(l['paid']))],
        [this.i18n.t('g.l.paid.out'), l['disbursed_on'] ? this.day(String(l['disbursed_on']).slice(0, 10)) : '—'],
        [this.i18n.t('g.r.cleared.on'), l['cleared_on'] ? this.day(String(l['cleared_on'])) : '—'],
      ],
      highlight: { label: this.i18n.t('g.r.loan.balance'), value: this.i18n.t('g.r.cleared'), good: true },
      table: {
        head: [this.i18n.t('g.receipt'), this.i18n.t('g.r.paid.on'), this.i18n.t('g.method'), this.i18n.t('g.amount')],
        rows: ((r['payments'] as Row[] | undefined) ?? []).map((p) => [p['receipt_number'] ?? '—', this.day(String(p['paid_on'] ?? '')), this.method(p['method']), this.tsh(this.n(p['amount']))]),
      },
    }, r['group']);
  }

  private openSlip(s: { title: string; number?: string | null; lines: [string, string][]; highlight?: { label: string; value: string; good: boolean } | null; table?: { head: string[]; rows: string[][] } | null; note?: string | null }, group: unknown): void {
    const ok = printSlip({ ...s, group: String(group ?? this.ctx.me()?.['group']?.['name'] ?? ''), logo: this.ctx.logoUrl(), printLabel: this.i18n.t('receipt.print') });
    if (!ok) this.stop(this.i18n.t('g.r.popup'));
  }

  // ---------------------------------------------------------------- words for the server's values
  protected cat(c: string): string {
    return this.i18n.t('g.cat.' + c);
  }

  protected method(m: string): string {
    return this.i18n.t('g.method.' + m);
  }

  protected office(o: string | null | undefined): string {
    return o ? this.i18n.t('g.office.' + o) : this.i18n.t('g.office.none');
  }

  /** A status word of any kind of record (pending, verified, approved, active, ...). */
  protected status(s: string | null | undefined): string {
    return s ? this.i18n.t('g.st.' + s) : '';
  }

  /** The colour of a status: green done, amber waiting, red refused or overdue. */
  protected tone(s: string | null | undefined): string {
    switch (s) {
      case 'verified': case 'active': case 'approved': case 'paid': case 'completed': case 'closed': case 'done': case 'published': case 'sent': case 'returned':
        return 'ph-good';
      case 'rejected': case 'declined': case 'cancelled': case 'overdue': case 'suspended': case 'exited': case 'deceased': case 'reversed': case 'failed':
        return 'ph-bad';
      default:
        return 'ph-warn';
    }
  }
}

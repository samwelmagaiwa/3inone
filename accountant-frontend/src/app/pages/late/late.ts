import { HttpClient } from '@angular/common/http';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/auth.service';
import { dayLabel, dayOf, parseAmount, serverMessage, tsh } from '../../core/format';
import { I18nService } from '../../core/i18n.service';
import { ModalDialogComponent } from '../../shared/components/modal-dialog/modal-dialog';
import { PeriodMode, PeriodPick, PeriodPickerComponent, periodOf } from '../../shared/components/period-picker/period-picker';
import { MenuItem, RowMenuComponent } from '../../shared/components/row-menu/row-menu';
import { CHANNELS } from '../payroll/payroll';

const API = environment.apiUrl;

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const rows = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map(obj) : []);

export interface LateStaffRow {
  staffId: string;
  name: string;
  services: number;
  earned: number;
  paid: number;
  balance: number;
}

export interface LateView {
  collected: number;
  count: number;
  paid: number;
  balance: number;
  services: { name: string; count: number; amount: number }[];
  marked: { name: string; price: number }[];
  staff: LateStaffRow[];
  /** Every line received in the period, newest first. */
  entries: LateReceived[];
}

export interface LateReceived {
  id: number;
  at: string;
  client: string;
  service: string;
  quantity: number;
  staff: string;
  staffId: string;
  amount: number;
  method: string;
}

export interface LateOne {
  staffId: string;
  name: string;
  earned: number;
  paid: number;
  balance: number;
  entries: { id: number; at: string; service: string; quantity: number; amount: number; client: string; number: string }[];
  payments: { id: number; paidOn: string; amount: number; method: string; reference: string; note: string }[];
}

export function readLate(j: Record<string, unknown>): LateView {
  const t = obj(j['totals']);

  return {
    collected: num(t['collected']),
    count: num(t['count']),
    paid: num(t['paid']),
    balance: num(t['balance']),
    services: rows(j['services']).map((r) => ({ name: text(r['name']), count: num(r['count']), amount: num(r['amount']) })),
    marked: rows(j['marked']).map((r) => ({ name: text(r['name']), price: num(r['price']) })),
    entries: rows(j['entries']).map((r) => ({
      id: num(r['id']),
      at: text(r['at']),
      client: text(r['client']),
      service: text(r['service']),
      quantity: num(r['quantity']),
      staff: text(r['staff']),
      staffId: text(r['staff_id']),
      amount: num(r['amount']),
      method: text(r['method']) || 'cash',
    })),
    staff: rows(j['staff']).map((r) => ({
      staffId: text(r['staff_id']),
      name: text(r['name']),
      services: num(r['services']),
      earned: num(r['earned']),
      paid: num(r['paid']),
      balance: num(r['balance']),
    })),
  };
}

export function readLateOne(j: Record<string, unknown>): LateOne {
  return {
    staffId: text(j['staff_id']),
    name: text(j['name']),
    earned: num(j['earned']),
    paid: num(j['paid']),
    balance: num(j['balance']),
    entries: rows(j['entries']).map((r) => ({
      id: num(r['id']),
      at: text(r['at']),
      service: text(r['service']),
      quantity: num(r['quantity']),
      amount: num(r['amount']),
      client: text(r['client']),
      number: text(r['number']),
    })),
    payments: rows(j['payments']).map((r) => ({
      id: num(r['id']),
      paidOn: text(r['paid_on']),
      amount: num(r['amount']),
      method: text(r['method']) || 'cash',
      reference: text(r['reference']),
      note: text(r['note']),
    })),
  };
}

/**
 * Late in/out: the Late in/out services (kept out of the business at the till) per staff member, and what is paid to them out of it.
 * Never an expense of the business.
 */
@Component({
  selector: 'app-late',
  imports: [FormsModule, ModalDialogComponent, RowMenuComponent, PeriodPickerComponent],
  styles: [
    `
      .li-page { align-content: start; gap: 4px; }
      .li-page .g-pin { padding-bottom: 6px; }
      /* each service its own colour, none the same as the totals' */
      .li-c0 { --g-t: #6c5ce7; --g-tl: #b3a8ff; }
      .li-c1 { --g-t: #f5b82e; --g-tl: #ffe08a; }
      .li-c2 { --g-t: #ec4899; --g-tl: #f9a8d4; }
      .li-c3 { --g-t: #f97316; --g-tl: #fdba74; }
      .li-c4 { --g-t: #06b6d4; --g-tl: #a5f3fc; }
      .li-c5 { --g-t: #a3e635; --g-tl: #d9f99d; }
      .li-wide { grid-column: 1 / -1; }
      .li-ask { display: grid; gap: 0; border: 1px solid var(--g-line, rgba(148,163,184,.25)); border-radius: 12px; overflow: hidden; }
      .li-ask-row { display: flex; justify-content: space-between; gap: 12px; padding: 9px 14px; border-bottom: 1px solid var(--g-line, rgba(148,163,184,.18)); }
      .li-ask-row:last-child { border-bottom: 0; }
      .li-ask-sum { background: rgba(239,68,68,.10); }
      .li-ask-sum b { color: #f87171; font-size: 16px; }
      .li-reason { width: 100%; margin-top: 4px; resize: vertical; min-height: 64px; }
      .li-warn { margin: 0; padding: 8px 12px; border-left: 3px solid #f59e0b; border-radius: 6px; background: rgba(245,158,11,.10); font-size: 13px; }
      h3.li-title { margin: 0 0 6px; font-size: 16px; font-weight: 900; }
      .li-range { margin-left: 8px; align-self: center; }
      /* the staff window: the three tiles stay put; the services and the payments each scroll on their own */
      .li-view { display: flex; flex-direction: column; height: min(66vh, 680px); overflow: hidden; }
      .li-fixed { flex: 0 0 auto; }
      /* the staff table: the header stays where it is, only the rows scroll (the box scrolls itself, so the sticky header has something to stick to) */
      .li-tbl.table-scroll-container.fit-page:has(> .g-grid) { overflow-y: auto !important; max-height: 68vh !important; }
      .li-tbl .grid-table thead th { position: sticky; top: 0 !important; z-index: 20; }
      .li-scroll { flex: 1 1 0; min-height: 90px; overflow: auto; border-radius: 12px; }
      .li-scroll thead th { position: sticky; top: 0; z-index: 2; }
    `,
  ],
  template: `
    <div class="ad ph-page li-page" data-testid="late-page">
      <div class="g-pin">
        <div class="g-toolbar">
          <app-period-picker [mode]="ppMode()" [date]="ppDate()" (picked)="onPick($event)" />
          <span class="ph-muted li-range" data-testid="li-range">{{ rangeLabel() }}</span>
        </div>
        @if (report(); as r) {
          <div class="ph-tiles g-tiles-row" data-testid="li-tiles">
            <div class="ph-tile g-t-blue"><span class="ph-muted">{{ i18n.t('li.collected') }}</span><b data-testid="li-collected">{{ tsh(r.collected) }}</b></div>
            <div class="ph-tile g-t-gray"><span class="ph-muted">{{ i18n.t('li.count') }}</span><b>{{ r.count }}</b></div>
            <div class="ph-tile g-t-green"><span class="ph-muted">{{ i18n.t('li.paid') }}</span><b class="ph-good" data-testid="li-paid">{{ tsh(r.paid) }}</b></div>
            <div class="ph-tile" [class.g-t-red]="r.balance > 0" [class.g-t-teal]="r.balance <= 0"><span class="ph-muted">{{ i18n.t('li.pool') }}</span><b [class.ph-bad]="r.balance > 0" data-testid="li-balance">{{ tsh(r.balance) }}</b></div>
            <!-- each Late in/out service, in the same row -->
            @for (s of serviceTiles(r); track s.name) {
              <div class="ph-tile" [class]="'ph-tile li-c' + ($index % 6)" data-testid="li-service-tile"><span class="ph-muted">{{ s.name }} · {{ s.count }}</span><b>{{ tsh(s.amount) }}</b></div>
            } @empty {
              <div class="ph-tile g-t-gray"><span class="ph-muted">{{ i18n.t('li.no.marked') }}</span><b>—</b></div>
            }
          </div>
        }
      </div>

      @if (error() && !report()) {
        <section class="ph-card li-wide"><p data-testid="li-error">{{ error() }}</p><button type="button" class="btn-outline ph-btn" (click)="load()">{{ i18n.t('pl.retry') }}</button></section>
      } @else if (!report()) {
        <section class="ph-card li-wide"><p class="ph-muted">{{ i18n.t('pl.loading') }}</p></section>
      } @else {
        @let r = report()!;
        @if (error()) { <p class="ph-bad li-wide">{{ error() }}</p> }
        <section class="li-wide">
          <div class="table-scroll-container fit-page li-tbl" data-testid="li-staff-box">
            <table class="grid-table g-grid" data-testid="li-staff">
              <thead><tr>
                <th class="no-col">#</th><th>{{ i18n.t('g.date') }}</th><th>{{ i18n.t('g.name') }}</th>
                <th>{{ i18n.t('li.client') }}</th><th>{{ i18n.t('li.service') }}</th><th class="text-right">{{ i18n.t('pr.amount') }}</th>
                <th class="text-right">{{ i18n.t('li.col.services') }}</th>
                <th class="text-right">{{ i18n.t('li.col.earned') }}</th><th class="text-right">{{ i18n.t('li.paid') }}</th>
                <th class="text-right">{{ i18n.t('g.actions') }}</th>
              </tr></thead>
              <!-- a staff member's totals sit once (spanning their lines); each line received has its own columns: date, client, service, amount -->
              <tbody>
                @for (s of r.staff; track s.staffId) {
                  @let list = receivedBy(r, s.staffId);
                  @let first = list[0];
                  <tr [attr.data-testid]="'li-staff-' + s.staffId">
                    <td class="no-col" [attr.rowspan]="list.length || 1">{{ $index + 1 }}</td>
                    @if (first) { <td [attr.data-testid]="'li-recv-' + first.id">{{ when(first.at) }}</td> } @else { <td class="ph-muted">—</td> }
                    <td class="font-bold" [attr.rowspan]="list.length || 1">{{ s.name }}</td>
                    @if (first) {
                      <td class="font-bold">{{ first.client || '—' }}</td>
                      <td>{{ first.service }}@if (first.quantity > 1) { × {{ first.quantity }} }</td><td class="text-right"><b>{{ tsh(first.amount) }}</b></td>
                    } @else {
                      <td class="ph-muted">—</td><td class="ph-muted">—</td><td class="text-right ph-muted">—</td>
                    }
                    <td class="text-right" [attr.rowspan]="list.length || 1">{{ s.services || '—' }}</td>
                    <td class="text-right" [attr.rowspan]="list.length || 1">{{ tsh(s.earned) }}</td>
                    <td class="text-right" [attr.rowspan]="list.length || 1"><span class="ph-good">{{ tsh(s.paid) }}</span></td>
                    <td class="text-right" [attr.rowspan]="list.length || 1"><app-row-menu [items]="staffMenu(s)" [testid]="'li-menu-' + s.staffId" (picked)="staffPicked($event, s)" /></td>
                  </tr>
                  @for (e of list.slice(1); track e.id) {
                    <tr [attr.data-testid]="'li-recv-' + e.id">
                      <td>{{ when(e.at) }}</td><td class="font-bold">{{ e.client || '—' }}</td>
                      <td>{{ e.service }}@if (e.quantity > 1) { × {{ e.quantity }} }</td><td class="text-right"><b>{{ tsh(e.amount) }}</b></td>
                    </tr>
                  }
                } @empty {
                  <tr><td colspan="10" class="ph-muted">{{ i18n.t('pr.none') }}</td></tr>
                }
              </tbody>
              @if (r.staff.length) {
                <tfoot><tr>
                  <td class="no-col"></td><td></td><td class="font-bold">{{ i18n.t('st.total') }}</td><td></td><td></td><td></td>
                  <td class="text-right"><b>{{ r.count }}</b></td><td class="text-right"><b>{{ tsh(r.collected) }}</b></td>
                  <td class="text-right"><b>{{ tsh(r.paid) }}</b></td><td></td>
                </tr></tfoot>
              }
            </table>
          </div>
        </section>
      }
    </div>

    <!-- one staff member: what they did and what they were paid in the period -->
    <app-modal-dialog [show]="dialog() === 'view'" [eyebrow]="i18n.t('li.title')" [title]="one()?.name ?? who()?.name ?? ''" size="lg" (close)="dialog.set('')">
      <div slot="body" class="ph-page li-view" style="gap: 12px">
        @if (one(); as o) {
          <div class="ph-tiles g-tiles-row li-fixed">
            <div class="ph-tile g-t-blue"><span class="ph-muted">{{ i18n.t('li.col.earned') }}</span><b data-testid="li-one-earned">{{ tsh(o.earned) }}</b></div>
            <div class="ph-tile g-t-green"><span class="ph-muted">{{ i18n.t('li.paid') }}</span><b>{{ tsh(o.paid) }}</b></div>
            <div class="ph-tile" [class.g-t-red]="pool() > 0" [class.g-t-teal]="pool() <= 0"><span class="ph-muted">{{ i18n.t('li.pool') }}</span><b>{{ tsh(pool()) }}</b></div>
          </div>
          <h3 class="li-title li-fixed">{{ i18n.t('li.col.services') }}</h3>
          <div class="li-scroll" data-testid="li-entries-box">
            <table class="grid-table g-grid" data-testid="li-entries">
              <thead><tr><th class="no-col">#</th><th>{{ i18n.t('g.date') }}</th><th>{{ i18n.t('li.service') }}</th><th>{{ i18n.t('li.client') }}</th><th class="text-right">{{ i18n.t('pr.amount') }}</th>@if (mayPay()) {<th class="text-right">{{ i18n.t('g.actions') }}</th>}</tr></thead>
              <tbody>
                @for (e of o.entries; track e.id) {
                  <tr [attr.data-testid]="'li-entry-' + e.id">
                    <td class="no-col">{{ $index + 1 }}</td>
                    <td>{{ when(e.at) }}</td>
                    <td class="font-bold">{{ e.service }}@if (e.quantity > 1) { × {{ e.quantity }} }</td>
                    <td>{{ e.client || '—' }}</td>
                    <td class="text-right"><b>{{ tsh(e.amount) }}</b></td>
                    @if (mayPay()) { <td class="text-right"><app-row-menu [items]="entryMenu()" [testid]="'li-entry-menu-' + e.id" (picked)="cancelEntry(e)" /></td> }
                  </tr>
                } @empty {
                  <tr><td [attr.colspan]="mayPay() ? 6 : 5" class="ph-muted">{{ i18n.t('li.no.entries') }}</td></tr>
                }
              </tbody>
            </table>
          </div>
          <h3 class="li-title li-fixed">{{ i18n.t('pr.payments') }}</h3>
          <div class="li-scroll" data-testid="li-payments-box">
            <table class="grid-table g-grid" data-testid="li-payments">
              <thead><tr><th class="no-col">#</th><th>{{ i18n.t('g.date') }}</th><th>{{ i18n.t('pr.paid.by') }}</th><th>{{ i18n.t('g.note') }}</th><th class="text-right">{{ i18n.t('pr.amount') }}</th>@if (mayPay()) {<th class="text-right">{{ i18n.t('g.actions') }}</th>}</tr></thead>
              <tbody>
                @for (p of o.payments; track p.id) {
                  <tr [attr.data-testid]="'li-payment-' + p.id">
                    <td class="no-col">{{ $index + 1 }}</td>
                    <td>{{ dayLabel(p.paidOn) }}</td>
                    <td>{{ channel(p.method) }}@if (p.reference) { · {{ p.reference }} }</td>
                    <td class="g-long" [title]="p.note || '—'">{{ p.note || '—' }}</td>
                    <td class="text-right"><b>{{ tsh(p.amount) }}</b></td>
                    @if (mayPay()) { <td class="text-right"><app-row-menu [items]="removeMenu()" [testid]="'li-pay-menu-' + p.id" (picked)="removePayment(p)" /></td> }
                  </tr>
                } @empty {
                  <tr><td [attr.colspan]="mayPay() ? 6 : 5" class="ph-muted">{{ i18n.t('pr.no.payments') }}</td></tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="ph-muted">{{ problem() || i18n.t('pl.loading') }}</p>
        }
      </div>
      <div slot="footer" class="flex gap-2 justify-end">
        <button type="button" class="modal-cancel-btn" (click)="dialog.set('')">{{ i18n.t('common.close') }}</button>
        @if (mayPay() && who(); as w) { <button type="button" class="btn-primary is-success" (click)="openPay(w)" data-testid="li-view-pay">{{ i18n.t('pr.pay') }}</button> }
      </div>
    </app-modal-dialog>

    <app-modal-dialog [show]="dialog() === 'pay'" [eyebrow]="i18n.t('li.pay.title')" [title]="who()?.name ?? ''" size="sm" (close)="dialog.set('')">
      <div slot="body" class="ph-page" style="gap: 12px">
        <p class="ph-muted">{{ i18n.t('li.pay.left', tsh(pool())) }}</p>
        <label class="ph-field">{{ i18n.t('pr.amount') }} *<input class="modal-input" inputmode="numeric" [ngModel]="fAmount()" (ngModelChange)="fAmount.set($event)" data-testid="li-amount" name="liAmount" /></label>
        <div>
          <p class="ph-field">{{ i18n.t('pr.paid.by') }}</p>
          <div class="ph-chips" style="margin-top: 4px">
            @for (c of channels; track c) { <button type="button" class="pill-tab" [class.is-active]="fMethod() === c" (click)="fMethod.set(c)" [attr.data-testid]="'li-method-' + c">{{ channel(c) }}</button> }
          </div>
        </div>
        @if (fMethod() !== 'cash') {
          <label class="ph-field">{{ i18n.t('g.ref') }} *<input class="modal-input" [ngModel]="fRef()" (ngModelChange)="fRef.set($event)" data-testid="li-ref" name="liRef" maxlength="60" /></label>
        }
        <label class="ph-field">{{ i18n.t('cb.note') }}<input class="modal-input" [ngModel]="fNote()" (ngModelChange)="fNote.set($event)" name="liNote" maxlength="160" /></label>
        <p class="ph-muted">{{ i18n.t('li.pay.hint') }}</p>
        @if (problem()) { <p class="ph-bad" data-testid="li-problem">{{ problem() }}</p> }
      </div>
      <div slot="footer" class="flex gap-2 justify-end">
        <button type="button" class="modal-cancel-btn" (click)="dialog.set('')">{{ i18n.t('common.cancel') }}</button>
        <button type="button" class="btn-primary is-success" [disabled]="busy()" (click)="savePay()" data-testid="li-save">{{ i18n.t('pr.save.payment') }}</button>
      </div>
    </app-modal-dialog>

    <!-- yes / no before a line is cancelled or a payment deleted (with the reason for a line) -->
    <app-modal-dialog [show]="ask() !== null" [eyebrow]="i18n.t('li.title')" [title]="ask()?.kind === 'cancel' ? i18n.t('li.cancel.title') : i18n.t('li.remove.title')" size="sm" variant="danger" (close)="ask.set(null)">
      <div slot="body" class="ph-page" style="gap: 12px">
        @if (ask(); as a) {
          <div class="li-ask" data-testid="li-ask">
            <div class="li-ask-row"><span class="ph-muted">{{ a.kind === 'cancel' ? i18n.t('li.service') : i18n.t('pr.paid.by') }}</span><b>{{ a.what }}</b></div>
            @if (a.client) { <div class="li-ask-row"><span class="ph-muted">{{ i18n.t('li.client') }}</span><b>{{ a.client }}</b></div> }
            <div class="li-ask-row"><span class="ph-muted">{{ i18n.t('g.date') }}</span><b>{{ a.at }}</b></div>
            <div class="li-ask-row li-ask-sum"><span class="ph-muted">{{ i18n.t('pr.amount') }}</span><b>{{ tsh(a.amount) }}</b></div>
          </div>
          @if (a.kind === 'cancel') {
            <label class="ph-field">{{ i18n.t('li.cancel.reason') }} *
              <textarea class="modal-input li-reason" rows="2" maxlength="160" [ngModel]="fReason()" (ngModelChange)="fReason.set($event)" [placeholder]="i18n.t('li.cancel.ph')" name="liReason" data-testid="li-reason"></textarea>
            </label>
          }
          <p class="li-warn">{{ a.kind === 'cancel' ? i18n.t('li.cancel.note') : i18n.t('li.remove.note') }}</p>
          @if (askProblem()) { <p class="ph-bad" data-testid="li-ask-problem">{{ askProblem() }}</p> }
        }
      </div>
      <div slot="footer" class="flex gap-2 justify-end">
        <button type="button" class="modal-cancel-btn" (click)="ask.set(null)">{{ i18n.t('li.keep') }}</button>
        <button type="button" class="btn-danger" [disabled]="busy()" (click)="confirmAsk()" data-testid="li-ask-go">{{ ask()?.kind === 'cancel' ? i18n.t('li.cancel.go') : i18n.t('li.remove.go') }}</button>
      </div>
    </app-modal-dialog>
  `,
})
export class LatePage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  protected readonly i18n = inject(I18nService);
  protected readonly tsh = tsh;
  protected readonly dayLabel = dayLabel;
  protected readonly channels = CHANNELS;

  protected readonly report = signal<LateView | null>(null);
  protected readonly error = signal('');
  private asked = 0;

  protected readonly dialog = signal<'' | 'view' | 'pay'>('');
  protected readonly who = signal<LateStaffRow | null>(null);
  protected readonly one = signal<LateOne | null>(null);
  protected readonly fAmount = signal('');
  protected readonly fMethod = signal('cash');
  protected readonly fRef = signal('');
  protected readonly fNote = signal('');
  protected readonly problem = signal('');
  protected readonly busy = signal(false);
  /** What the whole Late in/out account holds: any staff member can be paid out of it, whoever brought the money in. */
  protected readonly pool = computed(() => this.report()?.balance ?? 0);
  protected readonly ask = signal<{ kind: 'cancel' | 'remove'; id: number; what: string; client: string | null; at: string; amount: number } | null>(null);
  protected readonly fReason = signal('');
  protected readonly askProblem = signal('');

  // the one date field of every page: a day, a week, a month or a year around one date; never past today
  protected readonly ppMode = signal<PeriodMode>('month');
  protected readonly ppDate = signal(dayOf(new Date()));
  protected readonly range = computed<[string, string]>(() => {
    const today = dayOf(new Date());
    const [f, t] = periodOf(this.ppMode(), this.ppDate());
    return [f, t > today ? today : t];
  });
  protected readonly rangeLabel = computed(() => {
    const [a, b] = this.range();
    return a === b ? dayLabel(a) : `${dayLabel(a)} – ${dayLabel(b)}`;
  });

  ngOnInit(): void {
    void this.load();
  }

  /** Paying, taking a payment back and cancelling a line: the business admin (the settings right) and the accountant, who keeps the till (the daily cash). */
  protected mayPay(): boolean {
    return this.auth.can('inv_manage_settings') || this.auth.can('inv_view_cash');
  }

  protected onPick(p: PeriodPick): void {
    const today = dayOf(new Date());
    this.ppMode.set(p.mode);
    this.ppDate.set(p.date > today ? today : p.date);
    void this.load();
  }

  /** Every service marked Late in/out, with what it brought in the period (nothing yet: zero). */
  protected serviceTiles(r: LateView): { name: string; count: number; amount: number }[] {
    const done = new Map(r.services.map((s) => [s.name, s]));
    const all = r.marked.map((m) => done.get(m.name) ?? { name: m.name, count: 0, amount: 0 });
    for (const s of r.services) if (!r.marked.some((m) => m.name === s.name)) all.push(s);
    return all;
  }

  protected staffMenu(s: LateStaffRow): MenuItem[] {
    return [
      { id: 'view', label: this.i18n.t('li.view') },
      ...(this.mayPay() ? [{ id: 'pay', label: this.i18n.t('pr.pay'), primary: true, disabled: this.pool() <= 0 }] : []),
    ];
  }

  protected entryMenu(): MenuItem[] {
    return [{ id: 'cancel', label: this.i18n.t('li.cancel.entry'), danger: true }];
  }

  protected removeMenu(): MenuItem[] {
    return [{ id: 'remove', label: this.i18n.t('cb.remove'), danger: true }];
  }

  protected staffPicked(id: string, s: LateStaffRow): void {
    if (id === 'pay') this.openPay(s);
    else void this.openView(s);
  }

  protected channel(m: string): string {
    switch (m) {
      case 'cash': return this.i18n.t('pl.ch.cash');
      case 'mpesa': return 'M-Pesa';
      case 'mixx': return 'Mixx';
      case 'airtel_money': return 'Airtel Money';
      case 'halopesa': return 'HaloPesa';
      case 'bank_transfer': return this.i18n.t('pl.ch.bank');
      default: return m.replace(/_/g, ' ');
    }
  }

  /** "2026-12-03 18:40:00" (Tanzania) as the day and the time. */
  /** What a staff member brought in during the period (newest first): the lines shown in the wide space of their row. */
  protected receivedBy(r: LateView, staffId: string): LateReceived[] {
    return r.entries.filter((e) => e.staffId === staffId);
  }

  protected when(at: string): string {
    return at ? `${dayLabel(at.slice(0, 10))} ${at.slice(11, 16)}` : '—';
  }

  async load(): Promise<void> {
    const [from, to] = this.range();
    const ticket = ++this.asked;
    this.error.set('');
    try {
      const r = await firstValueFrom(this.http.get<{ data: Record<string, unknown> }>(`${API}/inventory/salon/late`, { params: { from, to } }));
      if (ticket !== this.asked) return;
      this.report.set(readLate(r.data ?? {}));
    } catch (e) {
      if (ticket !== this.asked) return;
      this.error.set(serverMessage(e) || this.i18n.t('pl.error'));
    }
  }

  protected async openView(s: LateStaffRow): Promise<void> {
    this.who.set(s);
    this.one.set(null);
    this.problem.set('');
    this.dialog.set('view');
    await this.loadOne(s.staffId);
  }

  private async loadOne(staffId: string): Promise<void> {
    const [from, to] = this.range();
    try {
      const r = await firstValueFrom(this.http.get<{ data: Record<string, unknown> }>(`${API}/inventory/salon/late/staff/${staffId}`, { params: { from, to } }));
      this.one.set(readLateOne(r.data ?? {}));
    } catch (e) {
      this.problem.set(serverMessage(e) || this.i18n.t('pl.error'));
    }
  }

  protected openPay(s: LateStaffRow): void {
    this.who.set(s);
    this.fAmount.set('');
    this.fMethod.set('cash');
    this.fRef.set('');
    this.fNote.set('');
    this.problem.set('');
    this.dialog.set('pay');
  }

  protected async savePay(): Promise<void> {
    const s = this.who();
    if (!s) return;
    const amount = parseAmount(this.fAmount());
    if (!(amount > 0)) return this.problem.set(this.i18n.t('pr.err.amount'));
    if (amount > this.pool() + 0.01) return this.problem.set(this.i18n.t('li.err.more', tsh(this.pool())));
    if (this.fMethod() !== 'cash' && !this.fRef().trim()) return this.problem.set(this.i18n.t('li.err.ref'));
    this.busy.set(true);
    try {
      await firstValueFrom(
        this.http.post(`${API}/inventory/salon/late/payments`, {
          staff_id: s.staffId,
          amount,
          paid_on: dayOf(new Date()),
          method: this.fMethod(),
          ...(this.fMethod() !== 'cash' ? { reference: this.fRef().trim() } : {}),
          ...(this.fNote().trim() ? { note: this.fNote().trim() } : {}),
        }),
      );
      this.dialog.set('');
      await this.load();
    } catch (e) {
      this.problem.set(serverMessage(e) || this.i18n.t('pl.error'));
    }
    this.busy.set(false);
  }

  protected removePayment(p: LateOne['payments'][number]): void {
    this.askProblem.set('');
    this.ask.set({ kind: 'remove', id: p.id, what: this.channel(p.method) + (p.reference ? ` · ${p.reference}` : ''), client: null, at: dayLabel(p.paidOn), amount: p.amount });
  }

  protected cancelEntry(e: LateOne['entries'][number]): void {
    this.fReason.set('');
    this.askProblem.set('');
    this.ask.set({ kind: 'cancel', id: e.id, what: e.service, client: e.client || null, at: this.when(e.at), amount: e.amount });
  }

  /** The yes of the popup: cancel the line (with its reason) or delete the payment, then read the page and the staff member again. */
  protected async confirmAsk(): Promise<void> {
    const a = this.ask();
    if (!a) return;
    const reason = this.fReason().trim();
    if (a.kind === 'cancel' && reason.length < 3) return this.askProblem.set(this.i18n.t('li.cancel.short'));
    this.busy.set(true);
    try {
      if (a.kind === 'cancel') await firstValueFrom(this.http.post(`${API}/inventory/salon/late/entries/${a.id}/cancel`, { reason }));
      else await firstValueFrom(this.http.delete(`${API}/inventory/salon/late/payments/${a.id}`));
      this.ask.set(null);
      await Promise.all([this.load(), this.who() ? this.loadOne(this.who()!.staffId) : Promise.resolve()]);
    } catch (err) {
      this.askProblem.set(serverMessage(err) || this.i18n.t('pl.error'));
    }
    this.busy.set(false);
  }
}

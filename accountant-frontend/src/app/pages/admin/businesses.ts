import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';

import { Row } from '../../core/admin/admin-api.service';
import { ModalDialogComponent } from '../../shared/components/modal-dialog/modal-dialog';
import { MenuItem, RowMenuComponent } from '../../shared/components/row-menu/row-menu';
import { GPager } from '../groups/g-pager';
import { SA_PLANS, SaBase } from './sa-base';

const TABS = ['all', 'expiring', 'expired', 'no_expiry'];
const TYPES = ['retail', 'wholesale', 'mixed', 'depot'];
const METHODS = ['cash', 'mobile_money', 'bank_transfer', 'cheque', 'other'];
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

type Mode = 'view' | 'plan' | 'pay' | 'history' | 'profile' | 'sms' | 'remove' | null;

/**
 * Businesses and plans (the phone's "Businesses & Plans"): every business with its owner, services, plan and paid-until date. From the
 * three dots of a row the owner of the platform opens its details, changes its plan or end date, records a payment (which moves the date on
 * and opens a held-back business again), reads its payments, edits its details, switches its texts off or on, or removes it.
 */
@Component({
  selector: 'app-sa-businesses',
  imports: [FormsModule, RowMenuComponent, ModalDialogComponent, GPager],
  template: `
    <div class="ad ph-page" data-testid="sa-businesses">
      <div class="g-toolbar">
        <div class="ph-chips g-seg">
          @for (t of tabs; track t) {
            <button type="button" class="pill-tab" [class.is-active]="tab() === t" (click)="pickTab(t)" [attr.data-testid]="'sa-biz-tab-' + t">{{ i18n.t('sa.biz.tab.' + t) }}@if (tabCount(t) !== null) { · {{ tabCount(t) }} }</button>
          }
        </div>
        <input class="g-search" [ngModel]="q()" (ngModelChange)="q.set($event)" (keyup.enter)="load(1)" [placeholder]="i18n.t('sa.biz.search')" [attr.aria-label]="i18n.t('g.search')" data-testid="sa-biz-search" />
        <select class="g-select" [ngModel]="planFilter()" (ngModelChange)="planFilter.set($event); load(1)" [attr.aria-label]="i18n.t('sa.plan')" data-testid="sa-biz-plan">
          <option value="">{{ i18n.t('sa.plan.all') }}</option>
          @for (p of plans; track p) { <option [value]="p">{{ i18n.t('sa.plan.' + p) }}</option> }
        </select>
        <button type="button" class="btn-outline ph-btn" (click)="load(1)">{{ i18n.t('ad.apply') }}</button>
        <span class="g-count">{{ i18n.t('g.count', total()) }}</span>
      </div>
      @if (error()) { <section class="ph-card"><p data-testid="sa-biz-error">{{ error() }}</p><button type="button" class="btn-outline ph-btn" (click)="load(page())">{{ i18n.t('pl.retry') }}</button></section> }

      <div class="table-scroll-container fit-page" data-testid="sa-biz-list">
        <table class="grid-table g-grid">
          <thead>
            <tr>
              <th class="no-col">#</th>
              <th>{{ i18n.t('sa.business') }}</th>
              <th>{{ i18n.t('sa.owner') }}</th>
              <th>{{ i18n.t('sa.services') }}</th>
              <th>{{ i18n.t('sa.plan') }}</th>
              <th>{{ i18n.t('sa.paid.until') }}</th>
              <th class="text-right">{{ i18n.t('sa.days.left.col') }}</th>
              <th class="text-right">{{ i18n.t('sa.people') }}</th>
              <th>{{ i18n.t('g.status') }}</th>
              <th class="text-right">{{ i18n.t('g.actions') }}</th>
            </tr>
          </thead>
          <tbody>
            @for (b of rows(); track b['id']) {
              <tr [attr.data-testid]="'sa-biz-' + b['id']">
                <td class="no-col">{{ rowNo($index, page(), size()) }}</td>
                <td class="font-bold g-long" [title]="b['name']">{{ b['name'] }}</td>
                <td class="g-long" [title]="b['owner']?.['email']">{{ b['owner']?.['name'] }} <span class="ph-muted">{{ b['owner']?.['phone_number'] }}</span></td>
                <td class="g-long" [title]="servicesText(b)">{{ servicesText(b) }}</td>
                <td>{{ i18n.t('sa.plan.' + plan(b)) }}</td>
                <td>{{ untilText(b) }}</td>
                <td class="text-right" [class.ph-bad]="left(b) !== null && left(b)! < 0">{{ left(b) === null ? '—' : left(b) }}</td>
                <td class="text-right">{{ b['staff_count'] ?? 0 }}</td>
                <td><span class="ph-badge" [class]="tone(b)">{{ i18n.t('sa.biz.st.' + status(b)) }}</span>@if (b['sms_sender']?.['paused']) { <span class="ph-badge ph-warn" [title]="i18n.t('sa.biz.sms.off')">{{ i18n.t('sa.biz.sms.off.short') }}</span> }</td>
                <td class="text-right"><app-row-menu [items]="menu()" [testid]="'sa-biz-menu-' + b['id']" (picked)="picked($event, b)" /></td>
              </tr>
            } @empty {
              <tr><td colspan="10" class="ph-muted" data-testid="sa-biz-empty">{{ i18n.t('sa.biz.none') }}</td></tr>
            }
          </tbody>
        </table>
      </div>
      <app-g-pager [total]="total()" [page]="page()" [size]="size()" testid="sa-biz-pager" (pageChange)="load($event)" (sizeChange)="size.set($event); load(1)" />
    </div>

    <app-modal-dialog [show]="mode() !== null" [eyebrow]="current()?.['name'] ?? ''" [title]="modeTitle()" [size]="mode() === 'history' || mode() === 'remove' || mode() === 'view' ? 'lg' : 'md'" (close)="mode.set(null)">
      <div slot="body" class="space-y-3" data-testid="sa-biz-modal">
        @switch (mode()) {
          @case ('view') {
            <div class="sa-two" data-testid="sa-biz-two">@for (line of details(); track line[0]) { <div class="sa-line"><span class="ph-muted">{{ line[0] }}</span><b>{{ line[1] || '—' }}</b></div> }</div>
          }
          @case ('plan') {
            <div>
              <label class="modal-label" for="bpPlan">{{ i18n.t('sa.plan') }}</label>
              <select id="bpPlan" name="bpPlan" class="modal-input" [ngModel]="fPlan()" (ngModelChange)="fPlan.set($event)" data-testid="sa-biz-f-plan">
                @for (p of plans; track p) { <option [value]="p">{{ i18n.t('sa.plan.' + p) }}</option> }
              </select>
            </div>
            <div>
              <label class="modal-label" for="bpUntil">{{ i18n.t('sa.valid.until') }}</label>
              <input id="bpUntil" name="bpUntil" type="date" class="modal-input" [ngModel]="fUntil()" (ngModelChange)="fUntil.set($event)" [disabled]="fNoExpiry()" data-testid="sa-biz-f-until" />
              <label class="flex items-center gap-2 text-sm font-bold mt-2"><input type="checkbox" [checked]="fNoExpiry()" (change)="fNoExpiry.set(!fNoExpiry())" data-testid="sa-biz-f-noexpiry" /> {{ i18n.t('sa.no.expiry') }}</label>
            </div>
          }
          @case ('pay') {
            <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div><label class="modal-label req" for="bpAmount">{{ i18n.t('sa.pay.amount') }}</label><input id="bpAmount" name="bpAmount" class="modal-input" inputmode="numeric" [ngModel]="fAmount()" (ngModelChange)="fAmount.set($event)" data-testid="sa-pay-amount" /></div>
              <div><label class="modal-label" for="bpMethod">{{ i18n.t('sa.pay.method') }}</label>
                <select id="bpMethod" name="bpMethod" class="modal-input" [ngModel]="fMethod()" (ngModelChange)="fMethod.set($event)" data-testid="sa-pay-method">@for (m of methods; track m) { <option [value]="m">{{ i18n.t('sa.pay.m.' + m) }}</option> }</select></div>
              <div><label class="modal-label" for="bpRef">{{ i18n.t('g.reference') }}</label><input id="bpRef" name="bpRef" class="modal-input" [ngModel]="fRef()" (ngModelChange)="fRef.set($event)" data-testid="sa-pay-ref" /></div>
              <div><label class="modal-label" for="bpPaid">{{ i18n.t('sa.pay.date') }}</label><input id="bpPaid" name="bpPaid" type="date" class="modal-input" [ngModel]="fPaid()" (ngModelChange)="fPaid.set($event)" data-testid="sa-pay-date" /></div>
              <div><label class="modal-label" for="bpPlan2">{{ i18n.t('sa.plan') }}</label>
                <select id="bpPlan2" name="bpPlan2" class="modal-input" [ngModel]="fPlan()" (ngModelChange)="fPlan.set($event)" data-testid="sa-pay-plan"><option value="">{{ i18n.t('sa.pay.plan.keep') }}</option>@for (p of plans; track p) { <option [value]="p">{{ i18n.t('sa.plan.' + p) }}</option> }</select></div>
              <div><label class="modal-label" for="bpMonths">{{ i18n.t('sa.pay.months') }}</label><input id="bpMonths" name="bpMonths" type="number" min="1" max="60" class="modal-input" [ngModel]="fMonths()" (ngModelChange)="fMonths.set($event)" data-testid="sa-pay-months" /></div>
              <div class="md:col-span-2"><label class="modal-label" for="bpUntil2">{{ i18n.t('sa.pay.until') }}</label><input id="bpUntil2" name="bpUntil2" type="date" class="modal-input" [ngModel]="fUntil()" (ngModelChange)="fUntil.set($event)" data-testid="sa-pay-until" />
                <p class="text-xs font-semibold text-slate-500 mt-1">{{ i18n.t('sa.pay.until.hint') }}</p></div>
              <div class="md:col-span-2"><label class="modal-label" for="bpNote">{{ i18n.t('g.note') }}</label><input id="bpNote" name="bpNote" class="modal-input" [ngModel]="fNote()" (ngModelChange)="fNote.set($event)" data-testid="sa-pay-note" /></div>
            </div>
          }
          @case ('history') {
            <div class="table-scroll-container" data-testid="sa-pay-history">
              <table class="grid-table g-grid">
                <thead><tr><th>{{ i18n.t('sa.pay.date') }}</th><th class="text-right">{{ i18n.t('sa.pay.amount') }}</th><th>{{ i18n.t('sa.pay.method') }}</th><th>{{ i18n.t('sa.plan') }}</th><th>{{ i18n.t('sa.pay.covers') }}</th><th>{{ i18n.t('g.reference') }}</th></tr></thead>
                <tbody>
                  @for (p of payments(); track p['id']) {
                    <tr><td>{{ day(text(p['paid_at']).slice(0, 10)) }}</td><td class="text-right">{{ text(p['currency']) }} {{ tsh(n(p['amount'])).replace('TSH ', '') }}</td><td>{{ i18n.t('sa.pay.m.' + p['method']) }}</td><td>{{ i18n.t('sa.plan.' + p['plan']) }}</td><td>{{ day(p['period_start_date']) }} – {{ day(p['period_end_date']) }}</td><td class="g-long">{{ p['reference'] || '—' }}</td></tr>
                  } @empty {
                    <tr><td colspan="6" class="ph-muted" data-testid="sa-pay-none">{{ i18n.t('sa.pay.none') }}</td></tr>
                  }
                </tbody>
              </table>
            </div>
          }
          @case ('profile') {
            <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div class="md:col-span-2"><label class="modal-label req" for="bfName">{{ i18n.t('sa.business') }}</label><input id="bfName" name="bfName" class="modal-input" [ngModel]="pName()" (ngModelChange)="pName.set($event)" data-testid="sa-prof-name" /></div>
              <div><label class="modal-label" for="bfPhone">{{ i18n.t('sa.phone') }}</label><input id="bfPhone" name="bfPhone" class="modal-input" inputmode="tel" [ngModel]="pPhone()" (ngModelChange)="pPhone.set($event)" data-testid="sa-prof-phone" /></div>
              <div><label class="modal-label" for="bfEmail">{{ i18n.t('sa.email') }}</label><input id="bfEmail" name="bfEmail" type="email" class="modal-input" [ngModel]="pEmail()" (ngModelChange)="pEmail.set($event)" data-testid="sa-prof-email" /></div>
              <div><label class="modal-label" for="bfTin">{{ i18n.t('sa.tin') }}</label><input id="bfTin" name="bfTin" class="modal-input" [ngModel]="pTin()" (ngModelChange)="pTin.set($event)" data-testid="sa-prof-tin" /></div>
              <div><label class="modal-label" for="bfType">{{ i18n.t('sa.kind') }}</label>
                <select id="bfType" name="bfType" class="modal-input" [ngModel]="pType()" (ngModelChange)="pType.set($event)" data-testid="sa-prof-type"><option value="">—</option>@for (t of types; track t) { <option [value]="t">{{ i18n.t('sa.kind.' + t) }}</option> }</select></div>
              <div class="md:col-span-2"><label class="modal-label" for="bfAddr">{{ i18n.t('sa.address') }}</label><input id="bfAddr" name="bfAddr" class="modal-input" [ngModel]="pAddress()" (ngModelChange)="pAddress.set($event)" data-testid="sa-prof-address" /></div>
            </div>
          }
          @case ('sms') {
            <p class="text-sm" data-testid="sa-sms-state">{{ i18n.t(smsOn() ? 'sa.sms.is.on' : 'sa.sms.is.off') }}@if (smsPausedBy()) { · {{ smsPausedBy() }} }</p>
            <div><label class="modal-label req" for="bsPass">{{ i18n.t('sa.my.password') }}</label><input id="bsPass" name="bsPass" type="password" autocomplete="current-password" class="modal-input" [ngModel]="password()" (ngModelChange)="password.set($event)" data-testid="sa-sms-password" /></div>
            @if (smsOn()) {
              <div><label class="modal-label req" for="bsWord">{{ i18n.t('sa.sms.type.word', smsWord()) }}</label><input id="bsWord" name="bsWord" class="modal-input" [ngModel]="word()" (ngModelChange)="word.set($event)" autocomplete="off" data-testid="sa-sms-word" /></div>
            }
          }
          @case ('remove') {
            <p class="form-error" role="alert">{{ i18n.t('sa.rm.warn') }}</p>
            <div class="sa-line"><span class="ph-muted">{{ i18n.t('sa.rm.people') }}</span><b data-testid="sa-rm-people">{{ removal()['users']?.length ?? 0 }}</b></div>
            <div class="sa-line"><span class="ph-muted">{{ i18n.t('sa.rm.rows') }}</span><b data-testid="sa-rm-rows">{{ removal()['total_rows'] ?? 0 }}</b></div>
            <div><label class="modal-label req" for="brCode">{{ i18n.t('sa.rm.type.code', removal()['confirm_word'] ?? '') }}</label><input id="brCode" name="brCode" class="modal-input" [ngModel]="word()" (ngModelChange)="word.set($event)" autocomplete="off" data-testid="sa-rm-code" /></div>
            <div><label class="modal-label req" for="brReason">{{ i18n.t('sa.reason') }}</label><input id="brReason" name="brReason" class="modal-input" [ngModel]="why()" (ngModelChange)="why.set($event)" data-testid="sa-rm-reason" /></div>
            <div><label class="modal-label req" for="brPass">{{ i18n.t('sa.my.password') }}</label><input id="brPass" name="brPass" type="password" autocomplete="current-password" class="modal-input" [ngModel]="password()" (ngModelChange)="password.set($event)" data-testid="sa-rm-password" /></div>
          }
        }
        @if (formError()) { <p class="form-error" role="alert" data-testid="sa-biz-form-error">{{ formError() }}</p> }
      </div>
      <div slot="footer" class="flex gap-2 justify-end">
        <button type="button" class="modal-cancel-btn" (click)="mode.set(null)">{{ i18n.t(mode() === 'view' || mode() === 'history' ? 'common.close' : 'common.cancel') }}</button>
        @if (mode() === 'plan') { <button type="button" class="btn-primary is-success" [disabled]="busy()" (click)="savePlan()" data-testid="sa-biz-save-plan">{{ i18n.t('common.save') }}</button> }
        @if (mode() === 'pay') { <button type="button" class="btn-primary is-success" [disabled]="busy()" (click)="savePayment()" data-testid="sa-pay-save">{{ i18n.t('sa.pay.record') }}</button> }
        @if (mode() === 'profile') { <button type="button" class="btn-primary is-success" [disabled]="busy()" (click)="saveProfile()" data-testid="sa-prof-save">{{ i18n.t('common.save') }}</button> }
        @if (mode() === 'sms') { <button type="button" class="btn-primary" [class.is-danger]="smsOn()" [disabled]="busy()" (click)="saveSms()" data-testid="sa-sms-save">{{ i18n.t(smsOn() ? 'sa.sms.switch.off' : 'sa.sms.switch.on') }}</button> }
        @if (mode() === 'remove') { <button type="button" class="btn-primary is-danger" [disabled]="busy()" (click)="remove()" data-testid="sa-rm-go">{{ i18n.t('sa.rm.go') }}</button> }
      </div>
    </app-modal-dialog>
  `,
  styles: [`.sa-line { display: flex; justify-content: space-between; gap: 16px; padding: 6px 0; border-bottom: 1px solid rgba(127, 127, 127, 0.2); } .sa-line b { text-align: right; word-break: break-word; } .sa-two { display: grid; grid-template-columns: minmax(110px, auto) minmax(0, 1fr) minmax(110px, auto) minmax(0, 1fr); column-gap: 18px; } .sa-two .sa-line { display: contents; } .sa-two .sa-line > * { padding: 8px 0; border-bottom: 1px solid rgba(127, 127, 127, 0.2); } .sa-two .sa-line b { text-align: left; } @media (max-width: 760px) { .sa-two { grid-template-columns: minmax(90px, auto) minmax(0, 1fr); } }`],
})
export class SaBusinessesPage extends SaBase implements OnInit {
  private readonly route = inject(ActivatedRoute);

  protected readonly tabs = TABS;
  protected readonly plans = SA_PLANS;
  protected readonly types = TYPES;
  protected readonly methods = METHODS;
  protected readonly text = text;

  protected readonly tab = signal('all');
  protected readonly q = signal('');
  protected readonly planFilter = signal('');
  protected readonly rows = signal<Row[]>([]);
  protected readonly counts = signal<Row>({});
  protected readonly page = signal(1);
  protected readonly size = signal(10);
  protected readonly total = signal(0);

  protected readonly mode = signal<Mode>(null);
  protected readonly current = signal<Row | null>(null);
  protected readonly formError = signal('');
  // plan / payment form
  protected readonly fPlan = signal('trial');
  protected readonly fUntil = signal('');
  protected readonly fNoExpiry = signal(false);
  protected readonly fAmount = signal('');
  protected readonly fMethod = signal('cash');
  protected readonly fRef = signal('');
  protected readonly fPaid = signal('');
  protected readonly fMonths = signal<number | string>(1);
  protected readonly fNote = signal('');
  protected readonly payments = signal<Row[]>([]);
  // profile form
  protected readonly pName = signal('');
  protected readonly pPhone = signal('');
  protected readonly pEmail = signal('');
  protected readonly pTin = signal('');
  protected readonly pType = signal('');
  protected readonly pAddress = signal('');
  // texts switch / removal
  protected readonly smsOn = signal(true);
  protected readonly smsPausedBy = signal('');
  protected readonly smsWord = signal('ZIMA');
  protected readonly password = signal('');
  protected readonly word = signal('');
  protected readonly why = signal('');
  protected readonly removal = signal<Row>({});

  ngOnInit(): void {
    const qp = this.route.snapshot.queryParamMap;
    this.q.set(qp.get('q') ?? '');
    const status = qp.get('status');
    if (status && TABS.includes(status)) this.tab.set(status);
    void this.load(1);
  }

  protected tabCount(t: string): number | null {
    const c = this.counts();
    if (t === 'all') return c['total'] === undefined ? null : this.n(c['total']);

    return c[t] === undefined ? null : this.n(c[t]);
  }

  protected pickTab(t: string): void {
    this.tab.set(t);
    void this.load(1);
  }

  async load(page: number): Promise<void> {
    this.error.set('');
    try {
      const p = await this.api.list('/admin/businesses', { status: this.tab(), plan: this.planFilter() || null, q: this.q() || null, page, per_page: this.size() });
      this.rows.set(p.items);
      this.page.set(p.page);
      this.total.set(p.total);
      this.counts.set((p.meta['counts'] ?? {}) as Row);
    } catch (e) {
      this.error.set(this.failed(e));
    }
    this.loading.set(false);
  }

  // ---- how a business reads in the table
  protected plan(b: Row): string {
    return text((b['billing'] ?? {})['plan']) || 'trial';
  }

  protected left(b: Row): number | null {
    const d = (b['billing'] ?? {})['days_left'];

    return d === null || d === undefined ? null : this.n(d);
  }

  protected untilText(b: Row): string {
    const d = text((b['billing'] ?? {})['valid_until_date']);

    return d ? this.day(d) : this.i18n.t('sa.no.expiry');
  }

  protected status(b: Row): string {
    const bill = (b['billing'] ?? {}) as Row;
    if (bill['blocked']) return 'stopped';
    if (bill['is_expired'] && bill['in_grace']) return 'grace';
    if (bill['is_expired']) return 'ended';
    if (!bill['valid_until_date']) return 'open';
    const d = this.n(bill['days_left'], 999);

    return d <= 14 ? 'ending' : 'active';
  }

  protected tone(b: Row): string {
    const s = this.status(b);

    return s === 'active' || s === 'open' ? 'ph-good' : s === 'stopped' || s === 'ended' ? 'ph-bad' : 'ph-warn';
  }

  protected servicesText(b: Row): string {
    return ((b['services'] ?? []) as string[]).map((s) => this.i18n.t('sa.svc.' + s)).join(', ') || '—';
  }

  protected menu(): MenuItem[] {
    return [
      { id: 'view', label: this.i18n.t('sa.biz.view') },
      { id: 'pay', label: this.i18n.t('sa.biz.pay'), primary: true },
      { id: 'plan', label: this.i18n.t('sa.biz.plan') },
      { id: 'history', label: this.i18n.t('sa.biz.history') },
      { id: 'profile', label: this.i18n.t('sa.biz.profile') },
      { id: 'sms', label: this.i18n.t('sa.biz.sms') },
      { id: 'remove', label: this.i18n.t('sa.biz.remove'), danger: true },
    ];
  }

  protected modeTitle(): string {
    const m = this.mode();

    return m ? this.i18n.t('sa.biz.m.' + m) : '';
  }

  protected details(): [string, string][] {
    const b = this.current();
    if (!b) return [];
    const o = (b['owner'] ?? {}) as Row;

    return [
      [this.i18n.t('sa.business'), text(b['name'])],
      [this.i18n.t('sa.owner'), text(o['name'])],
      [this.i18n.t('sa.phone'), text(o['phone_number'])],
      [this.i18n.t('sa.email'), text(o['email'])],
      [this.i18n.t('sa.services'), this.servicesText(b)],
      [this.i18n.t('sa.plan'), this.i18n.t('sa.plan.' + this.plan(b))],
      [this.i18n.t('sa.paid.until'), this.untilText(b)],
      [this.i18n.t('sa.days.left.col'), this.left(b) === null ? '—' : String(this.left(b))],
      [this.i18n.t('sa.people'), String(b['staff_count'] ?? 0)],
      [this.i18n.t('sa.kind'), b['inventory_type'] ? this.i18n.t('sa.kind.' + b['inventory_type']) : ''],
      [this.i18n.t('sa.tin'), text(b['tin'])],
      [this.i18n.t('sa.address'), text(b['address'])],
      [this.i18n.t('sa.sender'), text((b['sms_sender'] ?? {})['sender_id'])],
    ];
  }

  protected async picked(id: string, b: Row): Promise<void> {
    this.current.set(b);
    this.formError.set('');
    this.password.set('');
    this.word.set('');
    this.why.set('');
    switch (id) {
      case 'view':
        return this.mode.set('view');
      case 'plan': {
        const until = text((b['billing'] ?? {})['valid_until_date']);
        this.fPlan.set(this.plan(b));
        this.fUntil.set(until);
        this.fNoExpiry.set(!until);
        return this.mode.set('plan');
      }
      case 'pay':
        this.fAmount.set('');
        this.fMethod.set('cash');
        this.fRef.set('');
        this.fPaid.set(new Date().toISOString().slice(0, 10));
        this.fPlan.set('');
        this.fMonths.set(1);
        this.fUntil.set('');
        this.fNote.set('');
        return this.mode.set('pay');
      case 'history':
        this.payments.set([]);
        this.mode.set('history');
        if (!(await this.act(async () => this.payments.set(((await this.api.get(`/admin/businesses/${b['id']}/payments`))['payments'] ?? []) as Row[])))) this.mode.set(null);
        return;
      case 'profile':
        this.pName.set(text(b['name']));
        this.pPhone.set(text(b['phone']));
        this.pEmail.set(text(b['email']));
        this.pTin.set(text(b['tin']));
        this.pType.set(text(b['inventory_type']));
        this.pAddress.set(text(b['address']));
        return this.mode.set('profile');
      case 'sms': {
        let ok = true;
        ok = await this.act(async () => {
          const s = await this.api.get(`/admin/businesses/${b['id']}/sms-switch`);
          this.smsOn.set(s['enabled'] !== false);
          this.smsPausedBy.set(text(s['paused_by']));
          this.smsWord.set(text(s['confirm_word']) || 'ZIMA');
        });
        if (ok) this.mode.set('sms');
        return;
      }
      case 'remove': {
        const ownerId = text((b['owner'] ?? {})['id'] ?? b['owner_id']);
        if (!ownerId) return this.stop(this.i18n.t('sa.rm.no.owner'));
        if (await this.act(async () => this.removal.set(await this.api.get(`/admin/users/${ownerId}/business-removal`)))) this.mode.set('remove');
        return;
      }
    }
  }

  // ---- saving
  protected async savePlan(): Promise<void> {
    const b = this.current();
    if (!b) return;
    const body: Row = { plan: this.fPlan() };
    if (this.fNoExpiry()) body['valid_until'] = null;
    else {
      const until = this.iso(this.fUntil());
      if (!until) return this.formError.set(this.i18n.t('sa.err.date'));
      body['valid_until'] = until;
    }
    this.formError.set('');
    if (await this.act(() => this.api.put(`/admin/businesses/${b['id']}`, body), this.i18n.t('sa.saved'))) {
      this.mode.set(null);
      await this.load(this.page());
    }
  }

  protected async savePayment(): Promise<void> {
    const b = this.current();
    if (!b) return;
    const amount = this.amount(this.fAmount());
    if (amount <= 0) return this.formError.set(this.i18n.t('sa.err.amount'));
    const body: Row = { amount, currency: 'TZS', method: this.fMethod(), paid_at: this.iso(this.fPaid()) ?? undefined };
    if (this.fRef().trim()) body['reference'] = this.fRef().trim();
    if (this.fPlan()) body['plan'] = this.fPlan();
    if (this.fNote().trim()) body['note'] = this.fNote().trim();
    const until = this.iso(this.fUntil());
    if (until) body['valid_until'] = until;
    else body['months'] = Math.max(1, Math.min(60, Math.round(this.n(this.fMonths(), 1))));
    this.formError.set('');
    if (await this.act(() => this.api.post(`/admin/businesses/${b['id']}/payments`, body), this.i18n.t('sa.pay.done', text(b['name'])))) {
      this.mode.set(null);
      await this.load(this.page());
    }
  }

  protected async saveProfile(): Promise<void> {
    const b = this.current();
    if (!b) return;
    if (this.pName().trim().length < 2) return this.formError.set(this.i18n.t('sa.err.name'));
    const body: Row = { name: this.pName().trim(), address: this.pAddress().trim() || null, tin: this.pTin().trim() || null, phone: this.pPhone().trim() || null, email: this.pEmail().trim() || null };
    if (this.pType()) body['inventory_type'] = this.pType();
    this.formError.set('');
    if (await this.act(() => this.api.put(`/admin/businesses/${b['id']}`, body), this.i18n.t('sa.saved'))) {
      this.mode.set(null);
      await this.load(this.page());
    }
  }

  protected async saveSms(): Promise<void> {
    const b = this.current();
    if (!b) return;
    if (!this.password()) return this.formError.set(this.i18n.t('sa.err.password'));
    const body: Row = { enabled: !this.smsOn(), password: this.password() };
    if (this.smsOn()) body['confirm'] = this.word().trim();
    this.formError.set('');
    if (await this.act(() => this.api.put(`/admin/businesses/${b['id']}/sms-switch`, body), this.i18n.t(this.smsOn() ? 'sa.sms.off.done' : 'sa.sms.on.done', text(b['name'])))) {
      this.mode.set(null);
      await this.load(this.page());
    }
  }

  protected async remove(): Promise<void> {
    const b = this.current();
    if (!b) return;
    if (!this.word().trim()) return this.formError.set(this.i18n.t('sa.err.code'));
    if (this.why().trim().length < 5) return this.formError.set(this.i18n.t('sa.err.reason'));
    if (!this.password()) return this.formError.set(this.i18n.t('sa.err.password'));
    this.formError.set('');
    const ownerId = text((b['owner'] ?? {})['id'] ?? b['owner_id']);
    if (await this.act(() => this.api.post(`/admin/users/${ownerId}/business-removal`, { confirm: this.word().trim(), password: this.password(), reason: this.why().trim() }), this.i18n.t('sa.rm.done', text(b['name'])))) {
      this.mode.set(null);
      await this.load(1);
    }
  }
}

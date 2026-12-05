import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';

import { Row } from '../../core/admin/admin-api.service';
import { ModalDialogComponent } from '../../shared/components/modal-dialog/modal-dialog';
import { MenuItem, RowMenuComponent } from '../../shared/components/row-menu/row-menu';
import { GPager } from '../groups/g-pager';
import { SA_PLANS, SA_PLAN_SERVICES, SA_SERVICES, SaBase } from './sa-base';

const STATES = ['pending', 'approved', 'rejected', 'all'];
const TYPES = ['retail', 'wholesale', 'mixed', 'depot'];
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

/**
 * Registrations: the businesses that asked to join (the phone's "Business Registrations"). The owner of the platform reads each request
 * (who, where, what they chose to buy), then approves it exactly as asked, approves it with other services, a plan or an end date, or
 * rejects it with a reason. Everything is in the three-dot menu of the row.
 */
@Component({
  selector: 'app-sa-registrations',
  imports: [FormsModule, RowMenuComponent, ModalDialogComponent, GPager],
  template: `
    <div class="ad ph-page" data-testid="sa-registrations">
      <div class="g-toolbar">
        <div class="ph-chips g-seg">
          @for (s of states; track s) {
            <button type="button" class="pill-tab" [class.is-active]="state() === s" (click)="pickState(s)" [attr.data-testid]="'sa-reg-st-' + s">{{ i18n.t('sa.reg.' + s) }}@if (count(s) !== null) { · {{ count(s) }} }</button>
          }
        </div>
        <input class="g-search" [ngModel]="q()" (ngModelChange)="q.set($event)" (keyup.enter)="load(1)" [placeholder]="i18n.t('sa.reg.search')" [attr.aria-label]="i18n.t('g.search')" data-testid="sa-reg-search" />
        <button type="button" class="btn-outline ph-btn" (click)="load(1)">{{ i18n.t('ad.apply') }}</button>
        <span class="g-count">{{ i18n.t('g.count', total()) }}</span>
      </div>
      @if (error()) { <section class="ph-card"><p data-testid="sa-reg-error">{{ error() }}</p><button type="button" class="btn-outline ph-btn" (click)="load(page())">{{ i18n.t('pl.retry') }}</button></section> }

      <div class="table-scroll-container fit-page" data-testid="sa-reg-list">
        <table class="grid-table g-grid">
          <thead>
            <tr>
              <th class="no-col">#</th>
              <th>{{ i18n.t('sa.business') }}</th>
              <th>{{ i18n.t('sa.owner') }}</th>
              <th>{{ i18n.t('sa.phone') }}</th>
              <th>{{ i18n.t('sa.services') }}</th>
              <th>{{ i18n.t('sa.plan.asked') }}</th>
              <th>{{ i18n.t('sa.reg.submitted') }}</th>
              <th>{{ i18n.t('g.status') }}</th>
              <th class="text-right">{{ i18n.t('g.actions') }}</th>
            </tr>
          </thead>
          <tbody>
            @for (r of rows(); track r['id']) {
              <tr [attr.data-testid]="'sa-reg-' + r['id']">
                <td class="no-col">{{ rowNo($index, page(), size()) }}</td>
                <td class="font-bold g-long" [title]="r['business_name']">{{ r['business_name'] }}</td>
                <td class="g-long" [title]="r['user']?.['email']">{{ r['user']?.['name'] }}</td>
                <td>{{ r['user']?.['phone_number'] }} @if (r['user'] && !r['user']['phone_verified']) { <span class="ph-badge ph-warn" [title]="i18n.t('sa.reg.unverified.hint')">{{ i18n.t('sa.reg.unverified') }}</span> }</td>
                <td class="g-long" [title]="servicesText(r)">{{ servicesText(r) }}</td>
                <td>{{ planAsked(r) }}</td>
                <td>{{ day(text(r['submitted_at']).slice(0, 10)) }}</td>
                <td><span class="ph-badge" [class]="tone(r['status'])">{{ i18n.t('sa.reg.' + r['status']) }}</span></td>
                <td class="text-right"><app-row-menu [items]="orNone(menuFor(r))" [testid]="'sa-reg-menu-' + r['id']" (picked)="picked($event, r)" /></td>
              </tr>
            } @empty {
              <tr><td colspan="9" class="ph-muted" data-testid="sa-reg-empty">{{ i18n.t('sa.reg.none') }}</td></tr>
            }
          </tbody>
        </table>
      </div>
      <app-g-pager [total]="total()" [page]="page()" [size]="size()" testid="sa-reg-pager" (pageChange)="load($event)" (sizeChange)="size.set($event); load(1)" />
    </div>

    <!-- the whole request -->
    <app-modal-dialog [show]="!!view()" [eyebrow]="i18n.t('sa.reg.title')" [title]="view()?.['business_name'] ?? ''" size="xl" (close)="view.set(null)">
      <div slot="body" class="space-y-2" data-testid="sa-reg-view">
        @if (view(); as r) {
          <div class="sa-two" data-testid="sa-reg-two">
            @for (line of details(r); track line[0]) {
              <div class="sa-line"><span class="ph-muted">{{ line[0] }}</span><b>{{ line[1] || '—' }}</b></div>
            }
          </div>
          @if (r['map_url']) { <a class="btn-outline ph-btn" [href]="r['map_url']" target="_blank" rel="noopener" data-testid="sa-reg-map">{{ i18n.t('sa.reg.map') }}</a> }
        }
      </div>
      <div slot="footer" class="flex gap-2 justify-end">
        <button type="button" class="modal-cancel-btn" (click)="view.set(null)">{{ i18n.t('common.close') }}</button>
      </div>
    </app-modal-dialog>

    <!-- approve: the services, the plan and the end date -->
    <app-modal-dialog [show]="!!approving()" [eyebrow]="i18n.t('sa.reg.title')" [title]="i18n.t('sa.reg.approve.title', approving()?.['business_name'] ?? '')" size="lg" (close)="approving.set(null)">
      <div slot="body" class="space-y-4" data-testid="sa-reg-approve">
        <div>
          <p class="modal-label">{{ i18n.t('sa.reg.give') }}</p>
          <div class="flex flex-wrap gap-3">
            @for (s of services; track s) {
              <label class="flex items-center gap-2 text-sm font-bold"><input type="checkbox" [checked]="grant().has(s)" (change)="toggle(s)" [attr.data-testid]="'sa-grant-' + s" /> {{ i18n.t('sa.svc.' + s) }}</label>
            }
          </div>
        </div>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label class="modal-label" for="saPlan">{{ i18n.t('sa.plan') }}</label>
            <select id="saPlan" name="saPlan" class="modal-input" [ngModel]="plan()" (ngModelChange)="plan.set($event)" data-testid="sa-reg-plan">
              @for (p of plans; track p) { <option [value]="p">{{ i18n.t('sa.plan.' + p) }}</option> }
            </select>
          </div>
          <div>
            <label class="modal-label" for="saUntil">{{ i18n.t('sa.valid.until') }}</label>
            <input id="saUntil" name="saUntil" type="date" class="modal-input" [ngModel]="until()" (ngModelChange)="until.set($event)" data-testid="sa-reg-until" />
            <p class="text-xs font-semibold text-slate-500 mt-1">{{ i18n.t('sa.valid.until.hint') }}</p>
          </div>
          @if (grant().has('inventory')) {
            <div>
              <label class="modal-label" for="saType">{{ i18n.t('sa.kind') }}</label>
              <select id="saType" name="saType" class="modal-input" [ngModel]="type()" (ngModelChange)="type.set($event)" data-testid="sa-reg-type">
                @for (t of types; track t) { <option [value]="t">{{ i18n.t('sa.kind.' + t) }}</option> }
              </select>
            </div>
          }
        </div>
        @if (tooSmall()) { <p class="form-error" role="alert" data-testid="sa-reg-small">{{ tooSmall() }}</p> }
      </div>
      <div slot="footer" class="flex gap-2 justify-end">
        <button type="button" class="modal-cancel-btn" (click)="approving.set(null)">{{ i18n.t('common.cancel') }}</button>
        <button type="button" class="btn-primary is-success" [disabled]="busy()" (click)="approve()" data-testid="sa-reg-approve-go">{{ i18n.t('sa.reg.approve') }}</button>
      </div>
    </app-modal-dialog>
  `,
  styles: [`.sa-line { display: flex; justify-content: space-between; gap: 16px; padding: 6px 0; border-bottom: 1px solid rgba(127, 127, 127, 0.2); } .sa-line b { text-align: right; word-break: break-word; } .sa-two { display: grid; grid-template-columns: minmax(110px, auto) minmax(0, 1fr) minmax(110px, auto) minmax(0, 1fr); column-gap: 18px; } .sa-two .sa-line { display: contents; } .sa-two .sa-line > * { padding: 8px 0; border-bottom: 1px solid rgba(127, 127, 127, 0.2); } .sa-two .sa-line b { text-align: left; } @media (max-width: 760px) { .sa-two { grid-template-columns: minmax(90px, auto) minmax(0, 1fr); } }`],
})
export class SaRegistrationsPage extends SaBase implements OnInit {
  private readonly route = inject(ActivatedRoute);

  protected readonly states = STATES;
  protected readonly services = SA_SERVICES;
  protected readonly plans = SA_PLANS;
  protected readonly types = TYPES;
  protected readonly text = text;

  protected readonly state = signal('pending');
  protected readonly q = signal('');
  protected readonly rows = signal<Row[]>([]);
  protected readonly counts = signal<Row>({});
  protected readonly page = signal(1);
  protected readonly size = signal(10);
  protected readonly total = signal(0);
  protected readonly view = signal<Row | null>(null);

  // approving one
  protected readonly approving = signal<Row | null>(null);
  protected readonly grant = signal<Set<string>>(new Set());
  protected readonly plan = signal('trial');
  protected readonly until = signal('');
  protected readonly type = signal('retail');
  protected readonly tooSmall = computed(() => {
    const included = SA_PLAN_SERVICES[this.plan()];

    return included !== undefined && this.grant().size > included ? this.i18n.t('sa.plan.small', this.i18n.t('sa.plan.' + this.plan()), included, this.grant().size) : '';
  });

  ngOnInit(): void {
    this.q.set(this.route.snapshot.queryParamMap.get('q') ?? '');
    void this.load(1);
  }

  protected count(s: string): number | null {
    const c = this.counts();
    if (s === 'all') return null;

    return c[s] === undefined ? null : this.n(c[s]);
  }

  protected pickState(s: string): void {
    this.state.set(s);
    void this.load(1);
  }

  async load(page: number): Promise<void> {
    this.error.set('');
    try {
      const p = await this.api.list('/admin/registrations', { status: this.state(), q: this.q() || null, page, per_page: this.size() });
      this.rows.set(p.items);
      this.page.set(p.page);
      this.total.set(p.total);
      this.counts.set((p.meta['counts'] ?? {}) as Row);
    } catch (e) {
      this.error.set(this.failed(e));
    }
    this.loading.set(false);
  }

  protected tone(s: string): string {
    return s === 'approved' ? 'ph-good' : s === 'rejected' ? 'ph-bad' : 'ph-warn';
  }

  protected servicesText(r: Row): string {
    const list = ((r['status'] === 'approved' ? r['assigned_services'] : r['requested_services']) ?? []) as string[];

    return list.map((s) => this.i18n.t('sa.svc.' + s)).join(', ');
  }

  protected planAsked(r: Row): string {
    if (!r['requested_plan']) return '—';
    const months = this.n(r['requested_months'], 1);
    const price = r['requested_price'] !== null && r['requested_price'] !== undefined ? ` · ${this.tsh(this.n(r['requested_price']))}` : '';

    return `${this.i18n.t('sa.plan.' + r['requested_plan'])} · ${this.i18n.t('sa.months', months)}${price}`;
  }

  protected details(r: Row): [string, string][] {
    const u = (r['user'] ?? {}) as Row;
    const place = [r['street'], r['ward'], r['district'], r['region']].filter(Boolean).join(', ');
    const b = (r['business'] ?? {}) as Row;

    return [
      [this.i18n.t('sa.business'), text(r['business_name'])],
      [this.i18n.t('g.status'), this.i18n.t('sa.reg.' + r['status'])],
      [this.i18n.t('sa.owner'), text(u['name'])],
      [this.i18n.t('sa.phone'), text(u['phone_number']) + (u['phone_verified'] ? '' : ' (' + this.i18n.t('sa.reg.unverified') + ')')],
      [this.i18n.t('sa.email'), text(u['email'])],
      [this.i18n.t('sa.services'), this.servicesText(r)],
      [this.i18n.t('sa.plan.asked'), this.planAsked(r)],
      [this.i18n.t('sa.kind'), r['inventory_type'] ? this.i18n.t('sa.kind.' + r['inventory_type']) : ''],
      [this.i18n.t('sa.reg.place'), place || text(r['address'])],
      [this.i18n.t('sa.reg.id'), text(r['id_number'])],
      [this.i18n.t('sa.tin'), text(b['tin'])],
      [this.i18n.t('sa.reg.notes'), text(r['notes'])],
      [this.i18n.t('sa.reg.submitted'), this.day(text(r['submitted_at']).slice(0, 10))],
      [this.i18n.t('sa.reg.reviewed'), r['reviewed_at'] ? this.day(text(r['reviewed_at']).slice(0, 10)) + (r['reviewed_by'] ? ' · ' + r['reviewed_by'] : '') : ''],
      [this.i18n.t('sa.reg.reason'), text(r['rejection_reason'])],
    ];
  }

  protected menuFor(r: Row): MenuItem[] {
    const items: MenuItem[] = [{ id: 'view', label: this.i18n.t('sa.reg.view') }];
    if (r['status'] !== 'approved') {
      items.push({ id: 'as_asked', label: this.i18n.t('sa.reg.approve.asked'), primary: true });
      items.push({ id: 'approve', label: this.i18n.t('sa.reg.approve.custom') });
    }
    if (r['status'] === 'pending') items.push({ id: 'reject', label: this.i18n.t('sa.reg.reject'), danger: true });
    return items;
  }

  protected async picked(id: string, r: Row): Promise<void> {
    if (id === 'view') return this.view.set(r);
    if (id === 'as_asked') return this.approveAsked(r);
    if (id === 'approve') return this.openApprove(r);
    if (id === 'reject') await this.reject(r);
  }

  /** The services the applicant asked for, on the trial plan, after one question. */
  private async approveAsked(r: Row): Promise<void> {
    const asked = SA_SERVICES.filter((s) => ((r['requested_services'] ?? []) as string[]).includes(s));
    if (!asked.length) return this.stop(this.i18n.t('sa.reg.give.none'));
    const names = asked.map((s) => this.i18n.t('sa.svc.' + s)).join(', ');
    if (!(await this.sure(this.i18n.t('sa.reg.approve.title', text(r['business_name'])), this.i18n.t('sa.reg.approve.asked.hint', text((r['user'] ?? {})['name']), names), this.i18n.t('sa.reg.approve')))) return;
    await this.send(r, { service_types: asked, plan: 'trial', ...(asked.includes('inventory') && r['inventory_type'] ? { inventory_type: r['inventory_type'] } : {}) });
  }

  private openApprove(r: Row): void {
    const asked = SA_SERVICES.filter((s) => ((r['requested_services'] ?? []) as string[]).includes(s));
    this.grant.set(new Set(asked));
    this.plan.set(r['requested_plan'] && SA_PLANS.includes(r['requested_plan']) ? r['requested_plan'] : 'trial');
    this.until.set('');
    this.type.set(TYPES.includes(r['inventory_type']) ? r['inventory_type'] : 'retail');
    this.approving.set(r);
  }

  protected toggle(s: string): void {
    const next = new Set(this.grant());
    if (next.has(s)) next.delete(s);
    else next.add(s);
    this.grant.set(next);
  }

  protected async approve(): Promise<void> {
    const r = this.approving();
    if (!r) return;
    if (!this.grant().size) return this.stop(this.i18n.t('sa.reg.give.none'));
    if (this.tooSmall()) return this.stop(this.tooSmall());
    const services = SA_SERVICES.filter((s) => this.grant().has(s));
    const body: Row = { service_types: services, plan: this.plan() };
    const until = this.iso(this.until());
    if (until) body['valid_until'] = until;
    if (services.includes('inventory')) body['inventory_type'] = this.type();
    if (await this.send(r, body)) this.approving.set(null);
  }

  /** Approve; an applicant whose phone was never confirmed needs a deliberate second yes. */
  private async send(r: Row, body: Row): Promise<boolean> {
    const u = (r['user'] ?? {}) as Row;
    let allow = false;
    if (u['phone_verified'] === false) {
      if (!(await this.sure(this.i18n.t('sa.reg.unverified.title'), this.i18n.t('sa.reg.unverified.ask', text(u['name'])), this.i18n.t('sa.reg.approve.anyway'), true))) return false;
      allow = true;
    }
    const ok = await this.act(() => this.api.post(`/admin/registrations/${r['id']}/approve`, allow ? { ...body, allow_unverified: true } : body), this.i18n.t('sa.reg.approved.done', text(r['business_name'])));
    if (ok) await this.load(this.page());

    return ok;
  }

  private async reject(r: Row): Promise<void> {
    const why = await this.reason(this.i18n.t('sa.reg.reject.title', text(r['business_name'])), this.i18n.t('sa.reg.reject.ask'), this.i18n.t('sa.reg.reject'));
    if (why === null) return;
    if (!why.trim()) return this.stop(this.i18n.t('sa.reg.reject.need'));
    if (await this.act(() => this.api.post(`/admin/registrations/${r['id']}/reject`, { reason: why.trim() }), this.i18n.t('sa.reg.rejected.done', text(r['business_name'])))) await this.load(this.page());
  }
}

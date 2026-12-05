import { Component, OnInit, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { Row } from '../../core/admin/admin-api.service';
import { ModalDialogComponent } from '../../shared/components/modal-dialog/modal-dialog';
import { MenuItem, RowMenuComponent } from '../../shared/components/row-menu/row-menu';
import { SA_SERVICES, SaBase } from './sa-base';

const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

/**
 * Plans and prices (the phone's "Plans & Prices"): what each plan costs for 1, 3, 6 and 12 months, for each service. The common list is what a
 * service falls back to; Shop, Salon, Groups, Rental and Transport can each have a package of their own or use the package of another service.
 * A price left empty means that period is not sold. The three dots of a plan open its prices to change or clear them.
 */
@Component({
  selector: 'app-sa-prices',
  imports: [FormsModule, RowMenuComponent, ModalDialogComponent],
  template: `
    <div class="ad ph-page" data-testid="sa-prices">
      <div class="g-toolbar">
        <div class="ph-chips g-seg" data-testid="sa-pr-services">
          @for (s of tabs; track s) {
            <button type="button" class="pill-tab" [class.is-active]="service() === s" (click)="pick(s)" [attr.data-testid]="'sa-pr-svc-' + s">{{ tabLabel(s) }}</button>
          }
        </div>
        @if (service() !== 'all') {
          <label class="ph-muted" for="prShare">{{ i18n.t('sa.pr.share') }}</label>
          <select id="prShare" class="g-select" [ngModel]="shared()" (ngModelChange)="share($event)" [attr.aria-label]="i18n.t('sa.pr.share')" data-testid="sa-pr-share">
            <option value="">{{ i18n.t('sa.pr.own') }}</option>
            @for (s of sources(); track s) { <option [value]="s">{{ i18n.t('sa.svc.' + s) }}</option> }
          </select>
        }
      </div>
      <div class="g-pin">
        <div class="ph-tiles g-tiles-row">
          <div class="ph-tile g-t-purple" data-testid="sa-pr-source"><span class="ph-muted">{{ i18n.t('sa.pr.source') }}</span><b>{{ sourceText() }}</b></div>
          <div class="ph-tile g-t-blue"><span class="ph-muted">{{ i18n.t('sa.pr.currency') }}</span><b>{{ currency() }}</b></div>
          <div class="ph-tile g-t-yellow"><span class="ph-muted">{{ i18n.t('sa.pr.trial') }}</span><b>{{ i18n.t('sa.days', trialDays()) }}</b></div>
          <div class="ph-tile" [class.g-t-green]="configured()" [class.g-t-red]="!configured()"><span class="ph-muted">{{ i18n.t('sa.pr.state') }}</span><b [class.ph-good]="configured()" [class.ph-bad]="!configured()" data-testid="sa-pr-state">{{ i18n.t(configured() ? 'sa.pr.set' : 'sa.pr.unset') }}</b></div>
        </div>
      </div>
      @if (error()) { <section class="ph-card"><p data-testid="sa-pr-error">{{ error() }}</p><button type="button" class="btn-outline ph-btn" (click)="load()">{{ i18n.t('pl.retry') }}</button></section> }

      @if (inherited()) { <p class="ph-muted" data-testid="sa-pr-inherited">{{ i18n.t('sa.pr.inherited') }}</p> }
      @if (shared()) { <p class="ph-muted" data-testid="sa-pr-shared">{{ i18n.t('sa.pr.shared.note', i18n.t('sa.svc.' + shared())) }}</p> }

      <div class="table-scroll-container fit-page" data-testid="sa-pr-list">
        <table class="grid-table g-grid">
          <thead>
            <tr>
              <th class="no-col">#</th>
              <th>{{ i18n.t('sa.plan') }}</th>
              <th class="text-right">{{ i18n.t('sa.pr.services') }}</th>
              @for (m of periods(); track m) { <th class="text-right">{{ i18n.t('sa.months', m) }}</th> }
              <th class="text-right">{{ i18n.t('g.actions') }}</th>
            </tr>
          </thead>
          <tbody>
            @for (p of plans(); track p['plan']) {
              <tr [attr.data-testid]="'sa-pr-' + p['plan']">
                <td class="no-col">{{ $index + 1 }}</td>
                <td class="font-bold">{{ i18n.t('sa.plan.' + p['plan']) }}</td>
                <td class="text-right">{{ p['services_included'] }}</td>
                @for (m of periods(); track m) { <td class="text-right" [attr.data-testid]="'sa-pr-' + p['plan'] + '-' + m">{{ priceOf(p, m) === null ? '—' : tsh(priceOf(p, m)!).replace('TSH ', '') }}</td> }
                <td class="text-right"><app-row-menu [items]="menu(p)" [testid]="'sa-pr-menu-' + p['plan']" (picked)="picked($event, p)" /></td>
              </tr>
            } @empty {
              <tr><td [attr.colspan]="4 + periods().length" class="ph-muted">{{ i18n.t('sa.pr.none') }}</td></tr>
            }
          </tbody>
        </table>
      </div>
    </div>

    <app-modal-dialog [show]="!!editing()" [eyebrow]="i18n.t('nav.sa.prices')" [title]="editing() ? i18n.t('sa.pr.edit', i18n.t('sa.plan.' + editing()!['plan'])) : ''" size="md" (close)="editing.set(null)">
      <div slot="body" class="space-y-3" data-testid="sa-pr-modal">
        <p class="text-sm">{{ i18n.t('sa.pr.hint') }}</p>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          @for (m of periods(); track m) {
            <div><label class="modal-label" [for]="'pr' + m">{{ i18n.t('sa.months', m) }}</label>
              <input [id]="'pr' + m" [name]="'pr' + m" class="modal-input" inputmode="numeric" [ngModel]="fields()[m]" (ngModelChange)="setField(m, $event)" [attr.data-testid]="'sa-pr-f-' + m" /></div>
          }
        </div>
        @if (formError()) { <p class="form-error" role="alert" data-testid="sa-pr-form-error">{{ formError() }}</p> }
      </div>
      <div slot="footer" class="flex gap-2 justify-end">
        <button type="button" class="modal-cancel-btn" (click)="editing.set(null)">{{ i18n.t('common.cancel') }}</button>
        <button type="button" class="btn-primary is-success" [disabled]="busy()" (click)="save()" data-testid="sa-pr-save">{{ i18n.t('common.save') }}</button>
      </div>
    </app-modal-dialog>
  `,
})
export class SaPricesPage extends SaBase implements OnInit {
  protected readonly currency = signal('TZS');
  protected readonly trialDays = signal(0);
  protected readonly configured = signal(false);
  protected readonly periods = signal<number[]>([1, 3, 6, 12]);
  protected readonly plans = signal<Row[]>([]);
  protected readonly editing = signal<Row | null>(null);
  protected readonly fields = signal<Record<number, string>>({});
  protected readonly formError = signal('');
  protected readonly tabs = ['all', ...SA_SERVICES];
  protected readonly service = signal('all');
  protected readonly shared = signal('');
  protected readonly inherited = signal(false);
  protected readonly rows = signal<Row[]>([]);
  /** The services this one can use the package of: those that have a package of their own and are not sharing themselves. */
  protected readonly sources = computed(() => this.rows().filter((r) => r['service'] !== this.service() && !r['shared_with']).map((r) => text(r['service'])));

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.error.set('');
    try {
      const d = await this.api.get('/admin/plan-prices', this.service() === 'all' ? undefined : { service: this.service() });
      this.shared.set(text(d['shared_with']));
      this.inherited.set(d['inherited'] === true && this.service() !== 'all');
      this.rows.set((d['services'] ?? []) as Row[]);
      this.currency.set(text(d['currency']) || 'TZS');
      this.trialDays.set(this.n(d['trial_days']));
      this.configured.set(d['configured'] === true);
      this.periods.set(((d['periods'] ?? [1, 3, 6, 12]) as unknown[]).map((m) => this.n(m)));
      this.plans.set((d['plans'] ?? []) as Row[]);
    } catch (e) {
      this.error.set(this.failed(e));
    }
    this.loading.set(false);
  }

  protected priceOf(p: Row, months: number): number | null {
    const hit = ((p['prices'] ?? []) as Row[]).find((x) => this.n(x['months']) === months);
    const v = hit?.['amount'];

    return v === null || v === undefined ? null : this.n(v);
  }

  protected menu(p: Row): MenuItem[] {
    const any = this.periods().some((m) => this.priceOf(p, m) !== null);
    const locked = !!this.shared();

    return [{ id: 'edit', label: this.i18n.t('sa.pr.change'), primary: true, disabled: locked }, { id: 'clear', label: this.i18n.t('sa.pr.clear'), danger: true, disabled: !any || locked || this.inherited() }];
  }

  /** Where the prices on this page come from, in words. */
  protected sourceText(): string {
    if (this.shared()) return this.i18n.t('sa.pr.src.shared', this.i18n.t('sa.svc.' + this.shared()));
    if (this.service() === 'all') return this.i18n.t('sa.pr.src.common');

    return this.i18n.t(this.inherited() ? 'sa.pr.src.fallback' : 'sa.pr.src.own');
  }

  protected tabLabel(s: string): string {
    return s === 'all' ? this.i18n.t('sa.pr.common') : this.i18n.t('sa.svc.' + s);
  }

  protected async pick(s: string): Promise<void> {
    if (s === this.service()) return;
    this.service.set(s);
    await this.load();
  }

  /** Use another service's package (or go back to its own): the prices of the other service are then the ones shown and charged. */
  protected async share(value: string): Promise<void> {
    const source = (value ?? '').trim();
    if (source === this.shared()) return;
    const title = source ? this.i18n.t('sa.pr.share.title', this.i18n.t('sa.svc.' + source)) : this.i18n.t('sa.pr.unshare.title');
    const ask = source ? this.i18n.t('sa.pr.share.ask', this.i18n.t('sa.svc.' + this.service()), this.i18n.t('sa.svc.' + source)) : this.i18n.t('sa.pr.unshare.ask');
    if (await this.sure(title, ask, this.i18n.t('common.save'), false)) {
      await this.act(() => this.api.put('/admin/plan-prices', { service: this.service(), shared_with: source || null }), this.i18n.t('sa.saved'));
    }
    await this.load();
  }

  /** The body of a save: the service is named unless it is the common list. */
  private body(prices: Record<string, Record<string, number | null>>): Row {
    return this.service() === 'all' ? { prices } : { service: this.service(), prices };
  }

  protected async picked(id: string, p: Row): Promise<void> {
    if (id === 'edit') {
      const f: Record<number, string> = {};
      // a service still on the common list starts empty: what is typed becomes its own package
      for (const m of this.periods()) f[m] = this.priceOf(p, m) === null || this.inherited() ? '' : String(this.priceOf(p, m));
      this.fields.set(f);
      this.formError.set('');
      return this.editing.set(p);
    }
    if (id === 'clear') {
      if (!(await this.sure(this.i18n.t('sa.pr.clear.title'), this.i18n.t('sa.pr.clear.ask', this.i18n.t('sa.plan.' + p['plan'])), this.i18n.t('sa.pr.clear'), true))) return;
      const blank: Record<string, null> = {};
      for (const m of this.periods()) blank[String(m)] = null;
      if (await this.act(() => this.api.put('/admin/plan-prices', this.body({ [p['plan']]: blank })), this.i18n.t('sa.saved'))) await this.load();
    }
  }

  protected setField(m: number, v: string): void {
    this.fields.set({ ...this.fields(), [m]: v });
  }

  protected async save(): Promise<void> {
    const p = this.editing();
    if (!p) return;
    const prices: Record<string, number | null> = {};
    for (const m of this.periods()) {
      const raw = (this.fields()[m] ?? '').trim();
      if (raw === '') {
        prices[String(m)] = null;
        continue;
      }
      const v = this.amount(raw);
      if (v <= 0) return this.formError.set(this.i18n.t('sa.pr.err'));
      prices[String(m)] = v;
    }
    this.formError.set('');
    if (await this.act(() => this.api.put('/admin/plan-prices', this.body({ [p['plan']]: prices })), this.i18n.t('sa.saved'))) {
      this.editing.set(null);
      await this.load();
    }
  }
}

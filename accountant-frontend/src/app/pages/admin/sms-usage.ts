import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';

import { Row } from '../../core/admin/admin-api.service';
import { ModalDialogComponent } from '../../shared/components/modal-dialog/modal-dialog';
import { MenuItem, RowMenuComponent } from '../../shared/components/row-menu/row-menu';
import { GPager } from '../groups/g-pager';
import { SaBase } from './sa-base';

const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

type Mode = 'limit' | 'recent' | null;

/**
 * SMS counters (the phone's SMS counters for the super admin): how many texts each business used against the limit set for it, with a bar,
 * and whether its texts are paused. The three dots set the limit (or clear it, or start the count again) and read the texts of the last days.
 */
@Component({
  selector: 'app-sa-sms',
  imports: [FormsModule, RowMenuComponent, ModalDialogComponent, GPager],
  template: `
    <div class="ad ph-page" data-testid="sa-sms">
      <div class="g-toolbar">
        <input class="g-search" [ngModel]="q()" (ngModelChange)="q.set($event)" (keyup.enter)="load(1)" [placeholder]="i18n.t('sa.sms.search')" [attr.aria-label]="i18n.t('g.search')" data-testid="sa-sms-search" />
        <button type="button" class="btn-outline ph-btn" (click)="load(1)">{{ i18n.t('ad.apply') }}</button>
        <span class="g-count">{{ i18n.t('g.count', total()) }}</span>
      </div>
      @if (error()) { <section class="ph-card"><p data-testid="sa-sms-error">{{ error() }}</p><button type="button" class="btn-outline ph-btn" (click)="load(page())">{{ i18n.t('pl.retry') }}</button></section> }

      <div class="table-scroll-container fit-page" data-testid="sa-sms-list">
        <table class="grid-table g-grid">
          <thead>
            <tr>
              <th class="no-col">#</th>
              <th>{{ i18n.t('sa.business') }}</th>
              <th>{{ i18n.t('sa.owner') }}</th>
              <th class="text-right">{{ i18n.t('sa.sms.used') }}</th>
              <th class="text-right">{{ i18n.t('sa.sms.limit') }}</th>
              <th class="text-right">{{ i18n.t('sa.sms.left') }}</th>
              <th>{{ i18n.t('sa.sms.bar') }}</th>
              <th>{{ i18n.t('g.status') }}</th>
              <th class="text-right">{{ i18n.t('g.actions') }}</th>
            </tr>
          </thead>
          <tbody>
            @for (b of rows(); track b['id']) {
              <tr [attr.data-testid]="'sa-sms-' + b['id']">
                <td class="no-col">{{ rowNo($index, page(), size()) }}</td>
                <td class="font-bold g-long" [title]="b['name']">{{ b['name'] }}</td>
                <td class="g-long" [title]="b['owner']?.['phone_number']">{{ b['owner']?.['name'] }}</td>
                <td class="text-right">{{ n(b['usage']?.['used']) }}</td>
                <td class="text-right">{{ b['usage']?.['limit'] === null || b['usage']?.['limit'] === undefined ? '∞' : b['usage']['limit'] }}</td>
                <td class="text-right">{{ b['usage']?.['remaining'] === null || b['usage']?.['remaining'] === undefined ? '—' : b['usage']['remaining'] }}</td>
                <td style="min-width: 110px"><div class="sa-bar"><i [style.width.%]="pct(b)" [class.bad]="pct(b) >= 100" [class.warn]="pct(b) >= 80 && pct(b) < 100"></i></div></td>
                <td>
                  @if (b['usage']?.['blocked']) { <span class="ph-badge ph-bad">{{ i18n.t('sa.sms.blocked') }}</span> }
                  @else if (b['sms_paused']) { <span class="ph-badge ph-warn">{{ i18n.t('sa.sms.paused') }}</span> }
                  @else { <span class="ph-badge ph-good">{{ i18n.t('sa.sms.sending') }}</span> }
                </td>
                <td class="text-right"><app-row-menu [items]="menu()" [testid]="'sa-sms-menu-' + b['id']" (picked)="picked($event, b)" /></td>
              </tr>
            } @empty {
              <tr><td colspan="9" class="ph-muted" data-testid="sa-sms-empty">{{ i18n.t('sa.sms.none') }}</td></tr>
            }
          </tbody>
        </table>
      </div>
      <app-g-pager [total]="total()" [page]="page()" [size]="size()" testid="sa-sms-pager" (pageChange)="load($event)" (sizeChange)="size.set($event); load(1)" />
    </div>

    <app-modal-dialog [show]="mode() !== null" [eyebrow]="current()?.['name'] ?? ''" [title]="i18n.t(mode() === 'recent' ? 'sa.sms.m.recent' : 'sa.sms.m.limit')" [size]="mode() === 'recent' ? 'lg' : 'md'" (close)="mode.set(null)">
      <div slot="body" class="space-y-3" data-testid="sa-sms-modal">
        @if (mode() === 'limit') {
          <p class="text-sm">{{ i18n.t('sa.sms.limit.hint') }}</p>
          <div><label class="modal-label" for="smLimit">{{ i18n.t('sa.sms.limit') }}</label><input id="smLimit" name="smLimit" class="modal-input" inputmode="numeric" [ngModel]="fLimit()" (ngModelChange)="fLimit.set($event)" [placeholder]="i18n.t('sa.sms.nolimit')" data-testid="sa-sms-f-limit" /></div>
          <label class="flex items-center gap-2 text-sm font-bold"><input type="checkbox" [checked]="fReset()" (change)="fReset.set(!fReset())" data-testid="sa-sms-f-reset" /> {{ i18n.t('sa.sms.reset') }}</label>
        } @else if (mode() === 'recent') {
          <div class="table-scroll-container" data-testid="sa-sms-recent">
            <table class="grid-table g-grid">
              <thead><tr><th>{{ i18n.t('sa.pay.date') }}</th><th>{{ i18n.t('sa.sms.to') }}</th><th>{{ i18n.t('sa.sms.text') }}</th><th class="text-right">{{ i18n.t('sa.sms.parts') }}</th></tr></thead>
              <tbody>
                @for (t of recent(); track t['id']) {
                  <tr><td>{{ text(t['sent_at']).slice(0, 16).replace('T', ' ') }}</td><td>{{ t['to'] }}</td><td class="g-long" [title]="t['message']">{{ t['message'] }}</td><td class="text-right">{{ t['parts'] }}</td></tr>
                } @empty {
                  <tr><td colspan="4" class="ph-muted" data-testid="sa-sms-recent-none">{{ i18n.t('sa.sms.recent.none') }}</td></tr>
                }
              </tbody>
            </table>
          </div>
        }
        @if (formError()) { <p class="form-error" role="alert" data-testid="sa-sms-form-error">{{ formError() }}</p> }
      </div>
      <div slot="footer" class="flex gap-2 justify-end">
        <button type="button" class="modal-cancel-btn" (click)="mode.set(null)">{{ i18n.t(mode() === 'recent' ? 'common.close' : 'common.cancel') }}</button>
        @if (mode() === 'limit') { <button type="button" class="btn-primary is-success" [disabled]="busy()" (click)="saveLimit()" data-testid="sa-sms-save">{{ i18n.t('common.save') }}</button> }
      </div>
    </app-modal-dialog>
  `,
  styles: [
    `
      .sa-bar { height: 10px; border-radius: 99px; background: rgba(127, 127, 127, 0.25); overflow: hidden; }
      .sa-bar i { display: block; height: 100%; background: #20b8ce; border-radius: 99px; }
      .sa-bar i.warn { background: #f5b82e; }
      .sa-bar i.bad { background: #e46262; }
    `,
  ],
})
export class SaSmsPage extends SaBase implements OnInit {
  private readonly route = inject(ActivatedRoute);

  protected readonly text = text;
  protected readonly q = signal('');
  protected readonly rows = signal<Row[]>([]);
  protected readonly page = signal(1);
  protected readonly size = signal(10);
  protected readonly total = signal(0);
  protected readonly mode = signal<Mode>(null);
  protected readonly current = signal<Row | null>(null);
  protected readonly formError = signal('');
  protected readonly fLimit = signal('');
  protected readonly fReset = signal(false);
  protected readonly recent = signal<Row[]>([]);

  ngOnInit(): void {
    this.q.set(this.route.snapshot.queryParamMap.get('q') ?? '');
    void this.load(1);
  }

  async load(page: number): Promise<void> {
    this.error.set('');
    try {
      const p = await this.api.list('/admin/sms-usage', { q: this.q() || null, page, per_page: this.size() });
      this.rows.set(p.items);
      this.page.set(p.page);
      this.total.set(p.total);
    } catch (e) {
      this.error.set(this.failed(e));
    }
    this.loading.set(false);
  }

  protected pct(b: Row): number {
    const u = (b['usage'] ?? {}) as Row;
    if (u['percent'] !== null && u['percent'] !== undefined) return Math.max(0, Math.min(100, this.n(u['percent'])));
    const limit = this.n(u['limit']);

    return limit > 0 ? Math.max(0, Math.min(100, Math.round((this.n(u['used']) / limit) * 100))) : 0;
  }

  protected menu(): MenuItem[] {
    return [{ id: 'limit', label: this.i18n.t('sa.sms.set.limit'), primary: true }, { id: 'recent', label: this.i18n.t('sa.sms.recent') }];
  }

  protected async picked(id: string, b: Row): Promise<void> {
    this.current.set(b);
    this.formError.set('');
    if (id === 'limit') {
      const limit = (b['usage'] ?? {})['limit'];
      this.fLimit.set(limit === null || limit === undefined ? '' : String(limit));
      this.fReset.set(false);
      return this.mode.set('limit');
    }
    this.recent.set([]);
    if (await this.act(async () => this.recent.set(((await this.api.get(`/admin/sms-usage/${b['id']}`))['recent'] ?? []) as Row[]))) this.mode.set('recent');
  }

  protected async saveLimit(): Promise<void> {
    const b = this.current();
    if (!b) return;
    const raw = this.fLimit().trim();
    const limit = raw === '' ? null : this.amount(raw);
    if (limit !== null && (limit < 0 || !Number.isInteger(limit))) return this.formError.set(this.i18n.t('sa.sms.err'));
    this.formError.set('');
    if (await this.act(() => this.api.put(`/admin/sms-usage/${b['id']}/limit`, { sms_limit: limit, reset_used: this.fReset() }), this.i18n.t('sa.saved'))) {
      this.mode.set(null);
      await this.load(this.page());
    }
  }
}

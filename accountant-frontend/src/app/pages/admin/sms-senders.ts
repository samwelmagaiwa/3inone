import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';

import { Row } from '../../core/admin/admin-api.service';
import { ModalDialogComponent } from '../../shared/components/modal-dialog/modal-dialog';
import { MenuItem, RowMenuComponent } from '../../shared/components/row-menu/row-menu';
import { GPager } from '../groups/g-pager';
import { SaBase } from './sa-base';

const TABS = ['all', 'pending', 'approved', 'rejected', 'attention'];
const STATUSES = ['pending', 'approved', 'rejected'];
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

type Mode = 'set' | 'test' | null;

/**
 * SMS sender names (the phone's "SMS Sender Names"): the name each business's texts go out under, the business's own SMS account (key and
 * secret, never shown again), and whether the provider accepts the name. A name asked for waits here until it is approved. The three dots
 * approve or reject a name, change the name and the account, or send one real test text under it (it costs a message).
 */
@Component({
  selector: 'app-sa-senders',
  imports: [FormsModule, RowMenuComponent, ModalDialogComponent, GPager],
  template: `
    <div class="ad ph-page" data-testid="sa-senders">
      <div class="g-toolbar">
        <div class="ph-chips g-seg">
          @for (t of tabs; track t) {
            <button type="button" class="pill-tab" [class.is-active]="tab() === t" (click)="pickTab(t)" [attr.data-testid]="'sa-snd-tab-' + t">{{ i18n.t('sa.snd.tab.' + t) }}@if (tabCount(t) !== null) { · {{ tabCount(t) }} }</button>
          }
        </div>
        <input class="g-search" [ngModel]="q()" (ngModelChange)="q.set($event)" (keyup.enter)="load(1)" [placeholder]="i18n.t('sa.snd.search')" [attr.aria-label]="i18n.t('g.search')" data-testid="sa-snd-search" />
        <button type="button" class="btn-outline ph-btn" (click)="load(1)">{{ i18n.t('ad.apply') }}</button>
        <span class="g-count">{{ i18n.t('g.count', total()) }}</span>
      </div>
      @if (platform()) { <p class="ph-muted" data-testid="sa-snd-platform">{{ i18n.t('sa.snd.platform', platform()) }}@if (!delivering()) { · <b class="ph-bad">{{ i18n.t('sa.snd.not.delivering') }}</b> }</p> }
      @if (error()) { <section class="ph-card"><p data-testid="sa-snd-error">{{ error() }}</p><button type="button" class="btn-outline ph-btn" (click)="load(page())">{{ i18n.t('pl.retry') }}</button></section> }

      <div class="table-scroll-container fit-page" data-testid="sa-snd-list">
        <table class="grid-table g-grid">
          <thead>
            <tr>
              <th class="no-col">#</th>
              <th>{{ i18n.t('sa.business') }}</th>
              <th>{{ i18n.t('sa.owner') }}</th>
              <th>{{ i18n.t('sa.sender') }}</th>
              <th>{{ i18n.t('g.status') }}</th>
              <th>{{ i18n.t('sa.snd.account') }}</th>
              <th class="text-right">{{ i18n.t('sa.snd.sent') }}</th>
              <th>{{ i18n.t('sa.snd.problem') }}</th>
              <th class="text-right">{{ i18n.t('g.actions') }}</th>
            </tr>
          </thead>
          <tbody>
            @for (b of rows(); track b['id']) {
              <tr [attr.data-testid]="'sa-snd-' + b['id']">
                <td class="no-col">{{ rowNo($index, page(), size()) }}</td>
                <td class="font-bold g-long" [title]="b['name']">{{ b['name'] }}</td>
                <td class="g-long" [title]="b['owner']?.['phone_number']">{{ b['owner']?.['name'] }}</td>
                <td>{{ b['sms_sender']?.['sender_id'] || '—' }}</td>
                <td><span class="ph-badge" [class]="tone(b)">{{ i18n.t('sa.snd.st.' + (b['sms_sender']?.['status'] || 'none')) }}</span></td>
                <td>{{ b['sms_sender']?.['has_api_key'] ? b['sms_sender']['api_key_hint'] : i18n.t('sa.snd.platform.acct') }}</td>
                <td class="text-right">{{ b['sms_sender']?.['sent_count'] ?? 0 }}</td>
                <td class="g-long" [title]="b['sms_sender']?.['last_error'] || b['sms_sender']?.['note'] || ''">{{ b['sms_sender']?.['last_error'] || b['sms_sender']?.['note'] || '—' }}</td>
                <td class="text-right"><app-row-menu [items]="menuFor(b)" [testid]="'sa-snd-menu-' + b['id']" (picked)="picked($event, b)" /></td>
              </tr>
            } @empty {
              <tr><td colspan="9" class="ph-muted" data-testid="sa-snd-empty">{{ i18n.t('sa.snd.none') }}</td></tr>
            }
          </tbody>
        </table>
      </div>
      <app-g-pager [total]="total()" [page]="page()" [size]="size()" testid="sa-snd-pager" (pageChange)="load($event)" (sizeChange)="size.set($event); load(1)" />
    </div>

    <app-modal-dialog [show]="mode() !== null" [eyebrow]="current()?.['name'] ?? ''" [title]="i18n.t(mode() === 'test' ? 'sa.snd.m.test' : 'sa.snd.m.set')" size="md" (close)="mode.set(null)">
      <div slot="body" class="space-y-3" data-testid="sa-snd-modal">
        @if (mode() === 'set') {
          <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div><label class="modal-label" for="sSender">{{ i18n.t('sa.sender') }}</label><input id="sSender" name="sSender" class="modal-input" maxlength="40" [ngModel]="fSender()" (ngModelChange)="fSender.set($event)" autocomplete="off" data-testid="sa-snd-f-sender" /></div>
            <div><label class="modal-label" for="sDisplay">{{ i18n.t('sa.snd.display') }}</label><input id="sDisplay" name="sDisplay" class="modal-input" maxlength="40" [ngModel]="fDisplay()" (ngModelChange)="fDisplay.set($event)" autocomplete="off" data-testid="sa-snd-f-display" /></div>
            <div><label class="modal-label" for="sStatus">{{ i18n.t('g.status') }}</label>
              <select id="sStatus" name="sStatus" class="modal-input" [ngModel]="fStatus()" (ngModelChange)="fStatus.set($event)" data-testid="sa-snd-f-status">@for (s of statuses; track s) { <option [value]="s">{{ i18n.t('sa.snd.st.' + s) }}</option> }</select></div>
            <div><label class="modal-label" for="sNote">{{ i18n.t('g.note') }}</label><input id="sNote" name="sNote" class="modal-input" maxlength="255" [ngModel]="fNote()" (ngModelChange)="fNote.set($event)" data-testid="sa-snd-f-note" /></div>
            <div><label class="modal-label" for="sKey">{{ i18n.t('sa.snd.key') }}</label><input id="sKey" name="sKey" type="password" class="modal-input" [ngModel]="fKey()" (ngModelChange)="fKey.set($event)" autocomplete="new-password" [placeholder]="keyHint()" data-testid="sa-snd-f-key" /></div>
            <div><label class="modal-label" for="sSecret">{{ i18n.t('sa.snd.secret') }}</label><input id="sSecret" name="sSecret" type="password" class="modal-input" [ngModel]="fSecret()" (ngModelChange)="fSecret.set($event)" autocomplete="new-password" data-testid="sa-snd-f-secret" /></div>
          </div>
          <label class="flex items-center gap-2 text-sm font-bold"><input type="checkbox" [checked]="fFallback()" (change)="fFallback.set(!fFallback())" data-testid="sa-snd-f-fallback" /> {{ i18n.t('sa.snd.fallback') }}</label>
          <label class="flex items-center gap-2 text-sm font-bold"><input type="checkbox" [checked]="fClear()" (change)="fClear.set(!fClear())" data-testid="sa-snd-f-clear" /> {{ i18n.t('sa.snd.clear') }}</label>
          <p class="text-xs font-semibold text-slate-500">{{ i18n.t('sa.snd.key.hint') }}</p>
        } @else if (mode() === 'test') {
          <p class="text-sm">{{ i18n.t('sa.snd.test.hint') }}</p>
          <div><label class="modal-label" for="sTo">{{ i18n.t('sa.phone') }}</label><input id="sTo" name="sTo" class="modal-input" inputmode="tel" [ngModel]="fTo()" (ngModelChange)="fTo.set($event)" data-testid="sa-snd-f-to" /></div>
        }
        @if (formError()) { <p class="form-error" role="alert" data-testid="sa-snd-form-error">{{ formError() }}</p> }
      </div>
      <div slot="footer" class="flex gap-2 justify-end">
        <button type="button" class="modal-cancel-btn" (click)="mode.set(null)">{{ i18n.t('common.cancel') }}</button>
        <button type="button" class="btn-primary is-success" [disabled]="busy()" (click)="save()" data-testid="sa-snd-save">{{ i18n.t(mode() === 'test' ? 'sa.snd.test.send' : 'common.save') }}</button>
      </div>
    </app-modal-dialog>
  `,
})
export class SaSendersPage extends SaBase implements OnInit {
  private readonly route = inject(ActivatedRoute);

  protected readonly tabs = TABS;
  protected readonly statuses = STATUSES;

  protected readonly tab = signal('all');
  protected readonly q = signal('');
  protected readonly rows = signal<Row[]>([]);
  protected readonly counts = signal<Row>({});
  protected readonly platform = signal('');
  protected readonly delivering = signal(true);
  protected readonly page = signal(1);
  protected readonly size = signal(10);
  protected readonly total = signal(0);

  protected readonly mode = signal<Mode>(null);
  protected readonly current = signal<Row | null>(null);
  protected readonly formError = signal('');
  protected readonly fSender = signal('');
  protected readonly fDisplay = signal('');
  protected readonly fStatus = signal('pending');
  protected readonly fNote = signal('');
  protected readonly fKey = signal('');
  protected readonly fSecret = signal('');
  protected readonly fFallback = signal(true);
  protected readonly fClear = signal(false);
  protected readonly fTo = signal('');
  protected readonly keyHint = signal('');

  ngOnInit(): void {
    this.q.set(this.route.snapshot.queryParamMap.get('q') ?? '');
    void this.load(1);
  }

  protected tabCount(t: string): number | null {
    const c = this.counts();

    return c[t === 'all' ? 'total' : t] === undefined ? null : this.n(c[t === 'all' ? 'total' : t]);
  }

  protected pickTab(t: string): void {
    this.tab.set(t);
    void this.load(1);
  }

  async load(page: number): Promise<void> {
    this.error.set('');
    try {
      const p = await this.api.list('/admin/sms-senders', { status: this.tab(), q: this.q() || null, page, per_page: this.size() });
      this.rows.set(p.items);
      this.page.set(p.page);
      this.total.set(p.total);
      this.counts.set((p.meta['counts'] ?? {}) as Row);
      this.platform.set(text(p.meta['platform_sender']));
      this.delivering.set(p.meta['sms_delivering'] !== false);
    } catch (e) {
      this.error.set(this.failed(e));
    }
    this.loading.set(false);
  }

  protected tone(b: Row): string {
    const s = text((b['sms_sender'] ?? {})['status']);
    if ((b['sms_sender'] ?? {})['needs_attention']) return 'ph-bad';

    return s === 'approved' ? 'ph-good' : s === 'rejected' ? 'ph-bad' : s === 'pending' ? 'ph-warn' : '';
  }

  protected menuFor(b: Row): MenuItem[] {
    const s = (b['sms_sender'] ?? {}) as Row;
    const items: MenuItem[] = [];
    if (s['sender_id'] && s['status'] !== 'approved') items.push({ id: 'approve', label: this.i18n.t('sa.snd.approve'), primary: true });
    if (s['sender_id'] && s['status'] === 'pending') items.push({ id: 'reject', label: this.i18n.t('sa.snd.reject'), danger: true });
    items.push({ id: 'set', label: this.i18n.t('sa.snd.set') });
    if (s['sender_id']) items.push({ id: 'remove', label: this.i18n.t('sa.snd.remove'), danger: true });
    if (s['sender_id'] && s['status'] === 'approved') items.push({ id: 'test', label: this.i18n.t('sa.snd.test') });

    return items;
  }

  protected async picked(id: string, b: Row): Promise<void> {
    this.current.set(b);
    this.formError.set('');
    const s = (b['sms_sender'] ?? {}) as Row;
    switch (id) {
      case 'approve':
        if (await this.act(() => this.api.put(`/admin/sms-senders/${b['id']}`, { status: 'approved' }), this.i18n.t('sa.snd.approved.done', text(b['name'])))) await this.load(this.page());
        return;
      case 'reject': {
        const why = await this.reason(this.i18n.t('sa.snd.reject.title', text(b['name'])), this.i18n.t('sa.snd.reject.ask'), this.i18n.t('sa.snd.reject'));
        if (why === null) return;
        if (!why.trim()) return this.stop(this.i18n.t('sa.reg.reject.need'));
        if (await this.act(() => this.api.put(`/admin/sms-senders/${b['id']}`, { status: 'rejected', note: why.trim() }), this.i18n.t('sa.snd.rejected.done', text(b['name'])))) await this.load(this.page());
        return;
      }
      case 'set':
        this.fSender.set(text(s['sender_id']));
        this.fDisplay.set(text(s['display_name']));
        this.fStatus.set(STATUSES.includes(text(s['status'])) ? text(s['status']) : 'pending');
        this.fNote.set(text(s['note']));
        this.fKey.set('');
        this.fSecret.set('');
        this.fFallback.set(s['fallback_platform'] !== false);
        this.fClear.set(false);
        this.keyHint.set(s['has_api_key'] ? text(s['api_key_hint']) : '');
        return this.mode.set('set');
      case 'remove': {
        if (!(await this.sure(this.i18n.t('sa.snd.remove.title', text(b['name'])), this.i18n.t('sa.snd.remove.ask'), this.i18n.t('sa.snd.remove'), true))) return;
        if (await this.act(() => this.api.put(`/admin/sms-senders/${b['id']}`, { sender_id: null, display_name: null, note: null, clear_credentials: true }), this.i18n.t('sa.snd.remove.done', text(b['name'])))) await this.load(this.page());
        return;
      }
      case 'test':
        this.fTo.set('');
        return this.mode.set('test');
    }
  }

  protected async save(): Promise<void> {
    const b = this.current();
    if (!b) return;
    this.formError.set('');
    if (this.mode() === 'test') {
      if (await this.act(() => this.api.post(`/admin/sms-senders/${b['id']}/test`, this.fTo().trim() ? { phone: this.fTo().trim() } : {}), this.i18n.t('sa.snd.test.done'))) this.mode.set(null);
      return;
    }
    const body: Row = { sender_id: this.fSender().trim() || null, display_name: this.fDisplay().trim() || null, note: this.fNote().trim() || null, fallback_platform: this.fFallback() };
    if (this.fSender().trim()) body['status'] = this.fStatus();
    if (this.fKey().trim()) body['api_key'] = this.fKey().trim();
    if (this.fSecret().trim()) body['api_secret'] = this.fSecret().trim();
    if (this.fClear()) body['clear_credentials'] = true;
    if (await this.act(() => this.api.put(`/admin/sms-senders/${b['id']}`, body), this.i18n.t('sa.saved'))) {
      this.mode.set(null);
      await this.load(this.page());
    }
  }
}

import { Component, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { Row } from '../../core/admin/admin-api.service';
import { ModalDialogComponent } from '../../shared/components/modal-dialog/modal-dialog';
import { MenuItem, RowMenuComponent } from '../../shared/components/row-menu/row-menu';
import { SaBase } from './sa-base';

const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

type Key = 'contact_phone' | 'trial_days' | 'grace_days' | 'enforce';

interface Line {
  key: Key;
  label: string;
  value: string;
  about: string;
  saved: boolean;
  menu: MenuItem[];
}

/**
 * Platform settings: what used to be changed only in the server's file. The phone numbers people pay to (shown in the plan banner and in
 * the reminder texts), the days of a trial and of grace, and whether a business that has not paid is held back (needs the password). A row
 * saved here wins over the server's file; "Use the server's value" gives the row back to the file.
 */
@Component({
  selector: 'app-sa-platform',
  imports: [FormsModule, RowMenuComponent, ModalDialogComponent],
  template: `
    <div class="ad ph-page" data-testid="sa-platform">
      @if (error()) { <section class="ph-card"><p data-testid="sa-pf-error">{{ error() }}</p><button type="button" class="btn-outline ph-btn" (click)="load()">{{ i18n.t('pl.retry') }}</button></section> }
      <div class="table-scroll-container fit-page">
        <table class="grid-table g-grid">
          <thead>
            <tr>
              <th class="no-col">#</th>
              <th>{{ i18n.t('sa.set.setting') }}</th>
              <th>{{ i18n.t('sa.set.value') }}</th>
              <th>{{ i18n.t('sa.pf.from') }}</th>
              <th>{{ i18n.t('sa.set.about') }}</th>
              <th class="text-right">{{ i18n.t('g.actions') }}</th>
            </tr>
          </thead>
          <tbody>
            @for (l of lines(); track l.key) {
              <tr [attr.data-testid]="'sa-pf-' + l.key">
                <td class="no-col">{{ $index + 1 }}</td>
                <td class="font-bold">{{ l.label }}</td>
                <td class="g-long" [title]="l.value">{{ l.value }}</td>
                <td><span class="ph-badge" [class]="l.saved ? 'ph-good' : ''">{{ i18n.t(l.saved ? 'sa.pf.here' : 'sa.pf.file') }}</span></td>
                <td class="g-long ph-muted" [title]="l.about">{{ l.about }}</td>
                <td class="text-right"><app-row-menu [items]="l.menu" [testid]="'sa-pf-menu-' + l.key" (picked)="picked($event, l)" /></td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </div>

    <app-modal-dialog [show]="!!editing()" [eyebrow]="i18n.t('nav.sa.platform')" [title]="editing()?.label ?? ''" size="md" (close)="editing.set(null)">
      <div slot="body" class="space-y-3" data-testid="sa-pf-modal">
        @switch (editing()?.key) {
          @case ('contact_phone') {
            <div><label class="modal-label" for="pfPhone">{{ i18n.t('sa.pf.phone') }}</label><input id="pfPhone" name="pfPhone" class="modal-input" [ngModel]="fValue()" (ngModelChange)="fValue.set($event)" data-testid="sa-pf-f-value" /></div>
            <p class="text-xs font-semibold text-slate-500">{{ i18n.t('sa.pf.phone.hint') }}</p>
          }
          @case ('enforce') {
            <p class="text-sm" data-testid="sa-pf-enforce-ask">{{ i18n.t(enforce() ? 'sa.pf.enforce.off.ask' : 'sa.pf.enforce.on.ask') }}</p>
            <div><label class="modal-label req" for="pfPass">{{ i18n.t('sa.my.password') }}</label><input id="pfPass" name="pfPass" type="password" autocomplete="current-password" class="modal-input" [ngModel]="password()" (ngModelChange)="password.set($event)" data-testid="sa-pf-f-password" /></div>
          }
          @default {
            <div><label class="modal-label" for="pfDays">{{ i18n.t('sa.pf.days') }}</label><input id="pfDays" name="pfDays" type="number" min="0" class="modal-input" [ngModel]="fValue()" (ngModelChange)="fValue.set($event)" data-testid="sa-pf-f-value" /></div>
          }
        }
        @if (formError()) { <p class="form-error" role="alert" data-testid="sa-pf-form-error">{{ formError() }}</p> }
      </div>
      <div slot="footer" class="flex gap-2 justify-end">
        <button type="button" class="modal-cancel-btn" (click)="editing.set(null)">{{ i18n.t('common.cancel') }}</button>
        <button type="button" class="btn-primary is-success" [disabled]="busy()" (click)="save()" data-testid="sa-pf-save">{{ i18n.t('common.save') }}</button>
      </div>
    </app-modal-dialog>
  `,
})
export class SaPlatformPage extends SaBase implements OnInit {
  protected readonly data = signal<Row>({});
  protected readonly editing = signal<Line | null>(null);
  protected readonly fValue = signal('');
  protected readonly password = signal('');
  protected readonly formError = signal('');

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.error.set('');
    try {
      this.data.set(await this.api.get('/admin/platform-settings'));
    } catch (e) {
      this.error.set(this.failed(e));
    }
    this.loading.set(false);
  }

  protected enforce(): boolean {
    return !!this.data()['enforce'];
  }

  protected lines(): Line[] {
    const d = this.data();
    const saved = ((d['saved'] ?? []) as string[]).map(String);
    const clear = (key: Key): MenuItem[] => (saved.includes(key) ? [{ id: 'clear', label: this.i18n.t('sa.pf.clear') }] : []);

    return [
      { key: 'contact_phone', label: this.i18n.t('sa.pf.phone'), value: text(d['contact_phone']) || '—', about: this.i18n.t('sa.pf.phone.about'), saved: saved.includes('contact_phone'), menu: [{ id: 'edit', label: this.i18n.t('sa.pf.change'), primary: true }, ...clear('contact_phone')] },
      { key: 'trial_days', label: this.i18n.t('sa.pf.trial'), value: this.i18n.t('sa.days', this.n(d['trial_days'])), about: this.i18n.t('sa.pf.trial.about'), saved: saved.includes('trial_days'), menu: [{ id: 'edit', label: this.i18n.t('sa.pf.change'), primary: true }, ...clear('trial_days')] },
      { key: 'grace_days', label: this.i18n.t('sa.pf.grace'), value: this.i18n.t('sa.days', this.n(d['grace_days'])), about: this.i18n.t('sa.pf.grace.about'), saved: saved.includes('grace_days'), menu: [{ id: 'edit', label: this.i18n.t('sa.pf.change'), primary: true }, ...clear('grace_days')] },
      { key: 'enforce', label: this.i18n.t('sa.pf.enforce'), value: this.i18n.t(this.enforce() ? 'sa.pf.enforce.on' : 'sa.pf.enforce.off'), about: this.i18n.t('sa.pf.enforce.about'), saved: saved.includes('enforce'), menu: [{ id: 'edit', label: this.i18n.t(this.enforce() ? 'sa.pf.enforce.switch.off' : 'sa.pf.enforce.switch.on'), primary: true, danger: !this.enforce() }, ...clear('enforce')] },
    ];
  }

  protected async picked(id: string, line: Line): Promise<void> {
    this.formError.set('');
    if (id === 'clear') {
      if (await this.act(() => this.api.put('/admin/platform-settings', { [line.key]: null }), this.i18n.t('sa.saved'))) await this.load();
      return;
    }
    this.password.set('');
    this.fValue.set(line.key === 'contact_phone' ? text(this.data()['contact_phone']) : text(this.data()[line.key]));
    this.editing.set(line);
  }

  protected async save(): Promise<void> {
    const line = this.editing();
    if (!line) return;
    let body: Row;
    if (line.key === 'enforce') {
      if (!this.password()) return this.formError.set(this.i18n.t('sa.err.password'));
      body = { enforce: !this.enforce(), password: this.password() };
    } else if (line.key === 'contact_phone') {
      body = { contact_phone: this.fValue().trim() };
    } else {
      const days = Number(String(this.fValue()).trim());
      const most = line.key === 'grace_days' ? 90 : 365;
      if (!Number.isInteger(days) || days < 0 || days > most) return this.formError.set(this.i18n.t('sa.pf.days.err', most));
      body = { [line.key]: days };
    }
    this.formError.set('');
    if (await this.act(() => this.api.put('/admin/platform-settings', body), this.i18n.t('sa.saved'))) {
      this.editing.set(null);
      await this.load();
    }
  }
}

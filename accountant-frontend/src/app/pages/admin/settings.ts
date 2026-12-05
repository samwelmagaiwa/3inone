import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { Row } from '../../core/admin/admin-api.service';
import { AuthService } from '../../core/auth.service';
import { ModalDialogComponent } from '../../shared/components/modal-dialog/modal-dialog';
import { MenuItem, RowMenuComponent } from '../../shared/components/row-menu/row-menu';
import { SaBase } from './sa-base';

const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

type Mode = 'password' | 'history' | null;

interface Setting {
  id: string;
  label: string;
  value: string;
  hint: string;
  menu: MenuItem[];
}

/**
 * Settings of the platform's owner (the phone's Settings, without the platform tiles that have their own pages): the language, who is
 * signed in, the password and the sign-in history. One row for each, with its three dots, never a stack of large cards.
 */
@Component({
  selector: 'app-sa-settings',
  imports: [FormsModule, RowMenuComponent, ModalDialogComponent],
  template: `
    <div class="ad ph-page" data-testid="sa-settings">
      <div class="table-scroll-container fit-page">
        <table class="grid-table g-grid">
          <thead>
            <tr>
              <th class="no-col">#</th>
              <th>{{ i18n.t('sa.set.setting') }}</th>
              <th>{{ i18n.t('sa.set.value') }}</th>
              <th>{{ i18n.t('sa.set.about') }}</th>
              <th class="text-right">{{ i18n.t('g.actions') }}</th>
            </tr>
          </thead>
          <tbody>
            @for (s of settings(); track s.id) {
              <tr [attr.data-testid]="'sa-set-' + s.id">
                <td class="no-col">{{ $index + 1 }}</td>
                <td class="font-bold">{{ s.label }}</td>
                <td class="g-long" [title]="s.value">{{ s.value }}</td>
                <td class="g-long ph-muted" [title]="s.hint">{{ s.hint }}</td>
                <td class="text-right"><app-row-menu [items]="orNone(s.menu)" [testid]="'sa-set-menu-' + s.id" (picked)="picked($event)" /></td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </div>

    <app-modal-dialog [show]="mode() !== null" [eyebrow]="i18n.t('nav.sa.settings')" [title]="i18n.t(mode() === 'history' ? 'sa.set.history' : 'sa.set.password')" [size]="mode() === 'history' ? 'lg' : 'md'" (close)="mode.set(null)">
      <div slot="body" class="space-y-3" data-testid="sa-set-modal">
        @if (mode() === 'password') {
          <div><label class="modal-label req" for="spCur">{{ i18n.t('pw.current') }}</label><input id="spCur" name="spCur" type="password" autocomplete="current-password" class="modal-input" [ngModel]="cur()" (ngModelChange)="cur.set($event)" data-testid="sa-pw-current" /></div>
          <div><label class="modal-label req" for="spNew">{{ i18n.t('cp.new') }}</label><input id="spNew" name="spNew" type="password" autocomplete="new-password" class="modal-input" [ngModel]="next()" (ngModelChange)="next.set($event)" data-testid="sa-pw-new" /></div>
          <div><label class="modal-label req" for="spAgain">{{ i18n.t('cp.confirm') }}</label><input id="spAgain" name="spAgain" type="password" autocomplete="new-password" class="modal-input" [ngModel]="again()" (ngModelChange)="again.set($event)" data-testid="sa-pw-again" /></div>
        } @else if (mode() === 'history') {
          <div class="table-scroll-container" data-testid="sa-set-history-list">
            <table class="grid-table g-grid">
              <thead><tr><th>{{ i18n.t('sa.pay.date') }}</th><th>{{ i18n.t('sa.set.ip') }}</th><th>{{ i18n.t('sa.set.device') }}</th></tr></thead>
              <tbody>
                @for (h of history(); track $index) {
                  <tr><td>{{ text(h['login_at']).slice(0, 16).replace('T', ' ') }}</td><td>{{ h['ip_address'] || '—' }}</td><td class="g-long" [title]="h['user_agent'] || h['device'] || ''">{{ h['device'] || h['user_agent'] || '—' }}</td></tr>
                } @empty {
                  <tr><td colspan="3" class="ph-muted" data-testid="sa-set-history-none">{{ i18n.t('sa.set.history.none') }}</td></tr>
                }
              </tbody>
            </table>
          </div>
        }
        @if (formError()) { <p class="form-error" role="alert" data-testid="sa-set-form-error">{{ formError() }}</p> }
      </div>
      <div slot="footer" class="flex gap-2 justify-end">
        <button type="button" class="modal-cancel-btn" (click)="mode.set(null)">{{ i18n.t(mode() === 'history' ? 'common.close' : 'common.cancel') }}</button>
        @if (mode() === 'password') { <button type="button" class="btn-primary is-success" [disabled]="busy()" (click)="changePassword()" data-testid="sa-pw-save">{{ i18n.t('common.save') }}</button> }
      </div>
    </app-modal-dialog>
  `,
})
export class SaSettingsPage extends SaBase implements OnInit {
  private readonly auth = inject(AuthService);

  protected readonly text = text;
  protected readonly mode = signal<Mode>(null);
  protected readonly formError = signal('');
  protected readonly cur = signal('');
  protected readonly next = signal('');
  protected readonly again = signal('');
  protected readonly history = signal<Row[]>([]);
  protected readonly lastLogin = signal('');

  ngOnInit(): void {
    void this.api.get('/auth/security').then((d) => this.lastLogin.set(text(d['last_login_at']))).catch(() => undefined).finally(() => this.loading.set(false));
  }

  protected settings(): Setting[] {
    const u = this.auth.user();
    const sw = this.i18n.lang() === 'sw';

    return [
      {
        id: 'language',
        label: this.i18n.t('sa.set.language'),
        value: sw ? 'Kiswahili' : 'English',
        hint: this.i18n.t('sa.set.language.hint'),
        menu: [{ id: 'lang_sw', label: 'Kiswahili', disabled: sw }, { id: 'lang_en', label: 'English', disabled: !sw }],
      },
      { id: 'account', label: this.i18n.t('sa.set.account'), value: [u?.name, u?.email, u?.phone].filter(Boolean).join(' · '), hint: this.i18n.t('sa.set.account.hint'), menu: [] },
      { id: 'password', label: this.i18n.t('sa.set.password'), value: '••••••••', hint: this.i18n.t('sa.set.password.hint'), menu: [{ id: 'password', label: this.i18n.t('sa.set.password.change'), primary: true }] },
      {
        id: 'history',
        label: this.i18n.t('sa.set.history'),
        value: this.lastLogin() ? this.day(this.lastLogin().slice(0, 10)) + ' ' + this.lastLogin().slice(11, 16) : '—',
        hint: this.i18n.t('sa.set.history.hint'),
        menu: [{ id: 'history', label: this.i18n.t('sa.set.history.view') }],
      },
    ];
  }

  protected async picked(id: string): Promise<void> {
    this.formError.set('');
    if (id === 'lang_sw') return this.i18n.setLang('sw');
    if (id === 'lang_en') return this.i18n.setLang('en');
    if (id === 'password') {
      this.cur.set('');
      this.next.set('');
      this.again.set('');
      return this.mode.set('password');
    }
    if (id === 'history') {
      this.history.set([]);
      if (await this.act(async () => this.history.set(((await this.api.get('/auth/login-history', { limit: 20 })) as unknown as Row[]) ?? []))) this.mode.set('history');
    }
  }

  protected async changePassword(): Promise<void> {
    if (!this.cur() || !this.next()) return this.formError.set(this.i18n.t('pw.err.current'));
    if (this.next().length < 8) return this.formError.set(this.i18n.t('cp.err.short'));
    if (this.next() !== this.again()) return this.formError.set(this.i18n.t('cp.err.match'));
    if (this.next() === this.cur()) return this.formError.set(this.i18n.t('pw.err.same'));
    this.formError.set('');
    if (await this.act(() => this.api.post('/auth/change-password', { current_password: this.cur(), new_password: this.next(), new_password_confirmation: this.again() }), this.i18n.t('cp.done'))) this.mode.set(null);
  }
}

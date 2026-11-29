import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/auth.service';
import { serverMessage } from '../../core/format';
import { I18nService } from '../../core/i18n.service';

/**
 * The first sign-in with a password the owner gave: the person chooses their own before any page opens (the phone's
 * ForcePasswordChangeScreen does the same). The server clears the "must change" flag once it is saved.
 */
@Component({
  selector: 'app-change-password',
  imports: [FormsModule],
  template: `
    <div class="cp-wrap">
      <form class="cp-card" (ngSubmit)="save()" data-testid="cp-page">
        <h1>{{ i18n.t('cp.title') }}</h1>
        <p class="cp-sub">{{ i18n.t('cp.sub') }}</p>
        @if (auth.user(); as u) { <p class="cp-who">{{ u.name }} · {{ u.email }}</p> }
        <label>{{ i18n.t('cp.current') }}<input class="modal-input" type="password" name="cur" [(ngModel)]="current" autocomplete="current-password" data-testid="cp-current" /></label>
        <label>{{ i18n.t('cp.new') }}<input class="modal-input" type="password" name="new" [(ngModel)]="next" autocomplete="new-password" data-testid="cp-new" /></label>
        <label>{{ i18n.t('cp.confirm') }}<input class="modal-input" type="password" name="again" [(ngModel)]="again" autocomplete="new-password" data-testid="cp-again" /></label>
        @if (problem()) { <p class="cp-bad" role="alert" data-testid="cp-problem">{{ problem() }}</p> }
        <button type="submit" class="btn-primary is-success cp-btn" [disabled]="busy()" data-testid="cp-save">{{ busy() ? i18n.t('common.saving') : i18n.t('cp.save') }}</button>
        <button type="button" class="cp-link" (click)="auth.logout()" data-testid="cp-signout">{{ i18n.t('cp.signout') }}</button>
      </form>
    </div>
  `,
  styles: [
    `
      .cp-wrap { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 16px; background: linear-gradient(160deg, #0b2f3a, #0e3a47 60%, #12485a); }
      .cp-card { width: 100%; max-width: 420px; display: grid; gap: 12px; padding: 26px 24px; border-radius: 12px; background: rgba(255, 255, 255, 0.08); border: 1px solid rgba(255, 255, 255, 0.18); color: #fff; }
      h1 { margin: 0; font-size: 22px; font-weight: 900; }
      .cp-sub { margin: 0; font-size: 14px; color: rgba(255, 255, 255, 0.78); }
      .cp-who { margin: 0; font-size: 13px; font-weight: 700; color: #9af0d6; }
      label { display: grid; gap: 4px; font-size: 12px; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; color: rgba(255, 255, 255, 0.8); }
      .cp-bad { margin: 0; color: #ffa3a3; font-weight: 700; font-size: 14px; }
      .cp-btn { padding: 12px; font-size: 15px; justify-content: center; }
      .cp-link { background: none; border: 0; color: rgba(255, 255, 255, 0.7); text-decoration: underline; cursor: pointer; font-weight: 700; }
    `,
  ],
})
export class ChangePasswordPage {
  protected readonly auth = inject(AuthService);
  protected readonly i18n = inject(I18nService);
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);

  protected current = '';
  protected next = '';
  protected again = '';
  protected readonly busy = signal(false);
  protected readonly problem = signal('');

  protected async save(): Promise<void> {
    this.problem.set('');
    if (!this.current) return this.problem.set(this.i18n.t('cp.err.current'));
    if (this.next.length < 8) return this.problem.set(this.i18n.t('cp.err.short'));
    if (this.next !== this.again) return this.problem.set(this.i18n.t('cp.err.match'));
    if (this.next === this.current) return this.problem.set(this.i18n.t('cp.err.same'));
    this.busy.set(true);
    try {
      await firstValueFrom(
        this.http.post(`${environment.apiUrl}/auth/change-password`, { current_password: this.current, new_password: this.next, new_password_confirmation: this.again }),
      );
      this.auth.passwordChanged();
      await this.router.navigate(['/']);
    } catch (e) {
      this.problem.set(serverMessage(e) ?? this.i18n.t('pl.error'));
    } finally {
      this.busy.set(false);
    }
  }
}

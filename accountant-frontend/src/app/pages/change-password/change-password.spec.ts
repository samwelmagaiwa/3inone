import { TestBed } from '@angular/core/testing';
import { Router, UrlTree } from '@angular/router';

import { environment } from '../../../environments/environment';
import { authGuard, mustChangeGuard } from '../../core/auth.guard';
import { toSessionUser } from '../../core/auth.service';
import { byTestId, configure, settle, text } from '../../testing';
import { ChangePasswordPage } from './change-password';

const run = (guard: typeof authGuard) => TestBed.runInInjectionContext(() => guard({} as never, {} as never));
const type = (el: HTMLElement, id: string, v: string) => {
  const box = byTestId(el, id) as HTMLInputElement;
  box.value = v;
  box.dispatchEvent(new Event('input'));
};

describe('first sign-in: choose your own password (as on the phone)', () => {
  it('reads the flag the server sends at sign-in', () => {
    expect(toSessionUser({ token: 't', user: { id: 1, name: 'Aniter', email: 'a@x.test', role: 'accountant', must_change_password: true } }).mustChangePassword).toBe(true);
    expect(toSessionUser({ token: 't', user: { id: 1, name: 'Mary', email: 'm@x.test', role: 'admin' } }).mustChangePassword).toBe(false);
  });

  it('sends someone who still has the first password to the page, and nobody else', () => {
    configure({ role: 'accountant', services: ['salon'], mustChangePassword: true });
    expect((run(authGuard) as UrlTree).toString()).toBe('/change-password');
    expect(run(mustChangeGuard)).toBe(true);

    TestBed.resetTestingModule();
    configure({ role: 'accountant', services: ['salon'], mustChangePassword: false });
    expect(run(authGuard)).toBe(true);
    expect((run(mustChangeGuard) as UrlTree).toString()).toBe('/');
  });

  it('checks the form, saves through the server, clears the flag and opens the app', async () => {
    const h = configure({ role: 'accountant', services: ['salon'], mustChangePassword: true });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(ChangePasswordPage);
    fixture.detectChanges();
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;

    type(el, 'cp-current', 'ANITERAN');
    type(el, 'cp-new', 'short');
    type(el, 'cp-again', 'short');
    await settle(fixture);
    (byTestId(el, 'cp-save') as HTMLButtonElement).click();
    await settle(fixture);
    expect(text(byTestId(el, 'cp-problem') as HTMLElement)).toContain('8 or more');

    type(el, 'cp-new', 'Mpya2026!');
    type(el, 'cp-again', 'Mpya2026!');
    await settle(fixture);
    (byTestId(el, 'cp-save') as HTMLButtonElement).click();
    await settle(fixture);
    const req = h.http.expectOne(`${environment.apiUrl}/auth/change-password`);
    expect(req.request.body).toEqual({ current_password: 'ANITERAN', new_password: 'Mpya2026!', new_password_confirmation: 'Mpya2026!' });
    req.flush({ success: true });
    await settle(fixture);
    expect(h.auth.user()?.mustChangePassword).toBe(false);
    expect(navigate).toHaveBeenCalledWith(['/']);
  });
});

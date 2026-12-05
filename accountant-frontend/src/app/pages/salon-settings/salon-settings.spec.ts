import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { configure, byTestId, settle } from '../../testing';
import { SWITCHES, SalonSettingsPage, loyaltyBody, on } from './salon-settings';

describe('salon settings page', () => {
  it('reads a switch however the server writes it', () => {
    expect(on(true)).toBe(true);
    expect(on(1)).toBe(true);
    expect(on('1')).toBe(true);
    expect(on(0)).toBe(false);
    expect(on(undefined)).toBe(false);
  });

  it('every switch saves the field the phone saves', () => {
    expect(SWITCHES.map((s) => s.field)).toEqual(['rebook_enabled', 'appointment_reminders', 'feedback_sms', 'daily_summary', 'online_booking']);
  });

  it('sends the loyalty numbers as whole numbers, with the phone\'s fall-backs', () => {
    expect(loyaltyBody('1,000', '50', '5')).toEqual({ per: 1000, value: 50, referral: 5 });
    expect(loyaltyBody('', '', '')).toEqual({ per: 1, value: 0, referral: 0 });
  });

  it('the web sign-out time is a row of its own: it is saved for the salon and put in force at once', async () => {
    localStorage.removeItem('idle_minutes');
    const h = configure({});
    const fixture = TestBed.createComponent(SalonSettingsPage);
    fixture.detectChanges();
    h.http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/inventory/salon/settings')).flush({ data: { idle_minutes: 10, cancel_hours: 0 } });
    await settle(fixture);
    h.http.expectOne((r) => r.url.endsWith('/inventory/salon/loyalty/settings')).flush({ data: {} });
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    const input = byTestId(el, 'set-idle') as HTMLInputElement;
    expect(input.value).toBe('10');

    input.value = '45';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const saving = (fixture.componentInstance as unknown as { saveIdle(): Promise<void> }).saveIdle();
    const put = h.http.expectOne((r) => r.method === 'PUT' && r.url.endsWith('/inventory/salon/settings'));
    expect(put.request.body).toEqual({ idle_minutes: 45 });
    put.flush({ data: { idle_minutes: 45 } });
    await saving;
    await settle(fixture);
    expect(localStorage.getItem('idle_minutes')).toBe('45');
    localStorage.removeItem('idle_minutes');
  });

  it('a time outside the allowed range is refused before asking the server', async () => {
    const h = configure({});
    const fixture = TestBed.createComponent(SalonSettingsPage);
    fixture.detectChanges();
    h.http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/inventory/salon/settings')).flush({ data: { idle_minutes: 10 } });
    await settle(fixture);
    h.http.expectOne((r) => r.url.endsWith('/inventory/salon/loyalty/settings')).flush({ data: {} });
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    const input = byTestId(el, 'set-idle') as HTMLInputElement;
    input.value = '1';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await (fixture.componentInstance as unknown as { saveIdle(): Promise<void> }).saveIdle();
    await settle(fixture);
    h.http.expectNone((r) => r.method === 'PUT');
    expect(byTestId(el, 'set-problem')).not.toBeNull();
  });
});

import { TestBed } from '@angular/core/testing';

import { environment } from '../../../environments/environment';
import { NAV } from '../../core/nav';
import { byTestId, configure, settle, text, user } from '../../testing';
import { SmsUsagePage, readSmsTexts, readSmsUsage, smsBadge } from './sms-usage';

const API = environment.apiUrl;
const ANSWER = {
  data: {
    business_name: "MARY'S BEAUTY EMPIRE",
    used: 3, limit: 2941, remaining: 2938, percent: 0, blocked: false, warned: false,
    today_messages: 1, today_parts: 3, week_messages: 1, week_parts: 3, month_messages: 1, month_parts: 3, total_messages: 1, total_parts: 3,
    counter_started_at: '2026-12-01T09:28:05+00:00', counted_in: 'parts',
    own_account: true, sender: 'MARY BEAUTY', last_sent_at: '2026-12-01T10:00:00+00:00', last_error: null,
    log_days: 3,
    recent: [{ id: 9, to: '255789774114', message: 'Asante kwa kutembelea', parts: 3, sender: 'MARY BEAUTY', sent_at: '2026-12-01T10:00:00+00:00' }],
  },
};

async function open(answer: object = ANSWER) {
  const h = configure({ role: 'admin', services: ['salon'], permissions: ['__all__'] });
  const fixture = TestBed.createComponent(SmsUsagePage);
  fixture.detectChanges();
  h.http.expectOne((r) => r.method === 'GET' && r.url === `${API}/business/sms-usage` && r.params.get('texts') === '1').flush(answer);
  await settle(fixture);

  return { h, fixture, el: fixture.nativeElement as HTMLElement };
}

describe('sms counter', () => {
  it('reads the counter in SMS parts, as the provider bills them, and an odd answer as none', () => {
    const u = readSmsUsage(ANSWER)!;
    expect([u.used, u.limit, u.remaining, u.today, u.total, u.ownAccount, u.sender]).toEqual([3, 2941, 2938, 3, 3, true, 'MARY BEAUTY']);
    expect(smsBadge(u)).toBe('3/2941');
    expect(smsBadge({ ...u, limit: null })).toBe('3');
    expect(readSmsUsage(null)).toBeNull();
    expect(readSmsUsage({ data: {} })).toBeNull();
    expect(readSmsTexts({ data: { recent: 'x' } })).toEqual([]);
  });

  it('is in the menu for the business owner only, as on the phone', () => {
    const item = NAV.find((n) => n.key === 'sms_usage')!;
    const { auth } = configure({ role: 'admin', services: ['salon'] });
    expect(item.allowed(auth)).toBe(true);
    auth.user.set(user({ role: 'accountant', services: ['salon'] }));
    expect(item.allowed(auth)).toBe(false);
  });

  it('shows the counter since its fresh start, the figures, her own account and name, and the texts', async () => {
    const { el } = await open();
    expect(text(byTestId(el, 'sms-used')!)).toContain('3/2941');
    expect(text(byTestId(el, 'sms-used-since')!)).toContain('since');
    // four columns: what | SMS | what | SMS
    expect(byTestId(el, 'sms-figures')!.querySelectorAll('thead th').length).toBe(4);
    expect(text(byTestId(el, 'sms-left')!)).toContain('2938');
    expect(text(byTestId(el, 'sms-today')!)).toContain('3');
    expect(text(byTestId(el, 'sms-account')!)).toContain('Your own SMS account');
    expect(text(byTestId(el, 'sms-sender')!)).toContain('MARY BEAUTY');
    expect(text(byTestId(el, 'sms-text-9')!)).toContain('Asante kwa kutembelea');
    expect(byTestId(el, 'sms-blocked')).toBeNull();
  });

  it('says when the limit is used up and why the last SMS was refused', async () => {
    const { el } = await open({ data: { ...ANSWER.data, used: 2941, remaining: 0, percent: 100, blocked: true, last_error: 'Salio limeisha / No balance', recent: [] } });
    expect(byTestId(el, 'sms-blocked')).not.toBeNull();
    expect(text(byTestId(el, 'sms-error')!)).toContain('No balance');
    expect(byTestId(el, 'sms-texts-empty')).not.toBeNull();
  });
});

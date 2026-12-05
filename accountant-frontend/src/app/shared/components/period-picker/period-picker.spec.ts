import { TestBed } from '@angular/core/testing';

import { dayOf } from '../../../core/format';
import { byTestId, configure, settle, text } from '../../../testing';
import { PeriodPick, PeriodPickerComponent, periodOf } from './period-picker';

async function open(mode: 'day' | 'week' | 'month' | 'year' = 'day', date = dayOf(new Date())) {
  configure({ role: 'admin', services: ['salon'] });
  const fixture = TestBed.createComponent(PeriodPickerComponent);
  fixture.componentRef.setInput('mode', mode);
  fixture.componentRef.setInput('date', date);
  const picks: PeriodPick[] = [];
  fixture.componentInstance.picked.subscribe((p) => picks.push(p));
  await settle(fixture);
  const el = fixture.nativeElement as HTMLElement;
  (byTestId(el, 'pp-field') as HTMLButtonElement).click();
  await settle(fixture);
  return { fixture, el, picks };
}

describe('one date field for every period', () => {
  it('a date read as its day, week (Monday to Sunday), month or year', () => {
    expect(periodOf('day', '2026-12-03')).toEqual(['2026-12-03', '2026-12-03']);
    expect(periodOf('week', '2026-12-03')).toEqual(['2026-11-30', '2026-12-06']);
    expect(periodOf('month', '2026-02-10')).toEqual(['2026-02-01', '2026-02-28']);
    expect(periodOf('year', '2026-07-01')).toEqual(['2026-01-01', '2026-12-31']);
  });

  it('one tap opens one calendar: a day, a week, a month or a year, and the quick choices', async () => {
    const { fixture, el, picks } = await open('day', '2026-03-11');
    expect(byTestId(el, 'pp-panel')).toBeTruthy();
    (byTestId(el, 'pp-day-2026-03-04') as HTMLButtonElement).click();
    expect(picks.pop()).toEqual({ mode: 'day', date: '2026-03-04' });
    await settle(fixture);
    expect(byTestId(el, 'pp-panel')).toBeNull();

    (byTestId(el, 'pp-field') as HTMLButtonElement).click();
    await settle(fixture);
    (byTestId(el, 'pp-mode-week') as HTMLButtonElement).click();
    await settle(fixture);
    (byTestId(el, 'pp-day-2026-03-12') as HTMLButtonElement).click();
    expect(picks.pop()).toEqual({ mode: 'week', date: '2026-03-12' });

    (byTestId(el, 'pp-field') as HTMLButtonElement).click();
    await settle(fixture);
    (byTestId(el, 'pp-mode-month') as HTMLButtonElement).click();
    await settle(fixture);
    (byTestId(el, 'pp-month-2026-02') as HTMLButtonElement).click();
    expect(picks.pop()).toEqual({ mode: 'month', date: '2026-02-01' });

    (byTestId(el, 'pp-field') as HTMLButtonElement).click();
    await settle(fixture);
    (byTestId(el, 'pp-quick-kd.q.today') as HTMLButtonElement).click();
    expect(picks.pop()).toEqual({ mode: 'day', date: dayOf(new Date()) });
  });

  it('nothing after today can be picked', async () => {
    const { el } = await open();
    const tomorrow = dayOf(new Date(Date.now() + 86_400_000));
    const cell = byTestId(el, 'pp-day-' + tomorrow) as HTMLButtonElement | null;
    if (cell) expect(cell.disabled).toBe(true);
    expect((byTestId(el, 'pp-next') as HTMLButtonElement).disabled).toBe(true);
  });

  it('the field says what is chosen', async () => {
    configure({ role: 'admin', services: ['salon'] });
    const fixture = TestBed.createComponent(PeriodPickerComponent);
    fixture.componentRef.setInput('mode', 'year');
    fixture.componentRef.setInput('date', '2025-06-01');
    await settle(fixture);
    expect(text(byTestId(fixture.nativeElement, 'pp-field')!)).toContain('2025');
  });
});

describe('the calendar is never see-through or under the table', () => {
  it('a dimmed field (no period picked) dims only the field, never the whole picker with its calendar', async () => {
    const { GDates } = await import('../../../pages/groups/g-dates');
    configure({ role: 'admin', services: ['salon'] });
    const fixture = TestBed.createComponent(GDates);
    fixture.componentRef.setInput('on', false);
    await settle(fixture);
    const picker = (fixture.nativeElement as HTMLElement).querySelector('app-period-picker') as HTMLElement;

    expect(getComputedStyle(picker).opacity).not.toBe('0.7');
    expect(getComputedStyle(picker).getPropertyValue('--pp-field-opacity')).toBe('0.7');
  });
});

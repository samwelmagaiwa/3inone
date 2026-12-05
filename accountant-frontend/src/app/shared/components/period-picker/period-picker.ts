import { Component, ElementRef, HostListener, computed, inject, input, output, signal } from '@angular/core';

import { dayOf } from '../../../core/format';
import { I18nService } from '../../../core/i18n.service';

export type PeriodMode = 'day' | 'week' | 'month' | 'year';
export interface PeriodPick { mode: PeriodMode; date: string }

/** The first and the last day of the day, week (Monday to Sunday), month or year that [date] (yyyy-mm-dd) falls in. */
export function periodOf(mode: PeriodMode, date: string): [string, string] {
  const d = new Date(`${date}T12:00:00`);
  if (mode === 'day') return [date, date];
  if (mode === 'week') {
    const monday = new Date(d);
    monday.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    return [dayOf(monday), dayOf(sunday)];
  }
  if (mode === 'month') return [dayOf(new Date(d.getFullYear(), d.getMonth(), 1)), dayOf(new Date(d.getFullYear(), d.getMonth() + 1, 0))];
  return [`${d.getFullYear()}-01-01`, `${d.getFullYear()}-12-31`];
}

interface Cell { date: string; day: number; inMonth: boolean; future: boolean }

/**
 * One date field for every period: it shows what is chosen ("Thursday, 3 December 2026", "30 Nov – 6 Dec 2026", "December 2026",
 * "2026") and one tap opens one calendar. On it: Day, Week, Month or Year; the quick choices (today, yesterday, this week, this month,
 * this year); and the calendar itself, where a tap picks a day, a whole week (its row), a month or a year. Nothing after today.
 */
@Component({
  selector: 'app-period-picker',
  template: `
    <button type="button" class="pp-field" (click)="toggle()" [attr.aria-expanded]="open()" aria-haspopup="dialog" data-testid="pp-field">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>
      <span class="pp-text">{{ title() }}</span>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
    </button>
    @if (open()) {
      <div class="pp-panel" role="dialog" [attr.aria-label]="i18n.t('kd.pick')" [style.top.px]="top()" [style.left.px]="left()" data-testid="pp-panel">
        <div class="pp-modes" role="tablist">
          @for (m of modes; track m) {
            <button type="button" role="tab" [class.on]="view() === m" (click)="setView(m)" [attr.data-testid]="'pp-mode-' + m">{{ i18n.t('kd.mode.' + m) }}</button>
          }
        </div>
        <div class="pp-quick">
          @for (q of quick(); track q.key) {
            <button type="button" [class.on]="q.on" (click)="choose(q.mode, q.date)" [attr.data-testid]="'pp-quick-' + q.key">{{ i18n.t(q.key) }}</button>
          }
        </div>
        <div class="pp-head">
          <button type="button" class="pp-arrow" (click)="page(-1)" [attr.aria-label]="i18n.t('kd.prev')" data-testid="pp-prev">‹</button>
          <b>{{ pageTitle() }}</b>
          <button type="button" class="pp-arrow" (click)="page(1)" [disabled]="!canPage()" [attr.aria-label]="i18n.t('kd.next')" data-testid="pp-next">›</button>
        </div>
        @if (view() === 'day' || view() === 'week') {
          <div class="pp-grid pp-days" [class.pp-weeks]="view() === 'week'">
            @for (w of weekdays(); track $index) { <span class="pp-wd">{{ w }}</span> }
            @for (row of weeks(); track row[0].date) {
              <div class="pp-row" [class.on]="view() === 'week' && rowOn(row)">
                @for (c of row; track c.date) {
                  <button type="button" class="pp-cell" [class.out]="!c.inMonth" [class.today]="c.date === today" [class.on]="view() === 'day' && c.date === chosenDay()"
                    [disabled]="c.future" (click)="choose(view(), c.date)" [attr.data-testid]="'pp-day-' + c.date">{{ c.day }}</button>
                }
              </div>
            }
          </div>
        } @else if (view() === 'month') {
          <div class="pp-grid pp-months">
            @for (m of months(); track m.date) {
              <button type="button" class="pp-cell" [class.on]="m.on" [class.today]="m.now" [disabled]="m.future" (click)="choose('month', m.date)" [attr.data-testid]="'pp-month-' + m.date.slice(0, 7)">{{ m.label }}</button>
            }
          </div>
        } @else {
          <div class="pp-grid pp-months">
            @for (y of years(); track y.year) {
              <button type="button" class="pp-cell" [class.on]="y.on" [class.today]="y.now" [disabled]="y.future" (click)="choose('year', y.year + '-01-01')" [attr.data-testid]="'pp-year-' + y.year">{{ y.year }}</button>
            }
          </div>
        }
      </div>
    }
  `,
  styles: [`
    :host { position: relative; display: inline-block; }
    .pp-field { display: inline-flex; align-items: center; gap: 8px; min-width: 240px; height: 38px; padding: 0 12px; border: 1px solid #cbd5e1; border-radius: 10px; background: #fff; color: #0f172a; font-size: 13.5px; font-weight: 800; cursor: pointer; white-space: nowrap; }
    .pp-field { opacity: var(--pp-field-opacity, 1); }
    .pp-field:hover { border-color: #1d4ed8; }
    .pp-text { flex: 1; text-align: left; }
    .pp-panel { position: fixed; z-index: 1000; width: 320px; padding: 10px; border: 1px solid #cbd5e1; border-radius: 12px; background: #fff; color: #0f172a; box-shadow: 0 16px 40px -12px rgba(15, 23, 42, .45); display: grid; gap: 8px; }
    .pp-modes { display: grid; grid-template-columns: repeat(4, 1fr); gap: 2px; padding: 2px; border-radius: 10px; background: #eef2f7; }
    .pp-modes button { padding: 6px 0; border-radius: 8px; font-size: 12.5px; font-weight: 800; color: #475569; cursor: pointer; }
    .pp-modes button.on { background: #1d4ed8; color: #fff; }
    .pp-quick { display: flex; flex-wrap: wrap; gap: 4px; }
    .pp-quick button { padding: 4px 9px; border: 1px solid #cbd5e1; border-radius: 99px; font-size: 11.5px; font-weight: 700; color: #334155; cursor: pointer; }
    .pp-quick button.on { border-color: #1d4ed8; background: #eff6ff; color: #1d4ed8; }
    .pp-head { display: flex; align-items: center; justify-content: space-between; }
    .pp-arrow { width: 32px; height: 30px; border-radius: 8px; font-size: 20px; font-weight: 900; cursor: pointer; }
    .pp-arrow:hover:not(:disabled) { background: #eef2ff; }
    .pp-arrow:disabled { opacity: .3; cursor: not-allowed; }
    .pp-days { display: grid; grid-template-columns: repeat(7, 1fr); gap: 2px; }
    .pp-row { display: contents; }
    .pp-wd { text-align: center; font-size: 10.5px; font-weight: 800; color: #94a3b8; text-transform: uppercase; padding: 2px 0; }
    .pp-cell { height: 34px; border-radius: 8px; font-size: 13px; font-weight: 700; cursor: pointer; }
    .pp-cell:hover:not(:disabled) { background: #eef2ff; }
    .pp-cell.out { color: #94a3b8; }
    .pp-cell.today { box-shadow: inset 0 0 0 1.5px #1d4ed8; }
    .pp-cell.on, .pp-row.on .pp-cell { background: #1d4ed8 !important; color: #fff; }
    .pp-cell:disabled { opacity: .3; cursor: not-allowed; }
    .pp-weeks .pp-row:hover .pp-cell:not(:disabled) { background: #dbeafe; }
    .pp-months { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; }
    .pp-months .pp-cell { height: 40px; }
    :host-context(.theme-phone) .pp-field { background: rgba(255,255,255,.08); border-color: rgba(255,255,255,.25); color: #fff; }
    :host-context(.theme-phone) .pp-panel { background: #0f3a48; border-color: rgba(255,255,255,.2); color: #fff; }
    :host-context(.theme-phone) .pp-modes { background: rgba(255,255,255,.08); }
    :host-context(.theme-phone) .pp-modes button { color: rgba(255,255,255,.8); }
    :host-context(.theme-phone) .pp-modes button.on, :host-context(.theme-phone) .pp-cell.on, :host-context(.theme-phone) .pp-row.on .pp-cell { background: #20b8ce !important; color: #04202a; }
    :host-context(.theme-phone) .pp-quick button { border-color: rgba(255,255,255,.25); color: #fff; }
    :host-context(.theme-phone) .pp-quick button.on { border-color: #20b8ce; background: rgba(32,184,206,.18); color: #7fe3f2; }
    :host-context(.theme-phone) .pp-cell:hover:not(:disabled), :host-context(.theme-phone) .pp-arrow:hover:not(:disabled), :host-context(.theme-phone) .pp-weeks .pp-row:hover .pp-cell:not(:disabled) { background: rgba(255,255,255,.12); }
    :host-context(.theme-phone) .pp-cell.out { color: rgba(255,255,255,.4); }
    :host-context(.theme-phone) .pp-cell.today { box-shadow: inset 0 0 0 1.5px #20b8ce; }
  `],
})
export class PeriodPickerComponent {
  protected readonly i18n = inject(I18nService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** What is chosen: a kind of period and one date in it. */
  readonly mode = input<PeriodMode>('day');
  readonly date = input<string>(dayOf(new Date()));
  readonly picked = output<PeriodPick>();

  protected readonly today = dayOf(new Date());
  protected readonly modes: PeriodMode[] = ['day', 'week', 'month', 'year'];
  protected readonly open = signal(false);
  protected readonly view = signal<PeriodMode>('day');
  /** The month (yyyy-mm-01), the year or the first of twelve years the calendar shows. */
  protected readonly cursor = signal(this.today);
  protected readonly top = signal(0);
  protected readonly left = signal(0);

  protected readonly title = computed(() => {
    const loc = this.i18n.locale();
    const [from, to] = periodOf(this.mode(), this.date());
    const at = (d: string) => new Date(`${d}T12:00:00`);
    switch (this.mode()) {
      case 'day':
        return at(from).toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      case 'week':
        return `${at(from).toLocaleDateString(loc, { day: 'numeric', month: 'short' })} – ${at(to).toLocaleDateString(loc, { day: 'numeric', month: 'short', year: 'numeric' })}`;
      case 'month':
        return at(from).toLocaleDateString(loc, { month: 'long', year: 'numeric' });
      default:
        return from.slice(0, 4);
    }
  });

  protected readonly chosenDay = computed(() => (this.mode() === 'day' ? this.date() : ''));

  protected readonly quick = computed(() => {
    const y = new Date(Date.now() - 86_400_000);
    const is = (m: PeriodMode, d: string) => this.mode() === m && periodOf(m, this.date())[0] === periodOf(m, d)[0];
    return [
      { key: 'kd.q.today', mode: 'day' as PeriodMode, date: this.today, on: is('day', this.today) },
      { key: 'kd.q.yesterday', mode: 'day' as PeriodMode, date: dayOf(y), on: is('day', dayOf(y)) },
      { key: 'kd.q.week', mode: 'week' as PeriodMode, date: this.today, on: is('week', this.today) },
      { key: 'kd.q.month', mode: 'month' as PeriodMode, date: this.today, on: is('month', this.today) },
      { key: 'kd.q.year', mode: 'year' as PeriodMode, date: this.today, on: is('year', this.today) },
    ];
  });

  protected readonly weekdays = computed(() => {
    const monday = new Date(2024, 0, 1, 12); // a Monday
    return Array.from({ length: 7 }, (_, i) => new Date(monday.getTime() + i * 86_400_000).toLocaleDateString(this.i18n.locale(), { weekday: 'short' }).slice(0, 3));
  });

  /** The weeks (Monday first) of the month shown. */
  protected readonly weeks = computed<Cell[][]>(() => {
    const c = new Date(`${this.cursor()}T12:00:00`);
    const first = new Date(c.getFullYear(), c.getMonth(), 1, 12);
    const start = new Date(first);
    start.setDate(1 - ((first.getDay() + 6) % 7));
    const rows: Cell[][] = [];
    const d = new Date(start);
    do {
      const row: Cell[] = [];
      for (let i = 0; i < 7; i++) {
        const iso = dayOf(d);
        row.push({ date: iso, day: d.getDate(), inMonth: d.getMonth() === c.getMonth(), future: iso > this.today });
        d.setDate(d.getDate() + 1);
      }
      rows.push(row);
    } while (d.getMonth() === c.getMonth());
    return rows;
  });

  protected readonly months = computed(() => {
    const year = Number(this.cursor().slice(0, 4));
    const chosen = this.mode() === 'month' ? this.date().slice(0, 7) : '';
    return Array.from({ length: 12 }, (_, i) => {
      const date = dayOf(new Date(year, i, 1));
      return { date, label: new Date(year, i, 1).toLocaleDateString(this.i18n.locale(), { month: 'short' }), on: date.slice(0, 7) === chosen, now: date.slice(0, 7) === this.today.slice(0, 7), future: date > this.today };
    });
  });

  protected readonly years = computed(() => {
    const last = Number(this.cursor().slice(0, 4));
    const chosen = this.mode() === 'year' ? Number(this.date().slice(0, 4)) : 0;
    const now = Number(this.today.slice(0, 4));
    return Array.from({ length: 12 }, (_, i) => last - 11 + i).map((year) => ({ year, on: year === chosen, now: year === now, future: year > now }));
  });

  protected readonly pageTitle = computed(() => {
    const c = new Date(`${this.cursor()}T12:00:00`);
    if (this.view() === 'day' || this.view() === 'week') return c.toLocaleDateString(this.i18n.locale(), { month: 'long', year: 'numeric' });
    if (this.view() === 'month') return String(c.getFullYear());
    return `${c.getFullYear() - 11} – ${c.getFullYear()}`;
  });

  protected readonly canPage = computed(() => {
    const c = this.cursor();
    if (this.view() === 'day' || this.view() === 'week') return c.slice(0, 7) < this.today.slice(0, 7);
    return c.slice(0, 4) < this.today.slice(0, 4);
  });

  protected rowOn(row: Cell[]): boolean {
    return this.mode() === 'week' && row[0].date === periodOf('week', this.date())[0];
  }

  protected toggle(): void {
    if (this.open()) {
      this.open.set(false);
      return;
    }
    this.view.set(this.mode());
    this.cursor.set(this.mode() === 'year' ? this.date() : this.date());
    const r = this.host.nativeElement.getBoundingClientRect();
    const width = 320;
    this.left.set(Math.max(8, Math.min(r.left, window.innerWidth - width - 8)));
    this.top.set(r.bottom + 6);
    this.open.set(true);
  }

  protected setView(m: PeriodMode): void {
    this.view.set(m);
  }

  /** A month, a year or twelve years back or forward in the calendar. */
  protected page(by: number): void {
    const c = new Date(`${this.cursor()}T12:00:00`);
    if (this.view() === 'day' || this.view() === 'week') c.setMonth(c.getMonth() + by, 1);
    else if (this.view() === 'month') c.setFullYear(c.getFullYear() + by, 0, 1);
    else c.setFullYear(c.getFullYear() + 12 * by, 0, 1);
    const next = dayOf(c);
    this.cursor.set(next > this.today ? this.today : next);
  }

  protected choose(mode: PeriodMode, date: string): void {
    this.open.set(false);
    this.picked.emit({ mode, date: date > this.today ? this.today : date });
  }

  @HostListener('document:click', ['$event'])
  protected outside(e: MouseEvent): void {
    if (this.open() && !this.host.nativeElement.contains(e.target as Node)) this.open.set(false);
  }

  @HostListener('document:keydown.escape')
  protected escape(): void {
    this.open.set(false);
  }

  @HostListener('window:resize')
  protected resized(): void {
    this.open.set(false);
  }
}

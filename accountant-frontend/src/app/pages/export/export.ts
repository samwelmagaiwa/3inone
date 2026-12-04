import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/auth.service';
import { ExportSheet, SheetColumn, downloadXlsx } from '../../core/export';
import { dayLabel, dayOf, serverMessage } from '../../core/format';
import { I18nService } from '../../core/i18n.service';
import { PeriodMode, PeriodPick, PeriodPickerComponent, periodOf } from '../../shared/components/period-picker/period-picker';
import { MenuItem, RowMenuComponent } from '../../shared/components/row-menu/row-menu';

export const EXPORT_TYPES = ['sales', 'expenses', 'payroll', 'stylists', 'profit-loss', 'tax', 'cashbook'] as const;
export type ExportType = (typeof EXPORT_TYPES)[number];

/** The right each report needs (the same ones the server checks, so a chip is shown only when the file would be given). */
export const EXPORT_RIGHTS: Record<ExportType, string> = {
  sales: 'inv_salon_money',
  expenses: 'inv_view_expenses',
  payroll: 'inv_salon_payroll',
  stylists: 'inv_salon_stylists',
  'profit-loss': 'inv_salon_profit',
  tax: 'inv_salon_money',
  cashbook: 'inv_salon_cashbook',
};

export type ExportPeriod = 'today' | 'month' | 'last';

export const EXPORT_FORMATS = ['pdf', 'xlsx', 'csv'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

/** A report the server gave as data, made into a workbook sheet: the business and the title on top, the period, the table and its totals. */
export function reportSheet(d: Record<string, unknown>, linesWord = 'lines'): ExportSheet {
  const columns: SheetColumn[] = (Array.isArray(d['columns']) ? d['columns'] : []).map((c: Record<string, unknown>) => {
    const type = c['type'] === 'money' || c['type'] === 'number' ? (c['type'] as 'money' | 'number') : 'text';
    return { label: String(c['label'] ?? ''), type, align: type === 'text' ? 'left' : 'right' } as SheetColumn;
  });
  const cellOf = (v: unknown): string | number | null => (v === null || v === undefined ? null : typeof v === 'number' ? v : String(v));
  const rows = (Array.isArray(d['rows']) ? d['rows'] : []).map((r: unknown[]) => columns.map((_, i) => cellOf(Array.isArray(r) ? r[i] : null)));
  const totals = Array.isArray(d['totals']) ? columns.map((_, i) => cellOf((d['totals'] as unknown[])[i])) : undefined;
  const money = columns.map((c, i) => (c.type === 'money' && totals && typeof totals[i] === 'number' ? { label: c.label, value: totals[i] as number, money: true } : null)).filter((h) => h !== null);

  return {
    business: String(d['business'] ?? ''),
    title: String(d['title'] ?? ''),
    facts: [String(d['period'] ?? ''), `${rows.length} ${linesWord}`].filter((f) => f.trim() !== ''),
    highlights: money.length && money.length <= 6 && columns.length > 2 ? money : undefined,
    columns,
    rows,
    totals,
    footer: String(d['business'] ?? ''),
  };
}

/** The first and last day of the three periods the phone offers. */
export function exportRange(p: ExportPeriod, now: Date): [string, string] {
  const t = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (p === 'today') return [dayOf(t), dayOf(t)];
  if (p === 'last') return [dayOf(new Date(t.getFullYear(), t.getMonth() - 1, 1)), dayOf(new Date(t.getFullYear(), t.getMonth(), 0))];

  return [dayOf(new Date(t.getFullYear(), t.getMonth(), 1)), dayOf(t)];
}

/** The server address of one report as a file, the way the phone asks for it. */
export function exportUrl(type: ExportType, format: 'pdf' | 'csv' | 'json', lang: string, from: string, to: string): string {
  return `${environment.apiUrl}/inventory/salon/export/${type}?format=${format}&lang=${lang === 'sw' ? 'sw' : 'en'}&from=${from}&to=${to}&month=${to.substring(0, 7)}`;
}

@Component({
  selector: 'app-export',
  imports: [RowMenuComponent, PeriodPickerComponent],
  template: `
    <div class="ad ph-page" data-testid="export-page">
      <!-- the period and the file kind stay pinned; every report is a row with its three dots -->
      <div class="g-pin">
        <div class="g-toolbar">
          <app-period-picker [mode]="ppMode()" [date]="ppDate()" (picked)="onPick($event)" />
          <div class="ph-chips g-seg">
            <button type="button" class="pill-tab" [class.is-active]="format() === 'pdf'" (click)="format.set('pdf')" data-testid="ex-pdf">PDF</button>
            <button type="button" class="pill-tab" [class.is-active]="format() === 'xlsx'" (click)="format.set('xlsx')" data-testid="ex-xlsx">Excel</button>
            <button type="button" class="pill-tab" [class.is-active]="format() === 'csv'" (click)="format.set('csv')" data-testid="ex-csv">CSV</button>
          </div>
          <span class="ph-muted">{{ rangeLabel() }}</span>
        </div>
        <div class="ph-tiles g-tiles-row" data-testid="ex-tiles">
          <div class="ph-tile g-t-teal"><span class="ph-muted">{{ i18n.t('ex.period') }}</span><b>{{ rangeLabel() }}</b></div>
          <div class="ph-tile g-t-blue"><span class="ph-muted">{{ i18n.t('ex.format') }}</span><b>{{ formatName(format()) }}</b></div>
          <div class="ph-tile g-t-purple"><span class="ph-muted">{{ i18n.t('ex.reports') }}</span><b>{{ allowed().length }}</b></div>
          <div class="ph-tile g-t-green"><span class="ph-muted">{{ i18n.t('ex.language') }}</span><b>{{ i18n.lang() === 'sw' ? 'Kiswahili' : 'English' }}</b></div>
        </div>
      </div>

      <div class="table-scroll-container fit-page ex-wide">
        <table class="grid-table g-grid" data-testid="ex-table">
          <thead><tr>
            <th class="no-col">#</th><th>{{ i18n.t('ex.report') }}</th><th>{{ i18n.t('ex.holds') }}</th><th class="text-right">{{ i18n.t('g.actions') }}</th>
          </tr></thead>
          <tbody>
            @for (t of allowed(); track t) {
              <tr [attr.data-testid]="'ex-type-' + t" [class.ex-busy]="busy() && type() === t">
                <td class="no-col">{{ $index + 1 }}</td>
                <td class="font-bold">{{ typeName(t) }}</td>
                <td class="ph-muted">{{ i18n.t('ex.d.' + t) }}</td>
                <td class="text-right"><app-row-menu [items]="menuFor()" [testid]="'ex-menu-' + t" (picked)="get(t, $event)" /></td>
              </tr>
            } @empty {
              <tr><td colspan="4" class="ph-muted" data-testid="ex-none">{{ i18n.t('ex.none') }}</td></tr>
            }
          </tbody>
        </table>
      </div>
      @if (busy()) { <p class="ph-muted ex-wide">{{ i18n.t('common.saving') }}</p> }
      @if (error()) { <p class="ph-bad ex-wide" data-testid="ex-error">{{ error() }}</p> }
    </div>
  `,
  styles: [`.ex-wide { grid-column: 1 / -1; } tr.ex-busy td { opacity: 0.6; }`],
})
export class ExportPage {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  protected readonly i18n = inject(I18nService);

  protected readonly type = signal<ExportType>('sales');
  protected readonly period = signal<ExportPeriod>('month');
  protected readonly format = signal<ExportFormat>('pdf');
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  protected readonly allowed = computed(() => EXPORT_TYPES.filter((t) => this.auth.can(EXPORT_RIGHTS[t])));
  protected readonly rangeLabel = computed(() => {
    const [a, b] = this.ppRange();
    return a === b ? dayLabel(a) : `${dayLabel(a)} – ${dayLabel(b)}`;
  });

  // the one date field of every page: a day, a week, a month or a year around one date; never past today
  protected readonly ppMode = signal<PeriodMode>('month');
  protected readonly ppDate = signal(dayOf(new Date()));
  protected ppRange(): [string, string] {
    const today = dayOf(new Date());
    const [f, t] = periodOf(this.ppMode(), this.ppDate());
    return [f, t > today ? today : t];
  }
  protected onPick(p: PeriodPick): void {
    const today = dayOf(new Date());
    this.ppMode.set(p.mode);
    this.ppDate.set(p.date > today ? today : p.date);
    this.period.set('month');
  }

  protected formatName(f: ExportFormat): string {
    return f === 'xlsx' ? 'Excel (.xlsx)' : f.toUpperCase();
  }

  /** The row's three dots: the file in the kind chosen first, then the other kinds. */
  protected menuFor(): MenuItem[] {
    const kinds: ExportFormat[] = [this.format(), ...EXPORT_FORMATS.filter((f) => f !== this.format())];
    return kinds.map((f, i) => ({ id: f, label: this.i18n.t('ex.download.as', this.formatName(f)), primary: i === 0, testid: `ex-get-${f}` }));
  }

  /** Download one report in the kind picked from its menu. */
  protected async get(t: ExportType, kind: string): Promise<void> {
    this.type.set(t);
    this.format.set((EXPORT_FORMATS as readonly string[]).includes(kind) ? (kind as ExportFormat) : 'pdf');
    await this.download();
  }

  protected typeName(t: ExportType): string {
    switch (t) {
      case 'sales': return this.i18n.t('ex.t.sales');
      case 'expenses': return this.i18n.t('pl.expenses');
      case 'payroll': return this.i18n.t('ex.t.payroll');
      case 'stylists': return this.i18n.t('nav.ph.stylists');
      case 'profit-loss': return this.i18n.t('ex.t.pl');
      case 'cashbook': return this.i18n.t('nav.cashbook');
      default: return this.i18n.t('ex.t.tax');
    }
  }

  protected async download(): Promise<void> {
    const list = this.allowed();
    const type = list.includes(this.type()) ? this.type() : list[0];
    if (!type) return;
    const [from, to] = this.ppRange();
    const kind = this.format();
    this.busy.set(true);
    this.error.set('');
    try {
      if (kind === 'xlsx') {
        // Excel is laid out here from the report's figures (numbers stay numbers, so they add up in Excel)
        const r = await firstValueFrom(this.http.get<{ data: Record<string, unknown> }>(exportUrl(type, 'json', this.i18n.lang(), from, to)));
        downloadXlsx(reportSheet(r.data ?? {}, this.i18n.t('ex.lines')));
        this.busy.set(false);
        return;
      }
      const blob = await firstValueFrom(this.http.get(exportUrl(type, kind, this.i18n.lang(), from, to), { responseType: 'blob' }));
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `salon_${type}_${to}.${kind}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (e) {
      this.error.set(serverMessage(e) || this.i18n.t('pl.error'));
    }
    this.busy.set(false);
  }
}

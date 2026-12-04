import { HttpClient } from '@angular/common/http';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/auth.service';
import { CapabilitiesService } from '../../core/capabilities.service';
import { ExportSheet } from '../../core/export';
import { dayLabel, dayOf, serverMessage } from '../../core/format';
import { I18nService } from '../../core/i18n.service';
import { ExportMenuComponent } from '../../shared/components/export-menu/export-menu';
import { ModalDialogComponent } from '../../shared/components/modal-dialog/modal-dialog';
import { PeriodMode, PeriodPick, PeriodPickerComponent, periodOf } from '../../shared/components/period-picker/period-picker';
import { MenuItem, RowMenuComponent } from '../../shared/components/row-menu/row-menu';

const API = environment.apiUrl;

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v).trim());
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const rows = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map(obj) : []);

export interface FeedbackItem {
  id: number;
  kind: 'review' | 'complaint';
  rating: number | null;
  message: string;
  client: string;
  clientPhone: string;
  staffName: string;
  staffPhone: string;
  status: 'new' | 'resolved';
  resolution: string;
  source: string;
  at: string;
}

export interface FeedbackView {
  average: number | null;
  ratings: number;
  openComplaints: number;
  total: number;
  byStaff: { staffId: string; name: string; average: number; ratings: number }[];
  items: FeedbackItem[];
}

/** The server's answer, read the way the phone reads it (anything may be missing). */
export function readFeedback(j: Record<string, unknown>): FeedbackView {
  const s = obj(j['summary']);
  const items = rows(j['feedback']).map((f) => ({
    id: num(f['id']),
    kind: f['kind'] === 'complaint' ? ('complaint' as const) : ('review' as const),
    rating: f['rating'] === null || f['rating'] === undefined ? null : num(f['rating']),
    message: text(f['message']),
    client: text(f['client']),
    clientPhone: text(f['client_phone']),
    staffName: text(f['staff_name']),
    staffPhone: text(f['staff_phone']),
    status: f['status'] === 'resolved' ? ('resolved' as const) : ('new' as const),
    resolution: text(f['resolution']),
    source: text(f['source']),
    at: text(f['at']),
  }));

  return {
    average: s['average'] === null || s['average'] === undefined ? null : num(s['average']),
    ratings: num(s['ratings']),
    openComplaints: num(s['open_complaints']),
    total: s['total'] === undefined ? items.length : num(s['total']),
    byStaff: rows(s['by_staff']).map((r) => ({ staffId: text(r['staff_id']), name: text(r['name']), average: num(r['average']), ratings: num(r['ratings']) })),
    items,
  };
}

export type FeedbackFilter = 'all' | 'open' | 'complaints' | 'reviews' | 'resolved';

export function filterFeedback(items: FeedbackItem[], f: FeedbackFilter): FeedbackItem[] {
  switch (f) {
    case 'open': return items.filter((i) => i.kind === 'complaint' && i.status === 'new');
    case 'complaints': return items.filter((i) => i.kind === 'complaint');
    case 'reviews': return items.filter((i) => i.kind === 'review');
    case 'resolved': return items.filter((i) => i.status === 'resolved');
    default: return items;
  }
}

export const stars = (n: number | null): string => (n === null ? '' : '★'.repeat(Math.max(0, Math.min(5, Math.round(n)))) + '☆'.repeat(Math.max(0, 5 - Math.round(n))));

/**
 * Client feedback, as on the phone: the ratings and complaints clients sent from the link in their text (or that staff wrote down),
 * how each stylist is rated, and closing a complaint (the client gets a text saying sorry). Open complaints stand out in red.
 */
@Component({
  selector: 'app-feedback',
  imports: [FormsModule, ModalDialogComponent, RowMenuComponent, PeriodPickerComponent, ExportMenuComponent],
  styles: [
    `
      .fb-page { align-content: start; gap: 4px; }
      .fb-wide { grid-column: 1 / -1; }
      .fb-block { display: grid; gap: 0; }
      .fb-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 6px; border: 1px solid #cbd5e1; border-bottom: 0; border-radius: 10px 10px 0 0; background: #f1f5f9; }
      .fb-bar ::ng-deep .pp-field { min-width: 0; }
      .fb-bar + * .fb-scroll, .fb-bar + .fb-cols .fb-scroll { border-top-left-radius: 0; border-top-right-radius: 0; }
      .fb-tabs { display: inline-flex; flex-wrap: wrap; gap: 2px; padding: 2px; border-radius: 10px; background: #e2e8f0; }
      .fb-tab { padding: 0 12px; height: 34px; border-radius: 8px; font-size: 13px; font-weight: 800; color: #475569; cursor: pointer; white-space: nowrap; }
      .fb-tab.on { background: #1d4ed8; color: #fff; }
      .fb-range { padding: 0 6px; font-size: 12.5px; font-weight: 700; opacity: .75; white-space: nowrap; }
      :host-context(.theme-phone) .fb-bar { background: rgba(255,255,255,.06); border-color: rgba(255,255,255,.18); }
      :host-context(.theme-phone) .fb-tabs { background: rgba(255,255,255,.08); }
      :host-context(.theme-phone) .fb-tab { color: rgba(255,255,255,.8); }
      :host-context(.theme-phone) .fb-tab.on { background: #20b8ce; color: #04202a; }
      .fb-block > section.ph-card, .fb-block > p { margin-top: 0; border-top-left-radius: 0; border-top-right-radius: 0; }
      .fb-bar-end { margin-left: auto; }
      .fb-stars { color: #f5b82e; letter-spacing: 1px; white-space: nowrap; font-size: 15px; }
      /* what the client said wraps inside its column (the tables' rule keeps every other cell on one line) */
      .grid-table.g-grid tbody td.fb-msg { white-space: normal !important; overflow-wrap: anywhere; min-width: 240px; max-width: 560px; line-height: 1.4; }
      .grid-table.g-grid tbody td { vertical-align: top; }
      .fb-sub { display: block; font-size: 12px; opacity: .7; }
      .fb-badge { display: inline-block; padding: 1px 9px; border-radius: 999px; font-size: 11.5px; font-weight: 800; white-space: nowrap; }
      .fb-b-review { background: rgba(59,130,246,.16); color: #60a5fa; }
      .fb-b-complaint { background: rgba(239,68,68,.18); color: #f87171; }
      .fb-b-open { background: rgba(245,158,11,.18); color: #fbbf24; }
      .fb-b-done { background: rgba(34,197,94,.16); color: #4ade80; }
      tr.fb-open td { background: rgba(122,34,48,.35); }
      .fb-cols { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; }
      .fb-bar-end { display: inline-flex; gap: 8px; align-items: center; }
      .menu-label-btn { display: inline-flex; align-items: center; gap: 7px; padding: 8px 14px; border-radius: 12px; font-size: 13px; font-weight: 800; color: #1a2f6e; background: #fff; border: 1px solid #dbe4ff; cursor: pointer; }
      .menu-label-btn:hover { background: #f3f5ff; border-color: #93b0fb; }
      h3.fb-title { margin: 0 0 6px; font-size: 15px; font-weight: 900; }
      .fb-note { width: 100%; resize: vertical; min-height: 70px; }
      .fb-info { margin: 0; padding: 8px 12px; border-left: 3px solid #3b82f6; border-radius: 6px; background: rgba(59,130,246,.10); font-size: 13px; }
      .fb-said { margin: 0; padding: 8px 12px; border-left: 3px solid #ef4444; border-radius: 6px; background: rgba(239,68,68,.10); font-size: 13px; }
    `,
  ],
  template: `
    <div class="ad ph-page fb-page" data-testid="feedback-page">
      <div class="g-pin">
        @if (view(); as v) {
          <div class="ph-tiles g-tiles-row" data-testid="fb-tiles">
            <div class="ph-tile g-t-yellow"><span class="ph-muted">{{ i18n.t('fb.average') }}</span><b data-testid="fb-average">{{ v.average === null ? '—' : v.average + ' ★' }}</b></div>
            <div class="ph-tile g-t-blue"><span class="ph-muted">{{ i18n.t('fb.ratings') }}</span><b>{{ v.ratings }}</b></div>
            <div class="ph-tile" [class.g-t-red]="v.openComplaints > 0" [class.g-t-green]="v.openComplaints === 0"><span class="ph-muted">{{ i18n.t('fb.open') }}</span><b [class.ph-bad]="v.openComplaints > 0" data-testid="fb-open">{{ v.openComplaints }}</b></div>
            <div class="ph-tile g-t-purple"><span class="ph-muted">{{ i18n.t('fb.total') }}</span><b>{{ v.total }}</b></div>
          </div>
        }
      </div>

      <!-- the table's own bar, touching it (as on the services details page): the filters, the period, By stylist and Export -->
      <div class="fb-wide fb-block">
        <div class="fb-bar" data-testid="fb-bar">
          <div class="fb-tabs" role="tablist" data-testid="fb-filters">
            @for (f of filters; track f) {
              <button type="button" role="tab" class="fb-tab" [class.on]="filter() === f" [attr.aria-selected]="filter() === f" (click)="filter.set(f)" [attr.data-testid]="'fb-f-' + f">{{ i18n.t('fb.f.' + f) }}</button>
            }
          </div>
          <app-period-picker [mode]="ppMode()" [date]="ppDate()" (picked)="onPick($event)" />
          <span class="fb-range" data-testid="fb-range">{{ rangeLabel() }}</span>
          @if (view()) {
            <span class="fb-bar-end">
              <button type="button" class="menu-label-btn" (click)="staffOpen.set(true)" data-testid="fb-staff-btn">
                <svg width="15" height="15" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.2"><path stroke-linecap="round" stroke-linejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"/></svg>
                {{ i18n.t('fb.by.staff') }}
              </button>
              <app-export-menu [build]="sheet" />
            </span>
          }
        </div>
      @if (error() && !view()) {
        <section class="ph-card fb-wide"><p data-testid="fb-error">{{ error() }}</p><button type="button" class="btn-outline ph-btn" (click)="load()">{{ i18n.t('pl.retry') }}</button></section>
      } @else if (!view()) {
        <section class="ph-card fb-wide"><p class="ph-muted">{{ i18n.t('pl.loading') }}</p></section>
      } @else {
        @if (error()) { <p class="ph-bad fb-wide">{{ error() }}</p> }
        <div class="fb-cols">
          <section>
            <div class="table-scroll-container fit-page fb-scroll">
              <table class="grid-table g-grid" data-testid="fb-table">
                <thead><tr>
                  <th class="no-col">#</th><th>{{ i18n.t('fb.col.date') }}</th><th>{{ i18n.t('fb.col.kind') }}</th><th>{{ i18n.t('fb.col.rating') }}</th>
                  <th>{{ i18n.t('fb.col.client') }}</th><th>{{ i18n.t('fb.col.said') }}</th><th>{{ i18n.t('fb.col.staff') }}</th><th>{{ i18n.t('fb.col.status') }}</th>
                  <th class="text-right">{{ i18n.t('g.actions') }}</th>
                </tr></thead>
                <tbody>
                  @for (f of shown(); track f.id) {
                    <tr [class.fb-open]="isOpen(f)" [attr.data-testid]="'fb-row-' + f.id">
                      <td class="no-col">{{ $index + 1 }}</td>
                      <td class="whitespace-nowrap">{{ f.at }}</td>
                      <td><span class="fb-badge" [class.fb-b-complaint]="f.kind === 'complaint'" [class.fb-b-review]="f.kind === 'review'">{{ kindLabel(f) }}</span></td>
                      <td><span class="fb-stars">{{ stars(f.rating) || '—' }}</span></td>
                      <td class="font-bold">{{ f.client || '—' }}@if (f.clientPhone) { <span class="fb-sub">{{ f.clientPhone }}</span> }</td>
                      <td class="fb-msg">{{ f.message || '—' }}@if (f.resolution) { <span class="fb-sub">✓ {{ f.resolution }}</span> }</td>
                      <td>{{ f.staffName || '—' }}@if (f.staffPhone) { <span class="fb-sub">{{ f.staffPhone }}</span> }</td>
                      <td>
                        @if (f.kind === 'complaint') {
                          <span class="fb-badge" [class.fb-b-open]="f.status === 'new'" [class.fb-b-done]="f.status === 'resolved'">{{ statusLabel(f) }}</span>
                        } @else { <span class="ph-muted">—</span> }
                      </td>
                      <td class="text-right"><app-row-menu [items]="menu(f)" [testid]="'fb-menu-' + f.id" (picked)="picked($event, f)" /></td>
                    </tr>
                  } @empty {
                    <tr><td colspan="9" class="ph-muted" data-testid="fb-none">{{ i18n.t('fb.none') }}</td></tr>
                  }
                </tbody>
              </table>
            </div>
          </section>
        </div>
      }
      </div>
    </div>

    <!-- how each stylist is rated, in a popup (from the button before Export) -->
    <app-modal-dialog [show]="staffOpen()" [eyebrow]="i18n.t('nav.ph.feedback')" [title]="i18n.t('fb.by.staff')" size="md" (close)="staffOpen.set(false)">
      <div slot="body">
        <div class="table-scroll-container">
          <table class="grid-table g-grid" data-testid="fb-staff">
            <thead><tr><th class="no-col">#</th><th>{{ i18n.t('fb.col.staff') }}</th><th class="text-right">{{ i18n.t('fb.average') }}</th><th class="text-right">{{ i18n.t('fb.ratings') }}</th></tr></thead>
            <tbody>
              @for (s of view()?.byStaff ?? []; track s.staffId + s.name) {
                <tr><td class="no-col">{{ $index + 1 }}</td><td class="font-bold">{{ s.name || '—' }}</td><td class="text-right"><span class="fb-stars">{{ s.average }} ★</span></td><td class="text-right">{{ s.ratings }}</td></tr>
              } @empty {
                <tr><td colspan="4" class="ph-muted">{{ i18n.t('fb.none.staff') }}</td></tr>
              }
            </tbody>
          </table>
        </div>
      </div>
      <div slot="footer" class="flex gap-2 justify-end">
        <button type="button" class="modal-cancel-btn" (click)="staffOpen.set(false)">{{ i18n.t('common.close') }}</button>
      </div>
    </app-modal-dialog>

    <!-- closing a complaint: yes / no, with what was done (the client gets a text saying sorry) -->
    <app-modal-dialog [show]="resolving() !== null" [eyebrow]="i18n.t('nav.ph.feedback')" [title]="i18n.t('fb.resolve.title')" size="sm" (close)="resolving.set(null)">
      <div slot="body" class="ph-page" style="gap: 12px">
        @if (resolving(); as f) {
          <p class="fb-said"><b>{{ f.client || i18n.t('fb.col.client') }}</b>: {{ f.message }}</p>
          <label class="ph-muted" for="fbNote">{{ i18n.t('fb.resolve.what') }}</label>
          <textarea id="fbNote" class="modal-input fb-note" rows="3" maxlength="255" [ngModel]="note()" (ngModelChange)="note.set($event)" name="fbNote" data-testid="fb-note"></textarea>
          <p class="fb-info">{{ i18n.t('fb.resolve.sms') }}</p>
        }
      </div>
      <div slot="footer" class="flex gap-2 justify-end">
        <button type="button" class="modal-cancel-btn" (click)="resolving.set(null)">{{ i18n.t('common.cancel') }}</button>
        <button type="button" class="btn-primary is-success" [disabled]="busy()" (click)="resolve()" data-testid="fb-resolve-go">{{ i18n.t('fb.resolve') }}</button>
      </div>
    </app-modal-dialog>
  `,
})
export class FeedbackPage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly caps = inject(CapabilitiesService);
  protected readonly i18n = inject(I18nService);
  protected readonly stars = stars;

  protected readonly filters: FeedbackFilter[] = ['all', 'open', 'complaints', 'reviews', 'resolved'];
  protected readonly filter = signal<FeedbackFilter>('all');
  protected readonly view = signal<FeedbackView | null>(null);
  protected readonly error = signal('');
  protected readonly busy = signal(false);
  protected readonly resolving = signal<FeedbackItem | null>(null);
  protected readonly staffOpen = signal(false);
  protected readonly note = signal('');
  private asked = 0;

  protected readonly shown = computed(() => filterFeedback(this.view()?.items ?? [], this.filter()));

  // the one date field of every page: a day, a week, a month or a year around one date; never past today
  protected readonly ppMode = signal<PeriodMode>('month');
  protected readonly ppDate = signal(dayOf(new Date()));
  protected ppRange(): [string, string] {
    const today = dayOf(new Date());
    const [f, t] = periodOf(this.ppMode(), this.ppDate());
    return [f, t > today ? today : t];
  }
  protected readonly rangeLabel = computed(() => {
    const today = dayOf(new Date());
    const [f, t] = periodOf(this.ppMode(), this.ppDate());
    const to = t > today ? today : t;
    return f === to ? dayLabel(f) : `${dayLabel(f)} – ${dayLabel(to)}`;
  });

  /** Closing a complaint is the owner's or a manager's (the server checks the same). */
  protected readonly mayResolve = computed(
    () => this.auth.isBusinessAdmin() || this.auth.canAny('inv_view_reports', 'inv_view_dashboard', 'inv_view_kind_details', 'inv_view_monthly_report', 'inv_manage_settings'),
  );

  ngOnInit(): void {
    void this.load();
  }

  protected onPick(p: PeriodPick): void {
    const today = dayOf(new Date());
    this.ppMode.set(p.mode);
    this.ppDate.set(p.date > today ? today : p.date);
    void this.load();
  }

  protected kindLabel(f: FeedbackItem): string {
    return f.kind === 'complaint' ? this.i18n.t('fb.complaint') : this.i18n.t('fb.review');
  }

  protected statusLabel(f: FeedbackItem): string {
    return f.status === 'new' ? this.i18n.t('fb.s.open') : this.i18n.t('fb.s.resolved');
  }

  protected isOpen(f: FeedbackItem): boolean {
    return f.kind === 'complaint' && f.status === 'new';
  }

  protected menu(f: FeedbackItem): MenuItem[] {
    const items: MenuItem[] = [];
    if (this.isOpen(f) && this.mayResolve()) items.push({ id: 'resolve', label: this.i18n.t('fb.resolve'), primary: true, testid: `fb-resolve-${f.id}` });
    if (f.clientPhone) items.push({ id: 'call-client', label: this.i18n.t('fb.call.client', f.clientPhone), href: `tel:${f.clientPhone}` });
    if (f.staffPhone) items.push({ id: 'call-staff', label: this.i18n.t('fb.call.staff', f.staffPhone), href: `tel:${f.staffPhone}` });
    if (!items.length) items.push({ id: 'none', label: this.i18n.t('fb.nothing'), disabled: true });

    return items;
  }

  protected picked(id: string, f: FeedbackItem): void {
    if (id === 'resolve') {
      this.note.set('');
      this.resolving.set(f);
    }
  }

  async load(): Promise<void> {
    const [from, to] = this.ppRange();
    const ticket = ++this.asked;
    this.error.set('');
    try {
      const r = await firstValueFrom(this.http.get<{ data?: Record<string, unknown> } & Record<string, unknown>>(`${API}/inventory/salon/feedback`, { params: { from, to } }));
      if (ticket !== this.asked) return;
      this.view.set(readFeedback(obj(r.data ?? r)));
    } catch (e) {
      if (ticket !== this.asked) return;
      this.error.set(serverMessage(e) || this.i18n.t('pl.error'));
    }
  }

  protected async resolve(): Promise<void> {
    const f = this.resolving();
    if (!f || this.busy()) return;
    this.busy.set(true);
    try {
      await firstValueFrom(this.http.post(`${API}/inventory/salon/feedback/${f.id}/resolve`, { note: this.note().trim() }));
      this.resolving.set(null);
      await this.load();
    } catch (e) {
      this.error.set(serverMessage(e) || this.i18n.t('pl.error'));
      this.resolving.set(null);
    }
    this.busy.set(false);
  }

  /** The list as it is on the page now (the period and the filter), with how each stylist is rated: what is printed or saved. */
  protected readonly sheet = (): ExportSheet => {
    const v = this.view()!;
    const list = this.shown();
    const t = (k: string, ...a: (string | number)[]) => this.i18n.t(k, ...a);
    const business = this.caps.receiptHeader().business;

    return {
      business,
      title: t('nav.ph.feedback'),
      facts: [this.rangeLabel(), `${t('fb.col.status')}: ${t('fb.f.' + this.filter())}`, `${list.length} ${t('fb.list').toLowerCase()}`],
      highlights: [
        { label: t('fb.average'), value: v.average === null ? '—' : `${v.average} ★` },
        { label: t('fb.ratings'), value: v.ratings },
        { label: t('fb.open'), value: v.openComplaints, tone: v.openComplaints > 0 ? 'bad' : 'good' },
        { label: t('fb.total'), value: v.total },
      ],
      columns: [
        { label: '#', align: 'center', width: 6 },
        { label: t('fb.col.date'), width: 17 },
        { label: t('fb.col.kind'), width: 12 },
        { label: t('fb.col.rating'), align: 'center', width: 12 },
        { label: t('fb.col.client'), width: 22 },
        { label: t('fb.col.phone'), width: 14 },
        { label: t('fb.col.said'), width: 46 },
        { label: t('fb.col.staff'), width: 20 },
        { label: t('fb.col.status'), width: 14 },
        { label: t('fb.col.resolution'), width: 30 },
      ],
      rows: list.map((f, i) => [
        i + 1,
        f.at,
        this.kindLabel(f),
        f.rating === null ? '' : stars(f.rating),
        f.client,
        f.clientPhone,
        f.message,
        f.staffName,
        f.kind === 'complaint' ? this.statusLabel(f) : '',
        f.resolution,
      ]),
      sections: [
        {
          title: t('fb.by.staff'),
          columns: [
            { label: '#', align: 'center', width: 6 },
            { label: t('fb.col.staff'), width: 26 },
            { label: t('fb.average'), align: 'right', width: 12 },
            { label: t('fb.ratings'), type: 'number', align: 'right', width: 12 },
          ],
          rows: v.byStaff.map((s, i) => [i + 1, s.name, `${s.average} ★`, s.ratings]),
        },
      ],
      footer: business,
    };
  };
}

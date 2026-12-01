import { HttpClient } from '@angular/common/http';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../../environments/environment';
import { serverMessage } from '../../core/format';
import { I18nService } from '../../core/i18n.service';
import { MotionService } from '../../core/services/motion.service';

const API = environment.apiUrl;

/** The business's SMS counter, as the server sends it (GET /business/sms-usage). */
export interface SmsUsage {
  business: string;
  used: number;
  limit: number | null;
  remaining: number | null;
  percent: number | null;
  blocked: boolean;
  warned: boolean;
  today: number;
  week: number;
  month: number;
  total: number;
  countedIn: 'parts' | 'messages';
  startedAt: string | null;
  ownAccount: boolean;
  sender: string | null;
  lastSentAt: string | null;
  lastError: string | null;
}

/** One text the business sent in the last days. */
export interface SmsText {
  id: number;
  to: string;
  message: string;
  parts: number;
  sender: string | null;
  sentAt: string;
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);
const numOrNull = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : num(v));
const str = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v));

/** Reads the counter; an odd answer is no counter at all. */
export function readSmsUsage(j: unknown): SmsUsage | null {
  const o = j && typeof j === 'object' ? (j as Record<string, unknown>) : {};
  const d = o['data'] && typeof o['data'] === 'object' ? (o['data'] as Record<string, unknown>) : null;
  if (!d || !('used' in d)) return null;
  const inParts = d['counted_in'] !== 'messages';
  // the real figures in the same unit as the counter (SMS parts, as the provider bills them)
  const pick = (base: string) => num(d[`${base}_${inParts ? 'parts' : 'messages'}`]);

  return {
    business: str(d['business_name']) ?? '',
    used: num(d['used']),
    limit: numOrNull(d['limit']),
    remaining: numOrNull(d['remaining']),
    percent: numOrNull(d['percent']),
    blocked: d['blocked'] === true,
    warned: d['warned'] === true,
    today: pick('today'),
    week: pick('week'),
    month: pick('month'),
    total: pick('total'),
    countedIn: inParts ? 'parts' : 'messages',
    startedAt: str(d['counter_started_at']),
    ownAccount: d['own_account'] === true,
    sender: str(d['sender']),
    lastSentAt: str(d['last_sent_at']),
    lastError: str(d['last_error']),
  };
}

export function readSmsTexts(j: unknown): SmsText[] {
  const o = j && typeof j === 'object' ? (j as Record<string, unknown>) : {};
  const d = o['data'] && typeof o['data'] === 'object' ? (o['data'] as Record<string, unknown>) : {};
  const list = Array.isArray(d['recent']) ? (d['recent'] as unknown[]) : [];

  return list.map((x) => {
    const r = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
    return { id: num(r['id']), to: String(r['to'] ?? ''), message: String(r['message'] ?? ''), parts: num(r['parts']) || 1, sender: str(r['sender']), sentAt: String(r['sent_at'] ?? '') };
  });
}

/** The badge in the top bar: "used/limit", or just "used" when there is no limit. */
export function smsBadge(u: SmsUsage): string {
  return u.limit === null ? `${u.used}` : `${u.used}/${u.limit}`;
}

/**
 * The business owner's SMS counter (the phone's ⋮ menu "SMS counter"): how many SMS were used since the counter last started, the limit
 * the platform set and what is left, the real figures (today, this week, this month, all) that never go back to 0, whose account and
 * name the texts go out under, and the texts of the last days. Only the owner sees it; the server checks that again.
 */
@Component({
  selector: 'app-sms-usage',
  template: `
    @for (k of [motion.tick()]; track k) {
    <div class="space-y-5 animate-fade-in-up">
      <!-- no row of its own at the top (the business is named in the breadcrumb): Refresh sits in the table's last cell, or alone while loading -->
      @if (!usage()) {
        <div class="flex justify-end"><button type="button" class="btn-outline ph-btn" (click)="load()" [disabled]="loading()" data-testid="sms-refresh">{{ i18n.t('sms.refresh') }}</button></div>
      }

      @if (loading() && !usage()) {
        <div class="skeleton-box" style="height: 120px; border-radius: 10px;"></div>
      } @else if (error(); as message) {
        <div class="section-card p-8 text-center space-y-3" role="alert">
          <p class="text-slate-500 text-sm">{{ message }}</p>
          <button type="button" class="btn-primary" (click)="load()">{{ i18n.t('common.retry') }}</button>
        </div>
      } @else if (usage(); as u) {
        @if (u.blocked) { <p class="ph-badge ph-bad" role="alert" data-testid="sms-blocked">{{ i18n.t('sms.blocked') }}</p> }
        @else if (u.warned) { <p class="ph-badge ph-warn" role="status" data-testid="sms-warned">{{ i18n.t('sms.warned') }}</p> }
        @if (u.lastError) { <p class="ph-badge ph-bad" role="alert" data-testid="sms-error">{{ i18n.t('sms.error') }}: {{ errorText(u.lastError) }}</p> }

        <div class="table-scroll-container fit-page">
          <!-- the figures two by two (what | SMS | what | SMS); on a phone-sized window each shows on its own line with its name -->
          <table class="grid-table g-grid sms-four" data-testid="sms-figures">
            <thead><tr>
              <th>{{ i18n.t('sms.what') }}</th><th class="text-right">{{ i18n.t('sms.' + u.countedIn) }}</th>
              <th>{{ i18n.t('sms.what') }}</th><th class="text-right">{{ i18n.t('sms.' + u.countedIn) }}</th>
            </tr></thead>
            <tbody>
              <tr>
                <td class="no-col font-bold">{{ i18n.t('sms.used') }} @if (u.startedAt) { <span class="ph-muted" data-testid="sms-used-since">({{ i18n.t('sms.since', when(u.startedAt)) }})</span> }</td>
                <td class="text-right font-bold" [class.ph-bad-text]="u.blocked" [attr.data-label]="i18n.t('sms.used')" data-testid="sms-used">{{ badge() }}</td>
                <td class="no-col">{{ i18n.t('sms.left') }}</td>
                <td class="text-right" [attr.data-label]="i18n.t('sms.left')" data-testid="sms-left">{{ u.remaining === null ? i18n.t('sms.nolimit') : u.remaining + (u.percent === null ? '' : ' (' + (100 - u.percent) + '%)') }}</td>
              </tr>
              <tr>
                <td class="no-col">{{ i18n.t('sms.today') }}</td><td class="text-right" [attr.data-label]="i18n.t('sms.today')" data-testid="sms-today">{{ u.today }}</td>
                <td class="no-col">{{ i18n.t('sms.week') }}</td><td class="text-right" [attr.data-label]="i18n.t('sms.week')" data-testid="sms-week">{{ u.week }}</td>
              </tr>
              <tr>
                <td class="no-col">{{ i18n.t('sms.month') }}</td><td class="text-right" [attr.data-label]="i18n.t('sms.month')" data-testid="sms-month">{{ u.month }}</td>
                <td class="no-col">{{ i18n.t('sms.total') }}</td><td class="text-right" [attr.data-label]="i18n.t('sms.total')" data-testid="sms-total">{{ u.total }}</td>
              </tr>
              <tr>
                <td class="no-col">{{ i18n.t('sms.account') }}</td>
                <td class="text-right" [attr.data-label]="i18n.t('sms.account')" data-testid="sms-account"><span class="ph-badge" [class.ph-good]="u.ownAccount">{{ i18n.t(u.ownAccount ? 'sms.own' : 'sms.platform') }}</span></td>
                <td class="no-col">{{ i18n.t('sms.sender') }}</td><td class="text-right font-bold" [attr.data-label]="i18n.t('sms.sender')" data-testid="sms-sender">{{ u.sender || i18n.t('sms.platform.name') }}</td>
              </tr>
              <tr>
                <td class="no-col">{{ i18n.t('sms.last') }}</td><td class="text-right" [attr.data-label]="i18n.t('sms.last')" data-testid="sms-last">{{ u.lastSentAt ? when(u.lastSentAt) : '—' }}</td>
                <td class="no-col"></td>
                <td class="text-right" data-label=""><button type="button" class="btn-outline ph-btn sms-refresh" (click)="load()" [disabled]="loading()" data-testid="sms-refresh">{{ i18n.t('sms.refresh') }}</button></td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="table-scroll-container fit-page">
          <!-- the short columns only as wide as they need; the message takes the rest and shows whole -->
          <table class="grid-table g-grid sms-log" data-testid="sms-texts">
            <colgroup><col class="w-no" /><col class="w-when" /><col class="w-to" /><col class="w-sender" /><col class="w-parts" /><col /></colgroup>
            <thead><tr>
              <th class="no-col">#</th><th>{{ i18n.t('sms.t.when') }}</th><th>{{ i18n.t('sms.t.to') }}</th><th>{{ i18n.t('sms.sender') }}</th>
              <th class="text-right">{{ i18n.t('sms.parts') }}</th><th>{{ i18n.t('sms.t.message') }}</th>
            </tr></thead>
            <tbody>
              @for (t of texts(); track t.id) {
                <tr [attr.data-testid]="'sms-text-' + t.id">
                  <td class="no-col">{{ $index + 1 }}</td>
                  <td>{{ when(t.sentAt) }}</td>
                  <td>{{ t.to }}</td>
                  <td>{{ t.sender || '—' }}</td>
                  <td class="text-right">{{ t.parts }}</td>
                  <td class="sms-msg">{{ t.message }}</td>
                </tr>
              } @empty {
                <tr><td colspan="6" class="ph-muted" data-testid="sms-texts-empty">{{ i18n.t('sms.t.empty', days()) }}</td></tr>
              }
            </tbody>
          </table>
        </div>
        <p class="ph-muted text-xs">{{ i18n.t('sms.t.kept', days()) }}</p>
      }
    </div>
    }
  `,
  styles: [`.ph-bad-text { color: #dc2626; }
    /* the second pair starts after a firmer line, so the two pairs read apart */
    .sms-four th:nth-child(3), .sms-four td:nth-child(3) { border-left: 2px solid rgba(32, 184, 206, .55) !important; }
    .sms-four th, .sms-four td { width: 25%; }
    .sms-refresh { padding: 4px 12px; font-size: 12px; }
    .sms-log { table-layout: fixed; width: 100% !important; min-width: 640px; }
    .sms-log col.w-no { width: 46px; }
    .sms-log col.w-when { width: 118px; }
    .sms-log col.w-to { width: 124px; }
    .sms-log col.w-sender { width: 136px; }
    .sms-log col.w-parts { width: 64px; }
    .sms-log th, .sms-log td:not(.sms-msg) { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sms-log td.sms-msg { white-space: normal; overflow-wrap: anywhere; line-height: 1.45; }`],
})
export class SmsUsagePage implements OnInit {
  private readonly http = inject(HttpClient);
  protected readonly i18n = inject(I18nService);
  protected readonly motion = inject(MotionService);

  protected readonly usage = signal<SmsUsage | null>(null);
  protected readonly texts = signal<SmsText[]>([]);
  protected readonly days = signal(3);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly badge = computed(() => (this.usage() ? smsBadge(this.usage()!) : ''));

  ngOnInit(): void {
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    try {
      const res = await firstValueFrom(this.http.get(`${API}/business/sms-usage`, { params: { texts: '1' } }));
      this.usage.set(readSmsUsage(res));
      this.texts.set(readSmsTexts(res));
      const d = (res as { data?: { log_days?: number } })?.data?.log_days;
      if (typeof d === 'number' && d > 0) this.days.set(d);
      this.error.set(null);
    } catch (e) {
      this.error.set(serverMessage(e) ?? this.i18n.t('sms.failed'));
    } finally {
      this.loading.set(false);
    }
  }

  protected when(iso: string): string {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(this.i18n.locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  }

  /** The server keeps the reason as "sw / en": the half in the language on screen. */
  protected errorText(both: string): string {
    const [sw, en] = both.split(' / ');
    return (this.i18n.lang() === 'sw' ? sw : en ?? sw) || both;
  }
}

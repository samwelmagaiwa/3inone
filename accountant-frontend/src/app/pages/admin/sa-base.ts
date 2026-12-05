import { Directive, inject, signal } from '@angular/core';

import { AdminApi, Row } from '../../core/admin/admin-api.service';
import { dayLabel, serverMessage, tsh } from '../../core/format';
import { I18nService } from '../../core/i18n.service';
import { ConfirmService } from '../../core/services/confirm.service';
import { ToastService } from '../../core/services/toast.service';
import { MenuItem } from '../../shared/components/row-menu/row-menu';

/** The services a business can be given, in the order the phone lists them. */
export const SA_SERVICES = ['inventory', 'salon', 'groups', 'rental', 'transport'];

/** The plans a super admin can put a business on. */
export const SA_PLANS = ['trial', 'free', 'basic', 'standard', 'premium'];

/** How many services each sold plan covers (the server holds to the same numbers; trial and free have no limit). */
export const SA_PLAN_SERVICES: Record<string, number> = { basic: 1, standard: 2, premium: 3 };

/** The first password a person is given, made like the phone makes it: the last word of the name in capitals, repeated to 8 letters. */
export function firstPassword(fullName: string): string {
  const words = fullName.trim().split(/\s+/).filter(Boolean);
  const base = (words.length ? words[words.length - 1] : '').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'PASSWORD';
  let pwd = base;
  while (pwd.length < 8) pwd += base;

  return pwd.slice(0, 8);
}

/**
 * What every platform (super admin) page shares: the calls, the two languages, the yes/no and reason popups, one way to run an action
 * (busy while it runs, the server's own words when it is refused, a short "done" when it works), and a list held on the screen with
 * a search and page numbers (the same look as the Groups lists).
 */
@Directive()
export abstract class SaBase {
  protected readonly api = inject(AdminApi);
  protected readonly i18n = inject(I18nService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);

  protected readonly tsh = tsh;
  protected readonly day = dayLabel;
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly loading = signal(true);

  /** What is typed in the search box of a list held on the screen. */
  protected readonly find = signal('');
  protected readonly lpage = signal(1);
  protected readonly lsize = signal(10);

  /** The rows whose [keys] hold what was typed (all of them when nothing was). */
  protected filtered(rows: Row[] | null | undefined, keys: string[]): Row[] {
    const q = this.find().trim().toLowerCase();
    const list = rows ?? [];
    if (!q) return list;

    return list.filter((r) => keys.some((k) => String(r[k] ?? '').toLowerCase().includes(q)));
  }

  protected curPage(rows: unknown[]): number {
    return Math.min(this.lpage(), Math.max(1, Math.ceil(rows.length / this.lsize())));
  }

  protected paged<T>(rows: T[]): T[] {
    const p = this.curPage(rows);

    return rows.slice((p - 1) * this.lsize(), p * this.lsize());
  }

  protected rowNo(i: number, page = 1, size = 10): number {
    return (page - 1) * size + i + 1;
  }

  /** A row's menu as shown: when nothing can be done with the row, one greyed line says so (the three dots are always there). */
  protected orNone(items: MenuItem[]): MenuItem[] {
    return items.length ? items : [{ id: 'none', label: this.i18n.t('g.no.actions'), disabled: true }];
  }

  protected n(v: unknown, fallback = 0): number {
    const x = Number(v);

    return v === null || v === undefined || v === '' || !Number.isFinite(x) ? fallback : x;
  }

  /** A whole number from what was typed ("1,500,000" or "1500000"); 0 when it is not one. */
  protected amount(v: unknown): number {
    const x = Number(String(v ?? '').replace(/[,\s]/g, ''));

    return Number.isFinite(x) ? x : 0;
  }

  /** Runs [fn]; true when it worked. A refusal shows the server's words; [done] is shown when it worked. */
  protected async act(fn: () => Promise<unknown>, done?: string): Promise<boolean> {
    if (this.busy()) return false;
    this.busy.set(true);
    try {
      await fn();
      if (done) this.toast.success(done, this.i18n.t('g.ok'));

      return true;
    } catch (e) {
      this.toast.error(serverMessage(e) ?? this.i18n.t('pl.error'), this.i18n.t('g.refused'));

      return false;
    } finally {
      this.busy.set(false);
    }
  }

  /** A short "done" note. */
  protected done(message: string): void {
    this.toast.success(message, this.i18n.t('g.ok'));
  }

  /** Something is missing in a form: say what, and do nothing else. */
  protected stop(message: string): void {
    this.toast.warning(message, this.i18n.t('g.check'));
  }

  protected failed(e: unknown): string {
    return serverMessage(e) ?? this.i18n.t('pl.error');
  }

  /** A yes/no question before something is done. */
  protected sure(title: string, message: string, yes: string, danger = false): Promise<boolean> {
    return this.confirm.ask({ title, message, danger, confirmLabel: yes, cancelLabel: this.i18n.t('common.cancel') });
  }

  /** A question that needs a reason written; null when cancelled. */
  protected reason(title: string, message: string, yes: string, danger = true): Promise<string | null> {
    return this.confirm.askText({ title, message, danger, confirmLabel: yes, cancelLabel: this.i18n.t('common.cancel'), placeholder: this.i18n.t('g.reason.ph') });
  }

  /** A date as the server wants it (yyyy-mm-dd), from a date field's value. */
  protected iso(v: unknown): string | null {
    const s = String(v ?? '').slice(0, 10);

    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
  }
}

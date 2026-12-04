import { Component, EventEmitter, Input, Output, inject } from '@angular/core';

import { I18nService } from '../../core/i18n.service';

/**
 * The page footer of the Groups tables: rows per page, "1–10 of 49", Back, the page numbers (the first, the last and those around the
 * one shown, with "…" between) and Next. Works for a list the server pages and for one paged on the screen alike.
 */
@Component({
  selector: 'app-g-pager',
  template: `
    @if (total > 0) {
      <div class="g-pager" [attr.data-testid]="testid">
        <label class="g-pager-size">{{ i18n.t('table.rows') }}
          <select class="g-select" [value]="size" (change)="sizeChange.emit(+$any($event.target).value)" [attr.data-testid]="testid + '-size'">
            @for (o of sizes; track o) { <option [value]="o" [selected]="o === size">{{ o }}</option> }
          </select>
        </label>
        <span class="ph-muted" [attr.data-testid]="testid + '-range'">{{ from() }}–{{ to() }} {{ i18n.t('table.of') }} {{ total }}</span>
        <div class="g-pager-pages">
          <button type="button" class="btn-outline ph-btn" [disabled]="page <= 1" (click)="go(page - 1)" [attr.data-testid]="testid + '-prev'">{{ i18n.t('g.prev') }}</button>
          @for (n of numbers(); track $index) {
            @if (n === 0) {
              <span class="ph-muted g-pager-gap">…</span>
            } @else {
              <button type="button" class="pill-tab g-pager-n" [class.is-active]="n === page" (click)="go(n)" [attr.data-testid]="testid + '-' + n">{{ n }}</button>
            }
          }
          <button type="button" class="btn-outline ph-btn" [disabled]="page >= pages()" (click)="go(page + 1)" [attr.data-testid]="testid + '-next'">{{ i18n.t('g.next') }}</button>
        </div>
      </div>
    }
  `,
  styles: [
    `
      .g-pager { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; margin-top: 10px; }
      .g-pager-size { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 700; }
      .g-pager-size .g-select { min-width: 72px; height: 36px; }
      .g-pager-pages { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
      .g-pager-n { min-width: 38px; justify-content: center; }
      .g-pager-gap { padding: 0 4px; }
    `,
  ],
})
export class GPager {
  protected readonly i18n = inject(I18nService);

  @Input() total = 0;
  @Input() page = 1;
  @Input() size = 10;
  @Input() sizes: number[] = [10, 25, 50, 100];
  @Input() testid = 'g-pager';
  @Output() readonly pageChange = new EventEmitter<number>();
  @Output() readonly sizeChange = new EventEmitter<number>();

  // Inputs are plain fields, so these are methods (a computed() would keep the first value).
  protected pages(): number {
    return Math.max(1, Math.ceil(this.total / (this.size || 10)));
  }

  protected from(): number {
    return this.total ? (this.page - 1) * this.size + 1 : 0;
  }

  protected to(): number {
    return Math.min(this.page * this.size, this.total);
  }

  /** The page numbers to show; 0 is a gap ("…"). */
  protected numbers(): number[] {
    const last = this.pages();
    const want = new Set([1, last, this.page - 1, this.page, this.page + 1].filter((n) => n >= 1 && n <= last));
    const sorted = [...want].sort((a, b) => a - b);
    const out: number[] = [];
    sorted.forEach((n, i) => {
      if (i > 0 && n - sorted[i - 1] > 1) out.push(0);
      out.push(n);
    });
    return out;
  }

  protected go(n: number): void {
    if (n >= 1 && n <= this.pages() && n !== this.page) this.pageChange.emit(n);
  }
}

/** One page of a list held on the screen. */
export function pageOf<T>(rows: T[], page: number, size: number): T[] {
  return rows.slice((page - 1) * size, page * size);
}

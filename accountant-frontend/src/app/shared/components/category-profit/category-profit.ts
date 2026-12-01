import { Component, computed, inject, input } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';

import { tsh } from '../../../core/format';
import { I18nService } from '../../../core/i18n.service';
import { ByCategoryData, CategoryBlock, CategoryItem, MonthlyReport, ProfitByCategory } from '../../../core/models';

/**
 * What each CATEGORY earned, as one grid table: a coloured band per category (its name, what it sells, its margin and total), then its goods
 * and its services each with their items (quantity, sold, cost, profit; the goods a service used up are named under it) and a subtotal, the
 * category total when it has both, and at the foot the totals of all the goods, all the services and everything. The owner reads cost and
 * profit; anyone else reads only what was sold.
 */
@Component({
  selector: 'app-category-profit',
  template: `
    @if (blocks().length) {
      <div class="cp" data-testid="cat-section">
        <p class="cp-eyebrow">{{ i18n.t('cat.eyebrow') }}</p>
        <h3 class="cp-title">{{ i18n.t(owner() ? 'cat.title' : 'cat.title.sales') }}</h3>
        <div class="table-scroll-container">
          <table class="grid-table cp-table" data-testid="cat-table">
            <thead>
              <tr>
                <th class="no-col">#</th>
                <th>{{ i18n.t('cat.col.item') }}</th>
                <th class="text-right">{{ i18n.t('cat.col.qty') }}</th>
                <th class="text-right">{{ i18n.t('cat.col.sold') }}</th>
                @if (owner()) {
                  <th class="text-right">{{ i18n.t('cat.col.cost') }}</th>
                  <th class="text-right">{{ i18n.t('cat.col.profit') }}</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (c of blocks(); track $index) {
                <!-- the category: a coloured band with its name, what it sells, its margin and its total -->
                <tr class="cp-band" [class.is-services]="!!c.services" [class.is-goods]="!!c.goods && !c.services" [attr.data-testid]="'cat-' + (c.category ?? 'none')">
                  <td [attr.colspan]="cols()">
                    <div class="cp-band-row">
                      <span class="cp-name" [class.is-services]="!!c.services" [class.is-goods]="!!c.goods && !c.services" [attr.data-testid]="'cat-name-' + (c.category ?? 'none')">
                        {{ c.category ?? i18n.t('cat.none') }}
                        @if (c.services) { <em class="cp-tag is-services">{{ i18n.t('cat.services') }}</em> }
                        @if (c.goods) { <em class="cp-tag is-goods">{{ i18n.t('cat.goods') }}</em> }
                        @if (owner() && c.total.margin_percent !== null && c.total.margin_percent !== undefined) {
                          <small>{{ i18n.t('cat.margin', c.total.margin_percent) }}</small>
                        }
                      </span>
                      <b [class.cp-neg]="val(c.total) < 0" [attr.data-testid]="'cat-total-' + (c.category ?? 'none')">{{ tsh(val(c.total)) }}</b>
                    </div>
                  </td>
                </tr>
                @if (c.goods; as g) {
                  <tr class="cp-kind-row"><td [attr.colspan]="cols()"><span class="cp-kind is-goods">{{ i18n.t('cat.goods') }}</span></td></tr>
                  @for (i of g.items; track i.name; let n = $index) {
                    <ng-container *ngTemplateOutlet="line; context: { $implicit: i, n: n + 1, service: false }" />
                  }
                  <ng-container *ngTemplateOutlet="sub; context: { $implicit: g, label: i18n.t('cat.sub.goods'), id: 'cat-sub-goods-' + (c.category ?? 'none') }" />
                }
                @if (c.services; as s) {
                  <tr class="cp-kind-row"><td [attr.colspan]="cols()"><span class="cp-kind is-services">{{ i18n.t('cat.services') }}</span></td></tr>
                  @for (i of s.items; track i.name; let n = $index) {
                    <ng-container *ngTemplateOutlet="line; context: { $implicit: i, n: n + 1, service: true }" />
                  }
                  <ng-container *ngTemplateOutlet="sub; context: { $implicit: s, label: i18n.t('cat.sub.services'), id: 'cat-sub-services-' + (c.category ?? 'none') }" />
                }
                @if (c.goods && c.services) {
                  <ng-container *ngTemplateOutlet="sub; context: { $implicit: c.total, label: i18n.t('cat.total'), id: 'cat-sum-' + (c.category ?? 'none'), strong: true }" />
                }
              }
            </tbody>
            @if (totals(); as t) {
              <tfoot>
                <ng-container *ngTemplateOutlet="foot; context: { $implicit: t.goods, label: i18n.t('cat.totals.goods'), id: 'cat-totals-goods' }" />
                <ng-container *ngTemplateOutlet="foot; context: { $implicit: t.services, label: i18n.t('cat.totals.services'), id: 'cat-totals-services' }" />
                <ng-container *ngTemplateOutlet="foot; context: { $implicit: t.all, label: i18n.t('cat.totals.all'), id: 'cat-totals-all', all: true }" />
              </tfoot>
            }
          </table>
        </div>
      </div>
    }

    <!-- one item: name (and, for a service, the goods it used up), quantity, sold, cost, profit -->
    <ng-template #line let-i let-n="n" let-service="service">
      <tr class="cp-item">
        <td class="no-col">{{ n }}</td>
        <td [attr.data-label]="i18n.t('cat.col.item')">
          <span class="cp-item-name">{{ i.name }}</span>
          @if (service && owner() && (i.materials ?? []).length) {
            <span class="cp-note" [attr.data-testid]="'cat-used-' + i.name">{{ i18n.t('cat.used.list') }}: {{ materials(i) }}</span>
          }
        </td>
        <td class="text-right" [attr.data-label]="i18n.t('cat.col.qty')">{{ i.qty }}</td>
        <td class="text-right" [attr.data-label]="i18n.t('cat.col.sold')">{{ tsh(i.sales) }}</td>
        @if (owner()) {
          <td class="text-right" [attr.data-label]="i18n.t('cat.col.cost')">{{ tsh(i.cost) }}</td>
          <td class="text-right cp-profit" [class.cp-neg]="i.profit < 0" [attr.data-label]="i18n.t('cat.col.profit')">{{ tsh(i.profit) }}</td>
        }
      </tr>
    </ng-template>

    <!-- a subtotal (goods, services) or a category's total -->
    <ng-template #sub let-p let-label="label" let-id="id" let-strong="strong">
      <tr class="cp-sub" [class.is-strong]="strong">
        <td class="no-col"></td>
        <td [attr.data-label]="''">{{ label }}</td>
        <td class="text-right" [attr.data-label]="i18n.t('cat.col.qty')">{{ p.qty ?? '' }}</td>
        <td class="text-right" [attr.data-label]="i18n.t('cat.col.sold')" [attr.data-testid]="owner() ? null : id">{{ tsh(p.sales) }}</td>
        @if (owner()) {
          <td class="text-right" [attr.data-label]="i18n.t('cat.col.cost')">{{ tsh(cost(p)) }}</td>
          <td class="text-right" [class.cp-neg]="p.profit < 0" [attr.data-label]="i18n.t('cat.col.profit')" [attr.data-testid]="id">{{ tsh(p.profit) }}</td>
        }
      </tr>
    </ng-template>

    <!-- a line of the totals at the foot -->
    <ng-template #foot let-x let-label="label" let-id="id" let-all="all">
      <tr [class.cp-all]="all">
        <td [attr.colspan]="3">{{ label }}</td>
        <td class="text-right" [attr.data-testid]="owner() ? null : id">{{ tsh(x.sales) }}</td>
        @if (owner()) {
          <td class="text-right">{{ tsh(cost(x)) }}</td>
          <td class="text-right" [class.cp-neg]="x.profit < 0" [attr.data-testid]="id">{{ tsh(x.profit) }}</td>
        }
      </tr>
    </ng-template>
  `,
  imports: [NgTemplateOutlet],
  styles: [
    `
      :host { display: block; }
      .cp-eyebrow { font-size: 10px; font-weight: 900; letter-spacing: 0.1em; text-transform: uppercase; opacity: 0.6; }
      .cp-title { font-size: 16px; font-weight: 900; margin-bottom: 8px; }
      .cp-table { font-size: 13.5px; }
      /* the heading: a solid teal-to-blue band with white words, on the light and the dark look alike */
      .cp-table thead th { background: linear-gradient(90deg, #0e7490, #1d4ed8) !important; color: #fff !important; border-color: rgba(255, 255, 255, 0.25) !important;
        font-weight: 900 !important; letter-spacing: 0.03em; text-transform: uppercase; font-size: 12px; position: static; }
      .cp-table td { padding: 8px 12px !important; }
      .cp-table td.text-right, .cp-table th.text-right { text-align: right; white-space: nowrap; }
      /* a category's band takes the colour of what it sells: services blue, goods amber */
      .cp-table tr.cp-band > td { background: rgba(59, 97, 226, 0.16) !important; border-left: 4px solid #3b61e2 !important; padding: 10px 12px !important; }
      .cp-table tr.cp-band.is-goods > td { background: rgba(245, 158, 11, 0.16) !important; border-left-color: #f59e0b !important; }
      .cp-band-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; text-align: left; }
      .cp-band-row b { font-weight: 900; font-size: 15px; white-space: nowrap; }
      .cp-name { flex: 1; min-width: 0; font-weight: 900; font-size: 14.5px; }
      .cp-name small { display: block; font-size: 11px; font-weight: 700; opacity: 0.75; }
      .cp-tag { display: inline-block; margin-left: 8px; padding: 1px 8px; border-radius: 999px; font-size: 9.5px; font-style: normal; font-weight: 900;
        letter-spacing: 0.06em; text-transform: uppercase; vertical-align: 2px; }
      .cp-tag.is-services { color: #2e4dbd !important; background: rgba(59, 97, 226, 0.14); border: 1px solid rgba(59, 97, 226, 0.45); }
      .cp-tag.is-goods { color: #b45309 !important; background: rgba(245, 158, 11, 0.16); border: 1px solid rgba(245, 158, 11, 0.5); }
      :host-context(.theme-phone) .cp-tag.is-services { color: #93b4ff !important; }
      :host-context(.theme-phone) .cp-tag.is-goods { color: #fcd34d !important; }
      .cp-table tr.cp-kind-row > td { padding: 5px 12px !important; text-align: left; }
      .cp-kind { font-size: 10.5px; font-weight: 900; letter-spacing: 0.1em; text-transform: uppercase; color: #0e7490 !important; }
      :host-context(.theme-phone) .cp-kind { color: #5eead4 !important; }
      .cp-item-name { font-weight: 700; }
      .cp-note { display: block; margin-top: 2px; font-size: 11.5px; opacity: 0.75; }
      .cp-profit { font-weight: 800; }
      .cp-table tr.cp-sub > td { font-weight: 800; border-top: 2px solid rgba(32, 184, 206, 0.45) !important; }
      .cp-table tr.cp-sub.is-strong > td { font-weight: 900; background: rgba(32, 184, 206, 0.14) !important; }
      .cp-table tfoot td { font-weight: 800; }
      .cp-table tfoot tr.cp-all td { font-size: 15px; font-weight: 900; background: rgba(32, 184, 206, 0.3) !important; }
      .cp-neg { color: #dc2626 !important; }
      :host-context(.theme-phone) .cp-neg { color: #fca5a5 !important; }
    `,
  ],
})
export class CategoryProfitComponent {
  protected readonly i18n = inject(I18nService);
  protected readonly tsh = tsh;

  /** A month's report (the "This month" page and the dashboard)... */
  readonly report = input<MonthlyReport | null>(null);
  /** ...or the answer for any period (the Sales screen's "By category"). */
  readonly data = input<ByCategoryData | null>(null);

  private readonly source = computed<ProfitByCategory | null>(() => this.data() ?? this.report()?.profit_by_category ?? null);
  protected readonly owner = computed(() => (this.data() ? this.data()!.owner_figures : this.report()?.owner_figures) !== false);
  protected readonly blocks = computed<CategoryBlock[]>(() => this.source()?.categories ?? []);
  protected readonly totals = computed(() => this.source()?.totals ?? null);
  /** How many columns the table has: # item qty sold, and cost and profit for the owner. */
  protected readonly cols = computed(() => (this.owner() ? 6 : 4));

  /** Profit for the owner; what was sold for anyone else (the server already leaves the profit at nothing for them). */
  protected val(x: { sales: number; profit: number }): number {
    return Number(this.owner() ? x.profit : x.sales) || 0;
  }

  /** What it cost: as the server says, or what was sold less the profit (the totals carry only those two). */
  protected cost(x: { sales: number; profit: number; cost?: number }): number {
    return x.cost !== undefined && x.cost !== null ? Number(x.cost) || 0 : (Number(x.sales) || 0) - (Number(x.profit) || 0);
  }

  /** "Gel ×4 (TSH 6,000), ..." the goods a service used up. */
  protected materials(i: CategoryItem): string {
    return (i.materials ?? []).map((m) => `${m.name} ×${m.qty} (${tsh(m.cost)})`).join(', ');
  }
}

import { Component, computed, inject, input } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';

import { tsh } from '../../../core/format';
import { I18nService } from '../../../core/i18n.service';
import { ByCategoryData, CategoryBlock, CategoryItem, MonthlyReport, ProfitByCategory } from '../../../core/models';

/**
 * What each CATEGORY earned, as one grid table drawn exactly like the phone's (category_profit_view.dart): a teal-to-blue heading with white
 * capitals (item, qty, sold, cost, profit), a band per category in the colour of what it sells (services blue, goods amber) with its tags,
 * margin and total, its goods and its services each with their items (the goods a service used up named under it) and a subtotal, the
 * category total when it has both, and the totals of everything at the foot. The owner reads cost and profit; anyone else only what was sold.
 *
 * It carries its own look (not the site's grid-table), so it stays a real grid on a narrow screen too, scrolling sideways like the phone,
 * where the site's tables turn into stacked cards; and it reads the same on the light and the dark look.
 */
@Component({
  selector: 'app-category-profit',
  imports: [NgTemplateOutlet],
  template: `
    @if (blocks().length) {
      <div class="cp" data-testid="cat-section">
        <p class="cp-eyebrow">{{ i18n.t('cat.eyebrow') }}</p>
        <h3 class="cp-title">{{ i18n.t(owner() ? 'cat.title' : 'cat.title.sales') }}</h3>
        <div class="cp-scroll">
          <table class="cp-table" [class.is-owner]="owner()" data-testid="cat-table">
            <!-- the phone's widths: the item takes what is left, the quantity is narrow, the money columns are equal -->
            <colgroup>
              <col />
              <col class="w-qty" />
              <col class="w-money" />
              @if (owner()) { <col class="w-money" /><col class="w-money" /> }
            </colgroup>
            <thead>
              <tr>
                <th>{{ i18n.t('cat.col.item') }}</th>
                <th class="num qty">{{ i18n.t('cat.col.qty') }}</th>
                <th class="num">{{ i18n.t('cat.col.sold') }}</th>
                @if (owner()) {
                  <th class="num">{{ i18n.t('cat.col.cost') }}</th>
                  <th class="num">{{ i18n.t('cat.col.profit') }}</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (c of blocks(); track $index) {
                <!-- the category: a band in the colour of what it sells, with its tags, its margin and its total -->
                <tr class="cp-band" [class.is-goods]="!!c.goods && !c.services" [attr.data-testid]="'cat-' + (c.category ?? 'none')">
                  <td [attr.colspan]="cols()">
                    <div class="cp-band-row">
                      <div class="cp-name" [class.is-services]="!!c.services" [class.is-goods]="!!c.goods && !c.services" [attr.data-testid]="'cat-name-' + (c.category ?? 'none')">
                        <span class="cp-name-text">{{ c.category ?? i18n.t('cat.none') }}</span>
                        <span class="cp-tags">
                          @if (c.services) { <em class="cp-tag is-services">{{ i18n.t('cat.services') }}</em> }
                          @if (c.goods) { <em class="cp-tag is-goods">{{ i18n.t('cat.goods') }}</em> }
                          @if (owner() && c.total.margin_percent !== null && c.total.margin_percent !== undefined) {
                            <small>{{ i18n.t('cat.margin', c.total.margin_percent) }}</small>
                          }
                        </span>
                      </div>
                      <b [class.cp-neg]="val(c.total) < 0" [attr.data-testid]="'cat-total-' + (c.category ?? 'none')">{{ tsh(val(c.total)) }}</b>
                    </div>
                  </td>
                </tr>
                @if (c.goods; as g) {
                  <tr class="cp-kind-row"><td [attr.colspan]="cols()"><span class="cp-kind is-goods">{{ i18n.t('cat.goods') }}</span></td></tr>
                  @for (i of g.items; track i.name; let n = $index) {
                    <ng-container *ngTemplateOutlet="line; context: { $implicit: i, odd: n % 2 === 1, service: false }" />
                  }
                  <ng-container *ngTemplateOutlet="sub; context: { $implicit: g, label: i18n.t('cat.sub.goods'), id: 'cat-sub-goods-' + (c.category ?? 'none') }" />
                }
                @if (c.services; as s) {
                  <tr class="cp-kind-row"><td [attr.colspan]="cols()"><span class="cp-kind is-services">{{ i18n.t('cat.services') }}</span></td></tr>
                  @for (i of s.items; track i.name; let n = $index) {
                    <ng-container *ngTemplateOutlet="line; context: { $implicit: i, odd: n % 2 === 1, service: true }" />
                  }
                  <ng-container *ngTemplateOutlet="sub; context: { $implicit: s, label: i18n.t('cat.sub.services'), id: 'cat-sub-services-' + (c.category ?? 'none') }" />
                }
                @if (c.goods && c.services) {
                  <ng-container *ngTemplateOutlet="sub; context: { $implicit: c.total, label: i18n.t('cat.total'), id: 'cat-sum-' + (c.category ?? 'none'), kind: 'strong' }" />
                }
              }
              @if (totals(); as t) {
                <ng-container *ngTemplateOutlet="sub; context: { $implicit: t.goods, label: i18n.t('cat.totals.goods'), id: 'cat-totals-goods' }" />
                <ng-container *ngTemplateOutlet="sub; context: { $implicit: t.services, label: i18n.t('cat.totals.services'), id: 'cat-totals-services' }" />
                <ng-container *ngTemplateOutlet="sub; context: { $implicit: t.all, label: i18n.t('cat.totals.all'), id: 'cat-totals-all', kind: 'all' }" />
              }
            </tbody>
          </table>
        </div>
      </div>
    }

    <!-- one item: its name (and, for a service, the goods it used up), quantity, sold, cost, profit -->
    <ng-template #line let-i let-odd="odd" let-service="service">
      <tr class="cp-item" [class.is-odd]="odd">
        <td>
          <span class="cp-item-name">{{ i.name }}</span>
          @if (service && owner() && (i.materials ?? []).length) {
            <span class="cp-note" [attr.data-testid]="'cat-used-' + i.name">{{ i18n.t('cat.used.list') }}: {{ materials(i) }}</span>
          }
        </td>
        <td class="num">{{ i.qty }}</td>
        <td class="num">{{ tsh(i.sales) }}</td>
        @if (owner()) {
          <td class="num">{{ tsh(i.cost) }}</td>
          <td class="num cp-profit" [class.cp-neg]="i.profit < 0">{{ tsh(i.profit) }}</td>
        }
      </tr>
    </ng-template>

    <!-- a subtotal, a category's total, or a line of the totals at the foot -->
    <ng-template #sub let-p let-label="label" let-id="id" let-kind="kind">
      <tr class="cp-sub" [class.is-strong]="kind === 'strong'" [class.is-all]="kind === 'all'">
        <td>{{ label }}</td>
        <td class="num">{{ p.qty ?? '' }}</td>
        <td class="num" [attr.data-testid]="owner() ? null : id">{{ tsh(p.sales) }}</td>
        @if (owner()) {
          <td class="num">{{ tsh(cost(p)) }}</td>
          <td class="num" [class.cp-neg]="p.profit < 0" [attr.data-testid]="id">{{ tsh(p.profit) }}</td>
        }
      </tr>
    </ng-template>
  `,
  styles: [
    `
      :host { display: block; }
      .cp-eyebrow { font-size: 10px; font-weight: 900; letter-spacing: 0.1em; text-transform: uppercase; opacity: 0.6; }
      .cp-title { font-size: 16px; font-weight: 900; margin-bottom: 8px; }

      /* the box: the phone's rounded edge with a thin light line; a narrow screen scrolls the table sideways, never squeezes it */
      .cp-scroll { overflow-x: auto; border: 1px solid rgba(255, 255, 255, 0.24); border-radius: 10px; background: #1d4a5a; }
      .cp-table { width: 100%; min-width: 370px; table-layout: fixed; border-collapse: collapse; color: #fff; font-size: 13px; }
      .cp-table.is-owner { min-width: 530px; }
      .cp-table col.w-qty { width: 58px; }
      .cp-table col.w-money { width: 112px; }
      .cp-table th, .cp-table td { padding: 8px; border: 0.8px solid rgba(255, 255, 255, 0.24); vertical-align: middle; text-align: left; color: #fff; }
      .cp-table tr > :first-child { border-left: 0; }
      .cp-table tr > :last-child { border-right: 0; }
      .cp-table thead tr:first-child > th { border-top: 0; }
      .cp-table tbody tr:last-child > td { border-bottom: 0; }
      .cp-table .num { text-align: right; white-space: nowrap; }
      .cp-table td:first-child { overflow-wrap: anywhere; }

      /* the heading: teal to blue, white capitals */
      .cp-table thead th { background: linear-gradient(90deg, #0e7490, #1d4ed8); font-size: 11.5px; font-weight: 900; letter-spacing: 0.05em; text-transform: uppercase;
        border-color: rgba(255, 255, 255, 0.3); white-space: nowrap; }
      .cp-table thead { background: linear-gradient(90deg, #0e7490, #1d4ed8); }

      /* a category's band: services blue, goods amber, with a thick edge on the left */
      .cp-table tr.cp-band > td { background: rgba(59, 97, 226, 0.18); border-left: 4px solid #3b61e2; padding: 10px; }
      .cp-table tr.cp-band.is-goods > td { background: rgba(245, 158, 11, 0.18); border-left-color: #f59e0b; }
      .cp-band-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .cp-band-row > b { font-weight: 900; font-size: 15px; white-space: nowrap; }
      .cp-name { flex: 1; min-width: 0; }
      .cp-name-text { display: block; font-weight: 900; font-size: 14.5px; color: #fff; }
      .cp-tags { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 4px; }
      .cp-tags small { font-size: 11.5px; font-weight: 700; color: rgba(255, 255, 255, 0.7); }
      .cp-tag { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 9.5px; font-style: normal; font-weight: 900; letter-spacing: 0.06em;
        text-transform: uppercase; color: #fff; }
      .cp-tag.is-services { background: rgba(59, 97, 226, 0.2); border: 1px solid rgba(59, 97, 226, 0.6); }
      .cp-tag.is-goods { background: rgba(245, 158, 11, 0.2); border: 1px solid rgba(245, 158, 11, 0.6); }

      /* "GOODS" / "SERVICES" over a category's items */
      .cp-table tr.cp-kind-row > td { padding: 6px 10px 4px; }
      .cp-kind { font-size: 10.5px; font-weight: 900; letter-spacing: 0.1em; text-transform: uppercase; }
      .cp-kind.is-services { color: #93b4ff; }
      .cp-kind.is-goods { color: #fcd34d; }

      /* the items: soft stripes, the name bold, the goods a service used in small grey under it */
      .cp-table tr.cp-item > td { background: rgba(255, 255, 255, 0.025); font-size: 12.5px; font-weight: 600; }
      .cp-table tr.cp-item.is-odd > td { background: rgba(255, 255, 255, 0.07); }
      .cp-item-name { display: block; font-weight: 700; font-size: 13px; }
      .cp-note { display: block; margin-top: 2px; font-size: 11px; font-weight: 500; color: rgba(255, 255, 255, 0.6); }
      .cp-table td.cp-profit { font-weight: 800; }

      /* subtotals, a category's total and the totals: tinted in the app's cyan, a firmer line above */
      .cp-table tr.cp-sub > td { background: rgba(32, 184, 206, 0.1); border-top: 1px solid rgba(32, 184, 206, 0.55); font-weight: 800; font-size: 12.5px; }
      .cp-table tr.cp-sub > td:first-child { font-weight: 900; }
      .cp-table tr.cp-sub.is-strong > td { background: rgba(32, 184, 206, 0.18); border-top-width: 1.4px; }
      .cp-table tr.cp-sub.is-all > td { background: rgba(32, 184, 206, 0.32); border-top-width: 1.4px; font-size: 14px; }
      .cp-table .cp-neg { color: #ff9b9b; }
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
  /** How many columns the table has: item, qty, sold, and cost and profit for the owner. */
  protected readonly cols = computed(() => (this.owner() ? 5 : 3));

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

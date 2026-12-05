import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { focusRow } from '../../core/notification-target';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { AccountantApi } from '../../core/accountant-api.service';
import { AuthService } from '../../core/auth.service';
import { CapabilitiesService } from '../../core/capabilities.service';
import { dayOf, eatDateTime, offline, parseAmount, serverMessage, tsh } from '../../core/format';
import { I18nService } from '../../core/i18n.service';
import { SaleRow } from '../../core/models';
import { ReceiptSize, printReceipt, rememberReceiptSize } from '../../core/receipt';
import { periodRange } from '../money/money';
import { CategoryProfitComponent } from '../../shared/components/category-profit/category-profit';
import { ByCategoryData } from '../../core/models';
import { ReceiptSizeComponent } from '../../shared/components/receipt-size/receipt-size';
import { MotionService } from '../../core/services/motion.service';
import { SortState, nextSort, sortArrow, sorted } from '../../core/sort';
import { ToastService } from '../../core/services/toast.service';
import { PAYMENT_CHANNELS } from '../../core/till.service';
import { SaleDetail, SaleReturn, StaffMember, TillApi, UsualGood } from '../../core/till-api.service';
import { Product } from '../../core/till.models';
import { ModalDialogComponent } from '../../shared/components/modal-dialog/modal-dialog';
import { ListBarComponent } from '../../shared/components/list-bar/list-bar';
import { TableToolbarComponent } from '../../shared/components/table-toolbar/table-toolbar';
import { CountUpDirective } from '../../shared/ui/count-up.directive';
import { StickyRowDirective } from '../../shared/ui/sticky-row.directive';
import { MoneyDirective } from '../../shared/ui/money.directive';

type Status = '' | 'paid' | 'partial' | 'debt';

/** One line being added to a bill already made: what, how many, the price, who served and (a service) the goods it used. */
/** One row of an Add-to-the-bill list: a product at its usual price, or at one of its other prices (Kufumua: big size, small size ...). */
interface AddChoice {
  key: string;
  product: Product;
  /** The other price's name; '' for the usual price. */
  label: string;
  price: number;
}

interface AddLine {
  productId: number;
  name: string;
  isService: boolean;
  qtyText: string;
  priceText: string;
  staffId: string;
  goods: { product_id: number; name: string; qtyText: string }[];
}

/**
 * The sales that were made, for a period: how many, how much was billed, how much came in and how much is still owed, then each sale
 * with what was in it and how it was paid. Reading only: sales are rung up at the till (the mobile app).
 */
@Component({
  selector: 'app-sales',
  imports: [FormsModule, RouterLink, CategoryProfitComponent, ReceiptSizeComponent, ModalDialogComponent, TableToolbarComponent, ListBarComponent, CountUpDirective, MoneyDirective, StickyRowDirective],
  templateUrl: './sales.html',
})
export class SalesPage implements OnInit {
  private readonly api = inject(AccountantApi);
  private readonly till = inject(TillApi);
  private readonly toast = inject(ToastService);
  protected readonly auth = inject(AuthService);
  private readonly caps = inject(CapabilitiesService);
  protected readonly i18n = inject(I18nService);
  protected readonly motion = inject(MotionService);


  /** The day shown (chosen with the date picker): today to begin with. */
  protected readonly date = signal(dayOf(new Date()));
  protected readonly todayIso = dayOf(new Date());
  protected readonly status = signal<Status>('');
  protected readonly statuses: Status[] = ['', 'paid', 'partial', 'debt'];
  protected readonly query = signal('');

  protected readonly rows = signal<SaleRow[]>([]);
  protected readonly total = signal(0); // sales matching, across all pages
  protected readonly page = signal(1);
  protected readonly perPage = signal(25);
  protected readonly pageSizes = [10, 25, 50, 100];
  protected readonly summary = signal<{ count: number; total: number; paid: number; debt: number } | null>(null);
  protected readonly open = signal<number | null>(null);
  protected readonly loading = signal(true);

  // The page in view can be sorted by any column header; the server still decides which sales are on the page.
  protected readonly sort = signal<SortState | null>(null);
  protected readonly arrow = sortArrow;
  protected readonly shown = computed(() =>
    sorted(this.rows(), this.sort(), (s, k) =>
      k === 'number' ? s.number : k === 'when' ? s.created_at : k === 'customer' ? (s.customer_name ?? '') : k === 'total' ? s.total : k === 'paid' ? s.paid_total : this.cancelled(s) ? 'cancelled' : s.payment_status
    ),
  );
  protected readonly error = signal<string | null>(null);

  protected readonly tsh = tsh;
  protected readonly channels = PAYMENT_CHANNELS;
  protected readonly canSell = computed(() => this.auth.can('inv_create_sales'));

  // ---- "By category": what each category sold and earned in a period (for whoever may read reports)
  protected readonly canSeeCategories = computed(() => this.auth.canAny('inv_view_monthly_report', 'inv_view_dashboard'));
  protected readonly view = signal<'list' | 'category'>('list');
  protected readonly quickPeriods = ['today', 'yesterday', 'last7', 'thisWeek', 'lastWeek', 'thisMonth', 'lastMonth', 'thisYear'] as const;
  protected readonly catPeriod = signal<string>('thisMonth');
  protected readonly catFrom = signal(periodRange('thisMonth', new Date())[0]);
  protected readonly catTo = signal(periodRange('thisMonth', new Date())[1]);
  protected readonly catData = signal<ByCategoryData | null>(null);
  protected readonly catLoading = signal(false);
  protected readonly catError = signal('');
  private catAsked = 0;

  protected setView(v: 'list' | 'category'): void {
    this.view.set(v);
    if (v === 'category' && !this.catData() && !this.catLoading()) void this.loadCategories();
  }

  protected quickName(p: string): string {
    return this.i18n.t('pl.p.' + p);
  }

  /** A quick pick fills in the two dates and shows the report; writing a date by hand leaves "Pick dates" selected. */
  protected pickCat(p: string): void {
    this.catPeriod.set(p);
    if (p === 'custom') return;
    const [a, b] = periodRange(p as 'today', new Date());
    this.catFrom.set(a);
    this.catTo.set(b);
    void this.loadCategories();
  }

  protected setCatFrom(v: string): void {
    this.catFrom.set(v);
    this.catChanged();
  }

  protected setCatTo(v: string): void {
    this.catTo.set(v);
    this.catChanged();
  }

  private catChanged(): void {
    this.catPeriod.set('custom');
    const day = /^\d{4}-\d{2}-\d{2}$/;
    if (day.test(this.catFrom()) && day.test(this.catTo()) && this.catFrom() <= this.catTo()) void this.loadCategories();
  }

  protected async loadCategories(): Promise<void> {
    const ticket = ++this.catAsked;
    this.catLoading.set(true);
    this.catError.set('');
    try {
      const data = await firstValueFrom(this.api.salesByCategory(this.catFrom(), this.catTo()));
      if (ticket === this.catAsked) this.catData.set(data);
    } catch (err) {
      if (ticket === this.catAsked) this.catError.set(offline(err) ? this.i18n.t('error.offline') : serverMessage(err) || this.i18n.t('error.generic'));
    } finally {
      if (ticket === this.catAsked) this.catLoading.set(false);
    }
  }
  protected readonly canManage = computed(() => this.auth.can('inv_manage_sales'));
  /** Correcting how a sale was paid: a salon's feature, for whoever may change sales (the owner, the admin, the accountant). */
  protected readonly canFixPayments = computed(() => this.auth.service() === 'salon' && this.canManage());
  /** Deleting a sale and taking goods back are the owner's rights; without them the person writes a request with a comment instead. */
  protected readonly canCancel = computed(() => this.auth.can('inv_cancel_sales'));
  protected readonly canReturn = computed(() => this.auth.can('inv_return_sales'));

  // ---- what can be done to a sale
  protected readonly payFor = signal<SaleRow | null>(null);
  /** After a payment on a salon visit that had Late in/out services: how the visit divides (Late in/out went apart, the rest is the bill). */
  protected readonly lateCard = signal<{ number: string; late: number; bill: number; services: string } | null>(null);
  protected payText = '';
  protected payMethod = 'cash';
  protected payReference = '';
  protected readonly fixFor = signal<SaleRow | null>(null);
  protected readonly fixLines = signal<{ id?: number; method: string; amountText: string; reference: string }[]>([]);
  protected fixReason = '';
  /** The bill is made equal to what was paid (more or less than before), with no item added and no debt left. */
  protected readonly fixAdjust = signal(false);
  // ---- add services or goods to a bill already made (salon)
  protected readonly addFor = signal<SaleRow | null>(null);
  protected readonly addLines = signal<AddLine[]>([]);
  /** The two fields of the dialog: services and goods, each with its own search and its own list. */
  protected readonly addPick = { service: signal<AddChoice[]>([]), goods: signal<AddChoice[]>([]) };
  protected addQuery = { service: '', goods: '' };
  protected readonly staffList = signal<StaffMember[]>([]);
  private catalog: Product[] = [];
  protected readonly cancelFor = signal<SaleRow | null>(null);
  protected cancelReason = '';
  protected readonly returnFor = signal<SaleDetail | null>(null);
  protected readonly returnQty = signal<Record<number, number>>({});
  protected returnReason = '';
  protected returnRestock = true;
  protected readonly busy = signal(false);
  protected readonly actionError = signal('');
  protected readonly returns = signal<SaleReturn[]>([]);
  private timer: ReturnType<typeof setTimeout> | null = null;

  ngOnInit(): void {
    void this.load();
    void this.loadReturns();
  }


  ngOnDestroy(): void {
    if (this.timer) clearTimeout(this.timer);
  }

  protected setDate(value: string): void {
    this.date.set(/^\d{4}-\d{2}-\d{2}$/.test(value) ? value : dayOf(new Date()));
    this.page.set(1);
    void this.load();
  }

  protected setStatus(s: Status): void {
    this.status.set(s);
    this.page.set(1);
    void this.load();
  }

  /** Searching waits for a pause in typing, so it does not ask the server on every letter. */
  protected setQuery(q: string): void {
    this.query.set(q);
    this.page.set(1);
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.load(), 350);
  }

  protected setPerPage(n: number): void {
    this.perPage.set(n);
    this.page.set(1);
    void this.load();
  }

  protected goTo(page: number): void {
    this.page.set(page);
    void this.load();
  }

  protected async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    this.open.set(null);
    const filters = { from: this.date(), to: this.date(), status: this.status(), q: this.query().trim() };
    try {
      const [list, summary] = await Promise.all([firstValueFrom(this.api.sales({ ...filters, page: this.page(), per_page: this.perPage(), order: 'asc' })), firstValueFrom(this.api.salesSummary(filters))]);
      this.rows.set(list.data);
      this.total.set(list.meta?.total ?? list.data.length);
      this.summary.set(summary);
      this.motion.tick.update((n) => n + 1);
    } catch (err) {
      this.error.set(offline(err) ? this.i18n.t('error.offline') : (serverMessage(err) ?? this.i18n.t('error.generic')));
    } finally {
      this.loading.set(false);
    }
  }

  protected sortBy(key: string): void {
    this.sort.update((c) => nextSort(c, key));
  }

  protected toggle(id: number): void {
    this.open.update((o) => (o === id ? null : id));
  }

  /** When a sale was made, as the clock in Tanzania showed it. */
  protected whenText(iso: string): string {
    return eatDateTime(iso);
  }

  protected itemsText(s: SaleRow): string {
    const items = s.items ?? [];
    if (!items.length) return '';
    const first = items.slice(0, 2).map((i) => `${i.product_name} ×${i.qty ?? 1}`).join(', ');
    return items.length > 2 ? `${first} +${items.length - 2}` : first;
  }

  protected noun(): string {
    return this.i18n.t(this.total() === 1 ? 'sales.noun.one' : 'sales.noun.many');
  }

  protected cancelled(s: SaleRow): boolean {
    return !!s.cancelled_at;
  }

  protected paymentMethod(m: string | null): string {
    const key = `pay.${m ?? 'cash'}`;
    const label = this.i18n.t(key);
    return label === key ? (m ?? '') : label;
  }

  // ------------------------------------------------------------------ actions on a sale
  private fail(err: unknown): string {
    return offline(err) ? this.i18n.t('error.offline') : (serverMessage(err) ?? this.i18n.t('error.generic'));
  }

  protected owing(s: SaleRow): number {
    return this.cancelled(s) ? 0 : Math.max(0, s.total - s.paid_total);
  }

  /** What was paid into the sale itself (refunds taken off); a salon's Late in/out is paid at once and is not in it. */
  protected paidSubtotal(s: SaleRow): number {
    return (s.payments ?? []).reduce((n, p) => n + p.amount, 0);
  }

  protected lateNames(s: SaleRow): string {
    return (s.late_in_out ?? []).map((l) => `${l.name} ×${l.quantity}`).join(', ');
  }

  protected openPay(s: SaleRow): void {
    this.payText = String(this.owing(s));
    this.payMethod = 'cash';
    this.payReference = '';
    this.actionError.set('');
    this.payFor.set(s);
  }

  protected async savePayment(): Promise<void> {
    const s = this.payFor();
    const amount = parseAmount(this.payText);
    if (!s) return;
    if (Number.isNaN(amount) || amount <= 0) return this.actionError.set(this.i18n.t('sales.pay.err'));
    if (amount > this.owing(s)) return this.actionError.set(this.i18n.t('sales.pay.toomuch', tsh(this.owing(s))));
    this.busy.set(true);
    try {
      await firstValueFrom(this.till.recordPayment(s.id, amount, this.payMethod, this.payMethod === 'cash' ? undefined : this.payReference.trim() || undefined));
      this.payFor.set(null);
      if ((s.late_in_out_total ?? 0) > 0) {
        this.lateCard.set({ number: s.number, late: s.late_in_out_total ?? 0, bill: s.total, services: (s.late_in_out ?? []).map((l) => `${l.name} ×${l.quantity}`).join(', ') });
      }
      this.toast.success(this.i18n.t('sales.pay.saved', tsh(amount)), this.i18n.t('common.done'));
      await this.load();
    } catch (err) {
      this.actionError.set(this.fail(err));
    } finally {
      this.busy.set(false);
    }
  }

  // ---- correct how a sale was paid (salon)
  protected openFix(s: SaleRow): void {
    const own = (s.payments ?? []).filter((p) => p.amount > 0);
    this.fixLines.set(own.map((p) => ({ id: p.id, method: p.method ?? 'cash', amountText: String(p.amount), reference: p.reference ?? '' })));
    if (!own.length) this.fixLines.set([{ method: 'cash', amountText: '', reference: '' }]);
    this.fixReason = '';
    this.fixAdjust.set(false);
    this.actionError.set('');
    this.fixFor.set(s);
  }

  protected addFixLine(): void {
    this.fixLines.update((l) => [...l, { method: 'cash', amountText: '', reference: '' }]);
  }

  protected removeFixLine(i: number): void {
    this.fixLines.update((l) => l.filter((_, k) => k !== i));
  }

  protected setFixLine(i: number, patch: Partial<{ method: string; amountText: string; reference: string }>): void {
    this.fixLines.update((l) => l.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  }

  /** What the lines add up to, as the sale would then stand paid. */
  protected fixSum(): number {
    return this.fixLines().reduce((n, l) => n + (parseAmount(l.amountText) || 0), 0);
  }

  /** The change of the bill when it follows the payments, signed: "+5,000" or "-2,000". */
  protected fixDiff(): string {
    const d = this.fixSum() - (this.fixFor()?.total ?? 0);
    return `${d > 0 ? '+' : d < 0 ? '-' : ''}${tsh(Math.abs(d))}`;
  }

  protected async saveFix(): Promise<void> {
    const s = this.fixFor();
    if (!s) return;
    const lines = this.fixLines();
    if (!lines.length || lines.some((l) => Number.isNaN(parseAmount(l.amountText)) || parseAmount(l.amountText) <= 0)) return this.actionError.set(this.i18n.t('sales.fix.err.amount'));
    const refunded = (s.payments ?? []).filter((p) => p.amount < 0).reduce((n, p) => n + p.amount, 0);
    const adjust = this.fixAdjust();
    if (adjust && this.fixSum() + refunded < 1) return this.actionError.set(this.i18n.t('sales.fix.err.amount'));
    if (!adjust && this.fixSum() + refunded > s.total + 0.01) return this.actionError.set(this.i18n.t('sales.fix.err.more', tsh(s.total)));
    if (this.fixReason.trim().length < 3) return this.actionError.set(this.i18n.t('sales.fix.err.reason'));
    this.busy.set(true);
    try {
      await firstValueFrom(
        this.till.correctPayments(
          s.id,
          this.fixReason.trim(),
          lines.map((l) => ({ ...(l.id ? { id: l.id } : {}), method: l.method, amount: parseAmount(l.amountText), ...(l.method !== 'cash' && l.reference.trim() ? { reference: l.reference.trim() } : {}) })),
          adjust ? Math.round((this.fixSum() + refunded) * 100) / 100 : undefined,
        ),
      );
      this.fixFor.set(null);
      this.toast.success(this.i18n.t('sales.fix.saved', s.number), this.i18n.t('common.done'));
      await this.load();
    } catch (err) {
      this.actionError.set(this.fail(err));
    } finally {
      this.busy.set(false);
    }
  }

  // ---- add to the bill (salon)
  protected async openAdd(s: SaleRow): Promise<void> {
    this.addLines.set([]);
    this.addQuery = { service: '', goods: '' };
    this.addPick.service.set([]);
    this.addPick.goods.set([]);
    this.actionError.set('');
    this.addFor.set(s);
    try {
      const [products, staff] = await Promise.all([
        this.catalog.length ? Promise.resolve(null) : firstValueFrom(this.till.products('')),
        this.staffList().length ? Promise.resolve(null) : firstValueFrom(this.till.salonStaff()),
      ]);
      if (products) this.catalog = products.items;
      if (staff) this.staffList.set(staff);
    } catch (err) {
      this.actionError.set(this.fail(err));
    }
  }

  /** What of the catalogue belongs in this field: the services, or the goods. */
  private pool(kind: 'service' | 'goods'): Product[] {
    return this.catalog.filter((p) => (kind === 'service' ? p.isService : !p.isService));
  }

  /** A product is offered at its usual price and at each of its other prices, so the accountant can pick the very price the client paid. */
  private choices(list: Product[]): AddChoice[] {
    return list.flatMap((p) => [
      { key: String(p.id), product: p, label: '', price: p.sellingPrice },
      ...p.priceOptions.map((o, i) => ({ key: `${p.id}-${i}`, product: p, label: o.label, price: o.price })),
    ]);
  }

  protected searchAdd(kind: 'service' | 'goods', q: string): void {
    this.addQuery[kind] = q;
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    this.addPick[kind].set(words.length ? this.choices(this.pool(kind).filter((p) => words.every((w) => `${p.name} ${p.sku} ${p.priceOptions.map((o) => o.label).join(' ')}`.toLowerCase().includes(w))).slice(0, 100)) : []);
  }

  /** Pressing anywhere in a search field lists what can be added (no need for the arrow); it never closes the list. */
  protected openAddList(kind: 'service' | 'goods'): void {
    if (!this.addPick[kind]().length) this.toggleAddList(kind);
  }

  /** The arrow in a search field: opens the list of everything of that kind that can be added (A to Z, the first 100; typing narrows it), or closes it. */
  protected toggleAddList(kind: 'service' | 'goods'): void {
    if (this.addPick[kind]().length) return this.addPick[kind].set([]);
    this.searchAdd(kind, this.addQuery[kind]);
    if (!this.addPick[kind]().length) this.addPick[kind].set(this.choices(this.pool(kind).slice(0, 100)));
  }

  /** What a goods item has on the shelf, or that it is out: shown beside it so nobody picks what cannot be sold. */
  protected stockNote(p: Product): string {
    return p.quantity > 0 ? this.i18n.t('sales.add.stock', `${p.quantity} ${p.unit}`.trim()) : this.i18n.t('sales.add.out');
  }

  /** The first goods line asking for more than the shelf holds (the same item on two lines is added up), or null. */
  private shortOnShelf(lines: AddLine[]): { name: string; have: number } | null {
    const asked = new Map<number, number>();
    for (const l of lines) if (!l.isService) asked.set(l.productId, (asked.get(l.productId) ?? 0) + (Math.floor(Number(l.qtyText)) || 0));
    for (const l of lines) {
      if (l.isService) continue;
      const have = this.catalog.find((p) => p.id === l.productId)?.quantity;
      if (have !== undefined && (asked.get(l.productId) ?? 0) > have) return { name: l.name, have };
    }
    return null;
  }

  protected async chooseAdd(c: AddChoice): Promise<void> {
    const p = c.product;
    const line: AddLine = { productId: p.id, name: c.label ? `${p.name} · ${c.label}` : p.name, isService: p.isService, qtyText: '1', priceText: String(c.price), staffId: '', goods: [] };
    this.addLines.update((l) => [...l, line]);
    this.addQuery = { service: '', goods: '' };
    this.addPick.service.set([]);
    this.addPick.goods.set([]);
    if (p.isService) {
      try {
        const goods: UsualGood[] = await firstValueFrom(this.till.usualGoods(p.id));
        this.addLines.update((l) => l.map((x) => (x === line ? { ...x, goods: goods.map((g) => ({ product_id: g.product_id, name: g.name, qtyText: String(g.quantity) })) } : x)));
      } catch {
        /* the usual goods are only a help: the server uses them when none are sent */
      }
    }
  }

  protected setAddLine(i: number, patch: Partial<AddLine>): void {
    this.addLines.update((l) => l.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  }

  protected setAddGood(i: number, g: number, qtyText: string): void {
    this.addLines.update((l) => l.map((x, k) => (k === i ? { ...x, goods: x.goods.map((y, n) => (n === g ? { ...y, qtyText } : y)) } : x)));
  }

  protected removeAddLine(i: number): void {
    this.addLines.update((l) => l.filter((_, k) => k !== i));
  }

  /** What the new lines come to (the bill grows by this). */
  protected addSum(): number {
    return this.addLines().reduce((n, l) => n + (parseAmount(l.priceText) || 0) * (Math.floor(Number(l.qtyText)) || 0), 0);
  }

  protected async saveAdd(): Promise<void> {
    const s = this.addFor();
    if (!s) return;
    const lines = this.addLines();
    if (!lines.length) return this.actionError.set(this.i18n.t('sales.add.err.none'));
    if (lines.some((l) => !(Math.floor(Number(l.qtyText)) >= 1) || Number.isNaN(parseAmount(l.priceText)))) return this.actionError.set(this.i18n.t('sales.add.err.qty'));
    if (lines.some((l) => l.isService && !l.staffId)) return this.actionError.set(this.i18n.t('sales.add.err.staff'));
    const short = this.shortOnShelf(lines);
    if (short) return this.actionError.set(this.i18n.t('sales.add.err.stock', short.name, String(short.have)));
    this.busy.set(true);
    try {
      await firstValueFrom(
        this.till.addItems(
          s.id,
          lines.map((l) => ({
            product_id: l.productId,
            quantity: Math.floor(Number(l.qtyText)),
            unit_price: parseAmount(l.priceText),
            ...(l.staffId ? { staff_id: l.staffId } : {}),
            ...(l.isService ? { materials: l.goods.map((g) => ({ product_id: g.product_id, quantity: Math.floor(Number(g.qtyText)) || 0 })).filter((g) => g.quantity > 0) } : {}),
          })),
        ),
      );
      this.addFor.set(null);
      this.toast.success(this.i18n.t('sales.add.saved', tsh(this.addSum())), this.i18n.t('common.done'));
      await this.load();
    } catch (err) {
      this.actionError.set(this.fail(err));
    } finally {
      this.busy.set(false);
    }
  }

  protected openCancel(s: SaleRow): void {
    this.cancelReason = '';
    this.actionError.set('');
    this.cancelFor.set(s);
  }

  protected async saveCancel(): Promise<void> {
    const s = this.cancelFor();
    if (!s) return;
    if (!this.cancelReason.trim()) return this.actionError.set(this.i18n.t(this.canCancel() ? 'sales.cancel.err' : 'sales.ask.err'));
    if (!this.canCancel() && this.cancelReason.trim().length < 3) return this.actionError.set(this.i18n.t('sales.ask.err'));
    this.busy.set(true);
    try {
      if (this.canCancel()) {
        await firstValueFrom(this.till.cancelSale(s.id, this.cancelReason.trim()));
        this.cancelFor.set(null);
        this.toast.success(this.i18n.t('sales.cancel.done', s.number), this.i18n.t('common.done'));
        await this.load();
      } else {
        // Not theirs to delete: ask the owner for it, with the comment the owner will read on this sale.
        const d = await firstValueFrom(this.till.sale(s.id));
        const lines = d.items.map((i) => ({ product_id: i.product_id, quantity: i.qty ?? i.quantity, unit_price: i.unit_price, restock: true }));
        await firstValueFrom(this.till.createReturn({ sale_id: s.id, type: 'cancellation', reason: this.cancelReason.trim(), lines }));
        this.cancelFor.set(null);
        this.toast.success(this.i18n.t('sales.ask.sent'), this.i18n.t('common.done'));
        await this.loadReturns();
      }
    } catch (err) {
      this.actionError.set(this.fail(err));
    } finally {
      this.busy.set(false);
    }
  }

  /** The sale whose receipt is being printed: the paper is asked first. */
  protected readonly printing = signal<SaleRow | null>(null);

  protected receipt(s: SaleRow): void {
    this.printing.set(s);
  }

  protected async printOn(size: ReceiptSize): Promise<void> {
    const s = this.printing();
    this.printing.set(null);
    if (!s) return;
    rememberReceiptSize(size);
    try {
      printReceipt(await firstValueFrom(this.till.sale(s.id)), this.caps.receiptHeader(), (k) => this.i18n.t(k), size);
    } catch (err) {
      this.toast.error(this.fail(err), this.i18n.t('error.title'));
    }
  }

  protected async openReturn(s: SaleRow): Promise<void> {
    this.actionError.set('');
    this.returnReason = '';
    this.returnRestock = true;
    try {
      const d = await firstValueFrom(this.till.sale(s.id));
      this.returnQty.set(Object.fromEntries(d.items.map((i) => [i.product_id, 0])));
      this.returnFor.set(d);
    } catch (err) {
      this.toast.error(this.fail(err), this.i18n.t('error.title'));
    }
  }

  protected setReturnQty(productId: number, max: number, text: string): void {
    const n = Math.min(max, Math.max(0, Math.floor(Number(text)) || 0));
    this.returnQty.update((q) => ({ ...q, [productId]: n }));
  }

  protected async saveReturn(): Promise<void> {
    const d = this.returnFor();
    if (!d) return;
    const lines = d.items
      .filter((i) => (this.returnQty()[i.product_id] ?? 0) > 0)
      .map((i) => ({ product_id: i.product_id, quantity: this.returnQty()[i.product_id], unit_price: i.unit_price, restock: this.returnRestock }));
    if (!lines.length) return this.actionError.set(this.i18n.t('sales.return.err'));
    if (!this.canReturn() && this.returnReason.trim().length < 3) return this.actionError.set(this.i18n.t('sales.ask.err'));
    this.busy.set(true);
    try {
      await firstValueFrom(this.till.createReturn({ sale_id: d.id, type: 'return', reason: this.returnReason.trim() || undefined, lines }));
      this.returnFor.set(null);
      this.toast.success(this.i18n.t(this.canReturn() ? 'sales.return.sent' : 'sales.ask.sent'), this.i18n.t('common.done'));
      await this.loadReturns();
    } catch (err) {
      this.actionError.set(this.fail(err));
    } finally {
      this.busy.set(false);
    }
  }

  private readonly route = inject(ActivatedRoute);

  protected async loadReturns(): Promise<void> {
    if (!this.canSell()) return;
    try {
      this.returns.set(await firstValueFrom(this.till.returns('pending')));
    } catch {
      this.returns.set([]);
    }
    // the request a message of the bell was about (?focus=): brought into view and marked
    const focus = this.route.snapshot.queryParamMap.get('focus');
    if (focus) setTimeout(() => focusRow(`[data-testid="ret-row-${focus}"]`), 60);
  }

  /** May this person decide the request (each kind needs its own right)? */
  protected mayDecide(r: SaleReturn): boolean {
    return r.type === 'cancellation' ? this.canCancel() : this.canReturn();
  }

  /** What a request asks for, in words. */
  protected requestKind(r: SaleReturn): string {
    if (r.type === 'cancellation') return this.i18n.t('sales.request.cancel');

    return this.i18n.t('sales.request.return');
  }

  /** The request waiting on a sale (its comment is shown on the sale), if there is one. */
  protected requestFor(s: SaleRow): SaleReturn | undefined {
    return this.returns().find((r) => r.sale_id === s.id);
  }

  protected async decide(r: SaleReturn, decision: 'approved' | 'rejected'): Promise<void> {
    try {
      await firstValueFrom(this.till.decideReturn(r.id, decision));
      const said = decision === 'approved' ? 'sales.return.approved' : 'sales.return.rejected';
      this.toast.success(this.i18n.t(said), this.i18n.t('common.done'));
      await Promise.all([this.loadReturns(), this.load()]);
    } catch (err) {
      this.toast.error(this.fail(err), this.i18n.t('error.title'));
    }
  }

  protected channelName(c: string): string {
    return this.i18n.t(`pay.${c}`);
  }
}

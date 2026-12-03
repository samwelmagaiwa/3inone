import { Component, HostListener, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { AuthService } from '../../core/auth.service';
import { CapabilitiesService } from '../../core/capabilities.service';
import { localizedName, offline, parseAmount, serverMessage, tsh } from '../../core/format';
import { I18nService } from '../../core/i18n.service';
import { Named } from '../../core/products.models';
import { ProductsApi } from '../../core/products-api.service';
import { ReceiptSize, printReceipt, rememberReceiptSize } from '../../core/receipt';
import { ReceiptSizeComponent } from '../../shared/components/receipt-size/receipt-size';
import { ConfirmService } from '../../core/services/confirm.service';
import { ToastService } from '../../core/services/toast.service';
import { activeUnits, CartLine, Customer, PriceOption, Product, SellingUnit } from '../../core/till.models';
import { ClientPackage, CrateType, CreditCheck, ParkedSale, SaleDetail, StaffMember, TillApi } from '../../core/till-api.service';
import { PAYMENT_CHANNELS, PayMode, TillService } from '../../core/till.service';
import { ModalDialogComponent } from '../../shared/components/modal-dialog/modal-dialog';
import { MoneyDirective } from '../../shared/ui/money.directive';

/**
 * The till: find goods, build the cart, say who is buying and how they pay, then save the sale. The same sale, with the same prices and
 * rules, as the mobile app's till (the arithmetic is in core/till-math.ts). Everything here is a plain step with plain words.
 */
/** Starts the note of a sale put aside by this app: what follows is where the sale had got to. */
const PROGRESS = '#wz:';

@Component({
  selector: 'app-till',
  imports: [FormsModule, ReceiptSizeComponent, ModalDialogComponent, MoneyDirective],
  templateUrl: './till.html',
})
export class TillPage implements OnInit, OnDestroy {
  private readonly api = inject(TillApi);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly router = inject(Router);
  protected readonly till = inject(TillService);
  protected readonly caps = inject(CapabilitiesService);
  protected readonly auth = inject(AuthService);
  protected readonly i18n = inject(I18nService);

  protected readonly tsh = tsh;
  protected readonly channels = PAYMENT_CHANNELS;

  // ---- goods
  protected readonly query = signal('');
  protected readonly products = signal<Product[]>([]);
  protected readonly loadingProducts = signal(true);
  protected readonly productError = signal<string | null>(null);
  private timer: ReturnType<typeof setTimeout> | null = null;

  // ---- narrowing the goods (opened on demand, so a till that never uses it asks for nothing more)
  private readonly catalogue = inject(ProductsApi);
  protected readonly filtersOpen = signal(false);
  protected readonly categories = signal<Named[]>([]);
  protected readonly brands = signal<Named[]>([]);
  protected fCategory = '';
  protected fBrand = '';
  protected fKind = '';

  // ---- customer
  protected readonly customerQuery = signal('');
  protected readonly customerHits = signal<Customer[]>([]);
  /** The list under the search box is open (it opens on a click or a key, and closes when the person chooses or leaves). */
  protected readonly custOpen = signal(false);
  protected readonly custActive = signal(-1);
  protected readonly custBusy = signal(false);
  private custSeq = 0;
  /** The discount, voucher and points are asked for only when the person ticks the box. */
  protected readonly perksOn = signal(false);
  protected readonly credit = signal<CreditCheck | null>(null);
  /** Which way of naming the customer is open: find one who is saved, write a new one, or no name at all. */
  protected readonly custTab = signal<'find' | 'new' | 'walkin'>('find');
  protected newName = '';
  protected newPhone = '';
  protected readonly newError = signal('');
  /** True once Save was pressed and something was missing: the empty required fields are then outlined in red. */
  protected readonly tried = signal(false);

  // ---- the steps of the popup: 1 find the goods, 2 what is bought, 3 who buys, 4 how they pay, 5 check everything and save
  protected readonly steps = [1, 2, 3, 4, 5];
  protected readonly step = signal(1);

  /**
   * On a phone the sale is ONE page, in the order of the phone app's till: add services or goods, the cart (with who served), the customer, how
   * it is paid, then charge. (The steps are for a wider screen; the same checks run when the sale is charged.)
   */
  protected readonly flat = signal(typeof window !== 'undefined' && window.innerWidth < 768);
  /** On the one-page sale the list of goods stays closed behind "Add services or goods" once the cart has something in it. */
  protected readonly goodsOpen = signal(false);

  /** Is this step's section put away? (Never on the one-page sale: everything is there to scroll through.) */
  protected hid(n: number): boolean {
    return !this.flat() && this.step() !== n;
  }

  @HostListener('window:resize')
  protected syncFlat(): void {
    this.flat.set(window.innerWidth < 768);
  }
  /** Services, goods or both (a salon sells both): chosen in plain sight above the list. */
  protected readonly kinds = [
    { value: '', label: 'till.kind.all' },
    { value: 'service', label: 'till.filter.service' },
    { value: 'goods', label: 'till.filter.goods' },
  ];

  /** The goods used by a service line, worth what they sell for (null when the usual goods are used and not listed here). */
  protected goodsValue(l: CartLine): number | null {
    if (l.materials === null) return null;
    const all = [...this.goodsCache(), ...this.products()];

    return l.materials.reduce((sum, m) => sum + m.qty * (all.find((p) => p.id === m.productId)?.sellingPrice ?? 0), 0) * l.qty;
  }

  protected paidNow(): number {
    return this.till.mode() === 'cash' ? this.till.totals().total : this.till.mode() === 'partial' ? Math.min(this.till.paid(), this.till.totals().total) : 0;
  }

  protected payChannel(): string {
    if (this.splitOn()) return `${this.channelName(this.till.channel())} ${tsh(this.firstAmount())} + ${this.channelName(this.till.channel2())} ${tsh(this.till.amount2())}`;
    return this.till.mode() === 'cash' ? this.channelName(this.till.channel()) : this.till.mode() === 'partial' ? this.channelName(this.till.partialChannel()) : '—';
  }

  protected payReference(): string {
    if (this.splitOn()) {
      return [this.till.channel() !== 'cash' ? this.till.reference().trim() : '', this.till.channel2() !== 'cash' ? this.till.reference2().trim() : ''].filter(Boolean).join(' · ');
    }
    return (this.till.mode() === 'cash' && this.till.channel() !== 'cash' ? this.till.reference() : this.till.mode() === 'partial' && this.till.partialChannel() !== 'cash' ? this.till.partialReference() : '').trim();
  }

  // ---- paying in full with two methods (cash in hand, the rest by M-Pesa or the bank)
  protected amount2Text = '';
  protected splitOn(): boolean {
    return this.till.mode() === 'cash' && this.till.split();
  }

  /** What the first method covers: the total less the second amount. */
  protected firstAmount(): number {
    return Math.max(0, Math.round((this.till.totals().total - this.till.amount2()) * 100) / 100);
  }

  protected splitOk(): boolean {
    const a = this.till.amount2();
    return a > 0 && a < this.till.totals().total;
  }

  protected setSplit(on: boolean): void {
    this.till.split.set(on);
    this.formError.set('');
    if (on) {
      // the usual case: cash in hand first, the rest by mobile money
      if (this.till.channel2() === this.till.channel()) this.till.channel2.set(this.till.channel() === 'cash' ? 'mpesa' : 'cash');
    } else {
      this.amount2Text = '';
      this.till.amount2.set(0);
      this.till.reference2.set('');
    }
  }

  protected setAmount2(text: string): void {
    this.amount2Text = text;
    const n = parseAmount(text);
    this.till.amount2.set(Number.isNaN(n) ? 0 : n);
  }

  protected setKind(value: string): void {
    this.fKind = value;
    this.setFilters();
  }

  protected stepTitle(n: number): string {
    if (this.till.salon() && n <= 2) return this.i18n.t(n === 1 ? 'till.step1.salon' : 'till.step2.salon');
    return this.i18n.t(['till.step1', 'till.step2', 'till.step3', 'till.step4', 'till.step5'][n - 1]);
  }

  protected stepName(n: number): string {
    if (this.till.salon() && n === 1) return this.i18n.t('till.stepname1.salon');
    return this.i18n.t(['till.stepname1', 'till.stepname2', 'till.stepname3', 'till.stepname4', 'till.stepname5'][n - 1]);
  }

  // ---- salon
  protected readonly staff = signal<StaffMember[]>([]);
  protected readonly packages = signal<ClientPackage[]>([]);
  protected readonly loyaltyBalance = signal(0);
  protected voucherCode = '';
  protected readonly voucherMessage = signal('');
  protected pointsText = '';

  // ---- depot
  protected readonly crateTypes = signal<CrateType[]>([]);

  // ---- choosing a price option / the goods used
  protected readonly optionFor = signal<Product | null>(null);
  protected readonly goodsFor = signal<string | null>(null); // line key
  protected readonly goodsDraft = signal<{ productId: number; name: string; qty: number; price?: number | null; cost?: number | null }[]>([]);
  protected addGoodId = '';
  /** What is typed in the "goods used" card's search: the goods whose name or code holds it are listed to pick from. */
  protected readonly goodsQuery = signal('');
  protected readonly goodsMatches = computed(() => {
    const q = this.goodsQuery().trim().toLowerCase();
    if (!q) return [];
    const taken = new Set(this.goodsDraft().map((g) => g.productId));
    const words = q.split(/\s+/);
    const hit = (p: Product) => {
      const hay = `${p.name} ${p.sku ?? ''} ${p.barcode ?? ''}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    };
    const found = this.goodsOnly().filter((p) => !taken.has(p.id) && hit(p));
    // names that start with what was typed come first
    found.sort((a, b) => Number(!a.name.toLowerCase().startsWith(q)) - Number(!b.name.toLowerCase().startsWith(q)) || a.name.localeCompare(b.name));
    return found.slice(0, 30);
  });

  // ---- paying
  protected paidText = '';
  protected discountText = '';
  protected readonly saving = signal(false);
  protected readonly formError = signal('');
  protected readonly done = signal<SaleDetail | null>(null);
  protected readonly parkedOpen = signal(false);
  protected readonly parked = signal<ParkedSale[]>([]);

  /** A sale paid later (or in part) must be for a saved customer. */
  /** The reason for a typed discount is needed unless a voucher or points explain it. */
  protected readonly reasonNeeded = computed(() => this.till.salon() && this.till.totalDiscount() > 0 && !this.till.voucher().code && this.till.pointsOff() <= 0);
  protected readonly needsCustomer = computed(() => this.till.mode() !== 'cash' && !this.till.customer());
  protected readonly showCrates = computed(() => this.crateTypes().length > 0 && this.caps.useCrates() && this.caps.inventoryType() !== 'retail');
  /** The goods that can be said to have been used for a service: the whole list of goods, whichever tab the list is on. */
  private readonly goodsCache = signal<Product[]>([]);
  protected readonly goodsOnly = computed(() => (this.goodsCache().length ? this.goodsCache() : this.products()).filter((p) => !p.isService && p.active));
  protected readonly balanceDue = computed(() => {
    const t = this.till.totals().total;
    if (this.till.mode() === 'cash') return 0;
    if (this.till.mode() === 'debt') return t;
    return Math.max(0, t - Math.min(Math.max(this.till.paid(), 0), t));
  });

  ngOnInit(): void {
    // A sign-out for doing nothing keeps the sale and how far the popup had got: carry on from there.
    this.till.progressProvider = () => this.progressNote();
    const kept = this.till.takePendingProgress();
    if (kept) this.applyProgress(kept);
    // A salon starts with its services; the goods used for each one are asked after it is chosen.
    if (this.till.salon()) this.fKind = 'service';
    void this.loadProducts();
    if (this.till.salon()) void this.loadSalon();
    void this.loadCrates();
  }

  ngOnDestroy(): void {
    this.till.progressProvider = null;
    if (this.timer) clearTimeout(this.timer);
  }

  private fail(err: unknown): string {
    return offline(err) ? this.i18n.t('error.offline') : (serverMessage(err) ?? this.i18n.t('error.generic'));
  }

  // ------------------------------------------------------------------ goods
  protected async loadProducts(): Promise<void> {
    this.loadingProducts.set(true);
    this.productError.set(null);
    try {
      const r = await firstValueFrom(this.api.products(this.query(), 1, { category: this.fCategory, brand: this.fBrand, kind: this.fKind }));
      this.products.set(r.items);
      this.till.reprice(r.items);
    } catch (err) {
      this.productError.set(this.fail(err));
    } finally {
      this.loadingProducts.set(false);
    }
  }

  /** A phone number is needed for every customer: at least nine digits (spaces and dashes do not count). */
  protected phoneOk(): boolean {
    return this.newPhone.replace(/\D/g, '').length >= 9;
  }

  protected async toggleFilters(): Promise<void> {
    this.filtersOpen.update((o) => !o);
    if (this.filtersOpen() && !this.categories().length && !this.brands().length) {
      try {
        const [c, b] = await Promise.all([firstValueFrom(this.catalogue.named('categories')), firstValueFrom(this.catalogue.named('brands'))]);
        this.categories.set(c.filter((n) => n.status === 'active'));
        this.brands.set(b.filter((n) => n.status === 'active'));
      } catch {
        // the filters are a convenience: the search box still works
      }
    }
  }

  protected setFilters(): void {
    void this.loadProducts();
  }

  protected clearFilters(): void {
    this.fCategory = '';
    this.fBrand = '';
    this.fKind = '';
    void this.loadProducts();
  }

  protected get filtered(): boolean {
    return !!(this.fCategory || this.fBrand || this.fKind);
  }

  protected named(name: string): string {
    return localizedName(name, this.i18n.lang());
  }

  protected setQuery(q: string): void {
    this.query.set(q);
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.loadProducts(), 300);
  }

  /** Enter in the search box: a barcode or code that matches exactly goes straight into the cart (a scanner types it and presses Enter). */
  protected onEnter(): void {
    const q = this.query().trim().toLowerCase();
    if (!q) return;
    const hit = this.products().find((p) => p.barcode.toLowerCase() === q || p.sku.toLowerCase() === q);
    const only = this.products().length === 1 ? this.products()[0] : undefined;
    const p = hit ?? only;
    if (p) {
      this.pick(p);
      this.query.set('');
      void this.loadProducts();
    }
  }

  protected inCart(p: Product): number {
    return this.till.leaving(p.id);
  }

  protected soldOut(p: Product): boolean {
    return !p.isService && p.quantity - this.till.leaving(p.id) <= 0;
  }

  protected pick(p: Product): void {
    if (p.priceOptions.length) {
      this.optionFor.set(p);
      return;
    }
    this.addLine(p, null, null);
  }

  /** [option] is null for the product's usual price (a product with other prices still has its own). */
  protected chooseOption(p: Product, option: PriceOption | null): void {
    this.optionFor.set(null);
    this.addLine(p, null, option);
  }

  private addLine(p: Product, unit: SellingUnit | null, option: PriceOption | null): void {
    const factor = unit && !unit.isBase ? unit.factor : 1;
    if (!p.isService && this.till.leaving(p.id) + factor > p.quantity) {
      this.toast.warning(this.i18n.t('till.nostock', p.name, String(p.quantity)), this.i18n.t('till.nostock.title'));
      return;
    }
    const before = this.till.lines().length;
    const line = this.till.add(p, { unit, option });
    if (this.till.salon() && p.isService && !line.staffId && this.staff().length === 1) this.till.setStaff(line.key, { id: this.staff()[0].id, name: this.staff()[0].name });
    // A salon sells the service first, then says which goods the client's visit used: asked at once, with the usual ones filled in.
    if (this.till.salon() && p.isService && this.till.lines().length > before) void this.openGoods(line.key);
  }

  protected productOf(id: number): Product | undefined {
    return this.products().find((p) => p.id === id);
  }

  protected unitsOf(id: number): SellingUnit[] {
    const p = this.productOf(id);
    return p ? activeUnits(p) : [];
  }

  protected changeUnit(key: string, productId: number, unitId: string): void {
    const p = this.productOf(productId);
    if (!p) return;
    this.till.changeUnit(key, p, p.units.find((u) => String(u.id) === unitId) ?? null);
  }

  protected setQty(key: string, productId: number, text: string): void {
    const n = Math.floor(Number(text));
    if (!Number.isFinite(n) || n < 1) return this.till.setQty(key, 1);
    const l = this.till.lines().find((x) => x.key === key);
    const p = this.productOf(productId);
    if (l && p && !p.isService) {
      const others = this.till.leaving(p.id) - l.qty * (l.unitFactor < 1 ? 1 : l.unitFactor);
      const room = Math.floor((p.quantity - others) / (l.unitFactor < 1 ? 1 : l.unitFactor));
      if (n > room) {
        this.toast.warning(this.i18n.t('till.nostock', p.name, String(p.quantity)), this.i18n.t('till.nostock.title'));
        return this.till.setQty(key, Math.max(1, room));
      }
    }
    this.till.setQty(key, n);
  }

  // ------------------------------------------------------------------ customer
  protected async searchCustomers(q: string): Promise<void> {
    this.customerQuery.set(q);
    this.custOpen.set(true);
    this.custActive.set(-1);
    const seq = ++this.custSeq;
    this.custBusy.set(true);
    try {
      const rows = await firstValueFrom(this.api.customers(q));
      if (seq === this.custSeq) {
        this.customerHits.set(TillPage.rankCustomers(rows, q));
        this.custActive.set(rows.length && q.trim() ? 0 : -1);
      }
    } catch {
      if (seq === this.custSeq) this.customerHits.set([]);
    } finally {
      if (seq === this.custSeq) this.custBusy.set(false);
    }
  }

  /** Best matches first: a name that starts with what was typed, then a word that starts with it, then a phone that starts with it, then the rest. */
  static rankCustomers(rows: Customer[], q: string): Customer[] {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return rows;
    const digits = (s: string) => s.replace(/\D+/g, '');
    const score = (c: Customer): number => {
      const name = c.name.toLowerCase();
      const phone = digits(c.phone ?? '').replace(/^(255|0)/, '');
      let s = 0;
      for (const w of words) {
        const d = digits(w).replace(/^(255|0)/, '');
        if (name.startsWith(w)) s += 4;
        else if (name.split(/\s+/).some((p) => p.startsWith(w))) s += 3;
        else if (d.length >= 3 && phone.startsWith(d)) s += 3;
        else s += 1;
      }
      return s;
    };
    return [...rows].sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name));
  }

  /** Open the list as soon as the box is clicked, so a customer can be picked without typing at all. */
  protected openCustList(box?: HTMLElement): void {
    if (box) this.comboBox = box;
    this.placeCustList();
    this.custOpen.set(true);
    if (!this.customerHits().length && !this.custBusy()) void this.searchCustomers(this.customerQuery());
  }

  protected toggleCustList(box?: HTMLElement): void {
    if (this.custOpen()) return this.custOpen.set(false);
    this.openCustList(box);
  }

  /** Where the customer list floats: under the box when there is room for it, otherwise above it, never wider than the box. */
  protected readonly custPos = signal<{ left: number; width: number; top: number | null; bottom: number | null; maxHeight: number }>({ left: 0, width: 0, top: 0, bottom: null, maxHeight: 280 });
  private comboBox: HTMLElement | null = null;

  @HostListener('window:resize')
  protected placeCustList(): void {
    const box = this.comboBox;
    if (!box || typeof window === 'undefined') return;
    const r = box.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    const down = below >= 220 || below >= above;
    const maxHeight = Math.max(120, Math.min(320, down ? below : above));
    this.custPos.set({ left: r.left, width: r.width, top: down ? r.bottom + 6 : null, bottom: down ? null : window.innerHeight - r.top + 6, maxHeight });
  }

  /** Leaving the box closes the list a moment later, so a click on a name still lands. */
  protected closeCustListSoon(): void {
    setTimeout(() => this.custOpen.set(false), 180);
  }

  protected custKey(ev: KeyboardEvent): void {
    const n = this.customerHits().length;
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      this.custOpen.set(true);
      this.custActive.set(n ? (this.custActive() + 1) % n : -1);
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      this.custActive.set(n ? (this.custActive() - 1 + n) % n : -1);
    } else if (ev.key === 'Enter' && this.custOpen() && this.custActive() >= 0) {
      ev.preventDefault();
      void this.chooseCustomer(this.customerHits()[this.custActive()] ?? null);
    } else if (ev.key === 'Escape') {
      this.custOpen.set(false);
    }
  }

  /** Ticking the box shows the discount fields; clearing it puts them away AND drops any discount, voucher or points already entered. */
  protected setPerks(on: boolean): void {
    this.perksOn.set(on);
    if (on) return;
    this.setDiscount('');
    this.till.discountReason.set('');
    this.voucherCode = '';
    this.till.voucher.set({ code: '', off: 0 });
    this.voucherMessage.set('');
    this.setPoints('');
  }

  /** Salon services in the cart that still have no stylist (the preview says how many are left). */
  protected missingStylists(): number {
    return this.till.lines().filter((l) => l.isService && !l.staffId).length;
  }

  protected perksShown(): boolean {
    return this.perksOn() || this.till.discount() > 0 || !!this.till.voucher().code || this.till.pointsUsed() > 0;
  }

  protected async chooseCustomer(c: Customer | null): Promise<void> {
    this.till.customer.set(c);
    this.customerQuery.set('');
    this.customerHits.set([]);
    this.custOpen.set(false);
    this.credit.set(null);
    this.packages.set([]);
    this.loyaltyBalance.set(0);
    this.till.reprice(this.products());
    if (c && this.till.salon()) {
      try {
        this.packages.set(await firstValueFrom(this.api.clientPackages(c.id)));
        const l = await firstValueFrom(this.api.loyalty(c.id));
        this.loyaltyBalance.set(l.on ? l.balance : 0);
      } catch {
        // perks are optional
      }
    }
    await this.checkCredit();
  }

  /** "+ Add" under the search hits: open the new-customer form with what was typed already in the name box. */
  protected addNewCustomer(): void {
    this.newName = this.customerQuery().trim();
    this.newPhone = '';
    this.newError.set('');
    this.custTab.set('new');
  }

  protected openCustTab(tab: 'find' | 'new' | 'walkin'): void {
    this.newError.set('');
    this.custTab.set(tab);
  }

  protected async saveNewCustomer(): Promise<boolean> {
    const name = this.newName.trim();
    if (!name) return this.refuseNew(this.i18n.t('till.cust.needname'));
    if (!this.phoneOk()) return this.refuseNew(this.i18n.t('till.cust.needphone'));
    try {
      const typed = this.newPhone.trim();
      const c = await firstValueFrom(this.api.createCustomer(name, typed));
      this.newName = '';
      this.newPhone = '';
      this.newError.set('');
      this.custTab.set('find');
      await this.chooseCustomer(c);
      if (c.existing && c.phoneDiffers) {
        // The same name is the same customer: her card keeps ITS number and a text goes there, so the person is told, not left to think the new one was saved.
        this.toast.error(this.i18n.t('till.customer.differs', c.name, c.phone, typed), this.i18n.t('till.customer.exists.title'));
      } else if (c.existing) {
        this.toast.success(this.i18n.t('till.customer.exists', c.name, c.phone), this.i18n.t('common.done'));
      } else {
        this.toast.success(this.i18n.t('till.customer.added', c.name), this.i18n.t('common.done'));
      }
      return true;
    } catch (err) {
      return this.refuseNew(this.fail(err));
    }
  }

  private refuseNew(message: string): boolean {
    this.newError.set(message);
    this.custTab.set('new');
    this.reveal('till-customer-section');
    return false;
  }

  /** A name or number was written in the new-customer boxes but "Save customer" was not pressed: it must not be lost. */
  protected pendingNewCustomer(): boolean {
    return this.custTab() === 'new' && !this.till.customer() && (!!this.newName.trim() || !!this.newPhone.trim());
  }

  /** On credit: is the customer blocked or over their limit? Asked of the server, which keeps the figures. */
  protected async checkCredit(): Promise<void> {
    const c = this.till.customer();
    if (!c || this.till.mode() === 'cash') return this.credit.set(null);
    try {
      this.credit.set(await firstValueFrom(this.api.creditCheck(c.id, this.balanceDue())));
    } catch {
      this.credit.set(null);
    }
  }

  protected setMode(m: PayMode): void {
    this.till.mode.set(m);
    this.formError.set('');
    // no name at all is only for a client who pays everything now
    if (m !== 'cash' && this.custTab() === 'walkin') this.custTab.set('find');
    void this.checkCredit();
  }

  protected setPaid(text: string): void {
    this.paidText = text;
    const n = parseAmount(text);
    this.till.paid.set(Number.isNaN(n) ? 0 : n);
    void this.checkCredit();
  }

  // ------------------------------------------------------------------ salon
  private async loadSalon(): Promise<void> {
    // The goods a service may use are fetched at once, while the person chooses the service, so the "goods used" card opens full.
    void this.loadGoodsCache();
    try {
      this.staff.set(await firstValueFrom(this.api.salonStaff()));
    } catch {
      // the stylist box then stays empty and the till says so
    }
    try {
      const s = await firstValueFrom(this.api.loyaltySettings());
      this.till.pointValue.set(s.on ? s.value : 0);
    } catch {
      // no loyalty
    }
  }

  /** The list of stylists is a menu that opens under the line it is for (so many stylists never stretch the line). */
  protected readonly staffOpen = signal<string | null>(null);
  protected readonly staffQuery = signal('');
  protected readonly staffShown = computed(() => {
    const q = this.staffQuery().trim().toLowerCase();
    return q ? this.staff().filter((s) => s.name.toLowerCase().includes(q)) : this.staff();
  });

  protected openStaff(key: string): void {
    this.staffQuery.set('');
    this.staffOpen.set(this.staffOpen() === key ? null : key);
  }

  protected closeStaff(): void {
    this.staffOpen.set(null);
  }

  /** Choose a stylist from the menu (the chosen one again clears the choice) and close it. */
  protected toggleStaff(key: string, id: string): void {
    const l = this.till.lines().find((x) => x.key === key);
    this.staffChosen(key, l?.staffId === id ? '' : id);
    this.closeStaff();
  }

  protected initials(name: string): string {
    return name.trim().split(/\s+/).slice(0, 2).map((w) => w.charAt(0)).join('').toUpperCase();
  }

  protected staffChosen(key: string, id: string): void {
    const s = this.staff().find((x) => x.id === id);
    this.till.setStaff(key, s ? { id: s.id, name: s.name } : null);
  }

  protected setDiscount(text: string): void {
    this.discountText = text;
    const n = parseAmount(text);
    this.till.discount.set(Number.isNaN(n) ? 0 : n);
  }

  protected async applyVoucher(): Promise<void> {
    const code = this.voucherCode.trim();
    if (!code) return this.till.voucher.set({ code: '', off: 0 });
    try {
      const r = await firstValueFrom(this.api.voucher(code, this.till.subtotal()));
      this.till.voucher.set({ code, off: r.discount });
      this.voucherMessage.set(this.i18n.t('till.voucher.ok', tsh(r.discount)));
    } catch (err) {
      this.till.voucher.set({ code: '', off: 0 });
      this.voucherMessage.set(serverMessage(err) ?? this.i18n.t('till.voucher.bad'));
    }
  }

  protected setPoints(text: string): void {
    this.pointsText = text;
    const n = Math.floor(Number(text));
    this.till.pointsUsed.set(Number.isFinite(n) && n > 0 ? Math.min(n, this.loyaltyBalance()) : 0);
  }

  protected packagesFor(productId: number): ClientPackage[] {
    return this.packages().filter((p) => p.service_product_id === productId && p.usable);
  }

  protected usePackage(key: string, id: string): void {
    this.till.setPackage(key, id ? Number(id) : null);
  }

  protected async openGoods(key: string): Promise<void> {
    const l = this.till.lines().find((x) => x.key === key);
    if (!l) return;
    this.goodsFor.set(key);
    this.goodsError.set('');
    this.addGoodId = '';
    this.goodsQuery.set('');
    void this.loadGoodsCache();
    if (l.materials) return this.goodsDraft.set(l.materials.map((m) => ({ ...m })));
    try {
      const usual = await firstValueFrom(this.api.usualGoods(l.productId));
      this.goodsDraft.set(usual.map((u) => ({ productId: u.product_id, name: u.name, qty: u.quantity, price: u.selling_price ?? this.priceOf(u.product_id)?.sellingPrice ?? null, cost: u.cost_price ?? this.priceOf(u.product_id)?.costPrice ?? null })));
    } catch {
      this.goodsDraft.set([]);
    }
  }

  /** All the goods, once, for the list in the "goods used" card (the till's own list may be showing only services). */
  private async loadGoodsCache(): Promise<void> {
    if (this.goodsCache().length || this.goodsLoading()) return;
    this.goodsLoading.set(true);
    try {
      this.goodsCache.set((await firstValueFrom(this.api.products('', 1, { category: '', brand: '', kind: 'goods' }))).items);
    } catch {
      // the list in the card then falls back to what the till already shows
    } finally {
      this.goodsLoading.set(false);
    }
  }

  /** The goods are being fetched (the card says so in its list until they are in). */
  protected readonly goodsLoading = signal(false);

  /** What a service line used, in words: the goods and how many, "the usual goods" until it was changed, or nothing. */
  protected materialsText(l: CartLine): string {
    if (l.materials === null) return this.i18n.t('till.goods.usual');
    const used = l.materials.filter((m) => m.qty > 0).map((m) => `${m.name} ×${m.qty}`);

    return used.length ? used.join(', ') : this.i18n.t('till.goods.none');
  }

  /** The goods a service line uses, each with its place in the list (for its own − and + on the line). */
  protected usedGoods(l: CartLine): { name: string; qty: number; productId: number; i: number }[] {
    return (l.materials ?? []).map((m, i) => ({ ...m, i })).filter((m) => m.qty > 0);
  }

  /** One less or one more of a good the service used, right on the line (never below one: Remove takes it off). */
  protected bumpUsed(key: string, i: number, delta: number): void {
    const l = this.till.lines().find((x) => x.key === key);
    if (!l?.materials) return;
    const m = l.materials[i];
    if (delta > 0 && m) {
      const why = this.stockProblem(m.productId, m.name, (m.qty + delta) * l.qty);
      if (why) return void this.toast.warning(why, this.i18n.t('till.nostock.title'));
    }
    this.till.setMaterials(key, l.materials.map((m, x) => (x === i ? { ...m, qty: Math.max(1, m.qty + delta) } : m)));
  }

  /** Take a good off the service line. */
  protected dropUsed(key: string, i: number): void {
    const l = this.till.lines().find((x) => x.key === key);
    if (!l?.materials) return;
    this.till.setMaterials(key, l.materials.filter((_, x) => x !== i));
  }

  /** One less or one more in the "goods used" window (never below one: Remove takes it off). */
  protected draftBump(i: number, delta: number): void {
    const g = this.goodsDraft()[i];
    if (delta > 0 && g) {
      const why = this.stockProblem(g.productId, g.name, (g.qty + delta) * this.goodsLineQty());
      if (why) return this.goodsError.set(why);
    }
    this.goodsError.set('');
    this.goodsDraft.update((d) => d.map((g, x) => (x === i ? { ...g, qty: Math.max(1, g.qty + delta) } : g)));
  }

  /** The service whose goods are being chosen, for the card's title. */
  protected readonly goodsFor_name = computed(() => this.till.lines().find((l) => l.key === this.goodsFor())?.name ?? '');

  protected draftQty(i: number, text: string): void {
    const n = Math.max(0, Math.floor(Number(text)) || 0);
    const g = this.goodsDraft()[i];
    const why = g ? this.stockProblem(g.productId, g.name, n * this.goodsLineQty()) : '';
    this.goodsError.set(why);
    if (why) {
      // back to what fits: never more than is in stock
      const left = Math.floor((this.stockOf(g!.productId) ?? 0) / Math.max(1, this.goodsLineQty()));
      return this.goodsDraft.update((d) => d.map((x, k) => (k === i ? { ...x, qty: Math.max(1, Math.min(x.qty, left)) } : x)));
    }
    this.goodsDraft.update((d) => d.map((g, x) => (x === i ? { ...g, qty: n } : g)));
  }

  protected draftRemove(i: number): void {
    this.goodsDraft.update((d) => d.filter((_, x) => x !== i));
  }

  /** Choosing goods among the matches adds them at once, with a quantity of 1 to change; the search is cleared for the next one. */
  /** What is in stock of a good, as the till's lists know it (null when it is not known: the server still checks). */
  private stockOf(id: number): number | null {
    const p = [...this.goodsCache(), ...this.products()].find((x) => x.id === id);
    return p ? Number(p.quantity) : null;
  }

  /** How many of the service the goods window is for (its goods are needed that many times). */
  private goodsLineQty(): number {
    return this.till.lines().find((l) => l.key === this.goodsFor())?.qty ?? 1;
  }

  /** Why this many of a good cannot be used: none left, or not enough; '' when it can. */
  protected stockProblem(id: number, name: string, need: number): string {
    const have = this.stockOf(id);
    if (have === null) return '';
    if (have <= 0) return this.i18n.t('till.goods.out', name);
    return need > have ? this.i18n.t('till.goods.short', name, String(have), String(need)) : '';
  }

  /** The goods window's message: a good that is not available, or not enough of it. */
  protected readonly goodsError = signal('');

  protected draftAdd(p: Product): void {
    // a good with nothing left cannot be used: say so plainly, and leave it out
    const why = this.stockProblem(p.id, p.name, this.goodsLineQty());
    this.addGoodId = '';
    this.goodsQuery.set('');
    if (why) return this.goodsError.set(why);
    this.goodsError.set('');
    this.goodsDraft.update((d) => (d.some((g) => g.productId === p.id) ? d : [...d, { productId: p.id, name: p.name, qty: 1, price: p.sellingPrice, cost: p.costPrice }]));
    this.addGoodId = '';
    this.goodsQuery.set('');
  }

  /** The whole list of goods to pick from (those already in the card left out), A to Z. */
  protected readonly goodsPickList = computed(() => {
    const taken = new Set(this.goodsDraft().map((g) => g.productId));
    return this.goodsOnly().filter((p) => !taken.has(p.id));
  });

  /** Picking goods in the list adds them, like a click on a search match. */
  protected pickGood(id: string): void {
    const p = this.goodsOnly().find((x) => String(x.id) === id);
    if (p) this.draftAdd(p);
  }

  /** Enter in the search adds the first match. */
  protected addFirstGood(): void {
    const first = this.goodsMatches()[0];
    if (first) this.draftAdd(first);
  }

  /** A good's prices from the lists the till has. */
  private priceOf(id: number): { sellingPrice: number; costPrice: number } | undefined {
    return [...this.goodsCache(), ...this.products()].find((p) => p.id === id);
  }

  protected saveGoods(): void {
    const key = this.goodsFor();
    // nothing is saved while a good is short (the usual goods of a service may be out of stock)
    const short = this.goodsDraft().map((g) => this.stockProblem(g.productId, g.name, g.qty * this.goodsLineQty())).find((w) => !!w);
    if (short) return this.goodsError.set(short);
    // every good carries its price, so it is charged with the service
    if (key) this.till.setMaterials(key, this.goodsDraft().map((g) => (g.price !== undefined && g.price !== null ? g : { ...g, price: this.priceOf(g.productId)?.sellingPrice ?? null, cost: this.priceOf(g.productId)?.costPrice ?? null })));
    this.goodsFor.set(null);
  }

  // ------------------------------------------------------------------ parking
  protected async park(): Promise<void> {
    if (!this.till.lines().length) return;
    try {
      await firstValueFrom(this.api.park(this.till.snapshot(), this.till.totals().total, this.till.customer()?.id ?? null, this.progressNote()));
      this.till.clear();
      this.resetForm();
      this.step.set(1);
      this.toast.success(this.i18n.t('till.parked'), this.i18n.t('common.done'));
    } catch (err) {
      this.toast.error(this.fail(err), this.i18n.t('error.title'));
    }
  }

  /** Where the sale had got to, kept in the note of the parked sale so that resuming starts where it stopped. */
  private progressNote(): string {
    const t = this.till;
    return PROGRESS + JSON.stringify({
      step: this.step(),
      mode: t.mode(),
      channel: t.channel(),
      partialChannel: t.partialChannel(),
      reference: t.reference(),
      partialReference: t.partialReference(),
      split: t.split(),
      channel2: t.channel2(),
      amount2: t.amount2(),
      reference2: t.reference2(),
      paid: t.paid(),
      dueDays: t.dueDays(),
      discount: t.discount(),
      discountReason: t.discountReason(),
      manualName: t.manualName(),
      manualPhone: t.manualPhone(),
    });
  }

  /** The step a parked sale stopped at (null for one parked by the phone, which keeps no progress). */
  protected parkedStep(p: ParkedSale): number | null {
    const s = this.readProgress(p.note)?.['step'];
    return typeof s === 'number' && s >= 1 && s <= 5 ? s : null;
  }

  private readProgress(note: string | null): Record<string, unknown> | null {
    if (!note?.startsWith(PROGRESS)) return null;
    try {
      const j: unknown = JSON.parse(note.slice(PROGRESS.length));
      return j && typeof j === 'object' ? (j as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }

  private applyProgress(note: string | null): void {
    const j = this.readProgress(note);
    this.resetForm();
    if (!j) {
      this.step.set(this.till.lines().length ? 2 : 1);
      return;
    }
    const t = this.till;
    const str = (k: string, d = ''): string => (typeof j[k] === 'string' ? (j[k] as string) : d);
    const num = (k: string, d = 0): number => (typeof j[k] === 'number' && Number.isFinite(j[k]) ? (j[k] as number) : d);
    const mode = str('mode', 'cash');
    t.mode.set(mode === 'debt' || mode === 'partial' ? mode : 'cash');
    t.channel.set(str('channel', 'cash'));
    t.partialChannel.set(str('partialChannel', 'cash'));
    t.reference.set(str('reference'));
    t.partialReference.set(str('partialReference'));
    t.split.set(j['split'] === true);
    t.channel2.set(str('channel2', 'mpesa'));
    t.reference2.set(str('reference2'));
    if (num('amount2') > 0) this.setAmount2(String(num('amount2')));
    t.dueDays.set(num('dueDays', 7) || 7);
    t.discountReason.set(str('discountReason'));
    t.manualName.set(str('manualName'));
    t.manualPhone.set(str('manualPhone'));
    if (num('paid') > 0) this.setPaid(String(num('paid')));
    if (num('discount') > 0) this.setDiscount(String(num('discount')));
    const at = num('step', 1);
    this.step.set(this.till.lines().length ? Math.min(Math.max(at, 1), 5) : 1);
  }

  private resetForm(): void {
    this.perksOn.set(false);
    this.paidText = '';
    this.discountText = '';
    this.voucherCode = '';
    this.pointsText = '';
    this.voucherMessage.set('');
    this.till.paid.set(0);
    this.till.discount.set(0);
    this.till.discountReason.set('');
    this.till.reference.set('');
    this.till.partialReference.set('');
    this.till.split.set(false);
    this.till.amount2.set(0);
    this.till.reference2.set('');
    this.amount2Text = '';
    this.till.manualName.set('');
    this.till.manualPhone.set('');
  }

  protected async openParked(): Promise<void> {
    this.parkedOpen.set(true);
    try {
      this.parked.set(await firstValueFrom(this.api.parked()));
    } catch (err) {
      this.parked.set([]);
      this.toast.error(this.fail(err), this.i18n.t('error.title'));
    }
  }

  protected async resume(p: ParkedSale): Promise<void> {
    try {
      const r = await firstValueFrom(this.api.resume(p.id));
      const c = r.customer_id ? ({ id: r.customer_id, name: p.customer_name ?? '', phone: '' } as Customer) : null;
      this.till.restore(r.cart, c);
      this.applyProgress(p.note);
      this.parkedOpen.set(false);
    } catch (err) {
      this.toast.error(this.fail(err), this.i18n.t('error.title'));
    }
  }

  protected async discard(p: ParkedSale): Promise<void> {
    const yes = await this.confirm.ask({
      title: this.i18n.t('till.discard.title'),
      message: this.i18n.t('till.discard.message', p.reference),
      confirmLabel: this.i18n.t('common.delete'),
      cancelLabel: this.i18n.t('common.keep'),
      danger: true,
    });
    if (!yes) return;
    try {
      await firstValueFrom(this.api.discard(p.id));
      this.parked.update((l) => l.filter((x) => x.id !== p.id));
    } catch (err) {
      this.toast.error(this.fail(err), this.i18n.t('error.title'));
    }
  }

  // ------------------------------------------------------------------ crates
  private async loadCrates(): Promise<void> {
    // Crates are listed only for people who may see them (the server answers 403 to the rest) and never in a salon.
    if (this.till.salon() || !this.auth.can('inv_view_crates')) return;
    try {
      this.crateTypes.set((await firstValueFrom(this.api.crateTypes())).filter((c) => c.active !== false));
    } catch {
      // no crates for this business
    }
  }

  protected setCrate(typeId: string, qty: string, direction: string): void {
    const id = typeId ? Number(typeId) : null;
    this.till.crate.set(id ? { typeId: id, qty: Math.max(0, Math.floor(Number(qty)) || 0), direction: direction === 'returned' ? 'returned' : 'issued' } : null);
  }

  // ------------------------------------------------------------------ the sale
  /** The cashier writes the price of one unit; empty or not a number leaves it as it was. */
  protected writePrice(key: string, text: string): void {
    const price = parseAmount(text);
    if (Number.isNaN(price)) return;
    this.till.setPrice(key, price);
  }

  protected listPriceOf(l: CartLine): number | null {
    return this.till.listPriceOf(l, this.products());
  }

  protected useUsualPrice(key: string): void {
    this.till.useListPrice(key, this.products());
  }

  /** Sell at the retail or the wholesale price (for a business that has both): the cart is priced again at once. */
  protected setTier(tier: 'retail' | 'wholesale'): void {
    this.till.tierOverride.set(tier);
    this.till.reprice(this.products());
  }

  /** Empty the cart, after asking: it cannot be undone. */
  protected async clearCart(): Promise<void> {
    if (!this.till.lines().length) return;
    const yes = await this.confirm.ask({
      title: this.i18n.t('till.clear.title'),
      message: this.i18n.t('till.clear.message'),
      confirmLabel: this.i18n.t('till.clear'),
      cancelLabel: this.i18n.t('common.keep'),
      danger: true,
    });
    if (yes) this.till.clear();
  }

  /**
   * What is wrong with the step being left, in words (null when it can be left). The same checks as saving, made one step at a time so
   * the person is told where they are: nothing to sell, a price or quantity that is zero, a service with nobody chosen, a discount without
   * a reason, and (on the last one) the customer, the reference and the credit limit.
   */
  private problemIn(step: number): { message: string; step: number } | null {
    const lines = this.till.lines();
    if (!lines.length) return { message: this.i18n.t('till.err.empty'), step: 1 };
    if (step >= 2) {
      const bad = lines.find((l) => l.packageId === null && (!(l.qty > 0) || !(l.unitPrice > 0)));
      if (bad) return { message: this.i18n.t('till.err.price_required', bad.name), step: 2 };
      const stylist = this.till.missingStylist();
      if (stylist) return { message: this.i18n.t('till.err.stylist_required', stylist.name), step: 2 };
    }
    if (step >= 3 && this.reasonNeeded() && !this.till.discountReason().trim()) return { message: this.i18n.t('till.err.reason_required'), step: 3 };
    if (step >= 4) {
      if (this.till.mode() === 'partial' && !(this.till.paid() > 0 && this.till.paid() < this.till.totals().total)) return { message: this.i18n.t('till.err.paid_required'), step: 4 };
      const built = this.till.buildSale();
      if (built.error) return { message: this.i18n.t(`till.err.${built.error}`, this.till.missingStylist()?.name ?? ''), step: built.error === 'customer_required' ? 3 : built.error === 'stylist_required' ? 2 : 4 };
      const c = this.credit();
      if (this.till.mode() !== 'cash' && c && (c.is_blocked || c.over_limit)) return { message: c.is_blocked ? this.i18n.t('till.err.blocked') : this.i18n.t('till.err.limit', tsh(c.credit_limit)), step: 3 };
    }

    return null;
  }

  protected next(): void {
    const from = this.step();
    // Leaving the customer step with a name or number typed but not saved: save it now (or say what is missing) instead of dropping it.
    if (from === 3 && this.pendingNewCustomer()) {
      void this.saveNewCustomer().then((ok) => {
        if (ok) this.next();
      });
      return;
    }
    const problem = this.problemIn(from);
    if (problem) {
      this.tried.set(true);
      this.formError.set(problem.message);
      this.step.set(problem.step);
      return;
    }
    this.formError.set('');
    this.tried.set(false);
    // In a salon, goods with no service in the sale is usually a forgotten service: ask before leaving the first step.
    const goods = this.till.lines().filter((l) => !l.isService);
    if (from === 1 && this.till.salon() && goods.length && goods.length === this.till.lines().length) {
      void this.askGoodsWithoutService(goods.map((l) => l.name));
      return;
    }
    this.step.set(Math.min(5, from + 1));
  }

  /** "Sell {goods} without the service that was done?": yes goes on; no opens the services so one can be added. */
  private async askGoodsWithoutService(names: string[]): Promise<void> {
    const yes = await this.confirm.ask({
      title: this.i18n.t('till.noservice.title'),
      message: this.i18n.t('till.noservice.message', names.join(', ')),
      confirmLabel: this.i18n.t('till.noservice.yes'),
      cancelLabel: this.i18n.t('till.noservice.no'),
    });
    if (yes) {
      this.step.set(2);
      return;
    }
    this.setKind('service');
    this.reveal('till-kind');
  }

  protected back(): void {
    this.formError.set('');
    this.step.update((s) => Math.max(1, s - 1));
  }

  /** Only steps already passed can be gone back to; the way forward is the Next button (it checks what was filled in). */
  protected goStep(n: number): void {
    if (n < this.step()) {
      this.formError.set('');
      this.step.set(n);
    }
  }

  protected closeWizard(): void {
    void this.router.navigateByUrl('/sales');
  }

  protected async charge(): Promise<void> {
    if (this.pendingNewCustomer() && !(await this.saveNewCustomer())) return;
    const built = this.till.buildSale();
    if (built.error) {
      this.tried.set(true);
      const stylist = this.till.missingStylist();
      this.formError.set(this.i18n.t(`till.err.${built.error}`, stylist?.name ?? ''));
      this.reveal(built.error === 'customer_required' ? 'till-customer-section' : built.error === 'stylist_required' && stylist ? `line-${stylist.productId}` : null);
      return;
    }
    const c = this.credit();
    if (this.till.mode() !== 'cash' && c && (c.is_blocked || c.over_limit)) {
      this.formError.set(c.is_blocked ? this.i18n.t('till.err.blocked') : this.i18n.t('till.err.limit', tsh(c.credit_limit)));
      return;
    }
    // The preview (step 5) is the check: no second question there.
    const yes = this.step() === 5 || await this.confirm.ask({
      title: this.i18n.t('till.confirm.title'),
      message: this.i18n.t('till.confirm.message', tsh(this.till.totals().total), this.till.customer()?.name ?? (this.till.manualName().trim() || this.i18n.t('sales.walkin'))),
      confirmLabel: this.i18n.t('till.confirm.yes'),
      cancelLabel: this.i18n.t('till.confirm.no'),
    });
    if (!yes) return;

    this.saving.set(true);
    this.formError.set('');
    try {
      const made = await firstValueFrom(this.api.createSale(built.payload!));
      if (made.late_only) {
        // Late in/out services alone: no sale of the business, they went to the Late in/out page
        this.toast.success(this.i18n.t('till.late.only', tsh(made.total ?? 0), made.number), this.i18n.t('till.done.title'));
        this.step.set(1);
      } else {
        this.done.set(await firstValueFrom(this.api.sale(made.id)));
      }
      this.tried.set(false);
      this.till.clear();
      this.paidText = '';
      this.discountText = '';
      this.voucherCode = '';
      this.pointsText = '';
      this.voucherMessage.set('');
      void this.loadProducts();
    } catch (err) {
      this.formError.set(this.fail(err));
    } finally {
      this.saving.set(false);
    }
  }

  /** "Choose the customer": go to step 3 and put the cursor in the search box. */
  protected goToCustomer(): void {
    this.step.set(3);
    this.custTab.set('find');
    this.reveal('till-customer-section');
    setTimeout(() => (document.querySelector('[data-testid=till-customer-search]') as HTMLInputElement | null)?.focus(), 150);
  }

  /** Bring the part of the till that needs attention into view (the till is long, and a message at the bottom is easy to miss). */
  private reveal(testidOrId: string | null): void {
    if (!testidOrId) return;
    const el = document.getElementById(testidOrId) ?? document.querySelector(`[data-testid="${testidOrId}"]`);
    el?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  }

  /** The sale whose receipt is about to be printed: the paper is asked first. */
  protected readonly printing = signal<SaleDetail | null>(null);

  protected print(sale: SaleDetail): void {
    this.printing.set(sale);
  }

  protected printOn(size: ReceiptSize): void {
    const sale = this.printing();
    this.printing.set(null);
    if (!sale) return;
    rememberReceiptSize(size);
    printReceipt(sale, this.caps.receiptHeader(), (k) => this.i18n.t(k), size);
  }

  protected newSale(): void {
    this.done.set(null);
    this.step.set(1);
  }

  protected seeSales(): void {
    this.done.set(null);
    void this.router.navigateByUrl('/sales');
  }

  protected channelName(c: string): string {
    return this.i18n.t(`pay.${c}`);
  }
}

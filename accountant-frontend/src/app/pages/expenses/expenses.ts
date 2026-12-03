import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { AccountantApi } from '../../core/accountant-api.service';
import { AuthService } from '../../core/auth.service';
import { DepartmentsService } from '../../core/departments.service';
import { dayLabel, dayOf, offline, parseAmount, serverMessage, today, tsh } from '../../core/format';
import { I18nService } from '../../core/i18n.service';
import { PeriodMode, PeriodPick, PeriodPickerComponent, periodOf } from '../../shared/components/period-picker/period-picker';
import { Expense, ExpenseSummary } from '../../core/models';
import { PAYMENT_CHANNELS } from '../../core/till.service';
import { ConfirmService } from '../../core/services/confirm.service';
import { CapabilitiesService } from '../../core/capabilities.service';
import { ExportSheet } from '../../core/export';
import { MotionService } from '../../core/services/motion.service';
import { SortState, nextSort, sortArrow, sorted } from '../../core/sort';
import { ToastService } from '../../core/services/toast.service';
import { ModalDialogComponent } from '../../shared/components/modal-dialog/modal-dialog';
import { ExportMenuComponent } from '../../shared/components/export-menu/export-menu';
import { ListBarComponent } from '../../shared/components/list-bar/list-bar';
import { MenuItem, RowMenuComponent } from '../../shared/components/row-menu/row-menu';
import { focusRow } from '../../core/notification-target';
import { StickyRowDirective } from '../../shared/ui/sticky-row.directive';
import { TableToolbarComponent } from '../../shared/components/table-toolbar/table-toolbar';
import { BsDateDirective } from '../../shared/ui/bs-date.directive';
import { BsSelectDirective } from '../../shared/ui/bs-select.directive';
import { CountUpDirective } from '../../shared/ui/count-up.directive';
import { MoneyDirective } from '../../shared/ui/money.directive';

type Period = 'today' | 'week' | 'month' | 'year';

/** The categories the server knows, in the order people look for them; personal ones are always personal. */
const PERSONAL_CATEGORIES = ['drawings', 'family'];

/**
 * What the business spent, and what the owner took out for themselves (kept apart, never taken off the profit). Pick a period, see
 * the totals and the list, and write down a new expense with a few clear fields.
 */
@Component({
  selector: 'app-expenses',
  imports: [FormsModule, ModalDialogComponent, TableToolbarComponent, ListBarComponent, RowMenuComponent, ExportMenuComponent, StickyRowDirective, BsDateDirective, BsSelectDirective, CountUpDirective, MoneyDirective, PeriodPickerComponent],
  templateUrl: './expenses.html',
})
export class ExpensesPage implements OnInit {
  private readonly api = inject(AccountantApi);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  protected readonly auth = inject(AuthService);
  protected readonly i18n = inject(I18nService);
  protected readonly motion = inject(MotionService);
  private readonly caps = inject(CapabilitiesService);
  /** Salon: every expense goes against a unit (hair, nails, spa ...), so the owner sees what each unit spent. */
  protected readonly deps = inject(DepartmentsService);
  protected readonly hasUnits = computed(() => this.deps.active() && this.deps.list().length > 0);
  /** The unit shown in the list ('' = every unit). */
  protected readonly unitFilter = signal('');


  protected readonly period = signal<Period>('month');
  protected readonly periods: Period[] = ['today', 'week', 'month', 'year'];
  protected readonly rowsAll = signal<Expense[]>([]);
  protected readonly summary = signal<ExpenseSummary | null>(null);
  protected readonly categories = signal<string[]>(['rent', 'salaries', 'staff_allowance', 'transport', 'utilities', 'supplies', 'maintenance', 'marketing', 'licences', 'loan_repayment', 'drawings', 'family', 'other']);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);

  protected readonly query = signal('');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(10);

  protected readonly tsh = tsh;
  protected readonly dayLabel = dayLabel;
  protected readonly today = today;

  protected readonly canAdd = computed(() => this.auth.can('inv_manage_expenses'));
  /** The owner, a manager or the accountant decide what others recorded (the server checks this too). */
  /** In a salon approving is a right of its own (the owner and managers; an accountant only when the owner switches it on). */
  protected readonly canDecide = computed(() => (this.auth.service() === 'salon' ? this.auth.can('inv_approve_expenses') : this.auth.canAny('inv_manage_settings', 'inv_manage_sales')) || this.auth.can('__all__'));
  protected readonly channels = PAYMENT_CHANNELS;

  protected readonly rows = computed(() => {
    const q = this.query().toLowerCase().trim();
    const all = this.rowsAll();
    const unit = this.unitFilter();
    const inUnit = unit ? all.filter((e) => this.unitOf(e) === Number(unit)) : all;
    const found = q ? inUnit.filter((e) => `${e.description} ${this.categoryName(e.category)} ${e.created_by_name ?? ''} ${this.hasUnits() ? this.unitName(e) : ''}`.toLowerCase().includes(q)) : inUnit;

    return sorted(found, this.sort(), (e, k) => (k === 'date' ? e.expense_date : k === 'what' ? e.description : k === 'by' ? (e.created_by_name ?? '') : k === 'category' ? this.categoryName(e.category) : k === 'unit' ? this.unitName(e) : k === 'status' ? (e.status ?? 'approved') : k === 'share' ? (this.share(e) ?? -1) : e.amount));
  });
  protected readonly sort = signal<SortState | null>(null);
  protected readonly arrow = sortArrow;

  protected sortBy(key: string): void {
    this.sort.update((c) => nextSort(c, key));
    this.page.set(1);
  }
  protected readonly pageRows = computed(() => {
    const size = this.pageSize();
    const start = (this.page() - 1) * size;
    return this.rows().slice(start, start + size);
  });
  protected readonly noun = computed(() => this.i18n.t(this.rows().length === 1 ? 'exp.noun.one' : 'exp.noun.many'));

  // the "record an expense" window
  protected readonly addOpen = signal(false);
  protected category = 'other';
  protected description = '';
  protected amountText = '';
  protected date = today();
  protected personal = false;
  /** Salon: the unit chosen ('' = not chosen yet: it must be). */
  protected unit = '';
  protected supplier = '';
  protected method = 'cash';
  /** The expense being changed; null when a new one is written. */
  protected readonly editing = signal<Expense | null>(null);
  protected receiptFile: File | null = null;
  protected readonly addError = signal('');
  protected readonly saving = signal(false);

  private readonly route = inject(ActivatedRoute);
  /** The expense a message of the bell was about (?focus=): its page is shown and the row marked once the list is in. */
  private focusId: string | null = null;

  ngOnInit(): void {
    void this.loadCategories();
    void this.loadUnits();
    void this.load();
    // a message clicked while this page is open asks again with another expense
    this.route.queryParamMap.subscribe((q) => {
      this.focusId = q.get('focus');
      if (this.focusId && this.rowsAll().length) this.showFocus();
    });
  }

  /** Go to the page of the list that holds the expense the message was about, and mark it. */
  private showFocus(): void {
    const id = this.focusId;
    if (!id) return;
    const i = this.rows().findIndex((r) => String(r.id) === id);
    if (i < 0) return;
    this.page.set(Math.floor(i / this.pageSize()) + 1);
    setTimeout(() => focusRow(`[data-testid="exp-row-${id}"]`), 60);
  }

  private async loadUnits(): Promise<void> {
    try {
      await this.deps.load();
    } catch {
      // the form says so when it is opened without them
    }
  }

  /** The unit an expense went to (none recorded = the salon as a whole). */
  protected unitOf(e: Expense): number | null {
    return e.department_id ?? this.deps.generalId();
  }

  protected unitName(e: Expense): string {
    return this.deps.nameOf(e.department_id ?? null);
  }



  // ------------------------------------------------------------------ the menu of a row, and the export
  protected menuFor(e: Expense): MenuItem[] {
    const items: MenuItem[] = [];
    if (e.receipt_url) items.push({ id: 'receipt', label: this.i18n.t('exp.receipt.view'), href: e.receipt_url, testid: 'exp-receipt-' + e.id });
    if (e.status === 'pending' && this.canDecide()) {
      items.push({ id: 'approve', label: this.i18n.t('exp.approve'), primary: true, testid: 'exp-approve-' + e.id });
      items.push({ id: 'reject', label: this.i18n.t('exp.reject'), danger: true, testid: 'exp-reject-' + e.id });
    }
    if (this.canAdd()) {
      items.push({ id: 'edit', label: this.i18n.t('exp.edit'), testid: 'exp-edit-' + e.id });
      items.push({ id: 'delete', label: this.i18n.t('common.delete'), danger: true, testid: 'exp-del-' + e.id });
    }

    return items;
  }

  protected menuPicked(id: string, e: Expense): void {
    if (id === 'approve' || id === 'reject') void this.decide(e, id);
    else if (id === 'edit') this.openEdit(e);
    else if (id === 'delete') void this.remove(e);
  }

  protected statusText(e: Expense): string {
    if (e.status === 'pending') return this.i18n.t('exp.pending');
    if (e.status === 'rejected') return this.i18n.t('exp.state.rejected');

    return this.i18n.t('exp.state.approved');
  }

  /** The list as it is on the page now (the period, the search, the order), with the totals: what is printed or saved. */
  protected readonly sheet = (): ExportSheet => {
    const rows = this.rows();
    const s = this.summary();
    const [from, to] = this.range(this.period());

    return {
      business: this.caps.receiptHeader().business,
      title: this.i18n.t('exp.title'),
      facts: [
        `${dayLabel(from)} – ${dayLabel(to)}`,
        `${this.i18n.t('exp.kpi.business')}: ${tsh(s?.total_expenses ?? 0)}`,
        `${this.i18n.t('exp.kpi.personal')}: ${tsh(s?.personal_total ?? 0)}`,
        `${rows.length} ${this.noun()}`,
      ],
      columns: [
        { label: '#', align: 'center', width: 6 },
        { label: this.i18n.t('exp.col.date'), width: 13 },
        { label: this.i18n.t('exp.col.what'), width: 34 },
        { label: this.i18n.t('exp.col.by'), width: 20 },
        { label: this.i18n.t('exp.col.category'), width: 18 },
        ...(this.hasUnits() ? [{ label: this.i18n.t('exp.col.unit'), width: 16 }] : []),
        { label: this.i18n.t('exp.col.type'), width: 12 },
        { label: this.i18n.t('exp.col.status'), width: 16 },
        { label: this.i18n.t('exp.col.amount'), type: 'money', align: 'right', width: 16 },
      ],
      rows: rows.map((e, i) => [i + 1, dayLabel(e.expense_date), e.description, e.created_by_name ?? '', this.categoryName(e.category), ...(this.hasUnits() ? [this.unitName(e)] : []), this.i18n.t(this.isPersonal(e) ? 'exp.personal.tag' : 'exp.business.tag'), this.statusText(e), e.amount]),
      totals: [null, this.i18n.t('export.total'), null, null, null, ...(this.hasUnits() ? [null] : []), null, null, rows.reduce((n, e) => n + e.amount, 0)],
      footer: this.caps.receiptHeader().business,
    };
  };

  /** The dates the period covers, on this computer's calendar. */
  private range(_p?: Period): [string, string] {
    return this.ppRange();
  }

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
    this.page.set(1);
    void this.load();
  }

  protected setPeriod(p: Period): void {
    this.period.set(p);
    this.page.set(1);
    void this.load();
  }

  protected async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    const [from, to] = this.range(this.period());
    try {
      const [rows, summary] = await Promise.all([firstValueFrom(this.api.expenses(from, to)), firstValueFrom(this.api.expenseSummary(from, to))]);
      this.rowsAll.set(rows);
      this.summary.set(summary);
      this.motion.tick.update((n) => n + 1);
      this.showFocus();
    } catch (err) {
      this.error.set(offline(err) ? this.i18n.t('error.offline') : (serverMessage(err) ?? this.i18n.t('error.generic')));
    } finally {
      this.loading.set(false);
    }
  }

  private async loadCategories(): Promise<void> {
    try {
      const list = await firstValueFrom(this.api.expenseCategories());
      if (list.length) this.categories.set(list);
    } catch {
      // the usual list is already there
    }
  }

  protected categoryName(c: string): string {
    const key = `cat.${c}`;
    const label = this.i18n.t(key);
    return label === key ? c : label;
  }

  protected isPersonal(e: Expense): boolean {
    return e.is_personal === true || e.is_personal === 1;
  }

  /** What part of the period's business spending this one is, in percent (only approved business spending counts, so others have none). */
  protected share(e: Expense): number | null {
    const total = this.summary()?.total_expenses ?? 0;
    if (this.isPersonal(e) || (e.status ?? 'approved') !== 'approved' || total <= 0) return null;

    return Math.round((e.amount / total) * 1000) / 10;
  }

  /** Green while small, amber from a fifth of the spending, red from two fifths: the big spends are the ones to look at. */
  protected shareTone(p: number): 'low' | 'mid' | 'high' {
    return p >= 40 ? 'high' : p >= 20 ? 'mid' : 'low';
  }

  protected barWidth(part: number, whole: number): number {
    return whole <= 0 ? 0 : Math.max(2, Math.min(100, (part / whole) * 100));
  }

  protected setQuery(q: string): void {
    this.query.set(q);
    this.page.set(1);
  }

  // ------------------------------------------------------------------ record an expense
  protected openAdd(): void {
    this.editing.set(null);
    this.supplier = '';
    this.method = 'cash';
    this.receiptFile = null;
    this.category = 'other';
    this.description = '';
    this.amountText = '';
    this.date = today();
    this.personal = false;
    this.unit = '';
    this.addError.set('');
    this.addOpen.set(true);
  }

  protected openEdit(e: Expense): void {
    this.editing.set(e);
    this.category = e.category;
    this.description = e.description;
    this.amountText = String(e.amount);
    this.date = e.expense_date.slice(0, 10);
    this.personal = this.isPersonal(e);
    this.unit = e.department_id ? String(e.department_id) : '';
    this.supplier = e.supplier ?? '';
    this.method = e.payment_method ?? 'cash';
    this.receiptFile = null;
    this.addError.set('');
    this.addOpen.set(true);
  }

  protected pickReceipt(ev: Event): void {
    this.receiptFile = (ev.target as HTMLInputElement).files?.[0] ?? null;
  }

  protected async decide(e: Expense, decision: 'approve' | 'reject'): Promise<void> {
    try {
      await firstValueFrom(this.api.decideExpense(e.id, decision));
      const said = decision === 'approve' ? 'exp.approved' : 'exp.rejected';
      this.toast.success(this.i18n.t(said), this.i18n.t('common.done'));
      await this.load();
    } catch (err) {
      this.toast.error(offline(err) ? this.i18n.t('error.offline') : (serverMessage(err) ?? this.i18n.t('error.generic')), this.i18n.t('error.title'));
    }
  }

  protected forcedPersonal(): boolean {
    return PERSONAL_CATEGORIES.includes(this.category);
  }

  protected async saveExpense(): Promise<void> {
    const t = (k: string) => this.i18n.t(k);
    const amount = parseAmount(this.amountText);
    if (!this.description.trim()) return this.addError.set(t('exp.err.desc'));
    if (Number.isNaN(amount) || amount <= 0) return this.addError.set(t('exp.err.amount'));
    if (!this.date) return this.addError.set(t('exp.err.date'));
    // Salon: the unit must be chosen, so every shilling is in a unit's figures.
    if (this.deps.active() && !this.unit) return this.addError.set(t(this.hasUnits() ? 'exp.err.unit' : 'exp.err.units'));

    this.saving.set(true);
    this.addError.set('');
    try {
      const body = {
        category: this.category,
        description: this.description.trim(),
        amount,
        expense_date: this.date,
        is_personal: this.personal || this.forcedPersonal(),
        supplier: this.supplier.trim() || null,
        payment_method: this.method,
        ...(this.deps.active() && this.unit ? { department_id: Number(this.unit) } : {}),
      };
      const current = this.editing();
      const saved = await firstValueFrom(current ? this.api.updateExpense(current.id, body) : this.api.addExpense(body));
      if (this.receiptFile) {
        try {
          await firstValueFrom(this.api.attachReceipt(saved?.id ?? current!.id, this.receiptFile));
        } catch (err) {
          this.toast.warning(serverMessage(err) ?? this.i18n.t('exp.receipt.failed'), this.i18n.t('exp.receipt'));
        }
      }
      this.addOpen.set(false);
      this.toast.success(this.i18n.t('exp.saved', tsh(amount)), t('common.done'));
      await this.load();
    } catch (err) {
      this.addError.set(offline(err) ? t('error.offline') : (serverMessage(err) ?? t('error.generic')));
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(e: Expense): Promise<void> {
    const yes = await this.confirm.ask({
      title: this.i18n.t('exp.delete.title'),
      message: this.i18n.t('exp.delete.message', e.description, tsh(e.amount)),
      confirmLabel: this.i18n.t('common.delete'),
      cancelLabel: this.i18n.t('common.keep'),
      danger: true,
    });
    if (!yes) return;
    try {
      await firstValueFrom(this.api.deleteExpense(e.id));
      this.toast.success(this.i18n.t('exp.deleted'), this.i18n.t('common.done'));
      await this.load();
    } catch (err) {
      this.toast.error(offline(err) ? this.i18n.t('error.offline') : (serverMessage(err) ?? this.i18n.t('error.generic')), this.i18n.t('error.title'));
    }
  }
}

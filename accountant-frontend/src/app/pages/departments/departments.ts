import { HttpClient } from '@angular/common/http';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/auth.service';
import { Department, DepartmentReport, DepartmentsService } from '../../core/departments.service';
import { dayOf, offline, serverMessage, tsh } from '../../core/format';
import { I18nService } from '../../core/i18n.service';
import { PeriodMode, PeriodPick, PeriodPickerComponent, periodOf } from '../../shared/components/period-picker/period-picker';
import { ConfirmService } from '../../core/services/confirm.service';
import { MotionService } from '../../core/services/motion.service';
import { ToastService } from '../../core/services/toast.service';
import { ModalDialogComponent } from '../../shared/components/modal-dialog/modal-dialog';
import { MenuItem, RowMenuComponent } from '../../shared/components/row-menu/row-menu';

const API = environment.apiUrl;

type Tab = 'report' | 'units' | 'assign';
type Period = 'today' | 'week' | 'month' | 'year';

/** A service or a product, as the assign tab lists it. */
export interface UnitItem {
  id: number;
  name: string;
  isService: boolean;
  departmentId: number | null;
  price: number;
}

export function readUnitItems(j: unknown): { items: UnitItem[]; lastPage: number } {
  const o = j && typeof j === 'object' ? (j as Record<string, unknown>) : {};
  const list = Array.isArray(o['data']) ? (o['data'] as Record<string, unknown>[]) : [];
  const meta = (o['meta'] && typeof o['meta'] === 'object' ? o['meta'] : {}) as Record<string, unknown>;

  return {
    items: list.map((r) => ({
      id: Number(r['id']) || 0,
      name: String(r['name'] ?? ''),
      isService: r['is_service'] === true || r['is_service'] === 1 || r['is_service'] === '1',
      departmentId: r['department_id'] === null || r['department_id'] === undefined ? null : Number(r['department_id']),
      price: Number(r['selling_price']) || 0,
    })),
    lastPage: Number(meta['last_page']) || 1,
  };
}

/**
 * The salon's units (vitengo): what each unit (hair, nails, lashes, makeup, spa, the salon as a whole, and any the owner added) brought
 * in, spent and earned; the units themselves (add, rename, switch off); and putting the services and goods in their units, many at a time.
 */
@Component({
  selector: 'app-departments',
  imports: [FormsModule, RowMenuComponent, ModalDialogComponent, PeriodPickerComponent],
  template: `
    @for (k of [motion.tick()]; track k) {
    <div class="space-y-4 animate-fade-in-up">
      <div class="g-toolbar">
        <div class="g-seg" role="tablist">
          @for (t of tabs(); track t) {
            <button type="button" role="tab" class="pill-tab" [class.is-active]="tab() === t" [attr.aria-selected]="tab() === t" (click)="openTab(t)" [attr.data-testid]="'dep-tab-' + t">{{ i18n.t('dep.tab.' + t) }}</button>
          }
        </div>
        <span class="g-grow"></span>
        @if (tab() === 'report') {
          <app-period-picker [mode]="ppMode()" [date]="ppDate()" (picked)="onPick($event)" />
        }
        @if (tab() === 'units' && canManage()) {
          <button type="button" class="btn-primary ph-btn" (click)="openAdd()" data-testid="dep-add">+ {{ i18n.t('dep.add') }}</button>
        }
      </div>

      @if (error(); as message) {
        <div class="section-card p-6 text-center space-y-3" role="alert">
          <p class="text-slate-500 text-sm">{{ message }}</p>
          <button type="button" class="btn-primary" (click)="reload()">{{ i18n.t('common.retry') }}</button>
        </div>
      } @else if (tab() === 'report') {
        @if (report(); as r) {
          <div class="table-scroll-container fit-page">
            <table class="grid-table g-grid" data-testid="dep-report">
              <thead><tr>
                <th class="no-col">#</th>
                <th>{{ i18n.t('dep.col.unit') }}</th>
                <th class="text-right">{{ i18n.t('dep.col.revenue') }}</th>
                @if (!r.profitHidden) { <th class="text-right">{{ i18n.t('dep.col.cost') }}</th><th class="text-right">{{ i18n.t('dep.col.commissions') }}</th> }
                <th class="text-right">{{ i18n.t('dep.col.expenses') }}</th>
                @if (!r.profitHidden) { <th class="text-right">{{ i18n.t('dep.col.salaries') }}</th><th class="text-right">{{ i18n.t('dep.col.profit') }}</th> }
              </tr></thead>
              <tbody>
                @for (d of r.rows; track d.id) {
                  <tr [attr.data-testid]="'dep-row-' + (d.code ?? d.id)">
                    <td class="no-col">{{ $index + 1 }}</td>
                    <td class="font-bold">{{ deps.label(d) }}</td>
                    <td class="text-right">{{ tsh(d.revenue) }}</td>
                    @if (!r.profitHidden) { <td class="text-right">{{ tsh(d.cost ?? 0) }}</td><td class="text-right">{{ tsh(d.commissions ?? 0) }}</td> }
                    <td class="text-right">{{ tsh(d.expenses) }}</td>
                    @if (!r.profitHidden) {
                      <td class="text-right">{{ d.salaries ? tsh(d.salaries) : '—' }}</td>
                      <td class="text-right font-black" [class.dep-loss]="(d.profit ?? 0) < 0" [class.dep-gain]="(d.profit ?? 0) > 0" [attr.data-testid]="'dep-profit-' + (d.code ?? d.id)">{{ tsh(d.profit ?? 0) }}</td>
                    }
                  </tr>
                }
              </tbody>
              <tfoot><tr class="font-black" data-testid="dep-total">
                <td></td><td>{{ i18n.t('export.total') }}</td>
                <td class="text-right">{{ tsh(r.totals.revenue) }}</td>
                @if (!r.profitHidden) { <td class="text-right">{{ tsh(r.totals.cost ?? 0) }}</td><td class="text-right">{{ tsh(r.totals.commissions ?? 0) }}</td> }
                <td class="text-right">{{ tsh(r.totals.expenses) }}</td>
                @if (!r.profitHidden) {
                  <td class="text-right">{{ tsh(r.totals.salaries ?? 0) }}</td>
                  <td class="text-right" [class.dep-loss]="(r.totals.profit ?? 0) < 0" [class.dep-gain]="(r.totals.profit ?? 0) > 0">{{ tsh(r.totals.profit ?? 0) }}</td>
                }
              </tr></tfoot>
            </table>
          </div>
          <p class="ph-muted text-xs">{{ i18n.t(r.profitHidden ? 'dep.report.hidden' : 'dep.report.note') }}</p>
        } @else {
          <div class="skeleton-box" style="height: 160px; border-radius: 10px;"></div>
        }
      } @else if (tab() === 'units') {
        <div class="table-scroll-container fit-page">
          <table class="grid-table g-grid" data-testid="dep-units">
            <thead><tr><th class="no-col">#</th><th>{{ i18n.t('dep.col.unit') }}</th><th>{{ i18n.t('dep.col.kind') }}</th><th>{{ i18n.t('g.status') }}</th>@if (canManage()) { <th class="text-right">{{ i18n.t('g.actions') }}</th> }</tr></thead>
            <tbody>
              @for (d of units(); track d.id) {
                <tr [attr.data-testid]="'dep-unit-' + (d.code ?? d.id)">
                  <td class="no-col">{{ $index + 1 }}</td>
                  <td class="font-bold">{{ deps.label(d) }}</td>
                  <td>{{ i18n.t(d.builtIn ? 'dep.kind.builtin' : 'dep.kind.own') }}</td>
                  <td><span class="ph-badge" [class.ph-good]="d.active" [class.ph-bad]="!d.active">{{ i18n.t(d.active ? 'dep.on' : 'dep.off') }}</span></td>
                  @if (canManage()) { <td class="text-right">@if (unitMenu(d).length) { <app-row-menu [items]="unitMenu(d)" [testid]="'dep-menu-' + d.id" (picked)="unitPicked($event, d)" /> }</td> }
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else {
        <div class="g-toolbar">
          <input class="modal-input dep-search" [ngModel]="query()" (ngModelChange)="query.set($event)" [placeholder]="i18n.t('dep.assign.search')" data-testid="dep-search">
          <select class="filter-select" [ngModel]="show()" (ngModelChange)="show.set($event)" data-testid="dep-show">
            <option value="none">{{ i18n.t('dep.assign.none') }}</option>
            <option value="all">{{ i18n.t('dep.assign.all') }}</option>
            @for (d of deps.list(); track d.id) { <option [value]="'' + d.id">{{ deps.label(d) }}</option> }
          </select>
          <span class="g-grow"></span>
          <select class="filter-select" [ngModel]="target()" (ngModelChange)="target.set($event)" data-testid="dep-target">
            <option value="">{{ i18n.t('dep.assign.pick') }}</option>
            @for (d of deps.list(); track d.id) { <option [value]="'' + d.id">{{ deps.label(d) }}</option> }
          </select>
          <button type="button" class="btn-primary ph-btn" [disabled]="!picked().size || !target() || busy()" (click)="assign()" data-testid="dep-assign">{{ i18n.t('dep.assign.go', picked().size) }}</button>
        </div>
        <div class="table-scroll-container fit-page">
          <table class="grid-table g-grid" data-testid="dep-items">
            <thead><tr>
              <th class="no-col"><input type="checkbox" [checked]="allPicked()" (change)="pickAll($any($event.target).checked)" [attr.aria-label]="i18n.t('dep.assign.everyone')" data-testid="dep-pick-all"></th>
              <th>{{ i18n.t('dep.col.item') }}</th><th>{{ i18n.t('dep.col.kind') }}</th><th class="text-right">{{ i18n.t('dep.col.price') }}</th><th>{{ i18n.t('dep.col.unit') }}</th>
            </tr></thead>
            <tbody>
              @for (p of shown(); track p.id) {
                <tr [attr.data-testid]="'dep-item-' + p.id">
                  <td class="no-col"><input type="checkbox" [checked]="picked().has(p.id)" (change)="toggle(p.id)" [attr.aria-label]="p.name" [attr.data-testid]="'dep-pick-' + p.id"></td>
                  <td class="font-bold">{{ p.name }}</td>
                  <td>{{ i18n.t(p.isService ? 'prod.kind.service' : 'prod.kind.good') }}</td>
                  <td class="text-right">{{ tsh(p.price) }}</td>
                  <td [class.ph-muted]="p.departmentId === null">{{ p.departmentId === null ? i18n.t('dep.assign.unset') : deps.nameOf(p.departmentId) }}</td>
                </tr>
              } @empty {
                <tr><td colspan="5" class="ph-muted" data-testid="dep-items-empty">{{ i18n.t(itemsLoading() ? 'common.loading' : 'dep.assign.empty') }}</td></tr>
              }
            </tbody>
          </table>
        </div>
      }
    </div>
    }

    <app-modal-dialog [show]="formOpen()" [eyebrow]="i18n.t('dep.title')" [title]="i18n.t(editing() ? 'dep.rename' : 'dep.add')" size="sm" (close)="formOpen.set(false)">
      <div slot="body" class="space-y-3">
        <label class="modal-label req" for="depName">{{ i18n.t('dep.form.name') }}</label>
        <input id="depName" name="depName" class="modal-input" [(ngModel)]="fName" maxlength="60" autocomplete="off" [placeholder]="i18n.t('dep.form.example')" data-testid="dep-name">
        @if (formError()) { <p class="form-error" role="alert" data-testid="dep-error">{{ formError() }}</p> }
      </div>
      <div slot="footer" class="flex gap-2 justify-end">
        <button type="button" class="modal-cancel-btn" (click)="formOpen.set(false)">{{ i18n.t('common.cancel') }}</button>
        <button type="button" class="btn-primary is-success" [disabled]="busy()" (click)="saveUnit()" data-testid="dep-save">{{ i18n.t('common.save') }}</button>
      </div>
    </app-modal-dialog>
  `,
  styles: [`
    .dep-loss { color: #dc2626; }
    .dep-gain { color: #059669; }
    .dep-search { max-width: 260px; }
  `],
})
export class DepartmentsPage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  protected readonly auth = inject(AuthService);
  protected readonly deps = inject(DepartmentsService);
  protected readonly i18n = inject(I18nService);
  protected readonly motion = inject(MotionService);
  protected readonly tsh = tsh;

  protected readonly periods: Period[] = ['today', 'week', 'month', 'year'];
  protected readonly tab = signal<Tab>('report');
  protected readonly period = signal<Period>('month');
  protected readonly report = signal<DepartmentReport | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected readonly canManage = computed(() => this.auth.can('inv_manage_settings'));
  protected readonly canAssign = computed(() => this.auth.can('inv_manage_products'));
  protected readonly tabs = computed<Tab[]>(() => ['report', 'units', ...(this.canAssign() ? (['assign'] as Tab[]) : [])]);
  protected readonly units = signal<Department[]>([]);

  // the assign tab
  protected readonly items = signal<UnitItem[]>([]);
  protected readonly itemsLoading = signal(false);
  protected readonly query = signal('');
  protected readonly show = signal('none');
  protected readonly target = signal('');
  protected readonly picked = signal<Set<number>>(new Set());
  protected readonly shown = computed(() => {
    const q = this.query().toLowerCase().trim();
    const s = this.show();
    return this.items().filter((p) => (s === 'all' ? true : s === 'none' ? p.departmentId === null : p.departmentId === Number(s)) && (!q || p.name.toLowerCase().includes(q)));
  });
  protected readonly allPicked = computed(() => this.shown().length > 0 && this.shown().every((p) => this.picked().has(p.id)));

  // the add / rename window
  protected readonly formOpen = signal(false);
  protected readonly editing = signal<Department | null>(null);
  protected readonly formError = signal('');
  protected fName = '';

  ngOnInit(): void {
    void this.reload();
  }

  protected async reload(): Promise<void> {
    this.error.set(null);
    try {
      await this.deps.load(true);
      this.units.set(this.deps.allKnown());
      if (this.tab() === 'report') await this.loadReport();
      if (this.tab() === 'assign') await this.loadItems();
    } catch (err) {
      this.error.set(this.messageOf(err));
    }
  }

  protected openTab(t: Tab): void {
    this.tab.set(t);
    void this.reload();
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
    void this.loadReport();
  }

  protected setPeriod(p: Period): void {
    this.period.set(p);
    void this.loadReport();
  }

  private range(): [string, string] {
    return this.ppRange();
  }

  private async loadReport(): Promise<void> {
    this.report.set(null);
    try {
      const [from, to] = this.range();
      this.report.set(await this.deps.report(from, to));
    } catch (err) {
      this.error.set(this.messageOf(err));
    }
  }

  // ------------------------------------------------------------------ the units
  protected unitMenu(d: Department): MenuItem[] {
    const items: MenuItem[] = [];
    if (!d.builtIn) items.push({ id: 'rename', label: this.i18n.t('dep.rename'), testid: 'dep-rename-' + d.id });
    if (d.code !== 'general') {
      items.push(d.active
        ? { id: 'off', label: this.i18n.t('dep.switch.off'), danger: true, testid: 'dep-off-' + d.id }
        : { id: 'on', label: this.i18n.t('dep.switch.on'), primary: true, testid: 'dep-on-' + d.id });
    }
    return items;
  }

  protected async unitPicked(id: string, d: Department): Promise<void> {
    if (id === 'rename') {
      this.editing.set(d);
      this.fName = d.name ?? '';
      this.formError.set('');
      this.formOpen.set(true);
      return;
    }
    const on = id === 'on';
    const yes = await this.confirm.ask({
      title: this.i18n.t(on ? 'dep.switch.on' : 'dep.switch.off'),
      message: this.i18n.t(on ? 'dep.switch.on.q' : 'dep.switch.off.q', this.deps.label(d)),
      confirmLabel: this.i18n.t('common.yes'),
      cancelLabel: this.i18n.t('common.no'),
      danger: !on,
    });
    if (!yes) return;
    await this.run(() => this.deps.update(d.id, { active: on }), 'dep.saved');
  }

  protected openAdd(): void {
    this.editing.set(null);
    this.fName = '';
    this.formError.set('');
    this.formOpen.set(true);
  }

  protected async saveUnit(): Promise<void> {
    const name = this.fName.trim();
    if (name.length < 2) return this.formError.set(this.i18n.t('dep.err.name'));
    const d = this.editing();
    this.busy.set(true);
    try {
      if (d) await this.deps.update(d.id, { name });
      else await this.deps.add(name);
      this.formOpen.set(false);
      this.units.set(this.deps.allKnown());
      this.toast.success(this.i18n.t('dep.saved'), this.i18n.t('common.done'));
    } catch (err) {
      this.formError.set(this.messageOf(err));
    } finally {
      this.busy.set(false);
    }
  }

  // ------------------------------------------------------------------ putting the services and goods in units
  private async loadItems(): Promise<void> {
    this.itemsLoading.set(true);
    try {
      const all: UnitItem[] = [];
      for (let page = 1; page <= 50; page++) {
        const res = readUnitItems(await firstValueFrom(this.http.get(`${API}/inventory/products`, { params: { page: String(page), per_page: '100', sort: 'name' } })));
        all.push(...res.items);
        if (page >= res.lastPage) break;
      }
      this.items.set(all);
      this.picked.set(new Set());
    } finally {
      this.itemsLoading.set(false);
    }
  }

  protected toggle(id: number): void {
    this.picked.update((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  protected pickAll(on: boolean): void {
    this.picked.update((s) => {
      const n = new Set(s);
      this.shown().forEach((p) => (on ? n.add(p.id) : n.delete(p.id)));
      return n;
    });
  }

  protected async assign(): Promise<void> {
    const id = Number(this.target());
    const ids = [...this.picked()];
    if (!id || !ids.length) return;
    const yes = await this.confirm.ask({
      title: this.i18n.t('dep.assign.title'),
      message: this.i18n.t('dep.assign.q', ids.length, this.deps.nameOf(id)),
      confirmLabel: this.i18n.t('common.yes'),
      cancelLabel: this.i18n.t('common.no'),
    });
    if (!yes) return;
    await this.run(async () => {
      const n = await this.deps.assign(id, ids);
      this.items.update((list) => list.map((p) => (ids.includes(p.id) ? { ...p, departmentId: id } : p)));
      this.picked.set(new Set());
      this.toast.success(this.i18n.t('dep.assign.done', n), this.i18n.t('common.done'));
    });
  }

  private async run(work: () => Promise<unknown>, said?: string): Promise<void> {
    this.busy.set(true);
    try {
      await work();
      this.units.set(this.deps.allKnown());
      if (said) this.toast.success(this.i18n.t(said), this.i18n.t('common.done'));
    } catch (err) {
      this.toast.error(this.messageOf(err), this.i18n.t('error.title'));
    } finally {
      this.busy.set(false);
    }
  }

  private messageOf(err: unknown): string {
    return offline(err) ? this.i18n.t('error.offline') : (serverMessage(err) ?? this.i18n.t('error.generic'));
  }
}

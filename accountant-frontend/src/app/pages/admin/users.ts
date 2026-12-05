import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';

import { Row } from '../../core/admin/admin-api.service';
import { ModalDialogComponent } from '../../shared/components/modal-dialog/modal-dialog';
import { MenuItem, RowMenuComponent } from '../../shared/components/row-menu/row-menu';
import { GPager } from '../groups/g-pager';
import { SA_SERVICES, SaBase, firstPassword } from './sa-base';

/** The roles a person can hold, in the order the phone lists them. */
/** The roles a new person can be given: the ones above and a platform owner (asked about before it is made). */
export const SA_NEW_ROLES = ['super_admin'];
export const SA_ROLES = ['admin', 'manager', 'sales_officer', 'accountant', 'hair_stylist', 'nail_technician', 'lash_makeup_artist', 'operator', 'viewer', 'driver', 'landlord', 'caretaker', 'tenant'];
/** Roles that start a business of their own (they have no business to join). */
const OWNER_ROLES = ['admin', 'administrator', 'landlord', 'super_admin'];
const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

type Mode = 'view' | 'edit' | 'services' | 'access' | 'assign' | 'add' | null;

/**
 * Users and access (the phone's "Users" and "Permissions": the access switches are in the same menu): every person on every service. The three dots of a row change the person's
 * details and role, the services they work in, what they may open (a switch for each right), give them a new first password, switch them
 * off or on, put them under a business, or delete them. A person is added here too, optionally inside a business.
 */
@Component({
  selector: 'app-sa-users',
  imports: [FormsModule, RowMenuComponent, ModalDialogComponent, GPager],
  template: `
    <div class="ad ph-page" data-testid="sa-users">
      <div class="g-toolbar">
        <div class="ph-chips g-seg">
          <button type="button" class="pill-tab" [class.is-active]="service() === ''" (click)="pickService('')" data-testid="sa-u-svc-all">{{ i18n.t('g.all') }}</button>
          @for (s of services; track s) {
            <button type="button" class="pill-tab" [class.is-active]="service() === s" (click)="pickService(s)" [attr.data-testid]="'sa-u-svc-' + s">{{ i18n.t('sa.svc.' + s) }}</button>
          }
        </div>
        <input class="g-search" [ngModel]="q()" (ngModelChange)="q.set($event)" (keyup.enter)="load(1)" [placeholder]="i18n.t('sa.u.search')" [attr.aria-label]="i18n.t('g.search')" data-testid="sa-u-search" />
        <select class="g-select" [ngModel]="role()" (ngModelChange)="role.set($event); load(1)" [attr.aria-label]="i18n.t('sa.role')" data-testid="sa-u-role">
          <option value="">{{ i18n.t('sa.role.all') }}</option>
          @for (r of roles; track r) { <option [value]="r">{{ i18n.t('sa.role.' + r) }}</option> }
        </select>
        <button type="button" class="btn-outline ph-btn" (click)="load(1)">{{ i18n.t('ad.apply') }}</button>
        <button type="button" class="btn-primary ph-btn" (click)="openAdd()" data-testid="sa-u-add">{{ i18n.t('sa.u.add') }}</button>
        <span class="g-count">{{ i18n.t('g.count', total()) }}</span>
      </div>
      @if (error()) { <section class="ph-card"><p data-testid="sa-u-error">{{ error() }}</p><button type="button" class="btn-outline ph-btn" (click)="load(page())">{{ i18n.t('pl.retry') }}</button></section> }
      @if (given(); as g) {
        <section class="ph-card" role="status" data-testid="sa-u-given">
          <p class="font-bold">{{ i18n.t('sa.u.given.title', g.name) }}</p>
          <p>{{ i18n.t('sa.email') }}: <b>{{ g.email }}</b> · {{ i18n.t('sa.u.first.password') }}: <b data-testid="sa-u-given-password">{{ g.password }}</b></p>
          <p class="ph-muted">{{ i18n.t('sa.u.given.note') }}</p>
          <button type="button" class="btn-outline ph-btn" (click)="given.set(null)">{{ i18n.t('common.close') }}</button>
        </section>
      }

      <div class="table-scroll-container fit-page" data-testid="sa-u-list">
        <table class="grid-table g-grid">
          <thead>
            <tr>
              <th class="no-col">#</th>
              <th>{{ i18n.t('g.name') }}</th>
              <th>{{ i18n.t('sa.email') }}</th>
              <th>{{ i18n.t('sa.phone') }}</th>
              <th>{{ i18n.t('sa.role') }}</th>
              <th>{{ i18n.t('sa.services') }}</th>
              <th>{{ i18n.t('sa.u.under') }}</th>
              <th>{{ i18n.t('g.status') }}</th>
              <th class="text-right">{{ i18n.t('g.actions') }}</th>
            </tr>
          </thead>
          <tbody>
            @for (u of rows(); track u['id']) {
              <tr [attr.data-testid]="'sa-u-' + u['id']">
                <td class="no-col">{{ rowNo($index, page(), size()) }}</td>
                <td class="font-bold g-long" [title]="u['name']">{{ u['name'] }}</td>
                <td class="g-long" [title]="u['email']">{{ u['email'] }}</td>
                <td>{{ u['phone_number'] }}</td>
                <td>{{ roleName(u['role']) }}</td>
                <td class="g-long" [title]="servicesText(u)">{{ servicesText(u) }}</td>
                <td class="g-long" [title]="u['created_by_email']">{{ u['created_by_name'] || '—' }}</td>
                <td><span class="ph-badge" [class]="u['is_active'] ? 'ph-good' : 'ph-bad'">{{ activeText(u) }}</span></td>
                <td class="text-right"><app-row-menu [items]="orNone(menuFor(u))" [testid]="'sa-u-menu-' + u['id']" (picked)="picked($event, u)" /></td>
              </tr>
            } @empty {
              <tr><td colspan="9" class="ph-muted" data-testid="sa-u-empty">{{ i18n.t('sa.u.none') }}</td></tr>
            }
          </tbody>
        </table>
      </div>
      <app-g-pager [total]="total()" [page]="page()" [size]="size()" testid="sa-u-pager" (pageChange)="load($event)" (sizeChange)="size.set($event); load(1)" />
    </div>

    <app-modal-dialog [show]="mode() !== null" [eyebrow]="current()?.['name'] ?? i18n.t('sa.u.title')" [title]="modeTitle()" [size]="mode() === 'access' ? 'xl' : mode() === 'view' ? 'lg' : 'md'" (close)="mode.set(null)">
      <div slot="body" class="space-y-3" data-testid="sa-u-modal">
        @switch (mode()) {
          @case ('add') {
            <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div><label class="modal-label req" for="uName">{{ i18n.t('g.name') }}</label><input id="uName" name="uName" class="modal-input" [ngModel]="fName()" (ngModelChange)="fName.set($event)" data-testid="sa-uf-name" /></div>
              <div><label class="modal-label req" for="uPhone">{{ i18n.t('sa.phone') }}</label><input id="uPhone" name="uPhone" class="modal-input" inputmode="tel" [ngModel]="fPhone()" (ngModelChange)="fPhone.set($event)" data-testid="sa-uf-phone" /></div>
              <div><label class="modal-label req" for="uEmail">{{ i18n.t('sa.email') }}</label><input id="uEmail" name="uEmail" type="email" class="modal-input" [ngModel]="fEmail()" (ngModelChange)="fEmail.set($event)" data-testid="sa-uf-email" /></div>
              <div><label class="modal-label" for="uRole">{{ i18n.t('sa.role') }}</label>
                <select id="uRole" name="uRole" class="modal-input" [ngModel]="fRole()" (ngModelChange)="fRole.set($event)" data-testid="sa-uf-role">@for (r of newRoles; track r) { <option [value]="r">{{ i18n.t('sa.role.' + r) }}</option> }</select></div>
            </div>
            <div>
              <p class="modal-label">{{ i18n.t('sa.services') }}</p>
              <div class="flex flex-wrap gap-3">@for (s of services; track s) { <label class="flex items-center gap-2 text-sm font-bold"><input type="checkbox" [checked]="fServices().has(s)" (change)="toggle(fServices, s)" [attr.data-testid]="'sa-uf-svc-' + s" /> {{ i18n.t('sa.svc.' + s) }}</label> }</div>
            </div>
            @if (!ownerRole()) {
              <div><label class="modal-label" for="uOwner">{{ i18n.t('sa.u.join') }}</label>
                <select id="uOwner" name="uOwner" class="modal-input" [ngModel]="fOwner()" (ngModelChange)="fOwner.set($event)" data-testid="sa-uf-owner"><option value="">{{ i18n.t('sa.u.join.none') }}</option>@for (o of owners(); track o['id']) { <option [value]="o['id']">{{ o['name'] }}</option> }</select>
                <p class="text-xs font-semibold text-slate-500 mt-1">{{ i18n.t('sa.u.join.hint') }}</p></div>
            }
            <label class="flex items-center gap-2 text-sm font-bold"><input type="checkbox" [checked]="fFull()" (change)="fFull.set(!fFull())" data-testid="sa-uf-full" /> {{ i18n.t('sa.u.full') }}</label>
            <p class="text-xs font-semibold text-slate-500" data-testid="sa-uf-password-note">{{ i18n.t('sa.u.password.note', firstPass()) }}</p>
          }
          @case ('view') {
            <div class="sa-two" data-testid="sa-u-two">@for (line of details(); track line[0]) { <div class="sa-line"><span class="ph-muted">{{ line[0] }}</span><b>{{ line[1] || '—' }}</b></div> }</div>
          }
          @case ('edit') {
            <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div><label class="modal-label req" for="eName">{{ i18n.t('g.name') }}</label><input id="eName" name="eName" class="modal-input" [ngModel]="fName()" (ngModelChange)="fName.set($event)" data-testid="sa-uf-name" /></div>
              <div><label class="modal-label req" for="ePhone">{{ i18n.t('sa.phone') }}</label><input id="ePhone" name="ePhone" class="modal-input" inputmode="tel" [ngModel]="fPhone()" (ngModelChange)="fPhone.set($event)" data-testid="sa-uf-phone" /></div>
              <div><label class="modal-label req" for="eEmail">{{ i18n.t('sa.email') }}</label><input id="eEmail" name="eEmail" type="email" class="modal-input" [ngModel]="fEmail()" (ngModelChange)="fEmail.set($event)" data-testid="sa-uf-email" /></div>
              <div><label class="modal-label" for="eRole">{{ i18n.t('sa.role') }}</label>
                <select id="eRole" name="eRole" class="modal-input" [ngModel]="fRole()" (ngModelChange)="fRole.set($event)" data-testid="sa-uf-role">@for (r of rolesFor(); track r) { <option [value]="r">{{ i18n.t('sa.role.' + r) }}</option> }</select></div>
            </div>
            <label class="flex items-center gap-2 text-sm font-bold"><input type="checkbox" [checked]="fFull()" (change)="fFull.set(!fFull())" data-testid="sa-uf-full" /> {{ i18n.t('sa.u.full') }}</label>
          }
          @case ('services') {
            <p class="text-sm">{{ i18n.t('sa.u.services.hint') }}</p>
            <div class="flex flex-wrap gap-3">@for (s of services; track s) { <label class="flex items-center gap-2 text-sm font-bold"><input type="checkbox" [checked]="fServices().has(s)" (change)="toggle(fServices, s)" [attr.data-testid]="'sa-uf-svc-' + s" /> {{ i18n.t('sa.svc.' + s) }}</label> }</div>
          }
          @case ('assign') {
            <p class="text-sm">{{ i18n.t('sa.u.assign.hint') }}</p>
            <select class="modal-input" [ngModel]="fOwner()" (ngModelChange)="fOwner.set($event)" data-testid="sa-uf-assign">
              <option value="">—</option>@for (o of owners(); track o['id']) { <option [value]="o['id']">{{ o['name'] }}</option> }
            </select>
          }
          @case ('access') {
            @if (!modules().length) { <p class="ph-muted" data-testid="sa-acc-none">{{ i18n.t('sa.acc.none') }}</p> }
            @for (s of moduleSections(); track s.key) {
              <p class="sa-acc-svc" [attr.data-testid]="'sa-acc-section-' + s.key">{{ s.label }}</p>
              <div class="sa-acc-matrix">
                @for (g of s.groups; track g.key) {
                  <div class="sa-acc-cell">
                    <p class="sa-acc-group">{{ i18n.t('sa.acc.g.' + g.key) }}</p>
                    @for (m of g.items; track m['key']) {
                      <label class="sa-acc-row"><input type="checkbox" [checked]="accOn().has(m['key'])" (change)="toggle(accOn, m['key'])" [attr.data-testid]="'sa-acc-' + m['key']" />
                        <span>{{ i18n.lang() === 'sw' ? m['sw'] : m['en'] }}@if (m['from_role']) { <em class="ph-muted"> · {{ i18n.t('sa.acc.role') }}</em> }</span></label>
                    }
                  </div>
                }
              </div>
            }
          }
        }
        @if (formError()) { <p class="form-error" role="alert" data-testid="sa-u-form-error">{{ formError() }}</p> }
      </div>
      <div slot="footer" class="flex gap-2 justify-end">
        @if (mode() === 'access') { <button type="button" class="btn-outline" [disabled]="busy()" (click)="resetAccess()" data-testid="sa-acc-reset">{{ i18n.t('sa.acc.reset') }}</button> }
        <button type="button" class="modal-cancel-btn" (click)="mode.set(null)">{{ i18n.t('common.cancel') }}</button>
        @if (mode() !== 'view') {
          <button type="button" class="btn-primary is-success" [disabled]="busy()" (click)="save()" data-testid="sa-u-save">{{ i18n.t('common.save') }}</button>
        }
      </div>
    </app-modal-dialog>
  `,
  styles: [
    `
      .sa-acc-svc { margin: 14px 0 4px; padding-bottom: 4px; font-size: 13px; font-weight: 900; border-bottom: 2px solid #20b8ce; }
      .sa-acc-matrix { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 28px; align-items: start; }
      @media (max-width: 760px) { .sa-acc-matrix { grid-template-columns: 1fr; } }
      .sa-acc-group { margin: 10px 0 2px; font-size: 11px; font-weight: 900; letter-spacing: 0.08em; text-transform: uppercase; color: #20b8ce; }
      .sa-acc-row { display: flex; align-items: flex-start; gap: 8px; padding: 4px 0; font-size: 13.5px; font-weight: 700; }
      .sa-acc-row input { margin-top: 3px; }
      .sa-line { display: flex; justify-content: space-between; gap: 16px; padding: 6px 0; border-bottom: 1px solid rgba(127, 127, 127, 0.2); }
      .sa-line b { text-align: right; word-break: break-word; }
      .sa-two { display: grid; grid-template-columns: minmax(110px, auto) minmax(0, 1fr) minmax(110px, auto) minmax(0, 1fr); column-gap: 18px; }
      .sa-two .sa-line { display: contents; }
      .sa-two .sa-line > * { padding: 8px 0; border-bottom: 1px solid rgba(127, 127, 127, 0.2); }
      .sa-two .sa-line b { text-align: left; }
      @media (max-width: 760px) { .sa-two { grid-template-columns: minmax(90px, auto) minmax(0, 1fr); } }
    `,
  ],
})
export class SaUsersPage extends SaBase implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly services = SA_SERVICES;
  protected readonly roles = SA_ROLES;
  protected readonly newRoles = [...SA_ROLES, ...SA_NEW_ROLES];

  protected readonly service = signal('');
  protected readonly role = signal('');
  protected readonly q = signal('');
  protected readonly rows = signal<Row[]>([]);
  protected readonly page = signal(1);
  protected readonly size = signal(10);
  protected readonly total = signal(0);
  protected readonly owners = signal<Row[]>([]);
  protected readonly given = signal<{ name: string; email: string; password: string } | null>(null);

  protected readonly mode = signal<Mode>(null);
  protected readonly current = signal<Row | null>(null);
  protected readonly formError = signal('');
  protected readonly fName = signal('');
  protected readonly fPhone = signal('');
  protected readonly fEmail = signal('');
  protected readonly fRole = signal('manager');
  protected readonly fFull = signal(false);
  protected readonly fServices = signal<Set<string>>(new Set());
  protected readonly fOwner = signal('');
  protected readonly modules = signal<Row[]>([]);
  protected readonly accOn = signal<Set<string>>(new Set());

  protected readonly ownerRole = computed(() => OWNER_ROLES.includes(this.fRole()));
  protected readonly firstPass = computed(() => firstPassword(this.fName()));
  /** The switches by service (the ones that belong to several services under all their names), each section's groups side by side in two columns. */
  protected readonly moduleSections = computed(() => {
    const order = ['goods', 'selling', 'money', 'reports', 'people', 'rental', 'transport'];
    const svcOrder = SA_SERVICES;
    const sections: Record<string, Record<string, Row[]>> = {};
    for (const m of this.modules()) {
      const svcs = ((m['services'] ?? []) as string[]).slice().sort((a, b) => svcOrder.indexOf(a) - svcOrder.indexOf(b));
      const key = svcs.join('+') || 'inventory';
      ((sections[key] ??= {})[text(m['group'])] ??= []).push(m);
    }

    return Object.keys(sections)
      .sort((a, b) => svcOrder.indexOf(a.split('+')[0]) - svcOrder.indexOf(b.split('+')[0]) || a.split('+').length - b.split('+').length)
      .map((key) => ({
        key,
        label: key.split('+').map((s) => this.i18n.t('sa.svc.' + s)).join(' + '),
        groups: Object.keys(sections[key]).sort((a, b) => order.indexOf(a) - order.indexOf(b)).map((g) => ({ key: g, items: sections[key][g] })),
      }));
  });

  ngOnInit(): void {
    const qp = this.route.snapshot.queryParamMap;
    this.q.set(qp.get('q') ?? '');
    void this.load(1);
  }

  protected roleName(r: unknown): string {
    const key = 'sa.role.' + text(r);
    const word = this.i18n.t(key);

    return word === key ? text(r) : word;
  }

  protected isOn(u: Row): boolean {
    return !!u['is_active'];
  }

  protected yesNo(yes: boolean): string {
    return this.i18n.t(yes ? 'g.yes' : 'g.no');
  }

  protected activeText(u: Row): string {
    return this.i18n.t(this.isOn(u) ? 'sa.u.on' : 'sa.u.off');
  }

  /** Everything known about one person, for the "All details" window. */
  protected details(): [string, string][] {
    const u = this.current();
    if (!u) return [];

    return [
      [this.i18n.t('g.name'), text(u['name'])],
      [this.i18n.t('sa.email'), text(u['email'])],
      [this.i18n.t('sa.phone'), text(u['phone_number'])],
      [this.i18n.t('sa.role'), this.roleName(u['role'])],
      [this.i18n.t('sa.services'), this.servicesText(u)],
      [this.i18n.t('g.status'), this.activeText(u)],
      [this.i18n.t('sa.u.under'), [u['created_by_name'], u['created_by_email']].filter(Boolean).join(' · ')],
      [this.i18n.t('sa.u.full'), this.yesNo(!!u['full_access'])],
      [this.i18n.t('sa.u.rights'), String(((u['permissions'] ?? []) as unknown[]).length)],
      [this.i18n.t('sa.u.rights.off'), String(((u['denied_permissions'] ?? []) as unknown[]).length)],
      [this.i18n.t('sa.u.created'), this.day(text(u['created_at']).slice(0, 10))],
    ];
  }

  protected rolesFor(): string[] {
    const own = text(this.current()?.['role']);

    return own && !SA_ROLES.includes(own) ? [own, ...SA_ROLES] : SA_ROLES;
  }

  protected servicesText(u: Row): string {
    return ((u['service_types'] ?? []) as string[]).map((s) => this.i18n.t('sa.svc.' + s)).join(', ') || '—';
  }

  protected pickService(s: string): void {
    this.service.set(s);
    void this.load(1);
  }

  async load(page: number): Promise<void> {
    this.error.set('');
    try {
      const p = await this.api.users({ service_type: this.service() || null, role: this.role() || null, q: this.q() || null, page, limit: this.size() });
      this.rows.set(p.items);
      this.page.set(p.page);
      this.total.set(p.total);
    } catch (e) {
      this.error.set(this.failed(e));
    }
    this.loading.set(false);
  }

  private async loadOwners(): Promise<void> {
    if (this.owners().length) return;
    try {
      this.owners.set((await this.api.users({ role: 'admin', limit: 100 })).items.filter((u) => u['is_active']));
    } catch {
      this.owners.set([]);
    }
  }

  protected menuFor(u: Row): MenuItem[] {
    const isSuper = text(u['role']) === 'super_admin';
    const items: MenuItem[] = [{ id: 'view', label: this.i18n.t('sa.u.view') }, { id: 'edit', label: this.i18n.t('sa.u.edit') }];
    if (!isSuper) {
      items.push({ id: 'services', label: this.i18n.t('sa.u.services') });
      items.push({ id: 'access', label: this.i18n.t('sa.u.access'), primary: true });
      items.push({ id: 'reset', label: this.i18n.t('sa.u.reset') });
      if (!OWNER_ROLES.includes(text(u['role']))) items.push({ id: 'assign', label: this.i18n.t('sa.u.assign') });
      // A business owner's business, plan and texts are run from their own pages.
      if (['admin', 'administrator'].includes(text(u['role']))) {
        items.push({ id: 'business', label: this.i18n.t('sa.u.business') });
        items.push({ id: 'texts', label: this.i18n.t('sa.u.texts') });
      }
      items.push({ id: 'toggle', label: this.i18n.t(this.isOn(u) ? 'sa.u.switch.off' : 'sa.u.switch.on') });
      items.push({ id: 'delete', label: this.i18n.t('sa.u.delete'), danger: true });
    }
    return items;
  }

  protected modeTitle(): string {
    const m = this.mode();

    return m ? this.i18n.t('sa.u.m.' + m) : '';
  }

  protected toggle(sig: { (): Set<string>; set(v: Set<string>): void }, key: string): void {
    const next = new Set(sig());
    if (next.has(key)) next.delete(key);
    else next.add(key);
    sig.set(next);
  }

  protected openAdd(): void {
    this.current.set(null);
    this.fName.set('');
    this.fPhone.set('');
    this.fEmail.set('');
    this.fRole.set('manager');
    this.fFull.set(false);
    this.fServices.set(new Set(this.service() ? [this.service()] : []));
    this.fOwner.set('');
    this.formError.set('');
    void this.loadOwners();
    this.mode.set('add');
  }

  protected async picked(id: string, u: Row): Promise<void> {
    this.current.set(u);
    this.formError.set('');
    switch (id) {
      case 'view':
        return this.mode.set('view');
      case 'edit':
        this.fName.set(text(u['name']));
        this.fPhone.set(text(u['phone_number']));
        this.fEmail.set(text(u['email']));
        this.fRole.set(text(u['role']));
        this.fFull.set(!!u['full_access']);
        return this.mode.set('edit');
      case 'services':
        this.fServices.set(new Set((u['service_types'] ?? []) as string[]));
        return this.mode.set('services');
      case 'assign':
        this.fOwner.set('');
        void this.loadOwners();
        return this.mode.set('assign');
      case 'access': {
        let state: Row = {};
        if (!(await this.act(async () => (state = await this.api.get(`/admin/users/${u['id']}/access`))))) return;
        const mods = (state['modules'] ?? []) as Row[];
        this.modules.set(mods);
        this.accOn.set(new Set(mods.filter((m) => m['on']).map((m) => text(m['key']))));
        return this.mode.set('access');
      }
      case 'business':
        return void this.router.navigate(['/admin/businesses'], { queryParams: { q: text(u['name']) } });
      case 'texts':
        return void this.router.navigate(['/admin/sms'], { queryParams: { q: text(u['name']) } });
      case 'reset':
        return this.resetPassword(u);
      case 'toggle':
        return this.setActive(u, !u['is_active']);
      case 'delete':
        return this.remove(u);
    }
  }

  protected async save(): Promise<void> {
    const u = this.current();
    switch (this.mode()) {
      case 'add':
        return this.create();
      case 'edit': {
        if (!u) return;
        if (this.fName().trim().length < 2) return this.formError.set(this.i18n.t('sa.err.name'));
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.fEmail().trim())) return this.formError.set(this.i18n.t('sa.err.email'));
        if (this.fPhone().trim().length < 7) return this.formError.set(this.i18n.t('sa.err.phone'));
        this.formError.set('');
        if (await this.act(() => this.api.put(`/admin/users/${u['id']}`, { name: this.fName().trim(), email: this.fEmail().trim(), phone_number: this.fPhone().trim(), role: this.fRole(), full_access: this.fFull() }), this.i18n.t('sa.saved'))) {
          this.mode.set(null);
          await this.load(this.page());
        }
        return;
      }
      case 'services': {
        if (!u) return;
        const list = SA_SERVICES.filter((s) => this.fServices().has(s));
        if (await this.act(() => this.api.put(`/admin/users/${u['id']}/services`, { service_types: list }), this.i18n.t('sa.saved'))) {
          this.mode.set(null);
          await this.load(this.page());
        }
        return;
      }
      case 'assign': {
        if (!u) return;
        if (!this.fOwner()) return this.formError.set(this.i18n.t('sa.u.assign.need'));
        if (await this.act(() => this.api.put(`/admin/users/${u['id']}/assign-admin`, { admin_id: this.fOwner() }), this.i18n.t('sa.saved'))) {
          this.mode.set(null);
          await this.load(this.page());
        }
        return;
      }
      case 'access': {
        if (!u) return;
        if (await this.act(() => this.api.put(`/admin/users/${u['id']}/access`, { on: [...this.accOn()] }), this.i18n.t('sa.saved'))) this.mode.set(null);
        return;
      }
    }
  }

  private async create(): Promise<void> {
    const name = this.fName().trim();
    const email = this.fEmail().trim();
    const phone = this.fPhone().trim();
    if (name.length < 2) return this.formError.set(this.i18n.t('sa.err.name'));
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return this.formError.set(this.i18n.t('sa.err.email'));
    if (phone.length < 7) return this.formError.set(this.i18n.t('sa.err.phone'));
    const services = SA_SERVICES.filter((s) => this.fServices().has(s));
    if (!services.length && !this.ownerRole()) return this.formError.set(this.i18n.t('sa.u.services.need'));
    if (this.fRole() === 'super_admin' && !(await this.sure(this.i18n.t('sa.u.super.title'), this.i18n.t('sa.u.super.ask', name), this.i18n.t('sa.u.add'), true))) return;
    const password = firstPassword(name);
    const body: Row = { name, email, phone_number: phone, role: this.fRole(), is_active: true, full_access: this.fFull(), password, password_confirmation: password, service_types: services };
    if (!this.ownerRole() && this.fOwner()) body['business_owner_id'] = this.fOwner();
    this.formError.set('');
    if (await this.act(() => this.api.post('/admin/users', body), this.i18n.t('sa.saved'))) {
      this.mode.set(null);
      this.given.set({ name, email, password });
      await this.load(1);
    }
  }

  private async resetPassword(u: Row): Promise<void> {
    const password = firstPassword(text(u['name']));
    if (!(await this.sure(this.i18n.t('sa.u.reset.title'), this.i18n.t('sa.u.reset.ask', text(u['name']), password), this.i18n.t('sa.u.reset')))) return;
    if (await this.act(() => this.api.post(`/admin/users/${u['id']}/reset-password`, { password, password_confirmation: password }))) this.given.set({ name: text(u['name']), email: text(u['email']), password });
  }

  private async setActive(u: Row, active: boolean): Promise<void> {
    if (!active && !(await this.sure(this.i18n.t('sa.u.off.title'), this.i18n.t('sa.u.off.ask', text(u['name'])), this.i18n.t('sa.u.switch.off'), true))) return;
    if (await this.act(() => this.api.put(`/admin/users/${u['id']}`, { is_active: active }), this.i18n.t(active ? 'sa.u.on.done' : 'sa.u.off.done', text(u['name'])))) await this.load(this.page());
  }

  private async remove(u: Row): Promise<void> {
    if (!(await this.sure(this.i18n.t('sa.u.delete.title'), this.i18n.t('sa.u.delete.ask', text(u['name'])), this.i18n.t('sa.u.delete'), true))) return;
    if (await this.act(() => this.api.del(`/admin/users/${u['id']}`), this.i18n.t('sa.u.delete.done', text(u['name'])))) await this.load(this.page());
  }

  protected async resetAccess(): Promise<void> {
    const u = this.current();
    if (!u) return;
    let state: Row = {};
    if (!(await this.act(async () => (state = await this.api.post(`/admin/users/${u['id']}/access/reset`)), this.i18n.t('sa.acc.reset.done')))) return;
    const mods = (state['modules'] ?? []) as Row[];
    this.modules.set(mods);
    this.accOn.set(new Set(mods.filter((m) => m['on']).map((m) => text(m['key']))));
  }
}

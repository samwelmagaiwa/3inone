import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { AuthService } from '../../core/auth.service';
import { Row } from '../../core/groups/groups-api.service';
import { ModalDialogComponent } from '../../shared/components/modal-dialog/modal-dialog';
import { MenuItem, RowMenuComponent } from '../../shared/components/row-menu/row-menu';
import { GBase } from './g-base';
import { GPreviousDialog } from './previous';
import { GPlaceFields } from './place-fields';

const STATUSES = ['', 'submitted', 'active', 'suspended', 'exited', 'rejected', 'deceased'];
export const G_OFFICES = ['mwenyekiti', 'makamu_mwenyekiti', 'mweka_hazina', 'mweka_hazina_msaidizi', 'katibu', 'katibu_msaidizi', 'mwenyekiti_miradi', 'kamati_miradi'];
/** action => the statuses it starts from (GroupMembers::MOVES). */
const MOVES: Record<string, string[]> = {
  approve: ['submitted'],
  reject: ['submitted'],
  suspend: ['active'],
  reinstate: ['suspended'],
  exit: ['active', 'suspended'],
  deceased: ['active', 'suspended'],
};
const RELATIONSHIPS = ['parent', 'spouse', 'child', 'parent_in_law', 'other'];

/** A member approved as one from before the app, as typed in the approve window ([bad]: the boxes still wrong). */
interface OldMember {
  id: number;
  name: string;
  joined_on: string;
  member_number: string;
  paid: boolean;
  amount: string;
  paid_on: string;
  method: string;
  ref: string;
  bad: string[];
}
const FIELDS = ['full_name', 'phone', 'alt_phone', 'email', 'nida', 'date_of_birth', 'gender', 'region', 'district', 'ward', 'street', 'occupation', 'notes'];

/**
 * The members: find, filter by status, add (an application, or someone who was a member before the app with their old number and the
 * day they joined), change details, approve or move on, give an office, give a sign-in, and see each member's file and money.
 */
@Component({
  selector: 'app-g-members',
  imports: [FormsModule, RouterLink, ModalDialogComponent, RowMenuComponent, GPreviousDialog, GPlaceFields],
  template: `
    <div class="ad ph-page" data-testid="g-members">
      <div class="g-toolbar">
        <div class="ph-chips g-seg">
          @for (s of statuses; track s) {
            <button type="button" class="pill-tab" [class.is-active]="status_() === s" (click)="pickStatus(s)" [attr.data-testid]="'g-mst-' + (s || 'all')">{{ s ? status(s) : i18n.t('g.all') }}</button>
          }
        </div>
        <input class="g-search" [ngModel]="q()" (ngModelChange)="q.set($event)" (keyup.enter)="load(1)" [placeholder]="i18n.t('g.pick.ph')" [attr.aria-label]="i18n.t('g.search')" data-testid="g-m-q" />
        <button type="button" class="btn-outline ph-btn" (click)="load(1)">{{ i18n.t('ad.apply') }}</button>
        @if (can('manage_members')) {
          <button type="button" class="btn-primary ph-btn" (click)="openNew()" data-testid="g-m-new">{{ i18n.t('g.m.add') }}</button>
        }
        <!-- the business owner is often a member (the chairperson): his own file, tied to his account, gives him My account and ME -->
        @if (ctx.isOwner() && !ctx.me()?.['member']) {
          <button type="button" class="btn-outline ph-btn" (click)="openSelf()" [title]="i18n.t('g.m.add.me.hint')" data-testid="g-m-add-me">{{ i18n.t('g.m.add.me') }}</button>
        }
        @if (picking()) {
          <button type="button" class="btn-primary is-success ph-btn" [disabled]="!chosen().size" (click)="openBulk()" data-testid="g-m-bulk">{{ i18n.t('g.m.bulk', chosen().size) }}</button>
        }
        <span class="g-count">{{ i18n.t('g.count', total()) }}</span>
      </div>

      @if (error()) {
        <section class="ph-card"><p>{{ error() }}</p><button type="button" class="btn-outline ph-btn" (click)="load(page())">{{ i18n.t('pl.retry') }}</button></section>
      } @else {
        <div class="table-scroll-container fit-page" data-testid="g-m-list">
          <table class="grid-table g-grid">
            <thead>
              <tr>
                @if (picking()) {
                  <th class="no-col"><input type="checkbox" class="g-perm-box" [checked]="allChosen()" (change)="chooseAll($any($event.target).checked)" [attr.aria-label]="i18n.t('g.m.bulk.all')" data-testid="g-m-pick-all" /></th>
                }
                <th class="no-col">#</th>
                <th>{{ i18n.t('g.name') }}</th>
                <th>{{ i18n.t('g.number') }}</th>
                <th>{{ i18n.t('g.f.phone') }}</th>
                <th>{{ i18n.t('g.office') }}</th>
                <th>{{ i18n.t('g.status') }}</th>
                <th>{{ i18n.t('g.f.joined_on') }}</th>
                <th class="text-right">{{ i18n.t('g.actions') }}</th>
              </tr>
            </thead>
            <tbody>
              @for (m of rows(); track m['id']; let i = $index) {
                <tr [attr.data-testid]="'g-m-' + m['id']">
                  @if (picking()) {
                    <td class="no-col">@if (m['status'] === 'submitted') { <input type="checkbox" class="g-perm-box" [checked]="chosen().has(+m['id'])" (change)="choose(+m['id'], $any($event.target).checked)" [attr.aria-label]="m['full_name']" [attr.data-testid]="'g-m-pick-' + m['id']" /> }</td>
                  }
                  <td class="no-col">{{ rowNo(i, page()) }}</td>
                  <td class="font-bold g-long" [title]="m['full_name']">{{ m['full_name'] }}</td>
                  <td>{{ m['member_number'] || m['application_ref'] || '—' }}</td>
                  <td>{{ m['phone'] }}</td>
                  <td>{{ m['office'] ? office(m['office']) : '—' }}</td>
                  <td><span class="ph-badge" [class]="tone(m['status'])">{{ status(m['status']) }}</span></td>
                  <td>{{ m['joined_on'] ? day(m['joined_on']) : '—' }}</td>
                  <td class="text-right"><app-row-menu [items]="menuFor(m)" [testid]="'g-m-menu-' + m['id']" (picked)="picked($event, m)" /></td>
                </tr>
              } @empty {
                <tr><td [attr.colspan]="picking() ? 9 : 8" class="ph-muted">{{ i18n.t('g.m.empty') }}</td></tr>
              }
            </tbody>
          </table>
        </div>
        <div class="ph-row">
          <button type="button" class="btn-outline ph-btn" [disabled]="page() <= 1" (click)="load(page() - 1)">{{ i18n.t('g.prev') }}</button>
          <span class="ph-muted">{{ i18n.t('g.page', page()) }}</span>
          <button type="button" class="btn-outline ph-btn" [disabled]="!more()" (click)="load(page() + 1)">{{ i18n.t('g.next') }}</button>
        </div>
      }
    </div>

    <!-- a member's file comes first: the windows opened from it (change details, previous data) are drawn above it -->
    <app-modal-dialog [show]="!!file()" [eyebrow]="i18n.t('nav.g.members')" [title]="file()?.['member']?.['full_name'] ?? ''" size="xl" (close)="file.set(null)">
      <div slot="body">
        @if (file(); as fl) {
          @let m = fl['member'];
          <div class="g-file" data-testid="g-m-file">
            <!-- what may be done with this member: one row of buttons -->
            <div class="g-acts" data-testid="g-m-actions">
              @if (can('manage_members')) {
                <button type="button" class="btn-outline ph-btn" (click)="openEdit(m)" data-testid="g-m-edit">{{ i18n.t('g.m.edit') }}</button>
              }
              @if (can('approve_members')) {
                @for (a of movesFor(m['status']); track a) {
                  <button type="button" class="btn-primary ph-btn" [class.is-success]="a === 'approve' || a === 'reinstate'" [class.is-danger]="a !== 'approve' && a !== 'reinstate'"
                    (click)="move(m, a)" [attr.data-testid]="'g-m-move-' + a">{{ i18n.t('g.move.' + a) }}</button>
                }
              }
              @if (can('manage_members') && (m['status'] === 'active' || m['status'] === 'suspended')) {
                <button type="button" class="btn-primary is-info ph-btn" (click)="signIn(m)" data-testid="g-m-signin">{{ m['has_sign_in'] ? i18n.t('g.signin.reset') : i18n.t('g.signin.give') }}</button>
              }
              @if (can('manage_members')) {
                <button type="button" class="btn-outline ph-btn" (click)="addDependant(m)" data-testid="g-m-dep-add">+ {{ i18n.t('g.dependants') }}</button>
              }
            </div>
            @if ((fl['approval_blockers'] ?? []).length) {
              <p class="ph-warn" style="font-size: 13px; margin: 0">{{ i18n.t('g.m.blocked') }} @for (x of fl['approval_blockers']; track $index) { <span class="ph-muted">· {{ x['message'] ?? x }}</span> }</p>
            }
            @if (password(); as pw) {
              <div class="table-scroll-container fit-page" data-testid="g-m-password">
                <table class="grid-table g-grid g-kv">
                  <tbody>
                    <tr><td colspan="2" class="ph-muted">{{ i18n.t('g.signin.once') }}</td></tr>
                    <tr><th>{{ i18n.t('g.signin.login') }}</th><td class="font-bold">{{ pw['login'] }}</td></tr>
                    <tr><th>{{ i18n.t('g.signin.password') }}</th><td class="font-bold ph-accent">{{ pw['temporary_password'] }}</td></tr>
                  </tbody>
                </table>
              </div>
            }

            <!-- the member's details: two label / value pairs to a row -->
            <div class="table-scroll-container fit-page" data-testid="g-m-details">
              <table class="grid-table g-grid g-kv">
                <thead><tr><th colspan="4">{{ i18n.t('g.details') }}</th></tr></thead>
                <tbody>
                  @for (row of factRows(fl); track $index) {
                    <tr>
                      @for (f of row; track $index) {
                        <th>{{ f[0] }}</th><td class="font-bold">@if (f[2]) { <span [class]="f[2]">{{ f[1] }}</span> } @else { {{ f[1] }} }</td>
                      }
                      @if (row.length === 1) { <th></th><td></td> }
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            @if (can('manage_offices') && m['status'] === 'active') {
              <p class="ph-muted" style="margin: 0" data-testid="g-m-roles-where">{{ i18n.t('g.r2.where') }} <a routerLink="/groups/settings" [queryParams]="{ tab: 'rights' }" class="link-btn">{{ i18n.t('g.s.tab.rights') }}</a></p>
            }

            <!-- dependants -->
            @if (depOpen()) {
              <div class="g-acts" data-testid="g-m-dep-row">
                <input class="modal-input" style="flex: 2; min-width: 180px" [(ngModel)]="dep['name']" name="dn" [placeholder]="i18n.t('g.f.full_name')" />
                <select class="modal-input" style="flex: 1; min-width: 120px" [(ngModel)]="dep['relationship']" name="dr">
                  @for (r of relationships; track r) { <option [value]="r">{{ i18n.t('g.rel.' + r) }}</option> }
                </select>
                <input class="modal-input" style="flex: 1; min-width: 130px" [(ngModel)]="dep['phone']" name="dp" [placeholder]="i18n.t('g.f.phone')" />
                <button type="button" class="btn-primary is-success ph-btn" (click)="saveDependant(m)">{{ i18n.t('g.save') }}</button>
              </div>
            }
            <div class="table-scroll-container fit-page" data-testid="g-m-deps">
              <table class="grid-table g-grid">
                <thead>
                  <tr><th class="no-col">#</th><th>{{ i18n.t('g.dependants') }}</th><th>{{ i18n.t('g.rel') }}</th><th>{{ i18n.t('g.f.phone') }}</th><th class="text-right">{{ i18n.t('g.actions') }}</th></tr>
                </thead>
                <tbody>
                  @for (x of fl['dependants'] ?? []; track x['id']) {
                    <tr>
                      <td class="no-col">{{ $index + 1 }}</td>
                      <td class="font-bold">{{ x['name'] }}</td>
                      <td>{{ i18n.t('g.rel.' + x['relationship']) }}</td>
                      <td>{{ x['phone'] || '—' }}</td>
                      <td class="text-right">@if (can('manage_members')) { <button type="button" class="link-btn danger" (click)="removeDependant(m, x)">{{ i18n.t('common.delete') }}</button> } @else { — }</td>
                    </tr>
                  } @empty {
                    <tr><td colspan="5" class="ph-muted">{{ i18n.t('g.none') }}</td></tr>
                  }
                </tbody>
              </table>
            </div>

            <!-- what happened to this membership -->
            <div class="table-scroll-container fit-page" data-testid="g-m-history">
              <table class="grid-table g-grid">
                <thead><tr><th class="no-col">#</th><th>{{ i18n.t('g.history') }}</th><th>{{ i18n.t('g.when') }}</th></tr></thead>
                <tbody>
                  @for (e of (fl['events'] ?? []).slice(0, 12); track $index) {
                    <tr><td class="no-col">{{ $index + 1 }}</td><td class="g-long" [title]="eventText(e)">{{ eventText(e) }}</td><td>{{ when(e['created_at']) }}</td></tr>
                  } @empty {
                    <tr><td colspan="3" class="ph-muted">{{ i18n.t('g.none') }}</td></tr>
                  }
                </tbody>
              </table>
            </div>
          </div>
        }
      </div>
      <div slot="footer" class="flex gap-2">
        <button type="button" class="btn-outline ph-btn" (click)="file.set(null)">{{ i18n.t('common.close') }}</button>
      </div>
    </app-modal-dialog>

    <!-- approve one member, or the ticked applications at once; the business admin can say they were members before the app -->
    <app-modal-dialog [show]="bulkOpen()" [eyebrow]="i18n.t('nav.g.members')" [title]="approveOne() ? i18n.t('g.move.approve') + ': ' + approveOne()!['full_name'] : i18n.t('g.m.bulk', chosen().size)"
      [size]="bulkExisting ? 'xl' : 'md'" (close)="bulkOpen.set(false)">
      <div slot="body" class="ph-page" style="gap: 10px" data-testid="g-m-bulk-dialog">
        <p>{{ approveOne() ? i18n.t('g.move.sure') : i18n.t('g.m.bulk.sure', chosen().size) }}</p>
        @if (ctx.isOwner() && !bulkResult()) {
          <label class="ph-row ph-card" style="cursor: pointer">
            <span><b>{{ i18n.t('g.m.bulk.existing') }}</b><br /><span class="ph-muted">{{ i18n.t('g.m.bulk.existing.hint') }}</span></span>
            <input type="checkbox" class="g-perm-box" [(ngModel)]="bulkExisting" name="bex" data-testid="g-m-bulk-existing" />
          </label>
        }
        @if (bulkExisting && !bulkResult()) {
          @if (old.length > 1) {
            <div class="ph-row"><button type="button" class="btn-outline ph-btn" (click)="copyFirst()" data-testid="g-m-old-copy">{{ i18n.t('g.m.old.copy') }}</button></div>
          }
          <div class="table-scroll-container" data-testid="g-m-old">
            <table class="grid-table g-grid g-old">
              <thead>
                <tr>
                  <th class="no-col">#</th>
                  <th>{{ i18n.t('g.name') }}</th>
                  <th>{{ i18n.t('g.f.joined_on') }} *</th>
                  <th>{{ i18n.t('g.f.member_number') }}</th>
                  <th>{{ i18n.t('g.m.old.paid') }}</th>
                  <th>{{ i18n.t('g.amount') }}</th>
                  <th>{{ i18n.t('g.paid.on') }}</th>
                  <th>{{ i18n.t('g.method.col') }}</th>
                  <th>{{ i18n.t('g.ref') }}</th>
                </tr>
              </thead>
              <tbody>
                @for (o of old; track o.id; let i = $index) {
                  <tr [attr.data-testid]="'g-m-old-' + o.id">
                    <td class="no-col">{{ i + 1 }}</td>
                    <td class="font-bold g-long" [title]="o.name">{{ o.name }}</td>
                    <td><input class="modal-input" type="date" [(ngModel)]="o.joined_on" [name]="'oj' + o.id" [max]="today()" [class.is-bad]="o.bad.includes('joined_on')" [attr.data-testid]="'g-m-old-joined-' + o.id" /></td>
                    <td><input class="modal-input" [(ngModel)]="o.member_number" [name]="'on' + o.id" [placeholder]="i18n.t('g.m.number.auto')" /></td>
                    <td class="text-center"><input type="checkbox" class="g-perm-box" [(ngModel)]="o.paid" [name]="'op' + o.id" [attr.data-testid]="'g-m-old-paid-' + o.id" /></td>
                    <td><input class="modal-input" inputmode="numeric" [(ngModel)]="o.amount" [name]="'oa' + o.id" [disabled]="!o.paid" [class.is-bad]="o.bad.includes('amount')" [attr.data-testid]="'g-m-old-amount-' + o.id" /></td>
                    <td><input class="modal-input" type="date" [(ngModel)]="o.paid_on" [name]="'od' + o.id" [max]="today()" [disabled]="!o.paid" [class.is-bad]="o.bad.includes('paid_on')" [attr.data-testid]="'g-m-old-on-' + o.id" /></td>
                    <td>
                      <select class="modal-input" [(ngModel)]="o.method" [name]="'om' + o.id" [disabled]="!o.paid" [class.is-bad]="o.bad.includes('method')" [attr.data-testid]="'g-m-old-method-' + o.id">
                        <option value="">—</option>
                        @for (m of methods; track m) { <option [value]="m">{{ method(m) }}</option> }
                      </select>
                    </td>
                    <td><input class="modal-input" [(ngModel)]="o.ref" [name]="'or' + o.id" [disabled]="!o.paid || o.method === 'cash'" [class.is-bad]="o.bad.includes('ref')" [attr.data-testid]="'g-m-old-ref-' + o.id" /></td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <p class="ph-muted">{{ i18n.t('g.m.old.note') }}</p>
        }
        @if (bulkResult(); as r) {
          <div class="ph-card" data-testid="g-m-bulk-result">
            <p><b class="ph-good">{{ i18n.t('g.m.bulk.done', r.approved) }}</b></p>
            @for (s of r.skipped; track s.id) { <p class="ph-bad">{{ s.name || ('#' + s.id) }} — {{ s.why }}</p> }
          </div>
        }
      </div>
      <div slot="footer" class="flex gap-2">
        <button type="button" class="btn-outline ph-btn" (click)="bulkOpen.set(false)">{{ i18n.t('common.close') }}</button>
        @if (!bulkResult()) {
          <button type="button" class="btn-primary is-success ph-btn" [disabled]="busy()" (click)="approveOne() ? approveSingle() : approveChosen()" data-testid="g-m-bulk-save">{{ i18n.t('g.move.approve') }}</button>
        }
      </div>
    </app-modal-dialog>

    <!-- add or change a member -->
    <app-g-previous [member]="previousOf()" (closed)="previousOf.set(null)" (changed)="load(page())" />

    <app-modal-dialog [show]="formOpen()" [eyebrow]="i18n.t('nav.g.members')" [title]="editId() ? i18n.t('g.m.edit') : i18n.t('g.m.add')" size="lg" (close)="formOpen.set(false)">
      <div slot="body" class="ph-page" style="gap: 10px; grid-template-columns: repeat(auto-fill, minmax(min(260px, 100%), 1fr))">
        <label class="ph-field" style="grid-column: auto">{{ i18n.t('g.f.full_name') }} *<input class="modal-input" [(ngModel)]="f['full_name']" name="fn" data-testid="g-f-name" /></label>
        <label class="ph-field" style="grid-column: auto">{{ i18n.t('g.f.phone') }} *<input class="modal-input" type="tel" [(ngModel)]="f['phone']" name="fp" placeholder="07XXXXXXXX" data-testid="g-f-phone" /></label>
        <label class="ph-field" style="grid-column: auto">{{ i18n.t('g.f.alt_phone') }}<input class="modal-input" type="tel" [(ngModel)]="f['alt_phone']" name="fap" /></label>
        <label class="ph-field" style="grid-column: auto">{{ i18n.t('g.f.email') }}<input class="modal-input" type="email" [(ngModel)]="f['email']" name="fe" /></label>
        <label class="ph-field" style="grid-column: auto">{{ i18n.t('g.f.nida') }}<input class="modal-input" [(ngModel)]="f['nida']" name="fni" /></label>
        <label class="ph-field" style="grid-column: auto">{{ i18n.t('g.f.date_of_birth') }}<input class="modal-input" type="date" [(ngModel)]="f['date_of_birth']" name="fdob" /></label>
        <label class="ph-field" style="grid-column: auto">{{ i18n.t('g.f.gender') }}
          <select class="modal-input" [(ngModel)]="f['gender']" name="fg"><option value="">—</option><option value="male">{{ i18n.t('g.male') }}</option><option value="female">{{ i18n.t('g.female') }}</option></select></label>
        <label class="ph-field" style="grid-column: auto">{{ i18n.t('g.f.occupation') }}<input class="modal-input" [(ngModel)]="f['occupation']" name="fo" /></label>
        <!-- region, district, ward and street from the Tanzania locations, as on the phone (typed when a place is not in the list) -->
        <!-- made anew each time the form opens, so it starts from this member's own region, district, ward and street -->
        @if (formOpen()) { <app-g-place-fields [target]="f" /> }
        @if (!editId()) {
          <label class="ph-field" style="grid-column: 1 / -1">{{ i18n.t('g.f.notes') }}<textarea class="modal-input" rows="2" [(ngModel)]="f['notes']" name="fnotes"></textarea></label>
          <!-- a member from before the app: the business admin only, with the day they joined and the joining fee paid back then -->
          @if (ctx.isOwner()) {
            <label class="ph-row ph-card" style="grid-column: 1 / -1; cursor: pointer">
              <span><b>{{ i18n.t('g.m.existing') }}</b><br /><span class="ph-muted">{{ i18n.t('g.m.existing.hint') }}</span></span>
              <input type="checkbox" [(ngModel)]="existing" name="fex" data-testid="g-f-existing" />
            </label>
            @if (existing) {
              <label class="ph-field" style="grid-column: auto">{{ i18n.t('g.f.member_number') }}<input class="modal-input" [(ngModel)]="f['member_number']" name="fmn" [placeholder]="i18n.t('g.m.number.auto')" /></label>
              <label class="ph-field" style="grid-column: auto">{{ i18n.t('g.f.joined_on') }} *<input class="modal-input" type="date" [(ngModel)]="f['joined_on']" name="fj" [max]="today()" [class.is-bad]="bad.includes('joined_on')" /></label>
              <label class="ph-row ph-card" style="grid-column: 1 / -1; cursor: pointer">
                <span><b>{{ i18n.t('g.m.old.paid') }}</b><br /><span class="ph-muted">{{ i18n.t('g.m.old.paid.hint') }}</span></span>
                <input type="checkbox" class="g-perm-box" [(ngModel)]="f['joining_paid']" name="fjp" data-testid="g-f-paid" />
              </label>
              @if (f['joining_paid']) {
                <label class="ph-field" style="grid-column: auto">{{ i18n.t('g.amount') }} *<input class="modal-input" inputmode="numeric" [(ngModel)]="f['joining_amount']" name="fja" [class.is-bad]="bad.includes('amount')" data-testid="g-f-paid-amount" /></label>
                <label class="ph-field" style="grid-column: auto">{{ i18n.t('g.paid.on') }} *<input class="modal-input" type="date" [(ngModel)]="f['joining_paid_on']" name="fjd" [max]="today()" [class.is-bad]="bad.includes('paid_on')" data-testid="g-f-paid-on" /></label>
                <label class="ph-field" style="grid-column: auto">{{ i18n.t('g.method.col') }} *
                  <select class="modal-input" [(ngModel)]="f['joining_method']" name="fjm" [class.is-bad]="bad.includes('method')" data-testid="g-f-paid-method">
                    <option value="">—</option>
                    @for (m of methods; track m) { <option [value]="m">{{ method(m) }}</option> }
                  </select></label>
                @if (f['joining_method'] && f['joining_method'] !== 'cash') {
                  <label class="ph-field" style="grid-column: auto">{{ i18n.t('g.ref') }} *<input class="modal-input" [(ngModel)]="f['joining_ref']" name="fjr" [class.is-bad]="bad.includes('ref')" data-testid="g-f-paid-ref" /></label>
                }
              }
            }
          }
        }
      </div>
      <div slot="footer" class="flex gap-2">
        <button type="button" class="btn-outline ph-btn" (click)="formOpen.set(false)">{{ i18n.t('common.cancel') }}</button>
        <button type="button" class="btn-primary is-success ph-btn" [disabled]="busy()" (click)="save()" data-testid="g-f-save">{{ i18n.t('g.save') }}</button>
      </div>
    </app-modal-dialog>

  `,
  styles: [`.g-acts { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
    .g-file { display: grid; gap: 10px; }
    .g-file .g-acts { margin-top: 0; }
    table.g-kv th { width: 18%; text-align: left; font-weight: 600; white-space: nowrap; padding-left: 12px !important; }
    table.g-kv thead th { width: auto; font-weight: 900; }
    table.g-kv td { white-space: normal !important; }
    tr.g-perm-area td { background: rgba(32, 184, 206, 0.22) !important; font-weight: 900; text-transform: uppercase; letter-spacing: 0.06em; font-size: 12px; }
    .g-perm-box { width: 18px; height: 18px; accent-color: #20b8ce; }
    table.g-old td { white-space: nowrap; }
    table.g-old .modal-input { min-width: 120px; padding: 4px 8px; }
    table.g-old .modal-input:disabled { opacity: 0.45; }
    table.g-old .modal-input.is-bad, .modal-input.is-bad { border-color: #e5484d; box-shadow: 0 0 0 1px #e5484d; }`],
})
export class GMembersPage extends GBase implements OnInit {
  protected readonly statuses = STATUSES;
  protected readonly offices = G_OFFICES;
  protected readonly relationships = RELATIONSHIPS;

  protected readonly status_ = signal('');
  /** Applications ticked to approve at once (only while the list shows the ones waiting, for whoever may approve). */
  protected readonly chosen = signal<Set<number>>(new Set());
  protected readonly bulkOpen = signal(false);
  protected bulkExisting = false;
  /** Approving one member (from their file or row) in the same window as the ticked ones. */
  protected readonly approveOne = signal<Row | null>(null);
  /** Each member being approved as one from before the app: the day they joined and the joining fee they paid back then. */
  protected old: OldMember[] = [];
  protected readonly bulkResult = signal<{ approved: number; skipped: { id: number; name: string | null; why: string }[] } | null>(null);
  protected readonly q = signal('');
  protected readonly rows = signal<Row[]>([]);
  protected readonly page = signal(1);
  protected readonly more = signal(false);
  protected readonly total = signal(0);
  protected readonly error = signal('');

  protected readonly formOpen = signal(false);
  protected readonly editId = signal<number | null>(null);
  protected f: Row = {};
  protected existing = false;
  /** The boxes of the add form still wrong (a member from before the app). */
  protected bad: string[] = [];

  protected readonly file = signal<Row | null>(null);
  protected readonly password = signal<Row | null>(null);
  protected readonly depOpen = signal(false);
  /** The member whose data from before the app is being entered (the Previous data window). */
  protected readonly previousOf = signal<Row | null>(null);
  private readonly auth = inject(AuthService);
  /** The form is the owner adding himself: once saved, the file is tied to his own account. */
  private selfAdd = false;
  protected dep: Row = {};

  ngOnInit(): void {
    void this.load(1);
  }

  /** The status chip chosen ('' = every status); status() is the word for a status. */
  protected pickStatus(s: string): void {
    this.status_.set(s);
    this.chosen.set(new Set());
    void this.load(1);
  }

  /** Tick boxes show on the waiting applications (the "Submitted" chip) for whoever may approve. */
  protected picking(): boolean {
    return this.status_() === 'submitted' && this.can('approve_members');
  }

  protected choose(id: number, on: boolean): void {
    const next = new Set(this.chosen());
    if (on) next.add(id);
    else next.delete(id);
    this.chosen.set(next);
  }

  private waiting(): number[] {
    return this.rows().filter((m) => m['status'] === 'submitted').map((m) => Number(m['id']));
  }

  protected allChosen(): boolean {
    const ids = this.waiting();
    return ids.length > 0 && ids.every((id) => this.chosen().has(id));
  }

  protected chooseAll(on: boolean): void {
    this.chosen.set(on ? new Set(this.waiting()) : new Set());
  }

  protected openBulk(): void {
    this.openApprove(null, this.rows().filter((m) => this.chosen().has(Number(m['id']))));
  }

  /** The approve window for [one] member, or for the ticked [list]. */
  private openApprove(one: Row | null, list: Row[]): void {
    this.approveOne.set(one);
    this.bulkExisting = false;
    this.old = (one ? [one] : list).map((m) => ({ id: Number(m['id']), name: String(m['full_name'] ?? ''), joined_on: '', member_number: '', paid: false, amount: '', paid_on: '', method: '', ref: '', bad: [] }));
    this.bulkResult.set(null);
    this.bulkOpen.set(true);
  }

  /** The first row's day joined and old payment (not its number or reference, which are each member's own) given to every row. */
  protected copyFirst(): void {
    const [f, ...rest] = this.old;
    if (!f) return;
    for (const o of rest) Object.assign(o, { joined_on: f.joined_on, paid: f.paid, amount: f.amount, paid_on: f.paid_on, method: f.method });
  }

  /**
   * The details of each old member, checked before they are sent: the day joined; when they paid back then, how much, on which day,
   * how, and the reference of mobile money or a bank. Null (and the wrong boxes marked) when something is missing.
   */
  private oldDetails(): Row[] | null {
    const now = this.today();
    let wrong = false;
    const out = this.old.map((o) => {
      const bad: string[] = [];
      if (!o.joined_on || o.joined_on > now) bad.push('joined_on');
      if (o.paid) {
        if (this.amount(o.amount) <= 0) bad.push('amount');
        if (!o.paid_on || o.paid_on > now) bad.push('paid_on');
        if (!o.method) bad.push('method');
        if (o.method && o.method !== 'cash' && !o.ref.trim()) bad.push('ref');
      }
      o.bad = bad;
      wrong ||= bad.length > 0;
      const row: Row = { id: o.id, joined_on: o.joined_on, joining_paid: o.paid };
      if (o.member_number.trim()) row['member_number'] = o.member_number.trim();
      if (o.paid) {
        Object.assign(row, { joining_amount: this.amount(o.amount), joining_paid_on: o.paid_on, joining_method: o.method });
        if (o.method !== 'cash') row['joining_ref'] = o.ref.trim();
      }
      return row;
    });
    if (wrong) {
      this.stop(this.i18n.t('g.m.old.check'));
      return null;
    }
    return out;
  }

  /** Approve the one member of the window (as one from before the app when ticked). */
  protected async approveSingle(): Promise<void> {
    const m = this.approveOne();
    if (!m) return;
    let body: Row = { action: 'approve' };
    if (this.bulkExisting) {
      const d = this.oldDetails();
      if (!d) return;
      const rest: Row = { ...d[0] };
      delete rest['id'];
      body = { ...body, existing: true, ...rest };
    }
    let fl: Row = {};
    if (await this.act(async () => (fl = await this.api.post(`/members/${m['id']}/status`, body)), this.i18n.t('g.saved'))) {
      this.bulkOpen.set(false);
      this.showFile(fl);
      await this.load(this.page());
    }
  }

  /** Approve every ticked application; the window then says who was approved and who was not, and why. */
  protected async approveChosen(): Promise<void> {
    const body: Row = { ids: [...this.chosen()] };
    if (this.bulkExisting) {
      const d = this.oldDetails();
      if (!d) return;
      Object.assign(body, { existing: true, members: d });
    }
    let out: Row = {};
    const ok = await this.act(async () => (out = await this.api.post('/members/approve', body)));
    if (!ok) return;
    const approved = (out['approved'] as Row[] | undefined) ?? [];
    const skipped = ((out['skipped'] as Row[] | undefined) ?? []).map((s) => ({
      id: Number(s['id']),
      name: (s['name'] as string | null) ?? null,
      why: (s['blockers'] as string[] | undefined)?.length ? this.i18n.t('g.m.bulk.why.unpaid') : this.i18n.t('g.m.bulk.why.' + (s['code'] ?? 'failed')),
    }));
    this.bulkResult.set({ approved: approved.length, skipped });
    this.chosen.set(new Set(skipped.map((s) => s.id)));
    await this.load(this.page());
  }

  async load(page: number): Promise<void> {
    this.error.set('');
    try {
      const p = await this.api.page('/members', 'members', { status: this.status_() || null, q: this.q() || null, page });
      this.rows.set(p.items);
      this.page.set(p.page);
      this.more.set(p.hasMore);
      this.total.set(p.total);
    } catch (e) {
      this.error.set(this.failed(e));
    }
  }

  /** The three-dots menu of a member's row: what this person may do with them now. */
  protected menuFor(m: Row): MenuItem[] {
    const items: MenuItem[] = [{ id: 'open', label: this.i18n.t('g.open'), primary: true, testid: 'g-m-open-' + m['id'] }];
    if (this.can('manage_members')) items.push({ id: 'edit', label: this.i18n.t('g.m.edit') });
    if (this.can('approve_members')) {
      for (const a of this.movesFor(m['status'])) items.push({ id: 'move:' + a, label: this.i18n.t('g.move.' + a), danger: a !== 'approve' && a !== 'reinstate', primary: a === 'approve' || a === 'reinstate' });
    }
    // any leader enters what a member held and owed before the app (never their own: another leader does)
    if (this.isLeader() && m['status'] !== 'submitted' && m['status'] !== 'rejected' && Number(m['id']) !== Number(this.ctx.me()?.['member']?.['id'])) {
      items.push({ id: 'previous', label: this.i18n.t('g.prev.menu'), testid: 'g-m-prev-' + m['id'] });
    }
    if (this.can('manage_members') && (m['status'] === 'active' || m['status'] === 'suspended')) {
      items.push({ id: 'signin', label: m['has_sign_in'] ? this.i18n.t('g.signin.reset') : this.i18n.t('g.signin.give') });
    }
    return items;
  }

  protected async picked(id: string, m: Row): Promise<void> {
    if (id === 'open') return this.open(Number(m['id']));
    if (id === 'previous') return this.previousOf.set(m);
    if (id.startsWith('move:')) return this.move(m, id.slice(5));
    if (id === 'signin') {
      await this.open(Number(m['id']));
      return this.signIn(this.file()?.['member'] ?? m);
    }
    if (id === 'edit') {
      await this.open(Number(m['id']));
      const member = this.file()?.['member'];
      this.file.set(null);
      if (member) this.openEdit(member);
    }
  }

  /** A leader: the owner, or a member holding an office now (with ME on there are no rights, so no leader). */
  protected isLeader(): boolean {
    return !this.ctx.viewingAsMember() && (this.ctx.isOwner() || ((this.ctx.me()?.['rights'] as string[] | undefined) ?? []).length > 0);
  }

  protected place(m: Row): string {
    return ['street', 'ward', 'district', 'region'].map((k) => m[k]).filter((x) => !!x).join(', ');
  }

  protected balances(fl: Row): [string, number][] {
    return Object.entries((fl['balances'] ?? {}) as Record<string, number>).filter(([, v]) => Number(v) !== 0);
  }

  protected movesFor(s: string): string[] {
    return Object.keys(MOVES).filter((a) => MOVES[a].includes(s));
  }

  protected eventText(e: Row): string {
    const what = e['kind'] === 'status' ? `${this.status(e['from_value']) || '—'} → ${this.status(e['to_value'])}` : e['kind'] === 'office' ? `${this.office(e['from_value'])} → ${this.office(e['to_value'])}` : String(e['kind'] ?? '');
    return `${what}${e['reason'] ? ' · ' + e['reason'] : ''}${e['by_name'] ? ' · ' + e['by_name'] : ''}`;
  }

  /** The owner adds himself: his own name and phone, as a member who was already there. */
  protected openSelf(): void {
    const me = this.auth.user();
    this.f = { gender: '', full_name: me?.name ?? '', phone: me?.phone ?? '' };
    // active at once as the one who approves; ticked "from before the app" he gives the day he joined and the fee he paid then
    this.existing = false;
    this.bad = [];
    this.selfAdd = true;
    this.editId.set(null);
    this.formOpen.set(true);
  }

  protected openNew(): void {
    this.selfAdd = false;
    this.f = { gender: '' };
    this.existing = false;
    this.bad = [];
    this.editId.set(null);
    this.formOpen.set(true);
  }

  protected openEdit(m: Row): void {
    this.f = {};
    for (const k of FIELDS) this.f[k] = m[k] ?? '';
    if (this.f['nida'] === '' && m['nida_masked']) delete this.f['nida'];
    this.editId.set(Number(m['id']));
    this.formOpen.set(true);
  }

  protected async save(): Promise<void> {
    const body: Row = {};
    for (const k of FIELDS) {
      const v = typeof this.f[k] === 'string' ? this.f[k].trim() : this.f[k];
      if (v !== undefined && v !== '' && v !== null) body[k] = v;
      else if (this.editId() && k in this.f && k !== 'full_name' && k !== 'phone') body[k] = null;
    }
    const id = this.editId();
    if (!id && this.existing) {
      // the same details as approving one from before the app: the day joined, and the joining fee paid back then (or not)
      const paid = !!this.f['joining_paid'];
      const method = String(this.f['joining_method'] ?? '');
      const bad: string[] = [];
      const now = this.today();
      if (!this.f['joined_on'] || this.f['joined_on'] > now) bad.push('joined_on');
      if (paid) {
        if (this.amount(this.f['joining_amount']) <= 0) bad.push('amount');
        if (!this.f['joining_paid_on'] || this.f['joining_paid_on'] > now) bad.push('paid_on');
        if (!method) bad.push('method');
        if (method && method !== 'cash' && !String(this.f['joining_ref'] ?? '').trim()) bad.push('ref');
      }
      this.bad = bad;
      if (bad.length) return this.stop(this.i18n.t('g.m.old.check'));
      Object.assign(body, { existing: true, joined_on: this.f['joined_on'], joining_paid: paid });
      if (this.f['member_number']?.trim()) body['member_number'] = this.f['member_number'].trim();
      if (paid) {
        Object.assign(body, { joining_amount: this.amount(this.f['joining_amount']), joining_paid_on: this.f['joining_paid_on'], joining_method: method });
        if (method !== 'cash') body['joining_ref'] = String(this.f['joining_ref']).trim();
      }
    }
    let saved: Row = {};
    const ok = await this.act(async () => {
      saved = id ? await this.api.put(`/members/${id}`, body) : await this.api.post('/members', body);
    });
    if (!ok) return;
    // an old member who did not pay to join waits as an application until the fee is paid
    const waits = !id && saved['member']?.['status'] === 'submitted';
    this.done(id ? this.i18n.t('g.saved') : waits ? (this.existing ? this.i18n.t('g.m.added.waits') : this.i18n.t('g.m.added')) : this.existing ? this.i18n.t('g.m.added.existing') : this.can('approve_members') ? this.i18n.t('g.m.added.active') : this.i18n.t('g.m.added'));
    this.formOpen.set(false);
    // The owner's own file: tie it to his account at once (the server sees his own phone), so My account and ME appear.
    const newId = saved['member']?.['id'];
    if (this.selfAdd && !id && newId) {
      this.selfAdd = false;
      if (await this.act(() => this.api.post(`/members/${newId}/sign-in`, {}), this.i18n.t('g.signin.linked'))) await this.ctx.reload();
    }
    await this.load(this.page());
    if (id) this.showFile(saved);
  }

  protected async open(id: number): Promise<void> {
    this.password.set(null);
    this.depOpen.set(false);
    try {
      this.showFile(await this.api.get(`/members/${id}`));
    } catch (e) {
      this.error.set(this.failed(e));
    }
  }

  private showFile(fl: Row): void {
    this.file.set(fl);
  }

  protected async move(m: Row, action: string): Promise<void> {
    const needsReason = action !== 'approve' && action !== 'reinstate';
    const title = `${this.i18n.t('g.move.' + action)}: ${m['full_name']}`;
    if (action === 'approve' && this.ctx.isOwner()) return this.openApprove(m, []);
    let reason: string | null = null;
    if (needsReason) {
      reason = await this.reason(title, this.i18n.t('g.move.why'), this.i18n.t('g.move.' + action));
      if (reason === null) return;
    } else if (!(await this.sure(title, this.i18n.t('g.move.sure'), this.i18n.t('g.move.' + action)))) {
      return;
    }
    let fl: Row = {};
    if (await this.act(async () => (fl = await this.api.post(`/members/${m['id']}/status`, { action, ...(reason ? { reason } : {}) })), this.i18n.t('g.saved'))) {
      this.showFile(fl);
      await this.load(this.page());
    }
  }

  /** The file's facts as [label, value, class] pairs: status, number and money first, then the person; two to a table row. */
  protected factRows(fl: Row): [string, string, string?][][] {
    const m: Row = fl['member'] ?? {};
    const f: [string, string, string?][] = [
      [this.i18n.t('g.status'), this.status(m['status']), 'ph-badge ' + this.tone(m['status'])],
      [this.i18n.t('g.number'), m['member_number'] || m['application_ref'] || '—'],
      ...this.balances(fl).map(([k, v]) => [this.cat(k), this.tsh(v)] as [string, string]),
      // what they owe: contributions called and not paid, and what is left on their loans
      ...(fl['debts'] ? [
        [this.i18n.t('g.c.debts.contrib'), this.tsh(fl['debts']['contributions']), Number(fl['debts']['contributions']) > 0 ? 'ph-bad' : ''] as [string, string, string],
        [this.i18n.t('g.c.debts.loans'), this.tsh(fl['debts']['loans']), Number(fl['debts']['loans']) > 0 ? 'ph-bad' : ''] as [string, string, string],
        [this.i18n.t('g.c.debts.sum'), this.tsh(fl['debts']['total']), Number(fl['debts']['total']) > 0 ? 'ph-bad font-bold' : ''] as [string, string, string],
      ] : []),
      [this.i18n.t('g.f.phone'), m['phone'] || '—'],
    ];
    const add = (label: string, value: unknown, cls?: string) => {
      if (value !== null && value !== undefined && value !== '') f.push([label, String(value), cls]);
    };
    add(this.i18n.t('g.f.alt_phone'), m['alt_phone']);
    add(this.i18n.t('g.f.email'), m['email']);
    add(this.i18n.t('g.f.nida'), m['nida'] || (m['nida_masked'] ? m['nida_masked'] : ''));
    add(this.i18n.t('g.f.date_of_birth'), m['date_of_birth'] ? this.day(m['date_of_birth']) : '');
    add(this.i18n.t('g.f.gender'), m['gender'] ? this.i18n.t('g.' + m['gender']) : '');
    add(this.i18n.t('g.f.occupation'), m['occupation']);
    add(this.i18n.t('g.place'), this.place(m));
    add(this.i18n.t('g.f.joined_on'), m['joined_on'] ? this.day(m['joined_on']) : '');
    add(this.i18n.t('g.referrer'), m['referrer_name']);
    add(this.i18n.t('g.office'), this.office(m['office']));
    add(this.i18n.t('g.signin'), m['has_sign_in'] ? this.i18n.t('g.yes') : this.i18n.t('g.no'), m['has_sign_in'] ? 'ph-good' : '');
    add(this.i18n.t('g.reason'), m['status_reason']);
    const rows: [string, string, string?][][] = [];
    for (let i = 0; i < f.length; i += 2) rows.push(f.slice(i, i + 2));
    return rows;
  }

  protected async signIn(m: Row): Promise<void> {
    const reset = m['has_sign_in'] === true;
    const msg = reset ? this.i18n.t('g.signin.reset.sure') : this.i18n.t('g.signin.give.sure');
    if (!(await this.sure(reset ? this.i18n.t('g.signin.reset') : this.i18n.t('g.signin.give'), msg, this.i18n.t('g.yes')))) return;
    let r: Row = {};
    if (await this.act(async () => (r = await this.api.post(`/members/${m['id']}/sign-in`, reset ? { reset: true } : {})))) {
      // his own file, tied to the account he already has: no password to show, and My account and ME appear
      if (r['linked_owner']) {
        this.done(this.i18n.t('g.signin.linked'));
        await this.ctx.reload();
        const fl = this.file();
        if (fl) this.file.set({ ...fl, member: { ...fl['member'], has_sign_in: true } });
        return;
      }
      this.password.set(r);
      const fl = this.file();
      if (fl) this.file.set({ ...fl, member: { ...fl['member'], has_sign_in: true } });
    }
  }

  /** + Dependants opens the add row and brings the dependants table into view (the file is long), the name box ready to type in. */
  protected addDependant(m: Row): void {
    this.dep = { name: '', relationship: 'child', phone: '' };
    this.depOpen.set(true);
    void m;
    setTimeout(() => {
      const box = document.querySelector('[data-testid="g-m-dep-row"]') as HTMLElement | null;
      box?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      (box?.querySelector('input') as HTMLInputElement | null)?.focus({ preventScroll: true });
    }, 60);
  }

  protected async saveDependant(m: Row): Promise<void> {
    const body: Row = { name: String(this.dep['name'] ?? '').trim(), relationship: this.dep['relationship'] };
    if (String(this.dep['phone'] ?? '').trim()) body['phone'] = String(this.dep['phone']).trim();
    let fl: Row = {};
    if (await this.act(async () => (fl = await this.api.post(`/members/${m['id']}/dependants`, body)), this.i18n.t('g.saved'))) {
      this.depOpen.set(false);
      this.showFile(fl);
    }
  }

  protected async removeDependant(m: Row, x: Row): Promise<void> {
    if (!(await this.sure(this.i18n.t('g.dependants'), `${x['name']}`, this.i18n.t('common.delete'), true))) return;
    let fl: Row = {};
    if (await this.act(async () => (fl = await this.api.del(`/members/${m['id']}/dependants/${x['id']}`)), this.i18n.t('g.saved'))) this.showFile(fl);
  }
}

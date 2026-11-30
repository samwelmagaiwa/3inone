import { Component, OnInit, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { Row } from '../../core/groups/groups-api.service';
import { G_ALL_RIGHTS, G_RIGHT_AREAS } from '../../core/groups/rights';
import { ModalDialogComponent } from '../../shared/components/modal-dialog/modal-dialog';
import { MenuItem, RowMenuComponent } from '../../shared/components/row-menu/row-menu';
import { GBase } from './g-base';
import { MemberPick, PickedMember } from './member-pick';
import { G_OFFICES } from './members';

type Tab = 'values' | 'methods' | 'offices' | 'rights' | 'codes' | 'logo' | 'log';
/** Offices more than one member may hold at a time (the projects committee); every other office has one holder. */
const SHARED_OFFICES = ['kamati_miradi'];
const PAY_CHOICES = ['mpesa', 'mixx', 'airtel_money', 'halopesa', 'bank_transfer', 'cash'];
/** The settings in the order the page shows them. */
const KEYS = [
  'joining_fee', 'share_amount', 'shares_required_for', 'member_prefix', 'payment_instructions',
  'loan_interest_rate', 'loan_interest_method', 'loan_multiplier', 'loan_max_months', 'loan_guarantors', 'loan_repayment', 'loan_repayment_days',
  'sms_reminders', 'sms_show_amounts', 'hire_days_rule',
];

/**
 * The group's settings and records: its values (fees, shares, loan terms, reminders ...; a change starts on a day, never rewrites the
 * past, and needs a reason), the payment methods members pay by, who holds each office, invitation codes, the group's logo (the
 * business admin's), and the activity log of everything done.
 */
@Component({
  selector: 'app-g-settings',
  imports: [RowMenuComponent, FormsModule, RouterLink, ModalDialogComponent, MemberPick],
  template: `
    <div class="ad ph-page" data-testid="g-settings">
      <div class="g-toolbar">
        <div class="ph-chips g-seg">
          @for (t of tabs(); track t) {
            <button type="button" class="pill-tab" [class.is-active]="tab() === t" (click)="go(t)" [attr.data-testid]="'g-s-tab-' + t">{{ i18n.t('g.s.tab.' + t) }}</button>
          }
        </div>
        @if (tab() === 'codes' || tab() === 'log') {
        <input class="g-search" [ngModel]="find()" (ngModelChange)="find.set($event)" [placeholder]="i18n.t('g.find.ph')" [attr.aria-label]="i18n.t('g.search')" />
        <button type="button" class="btn-outline ph-btn" (click)="go(tab())">{{ i18n.t('ad.apply') }}</button>
        }
        @if (tab() === 'codes') { <button type="button" class="btn-primary ph-btn" (click)="newCode()" [title]="i18n.t('g.s.codes.hint')" data-testid="g-s-code-new">{{ i18n.t('g.s.code.new') }}</button> }
        @if (tab() === 'rights') {
          <button type="button" class="btn-primary is-success ph-btn" (click)="openOffice(null)" data-testid="g-r-give">+ {{ i18n.t('g.r2.give') }}</button>
          <span class="g-count">{{ i18n.t('g.count', leaders().length) }}</span>
        }
        @if (tab() === 'codes' || tab() === 'log') {
        <span class="g-count">{{ i18n.t('g.count', shownCount()) }}</span>
        }
      </div>
      @if (error()) { <section class="ph-card"><p>{{ error() }}</p></section> }

      @switch (tab()) {
        @case ('values') {
          @if (s(); as s) {
            <!-- The group's values as a form: a title bar for each part, then a bordered grid, four boxes to a row -->
            <div class="g-form-wrap" data-testid="g-s-values">
              @for (sec of sections; track sec.title; let n = $index) {
                <div class="g-form-bar">{{ i18n.t('g.s.part', n + 1) }}: {{ i18n.t(sec.title) }}</div>
                <div class="g-form">
                  @for (k of sec.keys; track k) {
                    @let spec = s['keys']?.[k];
                    @if (spec) {
                      <label class="g-cell" [class.g-wide]="k === 'payment_instructions'">
                        <span class="g-cell-label">{{ i18n.t('g.set.' + k) }}</span>
                        @if (spec['type'] === 'choice') {
                          <select class="modal-input" [ngModel]="edit[k]" (ngModelChange)="edit[k] = $event" [name]="k" [disabled]="!can('manage_settings')" [attr.data-testid]="'g-set-' + k">
                            @for (c of spec['choices']; track c) { <option [value]="c">{{ c === '' ? '—' : i18n.t('g.setv.' + c) }}</option> }
                          </select>
                        } @else if (k === 'payment_instructions') {
                          <textarea class="modal-input" rows="2" [ngModel]="edit[k]" (ngModelChange)="edit[k] = $event" [name]="k" [disabled]="!can('manage_settings')"></textarea>
                        } @else {
                          <input class="modal-input" [ngModel]="edit[k]" (ngModelChange)="edit[k] = $event" [name]="k" [disabled]="!can('manage_settings')" [attr.data-testid]="'g-set-' + k"
                            [attr.inputmode]="spec['type'] === 'text' ? null : 'decimal'" />
                        }
                        <span class="g-cell-hint">{{ i18n.t('g.set.' + k + '.hint') }}</span>
                      </label>
                    }
                  }
                </div>
              }
              @if (can('manage_settings')) {
                <div class="g-form">
                  <div class="g-form-sub">{{ i18n.t('g.s.save.part') }}</div>
                  <label class="g-cell g-wide"><span class="g-cell-label">{{ i18n.t('g.reason') }} <span class="g-req">*</span></span>
                    <input class="modal-input" [(ngModel)]="reasonText" name="sr" data-testid="g-s-reason" [placeholder]="i18n.t('g.s.reason.ph')" /></label>
                  <label class="g-cell"><span class="g-cell-label">{{ i18n.t('g.s.from') }}</span>
                    <input class="modal-input" type="date" [min]="today()" [(ngModel)]="effective" name="se" /></label>
                  <div class="g-cell g-cell-end">
                    <button type="button" class="btn-primary is-success ph-btn" [disabled]="busy() || !changed().length" (click)="saveValues()" data-testid="g-s-save">{{ i18n.t('g.s.save', changed().length) }}</button>
                  </div>
                </div>
              }
            </div>
            <h3>{{ i18n.t('g.s.history') }}</h3>
    <div class="table-scroll-container fit-page">
              <table class="grid-table g-grid">
                <thead>
                  <tr>
                  <th class="no-col">#</th>
                  <th>{{ i18n.t('g.s.setting') }}</th>
                  <th>{{ i18n.t('g.s.value') }}</th>
                  <th>{{ i18n.t('g.s.from') }}</th>
                  <th>{{ i18n.t('g.reason') }}</th>
                  <th>{{ i18n.t('g.by') }}</th>
                  <th>{{ i18n.t('g.date') }}</th>
                  </tr>
                </thead>
                <tbody>
                  @for (h of s['history'] ?? []; track h['id']) {
                    <tr>
                      <td class="no-col">{{ $index + 1 }}</td>
                      <td class="font-bold">{{ i18n.t('g.set.' + h['key']) }}</td>
                      <!-- a long value (the payment instructions) is cut short: the whole of it shows on hover -->
                      <td class="g-long" style="max-width: 320px" [title]="shown(h['key'], h['value'])">{{ shown(h['key'], h['value']) }}</td>
                      <td>{{ day(h['effective_from']) }}</td>
                      <td class="g-long" [title]="h['reason'] || '—'">{{ h['reason'] || '—' }}</td>
                      <td class="g-long" [title]="h['changed_by_name'] || '—'">{{ h['changed_by_name'] || '—' }}</td>
                      <td>{{ when(h['created_at']) }}</td>
                    </tr>
                  } @empty {
                    <tr><td colspan="7" class="ph-muted">{{ i18n.t('g.none') }}</td></tr>
                  }
                </tbody>
              </table>
            </div>
          } @else { <section class="ph-card"><p class="ph-muted">{{ i18n.t('pl.loading') }}</p></section> }
        }
        @case ('methods') {
          <div class="ph-card ph-joined" data-testid="g-s-methods">
            @if (!methodsConfigured()) { <section class="ph-sec"><p class="ph-warn" style="font-size: 13px">{{ i18n.t('g.s.methods.none') }}</p></section> }
            @for (m of methods_; track $index) {
              <section class="ph-sec">
                <div class="ph-row" style="gap: 6px; flex-wrap: wrap">
                  <select class="modal-input" style="flex: 1" [(ngModel)]="m['method']" [name]="'mm' + $index" [disabled]="!canMethods()">@for (c of payChoices; track c) { <option [value]="c">{{ method(c) }}</option> }</select>
                  @if (m['method'] !== 'cash') {
                    <input class="modal-input" style="flex: 1" [(ngModel)]="m['number']" [name]="'mn' + $index" [placeholder]="m['method'] === 'bank_transfer' ? i18n.t('g.s.account.no') : i18n.t('g.s.number')" [disabled]="!canMethods()" />
                    <input class="modal-input" style="flex: 1" [(ngModel)]="m['account_name']" [name]="'ma' + $index" [placeholder]="i18n.t('g.s.account.name')" [disabled]="!canMethods()" />
                  }
                  @if (m['method'] === 'bank_transfer') { <input class="modal-input" style="flex: 1" [(ngModel)]="m['bank_name']" [name]="'mb' + $index" [placeholder]="i18n.t('g.s.bank')" [disabled]="!canMethods()" /> }
                  @if (canMethods()) { <button type="button" class="link-btn danger" (click)="methods_.splice($index, 1)">{{ i18n.t('g.remove') }}</button> }
                </div>
              </section>
            }
          </div>
          @if (canMethods()) {
            <div class="ph-card ph-row" style="flex-wrap: wrap; align-items: end">
              <button type="button" class="btn-outline ph-btn" (click)="methods_.push({ method: 'mpesa', number: '', account_name: '' })" [disabled]="methods_.length >= 6">{{ i18n.t('g.add') }}</button>
              <label class="ph-field" style="flex: 1; min-width: 220px">{{ i18n.t('g.reason') }} *<input class="modal-input" [(ngModel)]="methodsReason" name="mr" /></label>
              <button type="button" class="btn-primary is-success ph-btn" [disabled]="busy()" (click)="saveMethods()" data-testid="g-s-methods-save">{{ i18n.t('g.save') }}</button>
            </div>
          }
        }
        @case ('offices') {
          <div class="table-scroll-container fit-page" data-testid="g-s-offices">
            <table class="grid-table g-grid">
              <thead>
                <tr>
                <th class="no-col">#</th>
                <th>{{ i18n.t('g.office') }}</th>
                <th>{{ i18n.t('g.s.holders') }}</th>
                </tr>
              </thead>
              <tbody>
                @for (o of offices; track o) {
                  <tr>
                    <td class="no-col">{{ $index + 1 }}</td>
                    <td class="font-bold">{{ office(o) }}</td>
                    <td>{{ holders(o) || '—' }}</td>
                  </tr>
                } @empty {
                  <tr><td colspan="3" class="ph-muted">{{ i18n.t('g.none') }}</td></tr>
                }
              </tbody>
            </table>
          </div>
          @if (can('manage_offices')) { <p class="ph-muted">{{ i18n.t('g.s.offices.how') }} <button type="button" class="link-btn" (click)="go('rights')">{{ i18n.t('g.s.tab.rights') }}</button></p> }
        }
        @case ('rights') {
          <!-- Who leads and with which permissions: one row per leader, the changes behind the three dots -->
          <div class="table-scroll-container fit-page" data-testid="g-s-rights">
            <table class="grid-table g-grid">
              <thead>
                <tr>
                  <th class="no-col">#</th>
                  <th>{{ i18n.t('g.member') }}</th>
                  <th>{{ i18n.t('g.number') }}</th>
                  <th>{{ i18n.t('g.office') }}</th>
                  <th class="text-right">{{ i18n.t('g.r2.count') }}</th>
                  <th>{{ i18n.t('g.r2.added') }}</th>
                  <th>{{ i18n.t('g.r2.taken') }}</th>
                  <th class="text-right">{{ i18n.t('g.actions') }}</th>
                </tr>
              </thead>
              <tbody>
                @for (m of leaders(); track m['id']) {
                  <tr [attr.data-testid]="'g-r-row-' + m['id']">
                    <td class="no-col">{{ $index + 1 }}</td>
                    <td class="font-bold g-long" [title]="m['full_name']">{{ m['full_name'] }}</td>
                    <td>{{ m['member_number'] || '—' }}</td>
                    <td>{{ office(m['office']) }}</td>
                    <td class="text-right">{{ (m['rights'] ?? []).length }} / {{ allRights.length }}</td>
                    <td class="g-long" [title]="rightNames(m['extra_rights'])">{{ (m['extra_rights'] ?? []).length || '—' }}</td>
                    <td class="g-long" [title]="rightNames(m['removed_rights'])">{{ (m['removed_rights'] ?? []).length || '—' }}</td>
                    <td class="text-right"><app-row-menu [items]="leaderMenu(m)" [testid]="'g-r-menu-' + m['id']" (picked)="leaderPicked($event, m)" /></td>
                  </tr>
                } @empty {
                  <tr><td colspan="8" class="ph-muted">{{ i18n.t('g.r2.none') }}</td></tr>
                }
              </tbody>
            </table>
          </div>
          <p class="ph-muted">{{ i18n.t('g.r2.hint') }}</p>
        }
        @case ('codes') {
          <div class="table-scroll-container fit-page" data-testid="g-s-codes">
            <table class="grid-table g-grid">
              <thead>
                <tr>
                <th class="no-col">#</th>
                <th>{{ i18n.t('g.s.code') }}</th>
                <th class="text-right">{{ i18n.t('g.s.used') }}</th>
                <th>{{ i18n.t('g.status') }}</th>
                <th class="text-right">{{ i18n.t('g.actions') }}</th>
                </tr>
              </thead>
              <tbody>
                @for (c of filtered(codes(), codeKeys); track c['id']) {
                  <tr>
                    <td class="no-col">{{ $index + 1 }}</td>
                    <td><b style="letter-spacing: 0.12em">{{ c['code'] }}</b></td>
                    <td class="text-right">{{ n(c['used']) }}</td>
                    <td><span class="ph-badge" [class]="c['active'] ? 'ph-good' : 'ph-bad'">{{ c['active'] ? i18n.t('g.running') : i18n.t('g.stopped') }}</span></td>
                    <td class="text-right"><app-row-menu [items]="orNone((c['active'] ? [{ id: 'stop', label: i18n.t('g.s.code.stop'), danger: true }] : []))" [testid]="'g-s-code-menu-' + c['id']" (picked)="stopCode(c)" /></td>
                  </tr>
                } @empty {
                  <tr><td colspan="5" class="ph-muted">{{ i18n.t('g.none') }}</td></tr>
                }
              </tbody>
            </table>
          </div>
        }
        @case ('logo') {
          <div class="ph-card" data-testid="g-s-logo">
            <div class="ph-row" style="justify-content: flex-start; gap: 16px; flex-wrap: wrap">
              <div class="g-logo">@if (ctx.logoUrl(); as url) { <img [src]="url" alt="" /> } @else { <span>{{ (ctx.groupName() || 'G').slice(0, 1) }}</span> }</div>
              <div>
                <p><b>{{ ctx.groupName() }}</b></p>
                <p class="ph-muted">{{ i18n.t('g.s.logo.hint') }}</p>
                <div class="g-acts">
                  <label class="btn-primary ph-btn" style="cursor: pointer">{{ i18n.t('g.s.logo.pick') }}<input type="file" accept="image/png,image/jpeg,image/webp" hidden (change)="upload($event)" data-testid="g-s-logo-file" /></label>
                  <button type="button" class="btn-outline is-danger ph-btn" (click)="removeLogo()">{{ i18n.t('g.s.logo.remove') }}</button>
                </div>
              </div>
            </div>
          </div>
        }
        @case ('log') {
          <div class="table-scroll-container fit-page" data-testid="g-s-log">
            <table class="grid-table g-grid">
              <thead>
                <tr>
                <th class="no-col">#</th>
                <th>{{ i18n.t('g.date') }}</th>
                <th>{{ i18n.t('g.s.what') }}</th>
                <th>{{ i18n.t('g.by') }}</th>
                </tr>
              </thead>
              <tbody>
                @for (e of filtered(log(), logKeys); track e['id']) {
                  <tr>
                    <td class="no-col">{{ $index + 1 }}</td>
                    <td>{{ when(e['created_at']) }}</td>
                    <td class="g-long" [title]="e['summary'] || e['action']">{{ e['summary'] || e['action'] }}</td>
                    <td class="g-long" [title]="e['by_name'] || '—'">{{ e['by_name'] || '—' }}</td>
                  </tr>
                } @empty {
                  <tr><td colspan="4" class="ph-muted">{{ i18n.t('g.none') }}</td></tr>
                }
              </tbody>
            </table>
          </div>
          @if (logMore()) { <button type="button" class="btn-outline ph-btn" (click)="loadLog(true)">{{ i18n.t('g.more') }}</button> }
        }
      }
    </div>

    <!-- give or change an office -->
    <app-modal-dialog [show]="officeOpen()" [eyebrow]="i18n.t('g.s.tab.rights')" [title]="officeFor() ? i18n.t('g.r2.change') : i18n.t('g.r2.give')" size="md" (close)="officeOpen.set(false)">
      <div slot="body" class="ph-page" style="gap: 10px" data-testid="g-r-office-dialog">
        @if (officeFor(); as m) {
          <p><b>{{ m['full_name'] }}</b> · {{ office(m['office']) }}</p>
        } @else {
          <app-g-member-pick [label]="i18n.t('g.member')" [value]="officeMember()" (picked$)="officeMember.set($event)" />
        }
        <label class="ph-field">{{ i18n.t('g.office') }} *
          <select class="modal-input" [(ngModel)]="officeTo" name="off" data-testid="g-r-office-to">
            <option value="">—</option>
            @for (o of offices; track o) { <option [value]="o">{{ office(o) }}</option> }
          </select></label>
        @if (officeTo && officeMember(); as who) {
          @if (holderOf(officeTo, who.id); as h) { <p class="ph-muted" data-testid="g-r-handover">{{ i18n.t('g.r2.handover', h['full_name'], office(officeTo)) }}</p> }
        }
      </div>
      <div slot="footer" class="flex gap-2">
        <button type="button" class="btn-outline ph-btn" (click)="officeOpen.set(false)">{{ i18n.t('common.cancel') }}</button>
        <button type="button" class="btn-primary is-success ph-btn" [disabled]="busy()" (click)="saveOffice()" data-testid="g-r-office-save">{{ i18n.t('g.save') }}</button>
      </div>
    </app-modal-dialog>

    <!-- one leader's permissions: the office's, plus what is added, less what is taken -->
    <app-modal-dialog [show]="!!rightsFor()" [eyebrow]="rightsFor() ? rightsFor()!['full_name'] + ' · ' + office(rightsFor()!['office']) : ''" [title]="i18n.t('g.perm.title')" size="lg" (close)="rightsFor.set(null)">
      <div slot="body" data-testid="g-r-rights-dialog">
        <p class="ph-muted" style="margin: 0 0 8px">{{ i18n.t('g.perm.hint') }} · {{ i18n.t('g.perm.count', rightsChoice().size) }}</p>
        <div class="table-scroll-container fit-page">
          <table class="grid-table g-grid">
            <thead><tr><th class="no-col">#</th><th>{{ i18n.t('g.perm.col.right') }}</th><th>{{ i18n.t('g.perm.col.office') }}</th><th>{{ i18n.t('g.perm.col.on') }}</th></tr></thead>
            <tbody>
              @for (a of areas; track a.area) {
                <tr class="g-perm-area"><td colspan="4">{{ i18n.t('g.perm.g.' + a.area) }}</td></tr>
                @for (r of a.rights; track r) {
                  @let fromRole = officeRights(rightsFor()).includes(r);
                  @let on = rightsChoice().has(r);
                  <tr>
                    <td class="no-col">{{ $index + 1 }}</td>
                    <td>{{ i18n.t('g.perm.' + r) }}
                      @if (on && !fromRole) { <span class="ph-badge ph-good">{{ i18n.t('g.perm.added') }}</span> }
                      @if (!on && fromRole) { <span class="ph-badge ph-bad">{{ i18n.t('g.perm.taken') }}</span> }
                    </td>
                    <td>{{ fromRole ? i18n.t('g.yes') : '—' }}</td>
                    <td><input type="checkbox" class="g-perm-box" [checked]="on" [disabled]="!on && !ctx.can(r)" [title]="!on && !ctx.can(r) ? i18n.t('g.perm.not.held') : ''"
                      (change)="toggleRight(r, $any($event.target).checked)" [attr.data-testid]="'g-r-perm-' + r" /></td>
                  </tr>
                }
              }
            </tbody>
          </table>
        </div>
      </div>
      <div slot="footer" class="flex gap-2">
        <button type="button" class="btn-outline ph-btn" (click)="rightsFor.set(null)">{{ i18n.t('common.cancel') }}</button>
        <button type="button" class="btn-outline ph-btn" [disabled]="busy()" (click)="resetRights()" data-testid="g-r-reset">{{ i18n.t('g.perm.reset') }}</button>
        <button type="button" class="btn-primary is-success ph-btn" [disabled]="busy() || (!rightsChange().added.length && !rightsChange().taken.length)" (click)="saveRights()" data-testid="g-r-save">{{ i18n.t('g.perm.save') }}</button>
      </div>
    </app-modal-dialog>
  `,
  styles: [
    `
      .g-acts { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
      .g-form-wrap { display: grid; gap: 0; margin-bottom: 14px; }
      .g-form-bar { margin-top: 14px; padding: 12px 18px; border-radius: 10px 10px 0 0; background: #13405a; color: #fff; font-weight: 900; letter-spacing: 0.04em; text-transform: uppercase; font-size: 13px; }
      .g-form-wrap > .g-form-bar:first-child { margin-top: 0; }
      .g-form { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); border-left: 1px solid rgba(255, 255, 255, 0.16); border-top: 1px solid rgba(255, 255, 255, 0.16); }
      .g-cell { display: flex; flex-direction: column; gap: 6px; padding: 10px 12px; border-right: 1px solid rgba(255, 255, 255, 0.16); border-bottom: 1px solid rgba(255, 255, 255, 0.16); min-width: 0; }
      .g-cell.g-wide { grid-column: span 2; }
      .g-cell-end { justify-content: flex-end; }
      .g-cell-label { font-size: 13px; font-weight: 800; }
      .g-cell-hint { font-size: 11.5px; opacity: 0.65; line-height: 1.3; }
      .g-req { color: #f87171; }
      .g-cell .modal-input { height: 38px; padding: 6px 10px; font-size: 14px; }
      .g-cell textarea.modal-input { height: auto; min-height: 38px; }
      .g-form-sub { grid-column: 1 / -1; padding: 10px 12px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.04em; font-size: 12.5px; background: rgba(255, 255, 255, 0.08); border-right: 1px solid rgba(255, 255, 255, 0.16); border-bottom: 1px solid rgba(255, 255, 255, 0.16); }
      :host-context(.shell-wrap:not(.theme-phone)) .g-form-bar { background: #1a3a5c; }
      :host-context(.shell-wrap:not(.theme-phone)) .g-form, :host-context(.shell-wrap:not(.theme-phone)) .g-cell, :host-context(.shell-wrap:not(.theme-phone)) .g-form-sub { border-color: #dbe2ef; }
      :host-context(.shell-wrap:not(.theme-phone)) .g-form-sub { background: #eef1f6; color: #475569; }
      @media (max-width: 1100px) { .g-form { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      @media (max-width: 640px) { .g-form { grid-template-columns: minmax(0, 1fr); } .g-cell.g-wide { grid-column: auto; } }
      .g-logo { width: 96px; height: 96px; border-radius: 50%; overflow: hidden; display: grid; place-items: center; background: #fff; color: #0d6f8f; font-size: 40px; font-weight: 900; border: 2px solid rgba(255, 255, 255, 0.3); }
      .g-logo img { width: 100%; height: 100%; object-fit: cover; }
    `,
  ],
})
export class GSettingsPage extends GBase implements OnInit {
  protected readonly areas = G_RIGHT_AREAS;
  protected readonly allRights = G_ALL_RIGHTS;
  /** The office window: whose office (null = choose a member) and the office chosen. */
  protected readonly officeFor = signal<Row | null>(null);
  protected readonly officeOpen = signal(false);
  protected readonly officeMember = signal<PickedMember | null>(null);
  protected officeTo = '';
  /** The permissions window: the leader and the permissions ticked. */
  protected readonly rightsFor = signal<Row | null>(null);
  protected readonly rightsChoice = signal<Set<string>>(new Set());
  protected readonly keys = KEYS;
  /** The values in parts, each under its own title bar (every key of KEYS once). */
  protected readonly sections: { title: string; keys: string[] }[] = [
    { title: 'g.s.part.members', keys: ['joining_fee', 'share_amount', 'shares_required_for', 'member_prefix', 'payment_instructions'] },
    { title: 'g.s.part.loans', keys: ['loan_interest_rate', 'loan_interest_method', 'loan_multiplier', 'loan_max_months', 'loan_guarantors', 'loan_repayment', 'loan_repayment_days'] },
    { title: 'g.s.part.texts', keys: ['sms_reminders', 'sms_show_amounts', 'hire_days_rule'] },
  ];
  protected readonly offices = G_OFFICES;
  protected readonly payChoices = PAY_CHOICES;
  protected readonly tab = signal<Tab>('values');
  protected readonly error = signal('');

  protected readonly s = signal<Row | null>(null);
  protected edit: Row = {};
  protected reasonText = '';
  protected effective = '';

  protected methods_: Row[] = [];
  protected readonly methodsConfigured = signal(true);
  protected readonly canMethods = signal(false);
  protected methodsReason = '';
  protected readonly leaders = signal<Row[]>([]);
  protected readonly codes = signal<Row[]>([]);
  protected readonly log = signal<Row[]>([]);
  protected readonly logMore = signal(false);

  /** The tabs this person may open. */
  protected readonly tabs = computed<Tab[]>(() => {
    const t: Tab[] = ['values', 'methods'];
    if (this.can('view_members')) t.push('offices');
    if (this.can('manage_offices')) t.push('rights');
    if (this.can('manage_members')) t.push('codes');
    if (this.ctx.isOwner()) t.push('logo');
    if (this.can('view_audit')) t.push('log');
    return t;
  });

  /** The settings changed in the form, not yet saved (read each time the page draws: the form's fields are plain values). */
  protected changed(): string[] {
    const now = this.s()?.['settings'] ?? {};
    return KEYS.filter((k) => this.edit[k] !== undefined && String(this.edit[k] ?? '') !== String(now[k] ?? ''));
  }

  protected readonly codeKeys = ['code'];
  protected readonly logKeys = ['summary', 'action', 'by_name'];

  protected shownCount(): number {
    return this.tab() === 'codes' ? this.filtered(this.codes(), this.codeKeys).length : this.filtered(this.log(), this.logKeys).length;
  }

  ngOnInit(): void {
    const asked = new URLSearchParams(window.location.search).get('tab') as Tab | null;
    void this.go(asked && this.tabs().includes(asked) ? asked : 'values');
  }

  protected async go(t: Tab): Promise<void> {
    this.tab.set(t);
    this.error.set('');
    try {
      switch (t) {
        case 'values': return await this.loadValues();
        case 'methods': {
          const d = await this.api.get('/payment-methods');
          this.methods_ = ((d['methods'] as Row[]) ?? []).map((m) => ({ ...m }));
          this.methodsConfigured.set(d['configured'] === true);
          this.canMethods.set(d['can_manage'] === true);
          return;
        }
        case 'offices':
        case 'rights':
          return await this.loadLeaders();
        case 'codes': return this.codes.set(((await this.api.get('/invitations'))['group'] as Row[]) ?? []);
        case 'log': return await this.loadLog(false);
        default: return;
      }
    } catch (e) {
      this.error.set(this.failed(e));
    }
  }

  private async loadValues(): Promise<void> {
    const d = await this.api.get('/settings');
    this.s.set(d);
    this.edit = { ...(d['settings'] ?? {}) };
    this.reasonText = '';
    this.effective = this.today();
  }

  /** A setting's value as people read it (a choice by its name). */
  protected shown(key: string, value: string): string {
    const spec = this.s()?.['keys']?.[key];
    if (spec?.['type'] === 'choice') return value === '' ? '—' : this.i18n.t('g.setv.' + value);
    if (spec?.['type'] === 'money') return this.tsh(Number(value) || 0);
    return value;
  }

  protected async saveValues(): Promise<void> {
    const keys = this.changed();
    if (!keys.length) return;
    if (this.reasonText.trim().length < 3) return this.stop(this.i18n.t('g.need.reason'));
    const values: Row = {};
    for (const k of keys) values[k] = this.edit[k];
    const list = keys.map((k) => `${this.i18n.t('g.set.' + k)}: ${this.shown(k, String(this.edit[k] ?? ''))}`).join('\n');
    if (!(await this.sure(this.i18n.t('g.s.save', keys.length), list, this.i18n.t('g.save')))) return;
    if (await this.act(() => this.api.put('/settings', { values, reason: this.reasonText.trim(), ...(this.effective && this.effective !== this.today() ? { effective_from: this.effective } : {}) }), this.i18n.t('g.saved'))) {
      await this.loadValues();
      await this.ctx.reload();
    }
  }

  /** Every active member who holds an office, in the order of the offices. */
  private async loadLeaders(): Promise<void> {
    const all: Row[] = [];
    for (let page = 1; page <= 40; page++) {
      const p = await this.api.page('/members', 'members', { status: 'active', office: 'any', page });
      all.push(...p.items.filter((m) => !!m['office']));
      if (!p.hasMore) break;
    }
    all.sort((a, b) => G_OFFICES.indexOf(a['office']) - G_OFFICES.indexOf(b['office']) || String(a['full_name']).localeCompare(String(b['full_name'])));
    this.leaders.set(all);
  }

  /** A list of permissions in words (for a tooltip). */
  protected rightNames(list: string[] | null | undefined): string {
    return (list ?? []).map((r) => this.i18n.t('g.perm.' + r)).join(', ');
  }

  /** Nobody changes their own office or permissions (the business owner may). */
  private isMe(m: Row): boolean {
    return !this.ctx.isOwner() && Number(m['id']) === Number(this.ctx.me()?.['member']?.['id'] ?? 0);
  }

  protected leaderMenu(m: Row): MenuItem[] {
    if (this.isMe(m)) return [{ id: 'none', label: this.i18n.t('g.r2.own'), disabled: true }];
    return [
      { id: 'rights', label: this.i18n.t('g.perm.title'), primary: true, testid: 'g-r-rights-' + m['id'] },
      { id: 'office', label: this.i18n.t('g.r2.change'), testid: 'g-r-office-' + m['id'] },
      { id: 'remove', label: this.i18n.t('g.r2.remove'), danger: true, testid: 'g-r-remove-' + m['id'] },
    ];
  }

  protected leaderPicked(id: string, m: Row): void {
    if (id === 'rights') this.openRights(m);
    if (id === 'office') this.openOffice(m);
    if (id === 'remove') void this.removeOffice(m);
  }

  // ---- giving or changing an office
  protected openOffice(m: Row | null): void {
    this.officeFor.set(m);
    this.officeMember.set(m ? { id: Number(m['id']), name: String(m['full_name']), number: String(m['member_number'] ?? '') } : null);
    this.officeTo = m ? String(m['office'] ?? '') : '';
    this.officeOpen.set(true);
  }

  /** Who holds [office] now, other than [memberId] (an office with one holder hands over to the new one). */
  protected holderOf(office: string, memberId: number): Row | null {
    if (SHARED_OFFICES.includes(office)) return null;
    return this.leaders().find((l) => l['office'] === office && Number(l['id']) !== memberId) ?? null;
  }

  protected async saveOffice(): Promise<void> {
    const who = this.officeMember();
    if (!who) return this.stop(this.i18n.t('g.need.member'));
    if (!this.officeTo) return this.stop(this.i18n.t('g.r2.need.office'));
    if (!this.ctx.isOwner() && who.id === Number(this.ctx.me()?.['member']?.['id'] ?? 0)) return this.stop(this.i18n.t('g.r2.own'));
    const holder = this.holderOf(this.officeTo, who.id);
    const before = this.officeFor()?.['office'] ? this.office(this.officeFor()?.['office']) : this.i18n.t('g.office.none');
    const msg = `${who.name}: ${before} → ${this.office(this.officeTo)}` + (holder ? `\n${this.i18n.t('g.r2.handover', holder['full_name'], this.office(this.officeTo))}` : '');
    if (!(await this.sure(this.i18n.t('g.r2.give'), msg, this.i18n.t('g.yes')))) return;
    if (await this.act(() => this.api.put(`/members/${who.id}/office`, { office: this.officeTo, replace: true }), this.i18n.t('g.saved'))) {
      this.officeOpen.set(false);
      await this.loadLeaders();
      await this.ctx.reload();
    }
  }

  protected async removeOffice(m: Row): Promise<void> {
    if (!(await this.sure(this.i18n.t('g.r2.remove'), this.i18n.t('g.r2.remove.sure', m['full_name'], this.office(m['office'])), this.i18n.t('g.r2.remove'), true))) return;
    if (await this.act(() => this.api.put(`/members/${m['id']}/office`, { office: null }), this.i18n.t('g.saved'))) {
      await this.loadLeaders();
      await this.ctx.reload();
    }
  }

  // ---- one leader's permissions
  protected openRights(m: Row): void {
    this.rightsChoice.set(new Set((m['rights'] as string[] | undefined) ?? []));
    this.rightsFor.set(m);
  }

  protected officeRights(m: Row | null): string[] {
    return (m?.['office_rights'] as string[] | undefined) ?? [];
  }

  protected toggleRight(r: string, on: boolean): void {
    const next = new Set(this.rightsChoice());
    if (on) next.add(r);
    else next.delete(r);
    this.rightsChoice.set(next);
  }

  protected resetRights(): void {
    this.rightsChoice.set(new Set(this.officeRights(this.rightsFor())));
  }

  /** What the ticks change: permissions added and taken, against what the leader holds now. */
  protected rightsChange(): { added: string[]; taken: string[] } {
    const now = new Set((this.rightsFor()?.['rights'] as string[] | undefined) ?? []);
    const chosen = this.rightsChoice();
    return { added: [...chosen].filter((r) => !now.has(r)), taken: [...now].filter((r) => !chosen.has(r)) };
  }

  protected async saveRights(): Promise<void> {
    const m = this.rightsFor();
    if (!m) return;
    const { added, taken } = this.rightsChange();
    if (!added.length && !taken.length) return;
    const msg = [
      m['full_name'] + ' · ' + this.office(m['office']),
      added.length ? `${this.i18n.t('g.perm.added')}: ${this.rightNames(added)}` : '',
      taken.length ? `${this.i18n.t('g.perm.taken')}: ${this.rightNames(taken)}` : '',
    ].filter(Boolean).join('\n');
    if (!(await this.sure(this.i18n.t('g.perm.save'), msg, this.i18n.t('g.yes')))) return;
    if (await this.act(() => this.api.put(`/members/${m['id']}/rights`, { rights: [...this.rightsChoice()] }), this.i18n.t('g.perm.saved'))) {
      this.rightsFor.set(null);
      await this.loadLeaders();
      await this.ctx.reload();
    }
  }

  protected holders(o: string): string {
    return this.leaders().filter((m) => m['office'] === o).map((m) => m['full_name']).join(', ');
  }

  protected async saveMethods(): Promise<void> {
    if (!this.methods_.length) return this.stop(this.i18n.t('g.need.method'));
    if (this.methodsReason.trim().length < 3) return this.stop(this.i18n.t('g.need.reason'));
    const methods = this.methods_.map((m) => {
      const out: Row = { method: m['method'] };
      if (m['method'] !== 'cash') {
        if (String(m['number'] ?? '').trim()) out['number'] = String(m['number']).trim();
        if (String(m['account_name'] ?? '').trim()) out['account_name'] = String(m['account_name']).trim();
      }
      if (m['method'] === 'bank_transfer' && String(m['bank_name'] ?? '').trim()) out['bank_name'] = String(m['bank_name']).trim();
      return out;
    });
    if (await this.act(() => this.api.put('/payment-methods', { methods, reason: this.methodsReason.trim() }), this.i18n.t('g.saved'))) {
      this.methodsReason = '';
      await this.go('methods');
    }
  }

  protected async newCode(): Promise<void> {
    if (await this.act(() => this.api.post('/invitations'), this.i18n.t('g.saved'))) await this.go('codes');
  }

  protected async stopCode(c: Row): Promise<void> {
    if (!(await this.sure(this.i18n.t('g.s.code.stop'), c['code'], this.i18n.t('g.s.code.stop'), true))) return;
    if (await this.act(() => this.api.post(`/invitations/${c['id']}/stop`), this.i18n.t('g.saved'))) await this.go('codes');
  }

  protected async upload(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) return this.stop(this.i18n.t('g.s.logo.big'));
    if (await this.act(() => this.api.uploadLogo(file), this.i18n.t('g.s.logo.saved'))) await this.ctx.reload();
  }

  protected async removeLogo(): Promise<void> {
    if (!(await this.sure(this.i18n.t('g.s.logo.remove'), this.i18n.t('g.s.logo.remove.sure'), this.i18n.t('g.s.logo.remove'), true))) return;
    if (await this.act(() => this.api.removeLogo(), this.i18n.t('g.saved'))) await this.ctx.reload();
  }

  async loadLog(more: boolean): Promise<void> {
    const before = more ? this.log()[this.log().length - 1]?.['id'] : null;
    const entries = ((await this.api.get('/audit', { before })) ['entries'] as Row[]) ?? [];
    this.log.set(more ? [...this.log(), ...entries] : entries);
    this.logMore.set(entries.length >= 50);
  }
}

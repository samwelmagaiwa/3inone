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

type Tab = 'values' | 'offices' | 'rights' | 'years' | 'codes' | 'logo' | 'log';
/** Offices more than one member may hold at a time (the projects committee); every other office has one holder. */
const SHARED_OFFICES = ['kamati_miradi'];
/** The ways a group can take money, in the order they are offered (M-Koba: M-Pesa's account for savings groups). */
const PAY_CHOICES = ['mpesa', 'mkoba', 'mixx', 'airtel_money', 'halopesa', 'bank_transfer', 'cash'];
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
                  @if (n === 0) {
                    <!-- the payment methods the group takes: only those ticked are offered wherever money is recorded -->
                    <div class="g-cell g-wide" data-testid="g-s-methods">
                      <span class="g-cell-label">{{ i18n.t('g.s.tab.methods') }} <span class="g-req">*</span></span>
                      <table class="grid-table g-grid g-pm">
                        <tbody>
                          @for (c of payChoices; track c) {
                            @let r = pm[c];
                            <tr [attr.data-testid]="'g-pm-' + c">
                              <td class="no-col"><input type="checkbox" class="g-pm-box" [(ngModel)]="r.on" [name]="'pmo' + c" [disabled]="!canMethods()" [attr.data-testid]="'g-pm-on-' + c" /></td>
                              <td class="font-bold">{{ method(c) }}</td>
                              <td>@if (r.on && c !== 'cash') { <input class="modal-input" [(ngModel)]="r.number" [name]="'pmn' + c" [placeholder]="c === 'bank_transfer' ? i18n.t('g.s.account.no') : i18n.t('g.s.number')" [disabled]="!canMethods()" [attr.data-testid]="'g-pm-no-' + c" /> }</td>
                              <td>@if (r.on && c !== 'cash') { <input class="modal-input" [(ngModel)]="r.account_name" [name]="'pma' + c" [placeholder]="i18n.t('g.s.account.name')" [disabled]="!canMethods()" [attr.data-testid]="'g-pm-name-' + c" /> }</td>
                              <td>@if (r.on && c === 'bank_transfer') { <input class="modal-input" [(ngModel)]="r.bank_name" [name]="'pmb' + c" [placeholder]="i18n.t('g.s.bank')" [disabled]="!canMethods()" /> }</td>
                            </tr>
                          }
                        </tbody>
                      </table>
                      <span class="g-cell-hint">@if (!methodsConfigured()) { {{ i18n.t('g.s.methods.none') }} } @else { {{ i18n.t('g.s.methods.hint') }} }</span>
                    </div>
                  }
                </div>
              }
              @if (can('manage_settings') || canMethods()) {
                <div class="g-form">
                  <div class="g-form-sub">{{ i18n.t('g.s.save.part') }}</div>
                  <label class="g-cell g-wide"><span class="g-cell-label">{{ i18n.t('g.reason') }} <span class="g-req">*</span></span>
                    <input class="modal-input" [(ngModel)]="reasonText" name="sr" data-testid="g-s-reason" [placeholder]="i18n.t('g.s.reason.ph')" /></label>
                  <label class="g-cell"><span class="g-cell-label">{{ i18n.t('g.s.from') }}</span>
                    <input class="modal-input" type="date" [min]="today()" [(ngModel)]="effective" name="se" /></label>
                  <div class="g-cell g-cell-end">
                    <button type="button" class="btn-primary is-success ph-btn" [disabled]="busy() || !changeCount()" (click)="saveValues()" data-testid="g-s-save">{{ i18n.t('g.s.save', changeCount()) }}</button>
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
        @case ('years') {
          <!-- the group's years: each closed in turn (its figures kept); the next year is then the open one, debts carry on into it -->
          <div class="table-scroll-container fit-page" data-testid="g-s-years">
            <table class="grid-table g-grid">
              <thead>
                <tr>
                <th class="no-col">#</th>
                <th>{{ i18n.t('g.y.year') }}</th>
                <th>{{ i18n.t('g.status') }}</th>
                <th class="text-right">{{ i18n.t('g.y.cash.start') }}</th>
                <th class="text-right">{{ i18n.t('g.y.in') }}</th>
                <th class="text-right">{{ i18n.t('g.y.out') }}</th>
                <th class="text-right">{{ i18n.t('g.y.cash.end') }}</th>
                <th class="text-right">{{ i18n.t('g.savings') }}</th>
                <th class="text-right">{{ i18n.t('g.c.debts') }}</th>
                <th>{{ i18n.t('g.y.closed.on') }}</th>
                <th>{{ i18n.t('g.note') }}</th>
                <th class="text-right">{{ i18n.t('g.actions') }}</th>
                </tr>
              </thead>
              <tbody>
                @for (y of years(); track y['year']) {
                  <tr>
                    <td class="no-col">{{ $index + 1 }}</td>
                    <td class="font-bold">{{ y['year'] }}</td>
                    <td><span class="ph-badge" [class]="y['status'] === 'closed' ? 'ph-good' : 'ph-warn'" [attr.data-testid]="'g-y-status-' + y['year']">{{ i18n.t('g.y.' + y['status']) }}</span></td>
                    @if (y['summary']; as sm) {
                      <td class="text-right">{{ tsh(sm['cash_start']) }}</td>
                      <td class="text-right">{{ tsh(sm['money_in']) }}</td>
                      <td class="text-right">{{ tsh(sm['money_out']) }}</td>
                      <td class="text-right font-bold">{{ tsh(sm['cash_end']) }}</td>
                      <td class="text-right">{{ tsh(sm['savings_total']) }}</td>
                      <td class="text-right ph-bad">{{ tsh(n(sm['owing_contributions']) + n(sm['owing_loans'])) }}</td>
                    } @else {
                      <td class="ph-muted" colspan="6">{{ y['blocked_by'] && y['blocked_by'] !== 'year_not_ended' ? i18n.t('g.y.why.' + y['blocked_by']) : i18n.t('g.y.running') }}</td>
                    }
                    <td>{{ y['closed_at'] ? when(y['closed_at']) : '—' }}</td>
                    <td class="g-long" [title]="y['reopen_reason'] || y['note'] || '—'">{{ y['status'] === 'open' && y['reopen_reason'] ? i18n.t('g.y.reopened', y['reopen_reason']) : (y['note'] || '—') }}</td>
                    <td class="text-right"><app-row-menu [items]="yearMenu(y)" [testid]="'g-y-menu-' + y['year']" (picked)="yearPicked($event, y)" /></td>
                  </tr>
                } @empty {
                  <tr><td colspan="12" class="ph-muted">{{ i18n.t('g.none') }}</td></tr>
                }
              </tbody>
            </table>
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

    <!-- a year's figures: the group and each member at its end -->
    <app-modal-dialog [show]="!!yearView()" [eyebrow]="i18n.t('g.s.tab.years')" [title]="i18n.t('g.y.summary', yearView()?.['year'] ?? '')" size="lg" (close)="yearView.set(null)">
      <div slot="body" class="ph-page" style="gap: 10px" data-testid="g-y-summary">
        @if (yearView(); as sm) {
          <div class="table-scroll-container">
            <table class="grid-table g-grid">
              <thead><tr>
                <th class="no-col">#</th><th>{{ i18n.t('g.member') }}</th><th>{{ i18n.t('g.number') }}</th>
                <th class="text-right">{{ i18n.t('g.savings') }}</th><th class="text-right">{{ i18n.t('g.shares') }}</th>
                <th class="text-right">{{ i18n.t('g.y.contrib.paid') }}</th><th class="text-right">{{ i18n.t('g.c.debts.contrib') }}</th>
                <th class="text-right">{{ i18n.t('g.c.debts.loans') }}</th><th class="text-right">{{ i18n.t('g.c.debts.sum') }}</th>
              </tr></thead>
              <tbody>
                @for (m of sm['members'] ?? []; track m['id']) {
                  <tr>
                    <td class="no-col">{{ $index + 1 }}</td>
                    <td class="font-bold g-long" [title]="m['name']">{{ m['name'] }}</td>
                    <td>{{ m['number'] || '—' }}</td>
                    <td class="text-right">{{ tsh(m['savings']) }}</td>
                    <td class="text-right">{{ tsh(m['shares']) }}</td>
                    <td class="text-right">{{ tsh(m['contributions_paid']) }}</td>
                    <td class="text-right">{{ tsh(m['owing_contributions']) }}</td>
                    <td class="text-right">{{ tsh(m['owing_loans']) }}</td>
                    <td class="text-right" [class.ph-bad]="m['owing_total'] > 0">{{ tsh(m['owing_total']) }}</td>
                  </tr>
                } @empty { <tr><td colspan="9" class="ph-muted">{{ i18n.t('g.none') }}</td></tr> }
              </tbody>
              <tfoot><tr>
                <td></td><td class="font-bold" colspan="2">{{ i18n.t('g.total') }}</td>
                <td class="text-right font-bold">{{ tsh(sm['savings_total']) }}</td><td class="text-right font-bold">{{ tsh(sm['shares_total']) }}</td><td></td>
                <td class="text-right font-bold">{{ tsh(sm['owing_contributions']) }}</td><td class="text-right font-bold">{{ tsh(sm['owing_loans']) }}</td>
                <td class="text-right font-bold">{{ tsh(n(sm['owing_contributions']) + n(sm['owing_loans'])) }}</td>
              </tr></tfoot>
            </table>
          </div>
          <p class="ph-muted">{{ i18n.t('g.y.cash.line', tsh(sm['cash_start']), tsh(sm['money_in']), tsh(sm['money_out']), tsh(sm['cash_end'])) }}</p>
        }
      </div>
      <div slot="footer" class="flex gap-2">
        <button type="button" class="btn-outline ph-btn" (click)="yearView.set(null)">{{ i18n.t('common.close') }}</button>
      </div>
    </app-modal-dialog>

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
      table.g-pm { width: 100%; }
      table.g-pm td { padding: 4px 6px !important; vertical-align: middle; }
      table.g-pm .modal-input { height: 32px; padding: 4px 8px; font-size: 13px; min-width: 110px; }
      .g-pm-box { width: 18px; height: 18px; accent-color: #20b8ce; }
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

  /** Each payment method: ticked or not, and where members pay by it. */
  protected pm: Record<string, { on: boolean; number: string; account_name: string; bank_name: string }> = {};
  private pmWas = '';
  protected readonly methodsConfigured = signal(true);
  protected readonly canMethods = signal(false);
  protected readonly leaders = signal<Row[]>([]);
  protected readonly codes = signal<Row[]>([]);
  protected readonly log = signal<Row[]>([]);
  protected readonly logMore = signal(false);
  protected readonly years = signal<Row[]>([]);
  protected readonly yearView = signal<Row | null>(null);

  /** The tabs this person may open. */
  protected readonly tabs = computed<Tab[]>(() => {
    const t: Tab[] = ['values'];
    if (this.can('view_members')) t.push('offices');
    if (this.can('manage_offices')) t.push('rights');
    if (this.can('view_finance', 'record_payments', 'verify_payments')) t.push('years');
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
        case 'offices':
        case 'rights':
          return await this.loadLeaders();
        case 'codes': return this.codes.set(((await this.api.get('/invitations'))['group'] as Row[]) ?? []);
        case 'log': return await this.loadLog(false);
        case 'years': return this.years.set(((await this.api.get('/years'))['years'] as Row[]) ?? []);
        default: return;
      }
    } catch (e) {
      this.error.set(this.failed(e));
    }
  }

  private async loadValues(): Promise<void> {
    const [d, m] = await Promise.all([this.api.get('/settings'), this.api.get('/payment-methods')]);
    this.s.set(d);
    this.edit = { ...(d['settings'] ?? {}) };
    this.reasonText = '';
    this.effective = this.today();
    const chosen = ((m['methods'] as Row[]) ?? []);
    this.pm = {};
    for (const c of PAY_CHOICES) {
      const r = chosen.find((x) => x['method'] === c);
      this.pm[c] = { on: !!r, number: String(r?.['number'] ?? ''), account_name: String(r?.['account_name'] ?? ''), bank_name: String(r?.['bank_name'] ?? '') };
    }
    this.pmWas = JSON.stringify(this.pm);
    this.methodsConfigured.set(m['configured'] === true);
    this.canMethods.set(m['can_manage'] === true);
  }

  /** A year's three dots: see its figures; close it (the chair, once it can be); open the latest closed one again (the business owner). */
  protected yearMenu(y: Row): MenuItem[] {
    const items: MenuItem[] = [{ id: 'view', label: this.i18n.t('g.y.view'), testid: 'g-y-view-' + y['year'] }];
    if (y['status'] === 'open' && this.can('manage_settings')) {
      items.push({ id: 'close', label: this.i18n.t('g.y.close'), primary: true, disabled: !y['can_close'], testid: 'g-y-close-' + y['year'] });
    }
    if (y['can_reopen'] && this.ctx.isOwner()) items.push({ id: 'reopen', label: this.i18n.t('g.y.reopen'), danger: true, testid: 'g-y-reopen-' + y['year'] });
    return items;
  }

  protected async yearPicked(id: string, y: Row): Promise<void> {
    const year = Number(y['year']);
    if (id === 'view') {
      if (y['summary']) return this.yearView.set(y['summary'] as Row);
      if (await this.act(async () => this.yearView.set(((await this.api.get(`/years/${year}`))['summary'] as Row) ?? null))) return;
      return;
    }
    if (id === 'close') {
      if (!y['can_close']) return this.stop(this.i18n.t('g.y.why.' + (y['blocked_by'] ?? 'year_not_ended')));
      if (!(await this.sure(this.i18n.t('g.y.close'), this.i18n.t('g.y.close.sure', year, year + 1), this.i18n.t('g.y.close')))) return;
      if (await this.act(() => this.api.post(`/years/${year}/close`), this.i18n.t('g.y.closed.done', year))) await this.go('years');
      return;
    }
    if (id === 'reopen') {
      const why = await this.reason(this.i18n.t('g.y.reopen'), this.i18n.t('g.y.reopen.sure', year), this.i18n.t('g.y.reopen'));
      if (why === null || why.trim().length < 3) return;
      if (await this.act(() => this.api.post(`/years/${year}/reopen`, { reason: why.trim() }), this.i18n.t('g.saved'))) await this.go('years');
    }
  }

  /** Have the payment methods been changed in the form? */
  protected methodsChanged(): boolean {
    return !!this.pmWas && JSON.stringify(this.pm) !== this.pmWas;
  }

  /** How many changes Save would make: each value, and the payment methods as one. */
  protected changeCount(): number {
    return this.changed().length + (this.methodsChanged() ? 1 : 0);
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
    const methodsToo = this.methodsChanged();
    if (!keys.length && !methodsToo) return;
    if (this.reasonText.trim().length < 3) return this.stop(this.i18n.t('g.need.reason'));
    const methods = PAY_CHOICES.filter((c) => this.pm[c]?.on).map((c) => {
      const r = this.pm[c];
      const out: Row = { method: c };
      if (c !== 'cash') {
        out['number'] = r.number.trim();
        out['account_name'] = r.account_name.trim();
      }
      if (c === 'bank_transfer') out['bank_name'] = r.bank_name.trim();
      return out;
    });
    if (methodsToo) {
      if (!methods.length) return this.stop(this.i18n.t('g.need.method'));
      const missing = methods.find((m) => m['method'] !== 'cash' && (!m['number'] || !m['account_name'] || (m['method'] === 'bank_transfer' && !m['bank_name'])));
      if (missing) return this.stop(this.i18n.t('g.s.method.details', this.method(missing['method'])));
    }
    const values: Row = {};
    for (const k of keys) values[k] = this.edit[k];
    const list = [
      ...keys.map((k) => `${this.i18n.t('g.set.' + k)}: ${this.shown(k, String(this.edit[k] ?? ''))}`),
      ...(methodsToo ? [`${this.i18n.t('g.s.tab.methods')}: ${methods.map((m) => this.method(m['method'])).join(', ')}`] : []),
    ].join('\n');
    if (!(await this.sure(this.i18n.t('g.s.save', this.changeCount()), list, this.i18n.t('g.save')))) return;
    const reason = this.reasonText.trim();
    const ok = await this.act(async () => {
      if (keys.length) await this.api.put('/settings', { values, reason, ...(this.effective && this.effective !== this.today() ? { effective_from: this.effective } : {}) });
      if (methodsToo) await this.api.put('/payment-methods', { methods, reason });
    }, this.i18n.t('g.saved'));
    if (ok) {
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

import { Component, ElementRef, EventEmitter, HostListener, Input, Output, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { GroupsApi, Row } from '../../core/groups/groups-api.service';
import { I18nService } from '../../core/i18n.service';

/** A member chosen in a form: id, name, number. */
export interface PickedMember {
  id: number;
  name: string;
  number: string;
}

/**
 * Find a member by name, phone or number and choose them: type (a few letters search, up to eight shown), or open the list with the
 * arrow inside the field and pick (the first 100, in the register's order; typing narrows it). The choice stays shown with a "change"
 * link. [status] limits who may be chosen (active members, by default).
 */
@Component({
  selector: 'app-g-member-pick',
  imports: [FormsModule],
  template: `
    <div class="ph-field" data-testid="g-pick">
      <span>{{ label || i18n.t('g.member') }}</span>
      @if (picked(); as p) {
        <div class="ph-row ph-card" style="padding: 8px 12px">
          <b>{{ p.name }} @if (p.number) { <span class="ph-muted">· {{ p.number }}</span> }</b>
          <button type="button" class="btn-outline ph-btn" style="padding: 4px 10px" (click)="clear()" data-testid="g-pick-change">{{ i18n.t('common.change') }}</button>
        </div>
      } @else {
        <div class="g-pick-box">
          <input class="modal-input" [ngModel]="q()" (ngModelChange)="search($event)" (keydown.escape)="close()" [placeholder]="i18n.t('g.pick.ph')" data-testid="g-pick-q" name="gPickQ" autocomplete="off" />
          <button type="button" class="g-pick-arrow" [class.is-open]="listed()" (click)="toggleList()" [attr.aria-label]="i18n.t('g.pick.list')" [title]="i18n.t('g.pick.list')" data-testid="g-pick-list">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
          </button>
        </div>
        @if (hits().length) {
          <div class="ph-card" style="padding: 4px 0; margin-top: 4px; max-height: 240px; overflow: auto">
            @for (m of hits(); track m['id']) {
              <button type="button" class="g-hit" (click)="choose(m)" [attr.data-testid]="'g-pick-' + m['id']">
                {{ m['full_name'] }} <span class="ph-muted">{{ m['member_number'] || m['application_ref'] || '' }} · {{ m['phone'] }}</span>
              </button>
            }
            @if (listed() && more()) { <p class="ph-muted g-pick-more">{{ i18n.t('g.pick.more') }}</p> }
          </div>
        } @else if ((q().trim().length >= 2 || listed()) && !searching()) {
          <p class="ph-muted" style="margin-top: 4px">{{ i18n.t('g.pick.none') }}</p>
        }
      }
    </div>
  `,
  styles: [
    `
      .g-hit { display: block; width: 100%; text-align: left; padding: 7px 12px; font-size: 14px; font-weight: 600; cursor: pointer; text-transform: none; letter-spacing: 0; }
      .g-hit:hover { background: rgba(32, 184, 206, 0.15); }
      .g-pick-box { position: relative; }
      .g-pick-box .modal-input { padding-right: 40px; width: 100%; }
      .g-pick-arrow { position: absolute; right: 6px; top: 50%; transform: translateY(-50%); width: 30px; height: 30px; display: grid; place-items: center; border-radius: 8px; cursor: pointer; opacity: 0.8; }
      .g-pick-arrow:hover { opacity: 1; background: rgba(32, 184, 206, 0.15); }
      .g-pick-arrow svg { transition: transform 0.15s; }
      .g-pick-arrow.is-open svg { transform: rotate(180deg); }
      .g-pick-more { padding: 6px 12px; font-size: 12px; }
    `,
  ],
})
export class MemberPick {
  private readonly api = inject(GroupsApi);
  protected readonly i18n = inject(I18nService);

  @Input() label = '';
  /** Which member statuses can be chosen ('' = any). */
  @Input() status = 'active';
  /** Where members are looked up: the register (leaders) or the member directory (any member, name and number only). */
  @Input() source = '/members';
  @Input() set value(v: PickedMember | null) {
    this.picked.set(v);
  }
  @Output() readonly picked$ = new EventEmitter<PickedMember | null>();

  protected readonly picked = signal<PickedMember | null>(null);
  protected readonly q = signal('');
  protected readonly hits = signal<Row[]>([]);
  protected readonly searching = signal(false);
  /** The whole list is open (the arrow), not only the search's few. */
  protected readonly listed = signal(false);
  /** There are more members than the list shows: typing finds them. */
  protected readonly more = signal(false);
  private readonly host = inject(ElementRef<HTMLElement>);
  private ticket = 0;

  /** A click anywhere else closes the list. */
  @HostListener('document:click', ['$event'])
  protected outside(e: Event): void {
    if (!(this.host.nativeElement as HTMLElement).contains(e.target as Node)) this.close();
  }

  protected close(): void {
    this.ticket++;
    this.hits.set([]);
    this.listed.set(false);
    this.searching.set(false);
  }

  /** The arrow: open the list of members to pick from (narrowed by what is typed), or close it. */
  protected async toggleList(): Promise<void> {
    if (this.listed()) {
      this.close();
      return;
    }
    this.listed.set(true);
    await this.search(this.q());
  }

  protected async search(text: string): Promise<void> {
    this.q.set(text);
    const ask = ++this.ticket;
    const listing = this.listed();
    if (!listing && text.trim().length < 2) {
      this.hits.set([]);
      return;
    }
    this.searching.set(true);
    try {
      const q = text.trim() || null;
      const query = this.source === '/members' ? { q, status: this.status || null, per_page: listing ? 100 : 10 } : { q, per_page: listing ? 100 : 10 };
      const page = await this.api.page(this.source, 'members', query);
      if (ask !== this.ticket) return;
      this.hits.set(listing ? page.items : page.items.slice(0, 8));
      this.more.set(listing && page.hasMore);
    } catch {
      if (ask === this.ticket) this.hits.set([]);
    } finally {
      if (ask === this.ticket) this.searching.set(false);
    }
  }

  protected choose(m: Row): void {
    const p: PickedMember = { id: Number(m['id']), name: String(m['full_name'] ?? ''), number: String(m['member_number'] ?? m['application_ref'] ?? '') };
    this.picked.set(p);
    this.hits.set([]);
    this.listed.set(false);
    this.q.set('');
    this.picked$.emit(p);
  }

  protected clear(): void {
    this.picked.set(null);
    this.picked$.emit(null);
  }
}

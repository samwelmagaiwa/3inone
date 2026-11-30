import { HttpClient } from '@angular/common/http';
import { Component, Input, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../../environments/environment';
import { I18nService } from '../../core/i18n.service';
import { Row } from '../../core/groups/groups-api.service';

/** One place in a list: the id the next level is asked with, and the name that is kept. */
export interface PlaceOption {
  id: string;
  name: string;
}

/** The record's fields, top to bottom, and the server list each comes from (with the parent id it is asked with). */
export const PLACE_KEYS = ['region', 'district', 'ward', 'street'] as const;
const LISTS: { path: string; parent?: string }[] = [
  { path: 'regions' },
  { path: 'districts', parent: 'region_id' },
  { path: 'wards', parent: 'district_id' },
  { path: 'streets', parent: 'ward_id' },
];

interface Level {
  options: PlaceOption[];
  loading: boolean;
  /** The id of the chosen option ('' = none chosen). */
  chosen: string;
  /** The person types this one: by choice ("not in the list"), or because there is no list for it. */
  typing: boolean;
}

const TYPE_IT = '__type__';

/**
 * Region, district, ward and street, each chosen from the imported Tanzania locations (the same `/locations/...` lists the phone's
 * PlacePicker uses), each depending on the one before. A place that is not in the list is typed instead, and so is everything under a
 * typed place. Nothing here is required. The names are written straight into [target] (region, district, ward, street), the way the
 * form's other fields are; a record that already has names opens with them chosen, or typed when the list does not have them.
 */
@Component({
  selector: 'app-g-place-fields',
  imports: [FormsModule],
  template: `
    @for (k of keys; track k; let i = $index) {
      @let l = levels()[i];
      <label class="ph-field" style="grid-column: auto">{{ i18n.t('g.f.' + k) }}
        @if (l.typing) {
          <span class="g-place-typed">
            <input class="modal-input" [ngModel]="target[k] ?? ''" (ngModelChange)="typed(i, $event)" [name]="'fpl' + i" [disabled]="!enabled(i)"
              [placeholder]="i18n.t('g.place.type.ph')" [attr.data-testid]="'g-f-place-text-' + k" />
            @if (l.options.length) {
              <button type="button" class="btn-outline ph-btn" (click)="backToList(i)" [title]="i18n.t('g.place.list')" [attr.data-testid]="'g-f-place-list-' + k">{{ i18n.t('g.place.list') }}</button>
            }
          </span>
        } @else {
          <select class="modal-input" [ngModel]="l.chosen" (ngModelChange)="pick(i, $event)" [name]="'fps' + i" [disabled]="!enabled(i) || l.loading"
            [attr.data-testid]="'g-f-place-' + k">
            <option value="">{{ l.loading ? i18n.t('g.place.loading') : enabled(i) ? i18n.t('g.place.choose') : i18n.t('g.place.parent.first', parentLabel(i)) }}</option>
            @for (o of l.options; track o.id) { <option [value]="o.id">{{ o.name }}</option> }
            @if (enabled(i) && !l.loading) { <option [value]="typeIt">{{ i18n.t('g.place.type') }}</option> }
          </select>
        }
      </label>
    }
  `,
  styles: [`:host { display: contents; }
    .g-place-typed { display: flex; gap: 6px; align-items: stretch; }
    .g-place-typed input { flex: 1; min-width: 0; }
    .g-place-typed .ph-btn { white-space: nowrap; font-size: 12px; padding: 6px 10px; }`],
})
export class GPlaceFields implements OnInit {
  /** The form's record: its region, district, ward and street are read at start and written as the person chooses. */
  @Input({ required: true }) target!: Row;

  protected readonly i18n = inject(I18nService);
  private readonly http = inject(HttpClient);
  protected readonly keys = PLACE_KEYS;
  protected readonly typeIt = TYPE_IT;
  protected readonly levels = signal<Level[]>(PLACE_KEYS.map(() => ({ options: [], loading: false, chosen: '', typing: false })));
  /** A newer request for a level makes an older answer for it stale. */
  private readonly generation = [0, 0, 0, 0];

  async ngOnInit(): Promise<void> {
    // What the record already holds: chosen from the lists level by level while the names are found, typed from the first one that is not.
    const had = PLACE_KEYS.map((k) => String(this.target[k] ?? '').trim());
    for (let i = 0; i < PLACE_KEYS.length; i++) {
      await this.load(i);
      const name = had[i];
      if (!name) return;
      const l = this.levels()[i];
      const found = l.options.find((o) => o.name.toLowerCase() === name.toLowerCase());
      if (!found) {
        // not in the list (or no list): this one and everything under it stay as typed
        this.patch(i, { typing: true });
        for (let j = i + 1; j < PLACE_KEYS.length; j++) this.patch(j, { typing: true });
        return;
      }
      this.patch(i, { chosen: found.id });
    }
  }

  protected enabled(i: number): boolean {
    return i === 0 || !!String(this.target[PLACE_KEYS[i - 1]] ?? '').trim();
  }

  protected parentLabel(i: number): string {
    return this.i18n.t('g.f.' + PLACE_KEYS[i - 1]).toLowerCase();
  }

  protected pick(i: number, id: string): void {
    if (id === TYPE_IT) {
      this.patch(i, { chosen: '', typing: true });
      this.target[PLACE_KEYS[i]] = '';
      this.clearBelow(i, true);
      return;
    }
    const o = this.levels()[i].options.find((x) => x.id === id);
    this.patch(i, { chosen: o ? o.id : '' });
    this.target[PLACE_KEYS[i]] = o ? o.name : '';
    this.clearBelow(i, false);
    if (o && i + 1 < PLACE_KEYS.length) void this.load(i + 1);
  }

  protected typed(i: number, v: string): void {
    const was = String(this.target[PLACE_KEYS[i]] ?? '').trim();
    this.target[PLACE_KEYS[i]] = v;
    // a different place above: what was under it no longer belongs to it
    if (was !== v.trim()) this.clearBelow(i, true);
  }

  protected backToList(i: number): void {
    this.patch(i, { typing: false, chosen: '' });
    this.target[PLACE_KEYS[i]] = '';
    this.clearBelow(i, false);
  }

  /** Everything under [i] starts again: as boxes to type in under a typed place, or empty lists waiting for a choice. */
  private clearBelow(i: number, typing: boolean): void {
    for (let j = i + 1; j < PLACE_KEYS.length; j++) {
      this.generation[j]++;
      this.target[PLACE_KEYS[j]] = '';
      this.patch(j, { options: [], loading: false, chosen: '', typing });
    }
  }

  /** Asks the server for what is on offer at level [i] (its parent was chosen from a list). Nothing, or a failure, means typing it. */
  private async load(i: number): Promise<void> {
    const gen = ++this.generation[i];
    this.patch(i, { loading: true, options: [], typing: false });
    let options: PlaceOption[] = [];
    try {
      const spec = LISTS[i];
      const params: Record<string, string> = {};
      if (spec.parent) params[spec.parent] = this.levels()[i - 1].chosen;
      const r = await firstValueFrom(this.http.get<{ data?: Row[] }>(`${environment.apiUrl}/locations/${spec.path}`, { params }));
      options = (Array.isArray(r?.data) ? r.data : [])
        .filter((x) => x?.['id'] != null && String(x?.['name'] ?? '').trim())
        .map((x) => ({ id: String(x['id']), name: String(x['name']).trim() }));
    } catch {
      // no list: the person types the place
    }
    if (gen !== this.generation[i]) return;
    this.patch(i, { options, loading: false, typing: options.length === 0 });
  }

  private patch(i: number, change: Partial<Level>): void {
    this.levels.update((all) => all.map((l, j) => (j === i ? { ...l, ...change } : l)));
  }
}

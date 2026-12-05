import { Component, EventEmitter, Input, Output, inject } from '@angular/core';

import { I18nService } from '../../core/i18n.service';
import { PeriodMode, PeriodPick, PeriodPickerComponent } from '../../shared/components/period-picker/period-picker';

/**
 * The date filter of a Groups page's toolbar: "All dates" (nothing left out, as the page opens) or one date field for a day, a week, a
 * month or a year (the same calendar as the other pages). Picking a period turns the filter on; "All dates" turns it off.
 */
@Component({
  selector: 'app-g-dates',
  imports: [PeriodPickerComponent],
  template: `
    <div class="g-dates" [attr.data-testid]="testid">
      <button type="button" class="pill-tab g-dates-all" [class.is-active]="!on" (click)="picked.emit(null)" [attr.data-testid]="testid + '-all'">{{ i18n.t('g.dates.all') }}</button>
      <app-period-picker [class.g-dates-off]="!on" [mode]="mode" [date]="date" (picked)="pick($event)" />
    </div>
  `,
  styles: [
    `
      .g-dates { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .g-dates-all { white-space: nowrap; }
      /* A dimmed field when no period is picked. Only the FIELD is dimmed (never the picker as a whole: an opacity on it would make its
         calendar see-through and put it behind the table). */
      .g-dates-off { --pp-field-opacity: 0.7; }
    `,
  ],
})
export class GDates {
  protected readonly i18n = inject(I18nService);

  @Input() on = false;
  @Input() mode: PeriodMode = 'month';
  @Input() date = '';
  @Input() testid = 'g-dates';
  @Output() readonly picked = new EventEmitter<PeriodPick | null>();

  protected pick(p: PeriodPick): void {
    this.picked.emit(p);
  }
}

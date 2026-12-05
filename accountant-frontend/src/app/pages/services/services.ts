import { Component, OnInit, computed, inject } from '@angular/core';
import { Router } from '@angular/router';

import { AuthService } from '../../core/auth.service';
import { I18nService } from '../../core/i18n.service';
import { ServiceName } from '../../core/models';
import { allowedPages, homePath } from '../../core/nav';
import { MenuItem, RowMenuComponent } from '../../shared/components/row-menu/row-menu';

/**
 * Right after sign-in, someone who works in more than one service chooses which to open (as on the phone): a slim title and one grid with a
 * row for each service (never big cards), the three dots of a row opening it. Services the web app does not cover are named, with where to
 * use them, so nobody wonders why they are missing. The platform's owner lands on the platform and never sees this page.
 */
@Component({
  selector: 'app-services',
  imports: [RowMenuComponent],
  template: `
    <div class="ad ph-page" data-testid="services">
      <div class="g-toolbar">
        <b class="svc-title">{{ i18n.t('services.title') }}</b>
        <span class="ph-muted">{{ i18n.t('services.sub') }}</span>
      </div>
      <div class="table-scroll-container fit-page">
        <table class="grid-table g-grid">
          <thead>
            <tr>
              <th class="no-col">#</th>
              <th>{{ i18n.t('services.col.service') }}</th>
              <th>{{ i18n.t('services.col.about') }}</th>
              <th class="text-right">{{ i18n.t('g.actions') }}</th>
            </tr>
          </thead>
          <tbody>
            @for (s of services(); track s) {
              <tr class="svc-row" (click)="open(s)" [attr.data-testid]="'service-' + s">
                <td class="no-col">{{ $index + 1 }}</td>
                <td class="font-bold"><span class="svc-icon"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" [attr.d]="icon(s)"/></svg></span> {{ i18n.t('service.' + s) }}</td>
                <td class="g-long">{{ i18n.t('services.' + s + '.hint') }}</td>
                <td class="text-right" (click)="$event.stopPropagation()"><app-row-menu [items]="menu" [testid]="'service-menu-' + s" (picked)="open(s)" /></td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      @if (auth.user()?.otherServices?.length) {
        <p class="ph-muted" data-testid="services-other">{{ i18n.t('services.other', others()) }}</p>
      }
    </div>
  `,
  styles: [
    `
      :host { display: block; }
      .svc-title { font-size: 16px; font-weight: 900; }
      .svc-row { cursor: pointer; }
      .svc-icon { display: inline-flex; width: 28px; height: 28px; align-items: center; justify-content: center; margin-right: 8px; border-radius: 8px; background: rgba(32, 184, 206, 0.18); color: #20b8ce; vertical-align: middle; }
    `,
  ],
})
export class ServicesPage implements OnInit {
  protected readonly auth = inject(AuthService);
  protected readonly i18n = inject(I18nService);
  private readonly router = inject(Router);

  protected get menu(): MenuItem[] {
    return [{ id: 'open', label: this.i18n.t('sa.open'), primary: true }];
  }
  protected readonly services = computed(() => this.auth.user()?.services ?? []);
  protected readonly others = computed(() => (this.auth.user()?.otherServices ?? []).map((s) => this.i18n.t(`service.${s}`)).join(', '));

  ngOnInit(): void {
    // The platform's owner does not choose: they land on the platform (the menu at the top takes them to a shop, salon or group).
    if (this.auth.isSuperAdmin() && this.services().includes('platform')) this.open('platform');
  }

  protected icon(s: ServiceName): string {
    if (s === 'platform') return 'M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6';
    if (s === 'groups') return 'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z';
    return s === 'inventory'
      ? 'M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4'
      : 'M14.121 14.121L19 19m-7-7l7-7m-7 7l-2.879 2.879M12 12L9.121 9.121m0 5.758a3 3 0 10-4.243 4.243 3 3 0 004.243-4.243zm0-5.758a3 3 0 10-4.243-4.243 3 3 0 004.243 4.243z';
  }

  protected open(s: ServiceName): void {
    this.auth.pick(s);
    // Groups loads its own rights first (its start page then opens the first page they allow)
    void this.router.navigate([s === 'groups' ? '/groups' : s === 'platform' ? '/admin/dashboard' : (allowedPages(this.auth)[0]?.path ?? homePath(this.auth))]);
  }
}

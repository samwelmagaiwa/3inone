import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { environment } from '../../../environments/environment';
import { Row } from '../../core/groups/groups-api.service';
import { byTestId, configure, settle } from '../../testing';
import { GPlaceFields } from './place-fields';

const LOC = `${environment.apiUrl}/locations`;

@Component({ imports: [GPlaceFields], template: `<app-g-place-fields [target]="f" />` })
class Host {
  f: Row = {};
}

function pick(el: HTMLElement, id: string, value: string): void {
  const s = byTestId(el, id) as HTMLSelectElement;
  s.value = value;
  s.dispatchEvent(new Event('change'));
}

describe('Groups member form: region, district, ward and street from the Tanzania locations', () => {
  it('each level is chosen from the list under the one before, and the names land in the record', async () => {
    const h = configure({ role: 'admin', services: ['groups'], permissions: [] });
    const fixture = TestBed.createComponent(Host);
    const el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    h.http.expectOne(`${LOC}/regions`).flush({ data: [{ id: 2, name: 'Dodoma' }, { id: 1, name: 'Arusha' }] });
    await settle(fixture);
    expect((byTestId(el, 'g-f-place-district') as HTMLSelectElement).disabled).toBe(true);

    pick(el, 'g-f-place-region', '2');
    await settle(fixture);
    h.http.expectOne((r) => r.url === `${LOC}/districts` && r.params.get('region_id') === '2').flush({ data: [{ id: 20, name: 'Dodoma Mjini' }] });
    await settle(fixture);
    pick(el, 'g-f-place-district', '20');
    await settle(fixture);
    h.http.expectOne((r) => r.url === `${LOC}/wards` && r.params.get('district_id') === '20').flush({ data: [{ id: 200, name: 'Makole' }] });
    await settle(fixture);
    pick(el, 'g-f-place-ward', '200');
    await settle(fixture);
    // no streets imported for this ward: the street is typed
    h.http.expectOne((r) => r.url === `${LOC}/streets` && r.params.get('ward_id') === '200').flush({ data: [] });
    await settle(fixture);
    const street = byTestId(el, 'g-f-place-text-street') as HTMLInputElement;
    street.value = 'Mtaa wa Kati';
    street.dispatchEvent(new Event('input'));
    await settle(fixture);

    expect(fixture.componentInstance.f).toEqual({ region: 'Dodoma', district: 'Dodoma Mjini', ward: 'Makole', street: 'Mtaa wa Kati' });

    // a different region: what was under the old one is cleared
    pick(el, 'g-f-place-region', '1');
    await settle(fixture);
    h.http.expectOne((r) => r.url === `${LOC}/districts` && r.params.get('region_id') === '1').flush({ data: [] });
    await settle(fixture);
    expect(fixture.componentInstance.f).toEqual({ region: 'Arusha', district: '', ward: '', street: '' });
  });

  it('a place not in the list is typed, and an existing record opens with its places chosen', async () => {
    const h = configure({ role: 'admin', services: ['groups'], permissions: [] });
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.f = { region: 'dodoma', district: 'Kijiji Kipya' };
    const el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    h.http.expectOne(`${LOC}/regions`).flush({ data: [{ id: 2, name: 'Dodoma' }] });
    await settle(fixture);
    h.http.expectOne((r) => r.url === `${LOC}/districts`).flush({ data: [{ id: 20, name: 'Dodoma Mjini' }] });
    await settle(fixture);
    await settle(fixture);
    expect((byTestId(el, 'g-f-place-region') as HTMLSelectElement).value).toBe('2');
    // the district is not in the list: it stays typed, as it was
    expect((byTestId(el, 'g-f-place-text-district') as HTMLInputElement).value).toBe('Kijiji Kipya');
    expect(byTestId(el, 'g-f-place-text-ward')).not.toBeNull();

    // "not in the list" on the region: typed, and everything under it typed too
    pick(el, 'g-f-place-region', '__type__');
    await settle(fixture);
    const region = byTestId(el, 'g-f-place-text-region') as HTMLInputElement;
    region.value = 'Zanzibar';
    region.dispatchEvent(new Event('input'));
    await settle(fixture);
    expect(fixture.componentInstance.f).toEqual({ region: 'Zanzibar', district: '', ward: '', street: '' });
    expect(byTestId(el, 'g-f-place-text-district')).not.toBeNull();
  });
});

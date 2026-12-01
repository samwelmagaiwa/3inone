import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../environments/environment';
import { AuthService } from './auth.service';
import { I18nService } from './i18n.service';

const API = environment.apiUrl;

/** One of the salon's units (vitengo): a built-in one (hair, nails, lashes, makeup, spa, general) or one the owner added. */
export interface Department {
  id: number;
  code: string | null;
  name: string | null;
  active: boolean;
  builtIn: boolean;
}

/** One unit's figures for a period. Without the profit right the costs and the profit are not sent (null). */
export interface DepartmentFigures {
  id: number;
  code: string | null;
  name: string | null;
  revenue: number;
  cost: number | null;
  commissions: number | null;
  expenses: number;
  salaries: number | null;
  otherIncome: number;
  profit: number | null;
  salesLines: number;
  expenseCount: number;
}

export interface DepartmentReport {
  from: string;
  to: string;
  rows: DepartmentFigures[];
  totals: { revenue: number; cost: number | null; commissions: number | null; expenses: number; salaries: number | null; otherIncome: number; profit: number | null };
  profitHidden: boolean;
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);
const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : num(v));
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

export function readDepartment(x: unknown): Department {
  const d = obj(x);
  return { id: num(d['id']), code: d['code'] ? String(d['code']) : null, name: d['name'] ? String(d['name']) : null, active: d['active'] !== false, builtIn: d['code'] != null };
}

export function readDepartmentReport(j: unknown): DepartmentReport {
  const d = obj(obj(j)['data']);
  const rows = (Array.isArray(d['departments']) ? (d['departments'] as unknown[]) : []).map((x) => {
    const r = obj(x);
    return {
      id: num(r['id']), code: r['code'] ? String(r['code']) : null, name: r['name'] ? String(r['name']) : null,
      revenue: num(r['revenue']), cost: numOrNull(r['cost']), commissions: numOrNull(r['commissions']), expenses: num(r['expenses']),
      salaries: numOrNull(r['salaries']), otherIncome: num(r['other_income']), profit: numOrNull(r['profit']),
      salesLines: num(r['sales_lines']), expenseCount: num(r['expense_count']),
    };
  });
  const t = obj(d['totals']);

  return {
    from: String(d['from'] ?? ''), to: String(d['to'] ?? ''), rows,
    totals: { revenue: num(t['revenue']), cost: numOrNull(t['cost']), commissions: numOrNull(t['commissions']), expenses: num(t['expenses']), salaries: numOrNull(t['salaries']), otherIncome: num(t['other_income']), profit: numOrNull(t['profit']) },
    profitHidden: d['profit_hidden'] === true,
  };
}

/**
 * The salon's units, read once and kept for every page that shows or picks one (the expenses, the services, the units page). Only a
 * salon has them; anywhere else the list stays empty and nothing asks the server.
 */
@Injectable({ providedIn: 'root' })
export class DepartmentsService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly i18n = inject(I18nService);

  /** The units that can be chosen (switched-off ones left out). */
  readonly list = signal<Department[]>([]);
  /** Every unit ever known, switched-off ones too, to name old records. */
  private readonly known = new Map<number, Department>();
  private loaded = false;

  /** Units are the salon's only. */
  active(): boolean {
    return this.auth.service() === 'salon';
  }

  async load(force = false): Promise<Department[]> {
    if (!this.active()) {
      this.list.set([]);
      return [];
    }
    if (this.loaded && !force) return this.list();
    const res = await firstValueFrom(this.http.get(`${API}/inventory/salon/departments`, { params: { all: '1' } }));
    const all = (Array.isArray(obj(res)['data']) ? (obj(res)['data'] as unknown[]) : []).map(readDepartment);
    all.forEach((d) => this.known.set(d.id, d));
    this.list.set(all.filter((d) => d.active));
    this.loaded = true;

    return this.list();
  }

  /** A unit's name in the language on screen. */
  label(d: Pick<Department, 'code' | 'name'> | null | undefined): string {
    if (!d) return this.i18n.t('dep.code.general');
    if (d.code) {
      const key = 'dep.code.' + d.code;
      const word = this.i18n.t(key);
      return word === key ? d.code : word;
    }
    return d.name ?? '';
  }

  /** The name of the unit with this id; none = the salon as a whole. */
  nameOf(id: number | null | undefined): string {
    if (id === null || id === undefined) return this.label(null);
    const d = this.known.get(id);
    return d ? this.label(d) : this.label(null);
  }

  generalId(): number | null {
    return this.list().find((d) => d.code === 'general')?.id ?? null;
  }

  async add(name: string): Promise<void> {
    await firstValueFrom(this.http.post(`${API}/inventory/salon/departments`, { name }));
    await this.load(true);
  }

  async update(id: number, body: { name?: string; active?: boolean }): Promise<void> {
    await firstValueFrom(this.http.put(`${API}/inventory/salon/departments/${id}`, body));
    await this.load(true);
  }

  async assign(id: number, productIds: number[]): Promise<number> {
    const res = await firstValueFrom(this.http.post(`${API}/inventory/salon/departments/${id}/assign`, { product_ids: productIds }));
    return num(obj(obj(res)['data'])['updated']);
  }

  async report(from: string, to: string): Promise<DepartmentReport> {
    return readDepartmentReport(await firstValueFrom(this.http.get(`${API}/inventory/salon/departments/report`, { params: { from, to } })));
  }

  /** Every unit, switched-off ones too (the units page). */
  allKnown(): Department[] {
    return [...this.known.values()].sort((a, b) => (this.list().indexOf(a) + 1 || 999) - (this.list().indexOf(b) + 1 || 999));
  }
}

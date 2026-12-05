import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../../environments/environment';

/** A record as the server sends it: the platform pages read fields by name, as the phone's super admin screens do. */
export type Row = Record<string, any>;

/** One page of a list, whichever way the server pages it (Laravel's `current_page / last_page`, or the users list's `page / limit`). */
export interface SaPage {
  items: Row[];
  page: number;
  total: number;
  lastPage: number;
  meta: Row;
}

type Params = Record<string, string | number | boolean | null | undefined>;

function params(p?: Params): HttpParams {
  let out = new HttpParams();
  for (const [k, v] of Object.entries(p ?? {})) if (v !== null && v !== undefined && String(v).trim() !== '') out = out.set(k, String(v).trim());
  return out;
}

/**
 * The calls of the platform's owner (the super admin), the same ones the phone's super admin screens make: registrations, businesses and
 * their payments, plan prices, people and what each may open, SMS sender names and counters, backups. Answers are unwrapped to `data`;
 * a refused call throws the HTTP error, whose words the pages show with serverMessage().
 */
@Injectable({ providedIn: 'root' })
export class AdminApi {
  private readonly http = inject(HttpClient);

  private url(path: string): string {
    return `${environment.apiUrl}${path}`;
  }

  async get(path: string, query?: Params): Promise<Row> {
    const r = await firstValueFrom(this.http.get<{ data?: Row }>(this.url(path), { params: params(query) }));
    return r?.data ?? {};
  }

  /** A list as Laravel pages it: `data` is the rows, `meta.pagination` says where we are, `meta.counts` holds the tab figures. */
  async list(path: string, query?: Params): Promise<SaPage> {
    const r = await firstValueFrom(this.http.get<{ data?: Row[]; meta?: Row }>(this.url(path), { params: params(query) }));
    const meta = r?.meta ?? {};
    const p = (meta['pagination'] ?? {}) as Row;
    const items = Array.isArray(r?.data) ? (r.data as Row[]) : [];

    return { items, page: Number(p['current_page'] ?? 1), total: Number(p['total'] ?? items.length), lastPage: Number(p['last_page'] ?? 1), meta };
  }

  /** The people list: `data.users` with `data.pagination.{page,limit,total}`. */
  async users(query?: Params): Promise<SaPage> {
    const r = await firstValueFrom(this.http.get<{ data?: Row }>(this.url('/admin/users/mine'), { params: params(query) }));
    const d = r?.data ?? {};
    const p = (d['pagination'] ?? {}) as Row;
    const items = Array.isArray(d['users']) ? (d['users'] as Row[]) : [];
    const limit = Math.max(Number(p['limit'] ?? 20), 1);
    const total = Number(p['total'] ?? items.length);

    return { items, page: Number(p['page'] ?? 1), total, lastPage: Math.max(Math.ceil(total / limit), 1), meta: {} };
  }

  async post(path: string, body: Row = {}): Promise<Row> {
    const r = await firstValueFrom(this.http.post<{ data?: Row }>(this.url(path), body));
    return r?.data ?? {};
  }

  async put(path: string, body: Row = {}): Promise<Row> {
    const r = await firstValueFrom(this.http.put<{ data?: Row }>(this.url(path), body));
    return r?.data ?? {};
  }

  async del(path: string, body?: Row): Promise<Row> {
    const r = await firstValueFrom(this.http.delete<{ data?: Row }>(this.url(path), body ? { body } : {}));
    return r?.data ?? {};
  }
}

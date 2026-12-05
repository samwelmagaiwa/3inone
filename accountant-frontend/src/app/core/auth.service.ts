import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../environments/environment';
import { ApiEnvelope, ServiceName, SessionUser, Subscription } from './models';
import { WEB_SERVICES, allServices } from './role-services';

const TOKEN_KEY = 'accountant_token';
const USER_KEY = 'accountant_user';
const SERVICE_KEY = 'accountant_service';

/** localStorage can be missing or blocked (private windows): the app then simply asks for the sign-in each time. */
function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // nothing to do: the session just does not survive a reload
  }
}

function readUser(): SessionUser | null {
  try {
    const raw = read(USER_KEY);
    // a session saved by an older version has no list of phone-only services: read it as empty
    return raw ? ({ otherServices: [], ...JSON.parse(raw) } as SessionUser) : null;
  } catch {
    return null;
  }
}

const PICK_KEY = 'accountant_pick';

/** What the server sends at sign-in, as far as this app reads it. */
interface LoginPayload {
  token: string;
  role?: string;
  role_display?: string;
  user: {
    id: string | number;
    name: string;
    email: string;
    role: string;
    phone_number?: string;
    services?: { service_type: string }[];
    effective_permissions?: string[];
    business?: { name?: string } | null;
    must_change_password?: boolean;
  };
}

/** Turn the server's user into what the app needs; the rights are the server's own resolved list, never guessed here. */
export function toSessionUser(p: LoginPayload): SessionUser {
  const u = p.user;
  // The services as the mobile app decides them: what was bound to the person, else what their role implies.
  const all = allServices((u.services ?? []).map((s) => s.service_type), u.role);
  return {
    id: String(u.id),
    name: u.name,
    email: u.email,
    role: u.role,
    roleLabel: p.role_display ?? u.role,
    phone: u.phone_number,
    // The super admin also has the platform itself (first), where the whole platform is run.
    services: [...(u.role.toLowerCase() === 'super_admin' ? (['platform'] as ServiceName[]) : []), ...all.filter((s): s is Exclude<ServiceName, 'platform'> => (WEB_SERVICES as string[]).includes(s))],
    otherServices: all.filter((s) => !WEB_SERVICES.includes(s)),
    permissions: u.effective_permissions ?? [],
    business: u.business?.name ?? undefined,
    mustChangePassword: u.must_change_password === true,
  };
}

/** Who is signed in: the token the API gave, the person it belongs to, what they may do, and the service they are working in. */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);

  readonly token = signal<string | null>(read(TOKEN_KEY));
  readonly user = signal<SessionUser | null>(readUser());
  readonly isLoggedIn = computed(() => !!this.token());

  /** The service the pages work in (the server answers from that service's books). */
  readonly service = signal<ServiceName>(this.initialService());

  /** Someone with more than one service chooses which to open right after signing in (as on the phone). */
  readonly needsPick = signal<boolean>(read(PICK_KEY) === '1');

  /** Where the business's plan stands, and whether the server is holding the business back until it pays. */
  readonly subscription = signal<Subscription | null>(null);
  readonly blocked = signal(false);

  private initialService(): ServiceName {
    const wanted = read(SERVICE_KEY) as ServiceName | null;
    const mine = readUser()?.services ?? [];
    return wanted && mine.includes(wanted) ? wanted : (mine[0] ?? environment.defaultService);
  }

  /** Signing in is with the email and the password, as on the phone: no phone number is asked (it is only for registering and for a forgotten password). */
  async login(email: string, password: string): Promise<void> {
    const res = await firstValueFrom(this.http.post<ApiEnvelope<LoginPayload>>(`${environment.apiUrl}/auth/login`, { email, password }));
    const user = toSessionUser(res.data);
    this.token.set(res.data.token);
    this.user.set(user);
    this.service.set(user.services[0] ?? environment.defaultService);
    // (the super admin lands on the platform; the menu at the top takes them to a shop, salon or group)
    const pick = user.services.length > 1 && user.role.toLowerCase() !== 'super_admin';
    this.needsPick.set(pick);
    this.blocked.set(false);
    write(PICK_KEY, pick ? '1' : null);
    write(TOKEN_KEY, res.data.token);
    write('last_activity', String(Date.now())); // the idle clock starts now
    write(USER_KEY, JSON.stringify(user));
    write(SERVICE_KEY, this.service());
  }

  /**
   * Ask the server again what this person may do and read the new list at once: when the owner switches a right on or off, the open app
   * follows without signing out and in. Anything that goes wrong leaves what is known as it was.
   */
  async refreshRights(): Promise<void> {
    if (!this.token()) return;
    try {
      const res = await firstValueFrom(this.http.get<ApiEnvelope<{ user: LoginPayload['user']; role_display?: string }>>(`${environment.apiUrl}/auth/user`));
      const now = toSessionUser({ token: this.token() ?? '', role_display: res.data.role_display, user: res.data.user });
      const was = this.user();
      if (!was || was.id !== now.id) return;
      // The services are read again only when the server sent them (or for the platform's owner, whose services follow the role): an answer
      // without them must never wipe what the person has.
      const knowsServices = Array.isArray(res.data.user.services) || now.role.toLowerCase() === 'super_admin';
      const next: SessionUser = { ...was, permissions: now.permissions, roleLabel: now.roleLabel, role: now.role, ...(knowsServices ? { services: now.services, otherServices: now.otherServices } : {}) };
      if (JSON.stringify(next.permissions) === JSON.stringify(was.permissions) && next.role === was.role && JSON.stringify(next.services) === JSON.stringify(was.services)) return;
      this.user.set(next);
      write(USER_KEY, JSON.stringify(next));
      // The platform's owner lands on the platform, not on a picker; and the open service must still be one the person has.
      if (next.role.toLowerCase() === 'super_admin' && !was.services.includes('platform') && next.services.includes('platform')) {
        this.service.set('platform');
        this.needsPick.set(false);
        write(PICK_KEY, null);
        write(SERVICE_KEY, 'platform');
      } else if (!next.services.includes(this.service()) && next.services.length) {
        this.service.set(next.services[0]);
        write(SERVICE_KEY, next.services[0]);
      }
    } catch {
      // offline or signed out meanwhile: keep what is known
    }
  }

  /** Does the signed-in person have this right? (`__all__` is the owner's "everything".) */
  can(permission: string): boolean {
    const p = this.user()?.permissions ?? [];
    return p.includes('__all__') || p.includes(permission);
  }

  /** The business admin (the owner): the person the phone's whole dashboard and menu are made for. */
  isBusinessAdmin(): boolean {
    const role = (this.user()?.role ?? '').toLowerCase();

    return role === 'admin' || role === 'administrator';
  }

  /** The platform's own owner: runs the businesses, the people, the plans and the texts of everyone. */
  isSuperAdmin(): boolean {
    return (this.user()?.role ?? '').toLowerCase() === 'super_admin';
  }

  /** Working where things are sold and owed: a shop, depot or salon (the same sales engine, so the same pages). */
  sells(): boolean {
    return this.service() === 'inventory' || this.service() === 'salon';
  }

  canAny(...permissions: string[]): boolean {
    return permissions.some((p) => this.can(p));
  }

  /** Does the person work in this service? */
  works(service: ServiceName): boolean {
    return (this.user()?.services ?? []).includes(service);
  }

  switchService(service: ServiceName): void {
    if (!this.works(service)) return;
    this.service.set(service);
    write(SERVICE_KEY, service);
  }

  /** The person chose a service in the picker: open it, and do not ask again until the next sign-in. */
  pick(service: ServiceName): void {
    this.switchService(service);
    this.needsPick.set(false);
    write(PICK_KEY, null);
  }

  /** Sign out here at once; tell the server too (so the token stops working), but never wait on it. */
  /** The person chose their own password: the first-password step is over. */
  passwordChanged(): void {
    const u = this.user();
    if (!u) return;
    const next = { ...u, mustChangePassword: false };
    this.user.set(next);
    write(USER_KEY, JSON.stringify(next));
  }

  logout(goToLogin = true): void {
    if (this.token()) {
      this.http.post(`${environment.apiUrl}/auth/logout`, {}).subscribe({ error: () => undefined });
    }
    this.clear();
    if (goToLogin) void this.router.navigate(['/login']);
  }

  /** Forget the session without telling the server (it already said the token is no good). */
  clear(): void {
    this.token.set(null);
    this.user.set(null);
    write(TOKEN_KEY, null);
    write('last_activity', null);
    write(USER_KEY, null);
    write(SERVICE_KEY, null);
    write(PICK_KEY, null);
    this.needsPick.set(false);
    this.subscription.set(null);
    this.blocked.set(false);
  }
}

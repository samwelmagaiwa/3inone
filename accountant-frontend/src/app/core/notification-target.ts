import { AppNotification } from './models';

/** Where a message of the bell leads: the page to open and what to show there, or that only the phone app handles it. */
export interface NotificationTarget {
  path: string;
  /** Read by the page: `focus` is the row to bring into view and mark (an expense, a request to undo a sale). */
  query?: Record<string, string>;
}

/** Kinds that only the phone app has a screen for (the web says so instead of going nowhere). */
export const PHONE_ONLY_NOTIFICATIONS = new Set([
  'salon_dayoff_request',
  'salon_device_request',
  'salon_device_mismatch',
  'salon_complaint',
  'write_off_pending',
  'write_off_decided',
]);

const id = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v));

/**
 * The page where what a message asks for is done: an expense waiting for approval opens Expenses at that expense, a request to delete
 * or return a sale opens Sales at that request, a booking opens the diary, and so on. Null: there is nothing to open (or only the
 * phone app has the page).
 */
export function notificationTarget(n: Pick<AppNotification, 'type' | 'data'>): NotificationTarget | null {
  const d = (n.data ?? {}) as Record<string, unknown>;
  const focus = (v: unknown): NotificationTarget['query'] => (id(v) ? { focus: id(v)! } : undefined);

  switch (n.type) {
    case 'salon_expense_pending':
      return { path: '/expenses', query: focus(d['expense_id']) };
    case 'return_pending':
      return { path: '/sales', query: focus(d['sale_return_id']) };
    case 'return_decided':
      return { path: '/sales' };
    case 'salon_new_booking':
    case 'salon_online_booking':
      return { path: '/appointments' };
    case 'salon_payout':
      return { path: '/payroll' };
    case 'salon_branch_low_stock':
      return { path: '/branch-stock' };
    case 'salon_cash_discrepancy':
    case 'salon_book_difference':
      return { path: '/cashbook' };
    // the platform's owner (the bell is made from what waits for them: see the shell)
    case 'sa_registration':
      return { path: '/admin/registrations', query: id(d['q']) ? { q: id(d['q'])! } : undefined };
    case 'sa_ending':
    case 'sa_ended':
      return { path: '/admin/businesses', query: id(d['q']) ? { q: id(d['q'])! } : undefined };
    case 'sa_sender':
    case 'sa_sender_down':
      return { path: '/admin/sms-senders', query: id(d['q']) ? { q: id(d['q'])! } : undefined };
    case 'inventory_month_report':
    case 'inventory_target_result':
      return { path: '/dashboard' };
    default:
      return null;
  }
}

/**
 * Bring a row into view and mark it for a moment (the item a message was about). The page calls it once its list is drawn; nothing
 * happens when the row is not on the page.
 */
export function focusRow(selector: string): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.querySelector(selector) as HTMLElement | null;
  if (!el) return false;
  el.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  el.classList.add('is-focus');
  setTimeout(() => el.classList.remove('is-focus'), 4000);

  return true;
}

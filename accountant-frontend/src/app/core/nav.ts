import { AuthService } from './auth.service';
import { gCan, groupHasMember, groupRights } from './groups/groups-rights';

/**
 * Every page of the app, with who may open it. The sidebar, the page guards, the search box and the "where do I start" redirect all
 * read this one list, so a person is never shown a page they cannot open (or able to open one that is not shown).
 * The server enforces the same rights; this keeps the screens honest.
 */
export interface NavItem {
  key: 'dashboard' | 'kind_services' | 'kind_goods' | 'products' | 'sales' | 'credit' | 'debts' | 'expenses' | 'branch_stock' | 'branches' | 'staff' | 'sms_usage' | 'departments' | 'branch_team' | 'branch_sales' | 'money' | 'appointments' | 'stylists' | 'reports' | 'cashbook' | 'rebook' | 'feedback' | 'team' | 'payroll' | 'late' | 'export' | 'business' | 'salon_settings' | 'assistant' | 'g_me' | 'g_my_loans' | 'g_my_dividends' | 'g_my_welfare' | 'g_my_hires' | 'g_my_meetings' | 'g_my_votings' | 'g_my_projects' | 'g_dashboard' | 'g_members' | 'g_payments' | 'g_contributions' | 'g_loans' | 'g_welfare' | 'g_expenses' | 'g_dividends' | 'g_assets' | 'g_projects' | 'g_meetings' | 'g_votings' | 'g_reports' | 'g_settings' | 'sa_dashboard' | 'sa_registrations' | 'sa_businesses' | 'sa_users' | 'sa_prices' | 'sa_senders' | 'sa_sms' | 'sa_backup' | 'sa_platform' | 'sa_settings';
  path: string;
  labelKey: string;
  hintKey: string;
  /** The label to use while working in the salon, when it differs ("Services & goods"). */
  salonLabelKey?: string;
  group: 'overview' | 'money' | 'help' | 'sa_main' | 'sa_business' | 'sa_people' | 'sa_sms' | 'sa_system';
  /** An SVG path (24x24, stroke icon). */
  icon: string;
  allowed: (auth: AuthService) => boolean;
}

/** A member's own section: for someone in the group who, as they look now, holds no leader right (an ordinary member, or a leader with ME on). */
const memberSection = (a: AuthService): boolean => a.service() === 'groups' && groupHasMember() && groupRights().size === 0;

export const NAV: NavItem[] = [
  {
    key: 'dashboard',
    path: '/dashboard',
    labelKey: 'nav.dashboard',
    salonLabelKey: 'nav.dashboard.salon',
    hintKey: 'nav.dashboard.hint',
    group: 'overview',
    icon: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6',
    // The month's figures: the salon has them too (the same report the phone shows its owner), so an accountant working in a salon is not left with an empty app.
    // the dashboard is its own switch (no longer the reports right)
    allowed: (a) => a.sells() && a.can('inv_view_dashboard'),
  },
  {
    // The salon's services on their own page, under its dashboard (which stays as it is): what they sold, the expenses of every unit
    // except the Shop, and the cash in hand. The owner and the accountant: the reports right, as the dashboard.
    key: 'kind_services',
    path: '/salon/services-details',
    labelKey: 'nav.kind_services',
    hintKey: 'nav.kind_services.hint',
    group: 'overview',
    icon: 'M6 9a3 3 0 100-6 3 3 0 000 6zm0 12a3 3 0 100-6 3 3 0 000 6zM20 4L8.12 15.88M14.47 14.48L20 20M8.12 8.12L12 12',
    allowed: (a) => a.service() === 'salon' && a.can('inv_view_kind_details'),
  },
  {
    // ... and its goods: what they sold, their stock, the Shop unit's expenses and the cash in hand.
    key: 'kind_goods',
    path: '/salon/goods-details',
    labelKey: 'nav.kind_goods',
    hintKey: 'nav.kind_goods.hint',
    group: 'overview',
    icon: 'M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z',
    allowed: (a) => a.service() === 'salon' && a.can('inv_view_kind_details'),
  },
  {
    key: 'products',
    path: '/products',
    labelKey: 'nav.products',
    salonLabelKey: 'nav.products.salon',
    hintKey: 'nav.products.hint',
    group: 'overview',
    icon: 'M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4',
    // The same as the mobile app's Products section: whoever may see products (a sales officer, an accountant, ...).
    allowed: (a) => a.sells() && a.can('inv_view_products'),
  },
  {
    key: 'sales',
    path: '/sales',
    labelKey: 'nav.sales',
    hintKey: 'nav.sales.hint',
    group: 'money',
    icon: 'M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z',
    // The server opens the sales list only to inv_create_sales (and so does the mobile app's Sales section): offering it to anyone else would only show an error.
    allowed: (a) => a.sells() && a.can('inv_create_sales'),
  },
  {
    key: 'late',
    path: '/late',
    labelKey: 'nav.late',
    hintKey: 'nav.late.hint',
    group: 'money',
    icon: 'M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z',
    // The owner (payroll) and the accountant, who keeps the till where this money comes in (the daily cash). Paying out stays the owner's.
    allowed: (a) => a.service() === 'salon' && (a.can('inv_salon_payroll') || a.can('inv_view_cash')),
  },
  {
    key: 'credit',
    path: '/customers',
    labelKey: 'nav.credit',
    hintKey: 'nav.credit.hint',
    group: 'money',
    icon: 'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z',
    // The mobile app's "Customers & credit": the same right (and the same server routes) as the debts page.
    allowed: (a) => a.sells() && a.can('inv_view_credit'),
  },
  {
    key: 'debts',
    path: '/debts',
    labelKey: 'nav.debts',
    hintKey: 'nav.debts.hint',
    group: 'money',
    icon: 'M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z',
    allowed: (a) => a.sells() && a.can('inv_view_credit'),
  },
  {
    key: 'expenses',
    path: '/expenses',
    labelKey: 'nav.expenses',
    hintKey: 'nav.expenses.hint',
    group: 'money',
    icon: 'M9 14l6-6m-5.5.5h.01m4.99 5h.01M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16l3.5-2 3.5 2 3.5-2 3.5 2z',
    allowed: (a) => a.sells() && a.canAny('inv_view_expenses', 'inv_manage_expenses'),
  },
  {
    key: 'branch_stock',
    path: '/branch-stock',
    labelKey: 'nav.branch_stock',
    hintKey: 'nav.branch_stock.hint',
    group: 'overview',
    icon: 'M3 7l9-4 9 4M4 7v10l8 4 8-4V7M12 11v10',
    // As on the mobile app: whoever runs the settings or reads the reports sees (and moves) the goods held by each branch.
    // In a salon it is a section of its own, which the owner switches on for each person (the server refuses it otherwise).
    allowed: (a) => a.sells() && (a.service() === 'salon' ? a.can('inv_salon_branch_stock') : a.canAny('inv_manage_settings', 'inv_view_reports')),
  },
  {
    key: 'branches',
    path: '/branches',
    labelKey: 'nav.branches',
    hintKey: 'nav.branches.hint',
    group: 'overview',
    icon: 'M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6',
    allowed: (a) => a.sells() && a.can('inv_manage_settings'),
  },
  {
    key: 'staff',
    path: '/staff',
    labelKey: 'nav.staff',
    hintKey: 'nav.staff.hint',
    group: 'overview',
    icon: 'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z',
    // Only the business owner registers people (the server refuses anyone else), in a salon, shop or depot.
    allowed: (a) => a.isBusinessAdmin() && a.sells(),
  },
  {
    key: 'departments',
    path: '/departments',
    labelKey: 'nav.departments',
    hintKey: 'nav.departments.hint',
    group: 'money',
    icon: 'M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10',
    // The salon's units: what each brought in, spent and earned (the reports right), the units themselves (settings) and putting the
    // services in them (products). The server checks each again.
    allowed: (a) => a.service() === 'salon' && a.canAny('inv_view_reports', 'inv_manage_settings', 'inv_manage_products'),
  },
  {
    key: 'sms_usage',
    path: '/sms-usage',
    labelKey: 'nav.sms',
    hintKey: 'nav.sms.hint',
    group: 'overview',
    icon: 'M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z',
    // The business owner's SMS counter (the phone's ⋮ menu): only the owner, as on the phone (the server checks again).
    allowed: (a) => a.isBusinessAdmin() && a.sells(),
  },
  {
    key: 'branch_team',
    path: '/branch-team',
    labelKey: 'nav.branch_team',
    hintKey: 'nav.branch_team.hint',
    group: 'overview',
    icon: 'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z',
    allowed: (a) => a.sells() && a.can('inv_manage_settings'),
  },
  {
    key: 'branch_sales',
    path: '/branch-sales',
    labelKey: 'nav.branch_sales',
    hintKey: 'nav.branch_sales.hint',
    group: 'overview',
    icon: 'M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z',
    allowed: (a) => a.sells() && (a.service() === 'salon' ? a.can('inv_salon_branch_sales') : a.can('inv_view_reports')),
  },
  {
    key: 'appointments',
    path: '/appointments',
    labelKey: 'nav.ph.appointments',
    hintKey: 'nav.appointments.hint',
    group: 'overview',
    icon: 'M8 7V3m8 4V3M5 11h14M5 5h14a2 2 0 012 2v12a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2z',
    allowed: (a) => a.service() === 'salon' && a.can('inv_salon_appointments'),
  },
  {
    key: 'stylists',
    path: '/stylists',
    labelKey: 'nav.ph.stylists',
    hintKey: 'nav.stylists.hint',
    group: 'overview',
    icon: 'M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z',
    allowed: (a) => a.service() === 'salon' && a.can('inv_salon_stylists'),
  },
  {
    key: 'reports',
    path: '/reports',
    labelKey: 'nav.ph.reports',
    hintKey: 'nav.reports.hint',
    group: 'overview',
    icon: 'M9 17v-6m4 6V7m4 10v-3M5 21h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v14a2 2 0 002 2z',
    allowed: (a) => a.service() === 'salon' && a.can('inv_salon_reports'),
  },
  {
    key: 'cashbook',
    path: '/cashbook',
    labelKey: 'nav.cashbook',
    hintKey: 'nav.cashbook.hint',
    group: 'money',
    icon: 'M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z',
    allowed: (a) => a.service() === 'salon' && a.can('inv_salon_cashbook'),
  },
  {
    key: 'rebook',
    path: '/rebook',
    labelKey: 'nav.ph.rebook',
    hintKey: 'nav.rebook.hint',
    group: 'overview',
    icon: 'M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15',
    allowed: (a) => a.service() === 'salon' && a.can('inv_salon_rebook'),
  },
  {
    // what clients said after a visit (the link in their text), how each stylist is rated, and closing complaints
    key: 'feedback',
    path: '/feedback',
    labelKey: 'nav.ph.feedback',
    hintKey: 'nav.feedback.hint',
    group: 'overview',
    icon: 'M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z',
    allowed: (a) => a.service() === 'salon' && a.can('inv_salon_feedback'),
  },
  {
    key: 'team',
    path: '/team',
    labelKey: 'nav.ph.team',
    hintKey: 'nav.team.hint',
    group: 'overview',
    icon: 'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z',
    allowed: (a) => a.service() === 'salon' && a.can('inv_salon_team'),
  },
  {
    key: 'payroll',
    path: '/payroll',
    labelKey: 'nav.payroll',
    hintKey: 'nav.payroll.hint',
    group: 'money',
    icon: 'M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z',
    allowed: (a) => a.service() === 'salon' && a.can('inv_salon_payroll'),
  },
  {
    key: 'export',
    path: '/export',
    labelKey: 'nav.export',
    hintKey: 'nav.export.hint',
    group: 'money',
    icon: 'M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12',
    allowed: (a) => a.service() === 'salon' && a.can('inv_salon_export'),
  },
  {
    key: 'business',
    path: '/business',
    labelKey: 'nav.ph.business',
    hintKey: 'nav.business.hint',
    group: 'overview',
    icon: 'M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6',
    allowed: (a) => a.service() === 'salon' && a.can('inv_manage_settings'),
  },
  {
    key: 'salon_settings',
    path: '/salon-settings',
    labelKey: 'nav.ph.settings',
    hintKey: 'nav.salon.settings.hint',
    group: 'overview',
    icon: 'M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4',
    allowed: (a) => a.service() === 'salon' && a.can('inv_manage_settings'),
  },
  {
    key: 'money',
    path: '/money',
    labelKey: 'nav.ph.money',
    hintKey: 'nav.money.hint',
    group: 'money',
    icon: 'M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
    allowed: (a) => a.service() === 'salon' && a.can('inv_salon_money'),
  },
  // ---- Groups (Vikundi): each page for whoever holds its right in the group (the business admin holds them all)
  {
    key: 'g_dashboard',
    path: '/groups/dashboard',
    labelKey: 'nav.g.dashboard',
    hintKey: 'nav.g.dashboard.hint',
    group: 'overview',
    icon: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6',
    allowed: (a) => a.service() === 'groups' && gCan('view_members', 'view_finance'),
  },
  {
    key: 'g_me',
    path: '/groups/me',
    labelKey: 'nav.g.me',
    hintKey: 'nav.g.me.hint',
    group: 'overview',
    icon: 'M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z',
    // Everyone in the group with a member record: their own account (with ME on, the whole menu).
    allowed: (a) => a.service() === 'groups' && groupHasMember(),
  },
  // ---- what an ordinary member has on the phone, each its own page (a leader sees them with ME on; without it their own pages cover these)
  {
    key: 'g_my_loans',
    path: '/groups/me/loans',
    labelKey: 'nav.g.my.loans',
    hintKey: 'nav.g.my.loans.hint',
    group: 'money',
    icon: 'M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z',
    allowed: memberSection,
  },
  {
    key: 'g_my_dividends',
    path: '/groups/me/dividends',
    labelKey: 'nav.g.my.dividends',
    hintKey: 'nav.g.my.dividends.hint',
    group: 'money',
    icon: 'M9 7h6m0 10v-3m-3 3h.01M9 17h.01M9 14h.01M12 14h.01M15 11h.01M12 11h.01M9 11h.01M7 21h10a2 2 0 002-2V5a2 2 0 00-2-2H7a2 2 0 00-2 2v14a2 2 0 002 2z',
    allowed: memberSection,
  },
  {
    key: 'g_my_welfare',
    path: '/groups/me/welfare',
    labelKey: 'nav.g.my.welfare',
    hintKey: 'nav.g.my.welfare.hint',
    group: 'money',
    icon: 'M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z',
    allowed: memberSection,
  },
  {
    key: 'g_my_hires',
    path: '/groups/me/hires',
    labelKey: 'nav.g.my.hires',
    hintKey: 'nav.g.my.hires.hint',
    group: 'money',
    icon: 'M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4',
    allowed: memberSection,
  },
  {
    key: 'g_my_meetings',
    path: '/groups/me/meetings',
    labelKey: 'nav.g.my.meetings',
    hintKey: 'nav.g.my.meetings.hint',
    group: 'overview',
    icon: 'M8 7V3m8 4V3M5 11h14M5 5h14a2 2 0 012 2v12a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2z',
    allowed: memberSection,
  },
  {
    key: 'g_my_votings',
    path: '/groups/me/votings',
    labelKey: 'nav.g.my.votings',
    hintKey: 'nav.g.my.votings.hint',
    group: 'overview',
    icon: 'M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z',
    allowed: memberSection,
  },
  {
    key: 'g_my_projects',
    path: '/groups/me/projects',
    labelKey: 'nav.g.my.projects',
    hintKey: 'nav.g.my.projects.hint',
    group: 'overview',
    icon: 'M9 17v-6m4 6V7m4 10v-3M5 21h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v14a2 2 0 002 2z',
    allowed: memberSection,
  },
  {
    key: 'g_members',
    path: '/groups/members',
    labelKey: 'nav.g.members',
    hintKey: 'nav.g.members.hint',
    group: 'overview',
    icon: 'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z',
    allowed: (a) => a.service() === 'groups' && gCan('view_members'),
  },
  {
    key: 'g_payments',
    path: '/groups/payments',
    labelKey: 'nav.g.payments',
    hintKey: 'nav.g.payments.hint',
    group: 'money',
    icon: 'M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z',
    allowed: (a) => a.service() === 'groups' && gCan('view_finance', 'verify_payments', 'record_payments'),
  },
  {
    key: 'g_contributions',
    path: '/groups/contributions',
    labelKey: 'nav.g.contributions',
    hintKey: 'nav.g.contributions.hint',
    group: 'money',
    icon: 'M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
    allowed: (a) => a.service() === 'groups' && gCan('view_finance', 'manage_contributions', 'record_payments'),
  },
  {
    key: 'g_loans',
    path: '/groups/loans',
    labelKey: 'nav.g.loans',
    hintKey: 'nav.g.loans.hint',
    group: 'money',
    icon: 'M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z',
    allowed: (a) => a.service() === 'groups' && gCan('view_loans'),
  },
  {
    key: 'g_welfare',
    path: '/groups/welfare',
    labelKey: 'nav.g.welfare',
    hintKey: 'nav.g.welfare.hint',
    group: 'money',
    icon: 'M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z',
    allowed: (a) => a.service() === 'groups' && gCan('view_benefits', 'manage_settings'),
  },
  {
    key: 'g_expenses',
    path: '/groups/expenses',
    labelKey: 'nav.g.expenses',
    hintKey: 'nav.g.expenses.hint',
    group: 'money',
    icon: 'M9 14l6-6m-5.5.5h.01m4.99 5h.01M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16l3.5-2 3.5 2 3.5-2 3.5 2z',
    allowed: (a) => a.service() === 'groups' && gCan('view_expenses', 'request_expenses'),
  },
  {
    key: 'g_dividends',
    path: '/groups/dividends',
    labelKey: 'nav.g.dividends',
    hintKey: 'nav.g.dividends.hint',
    group: 'money',
    icon: 'M9 7h6m0 10v-3m-3 3h.01M9 17h.01M9 14h.01M12 14h.01M15 11h.01M12 11h.01M9 11h.01M7 21h10a2 2 0 002-2V5a2 2 0 00-2-2H7a2 2 0 00-2 2v14a2 2 0 002 2z',
    allowed: (a) => a.service() === 'groups' && gCan('prepare_dividends', 'approve_dividends', 'view_finance'),
  },
  {
    key: 'g_assets',
    path: '/groups/assets',
    labelKey: 'nav.g.assets',
    hintKey: 'nav.g.assets.hint',
    group: 'overview',
    icon: 'M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4',
    allowed: (a) => a.service() === 'groups' && gCan('manage_assets', 'view_finance'),
  },
  {
    key: 'g_projects',
    path: '/groups/projects',
    labelKey: 'nav.g.projects',
    hintKey: 'nav.g.projects.hint',
    group: 'overview',
    icon: 'M9 17v-6m4 6V7m4 10v-3M5 21h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v14a2 2 0 002 2z',
    allowed: (a) => a.service() === 'groups' && gCan('view_projects', 'recommend_projects', 'approve_projects', 'manage_projects'),
  },
  {
    key: 'g_meetings',
    path: '/groups/meetings',
    labelKey: 'nav.g.meetings',
    hintKey: 'nav.g.meetings.hint',
    group: 'overview',
    icon: 'M8 7V3m8 4V3M5 11h14M5 5h14a2 2 0 012 2v12a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2z',
    allowed: (a) => a.service() === 'groups' && gCan('call_meetings', 'record_meetings', 'approve_minutes', 'post_announcements', 'send_texts'),
  },
  {
    key: 'g_votings',
    path: '/groups/votings',
    labelKey: 'nav.g.votings',
    hintKey: 'nav.g.votings.hint',
    group: 'overview',
    icon: 'M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z',
    allowed: (a) => a.service() === 'groups' && gCan('manage_votings', 'view_voting_reports', 'publish_voting_results'),
  },
  {
    key: 'g_reports',
    path: '/groups/reports',
    labelKey: 'nav.g.reports',
    hintKey: 'nav.g.reports.hint',
    group: 'money',
    icon: 'M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4',
    allowed: (a) => a.service() === 'groups' && gCan('view_finance', 'view_members'),
  },
  {
    key: 'g_settings',
    path: '/groups/settings',
    labelKey: 'nav.g.settings',
    hintKey: 'nav.g.settings.hint',
    group: 'overview',
    icon: 'M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4',
    allowed: (a) => a.service() === 'groups' && gCan('manage_settings', 'manage_offices', 'manage_payment_methods', 'view_audit', 'manage_members'),
  },
  // ---- the platform (the super admin): every control the phone's super admin has, in five parts of the menu
  {
    key: 'sa_dashboard',
    path: '/admin/dashboard',
    labelKey: 'nav.sa.dashboard',
    hintKey: 'nav.sa.dashboard.hint',
    group: 'sa_main',
    icon: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6',
    allowed: (a) => a.service() === 'platform' && a.isSuperAdmin(),
  },
  {
    key: 'sa_registrations',
    path: '/admin/registrations',
    labelKey: 'nav.sa.registrations',
    hintKey: 'nav.sa.registrations.hint',
    group: 'sa_business',
    icon: 'M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z',
    allowed: (a) => a.service() === 'platform' && a.isSuperAdmin(),
  },
  {
    key: 'sa_businesses',
    path: '/admin/businesses',
    labelKey: 'nav.sa.businesses',
    hintKey: 'nav.sa.businesses.hint',
    group: 'sa_business',
    icon: 'M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6',
    allowed: (a) => a.service() === 'platform' && a.isSuperAdmin(),
  },
  {
    key: 'sa_prices',
    path: '/admin/prices',
    labelKey: 'nav.sa.prices',
    hintKey: 'nav.sa.prices.hint',
    group: 'sa_business',
    icon: 'M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z',
    allowed: (a) => a.service() === 'platform' && a.isSuperAdmin(),
  },
  {
    key: 'sa_users',
    path: '/admin/users',
    labelKey: 'nav.sa.users',
    hintKey: 'nav.sa.users.hint',
    group: 'sa_people',
    icon: 'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z',
    allowed: (a) => a.service() === 'platform' && a.isSuperAdmin(),
  },
  {
    key: 'sa_senders',
    path: '/admin/sms-senders',
    labelKey: 'nav.sa.senders',
    hintKey: 'nav.sa.senders.hint',
    group: 'sa_sms',
    icon: 'M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z',
    allowed: (a) => a.service() === 'platform' && a.isSuperAdmin(),
  },
  {
    key: 'sa_sms',
    path: '/admin/sms',
    labelKey: 'nav.sa.sms',
    hintKey: 'nav.sa.sms.hint',
    group: 'sa_sms',
    icon: 'M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z',
    allowed: (a) => a.service() === 'platform' && a.isSuperAdmin(),
  },
  {
    key: 'sa_backup',
    path: '/admin/backup',
    labelKey: 'nav.sa.backup',
    hintKey: 'nav.sa.backup.hint',
    group: 'sa_system',
    icon: 'M3 15a4 4 0 004 4h9a5 5 0 10-.1-9.999 5.002 5.002 0 10-9.78 2.096A4.001 4.001 0 003 15z',
    allowed: (a) => a.service() === 'platform' && a.isSuperAdmin(),
  },
  {
    key: 'sa_platform',
    path: '/admin/platform',
    labelKey: 'nav.sa.platform',
    hintKey: 'nav.sa.platform.hint',
    group: 'sa_system',
    icon: 'M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z',
    allowed: (a) => a.service() === 'platform' && a.isSuperAdmin(),
  },
  {
    key: 'sa_settings',
    path: '/admin/settings',
    labelKey: 'nav.sa.settings',
    hintKey: 'nav.sa.settings.hint',
    group: 'sa_system',
    icon: 'M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4',
    allowed: (a) => a.service() === 'platform' && a.isSuperAdmin(),
  },
  {
    key: 'assistant',
    path: '/assistant',
    labelKey: 'nav.assistant',
    hintKey: 'nav.assistant.hint',
    group: 'help',
    // a sparkle: the AI mark
    icon: 'M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z',
    // Everyone who is signed in: the server decides what it may read for them, and how-to help needs no data at all.
    allowed: (a) => !!a.user(),
  },
];

/**
 * The phone's menus that the web app does not have yet: the business admin sees them in the menu, marked as "on the phone", so the whole
 * menu is in view and nothing seems missing. Each one is shown only to someone who holds its right.
 */
export interface PhoneOnly {
  key: string;
  labelKey: string;
  icon: string;
  right: string;
}

export const PHONE_ONLY: PhoneOnly[] = [
  { key: 'queue', labelKey: 'nav.ph.queue', right: 'inv_salon_walkins', icon: 'M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z' },
  { key: 'insights', labelKey: 'nav.ph.insights', right: 'inv_salon_insights', icon: 'M13 7h8m0 0v8m0-8l-8 8-4-4-6 6' },
  { key: 'equipment', labelKey: 'nav.ph.equipment', right: 'inv_salon_equipment', icon: 'M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z' },
  { key: 'offers', labelKey: 'nav.ph.offers', right: 'inv_manage_settings', icon: 'M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z' },
];

/** The phone-only menus this person would see in the menu: the business admin of a salon, for the rights held. */
export function phoneOnlyPages(auth: AuthService): PhoneOnly[] {
  if (!auth.isBusinessAdmin() || auth.service() !== 'salon') return [];

  return PHONE_ONLY.filter((p) => auth.can(p.right));
}

/** The pages this person may open, in sidebar order. */
export function allowedPages(auth: AuthService): NavItem[] {
  return NAV.filter((n) => n.allowed(auth));
}

/** Where a person lands: the first page they may open, or the "nothing here yet" page. */
export function homePath(auth: AuthService): string {
  // The platform (the super admin): its own dashboard.
  if (auth.service() === 'platform') return '/admin/dashboard';
  // Groups: its rights come from the group (/groups/me), loaded by the /groups start page, which then opens the first page they allow.
  if (auth.service() === 'groups') return '/groups';
  // The accountant and the business admin start on the dashboard (the accountant's month, the owner's whole dashboard), whatever else the menu
  // offers first. Everyone else starts on the first page their rights open.
  const dashboard = NAV.find((p) => p.key === 'dashboard');
  if ((auth.user()?.role === 'accountant' || auth.isBusinessAdmin()) && dashboard?.allowed(auth)) return '/dashboard';
  // (the assistant is for everyone, so it never counts as "their first page": someone with no page still lands on the explanation)
  return allowedPages(auth).find((p) => p.key !== 'assistant')?.path ?? '/welcome';
}

/** Where "/" leads after sign-in: the picker for someone with several services, else their first page. */
export function startPath(auth: AuthService): string {
  return auth.needsPick() ? '/services' : homePath(auth);
}

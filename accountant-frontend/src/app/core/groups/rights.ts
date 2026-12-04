/**
 * Every right a Groups (Vikundi) leader can hold (App\Support\Groups\GroupOffices::RIGHTS), in the areas the permissions table shows
 * them in. The words are in texts.ts as 'g.perm.<right>' and the area names as 'g.perm.g.<area>'.
 */
export const G_RIGHT_AREAS: { area: string; rights: string[] }[] = [
  { area: 'members', rights: ['view_members', 'manage_members', 'approve_members', 'view_sensitive', 'manage_offices'] },
  { area: 'money', rights: ['view_finance', 'record_payments', 'verify_payments', 'reverse_payments', 'verify_own_payments', 'correct_records', 'record_payouts', 'manage_payment_methods'] },
  { area: 'contributions', rights: ['manage_contributions', 'grant_exemptions'] },
  { area: 'loans', rights: ['view_loans', 'recommend_loans', 'approve_loans'] },
  { area: 'welfare', rights: ['view_benefits', 'approve_benefits'] },
  { area: 'spending', rights: ['request_expenses', 'view_expenses', 'approve_expenses'] },
  { area: 'assets', rights: ['manage_assets', 'decide_hire_charges'] },
  { area: 'dividends', rights: ['prepare_dividends', 'approve_dividends'] },
  { area: 'meetings', rights: ['call_meetings', 'record_meetings', 'approve_minutes', 'post_announcements', 'send_texts'] },
  { area: 'projects', rights: ['view_projects', 'manage_projects', 'recommend_projects', 'approve_projects'] },
  { area: 'votings', rights: ['manage_votings', 'publish_voting_results', 'view_voting_reports'] },
  { area: 'settings', rights: ['manage_settings', 'view_audit'] },
];

/** Every right, once. */
export const G_ALL_RIGHTS: string[] = G_RIGHT_AREAS.flatMap((a) => a.rights);

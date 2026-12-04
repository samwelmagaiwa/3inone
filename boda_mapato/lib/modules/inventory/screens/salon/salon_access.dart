import 'package:flutter/widgets.dart';
import 'package:provider/provider.dart';

import '../../../../models/login_response.dart';
import '../../../../providers/auth_provider.dart';

/// Who may see the salon's money: what the business earned and spent, and what each person is paid. Whoever holds the
/// "reports" right: the owner and the accountant by default, plus anyone the owner gave it to on the access-rights screen;
/// an ordinary stylist sees their own commission on the Stylists page and nothing else. (The server decides the same way:
/// this only decides what is shown.)
bool canSeeSalonMoney(final UserData? user) {
  if (user == null) return false;
  if (user.isSuperAdmin || user.fullAccess) return true;

  // someone who keeps the books: any of the office rights (the reports switch alone used to decide; each is its own switch now)
  return <String>['inv_view_reports', 'inv_view_dashboard', 'inv_view_kind_details', 'inv_view_monthly_report', 'inv_manage_settings']
      .any(user.access.has);
}

/// [canSeeSalonMoney] for the person signed in, where there is one (a screen built without sign-in shows no money).
bool canSeeSalonMoneyHere(final BuildContext context) {
  try {
    return canSeeSalonMoney(context.watch<AuthProvider>().user);
  } on ProviderNotFoundException {
    return false;
  }
}

/// May the person signed in see how the money came in (cash, mobile money, bank) on the dashboard? A right of its own (the cashbook's), on
/// for the owner and off for an accountant until the owner gives it. A screen built without sign-in (a test) shows it.
bool canSeeMoneyReceivedHere(final BuildContext context) {
  try {
    final UserData? user = context.watch<AuthProvider>().user;
    if (user == null) return false;

    return user.isSuperAdmin || user.fullAccess || user.access.has('inv_salon_cashbook');
  } on ProviderNotFoundException {
    return true;
  }
}

/// May the person signed in see the salon's profit (the month's report with its target)? The profit right: the owner's, given to an
/// accountant only if the owner switches it on.
bool canSeeSalonProfitHere(final BuildContext context) {
  try {
    final UserData? user = context.watch<AuthProvider>().user;
    if (user == null) return false;

    return user.isSuperAdmin || user.fullAccess || user.access.has('inv_salon_profit');
  } on ProviderNotFoundException {
    return false;
  }
}

/// The people who do the work themselves (the same list as User::STYLIST_ROLES on the server). lash_makeup_artist is the old
/// joined role, kept for the people who still have it.
const List<String> salonWorkRoles = <String>['hair_stylist', 'nail_technician', 'lash_makeup_artist', 'lash_artist', 'makeup_artist', 'spa_therapist'];

/// The people who do the work themselves: hair, nails, lashes, makeup, spa. They see their own
/// diary and income; booking is for the reception and the owner. (The server enforces it; this decides what is shown.)
bool isStylistRole(final UserData? user) => user != null && salonWorkRoles.contains(user.role.toLowerCase());

bool isStylistHere(final BuildContext context, {final bool listen = true}) {
  try {
    return isStylistRole(listen ? context.watch<AuthProvider>().user : context.read<AuthProvider>().user);
  } on ProviderNotFoundException {
    return false;
  }
}

/// The four attendance rights a business admin hands out on the access screen: approve staff phones, offices and the places people are measured
/// from, the log of every check, and the on/off switch.
const List<String> kAttendanceRights = <String>['inv_salon_devices', 'inv_salon_offices', 'inv_salon_attendance_log', 'inv_salon_attendance_policy'];

/// Which of [kAttendanceRights] the person signed in holds (the owner and managers hold all four; others only what they were given).
Set<String> attendanceRightsOf(final UserData? user) {
  if (user == null) return <String>{};
  if (user.isSuperAdmin || user.fullAccess) return kAttendanceRights.toSet();

  return kAttendanceRights.where(user.access.has).toSet();
}

/// [attendanceRightsOf] for the person signed in. A screen built without sign-in (a test) holds none.
Set<String> attendanceRightsHere(final BuildContext context, {final bool listen = true}) {
  try {
    return attendanceRightsOf(listen ? context.watch<AuthProvider>().user : context.read<AuthProvider>().user);
  } on ProviderNotFoundException {
    return <String>{};
  }
}

/// Does the person signed in hold at least one attendance right (so the way into Devices and offices is shown)?
bool canManageDevicesHere(final BuildContext context) => attendanceRightsHere(context).isNotEmpty;

/// The business admin (the owner) controls the staff and does not start work: attendance is the staff's, and the owner reads from it who came
/// to work and who did not. (The server refuses the owner's own start too.)
bool isBusinessAdminRole(final String? role) => const <String>['admin', 'administrator', 'super_admin'].contains((role ?? '').toLowerCase());

bool isBusinessAdminHere(final BuildContext context) {
  try {
    return isBusinessAdminRole(context.watch<AuthProvider>().user?.role);
  } on ProviderNotFoundException {
    return false;
  }
}

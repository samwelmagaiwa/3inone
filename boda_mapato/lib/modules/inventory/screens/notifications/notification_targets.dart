import 'package:flutter/material.dart';

import '../../../../constants/theme_constants.dart';
import '../../models/inv_notification.dart';
import '../money/monthly_report_screen.dart';
import '../sales/returns_screen.dart';
import '../salon/appointments_screen.dart';
import '../salon/branch_stock_screen.dart';
import '../salon/cashbook_screen.dart';
import '../salon/devices_admin_screen.dart';
import '../salon/feedback_screen.dart';
import '../salon/payroll_screen.dart';
import '../salon/salon_expenses_screen.dart';
import '../salon/schedule_screen.dart';
import '../salon/shifts_screen.dart';
import '../stock/write_offs_screen.dart';

/// Where a message leads: the screen on which what it asks for is done, and its title.
class NotificationTarget {
  const NotificationTarget(this.title, this.build);

  /// The title in the language chosen.
  final String Function(bool sw) title;
  final Widget Function() build;
}

/// The screen for a message: an expense waiting for approval opens the expenses (the waiting ones on top), a request to undo a sale
/// opens the requests, a booking the diary, a day off asked for the schedule, and so on. Null when there is nothing to open.
NotificationTarget? notificationTarget(final InvNotification n) {
  final String? month = n.data['month']?.toString();
  switch (n.type) {
    case 'salon_expense_pending':
      return NotificationTarget((final bool sw) => sw ? 'Matumizi' : 'Expenses', () => const SalonExpensesScreen());
    case 'return_pending':
    case 'return_decided':
      return NotificationTarget((final bool sw) => sw ? 'Maombi ya mauzo' : 'Sale requests', () => const ReturnsScreen());
    case 'write_off_pending':
    case 'write_off_decided':
      return NotificationTarget((final bool sw) => sw ? 'Bidhaa zilizoharibika' : 'Write-offs', () => const WriteOffsScreen());
    case 'salon_new_booking':
    case 'salon_online_booking':
      return NotificationTarget((final bool sw) => sw ? 'Miadi' : 'Appointments', () => const AppointmentsScreen());
    case 'salon_payout':
      return NotificationTarget((final bool sw) => sw ? 'Mishahara' : 'Payroll', () => const PayrollScreen());
    case 'salon_branch_low_stock':
      return NotificationTarget((final bool sw) => sw ? 'Bidhaa kwa tawi' : 'Goods by branch', () => const BranchStockScreen());
    case 'salon_cash_discrepancy':
      return NotificationTarget((final bool sw) => sw ? 'Zamu' : 'Shifts', () => const ShiftsScreen());
    case 'salon_book_difference':
      return NotificationTarget((final bool sw) => sw ? 'Daftari la fedha' : 'Cash book', () => const CashbookScreen());
    case 'salon_dayoff_request':
      return NotificationTarget((final bool sw) => sw ? 'Ratiba' : 'Schedule', () => const ScheduleScreen());
    case 'salon_device_request':
    case 'salon_device_mismatch':
      return NotificationTarget((final bool sw) => sw ? 'Vifaa' : 'Devices', () => const DevicesAdminScreen());
    case 'salon_complaint':
      return NotificationTarget((final bool sw) => sw ? 'Maoni ya wateja' : 'Client feedback', () => const FeedbackScreen());
    case 'inventory_month_report':
    case 'inventory_target_result':
      return NotificationTarget((final bool sw) => sw ? 'Ripoti ya mwezi' : 'Monthly report', () => MonthlyReportScreen(month: month));
    default:
      return null;
  }
}

/// Open the screen a message leads to (a screen that has its own bar opens as it is; the others under a bar with its title).
Future<void> openNotificationTarget(final BuildContext context, final InvNotification n, {required final bool sw}) async {
  final NotificationTarget? t = notificationTarget(n);
  if (t == null) return;
  final Widget screen = t.build();
  // these draw their own bar; the screens taken from the hubs' tabs do not
  final bool ownBar = screen is MonthlyReportScreen || screen is DevicesAdminScreen || screen is FeedbackScreen;
  await Navigator.of(context).push(MaterialPageRoute<void>(
    builder: (_) => ownBar ? screen : ThemeConstants.buildScaffold(flat: true, title: t.title(sw), body: screen),
  ));
}

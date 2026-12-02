import 'package:boda_mapato/modules/inventory/models/inv_notification.dart';
import 'package:boda_mapato/modules/inventory/screens/money/monthly_report_screen.dart';
import 'package:boda_mapato/modules/inventory/screens/notifications/notification_targets.dart';
import 'package:boda_mapato/modules/inventory/screens/sales/returns_screen.dart';
import 'package:boda_mapato/modules/inventory/screens/salon/appointments_screen.dart';
import 'package:boda_mapato/modules/inventory/screens/salon/salon_expenses_screen.dart';
import 'package:boda_mapato/modules/inventory/screens/salon/schedule_screen.dart';
import 'package:flutter_test/flutter_test.dart';

InvNotification _n(final String type, [final Map<String, dynamic> data = const <String, dynamic>{}]) => InvNotification.fromJson(<String, dynamic>{
      'id': 1, 'type': type, 'title': 't', 'body': 'b', 'data': data, 'created_at': '2026-12-02T10:00:00Z', 'read_at': null,
    });

void main() {
  test('each message opens the screen where it is acted on', () {
    expect(notificationTarget(_n('salon_expense_pending', <String, dynamic>{'expense_id': 33}))!.build(), isA<SalonExpensesScreen>());
    expect(notificationTarget(_n('return_pending', <String, dynamic>{'sale_return_id': 3, 'sale_id': 127}))!.build(), isA<ReturnsScreen>());
    expect(notificationTarget(_n('salon_new_booking', <String, dynamic>{'appointment_id': 9}))!.build(), isA<AppointmentsScreen>());
    expect(notificationTarget(_n('salon_dayoff_request', <String, dynamic>{'request_id': 4}))!.build(), isA<ScheduleScreen>());
    final MonthlyReportScreen report = notificationTarget(_n('inventory_month_report', <String, dynamic>{'month': '2026-11'}))!.build() as MonthlyReportScreen;
    expect(report.month, '2026-11');
    expect(notificationTarget(_n('salon_expense_pending'))!.title(false), 'Expenses');
    expect(notificationTarget(_n('something_new')), isNull);
  });
}

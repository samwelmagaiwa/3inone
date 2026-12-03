import 'package:boda_mapato/modules/inventory/models/late_in_out.dart';
import 'package:boda_mapato/modules/inventory/screens/salon/late_in_out_screen.dart';
import 'package:boda_mapato/modules/inventory/services/salon_api.dart';
import 'package:boda_mapato/services/localization_service.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Late in/out on the phone: the money of the Late in/out services per staff member, and paying them out of it (never more than their
/// balance; not cash needs a reference).
class _Fake extends SalonApi {
  final List<String> asked = <String>[];
  final List<Map<String, dynamic>> paid = <Map<String, dynamic>>[];

  @override
  Future<LateReport> late({required final DateTime from, required final DateTime to}) async {
    asked.add('${from.toIso8601String().substring(0, 10)} ${to.toIso8601String().substring(0, 10)}');
    return LateReport.fromJson(<String, dynamic>{
      'totals': <String, dynamic>{'collected': 6000, 'count': 3, 'paid': 1000, 'balance': 5000},
      'services': <Map<String, dynamic>>[
        <String, dynamic>{'name': 'Nywele ya mkono', 'count': 2, 'amount': 4000},
        <String, dynamic>{'name': 'Kuchambua', 'count': 1, 'amount': 2000},
      ],
      'marked': <Map<String, dynamic>>[
        <String, dynamic>{'name': 'Kuchambua'},
        <String, dynamic>{'name': 'Kutinda nyusi'},
        <String, dynamic>{'name': 'Nywele ya mkono'},
      ],
      'staff': <Map<String, dynamic>>[
        <String, dynamic>{'staff_id': 'a1', 'name': 'Asha', 'services': 3, 'earned': 6000, 'paid': 1000, 'balance': 5000},
      ],
    });
  }

  @override
  Future<void> payLate({required final String staffId, required final double amount, required final DateTime paidOn, required final String method, final String? reference, final String? note}) async {
    paid.add(<String, dynamic>{'staff_id': staffId, 'amount': amount, 'method': method, 'reference': reference});
  }
}

Future<void> _open(WidgetTester t, _Fake api) async {
  final void Function(FlutterErrorDetails)? original = FlutterError.onError;
  FlutterError.onError = (FlutterErrorDetails d) {
    if (d.exceptionAsString().contains('overflowed')) return;
    original?.call(d);
  };
  addTearDown(() => FlutterError.onError = original);
  SharedPreferences.setMockInitialValues(<String, Object>{});
  await LocalizationService.instance.changeLanguage('en');
  t.view.physicalSize = const Size(411, 1400);
  t.view.devicePixelRatio = 1.0;
  addTearDown(t.view.reset);
  await t.pumpWidget(
    ChangeNotifierProvider<LocalizationService>.value(
      value: LocalizationService.instance,
      child: ScreenUtilInit(
        designSize: const Size(411, 1400),
        minTextAdapt: true,
        builder: (_, __) => MaterialApp(home: Scaffold(body: LateInOutScreen(api: api, today: DateTime(2026, 12, 3), mayPay: true))),
      ),
    ),
  );
  for (int i = 0; i < 4; i++) {
    await t.pump(const Duration(milliseconds: 100));
  }
}

Finder _key(String k) => find.byKey(ValueKey<String>(k));

void main() {
  test('every service marked shows, with zero when it was not done', () {
    final LateReport r = LateReport.fromJson(<String, dynamic>{
      'services': <Map<String, dynamic>>[<String, dynamic>{'name': 'Kuchambua', 'count': 1, 'amount': 2000}],
      'marked': <Map<String, dynamic>>[<String, dynamic>{'name': 'Kuchambua'}, <String, dynamic>{'name': 'Kutinda nyusi'}],
    });
    expect(r.tiles.map((LateService s) => '${s.name} ${s.amount.toInt()}'), <String>['Kuchambua 2000', 'Kutinda nyusi 0']);
    expect(LateReport.fromJson(<String, dynamic>{}).staff, isEmpty);
  });

  testWidgets('this month first: the figures, each service and the staff in a table', (WidgetTester t) async {
    final _Fake api = _Fake();
    await _open(t, api);

    expect(api.asked, <String>['2026-12-01 2026-12-03']);
    expect(find.text('TSH 6,000'), findsWidgets);
    expect(find.text('TSH 5,000'), findsWidgets);
    expect(find.text('Nywele ya mkono · 2'), findsOneWidget);
    expect(find.text('Kutinda nyusi · 0'), findsOneWidget);
    expect(_key('late_staff_a1'), findsOneWidget);
    expect(find.text('Asha'), findsOneWidget);
  });

  testWidgets('pay from the three dots: never more than the balance, and a reference for mobile money', (WidgetTester t) async {
    final _Fake api = _Fake();
    await _open(t, api);

    await t.ensureVisible(_key('late_menu_a1'));
    await t.pumpAndSettle();
    await t.tap(_key('late_menu_a1'));
    await t.pumpAndSettle();
    await t.tap(_key('late_pay_a1'));
    await t.pumpAndSettle();
    expect(find.text('Pay Asha'), findsOneWidget);

    await t.enterText(find.descendant(of: _key('late_amount'), matching: find.byType(TextField)), '6,000');
    await t.tap(_key('late_save'));
    await t.pumpAndSettle();
    expect(_key('late_error'), findsOneWidget);
    expect(api.paid, isEmpty);

    await t.enterText(find.descendant(of: _key('late_amount'), matching: find.byType(TextField)), '3,000');
    await t.tap(_key('late_method_mpesa'));
    await t.pumpAndSettle();
    await t.tap(_key('late_save'));
    await t.pumpAndSettle();
    expect(api.paid, isEmpty, reason: 'mobile money needs its reference');

    await t.enterText(find.descendant(of: _key('late_ref'), matching: find.byType(TextField)), 'QX12');
    await t.ensureVisible(_key('late_save'));
    await t.tap(_key('late_save'));
    await t.pumpAndSettle();
    expect(api.paid.single, <String, dynamic>{'staff_id': 'a1', 'amount': 3000.0, 'method': 'mpesa', 'reference': 'QX12'});
  });
}

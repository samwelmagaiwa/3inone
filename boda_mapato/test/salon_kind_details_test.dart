import 'package:boda_mapato/modules/inventory/models/kind_details.dart';
import 'package:boda_mapato/modules/inventory/screens/salon/kind_details_screen.dart';
import 'package:boda_mapato/modules/inventory/services/salon_api.dart';
import 'package:boda_mapato/services/localization_service.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// "All service details" / "All goods details" on the phone: today first, the coloured figures, the money by how it was paid, and the
/// tables of what was sold.
class _Fake extends SalonApi {
  final List<String> asked = <String>[];

  @override
  Future<KindDetails> kindDetails({required final String kind, required final DateTime from, required final DateTime to}) async {
    asked.add('$kind ${from.toIso8601String().substring(0, 10)} ${to.toIso8601String().substring(0, 10)}');
    final bool goods = kind == 'goods';
    return KindDetails.fromJson(<String, dynamic>{
      'kind': kind,
      'cards': <String, dynamic>{
        'sales': goods ? 30000 : 50000,
        'qty': 3,
        'expenses': 4000,
        'expense_count': 1,
        'cash_received': 20000,
        'received_total': 50000,
        'cash_expenses': 4000,
        'cash_in_hand': 16000,
        'services_count': 2,
        'products_count': 1,
        if (goods) 'profit': 9000,
      },
      'items': <Map<String, dynamic>>[
        <String, dynamic>{'name': goods ? 'Shampoo' : 'Braids', 'unit_label': 'Nywele / Hair', 'price': 10000, 'qty': 3, 'sales': 30000},
      ],
      'lines': <Map<String, dynamic>>[],
      'expenses': <Map<String, dynamic>>[],
      'units': <Map<String, dynamic>>[],
      'received': <Map<String, dynamic>>[
        <String, dynamic>{'method': 'cash', 'amount': 20000},
        <String, dynamic>{'method': 'mpesa', 'amount': 30000},
      ],
    });
  }
}

Future<void> _open(WidgetTester t, _Fake api, SalonKind kind) async {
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
        builder: (_, __) => MaterialApp(home: KindDetailsScreen(kind: kind, api: api, today: DateTime(2026, 12, 3))),
      ),
    ),
  );
  for (int i = 0; i < 4; i++) {
    await t.pump(const Duration(milliseconds: 100));
  }
}

Finder _key(String k) => find.byKey(ValueKey<String>(k));

void main() {
  testWidgets('services: today first, the figures, the services sold and the money by how it was paid', (WidgetTester t) async {
    final _Fake api = _Fake();
    await _open(t, api, SalonKind.services);

    expect(api.asked, <String>['services 2026-12-03 2026-12-03']);
    expect(find.text('All service details'), findsOneWidget);
    expect(_key('kd_tile_sales'), findsOneWidget);
    expect(_key('kd_tile_cash_in_hand'), findsOneWidget);
    expect(_key('kd_tile_count'), findsOneWidget);
    expect(find.text('Braids'), findsOneWidget);

    await t.tap(_key('kd_methods_open'));
    await t.pumpAndSettle();
    expect(_key('kd_methods'), findsOneWidget);
    expect(find.text('M-Pesa'), findsOneWidget);
    expect(find.text('60%'), findsOneWidget);
  });

  testWidgets('goods: the goods profit tile and the products sold', (WidgetTester t) async {
    final _Fake api = _Fake();
    await _open(t, api, SalonKind.goods);

    expect(api.asked.single, startsWith('goods '));
    expect(find.text('All goods details'), findsOneWidget);
    expect(_key('kd_tile_profit'), findsOneWidget);
    expect(find.text('Shampoo'), findsOneWidget);
  });
}

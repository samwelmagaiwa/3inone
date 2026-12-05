import 'package:boda_mapato/constants/theme_constants.dart';
import 'package:boda_mapato/models/user_permissions.dart';
import 'package:boda_mapato/modules/inventory/models/inv_product.dart';
import 'package:boda_mapato/modules/inventory/providers/depot_provider.dart';
import 'package:boda_mapato/modules/inventory/providers/inventory_provider.dart';
import 'package:boda_mapato/modules/inventory/screens/sales/sales_screen.dart';
import 'package:boda_mapato/modules/inventory/screens/widgets/inventory_widgets.dart';
import 'package:boda_mapato/providers/auth_provider.dart';
import 'package:boda_mapato/services/api_service.dart';
import 'package:boda_mapato/services/localization_service.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';

/// Canned answers instead of a server. Remembers every save the app attempts.
class _FakeApi extends ApiService {
  final List<String> posts = <String>[];
  final List<Map<String, dynamic>> bodies = <Map<String, dynamic>>[];
  final List<(String, Map<String, dynamic>)> puts = <(String, Map<String, dynamic>)>[];

  @override
  Future<Map<String, dynamic>> post(String endpoint, Map<String, dynamic> data,
      {bool requireAuth = true}) async {
    posts.add(endpoint);
    bodies.add(data);
    return <String, dynamic>{
      'data': <String, dynamic>{'id': 1, 'number': 'S-TEST-1'}
    };
  }

  @override
  Future<Map<String, dynamic>> put(String endpoint, Map<String, dynamic> data, {bool requireAuth = true}) async {
    puts.add((endpoint, data));
    return <String, dynamic>{'data': <String, dynamic>{}};
  }

  @override
  Future<Map<String, dynamic>?> getOrNull(String endpoint,
      {bool requireAuth = true}) async {
    if (endpoint.startsWith('/inventory/kpis')) {
      return <String, dynamic>{'data': <String, dynamic>{}};
    }
    if (endpoint.startsWith('/inventory/sales/summary')) {
      return <String, dynamic>{'data': <String, dynamic>{}};
    }
    if (endpoint.startsWith('/inventory/sales')) {
      return <String, dynamic>{
        'data': <dynamic>[
          <String, dynamic>{
            'id': 7, 'number': '03', 'customer_name': 'Neema',
            'payment_status': 'paid', 'subtotal': 10000, 'total': 10000,
            'paid_total': 10000, 'created_at': '2026-12-05 12:08:25',
            'items': <dynamic>[],
            'payments': <dynamic>[
              <String, dynamic>{'id': 41, 'amount': 10000, 'method': 'mpesa', 'reference': 'ABC', 'paid_at': '2026-12-05 12:09:00'},
            ],
          },
        ],
        'meta': <String, dynamic>{'current_page': 1, 'last_page': 1},
      };
    }
    if (endpoint.startsWith('/inventory/customers')) {
      return <String, dynamic>{
        'data': <dynamic>[
          <String, dynamic>{'id': 2, 'name': 'mama anna', 'phone': '0783510498'},
          <String, dynamic>{'id': 5, 'name': 'Baba John', 'phone': '0711000111'},
        ],
      };
    }
    if (endpoint.startsWith('/inventory/crate-balances')) {
      return <String, dynamic>{
        'data': <dynamic>[
          <String, dynamic>{
            'customer_id': 2, 'customer_name': 'mama anna',
            'crate_type_id': 1, 'crate_type_name': 'Crate',
            'held': 10, 'deposit_at_risk': 20000,
          },
        ],
      };
    }
    return <String, dynamic>{'data': <dynamic>[]};
  }
}

/// A signed-in user who may sell and manage customers.
class _SellerAuth extends AuthProvider {
  @override
  UserPermissions get permissions => UserPermissions.fromRole('admin');
}

late _FakeApi _api;

/// Flutter's test font draws every letter as a wide square, so rows that fit on a phone
/// "overflow" here. Those warnings say nothing about the real app, so they are ignored;
/// every other error still fails the test.
void _ignoreTestFontOverflow() {
  final void Function(FlutterErrorDetails)? original = FlutterError.onError;
  FlutterError.onError = (FlutterErrorDetails details) {
    if (details.exceptionAsString().contains('overflowed')) return;
    original?.call(details);
  };
  addTearDown(() => FlutterError.onError = original);
}

Future<InventoryProvider> _pump(WidgetTester t) async {
  _ignoreTestFontOverflow();
  _api = _FakeApi();
  t.view.physicalSize = const Size(1170, 2532);
  t.view.devicePixelRatio = 3;
  addTearDown(t.view.reset);
  addTearDown(() => ApiService.activeService = null);

  final InventoryProvider inv = InventoryProvider(api: _api)..setSalonMode(true);
  await t.pumpWidget(
    MultiProvider(
      providers: <ChangeNotifierProvider<ChangeNotifier>>[
        ChangeNotifierProvider<InventoryProvider>.value(value: inv),
        ChangeNotifierProvider<DepotProvider>(
            create: (_) => DepotProvider(api: _FakeApi())),
        ChangeNotifierProvider<AuthProvider>(create: (_) => _SellerAuth()),
        ChangeNotifierProvider<LocalizationService>.value(
            value: LocalizationService.instance),
      ],
      child: ScreenUtilInit(
        designSize: const Size(390, 844),
        // The app-wide theme fills every field white; the sheet must not inherit that.
        builder: (_, __) => MaterialApp(
          theme: ThemeData(
            inputDecorationTheme: const InputDecorationTheme(
              filled: true,
              fillColor: Colors.white,
            ),
          ),
          home: const Scaffold(body: SalesScreen()),
        ),
      ),
    ),
  );
  await t.pumpAndSettle();
  await inv.fetchCustomers();
  await t.pumpAndSettle();
  return inv;
}

void main() {
  testWidgets('a salon sale paid by M-Pesa is changed into two ways with new amounts', (t) async {
    await _pump(t);
    final LocalizationService loc = LocalizationService.instance;
    await t.tap(find.text(loc.translate('sales_history')));
    await t.pumpAndSettle();

    await t.tap(find.byKey(const ValueKey<String>('fix_payments_7')));
    await t.pumpAndSettle();
    expect(find.byKey(const ValueKey<String>('fix_line_0')), findsOneWidget, reason: 'the payment that was there');

    await t.enterText(find.byKey(const ValueKey<String>('fix_amount_0')), '6000');
    await t.tap(find.byKey(const ValueKey<String>('fix_add')));
    await t.pumpAndSettle();
    await t.enterText(find.byKey(const ValueKey<String>('fix_amount_1')), '4000');
    await t.enterText(find.byKey(const ValueKey<String>('fix_reason')), 'Mteja alilipa kwa njia mbili');
    await t.tap(find.byKey(const ValueKey<String>('fix_save')));
    await t.pump();
    await t.pump(const Duration(milliseconds: 300));

    expect(_api.puts.last.$1, '/inventory/sales/7/payments');
    final Map<String, dynamic> sent = _api.puts.last.$2;
    expect(sent['reason'], 'Mteja alilipa kwa njia mbili');
    final List<dynamic> pays = sent['payments'] as List<dynamic>;
    expect(pays, hasLength(2));
    expect((pays[0] as Map<String, dynamic>)['id'], 41);
    expect((pays[0] as Map<String, dynamic>)['method'], 'mpesa');
    expect((pays[0] as Map<String, dynamic>)['amount'], 6000);
    expect((pays[1] as Map<String, dynamic>).containsKey('id'), isFalse, reason: 'a new way has no id yet');
    expect((pays[1] as Map<String, dynamic>)['amount'], 4000);
    await t.pump(const Duration(seconds: 4));
  });

  testWidgets('payments adding up to more than the sale are refused before asking the server', (t) async {
    await _pump(t);
    final LocalizationService loc = LocalizationService.instance;
    await t.tap(find.text(loc.translate('sales_history')));
    await t.pumpAndSettle();
    await t.tap(find.byKey(const ValueKey<String>('fix_payments_7')));
    await t.pumpAndSettle();

    await t.enterText(find.byKey(const ValueKey<String>('fix_amount_0')), '12000');
    await t.enterText(find.byKey(const ValueKey<String>('fix_reason')), 'kosa');
    await t.tap(find.byKey(const ValueKey<String>('fix_save')));
    await t.pumpAndSettle();

    expect(find.byKey(const ValueKey<String>('fix_error')), findsOneWidget);
    expect(_api.puts, isEmpty);
    await t.pump(const Duration(seconds: 4));
  });
}

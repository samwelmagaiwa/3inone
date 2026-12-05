import 'package:boda_mapato/modules/inventory/models/inv_sale.dart';
import 'package:boda_mapato/modules/inventory/providers/inventory_provider.dart';
import 'package:boda_mapato/modules/inventory/screens/sales/add_to_bill_sheet.dart';
import 'package:boda_mapato/modules/inventory/services/salon_api.dart';
import 'package:boda_mapato/services/api_service.dart';
import 'package:boda_mapato/services/localization_service.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';

/// Canned answers instead of a server. Remembers every save the app attempts.
class _FakeApi extends ApiService {
  final List<(String, Map<String, dynamic>)> posts = <(String, Map<String, dynamic>)>[];
  final List<String> gets = <String>[];

  @override
  Future<Map<String, dynamic>> post(String endpoint, Map<String, dynamic> data, {bool requireAuth = true}) async {
    posts.add((endpoint, data));
    return <String, dynamic>{'data': <String, dynamic>{}};
  }

  @override
  Future<Map<String, dynamic>> get(String endpoint, {bool requireAuth = true, Map<String, dynamic>? queryParams}) async => (await getOrNull(endpoint)) ?? <String, dynamic>{};

  @override
  Future<Map<String, dynamic>?> getOrNull(String endpoint, {bool requireAuth = true}) async {
    gets.add(endpoint);
    if (endpoint.startsWith('/inventory/kpis') || endpoint.startsWith('/inventory/sales/summary')) {
      return <String, dynamic>{'data': <String, dynamic>{}};
    }
    if (endpoint.startsWith('/inventory/salon/staff')) {
      return <String, dynamic>{
        'data': <dynamic>[
          <String, dynamic>{'id': 3, 'name': 'Asha', 'role': 'stylist'},
        ],
      };
    }
    if (endpoint.startsWith('/inventory/salon/services/30/usual-goods')) {
      return <String, dynamic>{
        'data': <dynamic>[
          <String, dynamic>{'product_id': 31, 'name': 'Oil', 'quantity': 2},
        ],
      };
    }
    if (endpoint.startsWith('/inventory/products')) {
      return <String, dynamic>{
        'data': <dynamic>[
          <String, dynamic>{'id': 30, 'name': 'Washing', 'selling_price': 5000, 'cost_price': 0, 'quantity': 0, 'is_service': 1, 'status': 'active'},
          <String, dynamic>{'id': 31, 'name': 'Oil', 'selling_price': 3000, 'cost_price': 1000, 'quantity': 9, 'is_service': 0, 'status': 'active'},
        ],
        'meta': <String, dynamic>{'current_page': 1, 'last_page': 1},
      };
    }
    if (endpoint.startsWith('/inventory/sales')) {
      return <String, dynamic>{'data': <dynamic>[], 'meta': <String, dynamic>{'current_page': 1, 'last_page': 1}};
    }
    return <String, dynamic>{'data': <dynamic>[]};
  }
}

late _FakeApi _api;

void _ignoreTestFontOverflow() {
  final void Function(FlutterErrorDetails)? original = FlutterError.onError;
  FlutterError.onError = (FlutterErrorDetails details) {
    if (details.exceptionAsString().contains('overflowed')) return;
    original?.call(details);
  };
  addTearDown(() => FlutterError.onError = original);
}

Future<InventoryProvider> _open(WidgetTester t) async {
  _ignoreTestFontOverflow();
  _api = _FakeApi();
  t.view.physicalSize = const Size(1170, 2532);
  t.view.devicePixelRatio = 3;
  addTearDown(t.view.reset);
  final InventoryProvider inv = InventoryProvider(api: _api)..setSalonMode(true);
  await inv.fetchProducts();
  final InvSale sale = InvSale(id: 7, number: '03', customerName: 'Neema', paymentStatus: 'paid', subtotal: 10000, discount: 0, tax: 0, createdBy: 1, total: 10000, paidTotal: 10000, createdAt: DateTime(2026, 12, 5), items: <InvSaleItem>[]);
  await t.pumpWidget(
    MultiProvider(
      providers: <ChangeNotifierProvider<ChangeNotifier>>[
        ChangeNotifierProvider<InventoryProvider>.value(value: inv),
        ChangeNotifierProvider<LocalizationService>.value(value: LocalizationService.instance),
      ],
      child: ScreenUtilInit(
        designSize: const Size(390, 844),
        builder: (_, __) => MaterialApp(
          home: Scaffold(
            body: Builder(
              builder: (BuildContext c) => TextButton(key: const ValueKey<String>('open'), onPressed: () => showAddToBillSheet(c, sale, api: SalonApi(api: _api)), child: const Text('open')),
            ),
          ),
        ),
      ),
    ),
  );
  await t.tap(find.byKey(const ValueKey<String>('open')));
  await t.pumpAndSettle();
  return inv;
}

void main() {
  testWidgets('two labelled fields, services and goods, each lists only its own kind', (t) async {
    await _open(t);
    expect(find.byKey(const ValueKey<String>('add_field_service')), findsOneWidget);
    expect(find.byKey(const ValueKey<String>('add_field_goods')), findsOneWidget);

    await t.tap(find.byKey(const ValueKey<String>('add_field_service')));
    await t.pumpAndSettle();
    expect(find.byKey(const ValueKey<String>('add_pick_30')), findsWidgets);
    expect(find.byKey(const ValueKey<String>('add_pick_31')), findsNothing);
  });

  testWidgets('a service with its staff and usual goods, and goods, go to the same bill', (t) async {
    await _open(t);
    await t.tap(find.byKey(const ValueKey<String>('add_field_service')));
    await t.pumpAndSettle();
    await t.tap(find.byKey(const ValueKey<String>('add_pick_30')).last);
    await t.pumpAndSettle();
    expect(find.byKey(const ValueKey<String>('add_line_0')), findsOneWidget);
    expect(find.byKey(const ValueKey<String>('add_good_0_0')), findsOneWidget, reason: 'the usual goods of the service');

    // saving a service with nobody named is refused before asking the server
    await t.ensureVisible(find.byKey(const ValueKey<String>('add_save')));
    await t.tap(find.byKey(const ValueKey<String>('add_save')));
    await t.pumpAndSettle();
    expect(find.byKey(const ValueKey<String>('add_error')), findsOneWidget);
    expect(_api.posts, isEmpty);

    await t.tap(find.byKey(const ValueKey<String>('add_staff_0')));
    await t.pumpAndSettle();
    await t.tap(find.text('Asha').last);
    await t.pumpAndSettle();
    await t.ensureVisible(find.byKey(const ValueKey<String>('add_field_goods')));
    await t.tap(find.byKey(const ValueKey<String>('add_field_goods')));
    await t.pumpAndSettle();
    await t.tap(find.byKey(const ValueKey<String>('add_pick_31')).last);
    await t.pumpAndSettle();
    await t.ensureVisible(find.byKey(const ValueKey<String>('add_save')));
    await t.tap(find.byKey(const ValueKey<String>('add_save')));
    await t.pump();
    await t.pump(const Duration(milliseconds: 300));

    expect(_api.posts.last.$1, '/inventory/sales/7/items');
    final List<dynamic> items = _api.posts.last.$2['items'] as List<dynamic>;
    expect(items, hasLength(2));
    final Map<String, dynamic> service = items[0] as Map<String, dynamic>;
    expect(service['product_id'], 30);
    expect(service['staff_id'], '3');
    expect(service['unit_price'], 5000);
    expect((service['materials'] as List<dynamic>).first, <String, dynamic>{'product_id': 31, 'quantity': 2});
    final Map<String, dynamic> goods = items[1] as Map<String, dynamic>;
    expect(goods['product_id'], 31);
    expect(goods.containsKey('materials'), isFalse);
    await t.pump(const Duration(seconds: 4));
  });

  test('rows per page: only the four sizes are taken, and they are sent with the list', () async {
    final _FakeApi api = _FakeApi();
    final InventoryProvider inv = InventoryProvider(api: api);
    expect(inv.salesPerPage, 25);
    inv.setSalesPerPage(7);
    expect(inv.salesPerPage, 25, reason: 'not one of 10, 25, 50, 100');
    inv.setSalesPerPage(50);
    await inv.fetchSales();
    expect(api.gets.any((String g) => g.contains('/inventory/sales?') && g.contains('per_page=50')), isTrue);
  });
}

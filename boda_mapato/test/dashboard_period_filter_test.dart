import 'package:boda_mapato/models/login_response.dart';
import 'package:boda_mapato/modules/inventory/providers/depot_provider.dart';
import 'package:boda_mapato/modules/inventory/providers/inventory_provider.dart';
import 'package:boda_mapato/modules/inventory/screens/dashboard/inventory_dashboard_screen.dart';
import 'package:boda_mapato/modules/inventory/screens/money/month_summary_card.dart';
import 'package:boda_mapato/modules/inventory/screens/money/monthly_report_screen.dart';
import 'package:boda_mapato/modules/inventory/services/money_api.dart';
import 'package:boda_mapato/providers/auth_provider.dart';
import 'package:boda_mapato/services/api_service.dart';
import 'package:boda_mapato/services/localization_service.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:provider/single_child_widget.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// The shop dashboard's period sheet: today, yesterday, this week/month/year, or ANY single day, month or year. Whatever is chosen,
/// every tile (sales, count, profit, cash, credit, expenses) shows the server's figures for those Tanzanian days, so the dashboard
/// agrees with itself. Reported: filtered to yesterday, Cash showed today's money while Sales showed 0.
class _Auth extends AuthProvider {
  @override
  UserData? get user => UserData(
        id: '1',
        name: 'Owner',
        email: 'o@example.test',
        role: 'admin',
        isActive: true,
        permissions: const <String>['inv_view_products', 'inv_view_reports', 'inv_create_sales', 'inv_view_cash', 'inv_view_credit', 'inv_view_expenses'],
      );
}

/// Answers the period figures the way the server does, from a table of days; remembers what was asked.
class _Inv extends InventoryProvider {
  final List<String> asked = <String>[];
  Map<String, Map<String, dynamic>> byFrom = <String, Map<String, dynamic>>{};

  @override
  Future<void> fetchKpis() async {}

  @override
  Future<void> fetchSales({String? status, DateTime? from, DateTime? to, String? q}) async {}

  @override
  Future<List<double>> fetchMonthlyChart(int year, int month) async => <double>[];

  @override
  Future<Map<String, dynamic>?> fetchPeriodKpis(final String from, final String to) async {
    asked.add('$from..$to');
    return <String, dynamic>{
      'period': byFrom[from] ?? _zero(from, to),
      'previous': _zero(from, to),
    };
  }
}

/// Every report asked for, as `month|day`; a month's card gets a small report, anything else fails (the dashboard does not need it).
final List<String> _reports = <String>[];

class _Money extends MoneyApi {
  @override
  Future<Map<String, dynamic>> monthlyReport([final String? month, final String? day]) async {
    _reports.add('$month|$day');
    if (month == '2025-11' && day == null) {
      return <String, dynamic>{'month': '2025-11', 'owner_figures': true, 'figures': <String, dynamic>{'net_profit': 120000, 'sales': 900000}, 'overall': <String, dynamic>{'direction': 'up', 'percent': 5}};
    }
    throw Exception('not needed');
  }
}

Map<String, dynamic> _figures(String from, String to, {required num sales, required int count, required num cash, required num credit, required num expenses, required num profit}) =>
    <String, dynamic>{'from': from, 'to': to, 'sales': sales, 'count': count, 'cash': cash, 'received': cash, 'credit': credit, 'expenses': expenses, 'gross_profit': profit, 'net_profit': profit, 'paid': sales - credit};

Map<String, dynamic> _zero(String from, String to) => _figures(from, to, sales: 0, count: 0, cash: 0, credit: 0, expenses: 0, profit: 0);

String _iso(DateTime d) => '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

DateTime _eatToday() {
  final DateTime e = DateTime.now().toUtc().add(const Duration(hours: 3));
  return DateTime(e.year, e.month, e.day);
}

const List<String> _monthsEn = <String>['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

Future<_Inv> _open(WidgetTester t, {String lang = 'en'}) async {
  SharedPreferences.setMockInitialValues(<String, Object>{});
  await LocalizationService.instance.changeLanguage(lang);
  addTearDown(() => LocalizationService.instance.changeLanguage('en'));
  addTearDown(() {
    ApiService.activeBranch = null;
    ApiService.activeBranchName = null;
    ApiService.activeService = null;
  });
  t.view.physicalSize = const Size(411, 3000);
  t.view.devicePixelRatio = 1.0;
  addTearDown(t.view.reset);
  final DateTime today = _eatToday();
  final _Inv inv = _Inv()
    ..byFrom = <String, Map<String, dynamic>>{
      // today: 9 sales of 5.85M, 2.62M cash in (also old debts paid today), 5.35M of today's sales still owed
      _iso(today): _figures(_iso(today), _iso(today), sales: 5850000, count: 9, cash: 2620000, credit: 5350000, expenses: 0, profit: 455000),
    };
  await t.pumpWidget(
    MultiProvider(
      providers: <SingleChildWidget>[
        ChangeNotifierProvider<AuthProvider>(create: (_) => _Auth()),
        ChangeNotifierProvider<InventoryProvider>.value(value: inv),
        ChangeNotifierProvider<DepotProvider>(create: (_) => DepotProvider()),
        ChangeNotifierProvider<LocalizationService>.value(value: LocalizationService.instance),
      ],
      child: ScreenUtilInit(designSize: const Size(390, 844), minTextAdapt: true, builder: (_, __) => MaterialApp(home: Scaffold(body: InventoryDashboardScreen(moneyApi: _Money())))),
    ),
  );
  await t.pump(const Duration(seconds: 2));

  return inv;
}

Future<void> _openSheet(WidgetTester t) async {
  await t.tap(find.byIcon(Icons.tune_rounded));
  await t.pump();
  await t.pump(const Duration(milliseconds: 400));
}

Future<void> _apply(WidgetTester t, String label) async {
  await t.ensureVisible(find.text(label));
  await t.tap(find.text(label));
  await t.pump();
  await t.pump(const Duration(milliseconds: 600));
}

void main() {
  testWidgets('today: every tile is the server\'s figure for today in Tanzania', (t) async {
    final _Inv inv = await _open(t);
    final String today = _iso(_eatToday());
    expect(inv.asked.last, '$today..$today');
    expect(find.text('TSH 5.8M'), findsOneWidget, reason: 'sales');
    expect(find.text('9'), findsOneWidget, reason: 'number of sales');
    expect(find.text('TSH 455.0K'), findsWidgets, reason: 'profit');
    expect(find.text('TSH 2.6M'), findsOneWidget, reason: 'cash');
    expect(find.text('TSH 5.3M'), findsOneWidget, reason: 'credit: what today\'s sales still owe');
  });

  testWidgets('yesterday: sales and cash both follow it (no more today\'s cash beside yesterday\'s empty sales)', (t) async {
    final _Inv inv = await _open(t);
    await _openSheet(t);
    expect(find.text('Or pick any day, month or year'), findsOneWidget);
    await t.tap(find.byKey(const Key('period_yesterday')));
    await t.pump();
    await _apply(t, 'Apply');

    final DateTime y = DateTime(_eatToday().year, _eatToday().month, _eatToday().day - 1);
    expect(inv.asked.last, '${_iso(y)}..${_iso(y)}');
    expect(find.text('Yesterday'), findsOneWidget, reason: 'the card says which period it shows');
    expect(find.text('TSH 5.8M'), findsNothing);
    expect(find.text('TSH 2.6M'), findsNothing, reason: 'today\'s cash is not shown for yesterday');
    expect(find.text('TSH 0'), findsWidgets);
  });

  testWidgets('a month of last year: the whole month, and the card is labelled with it', (t) async {
    final _Inv inv = await _open(t);
    final int last = _eatToday().year - 1;
    inv.byFrom['$last-11-01'] = _figures('$last-11-01', '$last-11-30', sales: 42000000, count: 61, cash: 30000000, credit: 12000000, expenses: 900000, profit: 3100000);
    await _openSheet(t);
    await t.tap(find.byKey(const Key('period_pick_month')));
    await t.pump(const Duration(milliseconds: 400));
    expect(find.text('Choose a month'), findsOneWidget);
    await t.tap(find.byKey(const Key('month_picker_prev')));
    await t.pump();
    expect(find.text('$last'), findsWidgets);
    await t.tap(find.byKey(const Key('month_picker_11')));
    await t.pump(const Duration(milliseconds: 400));
    expect(find.byKey(const Key('period_pick_month_value')), findsOneWidget);
    expect(find.text('Nov $last'), findsOneWidget, reason: 'the tile shows the month picked');
    await _apply(t, 'Apply');

    expect(inv.asked.last, '$last-11-01..$last-11-30');
    expect(find.text('Nov $last'), findsOneWidget);
    expect(find.text('TSH 42.0M'), findsOneWidget);
    expect(find.text('61'), findsOneWidget);
    expect(find.text('TSH 30.0M'), findsOneWidget, reason: 'cash of that month');
    expect(find.text('TSH 12.0M'), findsOneWidget, reason: 'credit of that month');
    expect(find.text('TSH 900.0K'), findsOneWidget, reason: 'expenses of that month');
  });

  testWidgets('months still to come cannot be picked', (t) async {
    await _open(t);
    final DateTime today = _eatToday();
    await _openSheet(t);
    await t.tap(find.byKey(const Key('period_pick_month')));
    await t.pump(const Duration(milliseconds: 400));
    if (today.month < 12) {
      await t.tap(find.byKey(Key('month_picker_${today.month + 1}')));
      await t.pump(const Duration(milliseconds: 400));
      expect(find.text('Choose a month'), findsOneWidget, reason: 'nothing happened: the dialog is still open');
    }
    await t.tap(find.byKey(Key('month_picker_${today.month}')));
    await t.pump(const Duration(milliseconds: 400));
    expect(find.text('Choose a month'), findsNothing);
  });

  testWidgets('last year: from 1 January to 31 December', (t) async {
    final _Inv inv = await _open(t);
    final int last = _eatToday().year - 1;
    await _openSheet(t);
    await t.tap(find.byKey(const Key('period_pick_year')));
    await t.pump(const Duration(milliseconds: 400));
    expect(find.text('Choose a year'), findsOneWidget);
    await t.tap(find.byKey(Key('year_picker_$last')));
    await t.pump(const Duration(milliseconds: 400));
    await _apply(t, 'Apply');

    expect(inv.asked.last, '$last-01-01..$last-12-31');
    expect(find.text('$last'), findsWidgets);
  });

  testWidgets('any day: the calendar opens on yesterday and that day is asked for', (t) async {
    final _Inv inv = await _open(t);
    final DateTime y = DateTime(_eatToday().year, _eatToday().month, _eatToday().day - 1);
    await _openSheet(t);
    await t.tap(find.byKey(const Key('period_pick_day')));
    await t.pump(const Duration(milliseconds: 400));
    await t.tap(find.text('OK'));
    await t.pump(const Duration(milliseconds: 400));
    expect(find.text('${y.day} ${_monthsEn[y.month - 1]} ${y.year}'), findsOneWidget, reason: 'the tile shows the day picked');
    await _apply(t, 'Apply');

    expect(inv.asked.last, '${_iso(y)}..${_iso(y)}');
  });

  testWidgets('the sheet speaks Swahili when the app does', (t) async {
    await _open(t, lang: 'sw');
    await _openSheet(t);
    expect(find.text('Chagua Kipindi'), findsOneWidget);
    expect(find.text('Jana'), findsOneWidget);
    expect(find.text('Au chagua siku, mwezi au mwaka wowote'), findsOneWidget);
    expect(find.text('Siku'), findsOneWidget);
    expect(find.text('Mwezi'), findsOneWidget);
    expect(find.text('Mwaka'), findsOneWidget);
    expect(find.text('Or pick any day, month or year'), findsNothing);
  });

  testWidgets('the profit card of a day opens the full report on that day', (t) async {
    await _open(t);
    final DateTime today = _eatToday();
    await t.ensureVisible(find.byKey(const Key('period_full_report')));
    await t.tap(find.byKey(const Key('period_profit')));
    await t.pump();
    await t.pump(const Duration(milliseconds: 600));
    expect(find.byType(MonthlyReportScreen), findsOneWidget);
    expect(_reports.last, '${_iso(today).substring(0, 7)}|${_iso(today)}');
  });

  testWidgets('the card of yesterday opens yesterday, and of this year the month it is in', (t) async {
    await _open(t);
    final DateTime today = _eatToday();
    final DateTime y = DateTime(today.year, today.month, today.day - 1);
    await _openSheet(t);
    await t.tap(find.byKey(const Key('period_yesterday')));
    await t.pump();
    await _apply(t, 'Apply');
    await t.ensureVisible(find.byKey(const Key('period_profit')));
    await t.tap(find.byKey(const Key('period_profit')));
    await t.pump();
    await t.pump(const Duration(milliseconds: 600));
    expect(_reports.last, '${_iso(y).substring(0, 7)}|${_iso(y)}');
    await t.pageBack();
    await t.pump(const Duration(milliseconds: 600));

    await _openSheet(t);
    await t.tap(find.byKey(const Key('period_year')));
    await t.pump();
    await _apply(t, 'Apply');
    await t.ensureVisible(find.byKey(const Key('period_profit')));
    await t.tap(find.byKey(const Key('period_profit')));
    await t.pump();
    await t.pump(const Duration(milliseconds: 600));
    expect(_reports.last, '${_iso(today).substring(0, 7)}|null', reason: 'the report shows a month or a day: the month the year has reached');
  });

  testWidgets('the card of a month picked opens the report of that month, not this one', (t) async {
    SharedPreferences.setMockInitialValues(<String, Object>{});
    await LocalizationService.instance.changeLanguage('en');
    await t.pumpWidget(ChangeNotifierProvider<LocalizationService>.value(
      value: LocalizationService.instance,
      child: MaterialApp(home: Scaffold(body: MonthSummaryCard(api: _Money(), month: '2025-11'))),
    ));
    await t.pump(const Duration(milliseconds: 300));
    expect(find.byKey(const Key('month_summary')), findsOneWidget);
    expect(find.textContaining('that month'), findsOneWidget);
    await t.tap(find.byKey(const Key('month_summary')));
    await t.pump();
    await t.pump(const Duration(milliseconds: 600));
    expect(find.byType(MonthlyReportScreen), findsOneWidget);
    expect(_reports.last, '2025-11|null');
  });
}

import 'package:boda_mapato/modules/inventory/screens/money/month_summary_card.dart';
import 'package:boda_mapato/modules/inventory/screens/money/monthly_report_screen.dart';
import 'package:boda_mapato/modules/inventory/services/money_api.dart';
import 'package:boda_mapato/services/localization_service.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// The monthly report: the headline (better, the same or below last month, in percent), the profit target and its verdict, the
/// figures with how each moved, where the business stands, spending, and advice (by AI or by rules). Plus the dashboard card.
Map<String, dynamic> _cmp(num now, num before, String dir, num? pct, {bool good = true}) => <String, dynamic>{'now': now, 'before': before, 'change': now - before, 'percent': pct, 'direction': dir, 'good': good};

/// "2026-10" -> "2026-09", "2026-01" -> "2025-12".
String _before(String month) {
  final List<String> p = month.split('-');
  final DateTime d = DateTime(int.parse(p[0]), int.parse(p[1]) - 1);

  return '${d.year}-${d.month.toString().padLeft(2, '0')}';
}

class _FakeMoney extends MoneyApi {
  _FakeMoney({this.dir = 'up', this.target, this.position = true, this.answer, this.failReport = false, this.current = true, this.extra = const <String, dynamic>{}, this.lists});

  final String dir;
  final Map<String, dynamic>? target;
  final bool position;
  final Map<String, dynamic>? answer;
  final bool failReport;
  final bool current;

  /// Replaces parts of the report (longer lists, counts), and the answer of the "More" pages.
  final Map<String, dynamic> extra;
  final Map<String, dynamic>? lists;
  int listsAsked = 0;
  final List<String?> asked = <String?>[];
  final List<(String, double)> targets = <(String, double)>[];
  final List<bool> adviceRefresh = <bool>[];

  /// The days asked for (the Day view), in order.
  final List<String> askedDays = <String>[];

  @override
  Future<Map<String, dynamic>> monthlyReport([String? month, String? day]) async {
    if (day != null) askedDays.add(day);
    asked.add(month);
    if (failReport) throw Exception('No connection');
    final int pct = dir == 'up' ? 50 : (dir == 'down' ? -30 : 0);

    return <String, dynamic>{
      ...<String, dynamic>{
      'month': month ?? '2026-11', 'is_current': current, 'is_future': false, 'days_elapsed': 20, 'days_in_month': 30,
      'figures': <String, dynamic>{
        'sales': 300000, 'sales_count': 12, 'cost_of_goods': 150000, 'gross_profit': 150000, 'margin_percent': 50.0, 'expenses': 30000,
        'expenses_by_category': <Map<String, dynamic>>[<String, dynamic>{'category': 'rent', 'total': 20000}, <String, dynamic>{'category': 'transport', 'total': 10000}],
        'personal_spending': 7000, 'write_offs': 0, 'net_profit': 120000,
      },
      'previous': <String, dynamic>{'month': _before(month ?? '2026-11'), if (day != null) 'day': '2026-11-18', 'like_for_like': current, 'figures': <String, dynamic>{}},
      'compare': <String, dynamic>{
        'sales': _cmp(300000, 200000, 'up', 50),
        'gross_profit': _cmp(150000, 100000, 'up', 50),
        'expenses': _cmp(30000, 20000, 'up', 50, good: false),
        'net_profit': _cmp(120000, 80000, dir, pct),
      },
      'overall': <String, dynamic>{'direction': dir, 'percent': pct, 'based_on': 'profit'},
      'position': position ? <String, dynamic>{'stock_value': 900000, 'receivable': 150000, 'payable': 50000, 'capital': 1000000} : null,
      'capital_change': position ? <String, dynamic>{'now': 1000000, 'before': 800000, 'change': 200000, 'percent': 25.0, 'direction': 'up'} : null,
      'target': target,
      'top_products': <Map<String, dynamic>>[<String, dynamic>{'name': 'Soda', 'qty': 40, 'sales': 100000, 'profit': 40000}],
      'top_customers': <Map<String, dynamic>>[<String, dynamic>{'name': 'Mama Neema', 'purchases': 3, 'spent': 90000}],
      'slow_stock': <Map<String, dynamic>>[<String, dynamic>{'name': 'Dusty Dye', 'quantity': 50, 'value': 100000}],
      'debtors': <Map<String, dynamic>>[<String, dynamic>{'name': 'Baba Juma', 'owed': 90000, 'days': 200}],
      'creditors': <dynamic>[],
      },
      ...extra,
    };
  }

  @override
  Future<Map<String, dynamic>> reportLists() async {
    listsAsked++;
    if (lists == null) throw Exception('No connection');
    return lists!;
  }

  @override
  Future<Map<String, dynamic>?> setTarget(String month, double t) async {
    targets.add((month, t));
    return null;
  }

  @override
  Future<Map<String, dynamic>> advice(String month, String lang, {bool refresh = false}) async {
    adviceRefresh.add(refresh);
    return answer ?? <String, dynamic>{'items': <dynamic>[], 'source': 'rules', 'ai_available': false, 'refreshes_left': 5};
  }
}

Future<void> _open(WidgetTester t, MoneyApi api, {bool sw = false, String? month}) async {
  SharedPreferences.setMockInitialValues(<String, Object>{});
  await LocalizationService.instance.changeLanguage(sw ? 'sw' : 'en');
  addTearDown(() => LocalizationService.instance.changeLanguage('en'));
  t.view.physicalSize = const Size(800, 6000);
  t.view.devicePixelRatio = 1.0;
  addTearDown(t.view.reset);
  await t.pumpWidget(
    ChangeNotifierProvider<LocalizationService>.value(
      value: LocalizationService.instance,
      child: ScreenUtilInit(designSize: const Size(800, 6000), builder: (_, __) => MaterialApp(home: MonthlyReportScreen(api: api, month: month ?? '2026-11', today: DateTime(2026, 11, 20)))),
    ),
  );
  await t.pump();
  await t.pump();
  await t.pump();
}

Finder _k(String k) => find.byKey(Key(k));

Map<String, dynamic> _ai() => <String, dynamic>{
      'source': 'ai', 'ai_available': true, 'refreshes_left': 4,
      'items': <Map<String, dynamic>>[
        <String, dynamic>{'level': 'warning', 'title': 'Collect from Baba Juma', 'detail': 'Baba Juma owes TSh 90,000.'},
        <String, dynamic>{'level': 'good', 'title': 'Soda is carrying you', 'detail': 'Soda earned TSh 40,000.'},
        <String, dynamic>{'level': 'tip', 'title': 'Discount Dusty Dye', 'detail': 'It has not sold in 30 days.'},
      ],
    };

void main() {
  group('for someone who is not the owner', () {
    // What the server sends them: sales and spending, but profit, cost, the target, capital and advice are left out.
    final Map<String, dynamic> stripped = <String, dynamic>{
      'owner_figures': false,
      'figures': <String, dynamic>{
        'sales': 300000, 'sales_count': 12, 'cost_of_goods': 0, 'gross_profit': 0, 'margin_percent': null, 'expenses': 30000,
        'expenses_by_category': <Map<String, dynamic>>[<String, dynamic>{'category': 'rent', 'total': 20000}],
        'personal_spending': 0, 'write_offs': 0, 'net_profit': 0,
      },
      'compare': <String, dynamic>{'sales': _cmp(300000, 200000, 'up', 50), 'gross_profit': _cmp(0, 0, 'same', null), 'expenses': _cmp(30000, 20000, 'up', 50, good: false), 'net_profit': _cmp(0, 0, 'same', null)},
      'overall': <String, dynamic>{'direction': 'up', 'percent': 50, 'based_on': 'sales'},
      'position': null,
      'capital_change': null,
      'target': null,
    };

    testWidgets('the report shows sales and spending but no profit, target, capital or advice', (t) async {
      final _FakeMoney api = _FakeMoney(extra: stripped);
      await _open(t, api);

      expect(_k('fig_sales'), findsOneWidget);
      expect(_k('fig_expenses'), findsOneWidget);
      expect(_k('fig_gross'), findsNothing);
      expect(_k('fig_net'), findsNothing);
      expect(_k('fig_cogs'), findsNothing);
      expect(_k('hint_net'), findsNothing);
      expect(_k('pos_capital'), findsNothing);
      expect(_k('no_position'), findsNothing);
      expect(_k('target_set'), findsNothing);
      expect(_k('advice_source'), findsNothing);
      expect(find.textContaining('Sales: TSH 300,000 against TSH 200,000'), findsOneWidget);
      expect(find.text('Where the business stands'), findsNothing);
    });

    testWidgets('the owner still sees everything', (t) async {
      await _open(t, _FakeMoney());

      expect(_k('fig_net'), findsOneWidget);
      expect(_k('pos_capital'), findsOneWidget);
    });
  });

  group('the headline', () {
    testWidgets('better than last month says so, with the percent and the two profits', (t) async {
      await _open(t, _FakeMoney());

      expect(find.text('Better than October 2026 50%'), findsOneWidget);
      expect(_k('headline_up'), findsOneWidget);
      expect(find.textContaining('Profit: TSH 120,000 against TSH 80,000 (same days of October 2026)'), findsOneWidget);
      expect(find.text('The month is still in progress.'), findsOneWidget);
    });

    testWidgets('below last month says so', (t) async {
      await _open(t, _FakeMoney(dir: 'down'));

      expect(find.text('Below October 2026 30%'), findsOneWidget);
      expect(_k('headline_down'), findsOneWidget);
    });

    testWidgets('level with last month says it stayed put, and a finished month is not "in progress"', (t) async {
      await _open(t, _FakeMoney(dir: 'same', current: false), month: '2026-10');

      expect(find.text('The same as September 2026'), findsOneWidget);
      expect(find.text('The month is still in progress.'), findsNothing);
    });

    testWidgets('in Swahili', (t) async {
      await _open(t, _FakeMoney(), sw: true);

      expect(find.text('Umefanya vizuri kuliko Oktoba 2026 50%'), findsOneWidget);
      expect(find.text('Novemba 2026'), findsOneWidget);
      expect(find.text('Hesabu za mwezi'), findsOneWidget);
    });
  });

  testWidgets('the figures, each with a chip for how it moved; more spending is red', (t) async {
    await _open(t, _FakeMoney());

    expect(find.descendant(of: _k('fig_sales'), matching: find.text('TSH 300,000')), findsOneWidget);
    expect(find.descendant(of: _k('fig_net'), matching: find.text('TSH 120,000')), findsOneWidget);
    expect(find.descendant(of: _k('fig_gross'), matching: find.text('Margin 50.0%')), findsOneWidget);
    final Icon up = t.widget<Icon>(find.descendant(of: _k('fig_expenses'), matching: find.byType(Icon)));
    expect(up.icon, Icons.arrow_upward_rounded);
    expect(up.color, const Color(0xFFFF9B9B), reason: 'spending that grew is bad news, in the red that can be read on the dark card');
    final Icon sales = t.widget<Icon>(find.descendant(of: _k('fig_sales'), matching: find.byType(Icon)));
    expect(sales.color, const Color(0xFF10B981));
  });

  testWidgets('says in plain words how the net profit and the capital are worked out', (t) async {
    await _open(t, _FakeMoney());

    expect(find.byKey(const Key('hint_net'), skipOffstage: false), findsOneWidget);
    expect(find.text('Net profit = Sales − Cost of goods − Business expenses. Personal spending is not taken off the profit.', skipOffstage: false), findsOneWidget);
    expect(find.text('Capital = Stock on hand + Owed to me − I owe.', skipOffstage: false), findsOneWidget);
  });

  testWidgets('where the business stands, with the change in capital; debts open the debts page', (t) async {
    await _open(t, _FakeMoney());

    expect(find.descendant(of: _k('pos_stock'), matching: find.text('TSH 900,000')), findsOneWidget);
    expect(find.descendant(of: _k('pos_receivable'), matching: find.text('TSH 150,000')), findsOneWidget);
    expect(find.descendant(of: _k('pos_payable'), matching: find.text('TSH 50,000')), findsOneWidget);
    expect(find.descendant(of: _k('pos_capital'), matching: find.text('TSH 1,000,000')), findsOneWidget);
    expect(find.text('Capital grew TSH 200,000 (25.0%) since last month'), findsOneWidget);
  });

  testWidgets('a month nobody recorded says balances start from the first time the report is opened', (t) async {
    await _open(t, _FakeMoney(position: false));

    expect(_k('no_position'), findsOneWidget);
    expect(_k('pos_capital'), findsNothing);
  });

  testWidgets('spending lists business categories and keeps personal spending apart, labelled as not in the profit', (t) async {
    await _open(t, _FakeMoney());

    expect(find.descendant(of: _k('spend_rent'), matching: find.text('TSH 20,000')), findsOneWidget);
    expect(_k('spend_transport'), findsOneWidget);
    expect(find.descendant(of: _k('spend_personal'), matching: find.text('TSH 7,000')), findsOneWidget);
    expect(find.text('Personal spending (not taken off the profit)'), findsOneWidget);
  });

  testWidgets('the products, customers, sleeping stock and debtors are named', (t) async {
    await _open(t, _FakeMoney());

    expect(_k('top_Soda'), findsOneWidget);
    expect(_k('cust_Mama Neema'), findsOneWidget);
    expect(_k('slow_Dusty Dye'), findsOneWidget);
    expect(_k('debtor_Baba Juma'), findsOneWidget);
  });

  group('profit by category', () {
    Map<String, dynamic> row(String? name, num sales, num cost, List<Map<String, dynamic>> items) => <String, dynamic>{
          'category': name, 'qty': 9, 'sales': sales, 'cost': cost, 'profit': sales - cost, 'margin_percent': sales == 0 ? null : ((sales - cost) / sales * 100).round(), 'items': items,
        };
    Map<String, dynamic> item(String name, int qty, num sales, num profit) => <String, dynamic>{'name': name, 'qty': qty, 'sales': sales, 'profit': profit};

    final Map<String, dynamic> shop = <String, dynamic>{
      'profit_by_category': <String, dynamic>{
        'goods': <Map<String, dynamic>>[
          row('Nywele', 14000, 7500, <Map<String, dynamic>>[item('Mafuta ya nywele', 10, 10000, 4000), item('Gel', 5, 4000, 2500)]),
          row('Vinywaji', 10000, 8000, <Map<String, dynamic>>[item('Soda', 20, 10000, 2000)]),
          row(null, 600, 300, <Map<String, dynamic>>[item('Mfuko', 3, 600, 300)]),
        ],
        'services': <Map<String, dynamic>>[],
      },
    };

    testWidgets('each category shows its profit added up, the biggest first, and opens to the products under it', (t) async {
      await _open(t, _FakeMoney(extra: shop));

      expect(find.text('Profit by category'), findsOneWidget);
      expect((t.widget(_k('cat_profit_goods_Nywele')) as Text).data, 'TSH 6,500');
      expect((t.widget(_k('cat_profit_goods_Vinywaji')) as Text).data, 'TSH 2,000');
      expect((t.widget(_k('cat_profit_goods_No category')) as Text).data, 'TSH 300');
      // the hair category comes before the drinks, and a product without a category is listed apart
      expect(t.getTopLeft(_k('cat_goods_Nywele')).dy, lessThan(t.getTopLeft(_k('cat_goods_Vinywaji')).dy));
      expect(find.textContaining('Sales TSH 14,000  ·  46%  ·  2 items'), findsOneWidget);
      // closed until tapped, then the products with what each earned
      expect(_k('cat_item_goods_Nywele_Gel'), findsNothing);
      await t.tap(_k('cat_goods_Nywele'));
      await t.pumpAndSettle();
      expect(_k('cat_item_goods_Nywele_Mafuta ya nywele'), findsOneWidget);
      expect(find.text('TSH 2,500'), findsWidgets);
      // goods only: no Goods/Services sub-headings
      expect(_k('kind_goods'), findsNothing);
    });

    testWidgets('a salon reads its services by category apart from its goods', (t) async {
      final Map<String, dynamic> salon = <String, dynamic>{
        'profit_by_category': <String, dynamic>{
          'goods': <Map<String, dynamic>>[row('Kusuka', 20000, 8000, <Map<String, dynamic>>[item('Shampoo', 4, 20000, 12000)])],
          'services': <Map<String, dynamic>>[
            row('Kusuka', 110000, 0, <Map<String, dynamic>>[item('Knotless', 2, 80000, 80000), item('Box braids', 1, 30000, 30000)]),
            row('Kucha', 60000, 0, <Map<String, dynamic>>[item('Gel polish', 3, 60000, 60000)]),
          ],
        },
      };
      await _open(t, _FakeMoney(extra: salon));

      expect(_k('kind_goods'), findsOneWidget);
      expect(_k('kind_services'), findsOneWidget);
      expect(find.text('GOODS'), findsOneWidget);
      expect(find.text('SERVICES'), findsOneWidget);
      // the same category name in both lists keeps its own figures
      expect((t.widget(_k('cat_profit_services_Kusuka')) as Text).data, 'TSH 110,000');
      expect((t.widget(_k('cat_profit_goods_Kusuka')) as Text).data, 'TSH 12,000');
      expect((t.widget(_k('cat_profit_services_Kucha')) as Text).data, 'TSH 60,000');
    });

    testWidgets('in Swahili', (t) async {
      await _open(t, _FakeMoney(extra: shop), sw: true);

      expect(find.text('Faida kwa kundi'), findsOneWidget);
      expect(find.text('Bila kundi'), findsOneWidget);
      expect(find.textContaining('Mauzo TSH 14,000'), findsOneWidget);
    });

    testWidgets('someone who may not see profit sees what each category sold, never what it earned', (t) async {
      final Map<String, dynamic> hidden = <String, dynamic>{
        'owner_figures': false,
        'figures': <String, dynamic>{'sales': 300000, 'sales_count': 12, 'cost_of_goods': 0, 'gross_profit': 0, 'margin_percent': null, 'expenses': 30000, 'expenses_by_category': <dynamic>[], 'personal_spending': 0, 'write_offs': 0, 'net_profit': 0},
        'compare': <String, dynamic>{'sales': _cmp(300000, 200000, 'up', 50), 'gross_profit': _cmp(0, 0, 'same', null), 'expenses': _cmp(30000, 20000, 'up', 50, good: false), 'net_profit': _cmp(0, 0, 'same', null)},
        'overall': <String, dynamic>{'direction': 'up', 'percent': 50, 'based_on': 'sales'},
        'position': null, 'capital_change': null, 'target': null,
        'profit_by_category': <String, dynamic>{
          'goods': <Map<String, dynamic>>[
            <String, dynamic>{'category': 'Nywele', 'qty': 15, 'sales': 14000, 'cost': 0, 'profit': 0, 'margin_percent': null, 'items': <Map<String, dynamic>>[item('Gel', 5, 4000, 0)]},
          ],
          'services': <Map<String, dynamic>>[],
        },
      };
      await _open(t, _FakeMoney(extra: hidden));

      expect(find.text('Sales by category'), findsOneWidget);
      expect(find.text('Profit by category'), findsNothing);
      expect((t.widget(_k('cat_profit_goods_Nywele')) as Text).data, 'TSH 14,000');
    });

    testWidgets('a month with no sales has no such section', (t) async {
      await _open(t, _FakeMoney(extra: <String, dynamic>{'profit_by_category': <String, dynamic>{'goods': <dynamic>[], 'services': <dynamic>[]}}));

      expect(_k('by_category_title'), findsNothing);
    });

    testWidgets('an older server that sends nothing about categories shows no section and nothing breaks', (t) async {
      await _open(t, _FakeMoney());

      expect(_k('by_category_title'), findsNothing);
      expect(_k('fig_net'), findsOneWidget);
    });
  });

  group('profit by category: goods, services and the totals', () {
    Map<String, dynamic> part(num sales, num cost, List<Map<String, dynamic>> items) => <String, dynamic>{'category': 'Nywele', 'qty': 5, 'sales': sales, 'cost': cost, 'profit': sales - cost, 'margin_percent': 80, 'items': items};
    final Map<String, dynamic> salon = <String, dynamic>{
      'profit_by_category': <String, dynamic>{
        'goods': <dynamic>[],
        'services': <dynamic>[],
        'categories': <Map<String, dynamic>>[
          <String, dynamic>{
            'category': 'Nywele',
            'goods': part(15000, 6000, <Map<String, dynamic>>[<String, dynamic>{'name': 'Shampoo', 'qty': 3, 'sales': 15000, 'cost': 6000, 'profit': 9000}]),
            'services': part(80000, 6000, <Map<String, dynamic>>[
              <String, dynamic>{
                'name': 'Knotless', 'qty': 2, 'sales': 80000, 'cost': 6000, 'profit': 74000,
                'materials': <Map<String, dynamic>>[<String, dynamic>{'name': 'Gel ya nywele', 'qty': 4, 'cost': 6000}],
              },
            ]),
            'total': <String, dynamic>{'category': 'Nywele', 'qty': 8, 'sales': 95000, 'cost': 12000, 'profit': 83000, 'margin_percent': 87.4},
          },
        ],
        'totals': <String, dynamic>{
          'goods': <String, dynamic>{'sales': 15000, 'cost': 6000, 'profit': 9000},
          'services': <String, dynamic>{'sales': 80000, 'cost': 6000, 'profit': 74000},
          'all': <String, dynamic>{'sales': 95000, 'cost': 12000, 'profit': 83000},
        },
      },
    };

    testWidgets('a category shows its total, and opens to its goods and services with subtotals, the goods each service used, and the category total', (t) async {
      await _open(t, _FakeMoney(extra: salon));

      expect((t.widget(_k('cat_total_Nywele')) as Text).data, 'TSH 83,000');
      await t.tap(_k('cat_block_Nywele'));
      await t.pumpAndSettle();
      expect(_k('cat_item_goods_Nywele_Shampoo'), findsOneWidget);
      expect(_k('cat_item_services_Nywele_Knotless'), findsOneWidget);
      // the service's profit beside the goods it used
      expect((t.widget(_k('cat_used_services_Nywele_Knotless')) as Text).data, contains('Goods used: Gel ya nywele'));
      expect((t.widget(_k('cat_used_services_Nywele_Knotless')) as Text).data, contains('Gel ya nywele ×4 (TSH 6,000)'));
      // subtotals of goods and of services, and the category's own total
      expect(find.descendant(of: _k('sub_goods_Nywele'), matching: find.text('TSH 9,000')), findsOneWidget);
      expect(find.descendant(of: _k('sub_services_Nywele'), matching: find.text('TSH 74,000')), findsOneWidget);
      expect(find.descendant(of: _k('cat_sum_Nywele'), matching: find.text('TSH 83,000')), findsOneWidget);
    });

    testWidgets('the totals of all the goods, all the services and everything close the section', (t) async {
      await _open(t, _FakeMoney(extra: salon));

      expect(find.descendant(of: _k('totals_goods'), matching: find.text('TSH 9,000')), findsOneWidget);
      expect(find.descendant(of: _k('totals_services'), matching: find.text('TSH 74,000')), findsOneWidget);
      expect(find.descendant(of: _k('totals_all'), matching: find.text('TSH 83,000')), findsOneWidget);
    });

    testWidgets('in Swahili', (t) async {
      await _open(t, _FakeMoney(extra: salon), sw: true);
      await t.tap(_k('cat_block_Nywele'));
      await t.pumpAndSettle();

      expect(find.text('Jumla ndogo ya huduma'), findsOneWidget);
      expect(find.text('Jumla ndogo ya bidhaa'), findsOneWidget);
      expect(find.text('Jumla ya kundi'), findsOneWidget);
      expect(find.text('Jumla yote'), findsOneWidget);
      expect((t.widget(_k('cat_used_services_Nywele_Knotless')) as Text).data, contains('Bidhaa zilizotumika'));
    });
  });

  group('the profit target', () {
    testWidgets('none yet: offered, and setting one sends the month and amount', (t) async {
      final _FakeMoney api = _FakeMoney();
      await _open(t, api);

      await t.tap(_k('target_set'));
      await t.pumpAndSettle();
      await t.enterText(_k('target_amount'), '2,000,000');
      await t.tap(_k('target_save'));
      await t.pumpAndSettle();

      expect(api.targets.single, ('2026-11', 2000000.0));
    });

    testWidgets('behind says so, with what is left and what it should be by today', (t) async {
      await _open(t, _FakeMoney(target: <String, dynamic>{'profit_target': 300000, 'profit': 120000, 'progress_percent': 40.0, 'left': 180000, 'over_by': 0, 'expected_by_today': 200000, 'days_left': 10, 'status': 'behind'}));

      expect(t.widget<Text>(_k('target_status')).data, 'Behind target');
      expect(t.widget<Text>(_k('target_numbers')).data, 'TSH 120K / TSH 300K');
      expect(find.textContaining('To go: TSH 180,000  ·  days 10  ·  By today you should have TSH 200,000'), findsOneWidget);
    });

    testWidgets('reached says so, and by how much it was passed', (t) async {
      await _open(t, _FakeMoney(target: <String, dynamic>{'profit_target': 100000, 'profit': 120000, 'progress_percent': 120.0, 'left': 0, 'over_by': 20000, 'expected_by_today': 70000, 'days_left': 10, 'status': 'reached'}));

      expect(t.widget<Text>(_k('target_status')).data, 'Target reached');
      expect(find.text('You are over the target by TSH 20,000.'), findsOneWidget);
    });

    testWidgets('a finished month that missed it says how short it fell, and offers no new target', (t) async {
      await _open(t, _FakeMoney(current: false, target: <String, dynamic>{'profit_target': 500000, 'profit': 120000, 'progress_percent': 24.0, 'left': 380000, 'over_by': 0, 'expected_by_today': 500000, 'days_left': 0, 'status': 'missed'}), month: '2026-10');

      expect(t.widget<Text>(_k('target_status')).data, 'Target missed');
      expect(find.text('You were short by TSH 380,000.'), findsOneWidget);
    });

    testWidgets('a finished month without a target shows no target card at all', (t) async {
      await _open(t, _FakeMoney(current: false), month: '2026-10');

      expect(_k('target_set'), findsNothing);
    });
  });

  group('where to improve', () {
    testWidgets('AI advice is marked AI, each item has its colour, and a fresh one can be asked for', (t) async {
      final _FakeMoney api = _FakeMoney(answer: _ai());
      await _open(t, api);

      expect(find.text('Where to improve'), findsOneWidget);
      expect(t.widget<Text>(_k('advice_source')).data, 'AI');
      expect(find.text('Collect from Baba Juma'), findsOneWidget);
      expect(find.text('Soda earned TSh 40,000.'), findsOneWidget);
      expect(find.byIcon(Icons.warning_amber_rounded), findsOneWidget);
      expect(find.byIcon(Icons.check_circle_outline), findsOneWidget);
      expect(find.byIcon(Icons.lightbulb_outline), findsOneWidget);

      await t.tap(_k('advice_refresh'));
      await t.pump();
      await t.pump();
      expect(api.adviceRefresh, <bool>[false, true]);
    });

    testWidgets('rule-based advice says "Rules", and says the AI was down when it was switched on but did not answer', (t) async {
      await _open(t, _FakeMoney(answer: <String, dynamic>{'items': <Map<String, dynamic>>[<String, dynamic>{'level': 'tip', 'title': 'Set a profit target', 'detail': 'x'}], 'source': 'rules', 'ai_available': true, 'refreshes_left': 5}));

      expect(t.widget<Text>(_k('advice_source')).data, 'Rules');
      expect(_k('advice_ai_down'), findsOneWidget);
    });

    testWidgets('no refresh is offered when none is left', (t) async {
      await _open(t, _FakeMoney(answer: <String, dynamic>{...(_ai()), 'refreshes_left': 0}));

      expect(t.widget<IconButton>(_k('advice_refresh')).onPressed, isNull);
    });
  });

  group('the lists the report cuts short', () {
    List<Map<String, dynamic>> sleepers(int n) => <Map<String, dynamic>>[for (int i = 1; i <= n; i++) <String, dynamic>{'name': 'Sleeper $i', 'quantity': i, 'value': 10000 * (n - i + 1)}];
    List<Map<String, dynamic>> owers(int n) => <Map<String, dynamic>>[for (int i = 1; i <= n; i++) <String, dynamic>{'name': 'Ower $i', 'owed': 1000 * (n - i + 1), 'days': i}];

    testWidgets('the best customers are the top five, the biggest first, and the section says so', (t) async {
      final List<Map<String, dynamic>> seven = <Map<String, dynamic>>[
        for (final (String, int) c in <(String, int)>[('Small', 10000), ('Third', 30000), ('Top', 90000), ('Fifth', 20000), ('Second', 50000), ('Fourth', 25000), ('Sixth', 15000)]) <String, dynamic>{'name': c.$1, 'purchases': 2, 'spent': c.$2},
      ];
      await _open(t, _FakeMoney(extra: <String, dynamic>{'top_customers': seven}));

      expect(t.widget<Text>(_k('best_title')).data, 'Top five best customers');
      final List<double> tops = <String>['Top', 'Second', 'Third', 'Fourth', 'Fifth'].map((String n) => t.getTopLeft(_k('cust_$n')).dy).toList();
      expect(tops, orderedEquals(<double>[...tops]..sort()), reason: 'the biggest first, in order');
      expect(_k('cust_Sixth'), findsNothing);
      expect(_k('cust_Small'), findsNothing);
    });

    testWidgets('in Swahili the section is "Wateja watano bora"', (t) async {
      await _open(t, _FakeMoney(), sw: true);

      expect(t.widget<Text>(_k('best_title')).data, 'Wateja watano bora');
    });

    testWidgets('sleeping stock shows six; "More" opens every product with what they add up to', (t) async {
      final _FakeMoney api = _FakeMoney(
        extra: <String, dynamic>{'slow_stock': sleepers(6), 'slow_stock_count': 9},
        lists: <String, dynamic>{'sleeping_stock': sleepers(9), 'sleeping_stock_value': 450000, 'debtors': <dynamic>[], 'debtors_total': 0},
      );
      await _open(t, api);

      expect(_k('slow_Sleeper 6'), findsOneWidget);
      expect(_k('slow_Sleeper 7'), findsNothing);
      expect(find.text('More (9)', findRichText: true), findsOneWidget);

      await t.ensureVisible(_k('slow_more'));
      await t.tap(_k('slow_more'));
      await t.pump();
      await t.pump();
      await t.pump(const Duration(milliseconds: 400));

      expect(api.listsAsked, 1);
      expect(t.widget<Text>(_k('report_list_summary')).data, '9 products have not sold in 30 days. Money tied up: TSH 450,000');
      for (int i = 0; i < 9; i++) {
        expect(_k('report_row_$i'), findsOneWidget);
      }
    });

    testWidgets('sleeping stock is a grid table: product, qty, value, with the total when every product is shown', (t) async {
      await _open(t, _FakeMoney(extra: <String, dynamic>{'slow_stock': sleepers(6), 'slow_stock_count': 6}));

      expect(_k('slow_table'), findsOneWidget);
      for (final String h in <String>['PRODUCT', 'QTY', 'VALUE']) {
        expect(find.descendant(of: _k('slow_table'), matching: find.text(h)), findsOneWidget);
      }
      expect(find.descendant(of: _k('slow_table'), matching: find.text('Sleeper 1')), findsOneWidget);
      expect(find.descendant(of: _k('slow_table'), matching: find.text('TSH 60,000')), findsOneWidget);
      expect(find.descendant(of: _k('slow_table'), matching: find.text('Total')), findsOneWidget);
      expect(find.descendant(of: _k('slow_table'), matching: find.text('21')), findsOneWidget);
      expect(find.descendant(of: _k('slow_table'), matching: find.text('TSH 210,000')), findsOneWidget);
    });

    testWidgets('top products, best customers and who owes me are grid tables too, and the "More" buttons are still there', (t) async {
      await _open(t, _FakeMoney(extra: <String, dynamic>{'slow_stock': sleepers(6), 'slow_stock_count': 9, 'debtors': owers(10), 'debtors_count': 14}));

      expect(_k('top_table'), findsOneWidget);
      for (final String h in <String>['PRODUCT', 'QTY', 'SOLD', 'PROFIT']) {
        expect(find.descendant(of: _k('top_table'), matching: find.text(h)), findsOneWidget);
      }
      expect(_k('best_table'), findsOneWidget);
      for (final String h in <String>['CUSTOMER', 'BUYS', 'SPENT']) {
        expect(find.descendant(of: _k('best_table'), matching: find.text(h)), findsOneWidget);
      }
      expect(_k('debtors_table'), findsOneWidget);
      for (final String h in <String>['CUSTOMER', 'DAYS', 'OWES']) {
        expect(find.descendant(of: _k('debtors_table'), matching: find.text(h)), findsOneWidget);
      }
      // a debtor's row can still be tapped (it opens Debts), and both "More" buttons stay under their tables
      expect(find.descendant(of: _k('debtor_Ower 1'), matching: find.byType(InkWell)), findsOneWidget);
      expect(_k('slow_more'), findsOneWidget);
      expect(_k('debtors_more'), findsOneWidget);
      expect(t.getTopLeft(_k('debtors_more')).dy, greaterThan(t.getTopLeft(_k('debtors_table')).dy));
    });

    testWidgets('a cut-short sleeping list has no total (it would not be the whole)', (t) async {
      await _open(t, _FakeMoney(extra: <String, dynamic>{'slow_stock': sleepers(6), 'slow_stock_count': 9}));

      expect(find.descendant(of: _k('slow_table'), matching: find.text('Total')), findsNothing);
    });

    testWidgets('no "More" when everything fits', (t) async {
      await _open(t, _FakeMoney(extra: <String, dynamic>{'slow_stock': sleepers(6), 'slow_stock_count': 6, 'debtors': owers(10), 'debtors_count': 10}));

      expect(_k('slow_more'), findsNothing);
      expect(_k('debtors_more'), findsNothing);
    });

    testWidgets('who owes me shows ten; "More" opens everyone with the total', (t) async {
      final _FakeMoney api = _FakeMoney(
        extra: <String, dynamic>{'debtors': owers(10), 'debtors_count': 14},
        lists: <String, dynamic>{'sleeping_stock': <dynamic>[], 'sleeping_stock_value': 0, 'debtors': owers(14), 'debtors_total': 105000},
      );
      await _open(t, api);

      expect(_k('debtor_Ower 10'), findsOneWidget);
      expect(_k('debtor_Ower 11'), findsNothing);
      expect(find.text('More (14)', findRichText: true), findsOneWidget);

      await t.ensureVisible(_k('debtors_more'));
      await t.tap(_k('debtors_more'));
      await t.pump();
      await t.pump();
      await t.pump(const Duration(milliseconds: 400));

      expect(t.widget<Text>(_k('report_list_summary')).data, '14 customers owe TSH 105,000 in all');
      expect(_k('report_row_13'), findsOneWidget);
    });

    testWidgets('a "More" that cannot load stays on the report', (t) async {
      await _open(t, _FakeMoney(extra: <String, dynamic>{'slow_stock': sleepers(6), 'slow_stock_count': 9}));

      await t.ensureVisible(_k('slow_more'));
      await t.tap(_k('slow_more'));
      await t.pump();
      await t.pump();
      await t.pump(const Duration(seconds: 6));

      expect(_k('report_full_list'), findsNothing);
    });
  });

  group('the advice holds at most five pieces', () {
    Map<String, dynamic> rulesAnswer(String? error, {bool available = true}) => <String, dynamic>{
          'items': <Map<String, dynamic>>[<String, dynamic>{'level': 'tip', 'title': 'x', 'detail': 'y'}],
          'source': 'rules', 'ai_available': available, 'ai_error': error, 'refreshes_left': 5,
        };

    testWidgets('six from the server show five', (t) async {
      final Map<String, dynamic> six = <String, dynamic>{
        'source': 'ai', 'ai_available': true, 'refreshes_left': 4,
        'items': <Map<String, dynamic>>[for (int i = 0; i < 6; i++) <String, dynamic>{'level': 'tip', 'title': 'Advice $i', 'detail': 'Detail $i'}],
      };
      await _open(t, _FakeMoney(answer: six));

      for (int i = 0; i < 5; i++) {
        expect(_k('advice_$i'), findsOneWidget);
      }
      expect(_k('advice_5'), findsNothing);
    });

    testWidgets('when the AI did not answer it says why, in plain words', (t) async {
      await _open(t, _FakeMoney(answer: rulesAnswer('AI answered 429')));

      expect(t.widget<Text>(_k('advice_ai_down')).data, "The AI could not answer just now, so this advice comes from the app's own calculations. (the AI's usage limit is used up)");
    });

    testWidgets('in Swahili', (t) async {
      await _open(t, _FakeMoney(answer: rulesAnswer('AI answered 401')), sw: true);

      expect(t.widget<Text>(_k('advice_ai_down')).data, 'AI haikuweza kujibu sasa, kwa hiyo ushauri huu umetokana na hesabu za mfumo. (ufunguo wa AI si sahihi)');
    });

    testWidgets('no message at all when the AI is not switched on', (t) async {
      await _open(t, _FakeMoney(answer: rulesAnswer(null, available: false)));

      expect(_k('advice_ai_down'), findsNothing);
    });
  });

  group('moving between months', () {
    testWidgets('the arrows load the month before, and the next one is limited to the month after this one', (t) async {
      final _FakeMoney api = _FakeMoney();
      await _open(t, api);

      await t.tap(_k('month_prev'));
      await t.pump();
      await t.pump();
      expect(find.text('October 2026'), findsOneWidget);
      expect(api.asked.last, '2026-10');
      await t.tap(_k('month_next'));
      await t.pump();
      await t.pump();
      expect(api.asked.last, '2026-11');
      expect(t.widget<IconButton>(_k('month_next')).onPressed, isNotNull, reason: 'the next month can be opened to set a target for it');
    });

    testWidgets('the month after the next one cannot be opened', (t) async {
      await _open(t, _FakeMoney(), month: '2026-12');

      expect(t.widget<IconButton>(_k('month_next')).onPressed, isNull);
    });

    testWidgets('across a year end', (t) async {
      final _FakeMoney api = _FakeMoney();
      await _open(t, api, month: '2026-01');

      await t.tap(_k('month_prev'));
      await t.pump();
      await t.pump();
      expect(api.asked.last, '2025-12');
      expect(find.text('December 2025'), findsOneWidget);
    });
  });

  testWidgets('a failed load says why instead of showing numbers', (t) async {
    await _open(t, _FakeMoney(failReport: true));

    expect(find.textContaining('No connection'), findsOneWidget);
    expect(_k('fig_net'), findsNothing);
  });

  group('the card on the dashboard', () {
    Future<void> card(WidgetTester t, MoneyApi api, {bool sw = false}) async {
      SharedPreferences.setMockInitialValues(<String, Object>{});
      await LocalizationService.instance.changeLanguage(sw ? 'sw' : 'en');
      addTearDown(() => LocalizationService.instance.changeLanguage('en'));
      await t.pumpWidget(
        ChangeNotifierProvider<LocalizationService>.value(
          value: LocalizationService.instance,
          child: MaterialApp(home: Scaffold(body: MonthSummaryCard(api: api))),
        ),
      );
      await t.pump();
      await t.pump();
    }

    testWidgets('shows the profit, the trend against last month and the target bar', (t) async {
      await card(t, _FakeMoney(target: <String, dynamic>{'profit_target': 300000, 'profit': 120000, 'progress_percent': 40.0, 'left': 180000, 'over_by': 0, 'expected_by_today': 200000, 'days_left': 10, 'status': 'behind'}));

      expect(t.widget<Text>(_k('month_profit')).data, 'TSH 120,000');
      expect(t.widget<Text>(_k('month_trend')).data, '+50%');
      expect(find.text('Profit this month · ahead of last month'), findsOneWidget);
      expect(find.text('Target TSH 300K  ·  40%  ·  behind'), findsOneWidget);
    });

    testWidgets('down shows a minus; in Swahili it is Swahili', (t) async {
      await card(t, _FakeMoney(dir: 'down'), sw: true);

      expect(t.widget<Text>(_k('month_trend')).data, '-30%');
      expect(find.text('Faida ya mwezi huu · nyuma ya mwezi uliopita'), findsOneWidget);
    });

    testWidgets('a tap opens the whole report', (t) async {
      await card(t, _FakeMoney());

      await t.tap(_k('month_summary'));
      await t.pumpAndSettle();

      expect(find.text('Monthly report'), findsOneWidget);
    });

    testWidgets('when the numbers cannot be loaded the card is simply not there', (t) async {
      await card(t, _FakeMoney(failReport: true));

      expect(_k('month_summary'), findsNothing);
    });
  });

  test('month names and short money', () {
    expect(monthName('2026-03', sw: true), 'Machi 2026');
    expect(monthName('2026-12', sw: false), 'December 2026');
    expect(shortMoney(1250000), 'TSH 1.25M');
    expect(shortMoney(45000), 'TSH 45K');
    expect(shortMoney(9500), 'TSH 9,500');
    expect(shortMoney(-2000000), '-TSH 2M');
  });

  group('a month or one day', () {
    testWidgets('Yesterday asks for that one day, names it, and leaves out the month-only target and advice; Month goes back', (t) async {
      final _FakeMoney api = _FakeMoney();
      await _open(t, api);
      expect(find.text('Monthly report'), findsOneWidget);

      await t.tap(_k('day_yesterday'));
      await t.pump();
      await t.pump();
      await t.pump();
      expect(api.askedDays, <String>['2026-11-19']);
      expect(t.widget<Text>(_k('month_title')).data, 'Thursday, 19 November 2026');
      expect(find.text('Daily report'), findsOneWidget);
      expect(find.text('The day in numbers'), findsOneWidget);
      expect(_k('target_set'), findsNothing);
      expect(_k('target_status'), findsNothing);
      expect(find.byIcon(Icons.auto_awesome), findsNothing, reason: 'the advice is for a month');

      // back one day, and forward again (never past today)
      await t.tap(_k('month_prev'));
      await t.pump();
      await t.pump();
      expect(api.askedDays.last, '2026-11-18');
      await t.tap(_k('day_today'));
      await t.pump();
      await t.pump();
      expect(api.askedDays.last, '2026-11-20');
      expect(t.widget<IconButton>(_k('month_next')).onPressed, isNull);

      await t.tap(_k('mode_month'));
      await t.pump();
      await t.pump();
      expect(t.widget<Text>(_k('month_title')).data, 'November 2026');
      expect(api.asked.last, '2026-11');
    });

    testWidgets('a tap on the month opens a month calendar', (t) async {
      final _FakeMoney api = _FakeMoney();
      await _open(t, api);
      await t.tap(_k('month_pick'));
      await t.pumpAndSettle();
      await t.tap(_k('picker_month_2026-09'));
      await t.pump();
      await t.pump();
      expect(api.asked.last, '2026-09');
      expect(t.widget<Text>(_k('month_title')).data, 'September 2026');
    });
  });
}

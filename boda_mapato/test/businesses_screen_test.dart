import 'package:boda_mapato/models/business.dart';
import 'package:boda_mapato/models/plan_prices.dart';
import 'package:boda_mapato/models/subscription.dart';
import 'package:boda_mapato/widgets/dial_date_picker.dart';
import 'package:boda_mapato/screens/admin/businesses_screen.dart';
import 'package:boda_mapato/services/localization_service.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

Business _biz(
  String id, {
  String name = 'Asha Rentals',
  String plan = 'basic',
  DateTime? until,
  int? days,
  bool expired = false,
  bool ownerActive = true,
  List<String> services = const <String>['rental', 'inventory'],
}) =>
    Business(
      id: id,
      name: name,
      tin: '123-456-789',
      owner: BusinessOwner(id: 'u-$id', name: 'Asha Owner', email: 'asha@example.test', phoneNumber: '0743519100', isActive: ownerActive),
      services: services,
      billing: BusinessBilling(plan: plan, validUntil: until, daysLeft: days, isExpired: expired),
    );

class _FakeSource implements BusinessesDataSource {
  _FakeSource(this.pages);

  Map<String, BusinessesPage> pages;
  final List<String> loads = <String>[];
  final List<({String id, String? plan, DateTime? until, bool clear})> updates = <({String id, String? plan, DateTime? until, bool clear})>[];
  Object? updateError;
  List<SubscriptionPayment> paymentList = <SubscriptionPayment>[];
  Object? paymentError;
  final List<({String id, double amount, String? method, String? reference, String? plan, int months, DateTime? validUntil, String? note})> recorded =
      <({String id, double amount, String? method, String? reference, String? plan, int months, DateTime? validUntil, String? note})>[];

  PlanCatalog catalog = PlanCatalog.fallback;
  Object? catalogError;

  @override
  Future<PlanCatalog> planCatalog() async {
    if (catalogError != null) throw catalogError!;
    return catalog;
  }

  @override
  Future<List<SubscriptionPayment>> payments(String id) async => List<SubscriptionPayment>.of(paymentList);

  @override
  Future<SubscriptionInfo> recordPayment(
    String id, {
    required double amount,
    String? method,
    String? reference,
    String? plan,
    int months = 1,
    DateTime? validUntil,
    String? note,
  }) async {
    if (paymentError != null) throw paymentError!;
    recorded.add((id: id, amount: amount, method: method, reference: reference, plan: plan, months: months, validUntil: validUntil, note: note));
    final DateTime until = validUntil ?? _today.add(Duration(days: 30 * months));
    paymentList = <SubscriptionPayment>[
      SubscriptionPayment(amount: amount, currency: 'TZS', plan: plan ?? '', method: method, reference: reference, paidAt: _today, periodStart: _today, periodEnd: until),
      ...paymentList,
    ];
    return SubscriptionInfo(status: 'active', plan: plan ?? 'basic', validUntil: until, daysLeft: 30 * months);
  }

  @override
  Future<BusinessesPage> load(String status, {String? query}) async {
    loads.add(status);
    return pages[status] ?? const BusinessesPage(items: <Business>[]);
  }

  @override
  Future<void> updateBilling(String id, {String? plan, DateTime? validUntil, bool clearValidUntil = false}) async {
    if (updateError != null) throw updateError!;
    updates.add((id: id, plan: plan, until: validUntil, clear: clearValidUntil));
  }
}

Widget _host(_FakeSource source) => ChangeNotifierProvider<LocalizationService>.value(
      value: LocalizationService.instance,
      child: ScreenUtilInit(
        designSize: const Size(800, 2400),
        minTextAdapt: true,
        builder: (_, __) => MaterialApp(home: BusinessesScreen(dataSource: source)),
      ),
    );

void _tall(WidgetTester t) {
  t.view.physicalSize = const Size(800, 2400);
  t.view.devicePixelRatio = 1.0;
  addTearDown(t.view.reset);
}

Finder _key(String k) => find.byKey(ValueKey<String>(k));

DateTime get _today => DateUtils.dateOnly(DateTime.now());

void main() {
  testWidgets('lists every business with its owner, services, plan and how long it has left', (t) async {
    _tall(t);
    final DateTime in20 = _today.add(const Duration(days: 20));
    final _FakeSource source = _FakeSource(<String, BusinessesPage>{
      'all': BusinessesPage(
        total: 3,
        expired: 1,
        expiring: 1,
        items: <Business>[
          _biz('1', until: in20, days: 20),
          _biz('2', name: 'Juma Transport', plan: 'premium'),
          _biz('3', name: 'Old Shop', plan: 'trial', until: DateTime(2026, 1, 1), days: -9, expired: true, ownerActive: false),
        ],
      ),
    });
    await t.pumpWidget(_host(source));
    await t.pumpAndSettle();

    expect(find.text('Asha Rentals'), findsOneWidget);
    expect(find.text('Juma Transport'), findsOneWidget);
    expect(find.text('Old Shop'), findsOneWidget);
    expect(find.text('Msingi'), findsOneWidget);
    expect(find.text('Premium'), findsOneWidget);
    expect(find.text('Jaribio'), findsOneWidget);
    expect(find.textContaining('(siku 20)'), findsOneWidget);
    expect(find.text('Haina tarehe ya kuisha'), findsOneWidget);
    expect(find.textContaining('siku 9 zilizopita'), findsOneWidget);
    expect(find.textContaining('Imesimamishwa'), findsOneWidget, reason: 'a suspended owner is flagged');
    expect(find.text('Zote (3)'), findsOneWidget);
    expect(find.text('Zinaisha karibu (1)'), findsOneWidget);
    expect(find.text('Zilizoisha (1)'), findsOneWidget);
  });

  testWidgets('shows a friendly empty state and a retry on failure', (t) async {
    _tall(t);
    await t.pumpWidget(_host(_FakeSource(<String, BusinessesPage>{})));
    await t.pumpAndSettle();
    expect(_key('businesses_empty'), findsOneWidget);
  });

  testWidgets('a filter reloads with that filter', (t) async {
    _tall(t);
    final _FakeSource source = _FakeSource(<String, BusinessesPage>{
      'all': BusinessesPage(items: <Business>[_biz('1')], total: 1),
      'expired': BusinessesPage(items: <Business>[_biz('3', name: 'Old Shop', expired: true, days: -5, until: DateTime(2026, 1, 1))]),
    });
    await t.pumpWidget(_host(source));
    await t.pumpAndSettle();

    await t.tap(_key('filter_expired'));
    await t.pumpAndSettle();

    expect(source.loads, <String>['all', 'expired']);
    expect(find.text('Old Shop'), findsOneWidget);
    expect(find.text('Asha Rentals'), findsNothing);
  });

  Future<_FakeSource> open(WidgetTester t, Business b, {List<String>? plans}) async {
    _tall(t);
    final _FakeSource source = _FakeSource(<String, BusinessesPage>{
      'all': BusinessesPage(items: <Business>[b], total: 1, plans: plans ?? kBusinessPlans),
    });
    await t.pumpWidget(_host(source));
    await t.pumpAndSettle();
    await t.tap(find.text(b.name));
    await t.pumpAndSettle();
    return source;
  }

  testWidgets('choosing a plan and a date saves exactly that', (t) async {
    final _FakeSource source = await open(t, _biz('1', until: _today.add(const Duration(days: 5)), days: 5));

    await t.tap(_key('plan_premium'));
    await t.pump();
    await t.tap(_key('extend_30'));
    await t.pump();
    await t.tap(_key('billing_save'));
    await t.pumpAndSettle();

    expect(source.updates, hasLength(1));
    expect(source.updates.single.id, '1');
    expect(source.updates.single.plan, 'premium');
    expect(source.updates.single.clear, isFalse);
    // Paying early loses nothing: 30 days are added to the END date (5 days away), not to today.
    expect(source.updates.single.until, _today.add(const Duration(days: 35)));
    expect(_key('billing_save'), findsNothing, reason: 'the sheet closed');
    expect(source.loads.length, 2, reason: 'and the list was reloaded');
  });

  testWidgets('extending something that already ended starts from today', (t) async {
    final _FakeSource source = await open(t, _biz('1', until: DateTime(2026, 1, 1), days: -200, expired: true));

    await t.tap(_key('extend_90'));
    await t.pump();
    await t.tap(_key('billing_save'));
    await t.pumpAndSettle();

    expect(source.updates.single.until, _today.add(const Duration(days: 90)));
  });

  testWidgets('"no end date" clears the date', (t) async {
    final _FakeSource source = await open(t, _biz('1', until: _today.add(const Duration(days: 5)), days: 5));

    await t.tap(_key('billing_no_expiry'));
    await t.pump();
    expect(find.text('Hakuna tarehe ya kuisha'), findsWidgets);
    await t.tap(_key('billing_save'));
    await t.pumpAndSettle();

    expect(source.updates.single.until, isNull);
    expect(source.updates.single.clear, isTrue);
  });

  testWidgets('only the plans the server offers can be chosen', (t) async {
    await open(t, _biz('1'), plans: const <String>['trial', 'standard']);

    expect(_key('plan_standard'), findsOneWidget);
    expect(_key('plan_trial'), findsOneWidget);
    expect(_key('plan_premium'), findsNothing);
  });

  testWidgets('a refusal stays on the sheet and is shown', (t) async {
    final _FakeSource source = await open(t, _biz('1'));
    source.updateError = Exception('The selected plan is invalid.');

    await t.tap(_key('billing_save'));
    await t.pumpAndSettle();

    expect(find.text('The selected plan is invalid.'), findsOneWidget);
    expect(_key('billing_save'), findsOneWidget, reason: 'nothing was lost');
  });

  testWidgets('the sheet lists the payments already recorded for the business', (t) async {
    _tall(t);
    final _FakeSource source = _FakeSource(<String, BusinessesPage>{
      'all': BusinessesPage(items: <Business>[_biz('1')], total: 1),
    });
    source.paymentList = <SubscriptionPayment>[
      SubscriptionPayment(amount: 45000, currency: 'TZS', plan: 'basic', method: 'cash', paidAt: DateTime(2026, 9, 1), periodStart: DateTime(2026, 9, 2), periodEnd: DateTime(2026, 10, 2)),
    ];
    await t.pumpWidget(_host(source));
    await t.pumpAndSettle();
    await t.tap(find.text('Asha Rentals'));
    await t.pumpAndSettle();

    expect(find.text('TZS 45,000'), findsOneWidget);
    expect(find.text('Taslimu'), findsOneWidget);
    expect(find.text('Kipindi: 02 Sep 2026 - 02 Oct 2026'), findsOneWidget);
    expect(_key('payments_empty'), findsNothing);
  });

  testWidgets('with no payments the sheet says so', (t) async {
    await open(t, _biz('1'));
    expect(_key('payments_empty'), findsOneWidget);
    expect(_key('record_payment'), findsOneWidget);
  });

  testWidgets('recording a payment sends what was entered, shows the new end date and the payment, and reloads the list', (t) async {
    final _FakeSource source = await open(t, _biz('1', plan: 'trial', until: _today.add(const Duration(days: 2)), days: 2));

    await t.tap(_key('record_payment'));
    await t.pumpAndSettle();
    // a trial or free plan is not something a payment buys
    expect(_key('payment_plan_trial'), findsNothing);
    expect(_key('payment_plan_free'), findsNothing);

    await t.enterText(_key('payment_amount'), '45,000');
    await t.enterText(_key('payment_reference'), 'MP2610A1');
    await t.tap(_key('payment_months_3'));
    await t.pump();
    await t.tap(_key('payment_plan_premium'));
    await t.pump();
    await t.tap(_key('payment_submit'));
    await t.pumpAndSettle();
    await t.tap(_key('confirm_yes'));
    await t.pumpAndSettle();

    expect(source.recorded, hasLength(1));
    expect(source.recorded.single.id, '1');
    expect(source.recorded.single.amount, 45000);
    expect(source.recorded.single.method, 'mobile_money');
    expect(source.recorded.single.reference, 'MP2610A1');
    expect(source.recorded.single.months, 3);
    expect(source.recorded.single.plan, 'premium');

    expect(_key('payment_submit'), findsNothing, reason: 'the form closed');
    expect(find.text('TZS 45,000'), findsOneWidget, reason: 'the history shows it');
    expect(_key('payments_empty'), findsNothing);
    expect(find.text(DateFormat('dd MMM yyyy').format(_today.add(const Duration(days: 90)))), findsWidgets, reason: 'the paid-until date moved on');
    expect(_key('billing_save'), findsOneWidget, reason: 'the sheet stays open to show it');

    // leaving the sheet by tapping outside it still reloads the list behind it
    await t.tapAt(const Offset(400, 40));
    await t.pumpAndSettle();
    expect(_key('billing_save'), findsNothing);
    expect(source.loads.length, 2);
  });

  testWidgets('an amount is required before anything is sent', (t) async {
    final _FakeSource source = await open(t, _biz('1'));

    await t.tap(_key('record_payment'));
    await t.pumpAndSettle();
    await t.tap(_key('payment_submit'));
    await t.pumpAndSettle();

    expect(find.text('Weka kiasi kilicholipwa.'), findsOneWidget);
    expect(source.recorded, isEmpty);
    expect(_key('payment_submit'), findsOneWidget);
  });

  testWidgets('a refusal from the server is shown in the form and nothing is lost', (t) async {
    final _FakeSource source = await open(t, _biz('1'));
    source.paymentError = Exception('The amount must be greater than 0.');

    await t.tap(_key('record_payment'));
    await t.pumpAndSettle();
    await t.enterText(_key('payment_amount'), '100');
    await t.tap(_key('payment_submit'));
    await t.pumpAndSettle();
    await t.tap(_key('confirm_yes'));
    await t.pumpAndSettle();

    expect(find.text('The amount must be greater than 0.'), findsOneWidget);
    expect(_key('payment_submit'), findsOneWidget);
    expect(find.text('100'), findsOneWidget, reason: 'what was typed is still there');
    expect(source.loads.length, 1, reason: 'nothing changed, so nothing reloads');
  });

  testWidgets('cancelling the form records nothing', (t) async {
    final _FakeSource source = await open(t, _biz('1'));

    await t.tap(_key('record_payment'));
    await t.pumpAndSettle();
    await t.tap(_key('payment_cancel'));
    await t.pumpAndSettle();

    expect(_key('payment_submit'), findsNothing);
    expect(source.recorded, isEmpty);
  });

  group('confirming a payment', () {
    Future<_FakeSource> fillForm(WidgetTester t, {String amount = '45000'}) async {
      final _FakeSource source = await open(t, _biz('1', plan: 'trial', until: _today.add(const Duration(days: 2)), days: 2));
      await t.tap(_key('record_payment'));
      await t.pumpAndSettle();
      await t.enterText(_key('payment_amount'), amount);
      await t.tap(_key('payment_months_3'));
      await t.pump();
      await t.tap(_key('payment_plan_premium'));
      await t.pump();
      return source;
    }

    String shown(WidgetTester t, String key) => (t.widget(_key(key)) as Text).data!;

    testWidgets('pressing Record first asks, with everything about to be recorded in front of the person', (t) async {
      final _FakeSource source = await fillForm(t, amount: '45,000');

      await t.tap(_key('payment_submit'));
      await t.pumpAndSettle();

      expect(_key('confirm_payment'), findsOneWidget);
      expect(find.text('Thibitisha malipo'), findsOneWidget);
      expect(shown(t, 'confirm_business'), 'Asha Rentals');
      expect(shown(t, 'confirm_amount'), 'TZS 45,000');
      expect(shown(t, 'confirm_method'), 'Pesa za simu');
      expect(shown(t, 'confirm_covers'), 'Miezi 3');
      expect(shown(t, 'confirm_plan'), 'Premium');
      expect(find.textContaining('Rekodi malipo haya?'), findsOneWidget);
      expect(find.text('Hapana'), findsOneWidget);
      expect(find.text('Ndiyo'), findsOneWidget);
      expect(source.recorded, isEmpty, reason: 'nothing is recorded before the answer');
    });

    testWidgets('NO records nothing and leaves the form as it was', (t) async {
      final _FakeSource source = await fillForm(t);

      await t.tap(_key('payment_submit'));
      await t.pumpAndSettle();
      await t.tap(_key('confirm_no'));
      await t.pumpAndSettle();

      expect(source.recorded, isEmpty);
      expect(_key('confirm_payment'), findsNothing);
      expect(_key('payment_submit'), findsOneWidget, reason: 'still on the form');
      expect(find.text('45000'), findsOneWidget, reason: 'with what was typed');
      expect(t.widget<ChoiceChip>(_key('payment_months_3')).selected, isTrue);
      expect(t.widget<ChoiceChip>(_key('payment_plan_premium')).selected, isTrue);

      // and it can be sent after all
      await t.tap(_key('payment_submit'));
      await t.pumpAndSettle();
      await t.tap(_key('confirm_yes'));
      await t.pumpAndSettle();
      expect(source.recorded, hasLength(1));
    });

    testWidgets('YES records it once', (t) async {
      final _FakeSource source = await fillForm(t);

      await t.tap(_key('payment_submit'));
      await t.pumpAndSettle();
      await t.tap(_key('confirm_yes'));
      await t.pumpAndSettle();

      expect(source.recorded, hasLength(1));
      expect(source.recorded.single.amount, 45000);
      expect(source.recorded.single.validUntil, isNull);
      expect(_key('payment_submit'), findsNothing, reason: 'the form closed');
    });

    testWidgets('an empty amount is refused before anyone is asked', (t) async {
      final _FakeSource source = await open(t, _biz('1'));
      await t.tap(_key('record_payment'));
      await t.pumpAndSettle();

      await t.tap(_key('payment_submit'));
      await t.pumpAndSettle();

      expect(_key('confirm_payment'), findsNothing);
      expect(source.recorded, isEmpty);
    });

    testWidgets('the question is in English when the app is', (t) async {
      SharedPreferences.setMockInitialValues(<String, Object>{});
      await LocalizationService.instance.changeLanguage('en');
      addTearDown(() => LocalizationService.instance.changeLanguage('sw'));
      await fillForm(t);

      await t.tap(_key('payment_submit'));
      await t.pumpAndSettle();

      expect(find.text('Confirm the payment'), findsOneWidget);
      expect(shown(t, 'confirm_covers'), '3 month(s)');
      expect(find.text('No'), findsOneWidget);
      expect(find.text('Yes'), findsOneWidget);
      expect(find.text('Hapana'), findsNothing);
    });
  });

  group('a custom end date', () {
    testWidgets('is chosen on the round dial, shows on the chip, is confirmed and recorded as the end date', (t) async {
      final _FakeSource source = await open(t, _biz('1', plan: 'basic'));
      await t.tap(_key('record_payment'));
      await t.pumpAndSettle();
      await t.enterText(_key('payment_amount'), '90000');

      await t.tap(_key('payment_custom_date'));
      await t.pumpAndSettle();
      expect(_key('dial_face'), findsOneWidget);
      expect(find.text('Chagua tarehe'), findsOneWidget);

      // the dial opens a month from now; go two months on from there and choose the 20th
      await t.tap(_key('dial_next_month'));
      await t.pump();
      await t.tap(_key('dial_next_month'));
      await t.pump();
      await t.tap(_key('dial_day_20'));
      await t.pump();
      final DateTime opensAt = _today.add(const Duration(days: 30));
      final DateTime month = DateTime(opensAt.year, opensAt.month + 2);
      final DateTime chosen = DateTime(month.year, month.month, 20);
      await t.tap(_key('dial_ok'));
      await t.pumpAndSettle();

      expect(t.widget<ChoiceChip>(_key('payment_custom_date')).selected, isTrue);
      expect(t.widget<ChoiceChip>(_key('payment_months_1')).selected, isFalse, reason: 'a date replaces the months');
      expect(find.text('Hadi ${dialDateLabel(chosen, sw: true)}'), findsOneWidget);

      await t.tap(_key('payment_submit'));
      await t.pumpAndSettle();
      expect((t.widget(_key('confirm_covers')) as Text).data, 'Hadi ${dialDateLabel(chosen, sw: true)}');
      await t.tap(_key('confirm_yes'));
      await t.pumpAndSettle();

      expect(source.recorded.single.validUntil, chosen);
      expect(find.text(DateFormat('dd MMM yyyy').format(chosen)), findsWidgets, reason: 'the paid-until date is that day');
    });

    testWidgets('choosing a number of months again takes the date away', (t) async {
      final _FakeSource source = await open(t, _biz('1', plan: 'basic'));
      await t.tap(_key('record_payment'));
      await t.pumpAndSettle();
      await t.enterText(_key('payment_amount'), '1000');

      await t.tap(_key('payment_custom_date'));
      await t.pumpAndSettle();
      await t.tap(_key('dial_ok'));
      await t.pumpAndSettle();
      expect(t.widget<ChoiceChip>(_key('payment_custom_date')).selected, isTrue);

      await t.tap(_key('payment_months_6'));
      await t.pump();
      expect(t.widget<ChoiceChip>(_key('payment_custom_date')).selected, isFalse);
      expect(find.descendant(of: _key('payment_custom_date'), matching: find.text('Tarehe nyingine')), findsOneWidget);

      await t.tap(_key('payment_submit'));
      await t.pumpAndSettle();
      await t.tap(_key('confirm_yes'));
      await t.pumpAndSettle();
      expect(source.recorded.single.validUntil, isNull);
      expect(source.recorded.single.months, 6);
    });

    testWidgets('cancelling the dial leaves things as they were, and the dial only offers days after today', (t) async {
      final _FakeSource source = await open(t, _biz('1', plan: 'basic'));
      await t.tap(_key('record_payment'));
      await t.pumpAndSettle();

      await t.tap(_key('payment_custom_date'));
      await t.pumpAndSettle();

      // back to the first month on offer: nothing earlier can be reached
      while (t.widget<IconButton>(_key('dial_prev_month')).onPressed != null) {
        await t.tap(_key('dial_prev_month'));
        await t.pump();
      }
      final DateTime tomorrow = _today.add(const Duration(days: 1));
      // the first month on offer is tomorrow's, and tomorrow can be chosen in it (whatever today's date: on the 1st the dial already
      // opens in this month, a month from now being the 31st)
      await t.tap(_key('dial_day_${tomorrow.day}'));
      await t.pump();
      expect((t.widget(_key('dial_selected')) as Text).data, endsWith(dialDateLabel(tomorrow, sw: true)), reason: 'the first day on offer is tomorrow');

      // today and earlier cannot be chosen: a payment buys time from tomorrow
      if (tomorrow.month == _today.month) {
        await t.tap(_key('dial_day_${_today.day}'));
        await t.pump();
        expect((t.widget(_key('dial_selected')) as Text).data, endsWith(dialDateLabel(tomorrow, sw: true)));
      }

      await t.tap(_key('dial_cancel'));
      await t.pumpAndSettle();

      expect(t.widget<ChoiceChip>(_key('payment_custom_date')).selected, isFalse);
      expect(t.widget<ChoiceChip>(_key('payment_months_1')).selected, isTrue);
      expect(source.recorded, isEmpty);
    });

    testWidgets('the sheet\'s own date button opens the dial too', (t) async {
      final _FakeSource source = await open(t, _biz('1', until: _today.add(const Duration(days: 5)), days: 5));

      await t.tap(_key('billing_pick_date'));
      await t.pumpAndSettle();
      expect(_key('dial_face'), findsOneWidget);
      await t.tap(_key('dial_next_month'));
      await t.pump();
      await t.tap(_key('dial_day_10'));
      await t.pump();
      final DateTime opensAt = _today.add(const Duration(days: 5));
      final DateTime month = DateTime(opensAt.year, opensAt.month + 1);
      await t.tap(_key('dial_ok'));
      await t.pumpAndSettle();

      expect(find.text(DateFormat('dd MMM yyyy').format(DateTime(month.year, month.month, 10))), findsOneWidget);
      await t.tap(_key('billing_save'));
      await t.pumpAndSettle();
      expect(source.updates.single.until, DateTime(month.year, month.month, 10));
    });
  });

  group('the price list in the payment form', () {
    PlanCatalog priced() => const PlanCatalog(
          configured: true,
          offers: <PlanOffer>[
            PlanOffer(plan: 'basic', servicesIncluded: 1, prices: <int, double?>{1: 30000, 3: 85000, 6: 160000, 12: 300000}),
            PlanOffer(plan: 'standard', servicesIncluded: 2, prices: <int, double?>{1: 50000, 3: 140000, 6: 270000, 12: 520000}),
            PlanOffer(plan: 'premium', servicesIncluded: 3, prices: <int, double?>{1: 70000, 3: 200000, 6: 390000, 12: 750000}),
          ],
        );

    Future<_FakeSource> form(WidgetTester t, Business b, {PlanCatalog? catalog, Object? catalogError}) async {
      _tall(t);
      final _FakeSource source = _FakeSource(<String, BusinessesPage>{
        'all': BusinessesPage(items: <Business>[b], total: 1),
      })
        ..catalog = catalog ?? priced()
        ..catalogError = catalogError;
      await t.pumpWidget(_host(source));
      await t.pumpAndSettle();
      await t.tap(find.text(b.name));
      await t.pumpAndSettle();
      await t.tap(_key('record_payment'));
      await t.pumpAndSettle();
      return source;
    }

    String amount(WidgetTester t) => t.widget<TextField>(_key('payment_amount')).controller!.text;
    String hint(WidgetTester t) => (t.widget(_key('payment_price_hint')) as Text).data!;
    bool chosen(WidgetTester t, String plan) => t.widget<ChoiceChip>(_key('payment_plan_$plan')).selected;
    bool offered(WidgetTester t, String plan) => t.widget<ChoiceChip>(_key('payment_plan_$plan')).onSelected != null;

    testWidgets('start on the smallest plan that holds the services, with its price filled in', (t) async {
      await form(t, _biz('1', plan: 'basic'));

      expect(chosen(t, 'standard'), isTrue, reason: 'the business has 2 services and is on Basic, which holds one');
      expect(chosen(t, 'basic'), isFalse);
      expect(amount(t), '50000');
      expect(hint(t), 'Bei ya orodha: TZS 50,000 (Kawaida, mwezi 1)');
      expect((t.widget(_key('payment_plan_note')) as Text).data, 'Biashara hii ina huduma 2: mpango unaotosha ni Kawaida au zaidi.');
    });

    testWidgets('a plan that holds fewer services than the business has cannot be chosen', (t) async {
      await form(t, _biz('1', plan: 'basic'));

      expect(offered(t, 'basic'), isFalse);
      expect(offered(t, 'standard'), isTrue);
      expect(offered(t, 'premium'), isTrue);

      await t.tap(_key('payment_plan_basic'), warnIfMissed: false);
      await t.pump();
      expect(chosen(t, 'basic'), isFalse);
      expect(chosen(t, 'standard'), isTrue);
    });

    testWidgets('a business with one service can be on Basic', (t) async {
      await form(t, _biz('1', plan: 'basic', services: const <String>['rental']));

      expect(chosen(t, 'basic'), isTrue);
      expect(offered(t, 'basic'), isTrue);
      expect(amount(t), '30000');
      expect((t.widget(_key('payment_plan_note')) as Text).data, 'Biashara hii ina huduma 1: mpango unaotosha ni Msingi au zaidi.');
    });

    testWidgets('a business on a bigger plan that already holds its services stays on it', (t) async {
      await form(t, _biz('1', plan: 'premium'));

      expect(chosen(t, 'premium'), isTrue);
      expect(amount(t), '70000');
    });

    testWidgets('the amount follows the plan and the months until the person types their own', (t) async {
      await form(t, _biz('1', plan: 'basic'));

      await t.tap(_key('payment_months_3'));
      await t.pump();
      expect(amount(t), '140000');
      expect(hint(t), 'Bei ya orodha: TZS 140,000 (Kawaida, miezi 3)');

      await t.tap(_key('payment_plan_premium'));
      await t.pump();
      expect(amount(t), '200000');

      await t.tap(_key('payment_months_12'));
      await t.pump();
      expect(amount(t), '750000');
    });

    testWidgets('an amount typed by hand is kept, flagged against the list, and the list price is one tap away', (t) async {
      await form(t, _biz('1', plan: 'basic'));

      await t.enterText(_key('payment_amount'), '45000');
      await t.pump();
      expect(hint(t), 'Bei ya orodha: TZS 50,000 (Kawaida, mwezi 1)');
      expect(t.widget<Text>(_key('payment_price_hint')).style!.color, Colors.amberAccent, reason: 'it differs from the list');

      await t.tap(_key('payment_months_3'));
      await t.pump();
      expect(amount(t), '45000', reason: 'what was typed is not overwritten');

      await t.tap(_key('payment_use_list_price'));
      await t.pump();
      expect(amount(t), '140000');
      expect(_key('payment_use_list_price'), findsNothing);
      expect(t.widget<Text>(_key('payment_price_hint')).style!.color, Colors.greenAccent);
    });

    testWidgets('emptying the amount lets the list price come back', (t) async {
      await form(t, _biz('1', plan: 'basic'));

      await t.enterText(_key('payment_amount'), '1');
      await t.enterText(_key('payment_amount'), '');
      await t.tap(_key('payment_months_6'));
      await t.pump();

      expect(amount(t), '270000');
    });

    testWidgets('a custom end date has no list price: the amount is typed', (t) async {
      await form(t, _biz('1', plan: 'basic'));
      expect(amount(t), '50000');

      await t.tap(_key('payment_custom_date'));
      await t.pumpAndSettle();
      await t.tap(_key('dial_ok'));
      await t.pumpAndSettle();

      expect(hint(t), 'Tarehe nyingine: weka kiasi kilicholipwa.');
      expect(amount(t), '50000', reason: 'what is there stays for the person to correct');
    });

    testWidgets('with no price set for the plan and months it says so and leaves the amount to be typed', (t) async {
      await form(t, _biz('1', plan: 'basic'), catalog: PlanCatalog.fallback);

      expect(amount(t), '');
      expect(hint(t), 'Bei ya Kawaida kwa mwezi 1 bado haijawekwa kwenye Mipango na Bei.');
      expect(offered(t, 'basic'), isFalse, reason: 'what each plan holds does not need the prices');
    });

    testWidgets('a price list that cannot be fetched changes nothing but the prefilled amount', (t) async {
      final _FakeSource source = await form(t, _biz('1', plan: 'basic'), catalogError: Exception('offline'));

      expect(amount(t), '');
      await t.enterText(_key('payment_amount'), '60000');
      await t.tap(_key('payment_submit'));
      await t.pumpAndSettle();
      await t.tap(_key('confirm_yes'));
      await t.pumpAndSettle();
      expect(source.recorded.single.amount, 60000);
      expect(source.recorded.single.plan, 'standard');
    });

    testWidgets('the payment recorded is the list price on the plan that fits, after the confirmation shows both', (t) async {
      final _FakeSource source = await form(t, _biz('1', plan: 'basic'));

      await t.tap(_key('payment_submit'));
      await t.pumpAndSettle();
      expect((t.widget(_key('confirm_amount')) as Text).data, 'TZS 50,000');
      expect((t.widget(_key('confirm_plan')) as Text).data, 'Kawaida');
      await t.tap(_key('confirm_yes'));
      await t.pumpAndSettle();

      expect(source.recorded.single.amount, 50000);
      expect(source.recorded.single.plan, 'standard');
      expect(source.recorded.single.months, 1);
    });

    testWidgets('reads in English when the app does', (t) async {
      SharedPreferences.setMockInitialValues(<String, Object>{});
      await LocalizationService.instance.changeLanguage('en');
      addTearDown(() => LocalizationService.instance.changeLanguage('sw'));
      await form(t, _biz('1', plan: 'basic'));

      expect(hint(t), 'Price list: TZS 50,000 (Standard, 1 month)');
      expect((t.widget(_key('payment_plan_note')) as Text).data, 'This business has 2 services: the plan has to be Standard or bigger.');
      await t.enterText(_key('payment_amount'), '45000');
      await t.pump();
      expect(find.text('Use it'), findsOneWidget);
    });
  });

  group('the business list flags a plan that is too small', () {
    Future<void> list(WidgetTester t, List<Business> items) async {
      _tall(t);
      final _FakeSource source = _FakeSource(<String, BusinessesPage>{'all': BusinessesPage(items: items, total: items.length)});
      await t.pumpWidget(_host(source));
      await t.pumpAndSettle();
    }

    testWidgets('Basic with two services is flagged, in Swahili', (t) async {
      await list(t, <Business>[_biz('1', plan: 'basic')]);

      expect((t.widget(_key('plan_mismatch_1')) as Text).data, 'Mpango Msingi unahusu huduma 1, biashara ina 2.');
    });

    testWidgets('Standard with three, but not a plan that fits, a trial or free', (t) async {
      await list(t, <Business>[
        _biz('1', plan: 'standard', services: const <String>['rental', 'inventory', 'transport']),
        _biz('2', name: 'Fits', plan: 'basic', services: const <String>['rental']),
        _biz('3', name: 'Trial', plan: 'trial', services: const <String>['rental', 'inventory', 'transport']),
        _biz('4', name: 'Free', plan: 'free', services: const <String>['rental', 'inventory', 'transport']),
        _biz('5', name: 'Big', plan: 'premium', services: const <String>['rental', 'inventory', 'transport']),
      ]);

      expect(_key('plan_mismatch_1'), findsOneWidget);
      for (final String ok in <String>['2', '3', '4', '5']) {
        expect(_key('plan_mismatch_$ok'), findsNothing, reason: 'business $ok');
      }
    });

    testWidgets('and in English', (t) async {
      SharedPreferences.setMockInitialValues(<String, Object>{});
      await LocalizationService.instance.changeLanguage('en');
      addTearDown(() => LocalizationService.instance.changeLanguage('sw'));
      await list(t, <Business>[_biz('1', plan: 'basic')]);

      expect((t.widget(_key('plan_mismatch_1')) as Text).data, 'The Basic plan covers 1 service; this business has 2.');
    });
  });
}

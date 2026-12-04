import 'package:boda_mapato/modules/groups/models/group_loan_models.dart';
import 'package:boda_mapato/modules/groups/models/group_models.dart';
import 'package:boda_mapato/modules/groups/screens/contributions_screen.dart';
import 'package:boda_mapato/modules/groups/screens/welfare_screen.dart';
import 'package:boda_mapato/modules/groups/screens/year_close_screen.dart';
import 'package:boda_mapato/modules/groups/services/groups_api.dart';
import 'package:boda_mapato/services/localization_service.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// The chairperson's suggestions (Shirima, 2026-12): a new contribution is called with it so it shows in the payment form, a name in use is
/// stopped, the leaders see everyone's debts (contributions and loans), help is asked only for oneself or a registered dependant, and the
/// books are closed year by year.
class _FakeApi extends GroupsApi {
  final List<String> calls = <String>[];

  @override
  Future<GroupMe> me() async => GroupMe.fromJson(_me(rights: const <String>[]));

  @override
  Future<List<GroupContributionType>> contributionTypes() async => <GroupContributionType>[
        GroupContributionType.fromJson(<String, dynamic>{'id': 16, 'name': 'JAMII', 'amount': 15000, 'frequency': 'monthly', 'due_day': 5, 'calls': 1}),
        GroupContributionType.fromJson(<String, dynamic>{'id': 18, 'name': 'SHEREHE', 'amount': 10000, 'frequency': 'event', 'calls': 0}),
      ];

  @override
  Future<int> addContributionType(final Map<String, dynamic> body) async {
    calls.add('add:${body['name']}:${body['frequency']}:${body['call_now']}:${body['call_label']}:${body['call_due_date'] != null}');
    return 22;
  }

  @override
  Future<GroupObligationPage> obligations({final String state = 'owing', final int? typeId, final int? memberId, final String? query, final int page = 1}) async =>
      GroupObligationPage.fromJson(<String, dynamic>{'data': <String, dynamic>{'obligations': <dynamic>[]}});

  @override
  Future<(List<GroupDebtRow>, GroupDebts)> debts() async => (
        <GroupDebtRow>[
          GroupDebtRow.fromJson(<String, dynamic>{'member_id': 3, 'member_name': 'Juma Ali', 'member_number': 'MEG-0003', 'contributions': 10000, 'contributions_count': 1, 'overdue_count': 1, 'loans': 50000, 'total': 60000}),
        ],
        GroupDebts.fromJson(<String, dynamic>{'contributions': 10000, 'loans': 50000, 'total': 60000}),
      );

  @override
  Future<List<GroupYear>> years() async => <GroupYear>[
        GroupYear.fromJson(<String, dynamic>{'year': 2026, 'status': 'open', 'can_close': true}),
        GroupYear.fromJson(<String, dynamic>{'year': 2025, 'status': 'closed', 'can_reopen': true, 'summary': <String, dynamic>{'cash_end': 800000, 'owing_contributions': 30000, 'owing_loans': 70000}}),
      ];

  @override
  Future<void> closeYear(final int year) async => calls.add('close:$year');

  @override
  Future<List<GroupBenefitRequest>> myBenefits() async => const <GroupBenefitRequest>[];

  @override
  Future<List<GroupBenefitType>> benefitTypes() async => <GroupBenefitType>[GroupBenefitType.fromJson(<String, dynamic>{'id': 4, 'name': 'Ugonjwa', 'amount': 150000, 'active': true})];

  @override
  Future<void> applyBenefit(final Map<String, dynamic> body) async => calls.add('ask:${body['type_id']}:${body['dependant_id'] ?? ''}:${body['relationship'] ?? ''}');
}

Map<String, dynamic> _me({required final List<String> rights, final bool owner = false}) => <String, dynamic>{
      'is_owner': owner,
      'rights': rights,
      'member': <String, dynamic>{'id': 1, 'full_name': 'Asha Juma', 'phone': '0712000001', 'status': 'active', 'member_number': 'MEG-0001'},
      'balances': <String, double>{'savings': 30000},
      'owing': <dynamic>[],
      'debts': <String, dynamic>{'contributions': 10000, 'loans': 50000, 'total': 60000, 'loans_count': 1},
      'dependants': <dynamic>[<String, dynamic>{'id': 9, 'name': 'Justine Kimaro', 'relationship': 'spouse'}],
      'settings': <String, dynamic>{'joining_fee': 80000, 'share_amount': 200000},
      'waiting': <String, int>{},
    };

const List<String> _chair = <String>['view_members', 'view_finance', 'manage_settings', 'manage_contributions', 'record_payments', 'approve_benefits'];

Future<void> _pump(final WidgetTester t, final Widget home) async {
  SharedPreferences.setMockInitialValues(<String, Object>{});
  await LocalizationService.instance.changeLanguage('en');
  t.view.physicalSize = const Size(411, 1300);
  t.view.devicePixelRatio = 1.0;
  addTearDown(t.view.reset);
  await t.pumpWidget(
    ChangeNotifierProvider<LocalizationService>.value(
      value: LocalizationService.instance,
      child: ScreenUtilInit(designSize: const Size(411, 1300), minTextAdapt: true, builder: (_, __) => MaterialApp(home: home)),
    ),
  );
  await t.pumpAndSettle();
}

void main() {
  test('what a member owes adds their loans to the contributions; an older server gives the contributions alone', () {
    expect(GroupMe.fromJson(_me(rights: const <String>[])).owedTotal, 60000);
    final Map<String, dynamic> old = _me(rights: const <String>[])
      ..remove('debts')
      ..['owing'] = <dynamic>[
        <String, dynamic>{'id': 1, 'member_id': 1, 'type_name': 'JAMII', 'period': '2026-12', 'amount_due': 15000, 'paid': 5000, 'remaining': 10000, 'due_date': '2026-12-05', 'state': 'due'},
      ];
    expect(GroupMe.fromJson(old).owedTotal, 10000);
    expect(GroupContributionType.fromJson(<String, dynamic>{'id': 1, 'name': 'X', 'amount': 1, 'frequency': 'event', 'calls': 0}).notCalled, isTrue);
    expect(GroupContributionType.fromJson(<String, dynamic>{'id': 1, 'name': 'X', 'amount': 1, 'frequency': 'event'}).notCalled, isFalse, reason: 'an older server says nothing');
  });

  testWidgets('a new event contribution is called with it, a name in use is stopped, and a never-called one says so', (final WidgetTester t) async {
    final _FakeApi api = _FakeApi();
    await _pump(t, ContributionsScreen(me: GroupMe.fromJson(_me(rights: _chair)), api: api, onChanged: () async {}));

    expect(find.byKey(const Key('grp_type_not_called_18')), findsOneWidget);
    expect(find.byKey(const Key('grp_type_not_called_16')), findsNothing);

    await t.tap(find.byKey(const Key('grp_type_add')));
    await t.pumpAndSettle();
    await t.enterText(find.byKey(const Key('grp_type_name')), ' sherehe');
    await t.enterText(find.byKey(const Key('grp_type_amount')), '20000');
    await t.pumpAndSettle();
    expect(find.byKey(const Key('grp_type_name_taken')), findsOneWidget);

    await t.enterText(find.byKey(const Key('grp_type_name')), 'Harusi');
    await t.tap(find.byKey(const Key('grp_type_freq_event')));
    await t.pumpAndSettle();
    expect(find.byKey(const Key('grp_type_name_taken')), findsNothing);
    expect(find.byKey(const Key('grp_type_call_due')), findsOneWidget);
    // an event called now must say whom it is for before it can be saved
    await t.tap(find.byKey(const Key('grp_type_save')));
    await t.pumpAndSettle();
    expect(api.calls, isEmpty);
    await t.enterText(find.byKey(const Key('grp_type_call_label')), 'Harusi ya Juma');
    await t.pumpAndSettle();
    await t.ensureVisible(find.byKey(const Key('grp_type_save')));
    await t.tap(find.byKey(const Key('grp_type_save')));
    await t.pumpAndSettle();
    expect(api.calls, <String>['add:Harusi:event:true:Harusi ya Juma:true']);
    expect(find.textContaining('22 member(s) now owe it'), findsOneWidget);
    await t.pump(const Duration(seconds: 6));
    await t.pumpAndSettle();
  });

  testWidgets('Debts lists each member with contributions and loans, and the total', (final WidgetTester t) async {
    final _FakeApi api = _FakeApi();
    await _pump(t, ContributionsScreen(me: GroupMe.fromJson(_me(rights: _chair)), api: api, onChanged: () async {}));
    await t.ensureVisible(find.byKey(const Key('grp_obl_filter_debts')));
    await t.tap(find.byKey(const Key('grp_obl_filter_debts')));
    await t.pumpAndSettle();
    expect(find.byKey(const Key('grp_debts_total')), findsOneWidget);
    expect(find.byKey(const Key('grp_debt_3')), findsOneWidget);
    expect(find.textContaining('Loans TSH 50,000'), findsWidgets);
  });

  testWidgets('the chair closes the year after a yes', (final WidgetTester t) async {
    final _FakeApi api = _FakeApi();
    await _pump(t, GroupYearsScreen(api: api, me: GroupMe.fromJson(_me(rights: _chair))));
    expect(find.byKey(const Key('grp_year_2026')), findsOneWidget);
    expect(find.text('Closed'), findsOneWidget);
    await t.tap(find.byKey(const Key('grp_year_2026')));
    await t.pumpAndSettle();
    expect(find.byKey(const Key('grp_act_reopen')), findsNothing, reason: 'only the business owner opens a year again');
    await t.tap(find.byKey(const Key('grp_act_close')));
    await t.pumpAndSettle();
    await t.tap(find.byKey(const Key('grp_confirm_yes')));
    await t.pumpAndSettle();
    expect(api.calls, <String>['close:2026']);
    await t.pump(const Duration(seconds: 6));
    await t.pumpAndSettle();
  });

  testWidgets('help is asked for oneself or a registered dependant, never a typed name', (final WidgetTester t) async {
    final _FakeApi api = _FakeApi();
    await _pump(t, MyWelfareScreen(api: api));
    await t.tap(find.byKey(const Key('grp_welfare_ask')));
    await t.pumpAndSettle();
    expect(find.byKey(const Key('grp_ask_no_dependants')), findsNothing);
    await t.tap(find.byKey(const Key('grp_ask_beneficiary')));
    await t.pumpAndSettle();
    await t.tap(find.textContaining('Justine Kimaro').last);
    await t.pumpAndSettle();
    await t.ensureVisible(find.byKey(const Key('grp_ask_send')));
    await t.tap(find.byKey(const Key('grp_ask_send')));
    await t.pumpAndSettle();
    await t.tap(find.byKey(const Key('grp_confirm_yes')));
    await t.pumpAndSettle();
    expect(api.calls, <String>['ask:4:9:']);
    await t.pump(const Duration(seconds: 6));
    await t.pumpAndSettle();
  });
}

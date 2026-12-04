import 'package:boda_mapato/modules/groups/models/group_models.dart';
import 'package:boda_mapato/modules/groups/screens/contributions_screen.dart';
import 'package:boda_mapato/modules/groups/screens/payments_screen.dart';
import 'package:boda_mapato/modules/groups/services/groups_api.dart';
import 'package:boda_mapato/services/localization_service.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// The business owner (the group admin, here the chair) puts mistakes right on the phone: a payment changed or deleted, a contribution
/// made by mistake deleted, one member's charge deleted. Each asks yes/no first; nobody else sees these choices.
class _PendingApi extends _FakeApi {
  @override
  Future<GroupTransactionPage> transactions({final String? status, final String? category, final int? memberId, final String? query, final int page = 1}) async =>
      GroupTransactionPage.fromJson(<String, dynamic>{
        'data': <String, dynamic>{
          'transactions': <dynamic>[
            <String, dynamic>{'id': 9, 'reference': 'TRX-9', 'member_id': 1, 'member_name': 'Michael Prosper Shirima', 'category': 'contribution', 'direction': 'in', 'amount': 5000, 'method': 'cash', 'paid_on': '2026-12-01', 'status': 'pending'},
          ],
        },
      });
}

class _FakeApi extends GroupsApi {
  final List<String> calls = <String>[];

  @override
  Future<GroupTransactionPage> transactions({final String? status, final String? category, final int? memberId, final String? query, final int page = 1}) async =>
      GroupTransactionPage.fromJson(<String, dynamic>{
        'data': <String, dynamic>{
          'transactions': <dynamic>[
            <String, dynamic>{'id': 9, 'reference': 'TRX-9', 'member_id': 3, 'member_name': 'Juma Ali', 'category': 'contribution', 'direction': 'in', 'amount': 5000, 'method': 'cash', 'paid_on': '2026-12-01', 'status': 'verified', 'receipt_number': 'RC-9'},
          ],
        },
      });

  @override
  Future<Map<String, dynamic>> moneySummary({final String? month}) async => <String, dynamic>{};

  @override
  Future<GroupTransaction> updatePayment(final int id, final Map<String, dynamic> body) async {
    calls.add('edit:$id:${body['amount']}:${body['paid_on']}:${body['method']}');
    return GroupTransaction.fromJson(<String, dynamic>{'id': id});
  }

  @override
  Future<void> deletePayment(final int id, final String reason) async => calls.add('delete:$id:$reason');

  @override
  Future<List<GroupContributionType>> contributionTypes() async => <GroupContributionType>[
        GroupContributionType.fromJson(<String, dynamic>{'id': 18, 'name': 'SHEREHE YA SHANI KIUSI', 'amount': 10000, 'frequency': 'event', 'calls': 0, 'active': true}),
      ];

  @override
  Future<GroupObligationPage> obligations({final String state = 'owing', final int? typeId, final int? memberId, final String? query, final int page = 1}) async =>
      GroupObligationPage.fromJson(<String, dynamic>{
        'data': <String, dynamic>{
          'obligations': <dynamic>[
            <String, dynamic>{'id': 40, 'member_id': 3, 'member_name': 'Juma Ali', 'type_name': 'HARUSI', 'label': 'Harusi ya Juma', 'period': 'E1', 'amount_due': 20000, 'paid': 0, 'remaining': 20000, 'due_date': '2026-12-20', 'state': 'due'},
          ],
        },
      });

  @override
  Future<void> deleteContributionType(final int id) async => calls.add('type:$id');

  @override
  Future<void> deleteObligation(final int id) async => calls.add('charge:$id');
}

const List<String> _all = <String>['view_members', 'view_finance', 'manage_settings', 'manage_contributions', 'record_payments', 'verify_payments', 'reverse_payments', 'grant_exemptions'];

GroupMe _me({required final bool owner, final bool correct = false, final int memberId = 1, final bool verifyOwn = false}) => GroupMe.fromJson(<String, dynamic>{
      'is_owner': owner,
      'rights': <String>[..._all, if (correct) 'correct_records', if (verifyOwn) 'verify_own_payments'],
      'member': <String, dynamic>{'id': memberId, 'full_name': 'Michael Prosper Shirima', 'phone': '0712000001', 'status': 'active', 'member_number': 'MEG-0001'},
      'balances': <String, double>{},
      'owing': <dynamic>[],
      'waiting': <String, int>{},
    });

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
  testWidgets('only the owner is offered Edit and Delete on a payment', (final WidgetTester t) async {
    final _FakeApi api = _FakeApi();
    await _pump(t, PaymentsScreen(me: _me(owner: false), api: api, onChanged: () async {}));
    await t.tap(find.byKey(const Key('grp_tx_9')));
    await t.pumpAndSettle();
    expect(find.byKey(const Key('grp_act_reverse')), findsOneWidget);
    expect(find.byKey(const Key('grp_act_edit')), findsNothing);
    expect(find.byKey(const Key('grp_act_delete')), findsNothing);
  });

  testWidgets("the chair has 'correct records' with the office: Edit and Delete on a member's payment, never on their own", (final WidgetTester t) async {
    final _FakeApi api = _FakeApi();
    await _pump(t, PaymentsScreen(me: _me(owner: false, correct: true), api: api, onChanged: () async {}));
    await t.tap(find.byKey(const Key('grp_tx_9')));
    await t.pumpAndSettle();
    expect(find.byKey(const Key('grp_act_edit')), findsOneWidget);
    expect(find.byKey(const Key('grp_act_delete')), findsOneWidget);
    await t.tapAt(const Offset(5, 5));
    await t.pumpAndSettle();

    await _pump(t, PaymentsScreen(me: _me(owner: false, correct: true, memberId: 3), api: api, onChanged: () async {}));
    await t.tap(find.byKey(const Key('grp_tx_9')));
    await t.pumpAndSettle();
    expect(find.byKey(const Key('grp_act_edit')), findsNothing);
  });

  testWidgets('the owner changes a payment: checked, asked yes/no, then sent', (final WidgetTester t) async {
    final _FakeApi api = _FakeApi();
    await _pump(t, PaymentsScreen(me: _me(owner: true), api: api, onChanged: () async {}));
    await t.tap(find.byKey(const Key('grp_tx_9')));
    await t.pumpAndSettle();
    await t.tap(find.byKey(const Key('grp_act_edit')));
    await t.pumpAndSettle();
    await t.enterText(find.byKey(const Key('grp_fix_amount')), '0');
    await t.tap(find.byKey(const Key('grp_fix_save')));
    await t.pumpAndSettle();
    expect(find.byKey(const Key('grp_fix_problem')), findsOneWidget);
    await t.enterText(find.byKey(const Key('grp_fix_amount')), '8,000');
    await t.tap(find.byKey(const Key('grp_fix_save')));
    await t.pumpAndSettle();
    // the yes/no card: No sends nothing
    expect(find.byKey(const Key('grp_confirm')), findsOneWidget);
    await t.tap(find.byKey(const Key('grp_confirm_no')));
    await t.pumpAndSettle();
    expect(api.calls, isEmpty);

    await t.tap(find.byKey(const Key('grp_tx_9')));
    await t.pumpAndSettle();
    await t.tap(find.byKey(const Key('grp_act_edit')));
    await t.pumpAndSettle();
    await t.enterText(find.byKey(const Key('grp_fix_amount')), '8000');
    await t.tap(find.byKey(const Key('grp_fix_save')));
    await t.pumpAndSettle();
    await t.tap(find.byKey(const Key('grp_confirm_yes')));
    await t.pumpAndSettle();
    expect(api.calls, <String>['edit:9:8000.0:2026-12-01:cash']);
    expect(find.text('Payment changed.'), findsOneWidget);
    await t.pump(const Duration(seconds: 6));
    await t.pumpAndSettle();
  });

  testWidgets('the owner deletes a payment with the reason, after a yes', (final WidgetTester t) async {
    final _FakeApi api = _FakeApi();
    await _pump(t, PaymentsScreen(me: _me(owner: true), api: api, onChanged: () async {}));
    await t.tap(find.byKey(const Key('grp_tx_9')));
    await t.pumpAndSettle();
    await t.tap(find.byKey(const Key('grp_act_delete')));
    await t.pumpAndSettle();
    expect(find.byKey(const Key('grp_reason')), findsOneWidget);
    await t.enterText(find.byKey(const Key('grp_reason_field')), 'Nilikosea kiasi');
    await t.pumpAndSettle();
    await t.tap(find.byKey(const Key('grp_reason_yes')));
    await t.pumpAndSettle();
    expect(api.calls, <String>['delete:9:Nilikosea kiasi']);
    await t.pump(const Duration(seconds: 6));
    await t.pumpAndSettle();
  });

  testWidgets('the owner deletes a contribution made by mistake and one member\'s charge, each after a yes', (final WidgetTester t) async {
    final _FakeApi api = _FakeApi();
    await _pump(t, ContributionsScreen(me: _me(owner: true), api: api, onChanged: () async {}));
    await t.tap(find.text('SHEREHE YA SHANI KIUSI').first);
    await t.pumpAndSettle();
    await t.tap(find.byKey(const Key('grp_act_delete')));
    await t.pumpAndSettle();
    await t.tap(find.byKey(const Key('grp_confirm_yes')));
    await t.pumpAndSettle();
    expect(api.calls, <String>['type:18']);
    await t.pump(const Duration(seconds: 6));
    await t.pumpAndSettle();

    await t.tap(find.textContaining('Harusi ya Juma').first);
    await t.pumpAndSettle();
    await t.tap(find.byKey(const Key('grp_act_drop')));
    await t.pumpAndSettle();
    await t.tap(find.byKey(const Key('grp_confirm_yes')));
    await t.pumpAndSettle();
    expect(api.calls, <String>['type:18', 'charge:40']);
    await t.pump(const Duration(seconds: 6));
    await t.pumpAndSettle();
  });

  testWidgets('a leader who is not the owner is not offered to delete a contribution or a charge', (final WidgetTester t) async {
    final _FakeApi api = _FakeApi();
    await _pump(t, ContributionsScreen(me: _me(owner: false), api: api, onChanged: () async {}));
    await t.tap(find.text('SHEREHE YA SHANI KIUSI').first);
    await t.pumpAndSettle();
    expect(find.byKey(const Key('grp_act_edit')), findsOneWidget);
    expect(find.byKey(const Key('grp_act_delete')), findsNothing);
  });

  testWidgets("the chair verifies his own payment with 'verify own payments'; a leader without it is not offered to", (final WidgetTester t) async {
    await _pump(t, PaymentsScreen(me: _me(owner: false, verifyOwn: true), api: _PendingApi(), onChanged: () async {}));
    await t.tap(find.byKey(const Key('grp_tx_9')));
    await t.pumpAndSettle();
    expect(find.byKey(const Key('grp_act_verify')), findsOneWidget);
    await t.tapAt(const Offset(5, 5));
    await t.pumpAndSettle();

    await _pump(t, PaymentsScreen(me: _me(owner: false), api: _PendingApi(), onChanged: () async {}));
    await t.tap(find.byKey(const Key('grp_tx_9')));
    await t.pumpAndSettle();
    expect(find.byKey(const Key('grp_act_verify')), findsNothing);
  });
}

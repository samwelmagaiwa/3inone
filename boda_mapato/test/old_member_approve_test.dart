import 'package:boda_mapato/modules/groups/screens/old_member_approve_sheet.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('an old member needs the day joined; a paid fee needs amount, day, method and a reference unless cash', () {
    String? said;
    Map<String, dynamic>? body({required final bool paid, final DateTime? joined, final String amount = '', final DateTime? paidOn, final String method = 'cash', final String ref = ''}) =>
        oldMemberBody(joined: joined, number: ' MEG-0100 ', paid: paid, amount: amount, paidOn: paidOn, method: method, reference: ref, sw: false, problem: (final String p) => said = p);

    expect(body(paid: false), isNull);
    expect(said, contains('joined'));

    expect(body(paid: false, joined: DateTime(2024, 3)), <String, dynamic>{'action': 'approve', 'existing': true, 'joined_on': '2024-03-01', 'joining_paid': false, 'member_number': 'MEG-0100'});

    expect(body(paid: true, joined: DateTime(2024, 3), amount: '0'), isNull);
    expect(said, contains('amount'));
    expect(body(paid: true, joined: DateTime(2024, 3), amount: '50,000'), isNull);
    expect(said, contains('day it was paid'));
    expect(body(paid: true, joined: DateTime(2024, 3), amount: '50000', paidOn: DateTime(2024, 3, 2), method: 'mpesa'), isNull);
    expect(said, contains('reference'));

    final Map<String, dynamic>? ok = body(paid: true, joined: DateTime(2024, 3), amount: '50,000', paidOn: DateTime(2024, 3, 2), method: 'mpesa', ref: ' QX1 ');
    expect(ok!['joining_amount'], 50000);
    expect(ok['joining_paid_on'], '2024-03-02');
    expect(ok['joining_method'], 'mpesa');
    expect(ok['joining_ref'], 'QX1');

    final Map<String, dynamic>? cash = body(paid: true, joined: DateTime(2024, 3), amount: '30000', paidOn: DateTime(2024, 3, 2));
    expect(cash!.containsKey('joining_ref'), isFalse);
  });
}

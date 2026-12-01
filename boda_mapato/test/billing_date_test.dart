import 'package:boda_mapato/models/business.dart';
import 'package:boda_mapato/models/subscription.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('a plan "until 30 Dec" reads 30 Dec: the day the server wrote in Tanzania, whatever zone the phone is in', () {
    final DateTime? d = billingDate('2026-12-30T23:59:59+03:00');
    expect(d, isNotNull);
    expect(<int>[d!.year, d.month, d.day], <int>[2026, 12, 30]);

    final BusinessBilling b = BusinessBilling.fromJson(<String, dynamic>{'plan': 'trial', 'valid_until': '2026-12-30T23:59:59+03:00', 'days_left': 29});
    expect(b.validUntil!.day, 30);
    expect(b.daysLeft, 29);

    expect(billingDate('2026-12-30')!.day, 30);
    expect(billingDate(null), isNull);
    expect(billingDate('nonsense'), isNull);
  });
}

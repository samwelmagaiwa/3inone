import 'package:boda_mapato/modules/groups/screens/member_rights_screen.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('every leader permission has its words in Swahili and in English, and no permission is listed twice', () {
    final List<String> keys = <String>[
      for (final GroupRightArea a in groupRightAreas)
        for (final GroupRight r in a.$3) r.$1,
    ];
    expect(keys.length, 41); // correct_records and verify_own_payments added 2026-12-04
    expect(keys.toSet().length, keys.length, reason: 'a permission listed twice');

    for (final GroupRightArea a in groupRightAreas) {
      expect(a.$2(true), isNotEmpty);
      expect(a.$2(false), isNot(a.$2(true)), reason: 'area ${a.$1} has the same words in both languages');
      for (final GroupRight r in a.$3) {
        expect(r.$2(true), isNotEmpty);
        expect(r.$2(false), isNot(r.$2(true)), reason: '${r.$1} has the same words in both languages');
      }
    }

    final GroupRight members = groupRightAreas.first.$3.first;
    expect(members.$1, 'view_members');
    expect(members.$2(true), 'Kuona wanachama');
    expect(members.$2(false), 'See members');
  });
}

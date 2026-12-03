/// Late in/out: the salon's services kept out of the business at the till, per staff member, and what is paid to them out of it.
library;

double _num(final dynamic v) => v == null ? 0 : (v is num ? v.toDouble() : double.tryParse('$v') ?? 0);
String _text(final dynamic v) => v == null ? '' : '$v';
List<Map<String, dynamic>> _rows(final dynamic v) =>
    v is List ? <Map<String, dynamic>>[for (final dynamic r in v) if (r is Map) Map<String, dynamic>.from(r)] : const <Map<String, dynamic>>[];

class LateService {
  const LateService({required this.name, required this.count, required this.amount});

  final String name;
  final int count;
  final double amount;
}

class LateStaff {
  const LateStaff({required this.staffId, required this.name, required this.services, required this.earned, required this.paid, required this.balance});

  factory LateStaff.fromJson(final Map<String, dynamic> j) => LateStaff(
        staffId: _text(j['staff_id']),
        name: _text(j['name']),
        services: _num(j['services']).toInt(),
        earned: _num(j['earned']),
        paid: _num(j['paid']),
        balance: _num(j['balance']),
      );

  final String staffId;
  final String name;
  final int services;
  final double earned;
  final double paid;
  final double balance;
}

class LateReport {
  const LateReport({
    required this.collected,
    required this.count,
    required this.paid,
    required this.balance,
    required this.services,
    required this.marked,
    required this.staff,
  });

  factory LateReport.fromJson(final Map<String, dynamic> j) {
    final Map<String, dynamic> t = j['totals'] is Map ? Map<String, dynamic>.from(j['totals'] as Map) : <String, dynamic>{};
    return LateReport(
      collected: _num(t['collected']),
      count: _num(t['count']).toInt(),
      paid: _num(t['paid']),
      balance: _num(t['balance']),
      services: <LateService>[
        for (final Map<String, dynamic> r in _rows(j['services'])) LateService(name: _text(r['name']), count: _num(r['count']).toInt(), amount: _num(r['amount'])),
      ],
      marked: <String>[for (final Map<String, dynamic> r in _rows(j['marked'])) _text(r['name'])],
      staff: <LateStaff>[for (final Map<String, dynamic> r in _rows(j['staff'])) LateStaff.fromJson(r)],
    );
  }

  final double collected;
  final int count;
  final double paid;
  final double balance;
  final List<LateService> services;

  /// The names of the services marked Late in/out now.
  final List<String> marked;
  final List<LateStaff> staff;

  /// Every service marked Late in/out with what it brought in (nothing yet: zero), then any other that was done.
  List<LateService> get tiles {
    final Map<String, LateService> done = <String, LateService>{for (final LateService s in services) s.name: s};
    return <LateService>[
      for (final String m in marked) done[m] ?? LateService(name: m, count: 0, amount: 0),
      for (final LateService s in services)
        if (!marked.contains(s.name)) s,
    ];
  }
}

class LateEntry {
  const LateEntry({required this.id, required this.at, required this.service, required this.quantity, required this.amount, required this.client});

  final int id;

  /// "2026-12-03 18:40:00", the time in Tanzania.
  final String at;
  final String service;
  final int quantity;
  final double amount;
  final String client;
}

class LatePayment {
  const LatePayment({required this.id, required this.paidOn, required this.amount, required this.method, required this.reference, required this.note});

  final int id;
  final String paidOn;
  final double amount;
  final String method;
  final String reference;
  final String note;
}

class LateStaffPage {
  const LateStaffPage({required this.name, required this.earned, required this.paid, required this.balance, required this.entries, required this.payments, this.pool = 0});

  factory LateStaffPage.fromJson(final Map<String, dynamic> j) => LateStaffPage(
        name: _text(j['name']),
        earned: _num(j['earned']),
        paid: _num(j['paid']),
        balance: _num(j['balance']),
        // the whole Late in/out account (an older server sent only their own balance)
        pool: j.containsKey('pool') ? _num(j['pool']) : _num(j['balance']),
        entries: <LateEntry>[
          for (final Map<String, dynamic> r in _rows(j['entries']))
            LateEntry(id: _num(r['id']).toInt(), at: _text(r['at']), service: _text(r['service']), quantity: _num(r['quantity']).toInt(), amount: _num(r['amount']), client: _text(r['client'])),
        ],
        payments: <LatePayment>[
          for (final Map<String, dynamic> r in _rows(j['payments']))
            LatePayment(
              id: _num(r['id']).toInt(),
              paidOn: _text(r['paid_on']),
              amount: _num(r['amount']),
              method: _text(r['method']).isEmpty ? 'cash' : _text(r['method']),
              reference: _text(r['reference']),
              note: _text(r['note']),
            ),
        ],
      );

  final String name;
  final double earned;
  final double paid;
  final double balance;
  /// What the whole Late in/out account holds: any staff member can be paid out of it, whoever brought the money in.
  final double pool;
  final List<LateEntry> entries;
  final List<LatePayment> payments;
}

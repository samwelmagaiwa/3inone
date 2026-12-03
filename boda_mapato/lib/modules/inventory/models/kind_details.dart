/// Which of the salon's two kinds of sales a page is about.
enum SalonKind { services, goods }

double _n(final Object? v) => v is num ? v.toDouble() : double.tryParse('${v ?? ''}') ?? 0;
int _i(final Object? v) => _n(v).round();
List<Map<String, dynamic>> _list(final Object? v) =>
    v is List ? v.whereType<Map<dynamic, dynamic>>().map((Map<dynamic, dynamic> m) => Map<String, dynamic>.from(m)).toList() : <Map<String, dynamic>>[];

/// What the server says about one kind in a period (GET /inventory/salon/kind-details): the figures, what was sold (each service or
/// product, each line), each expense (an expense in the Shop unit is the goods', any other the services'), each unit, and the money
/// received by how it was paid. Without the profit right the cost and the profit are not sent (null).
class KindDetails {
  KindDetails.fromJson(final Map<String, dynamic> d)
      : sales = _n(_m(d['cards'])['sales']),
        qty = _i(_m(d['cards'])['qty']),
        expenses = _n(_m(d['cards'])['expenses']),
        expenseCount = _i(_m(d['cards'])['expense_count']),
        cashReceived = _n(_m(d['cards'])['cash_received']),
        cashExpenses = _n(_m(d['cards'])['cash_expenses']),
        cashInHand = _n(_m(d['cards'])['cash_in_hand']),
        receivedTotal = _n(_m(d['cards'])['received_total']),
        count = _i(_m(d['cards'])[d['kind'] == 'goods' ? 'products_count' : 'services_count']),
        profit = _m(d['cards'])['profit'] == null ? null : _n(_m(d['cards'])['profit']),
        items = _list(d['items']),
        lines = _list(d['lines']),
        expenseRows = _list(d['expenses']),
        units = _list(d['units']),
        received = _list(d['received']),
        profitHidden = d['profit_hidden'] == true;

  static Map<String, dynamic> _m(final Object? v) => v is Map ? Map<String, dynamic>.from(v) : <String, dynamic>{};

  final double sales;
  final int qty;
  final double expenses;
  final int expenseCount;
  final double cashReceived;
  final double cashExpenses;
  final double cashInHand;
  final double receivedTotal;
  final int count;
  final double? profit;
  final List<Map<String, dynamic>> items;
  final List<Map<String, dynamic>> lines;
  final List<Map<String, dynamic>> expenseRows;
  final List<Map<String, dynamic>> units;
  final List<Map<String, dynamic>> received;
  final bool profitHidden;
}

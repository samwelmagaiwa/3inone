import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../../../constants/theme_constants.dart';
import '../salon/salon_text.dart';

/// What each CATEGORY earned, as one grid table (the monthly report and the Sales "By category" page both show it): a coloured heading with
/// the columns, then per category a band in the colour of what it sells (services blue, goods amber) with its name, its margin and its total,
/// its goods and its services each with their items (quantity, sold, cost, profit; the goods a service used up named under it) and a
/// subtotal, the category total when it has both, and at the foot the totals of all goods, all services and everything. The owner reads cost
/// and profit; anyone else reads only what was sold. On a narrow phone the table scrolls sideways, never squeezes.
class CategoryProfitView extends StatelessWidget {
  const CategoryProfitView({super.key, required this.profit, required this.owner, required this.sw});

  /// The server's `profit_by_category` (or the by-category answer): `categories` and `totals`.
  final Map<String, dynamic> profit;
  final bool owner;
  final bool sw;

  static const Color _line = Colors.white24;
  static const Color _services = Color(0xFF3B61E2);
  static const Color _goods = Color(0xFFF59E0B);
  static const double _qtyW = 48;
  static const double _moneyW = 104;
  static const double _itemMinW = 150;

  static Map<String, dynamic> _m(final dynamic v) => v is Map ? Map<String, dynamic>.from(v) : <String, dynamic>{};
  static List<Map<String, dynamic>> _list(final dynamic v) => <Map<String, dynamic>>[
        if (v is List)
          for (final dynamic e in v)
            if (e is Map) Map<String, dynamic>.from(e),
      ];
  static num _n(final dynamic v) => v is num ? v : (num.tryParse('${v ?? ''}') ?? 0);

  /// What it cost: as the server says, or what was sold less the profit.
  static num _cost(final Map<String, dynamic> x) => x['cost'] != null ? _n(x['cost']) : _n(x['sales']) - _n(x['profit']);

  int get _moneyCols => owner ? 3 : 1;

  Map<int, TableColumnWidth> get _widths => <int, TableColumnWidth>{
        0: const FlexColumnWidth(),
        1: const FixedColumnWidth(_qtyW),
        for (int i = 0; i < _moneyCols; i++) 2 + i: const FixedColumnWidth(_moneyW),
      };

  @override
  Widget build(final BuildContext context) {
    final List<Map<String, dynamic>> cats = _list(profit['categories']);

    return LayoutBuilder(builder: (final BuildContext context, final BoxConstraints box) {
      final double needed = _itemMinW + _qtyW + _moneyW * _moneyCols;
      final double width = box.maxWidth.isFinite ? math.max(box.maxWidth, needed) : needed;
      final Widget table = SizedBox(
        width: width,
        child: DecoratedBox(
          decoration: BoxDecoration(border: Border.all(color: _line, width: 0.8), borderRadius: BorderRadius.circular(10)),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(10),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: <Widget>[
              _heading(),
              for (final Map<String, dynamic> c in cats) ..._block(c),
              ..._totals(),
            ]),
          ),
        ),
      );

      return width > box.maxWidth ? SingleChildScrollView(scrollDirection: Axis.horizontal, child: table) : table;
    });
  }

  // ------------------------------------------------------------------ pieces

  /// The coloured heading: Item, Qty, Sold, and Cost and Profit for the owner.
  Widget _heading() {
    const TextStyle s = TextStyle(color: Colors.white, fontSize: 11.5, fontWeight: FontWeight.w900, letterSpacing: 0.6);
    return DecoratedBox(
      key: const Key('cat_heading'),
      decoration: const BoxDecoration(gradient: LinearGradient(colors: <Color>[Color(0xFF0E7490), Color(0xFF1D4ED8)])),
      child: Table(
        columnWidths: _widths,
        border: const TableBorder(verticalInside: BorderSide(color: Colors.white30, width: 0.8)),
        children: <TableRow>[
          TableRow(children: <Widget>[
            _cell(Text((sw ? 'Kitu' : 'Item').toUpperCase(), style: s)),
            _cell(Text((sw ? 'Idadi' : 'Qty').toUpperCase(), style: s, textAlign: TextAlign.right), right: true),
            _cell(Text((sw ? 'Mauzo' : 'Sold').toUpperCase(), style: s, textAlign: TextAlign.right), right: true),
            if (owner) ...<Widget>[
              _cell(Text((sw ? 'Gharama' : 'Cost').toUpperCase(), style: s, textAlign: TextAlign.right), right: true),
              _cell(Text((sw ? 'Faida' : 'Profit').toUpperCase(), style: s, textAlign: TextAlign.right), right: true),
            ],
          ]),
        ],
      ),
    );
  }

  List<Widget> _block(final Map<String, dynamic> c) {
    final String name = c['category'] == null ? (sw ? 'Bila kundi' : 'No category') : '${c['category']}';
    final Map<String, dynamic> total = _m(c['total']);
    final Map<String, dynamic>? goods = c['goods'] is Map ? _m(c['goods']) : null;
    final Map<String, dynamic>? services = c['services'] is Map ? _m(c['services']) : null;
    final Color tone = services != null ? _services : _goods;
    final num headline = owner ? _n(total['profit']) : _n(total['sales']);
    final dynamic margin = total['margin_percent'];

    return <Widget>[
      // the category's band
      Container(
        key: Key('cat_block_$name'),
        padding: const EdgeInsets.fromLTRB(10, 10, 10, 10),
        decoration: BoxDecoration(
          color: tone.withValues(alpha: 0.18),
          border: Border(left: BorderSide(color: tone, width: 4), top: const BorderSide(color: _line, width: 0.8)),
        ),
        child: Row(children: <Widget>[
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: <Widget>[
              Text(name, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w900, fontSize: 14.5)),
              const SizedBox(height: 4),
              Wrap(spacing: 6, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: <Widget>[
                if (services != null) _tag(sw ? 'Huduma' : 'Services', _services),
                if (goods != null) _tag(sw ? 'Bidhaa' : 'Goods', _goods),
                if (owner && margin != null) Text('${sw ? 'Faida' : 'Margin'} $margin%', style: const TextStyle(color: Colors.white70, fontSize: 11.5, fontWeight: FontWeight.w700)),
              ]),
            ]),
          ),
          const SizedBox(width: 8),
          Text(tsh(headline), key: Key('cat_total_$name'), style: TextStyle(color: headline < 0 ? ThemeConstants.errorText : Colors.white, fontWeight: FontWeight.w900, fontSize: 15)),
        ]),
      ),
      if (goods != null) ..._part(name, 'goods', sw ? 'Bidhaa' : 'Goods', goods, false),
      if (services != null) ..._part(name, 'services', sw ? 'Huduma' : 'Services', services, true),
      if (goods != null && services != null) _sumRow(total, sw ? 'Jumla ya kundi' : 'Category total', 'cat_sum_$name', strong: true),
    ];
  }

  /// One kind (goods or services) of a category: its label, its items and its subtotal.
  List<Widget> _part(final String name, final String id, final String label, final Map<String, dynamic> part, final bool isService) {
    final List<Map<String, dynamic>> items = _list(part['items']);
    return <Widget>[
      Container(
        key: Key('kind_${id}_$name'),
        padding: const EdgeInsets.fromLTRB(10, 6, 10, 4),
        decoration: const BoxDecoration(border: Border(top: BorderSide(color: _line, width: 0.8))),
        child: Text(label.toUpperCase(), style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w900, letterSpacing: 1, color: isService ? const Color(0xFF93B4FF) : const Color(0xFFFCD34D))),
      ),
      Table(
        columnWidths: _widths,
        border: const TableBorder(top: BorderSide(color: _line, width: 0.8), horizontalInside: BorderSide(color: _line, width: 0.8), verticalInside: BorderSide(color: _line, width: 0.8)),
        defaultVerticalAlignment: TableCellVerticalAlignment.middle,
        children: <TableRow>[
          for (int i = 0; i < items.length; i++) _itemRow(name, id, items[i], isService, i.isOdd),
        ],
      ),
      _sumRow(part, isService ? (sw ? 'Jumla ndogo ya huduma' : 'Subtotal: services') : (sw ? 'Jumla ndogo ya bidhaa' : 'Subtotal: goods'), 'sub_${id}_$name'),
    ];
  }

  TableRow _itemRow(final String name, final String id, final Map<String, dynamic> i, final bool isService, final bool odd) {
    final List<Map<String, dynamic>> used = _list(i['materials']);
    final num p = _n(i['profit']);
    return TableRow(
      decoration: BoxDecoration(color: Colors.white.withValues(alpha: odd ? 0.07 : 0.025)),
      children: <Widget>[
        // the row is found by its first cell (a table row itself is not a widget)
        KeyedSubtree(key: Key('cat_item_${id}_${name}_${i['name']}'), child: _cell(Column(crossAxisAlignment: CrossAxisAlignment.start, children: <Widget>[
          Text('${i['name']}', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 13)),
          if (isService && owner && used.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Text(
                '${sw ? 'Bidhaa zilizotumika' : 'Goods used'}: ${used.map((final Map<String, dynamic> m) => '${m['name']} ×${m['qty']} (${tsh(_n(m['cost']))})').join(', ')}',
                key: Key('cat_used_${id}_${name}_${i['name']}'),
                style: const TextStyle(color: Colors.white60, fontSize: 11),
              ),
            ),
        ]))),
        _num('${i['qty'] ?? ''}'),
        _num(tsh(_n(i['sales']))),
        if (owner) ...<Widget>[
          _num(tsh(_cost(i))),
          _num(tsh(p), bold: true, color: p < 0 ? ThemeConstants.errorText : null),
        ],
      ],
    );
  }

  /// A subtotal, a category total or a line of the totals: the label, then sold (and cost and profit).
  Widget _sumRow(final Map<String, dynamic> x, final String label, final String key, {final bool strong = false, final bool all = false}) {
    final num p = _n(x['profit']);
    return Container(
      key: Key(key),
      decoration: BoxDecoration(
        color: ThemeConstants.invAccent.withValues(alpha: all ? 0.32 : (strong ? 0.18 : 0.1)),
        border: Border(top: BorderSide(color: ThemeConstants.invAccent.withValues(alpha: 0.55), width: strong || all ? 1.4 : 1)),
      ),
      child: Table(
        columnWidths: _widths,
        border: const TableBorder(verticalInside: BorderSide(color: _line, width: 0.8)),
        defaultVerticalAlignment: TableCellVerticalAlignment.middle,
        children: <TableRow>[
          TableRow(children: <Widget>[
            _cell(Text(label, style: TextStyle(color: Colors.white, fontWeight: FontWeight.w900, fontSize: all ? 14 : 12.5))),
            _num(x['qty'] == null ? '' : '${x['qty']}', bold: true),
            _num(tsh(_n(x['sales'])), bold: true),
            if (owner) ...<Widget>[
              _num(tsh(_cost(x)), bold: true),
              _num(tsh(p), bold: true, color: p < 0 ? ThemeConstants.errorText : null, size: all ? 14 : null),
            ],
          ]),
        ],
      ),
    );
  }

  /// The totals of everything at the foot: all the goods, all the services, and the whole.
  List<Widget> _totals() {
    final Map<String, dynamic> t = _m(profit['totals']);
    if (t.isEmpty) return const <Widget>[];
    return <Widget>[
      _sumRow(_m(t['goods']), sw ? 'Jumla ya bidhaa' : 'Total: goods', 'totals_goods'),
      _sumRow(_m(t['services']), sw ? 'Jumla ya huduma' : 'Total: services', 'totals_services'),
      _sumRow(_m(t['all']), sw ? 'Jumla yote' : 'Total: all', 'totals_all', all: true),
    ];
  }

  static Widget _tag(final String text, final Color c) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 1),
        decoration: BoxDecoration(color: c.withValues(alpha: 0.2), borderRadius: BorderRadius.circular(999), border: Border.all(color: c.withValues(alpha: 0.6))),
        child: Text(text.toUpperCase(), style: const TextStyle(color: Colors.white, fontSize: 9.5, fontWeight: FontWeight.w900, letterSpacing: 0.6)),
      );

  static Widget _cell(final Widget child, {final bool right = false}) =>
      Padding(padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 8), child: Align(alignment: right ? Alignment.centerRight : Alignment.centerLeft, child: child));

  static Widget _num(final String text, {final bool bold = false, final Color? color, final double? size}) => _cell(
        Text(text, textAlign: TextAlign.right, style: TextStyle(color: color ?? Colors.white, fontWeight: bold ? FontWeight.w800 : FontWeight.w600, fontSize: size ?? 12.5)),
        right: true,
      );
}

import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:provider/provider.dart';

import '../../../../constants/theme_constants.dart';
import '../../../../services/localization_service.dart';
import '../../../../utils/server_message.dart';
import '../../models/kind_details.dart';
import '../../services/salon_api.dart';
import '../money/report_grid_table.dart';
import '../widgets/inventory_widgets.dart';
import 'salon_period.dart';
import 'salon_text.dart';

double _n(final Object? v) => v is num ? v.toDouble() : double.tryParse('${v ?? ''}') ?? 0;
int _i(final Object? v) => _n(v).round();
String? _s(final Object? v) => v == null || '$v'.isEmpty ? null : '$v';

enum _Tab { items, lines, expenses, units }

/// "All service details" and "All goods details" in the salon (the same as the web pages of those names): the period (today first, any
/// day, week, month or year a tap away), the figures in coloured tiles (sales, expenses, cash received with how it was paid, cash spent,
/// cash in hand), and grid tables of what was sold, each sale line, each expense and each unit.
class KindDetailsScreen extends StatefulWidget {
  const KindDetailsScreen({super.key, required this.kind, this.api, this.today});

  final SalonKind kind;

  /// The server calls (a fake in tests).
  final SalonApi? api;

  /// What day it is (a fixed day in tests).
  final DateTime? today;

  @override
  State<KindDetailsScreen> createState() => _KindDetailsScreenState();
}

class _KindDetailsScreenState extends State<KindDetailsScreen> {
  late final SalonApi _api = widget.api ?? SalonApi();

  SalonPeriod _period = SalonPeriod.today;
  DateTimeRange? _custom;
  KindDetails? _data;
  String? _error;
  bool _loading = true;
  _Tab _tab = _Tab.items;
  String _query = '';

  bool get _goods => widget.kind == SalonKind.goods;

  DateTime get _today {
    final DateTime now = widget.today ?? DateTime.now();
    return DateTime(now.year, now.month, now.day);
  }

  (DateTime, DateTime) get _range => salonRange(_period, _today, custom: _custom);

  void _apply(final SalonPeriodChoice c) {
    setState(() {
      _period = c.period;
      _custom = c.custom;
    });
    _load();
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    final (DateTime from, DateTime to) = _range;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final KindDetails d = await _api.kindDetails(kind: _goods ? 'goods' : 'services', from: from, to: to);
      if (!mounted || _range != (from, to)) return; // another period was chosen meanwhile
      setState(() {
        _data = d;
        _loading = false;
      });
    } on Exception catch (e) {
      if (!mounted || _range != (from, to)) return;
      setState(() {
        _error = readableErrorMessage(e);
        _loading = false;
      });
    }
  }

  String _t(final String key) => LocalizationService.instance.translate(key);

  /// A way of paying: the brands keep their own names; cash, mobile money and bank are translated.
  String _payName(final String m) {
    const Map<String, String> brands = <String, String>{'mpesa': 'M-Pesa', 'mixx': 'Mixx by Yas', 'airtel_money': 'Airtel Money', 'halopesa': 'HaloPesa'};
    if (brands.containsKey(m)) return brands[m]!;
    return const <String>['cash', 'mobile_money', 'bank_transfer'].contains(m) ? _t(m) : m;
  }

  @override
  Widget build(final BuildContext context) {
    final bool sw = context.watch<LocalizationService>().isSwahili;

    return ThemeConstants.buildScaffold(
      flat: true,
      title: _t(_goods ? 'kd_goods_title' : 'kd_services_title'),
      body: RefreshIndicator(
        onRefresh: _load,
        backgroundColor: Colors.white,
        color: ThemeConstants.primaryBlue,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(parent: BouncingScrollPhysics()),
          padding: EdgeInsets.fromLTRB(12.w, 12.h, 12.w, 24.h),
          children: <Widget>[
            SalonPeriodButton(period: _period, custom: _custom, today: _today, sw: sw, onChanged: _apply),
            SizedBox(height: 12.h),
            ..._body(),
          ],
        ),
      ),
    );
  }

  List<Widget> _body() {
    if (_loading && _data == null) {
      return <Widget>[SizedBox(height: 120.h), const Center(child: CircularProgressIndicator(color: Colors.white70))];
    }
    if (_error != null && _data == null) {
      return <Widget>[
        SizedBox(height: 60.h),
        InvEmptyState(icon: Icons.error_outline, message: _error!),
        Center(child: TextButton(key: const ValueKey<String>('kd_retry'), onPressed: _load, child: Text(_t('kd_retry'), style: const TextStyle(color: Colors.white)))),
      ];
    }
    final KindDetails d = _data!;

    return <Widget>[
      _tiles(d),
      SizedBox(height: 12.h),
      _tabs(),
      SizedBox(height: 8.h),
      TextField(
        key: const ValueKey<String>('kd_search'),
        onChanged: (final String v) => setState(() => _query = v.trim().toLowerCase()),
        style: const TextStyle(color: Colors.white),
        decoration: InputDecoration(
          isDense: true,
          hintText: _t('kd_search'),
          hintStyle: const TextStyle(color: Colors.white54),
          prefixIcon: const Icon(Icons.search, color: Colors.white70),
          filled: true,
          fillColor: Colors.white.withValues(alpha: 0.08),
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(12.r), borderSide: BorderSide.none),
        ),
      ),
      SizedBox(height: 8.h),
      _table(d),
      SizedBox(height: 8.h),
      Text(_t(_goods ? 'kd_note_goods' : 'kd_note_services'), style: ThemeConstants.captionStyle),
    ];
  }

  // ------------------------------------------------------------------ the figures

  Widget _tiles(final KindDetails d) {
    final List<Widget> tiles = <Widget>[
      _tile('kd_tile_sales', _t(_goods ? 'kd_goods_sales' : 'kd_services_sales'), tsh(d.sales), _t(_goods ? 'kd_items_sold' : 'kd_services_done').replaceAll('{0}', '${d.qty}'), const Color(0xFF3FBA68), Icons.point_of_sale_rounded),
      _tile('kd_tile_expenses', _t('kd_expenses'), tsh(d.expenses), _t('kd_expenses_recorded').replaceAll('{0}', '${d.expenseCount}'), const Color(0xFFE46262), Icons.receipt_long_rounded),
      _tile('kd_tile_cash_received', _t('kd_cash_received'), tsh(d.cashReceived), _t('kd_cash_received_hint'), const Color(0xFF3FCFA6), Icons.payments_rounded,
          action: _byMethodButton(d)),
      _tile('kd_tile_cash_expenses', _t('kd_cash_expenses'), tsh(d.cashExpenses), _t('kd_cash_expenses_hint'), const Color(0xFFF5B82E), Icons.outbox_rounded),
      _tile('kd_tile_cash_in_hand', _t('kd_cash_in_hand'), tsh(d.cashInHand), _t('kd_cash_in_hand_hint'), const Color(0xFF6C5CE7), Icons.account_balance_wallet_rounded, bad: d.cashInHand < 0),
      if (_goods && d.profit != null)
        _tile('kd_tile_profit', _t('kd_goods_profit'), tsh(d.profit!), _t('kd_goods_profit_hint'), const Color(0xFF8E63D2), Icons.trending_up_rounded, bad: d.profit! < 0)
      else
        _tile('kd_tile_count', _t(_goods ? 'kd_goods_kinds' : 'kd_services_kinds'), '${d.count}', _t('kd_kinds_hint'), const Color(0xFF4A9DF8), Icons.category_rounded),
    ];

    return LayoutBuilder(builder: (final BuildContext context, final BoxConstraints box) {
      final double w = (box.maxWidth - 8.w) / 2;
      return Wrap(spacing: 8.w, runSpacing: 8.h, children: <Widget>[for (final Widget t in tiles) SizedBox(width: w, child: t)]);
    });
  }

  Widget _tile(final String key, final String label, final String value, final String hint, final Color color, final IconData icon, {final Widget? action, final bool bad = false}) {
    return Container(
      key: ValueKey<String>(key),
      padding: EdgeInsets.fromLTRB(10.w, 8.h, 8.w, 8.h),
      decoration: BoxDecoration(
        color: Colors.white.withValues(alpha: 0.07),
        borderRadius: BorderRadius.circular(8.r),
        border: Border.all(color: color, width: 1.5),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: <Widget>[
        Row(children: <Widget>[
          Icon(icon, size: 14.sp, color: color),
          SizedBox(width: 5.w),
          Expanded(child: Text(label.toUpperCase(), maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: Color.lerp(color, Colors.white, 0.45), fontSize: 10.5.sp, fontWeight: FontWeight.w800, letterSpacing: 0.4))),
        ]),
        SizedBox(height: 4.h),
        FittedBox(
          fit: BoxFit.scaleDown,
          alignment: Alignment.centerLeft,
          child: Text(value, style: TextStyle(color: bad ? ThemeConstants.errorText : Colors.white, fontSize: 18.sp, fontWeight: FontWeight.w900)),
        ),
        SizedBox(height: 2.h),
        Row(crossAxisAlignment: CrossAxisAlignment.end, children: <Widget>[
          Expanded(child: Text(hint, maxLines: 2, overflow: TextOverflow.ellipsis, style: ThemeConstants.captionStyle.copyWith(fontSize: 10.5.sp))),
          if (action != null) action,
        ]),
      ]),
    );
  }

  /// The button in the corner of the Cash received tile: all the money received, by how it was paid.
  Widget _byMethodButton(final KindDetails d) {
    const Color c = Color(0xFF3FCFA6);
    return Tooltip(
      message: _t('kd_methods_open'),
      child: InkWell(
        key: const ValueKey<String>('kd_methods_open'),
        borderRadius: BorderRadius.circular(8.r),
        onTap: () => _showMethods(d),
        child: Container(
          padding: EdgeInsets.symmetric(horizontal: 7.w, vertical: 4.h),
          decoration: BoxDecoration(color: c.withValues(alpha: 0.18), borderRadius: BorderRadius.circular(8.r), border: Border.all(color: c, width: 1.2)),
          child: Row(mainAxisSize: MainAxisSize.min, children: <Widget>[
            Icon(Icons.credit_card_rounded, size: 14.sp, color: const Color(0xFF9AF0D6)),
            SizedBox(width: 4.w),
            Text(_t('kd_methods_btn'), style: TextStyle(color: const Color(0xFF9AF0D6), fontSize: 10.5.sp, fontWeight: FontWeight.w800)),
          ]),
        ),
      ),
    );
  }

  Future<void> _showMethods(final KindDetails d) {
    String share(final double a) => d.receivedTotal > 0 ? '${(a / d.receivedTotal * 100).round()}%' : '—';

    return showModalBottomSheet<void>(
      context: context,
      backgroundColor: ThemeConstants.primaryBlue,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(18.r))),
      builder: (final BuildContext ctx) => SafeArea(
        child: Padding(
          key: const ValueKey<String>('kd_methods'),
          padding: EdgeInsets.fromLTRB(14.w, 14.h, 14.w, 18.h),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: <Widget>[
            Row(children: <Widget>[
              const Icon(Icons.credit_card_rounded, color: Color(0xFF9AF0D6)),
              SizedBox(width: 8.w),
              Expanded(child: Text(_t('kd_methods_title'), style: ThemeConstants.headingStyle.copyWith(fontSize: 16.sp))),
              IconButton(onPressed: () => Navigator.pop(ctx), icon: const Icon(Icons.close, color: Colors.white70), tooltip: _t('kd_close')),
            ]),
            SizedBox(height: 8.h),
            if (d.received.isEmpty)
              Text(_t('kd_methods_none'), style: ThemeConstants.captionStyle)
            else
              ReportGridTable(
                columns: <ReportGridColumn>[ReportGridColumn(_t('kd_col_method')), ReportGridColumn(_t('kd_col_amount'), number: true, width: 110), const ReportGridColumn('%', number: true, width: 56)],
                rows: <ReportGridRow>[
                  for (final Map<String, dynamic> m in d.received)
                    ReportGridRow(key: 'kd_method_${m['method']}', cells: <String>[_payName('${m['method']}'), tsh(_n(m['amount'])), share(_n(m['amount']))]),
                ],
                total: <String>[_t('kd_total'), tsh(d.receivedTotal), '100%'],
              ),
          ]),
        ),
      ),
    );
  }

  // ------------------------------------------------------------------ the tables

  Widget _tabs() {
    String label(final _Tab t) => switch (t) {
          _Tab.items => _t(_goods ? 'kd_tab_goods' : 'kd_tab_services'),
          _Tab.lines => _t('kd_tab_sales'),
          _Tab.expenses => _t('kd_tab_expenses'),
          _Tab.units => _t('kd_tab_units'),
        };

    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Row(children: <Widget>[
        for (final _Tab t in _Tab.values)
          Padding(
            padding: EdgeInsets.only(right: 4.w),
            child: ChoiceChip(
              key: ValueKey<String>('kd_tab_${t.name}'),
              label: Text(label(t)),
              selected: _tab == t,
              onSelected: (_) => setState(() => _tab = t),
              selectedColor: ThemeConstants.invAccent,
              backgroundColor: Colors.white.withValues(alpha: 0.08),
              labelStyle: TextStyle(color: _tab == t ? const Color(0xFF04202A) : Colors.white, fontWeight: FontWeight.w800),
              showCheckmark: false,
            ),
          ),
      ]),
    );
  }

  bool _has(final List<Object?> parts) => _query.isEmpty || parts.any((final Object? p) => '${p ?? ''}'.toLowerCase().contains(_query));

  String _unit(final Object? label) {
    final String l = '${label ?? ''}';
    final List<String> parts = l.split(' / ');
    if (parts.length != 2) return l.isEmpty ? '—' : l;
    return LocalizationService.instance.isSwahili ? parts[0] : parts[1];
  }

  Widget _table(final KindDetails d) {
    switch (_tab) {
      case _Tab.items:
        final List<Map<String, dynamic>> rows = d.items.where((final Map<String, dynamic> i) => _has(<Object?>[i['name'], i['category'], i['unit_label']])).toList();
        if (rows.isEmpty) return InvEmptyState(icon: _goods ? Icons.inventory_2_outlined : Icons.content_cut_rounded, message: _t('kd_empty'));
        final bool profit = _goods && !d.profitHidden;
        return ReportGridTable(
          columns: <ReportGridColumn>[
            ReportGridColumn(_t(_goods ? 'kd_col_product' : 'kd_col_service')),
            ReportGridColumn(_t('kd_col_unit'), width: 96, number: true),
            ReportGridColumn(_t('kd_col_price'), number: true),
            if (_goods) ReportGridColumn(_t('kd_col_stock'), number: true, width: 72),
            ReportGridColumn(_t(_goods ? 'kd_col_qty_sold' : 'kd_col_times'), number: true, width: 72),
            ReportGridColumn(_t('kd_col_sales'), number: true),
            if (profit) ReportGridColumn(_t('kd_col_profit'), number: true),
          ],
          rows: <ReportGridRow>[
            for (final Map<String, dynamic> i in rows)
              ReportGridRow(key: 'kd_item_${i['id']}', cells: <String>[
                '${i['name'] ?? ''}',
                _unit(i['unit_label']),
                tsh(_n(i['price'])),
                if (_goods) '${_i(i['stock'])}',
                '${_i(i['qty'])}',
                tsh(_n(i['sales'])),
                if (profit) tsh(_n(i['profit'])),
              ]),
          ],
          total: <String>[
            _t('kd_total'),
            '',
            '',
            if (_goods) '',
            '${rows.fold<int>(0, (final int s, final Map<String, dynamic> i) => s + _i(i['qty']))}',
            tsh(rows.fold<double>(0, (final double s, final Map<String, dynamic> i) => s + _n(i['sales']))),
            if (profit) tsh(rows.fold<double>(0, (final double s, final Map<String, dynamic> i) => s + _n(i['profit']))),
          ],
        );
      case _Tab.lines:
        final List<Map<String, dynamic>> rows = d.lines.where((final Map<String, dynamic> l) => _has(<Object?>[l['item'], l['client'], l['staff'], l['receipt']])).toList();
        if (rows.isEmpty) return InvEmptyState(icon: Icons.receipt_outlined, message: _t('kd_empty'));
        return ReportGridTable(
          columns: <ReportGridColumn>[
            ReportGridColumn(_t(_goods ? 'kd_col_product' : 'kd_col_service')),
            ReportGridColumn(_t('kd_col_when'), number: true, width: 118),
            ReportGridColumn(_t('kd_col_client'), number: true, width: 110),
            if (!_goods) ReportGridColumn(_t('kd_col_staff'), number: true, width: 110),
            ReportGridColumn(_t('kd_col_qty'), number: true, width: 56),
            ReportGridColumn(_t('kd_col_amount'), number: true),
          ],
          rows: <ReportGridRow>[
            for (final Map<String, dynamic> l in rows)
              ReportGridRow(key: 'kd_line_${l['id']}', sub: _s(l['receipt']), cells: <String>[
                '${l['item'] ?? ''}',
                '${l['at'] ?? ''}',
                _s(l['client']) ?? '—',
                if (!_goods) _s(l['staff']) ?? '—',
                '${_i(l['qty'])}',
                tsh(_n(l['amount'])),
              ]),
          ],
          total: <String>[
            _t('kd_total'),
            '',
            '',
            if (!_goods) '',
            '${rows.fold<int>(0, (final int s, final Map<String, dynamic> l) => s + _i(l['qty']))}',
            tsh(rows.fold<double>(0, (final double s, final Map<String, dynamic> l) => s + _n(l['amount']))),
          ],
        );
      case _Tab.expenses:
        final List<Map<String, dynamic>> rows = d.expenseRows.where((final Map<String, dynamic> e) => _has(<Object?>[e['description'], e['category'], e['unit_label']])).toList();
        if (rows.isEmpty) return InvEmptyState(icon: Icons.receipt_long_outlined, message: _t(_goods ? 'kd_expenses_none_goods' : 'kd_empty'));
        return ReportGridTable(
          columns: <ReportGridColumn>[
            ReportGridColumn(_t('kd_col_description')),
            ReportGridColumn(_t('kd_col_date'), number: true, width: 96),
            ReportGridColumn(_t('kd_col_unit'), number: true, width: 96),
            ReportGridColumn(_t('kd_col_method'), number: true, width: 96),
            ReportGridColumn(_t('kd_col_amount'), number: true),
          ],
          rows: <ReportGridRow>[
            for (final Map<String, dynamic> e in rows)
              ReportGridRow(key: 'kd_expense_${e['id']}', sub: _catName('${e['category'] ?? ''}'), cells: <String>[
                '${e['description'] ?? ''}',
                '${e['date'] ?? ''}',
                _unit(e['unit_label']),
                _payName('${e['method'] ?? 'cash'}'),
                tsh(_n(e['amount'])),
              ]),
          ],
          total: <String>[_t('kd_total'), '', '', '', tsh(rows.fold<double>(0, (final double s, final Map<String, dynamic> e) => s + _n(e['amount'])))],
        );
      case _Tab.units:
        final List<Map<String, dynamic>> rows = d.units.where((final Map<String, dynamic> u) => _has(<Object?>[_unit(u['label'])])).toList();
        if (rows.isEmpty) return InvEmptyState(icon: Icons.account_tree_outlined, message: _t('kd_empty'));
        return ReportGridTable(
          columns: <ReportGridColumn>[
            ReportGridColumn(_t('kd_col_unit')),
            ReportGridColumn(_t('kd_col_sales'), number: true),
            ReportGridColumn(_t('kd_col_expenses'), number: true),
            ReportGridColumn(_t('kd_col_balance'), number: true),
          ],
          rows: <ReportGridRow>[
            for (final Map<String, dynamic> u in rows)
              ReportGridRow(key: 'kd_unit_${u['code'] ?? u['id']}', cells: <String>[_unit(u['label']), tsh(_n(u['sales'])), tsh(_n(u['expenses'])), tsh(_n(u['balance']))]),
          ],
          total: <String>[_t('kd_total'), tsh(d.sales), tsh(d.expenses), tsh(d.sales - d.expenses)],
        );
    }
  }

  String _catName(final String c) {
    const List<String> known = <String>['rent', 'salaries', 'staff_allowance', 'transport', 'utilities', 'supplies', 'maintenance', 'marketing', 'licences', 'loan_repayment', 'drawings', 'family', 'other'];
    return known.contains(c) ? _t(c) : c;
  }
}

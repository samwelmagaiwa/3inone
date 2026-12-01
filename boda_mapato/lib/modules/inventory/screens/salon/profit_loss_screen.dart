import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:provider/provider.dart';

import '../../../../constants/theme_constants.dart';
import '../../../../services/localization_service.dart';
import '../../../../utils/server_message.dart';
import '../../models/salon_models.dart';
import '../../services/salon_api.dart';
import '../widgets/glow_list_card.dart';
import 'salon_period.dart';
import '../widgets/inventory_widgets.dart';
import 'salon_text.dart';

/// The salon's profit and loss for a period: what the services and goods earned (after discounts), what the goods
/// cost, what was spent, what stylists earned in commission and were paid in salary, and what is left. Below it:
/// the money received by how it was paid, and what clients still owe. (Money received is not the same as revenue.)
class ProfitLossScreen extends StatefulWidget {
  const ProfitLossScreen({super.key, this.api, this.today});

  /// The server calls (a fake in tests).
  final SalonApi? api;

  /// What "today" is (a test fixes it); the real clock otherwise.
  final DateTime? today;

  @override
  State<ProfitLossScreen> createState() => _ProfitLossScreenState();
}

class _ProfitLossScreenState extends State<ProfitLossScreen> {
  late final SalonApi _api = widget.api ?? SalonApi();

  SalonPeriod _period = SalonPeriod.thisMonth;
  ProfitLoss? _data;
  /// What each unit (hair, nails, spa ...) brought in, spent and earned in the same period (null when it could not be read).
  SalonDepartmentReport? _units;
  String? _error;
  bool _loading = true;

  DateTime get _today {
    final DateTime d = widget.today ?? DateTime.now();
    return DateTime(d.year, d.month, d.day);
  }

  (DateTime, DateTime) get _dates => salonRange(_period, _today, custom: _custom);

  /// The two days the person picked (for the "Pick dates" chip).
  DateTimeRange? _custom;

  /// What was chosen on the sheet: one of the usual periods, or the exact days picked there.
  void _apply(final SalonPeriodChoice c) {
    if (c.period == _period && c.period != SalonPeriod.custom) return;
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
    final SalonPeriod asked = _period;
    final (DateTime from, DateTime to) = _dates;
    setState(() {
      _loading = true;
      _error = null;
    });
    _loadUnits(from, to, asked);
    try {
      final ProfitLoss d = await _api.profitLoss(from, to);
      if (!mounted || asked != _period) return;
      setState(() {
        _data = d;
        _loading = false;
      });
    } on Exception catch (e) {
      if (!mounted || asked != _period) return;
      setState(() {
        _error = readableErrorMessage(e);
        _loading = false;
      });
    }
  }

  /// The units' figures: a part of the page of its own, so the page still shows when they cannot be read.
  Future<void> _loadUnits(final DateTime from, final DateTime to, final SalonPeriod asked) async {
    try {
      final SalonDepartmentReport r = await _api.departmentReport(from, to);
      if (mounted && asked == _period) setState(() => _units = r);
    } on Exception {
      if (mounted && asked == _period) setState(() => _units = null);
    }
  }

  /// One table, with lines between every cell: each unit, what it brought in, spent and (with the profit right) earned, and the total.
  Widget _unitsTable(final SalonDepartmentReport r, final bool sw) {
    final bool hidden = r.profitHidden;
    TextStyle head() => ThemeConstants.captionStyle.copyWith(fontWeight: FontWeight.w800, color: Colors.white);
    Widget cell(final String text, {final TextStyle? style, final bool right = false, final String? key}) => Padding(
          padding: EdgeInsets.symmetric(horizontal: 6.w, vertical: 7.h),
          child: Text(text, key: key == null ? null : ValueKey<String>(key), textAlign: right ? TextAlign.right : TextAlign.left, style: style ?? ThemeConstants.captionStyle.copyWith(color: Colors.white)),
        );
    Color tone(final double? v) => (v ?? 0) < 0 ? ThemeConstants.errorText : ((v ?? 0) > 0 ? ThemeConstants.successGreen : Colors.white70);

    TableRow row(final String name, final SalonDepartmentFigures f, {final bool total = false, final String? key}) {
      final TextStyle base = ThemeConstants.captionStyle.copyWith(color: Colors.white, fontWeight: total ? FontWeight.w800 : FontWeight.w600);
      return TableRow(children: <Widget>[
        cell(name, style: base),
        cell(tsh(f.revenue), style: base, right: true),
        cell(tsh(f.expenses), style: base, right: true),
        if (!hidden) cell(tsh(f.profit ?? 0), style: base.copyWith(color: tone(f.profit), fontWeight: FontWeight.w800), right: true, key: key),
      ]);
    }

    return Column(
      key: const ValueKey<String>('pl_units'),
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Text(sw ? 'Faida kwa kitengo' : 'Profit by unit', style: ThemeConstants.bodyStyle.copyWith(fontWeight: FontWeight.w800)),
        SizedBox(height: 6.h),
        Table(
          border: TableBorder.all(color: Colors.white24, borderRadius: BorderRadius.circular(8)),
          columnWidths: const <int, TableColumnWidth>{0: FlexColumnWidth(1.4)},
          children: <TableRow>[
            TableRow(decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.08)), children: <Widget>[
              cell(sw ? 'Kitengo' : 'Unit', style: head()),
              cell(sw ? 'Mapato' : 'Income', style: head(), right: true),
              cell(sw ? 'Matumizi' : 'Expenses', style: head(), right: true),
              if (!hidden) cell(sw ? 'Faida' : 'Profit', style: head(), right: true),
            ]),
            for (final SalonDepartmentFigures f in r.rows) row(salonDepartmentLabel(sw: sw, code: f.code, name: f.name), f, key: 'pl_unit_${f.code ?? f.id}'),
            row(sw ? 'Jumla' : 'Total', r.totals, total: true, key: 'pl_unit_total'),
          ],
        ),
        SizedBox(height: 4.h),
        Text(
          sw ? 'Kisicho na kitengo, mishahara na amana zilizobaki ni za Salon (jumla).' : 'Anything without a unit, the salaries and kept deposits count in Salon (general).',
          style: ThemeConstants.captionStyle.copyWith(fontSize: 11.sp, color: Colors.white60),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final bool sw = context.watch<LocalizationService>().isSwahili;

    return Material(
      color: ThemeConstants.primaryBlue,
      child: RefreshIndicator(
        onRefresh: _load,
        backgroundColor: Colors.white,
        color: ThemeConstants.primaryBlue,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(parent: BouncingScrollPhysics()),
          padding: EdgeInsets.fromLTRB(12.w, 12.h, 12.w, 24.h),
          children: <Widget>[
            SalonPeriodButton(period: _period, custom: _custom, today: _today, sw: sw, onChanged: _apply),
            SizedBox(height: 12.h),
            ..._body(sw),
          ],
        ),
      ),
    );
  }

  List<Widget> _body(final bool sw) {
    final ProfitLoss? d = _data;
    if (_loading && d == null) {
      return <Widget>[SizedBox(height: 100.h), const Center(child: CircularProgressIndicator(color: Colors.white70))];
    }
    if (_error != null && d == null) {
      return <Widget>[
        InvEmptyState(icon: Icons.error_outline, message: _error!),
        Center(child: TextButton(key: const ValueKey<String>('pl_retry'), onPressed: _load, child: Text(sw ? 'Jaribu tena' : 'Try again', style: const TextStyle(color: Colors.white)))),
      ];
    }
    if (d == null) return <Widget>[];

    final bool profit = d.netProfit >= 0;
    final bool hidden = d.profitHidden;

    return <Widget>[
      Row(
        children: <Widget>[
          Expanded(child: InvStatTile(label: sw ? 'Mapato' : 'Revenue', value: tsh(d.revenue), icon: Icons.payments_outlined, accent: ThemeConstants.successGreen)),
          SizedBox(width: 8.w),
          Expanded(child: InvStatTile(label: sw ? 'Matumizi' : 'Costs', value: tsh(hidden ? d.expenses : d.operatingCosts + d.costOfGoods), icon: Icons.receipt_long_outlined, accent: ThemeConstants.warningAmber)),
          if (!hidden) SizedBox(width: 8.w),
          if (!hidden) Expanded(child: InvStatTile(label: profit ? (sw ? 'Faida' : 'Profit') : (sw ? 'Hasara' : 'Loss'), value: tsh(d.netProfit), icon: profit ? Icons.trending_up : Icons.trending_down, accent: profit ? ThemeConstants.successGreen : ThemeConstants.errorRed)),
        ],
      ),
      if (_units != null && _units!.rows.isNotEmpty) ...<Widget>[
        SizedBox(height: 12.h),
        _unitsTable(_units!, sw),
      ],
      SizedBox(height: 12.h),
      if (!hidden) ...<Widget>[
      _card(<Widget>[
        _line(sw ? 'Mapato ya huduma' : 'Service revenue', d.serviceRevenue, key: 'pl_service_revenue'),
        _line(sw ? 'Mauzo ya bidhaa' : 'Goods sold', d.goodsRevenue, key: 'pl_goods_revenue'),
        if (d.discounts > 0) _line(sw ? '(ndani yake punguzo la ${tsh(d.discounts)})' : '(after ${tsh(d.discounts)} of discounts)', null, muted: true),
        _line(sw ? 'Gharama ya bidhaa zilizouzwa' : 'Cost of goods sold', -d.costOfGoods, key: 'pl_cogs'),
        const Divider(color: Colors.white24),
        _line(sw ? 'Faida ghafi' : 'Gross profit', d.grossProfit, bold: true, key: 'pl_gross'),
      ]),
      SizedBox(height: 10.h),
      _card(<Widget>[
        Text(sw ? 'Faida inatoka wapi?' : 'Where does the profit come from?', style: ThemeConstants.bodyStyle.copyWith(fontWeight: FontWeight.w700)),
        SizedBox(height: 2.h),
        Text(
          sw ? 'Kabla ya gharama za uendeshaji (kodi ya pango, mishahara). Bidhaa ni zile ulizouzia mteja (rasta, shampoo); huduma ni kazi ya kusuka.' : 'Before the running costs (rent, salaries). Goods are what you sold the client (hair, shampoo); services are the work done (braiding).',
          style: ThemeConstants.captionStyle,
        ),
        SizedBox(height: 8.h),
        Text(sw ? 'Bidhaa zilizouzwa' : 'Goods sold', style: ThemeConstants.bodyStyle.copyWith(fontWeight: FontWeight.w700, color: ThemeConstants.invAccent)),
        _line(sw ? 'Mauzo' : 'Sold for', d.goodsRevenue, key: 'pl_kind_goods_revenue'),
        _line(sw ? 'Zilinunuliwa' : 'Bought for', -d.goodsCost, key: 'pl_kind_goods_cost'),
        _line(sw ? 'Faida ya bidhaa' : 'Profit on goods', d.goodsProfit, bold: true, color: d.goodsProfit >= 0 ? ThemeConstants.successGreen : ThemeConstants.errorText, key: 'pl_goods_profit'),
        const Divider(color: Colors.white24),
        Text(sw ? 'Huduma (kusuka n.k.)' : 'Services (braiding etc.)', style: ThemeConstants.bodyStyle.copyWith(fontWeight: FontWeight.w700, color: ThemeConstants.invAccent)),
        _line(sw ? 'Mapato ya huduma' : 'Service revenue', d.serviceRevenue, key: 'pl_kind_service_revenue'),
        if (d.servicesProfit != d.serviceRevenue) _line(sw ? 'Bidhaa zilizotumika na kamisheni' : 'Goods used and stylists\' commission', d.servicesProfit - d.serviceRevenue, key: 'pl_kind_service_costs'),
        _line(sw ? 'Faida ya huduma' : 'Profit on services', d.servicesProfit, bold: true, color: d.servicesProfit >= 0 ? ThemeConstants.successGreen : ThemeConstants.errorText, key: 'pl_services_profit'),
      ]),
      ],
      SizedBox(height: 10.h),
      _card(<Widget>[
        Text(sw ? 'Gharama za uendeshaji' : 'Running costs', style: ThemeConstants.bodyStyle.copyWith(fontWeight: FontWeight.w700)),
        SizedBox(height: 6.h),
        for (final ExpenseGroup g in d.expensesByCategory) _line(expenseCategoryLabel(sw: sw, category: g.category), -g.total, key: 'pl_exp_${g.category}'),
        if (d.expensesByCategory.isEmpty) _line(sw ? 'Matumizi' : 'Expenses', 0, key: 'pl_expenses'),
        if (!hidden) ...<Widget>[
        _line(sw ? 'Kamisheni za wahudumu' : 'Stylists commission', -d.commissions, key: 'pl_commissions'),
        _line(sw ? 'Mishahara iliyolipwa' : 'Salaries paid', -d.salaries, key: 'pl_salaries'),
        const Divider(color: Colors.white24),
        _line(profit ? (sw ? 'Faida halisi' : 'Net profit') : (sw ? 'Hasara halisi' : 'Net loss'), d.netProfit, bold: true, color: profit ? ThemeConstants.successGreen : ThemeConstants.errorText, key: 'pl_net'),
        ],
      ]),
      SizedBox(height: 10.h),
      _card(<Widget>[
        Text(sw ? 'Pesa zilizopokelewa' : 'Money received', style: ThemeConstants.bodyStyle.copyWith(fontWeight: FontWeight.w700)),
        SizedBox(height: 6.h),
        for (final Collection c in d.collections) _line(channelLabel(sw: sw, channel: c.method), c.amount, key: 'pl_col_${c.method}'),
        if (d.collections.isEmpty) Text(sw ? 'Hakuna malipo kwa kipindi hiki.' : 'No payments in this period.', style: ThemeConstants.captionStyle),
        const Divider(color: Colors.white24),
        _line(sw ? 'Jumla iliyopokelewa' : 'Total received', d.collected, bold: true, key: 'pl_collected'),
        _line(sw ? 'Madeni ya wateja' : 'Owed by clients', d.outstanding, color: d.outstanding > 0 ? ThemeConstants.warningAmber : null, key: 'pl_outstanding'),
        if (d.otherIncome > 0) _line(sw ? 'Mapato mengine (amana zilizopotea)' : 'Other income (deposits kept)', d.otherIncome, key: 'pl_other_income'),
        if (d.depositsHeld > 0) _line(sw ? 'Amana zilizoshikiliwa (si mapato bado)' : 'Deposits held (not income yet)', d.depositsHeld, muted: true, key: 'pl_deposits_held'),
      ]),
      if (d.vatTotal > 0) ...<Widget>[
        SizedBox(height: 10.h),
        _card(<Widget>[
          Text(sw ? 'Kodi (VAT)' : 'VAT', style: ThemeConstants.bodyStyle.copyWith(fontWeight: FontWeight.w700)),
          SizedBox(height: 6.h),
          for (final VatRate r in d.vatByRate) _line('${r.rate.toStringAsFixed(r.rate == r.rate.roundToDouble() ? 0 : 1)}%  (${sw ? 'mauzo yanayotozwa kodi' : 'taxable'} ${tsh(r.taxable)})', r.vat, key: 'pl_vat_${r.rate.round()}'),
          const Divider(color: Colors.white24),
          _line(sw ? 'Jumla ya VAT' : 'Total VAT', d.vatTotal, bold: true, key: 'pl_vat_total'),
        ]),
      ],
      SizedBox(height: 10.h),
      Text(
        sw
            ? 'Wateja ${d.clients} • mauzo ${d.sales}${d.cancelledCount > 0 ? ' • yaliyofutwa ${d.cancelledCount} (${tsh(d.cancelledTotal)})' : ''}'
            : '${d.clients} clients • ${d.sales} sales${d.cancelledCount > 0 ? ' • ${d.cancelledCount} cancelled (${tsh(d.cancelledTotal)})' : ''}',
        key: const ValueKey<String>('pl_footer'),
        style: ThemeConstants.captionStyle,
      ),
      SizedBox(height: 4.h),
      Text(
        sw ? 'Mapato ni baada ya punguzo. Pesa zilizopokelewa si sawa na mapato: zinajumuisha madeni yaliyolipwa.' : 'Revenue is after discounts. Money received is not the same as revenue: it includes old debts being paid.',
        style: ThemeConstants.captionStyle.copyWith(fontStyle: FontStyle.italic),
      ),
    ];
  }

  Widget _card(final List<Widget> children) => GlowCard(dividerKey: 'pl_divider', bottom: 0, children: children);

  Widget _line(final String label, final double? amount, {final bool bold = false, final bool muted = false, final Color? color, final String? key}) => Padding(
        key: key == null ? null : ValueKey<String>(key),
        padding: EdgeInsets.symmetric(vertical: 3.h),
        child: Row(
          children: <Widget>[
            Expanded(child: Text(label, style: (muted ? ThemeConstants.captionStyle : ThemeConstants.bodyStyle).copyWith(fontWeight: bold ? FontWeight.w800 : null))),
            if (amount != null)
              Text(
                amount < 0 ? '− ${tsh(-amount)}' : tsh(amount),
                style: ThemeConstants.bodyStyle.copyWith(fontWeight: bold ? FontWeight.w800 : FontWeight.w600, color: color),
              ),
          ],
        ),
      );
}

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../../../constants/theme_constants.dart';
import '../../../../services/localization_service.dart';
import '../../../../utils/server_message.dart';
import '../../services/money_api.dart';
import '../widgets/inv_action_button.dart';
import '../widgets/joined_sections.dart';
import 'category_profit_view.dart';
import 'money_style.dart';
import '../salon/salon_input.dart';
import '../salon/salon_text.dart';
import 'debts_screen.dart';
import 'report_list_screen.dart';
import 'report_grid_table.dart';

const List<String> _monthsEn = <String>['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const List<String> _monthsSw = <String>['Januari', 'Februari', 'Machi', 'Aprili', 'Mei', 'Juni', 'Julai', 'Agosti', 'Septemba', 'Oktoba', 'Novemba', 'Desemba'];

/// "2026-11" -> "November 2026" / "Novemba 2026".
String monthName(final String key, {required final bool sw}) {
  final List<String> p = key.split('-');
  final int m = int.tryParse(p.length > 1 ? p[1] : '') ?? 1;

  return '${(sw ? _monthsSw : _monthsEn)[(m - 1).clamp(0, 11)]} ${p.first}';
}

const List<String> _daysEn = <String>['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const List<String> _daysSw = <String>['Jumatatu', 'Jumanne', 'Jumatano', 'Alhamisi', 'Ijumaa', 'Jumamosi', 'Jumapili'];

/// "2026-12-01" (a date) -> "Tuesday, 1 December 2026" / "Jumanne, 1 Desemba 2026"; [short] leaves out the weekday and the year.
String dayName(final DateTime d, {required final bool sw, final bool short = false}) {
  final String month = (sw ? _monthsSw : _monthsEn)[d.month - 1];
  if (short) return '${d.day} $month';
  return '${(sw ? _daysSw : _daysEn)[d.weekday - 1]}, ${d.day} $month ${d.year}';
}

/// "2026-12-01" for a date.
String dayKey(final DateTime d) => '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

/// Money in short form for a headline: 1,250,000 -> "1.25M", 45,000 -> "45K".
String shortMoney(final num n) {
  final double a = n.abs().toDouble();
  final String sign = n < 0 ? '-' : '';
  String trim(final double v) => v.toStringAsFixed(2).replaceFirst(RegExp(r'0+$'), '').replaceFirst(RegExp(r'\.$'), '');
  if (a >= 1000000) return '${sign}TSH ${trim(a / 1000000)}M';
  if (a >= 10000) return '${sign}TSH ${trim(a / 1000)}K';

  return tsh(n);
}

/// A month of the business on one page: how it compares with the month before, the profit target, the money figures, where
/// the business stands (stock, debts, capital), spending, the products and customers behind the numbers, and advice on where
/// to do better.
class MonthlyReportScreen extends StatefulWidget {
  const MonthlyReportScreen({super.key, this.api, this.month, this.today, this.day});

  final MoneyApi? api;

  /// Today, for tests; the real date otherwise.
  final DateTime? today;

  /// `2026-11`; null = this month.
  final String? month;

  /// Open on this one day (Day mode), as the dashboard does for today, yesterday or a day picked; null = a whole month.
  final DateTime? day;

  @override
  State<MonthlyReportScreen> createState() => _MonthlyReportScreenState();
}

class _MonthlyReportScreenState extends State<MonthlyReportScreen> {
  late final MoneyApi _api = widget.api ?? MoneyApi();
  late final DateTime _today = widget.today ?? DateTime.now();
  late String _month = widget.day != null ? MoneyApi.monthKey(widget.day!) : (widget.month ?? MoneyApi.monthKey(_today));

  /// A whole month, or one day (yesterday, any date): chosen in the bar at the top.
  late bool _dayMode = widget.day != null;
  late DateTime _day = widget.day != null ? DateTime(widget.day!.year, widget.day!.month, widget.day!.day) : DateTime(_today.year, _today.month, _today.day);
  DateTime get _todayDate => DateTime(_today.year, _today.month, _today.day);
  Map<String, dynamic> _r = <String, dynamic>{};
  Map<String, dynamic>? _advice;
  String? _error;
  String? _adviceError;
  bool _loading = true;
  bool _adviceLoading = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Map<String, dynamic> _m(final dynamic v) => v is Map ? Map<String, dynamic>.from(v) : <String, dynamic>{};

  List<Map<String, dynamic>> _list(final dynamic v) => <Map<String, dynamic>>[
        if (v is List)
          for (final dynamic r in v)
            if (r is Map) Map<String, dynamic>.from(r),
      ];

  num _n(final dynamic v) => v is num ? v : (num.tryParse('${v ?? ''}') ?? 0);

  String _shift(final int by) {
    final List<String> p = _month.split('-');
    final DateTime d = DateTime(int.parse(p[0]), int.parse(p[1]) + by);

    return MoneyApi.monthKey(d);
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
      _advice = null;
      _adviceError = null;
    });
    try {
      final Map<String, dynamic> r = await _api.monthlyReport(_month, _dayMode ? dayKey(_day) : null);
      if (!mounted) return;
      setState(() {
        _r = r;
        _loading = false;
      });
      // Advice is written from the profit, so it is the owner's: the server refuses it to anyone else. It is written for a month.
      if (r['owner_figures'] != false && !_dayMode) _loadAdvice();
    } on Exception catch (e) {
      if (!mounted) return;
      setState(() {
        _error = readableErrorMessage(e);
        _loading = false;
      });
    }
  }

  Future<void> _loadAdvice({final bool refresh = false}) async {
    if (_m(_r)['is_future'] == true) return;
    setState(() {
      _adviceLoading = true;
      _adviceError = null;
    });
    try {
      final Map<String, dynamic> a = await _api.advice(_month, LocalizationService.instance.isSwahili ? 'sw' : 'en', refresh: refresh);
      if (mounted) setState(() => _advice = a);
    } on Exception catch (e) {
      if (mounted) setState(() => _adviceError = readableErrorMessage(e));
    }
    if (mounted) setState(() => _adviceLoading = false);
  }

  Future<void> _editTarget() async {
    final Map<String, dynamic>? t = _r['target'] is Map ? _m(_r['target']) : null;
    final double? value = await showDialog<double>(
      context: context,
      builder: (BuildContext d) => _TargetDialog(month: _month, current: t == null ? null : _n(t['profit_target']).round()),
    );
    if (value == null || !mounted) return;
    try {
      await _api.setTarget(_month, value);
      if (mounted) await _load();
    } on Exception catch (e) {
      if (mounted) ThemeConstants.showErrorSnackBar(context, readableErrorMessage(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    final bool sw = context.watch<LocalizationService>().isSwahili;
    // The report can be read up to the next month, so a target can be set before it begins.
    final bool canNext = _dayMode ? _day.isBefore(_todayDate) : _month.compareTo(MoneyApi.monthKey(DateTime(_today.year, _today.month + 1))) < 0;

    return Scaffold(
      appBar: AppBar(title: Text(_dayMode ? (sw ? 'Ripoti ya siku' : 'Daily report') : (sw ? 'Ripoti ya mwezi' : 'Monthly report'))),
      body: Column(children: <Widget>[
        _monthBar(sw, canNext),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : _error != null
                  ? Center(child: Padding(padding: const EdgeInsets.all(24), child: Text(_error!, textAlign: TextAlign.center)))
                  : RefreshIndicator(onRefresh: _load, child: _body(sw)),
        ),
      ]),
    );
  }

  /// Show another day or month: one step back or forward, never past today (a month: up to the next one, for its target).
  void _step(final int by) {
    setState(() {
      if (_dayMode) {
        final DateTime next = _day.add(Duration(days: by));
        _day = next.isAfter(_todayDate) ? _todayDate : next;
        _month = MoneyApi.monthKey(_day);
      } else {
        _month = _shift(by);
      }
    });
    _load();
  }

  /// A whole month or one day; a day starts at today (or the chosen month's last day, when that month is over).
  void _setDayMode(final bool day) {
    if (day == _dayMode) return;
    setState(() {
      if (day) {
        final List<String> p = _month.split('-');
        final DateTime last = DateTime(int.parse(p[0]), int.parse(p[1]) + 1, 0);
        _day = last.isAfter(_todayDate) ? _todayDate : last;
        _month = MoneyApi.monthKey(_day);
      }
      _dayMode = day;
    });
    _load();
  }

  void _goDay(final DateTime d) {
    setState(() {
      _dayMode = true;
      _day = DateTime(d.year, d.month, d.day);
      _month = MoneyApi.monthKey(_day);
    });
    _load();
  }

  /// A tap on the date or the month opens a calendar to choose it.
  Future<void> _pick(final bool sw) async {
    if (_dayMode) {
      final DateTime? d = await showDatePicker(
        context: context,
        initialDate: _day,
        firstDate: DateTime(_today.year - 5),
        lastDate: _todayDate,
        helpText: sw ? 'Chagua siku' : 'Choose a day',
        cancelText: sw ? 'Ghairi' : 'Cancel',
        confirmText: sw ? 'Sawa' : 'OK',
      );
      if (d != null && mounted) _goDay(d);
      return;
    }
    final String? m = await showDialog<String>(
      context: context,
      builder: (BuildContext c) => _MonthPicker(month: _month, last: MoneyApi.monthKey(DateTime(_today.year, _today.month + 1)), sw: sw),
    );
    if (m != null && mounted) {
      setState(() => _month = m);
      _load();
    }
  }

  Widget _chip(final String key, final String label, final bool on, final VoidCallback? tap) => Padding(
        padding: const EdgeInsets.only(right: 6),
        child: ChoiceChip(
          key: Key(key),
          label: Text(label),
          selected: on,
          onSelected: tap == null ? null : (_) => tap(),
          showCheckmark: false,
          selectedColor: ThemeConstants.invAccent,
          backgroundColor: Colors.white.withValues(alpha: 0.08),
          labelStyle: TextStyle(color: on ? const Color(0xFF04202A) : Colors.white, fontWeight: FontWeight.w800, fontSize: 12.5),
          side: BorderSide(color: on ? ThemeConstants.invAccent : Colors.white24),
          visualDensity: VisualDensity.compact,
        ),
      );

  /// One bar, in plain words: Month or Day, Today and Yesterday in one tap, and the month or date itself (a tap opens a calendar)
  /// between the back and forward arrows.
  Widget _monthBar(final bool sw, final bool canNext) {
    final DateTime yesterday = _todayDate.subtract(const Duration(days: 1));
    final String title = _dayMode ? dayName(_day, sw: sw) : monthName(_month, sw: sw);

    return Container(
      color: Colors.black12,
      padding: const EdgeInsets.fromLTRB(10, 6, 4, 2),
      child: Column(children: <Widget>[
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(children: <Widget>[
            _chip('mode_month', sw ? 'Mwezi' : 'Month', !_dayMode, _loading ? null : () => _setDayMode(false)),
            _chip('mode_day', sw ? 'Siku' : 'Day', _dayMode, _loading ? null : () => _setDayMode(true)),
            const SizedBox(width: 10),
            _chip('day_today', sw ? 'Leo' : 'Today', _dayMode && _day == _todayDate, _loading ? null : () => _goDay(_todayDate)),
            _chip('day_yesterday', sw ? 'Jana' : 'Yesterday', _dayMode && _day == yesterday, _loading ? null : () => _goDay(yesterday)),
          ]),
        ),
        Row(children: <Widget>[
          IconButton(
            key: const Key('month_prev'),
            tooltip: _dayMode ? (sw ? 'Siku iliyopita' : 'Previous day') : (sw ? 'Mwezi uliopita' : 'Previous month'),
            icon: const Icon(Icons.chevron_left),
            onPressed: _loading ? null : () => _step(-1),
          ),
          Expanded(
            child: InkWell(
              key: const Key('month_pick'),
              borderRadius: BorderRadius.circular(10),
              onTap: _loading ? null : () => _pick(sw),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Row(mainAxisAlignment: MainAxisAlignment.center, children: <Widget>[
                  const Icon(Icons.calendar_month_outlined, size: 18, color: ThemeConstants.invAccent),
                  const SizedBox(width: 6),
                  Flexible(child: Text(title, key: const Key('month_title'), textAlign: TextAlign.center, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: Colors.white))),
                ]),
              ),
            ),
          ),
          IconButton(
            key: const Key('month_next'),
            tooltip: _dayMode ? (sw ? 'Siku inayofuata' : 'Next day') : (sw ? 'Mwezi unaofuata' : 'Next month'),
            icon: const Icon(Icons.chevron_right),
            onPressed: _loading || !canNext ? null : () => _step(1),
          ),
        ]),
      ]),
    );
  }

  Widget _body(final bool sw) {
    final Map<String, dynamic> f = _m(_r['figures']);
    final Map<String, dynamic> cmp = _m(_r['compare']);
    final Map<String, dynamic> pos = _r['position'] is Map ? _m(_r['position']) : <String, dynamic>{};
    final bool hasPos = _r['position'] is Map;
    // Profit, the target, what the business is worth and advice are the owner's: the server leaves them out for anyone else.
    final bool owner = _r['owner_figures'] != false;
    final bool future = _r['is_future'] == true;
    final bool current = _r['is_current'] == true;
    final List<Map<String, dynamic>> cats = _list(f['expenses_by_category']);
    final num spendTotal = _n(f['expenses']);
    final String prevMonth = '${_m(_r['previous'])['month'] ?? ''}';
    // what this is compared with: the month before, or (a day) the day before
    final DateTime? prevDay = DateTime.tryParse('${_m(_r['previous'])['day'] ?? ''}');
    final String prevLabel = _dayMode && prevDay != null ? dayName(prevDay, sw: sw, short: true) : monthName(prevMonth, sw: sw);

    // The five best customers, the biggest first.
    final List<Map<String, dynamic>> best = _list(_r['top_customers'])..sort((Map<String, dynamic> a, Map<String, dynamic> b) => _n(b['spent']).compareTo(_n(a['spent'])));
    final List<Map<String, dynamic>> sleeping = _list(_r['slow_stock']).take(_sleepingShown).toList();
    final int sleepingCount = _r['slow_stock_count'] is num ? _n(_r['slow_stock_count']).toInt() : sleeping.length;
    final List<Map<String, dynamic>> owing = _list(_r['debtors']).take(_debtorsShown).toList();
    final int owingCount = _r['debtors_count'] is num ? _n(_r['debtors_count']).toInt() : owing.length;

    final List<Widget> sections = <Widget>[
      if (!future) _headline(sw, prevLabel),
      // a day has no profit target: it is the month's
      if (owner && !_dayMode)
        if (_targetCard(sw) case final Widget target when target is! SizedBox) target,
      _flush(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: <Widget>[
          _section(_dayMode ? (sw ? 'Hesabu za siku' : 'The day in numbers') : (sw ? 'Hesabu za mwezi' : 'The month in numbers')),
          if (!owner)
            _pair(
              _figure('fig_sales', sw ? 'Mauzo' : 'Sales', _n(f['sales']), cmp['sales'] is Map ? _m(cmp['sales']) : null),
              _figure('fig_expenses', sw ? 'Matumizi ya biashara' : 'Business expenses', _n(f['expenses']), cmp['expenses'] is Map ? _m(cmp['expenses']) : null),
            )
          else ...<Widget>[
            _pair(
              _figure('fig_sales', sw ? 'Mauzo' : 'Sales', _n(f['sales']), cmp['sales'] is Map ? _m(cmp['sales']) : null),
              _figure('fig_cogs', sw ? 'Gharama ya bidhaa' : 'Cost of goods', _n(f['cost_of_goods']), null),
            ),
            const SectionGlowDivider(lift: false),
            _pair(
              _figure('fig_gross', sw ? 'Faida ya mauzo' : 'Gross profit', _n(f['gross_profit']), cmp['gross_profit'] is Map ? _m(cmp['gross_profit']) : null, note: f['margin_percent'] == null ? null : '${f['margin_percent']}%'),
              _figure('fig_expenses', sw ? 'Matumizi ya biashara' : 'Business expenses', _n(f['expenses']), cmp['expenses'] is Map ? _m(cmp['expenses']) : null),
            ),
            const SectionGlowDivider(lift: false),
            _figure('fig_net', sw ? 'Faida halisi' : 'Net profit', _n(f['net_profit']), cmp['net_profit'] is Map ? _m(cmp['net_profit']) : null, big: true),
            // In plain words, for someone who does not keep books: how the profit is worked out.
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 0, 14, 12),
              child: Text(
                sw ? 'Faida halisi = Mauzo − Gharama ya bidhaa − Matumizi ya biashara. Matumizi binafsi hayaondolewi kwenye faida.' : 'Net profit = Sales − Cost of goods − Business expenses. Personal spending is not taken off the profit.',
                key: const Key('hint_net'),
                style: kMoneyCaption,
              ),
            ),
          ],
        ]),
      ),
      if (owner)
      _padded(
        Column(crossAxisAlignment: CrossAxisAlignment.start, children: <Widget>[
          _section(sw ? 'Biashara ilipo' : 'Where the business stands'),
          if (!hasPos)
            Text(sw ? 'Hesabu za mali, madeni na mtaji zinaanza kuhifadhiwa tangu unapofungua ripoti hii kwa mara ya kwanza.' : 'Stock, debts and capital are recorded from the day you first open this report; this month was not recorded.', key: const Key('no_position'), style: kMoneyCaption)
          else ...<Widget>[
            _line(sw ? 'Bidhaa dukani (kwa gharama)' : 'Stock on hand (at cost)', tsh(_n(pos['stock_value'])), key: 'pos_stock'),
            _line(sw ? 'Ninayodai (madeni ya wateja)' : 'Owed to me (customers)', tsh(_n(pos['receivable'])), key: 'pos_receivable', tap: () => _openDebts(0)),
            _line(sw ? 'Ninayodaiwa' : 'I owe (suppliers, loans)', tsh(_n(pos['payable'])), key: 'pos_payable', tap: () => _openDebts(1)),
            const SectionGlowDivider(lift: false),
            _line(sw ? 'Mtaji' : 'Capital', tsh(_n(pos['capital'])), key: 'pos_capital', bold: true),
            if (_r['capital_change'] is Map) _capitalChange(sw),
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text(
                sw ? 'Mtaji = Bidhaa dukani + Ninayodai − Ninayodaiwa.' : 'Capital = Stock on hand + Owed to me − I owe.',
                key: const Key('hint_capital'),
                style: kMoneyCaption,
              ),
            ),
          ],
        ]),
      ),
      if (cats.isNotEmpty || _n(f['personal_spending']) > 0)
        _padded(
          Column(crossAxisAlignment: CrossAxisAlignment.start, children: <Widget>[
            _section(sw ? 'Matumizi' : 'Spending'),
            for (final Map<String, dynamic> c in cats) _spendRow('${c['category']}', _n(c['total']), spendTotal),
            if (_n(f['write_offs']) > 0) _line(sw ? 'Bidhaa zilizoharibika' : 'Damaged and written off', tsh(_n(f['write_offs'])), key: 'spend_writeoffs'),
            if (_n(f['personal_spending']) > 0) ...<Widget>[
              const SectionGlowDivider(lift: false),
              _line(sw ? 'Matumizi binafsi (hayahesabiwi kwenye faida)' : 'Personal spending (not taken off the profit)', tsh(_n(f['personal_spending'])), key: 'spend_personal'),
            ],
          ]),
        ),
      if (_list(_r['top_products']).isNotEmpty)
        _padded(
          Column(crossAxisAlignment: CrossAxisAlignment.start, children: <Widget>[
            _section(sw ? 'Bidhaa zilizoleta faida zaidi' : 'Products that earned the most'),
            ReportGridTable(
              key: const Key('top_table'),
              columns: <ReportGridColumn>[
                ReportGridColumn(sw ? 'Bidhaa' : 'Product'),
                ReportGridColumn(sw ? 'Idadi' : 'Qty', number: true, width: 56),
                ReportGridColumn(sw ? 'Mauzo' : 'Sold', number: true),
                if (owner) ReportGridColumn(sw ? 'Faida' : 'Profit', number: true),
              ],
              rows: <ReportGridRow>[
                for (final Map<String, dynamic> p in _list(_r['top_products']))
                  ReportGridRow(key: 'top_${p['name']}', cells: <String>['${p['name']}', '${p['qty'] ?? ''}', tsh(_n(p['sales'])), if (owner) tsh(_n(p['profit']))]),
              ],
            ),
          ]),
        ),
      // What each category earned: its products (or services) together under it, the biggest earner first.
      if (_categories().isNotEmpty || _byCategory('goods').isNotEmpty || _byCategory('services').isNotEmpty)
        _padded(
          Column(crossAxisAlignment: CrossAxisAlignment.start, children: <Widget>[
            _section(owner ? (sw ? 'Faida kwa kundi' : 'Profit by category') : (sw ? 'Mauzo kwa kundi' : 'Sales by category'), key: 'by_category_title'),
            if (_categories().isNotEmpty) ...<Widget>[
              // One block per category: its goods, its services (with the goods each used), the subtotals, then the totals of everything.
              CategoryProfitView(profit: _m(_r['profit_by_category']), owner: owner, sw: sw),
            ] else ...<Widget>[
              // An older server that sends only the two lists.
              if (_byCategory('goods').isNotEmpty) ...<Widget>[
                if (_byCategory('services').isNotEmpty) _kindHeading(sw ? 'Bidhaa' : 'Goods', 'kind_goods'),
                for (final Map<String, dynamic> c in _byCategory('goods')) _categoryTile(sw, owner, 'goods', c),
              ],
              if (_byCategory('services').isNotEmpty) ...<Widget>[
                if (_byCategory('goods').isNotEmpty) const SizedBox(height: 6),
                _kindHeading(sw ? 'Huduma' : 'Services', 'kind_services'),
                for (final Map<String, dynamic> c in _byCategory('services')) _categoryTile(sw, owner, 'services', c),
              ],
            ],
          ]),
        ),
      if (best.isNotEmpty)
        _padded(
          Column(crossAxisAlignment: CrossAxisAlignment.start, children: <Widget>[
            _section(sw ? 'Wateja watano bora' : 'Top five best customers', key: 'best_title'),
            ReportGridTable(
              key: const Key('best_table'),
              columns: <ReportGridColumn>[
                ReportGridColumn(sw ? 'Mteja' : 'Customer'),
                ReportGridColumn(sw ? 'Manunuzi' : 'Buys', number: true, width: 72),
                ReportGridColumn(sw ? 'Ametumia' : 'Spent', number: true, width: 112),
              ],
              rows: <ReportGridRow>[
                for (int i = 0; i < best.length && i < 5; i++)
                  ReportGridRow(key: 'cust_${best[i]['name']}', cells: <String>['${best[i]['name']}', '${best[i]['purchases'] ?? ''}', tsh(_n(best[i]['spent']))]),
              ],
            ),
          ]),
        ),
      if (sleeping.isNotEmpty && current)
        _padded(
          Column(crossAxisAlignment: CrossAxisAlignment.start, children: <Widget>[
            _section(sw ? 'Bidhaa zilizolala (siku 30 bila kuuzwa)' : 'Sleeping stock (not sold in 30 days)'),
            // a grid table: the product, how many are lying there, and the money tied up in them
            ReportGridTable(
              key: const Key('slow_table'),
              columns: <ReportGridColumn>[
                ReportGridColumn(sw ? 'Bidhaa' : 'Product'),
                ReportGridColumn(sw ? 'Idadi' : 'Qty', number: true, width: 56),
                ReportGridColumn(sw ? 'Thamani' : 'Value', number: true, width: 116),
              ],
              rows: <ReportGridRow>[
                for (final Map<String, dynamic> p in sleeping) ReportGridRow(key: 'slow_${p['name']}', cells: <String>['${p['name']}', '${p['quantity']}', tsh(_n(p['value']))]),
              ],
              total: sleepingCount > sleeping.length ? null : <String>[sw ? 'Jumla' : 'Total', '${sleeping.fold<num>(0, (final num s, final Map<String, dynamic> p) => s + _n(p['quantity']))}', tsh(sleeping.fold<num>(0, (final num s, final Map<String, dynamic> p) => s + _n(p['value'])))],
            ),
            if (sleepingCount > sleeping.length) _more('slow_more', sw ? 'Zaidi ($sleepingCount)' : 'More ($sleepingCount)', _openSleeping),
          ]),
        ),
      if (owing.isNotEmpty && current)
        _padded(
          Column(crossAxisAlignment: CrossAxisAlignment.start, children: <Widget>[
            _section(sw ? 'Wanaonidai zaidi' : 'Who owes me most'),
            // a tap on a row still opens Debts; "More" below still opens everyone
            ReportGridTable(
              key: const Key('debtors_table'),
              columns: <ReportGridColumn>[
                ReportGridColumn(sw ? 'Mteja' : 'Customer'),
                ReportGridColumn(sw ? 'Siku' : 'Days', number: true, width: 56),
                ReportGridColumn(sw ? 'Anadaiwa' : 'Owes', number: true, width: 124),
              ],
              rows: <ReportGridRow>[
                for (final Map<String, dynamic> d in owing)
                  ReportGridRow(key: 'debtor_${d['name']}', cells: <String>['${d['name']}', '${d['days'] ?? ''}', tsh(_n(d['owed']))], onTap: () => _openDebts(0)),
              ],
              total: owingCount > owing.length ? null : <String>[sw ? 'Jumla' : 'Total', '', tsh(owing.fold<num>(0, (final num s, final Map<String, dynamic> d) => s + _n(d['owed'])))],
            ),
            if (owingCount > owing.length) _more('debtors_more', sw ? 'Zaidi ($owingCount)' : 'More ($owingCount)', _openDebtors),
          ]),
        ),
      if (!future && owner && !_dayMode) _adviceHeader(sw),
      if (!future && owner && !_dayMode) ..._adviceSections(sw),
    ];

    return ListView(
      key: const Key('report_list'),
      padding: const EdgeInsets.fromLTRB(12, 12, 12, 32),
      children: <Widget>[
        DecoratedBox(
          decoration: joinedCardDecoration(),
          child: DecoratedBox(
            decoration: joinedCardBorder(),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(20),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: <Widget>[
                for (int i = 0; i < sections.length; i++) ...<Widget>[
                  if (i > 0) const SectionGlowDivider(),
                  sections[i],
                ],
              ]),
            ),
          ),
        ),
      ],
    );
  }

  /// The categories of one kind ('goods' or 'services'), as the server worked them out.
  List<Map<String, dynamic>> _byCategory(final String kind) => _list(_m(_r['profit_by_category'])[kind]);

  List<Map<String, dynamic>> _categories() => _list(_m(_r['profit_by_category'])['categories']);

  Widget _kindHeading(final String text, final String key) =>
      Padding(key: Key(key), padding: const EdgeInsets.only(top: 2, bottom: 2), child: Text(text.toUpperCase(), style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800, letterSpacing: 0.8, color: ThemeConstants.invAccent)));

  /// One category: its profit (or, for someone who may not see profit, its sales) on the line, and what it sold under it when opened.
  Widget _categoryTile(final bool sw, final bool owner, final String kind, final Map<String, dynamic> c) {
    final String name = c['category'] == null ? (sw ? 'Bila kundi' : 'No category') : '${c['category']}';
    final num shown = _n(c[owner ? 'profit' : 'sales']);
    final dynamic margin = c['margin_percent'];
    final List<Map<String, dynamic>> items = _list(c['items']);
    final String caption = owner
        ? '${sw ? 'Mauzo' : 'Sales'} ${tsh(_n(c['sales']))}${margin == null ? '' : '  ·  $margin%'}  ·  ${items.length} ${sw ? (kind == 'services' ? 'huduma' : 'bidhaa') : (kind == 'services' ? (items.length == 1 ? 'service' : 'services') : (items.length == 1 ? 'item' : 'items'))}'
        : '${items.length} ${sw ? (kind == 'services' ? 'huduma' : 'bidhaa') : (kind == 'services' ? 'services' : 'items')}';

    // The tile paints on the nearest Material: the report sits in a coloured box, so it gets a clear one of its own.
    return Material(
      type: MaterialType.transparency,
      child: Theme(
      data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
      child: ExpansionTile(
        key: Key('cat_${kind}_$name'),
        tilePadding: EdgeInsets.zero,
        childrenPadding: const EdgeInsets.only(left: 10),
        iconColor: Colors.white70,
        collapsedIconColor: Colors.white54,
        title: Row(children: <Widget>[
          Expanded(child: Text(name, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700))),
          Text(tsh(shown), key: Key('cat_profit_${kind}_$name'), style: TextStyle(color: shown < 0 ? ThemeConstants.errorText : Colors.white, fontWeight: FontWeight.w800)),
        ]),
        subtitle: Text(caption, style: kMoneyCaption),
        children: <Widget>[
          for (final Map<String, dynamic> i in items) _line('${i['name']}  ×${i['qty']}', tsh(_n(i[owner ? 'profit' : 'sales'])), key: 'cat_item_${kind}_${name}_${i['name']}'),
        ],
      ),
      ),
    );
  }

  /// A section with the report's own padding.
  Widget _padded(final Widget child) => Padding(padding: const EdgeInsets.fromLTRB(14, 10, 14, 14), child: child);

  /// A section that carries its own padding (its pieces reach the sides).
  Widget _flush({required final Widget child}) => child;

  /// Two figures side by side with the glowing vertical line between them.
  Widget _pair(final Widget a, final Widget b) => IntrinsicHeight(
        child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: <Widget>[
          Expanded(child: a),
          const Padding(padding: EdgeInsets.symmetric(vertical: 8), child: SizedBox(width: SectionGlowVerticalDivider.lineWidth, child: SectionGlowVerticalDivider())),
          Expanded(child: b),
        ]),
      );

  /// "More": a raised button under a cut-short list.
  Widget _more(final String key, final String label, final VoidCallback onTap) => Padding(
        padding: const EdgeInsets.only(top: 10),
        child: InvActionButton(key: Key(key), label: label, icon: Icons.unfold_more_rounded, color: ThemeConstants.invAccent, onPressed: onTap),
      );

  static const int _sleepingShown = 6;
  static const int _debtorsShown = 10;

  /// Every sleeping product, on its own page.
  Future<void> _openSleeping() async {
    final bool sw = LocalizationService.instance.isSwahili;
    final Map<String, dynamic>? all = await _loadLists();
    if (all == null || !mounted) return;
    final List<Map<String, dynamic>> rows = _list(all['sleeping_stock']);
    await Navigator.of(context).push(MaterialPageRoute<void>(
      builder: (_) => ReportListScreen(
        title: sw ? 'Bidhaa zilizolala' : 'Sleeping stock',
        summary: sw ? 'Bidhaa ${rows.length} hazijauzwa kwa siku 30. Pesa zilizofungwa: ${tsh(_n(all['sleeping_stock_value']))}' : '${rows.length} products have not sold in 30 days. Money tied up: ${tsh(_n(all['sleeping_stock_value']))}',
        rows: <ReportListRow>[for (final Map<String, dynamic> p in rows) ReportListRow(label: '${p['name']}', sub: '×${p['quantity']}', value: tsh(_n(p['value'])))],
      ),
    ));
  }

  /// Everyone who owes, on their own page.
  Future<void> _openDebtors() async {
    final bool sw = LocalizationService.instance.isSwahili;
    final Map<String, dynamic>? all = await _loadLists();
    if (all == null || !mounted) return;
    final List<Map<String, dynamic>> rows = _list(all['debtors']);
    await Navigator.of(context).push(MaterialPageRoute<void>(
      builder: (_) => ReportListScreen(
        title: sw ? 'Wanaonidai' : 'Who owes me',
        summary: sw ? 'Wateja ${rows.length} wanadaiwa jumla ya ${tsh(_n(all['debtors_total']))}' : '${rows.length} customers owe ${tsh(_n(all['debtors_total']))} in all',
        rows: <ReportListRow>[for (final Map<String, dynamic> d in rows) ReportListRow(label: '${d['name']}', sub: '${sw ? 'siku' : 'days'} ${d['days']}', value: tsh(_n(d['owed'])), onTap: () => _openDebts(0))],
      ),
    ));
  }

  Future<Map<String, dynamic>?> _loadLists() async {
    try {
      return await _api.reportLists();
    } on Exception catch (e) {
      if (mounted) ThemeConstants.showErrorSnackBar(context, readableErrorMessage(e));

      return null;
    }
  }

  void _openDebts(final int tab) => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => DebtsScreen(api: widget.api, initialTab: tab)));

  Widget _section(final String t, {final String? key}) => Padding(padding: const EdgeInsets.fromLTRB(0, 0, 0, 8), child: Text(t, key: key == null ? null : Key(key), style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: Colors.white)));

  Widget _line(final String label, final String value, {final String? key, final bool bold = false, final VoidCallback? tap}) {
    final Widget row = Padding(
      key: key == null ? null : Key(key),
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: Row(children: <Widget>[
        Expanded(child: Text(label, style: TextStyle(color: Colors.white, fontWeight: bold ? FontWeight.w800 : null))),
        const SizedBox(width: 8),
        Text(value, style: TextStyle(color: Colors.white, fontWeight: bold ? FontWeight.w800 : FontWeight.w600)),
        if (tap != null) const Icon(Icons.chevron_right, size: 18, color: Colors.white38),
      ]),
    );

    return tap == null ? row : InkWell(onTap: tap, child: row);
  }

  Widget _spendRow(final String category, final num amount, final num total) {
    final LocalizationService loc = LocalizationService.instance;
    const List<String> known = <String>['rent', 'salaries', 'staff_allowance', 'transport', 'utilities', 'supplies', 'maintenance', 'marketing', 'other', 'licences', 'loan_repayment'];
    final String label = known.contains(category) ? loc.translate(category) : category;
    final double share = total <= 0 ? 0 : (amount / total).clamp(0.0, 1.0).toDouble();

    return Padding(
      key: Key('spend_$category'),
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: <Widget>[
        Row(children: <Widget>[Expanded(child: Text(label, style: const TextStyle(color: Colors.white))), Text(tsh(amount), style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600))]),
        const SizedBox(height: 4),
        ClipRRect(borderRadius: BorderRadius.circular(3), child: LinearProgressIndicator(value: share, minHeight: 4, backgroundColor: Colors.white12, valueColor: const AlwaysStoppedAnimation<Color>(ThemeConstants.warningAmber))),
      ]),
    );
  }

  /// The headline: better, the same or worse than the month before, big and coloured, with the numbers under it.
  Widget _headline(final bool sw, final String prevLabel) {
    final Map<String, dynamic> o = _m(_r['overall']);
    final String dir = '${o['direction']}';
    final num? pct = o['percent'] is num ? o['percent'] as num : null;
    // Without the owner's rights the month is compared by sales: profit is not shown.
    final bool owner = _r['owner_figures'] != false;
    final Map<String, dynamic> profit = _m(_m(_r['compare'])[owner ? 'net_profit' : 'sales']);
    final bool inProgress = _r['is_current'] == true;
    final bool like = _m(_r['previous'])['like_for_like'] == true;
    final String prev = prevLabel;
    final Color color = dir == 'up' ? ThemeConstants.successGreen : (dir == 'down' ? ThemeConstants.errorRed : Colors.blueGrey);
    final IconData icon = dir == 'up' ? Icons.trending_up_rounded : (dir == 'down' ? Icons.trending_down_rounded : Icons.trending_flat_rounded);
    final String pctText = pct == null ? '' : ' ${pct.abs().toStringAsFixed(pct.abs() >= 10 ? 0 : 1)}%';
    final String title = dir == 'up'
        ? (sw ? 'Umefanya vizuri kuliko $prev$pctText' : 'Better than $prev$pctText')
        : dir == 'down'
            ? (sw ? 'Uko chini ya $prev$pctText' : 'Below $prev$pctText')
            : (sw ? 'Umebaki pale pale na $prev' : 'The same as $prev');

    return Container(
      key: Key('headline_$dir'),
      color: color.withValues(alpha: 0.16),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Row(children: <Widget>[
          Icon(icon, size: 40, color: color),
          const SizedBox(width: 14),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: <Widget>[
              Text(title, key: const Key('headline_text'), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: Colors.white)),
              const SizedBox(height: 4),
              Text(
                '${owner ? (sw ? 'Faida' : 'Profit') : (sw ? 'Mauzo' : 'Sales')}: ${tsh(_n(profit['now']))} ${sw ? 'dhidi ya' : 'against'} ${tsh(_n(profit['before']))}${inProgress && like ? (sw ? ' (siku zilezile za $prev)' : ' (same days of $prev)') : ''}',
                style: kMoneyCaption,
              ),
              if (inProgress) Text(_dayMode ? (sw ? 'Siku bado inaendelea.' : 'The day is still in progress.') : (sw ? 'Mwezi bado unaendelea.' : 'The month is still in progress.'), style: kMoneyCaption),
            ]),
          ),
        ]),
      ),
    );
  }

  Widget _targetCard(final bool sw) {
    final Map<String, dynamic>? t = _r['target'] is Map ? _m(_r['target']) : null;
    final bool past = _m(_r).isNotEmpty && _r['is_current'] != true && _r['is_future'] != true;

    if (t == null) {
      if (past) return const SizedBox.shrink();

      return Material(
        type: MaterialType.transparency,
        child: ListTile(
          key: const Key('target_set'),
          leading: const Icon(Icons.flag_outlined, color: ThemeConstants.invAccent),
          title: Text(sw ? 'Weka lengo la faida' : 'Set a profit target', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700)),
          subtitle: Text(sw ? 'Uone kama uko mbele au nyuma ya lengo.' : 'See whether you are ahead or behind.', style: kMoneyCaption),
          trailing: const Icon(Icons.chevron_right, color: Colors.white38),
          onTap: _editTarget,
        ),
      );
    }
    final String status = '${t['status']}';
    final num progress = _n(t['progress_percent']);
    final double bar = (progress / 100).clamp(0.0, 1.0).toDouble();
    final num target = _n(t['profit_target']);
    final double marker = target <= 0 ? 0 : (_n(t['expected_by_today']) / target).clamp(0.0, 1.0).toDouble();
    final Color color = switch (status) {
      'reached' || 'on_track' => ThemeConstants.successGreen,
      'behind' || 'missed' => ThemeConstants.errorRed,
      _ => Colors.blueGrey,
    };
    final String label = switch (status) {
      'reached' => sw ? 'Lengo limefikiwa' : 'Target reached',
      'on_track' => sw ? 'Uko kwenye njia' : 'On track',
      'behind' => sw ? 'Uko nyuma ya lengo' : 'Behind target',
      'missed' => sw ? 'Lengo halikufikiwa' : 'Target missed',
      _ => sw ? 'Bado haijaanza' : 'Not started',
    };

    return Container(
      key: Key('target_$status'),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: <Widget>[
          Row(children: <Widget>[
            const Icon(Icons.flag_rounded, color: ThemeConstants.invAccent, size: 20),
            const SizedBox(width: 8),
            Text(sw ? 'Lengo la faida' : 'Profit target', style: const TextStyle(fontWeight: FontWeight.w800, color: Colors.white)),
            const Spacer(),
            Container(padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3), decoration: BoxDecoration(color: color.withValues(alpha: 0.2), borderRadius: BorderRadius.circular(12)), child: Text(label, key: const Key('target_status'), style: TextStyle(color: color, fontWeight: FontWeight.w800, fontSize: 12))),
            IconButton(key: const Key('target_edit'), visualDensity: VisualDensity.compact, icon: const Icon(Icons.edit_outlined, size: 18, color: Colors.white70), onPressed: _editTarget),
          ]),
          const SizedBox(height: 8),
          Text('${shortMoney(_n(t['profit']))} / ${shortMoney(target)}', key: const Key('target_numbers'), style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: Colors.white)),
          const SizedBox(height: 10),
          Stack(alignment: Alignment.centerLeft, children: <Widget>[
            ClipRRect(borderRadius: BorderRadius.circular(5), child: LinearProgressIndicator(value: bar, minHeight: 10, backgroundColor: Colors.white12, valueColor: AlwaysStoppedAnimation<Color>(color))),
            if (_r['is_current'] == true) FractionallySizedBox(widthFactor: marker == 0 ? 0.001 : marker, child: Align(alignment: Alignment.centerRight, child: Container(width: 3, height: 16, color: Colors.white))),
          ]),
          const SizedBox(height: 8),
          Text(
            status == 'reached'
                ? (sw ? 'Umevuka lengo kwa ${tsh(_n(t['over_by']))}.' : 'You are over the target by ${tsh(_n(t['over_by']))}.')
                : status == 'missed'
                    ? (sw ? 'Ulikosa ${tsh(_n(t['left']))}.' : 'You were short by ${tsh(_n(t['left']))}.')
                    : '${sw ? 'Bado' : 'To go'}: ${tsh(_n(t['left']))}${_n(t['days_left']) > 0 ? '  ·  ${sw ? 'siku' : 'days'} ${_n(t['days_left'])}' : ''}${_r['is_current'] == true ? '  ·  ${sw ? 'Ungekuwa na' : 'By today you should have'} ${tsh(_n(t['expected_by_today']))}' : ''}',
            key: const Key('target_detail'),
            style: kMoneyCaption,
          ),
        ]),
      ),
    );
  }

  /// One money figure: its number, and a small chip saying how it moved against the month before (green is good news).
  Widget _figure(final String key, final String label, final num value, final Map<String, dynamic>? cmp, {final bool big = false, final String? note}) {
    final bool hasChip = cmp != null && cmp['direction'] != null;
    final bool good = cmp?['good'] == true;
    final String dir = '${cmp?['direction']}';
    final num? pct = cmp?['percent'] is num ? cmp!['percent'] as num : null;

    return Container(
      key: Key(key),
      color: big ? ThemeConstants.invAccent.withValues(alpha: 0.16) : null,
      child: Padding(
        padding: EdgeInsets.all(big ? 16 : 12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: <Widget>[
          Text(label, style: kMoneyCaption),
          const SizedBox(height: 4),
          FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: Text(tsh(value), style: TextStyle(fontSize: big ? 24 : 16, fontWeight: FontWeight.w800, color: value < 0 ? ThemeConstants.errorText : Colors.white))),
          if (note != null) Text('${LocalizationService.instance.isSwahili ? 'Kiwango' : 'Margin'} $note', style: kMoneyCaption),
          if (hasChip && dir != 'same') ...<Widget>[
            const SizedBox(height: 6),
            Row(mainAxisSize: MainAxisSize.min, children: <Widget>[
              Icon(dir == 'up' ? Icons.arrow_upward_rounded : Icons.arrow_downward_rounded, size: 14, color: good ? ThemeConstants.successGreen : ThemeConstants.errorText),
              const SizedBox(width: 2),
              Text(pct == null ? (LocalizationService.instance.isSwahili ? 'mpya' : 'new') : '${pct.abs().toStringAsFixed(pct.abs() >= 10 ? 0 : 1)}%', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: good ? ThemeConstants.successGreen : ThemeConstants.errorText)),
            ]),
          ],
        ]),
      ),
    );
  }

  Widget _capitalChange(final bool sw) {
    final Map<String, dynamic> c = _m(_r['capital_change']);
    final bool up = c['direction'] == 'up';
    final bool same = c['direction'] == 'same';
    final Color color = same ? Colors.white54 : (up ? ThemeConstants.successGreen : ThemeConstants.errorRed);

    return Padding(
      padding: const EdgeInsets.only(top: 4),
      child: Row(children: <Widget>[
        Icon(same ? Icons.trending_flat : (up ? Icons.trending_up : Icons.trending_down), size: 18, color: color),
        const SizedBox(width: 6),
        Expanded(
          child: Text(
            same
                ? (sw ? 'Mtaji haujabadilika tangu mwezi uliopita' : 'Capital is unchanged since last month')
                : '${up ? (sw ? 'Mtaji umeongezeka' : 'Capital grew') : (sw ? 'Mtaji umepungua' : 'Capital fell')} ${tsh(_n(c['change']).abs())}${c['percent'] is num ? ' (${(c['percent'] as num).abs().toStringAsFixed(1)}%)' : ''} ${sw ? 'tangu mwezi uliopita' : 'since last month'}',
            key: const Key('capital_change'),
            style: TextStyle(color: color, fontSize: 12, fontWeight: FontWeight.w700),
          ),
        ),
      ]),
    );
  }

  /// Where to improve: the title with where the advice came from and the button for a fresh one.
  Widget _adviceHeader(final bool sw) {
    final bool ai = _advice?['source'] == 'ai';
    final int left = _n(_advice?['refreshes_left']).toInt();
    final String? why = _advice == null || ai || _advice!['ai_available'] != true ? null : _aiReason('${_advice!['ai_error'] ?? ''}', sw);

    return _padded(
      Column(crossAxisAlignment: CrossAxisAlignment.start, children: <Widget>[
        Row(children: <Widget>[
          const Icon(Icons.auto_awesome, color: ThemeConstants.invAccent, size: 18),
          const SizedBox(width: 6),
          Expanded(child: Text(sw ? 'Wapi uboreshe' : 'Where to improve', style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: Colors.white))),
          if (_advice != null)
            Container(padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2), decoration: BoxDecoration(color: (ai ? ThemeConstants.invAccent : Colors.white24).withValues(alpha: 0.25), borderRadius: BorderRadius.circular(10)), child: Text(ai ? 'AI' : (sw ? 'Mahesabu' : 'Rules'), key: const Key('advice_source'), style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: Colors.white))),
          IconButton(key: const Key('advice_refresh'), visualDensity: VisualDensity.compact, tooltip: sw ? 'Ushauri mpya' : 'Fresh advice', icon: const Icon(Icons.refresh, size: 20, color: Colors.white70), onPressed: _adviceLoading || left <= 0 && _advice != null ? null : () => _loadAdvice(refresh: true)),
        ]),
        if (_adviceLoading) const Padding(padding: EdgeInsets.all(12), child: Center(child: CircularProgressIndicator())),
        if (_adviceError != null && !_adviceLoading) Padding(padding: const EdgeInsets.only(top: 6), child: Text(_adviceError!, style: const TextStyle(color: ThemeConstants.errorText))),
        // Said plainly: the AI is switched on but did not answer this time, so these five come from the app's own calculation.
        if (!_adviceLoading && _advice != null && !ai && _advice!['ai_available'] == true)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Text(
              sw ? 'AI haikuweza kujibu sasa, kwa hiyo ushauri huu umetokana na hesabu za mfumo.${why == null ? '' : ' ($why)'}' : 'The AI could not answer just now, so this advice comes from the app\'s own calculations.${why == null ? '' : ' ($why)'}',
              key: const Key('advice_ai_down'),
              style: kMoneyCaption,
            ),
          ),
      ]),
    );
  }

  /// A short, plain reason for the AI not answering, from the server's note ('' when none).
  String? _aiReason(final String error, final bool sw) {
    if (error.isEmpty) return null;
    if (error.contains('429')) return sw ? 'kikomo cha matumizi ya AI kimeisha' : 'the AI\'s usage limit is used up';
    if (error.contains('401') || error.contains('403')) return sw ? 'ufunguo wa AI si sahihi' : 'the AI key was refused';
    if (error.contains('404')) return sw ? 'modeli ya AI haipatikani' : 'the AI model is not available';
    if (error.contains('slow')) return sw ? 'AI ilichelewa' : 'the AI was too slow';
    if (error.contains('connection')) return sw ? 'hakuna mtandao kwa AI' : 'no connection to the AI';
    if (error.contains('empty') || error.contains('checked')) return sw ? 'jibu la AI halikuwa sahihi' : 'the AI\'s answer could not be used';
    if (RegExp(r'\b5\d\d\b').hasMatch(error)) return sw ? 'huduma ya AI imezidiwa' : 'the AI service is busy';

    return null;
  }

  /// Each piece of advice is a section of its own, divided from the next by the glowing line; at most five.
  List<Widget> _adviceSections(final bool sw) {
    if (_adviceLoading) return const <Widget>[];
    final List<Map<String, dynamic>> items = _list(_advice?['items']).take(5).toList();

    return <Widget>[for (int i = 0; i < items.length; i++) _adviceItem(items[i], i)];
  }

  Widget _adviceItem(final Map<String, dynamic> a, final int i) {
    final String level = '${a['level']}';
    final Color color = level == 'warning' ? ThemeConstants.warningAmber : (level == 'good' ? ThemeConstants.successGreen : ThemeConstants.invAccent);
    final IconData icon = level == 'warning' ? Icons.warning_amber_rounded : (level == 'good' ? Icons.check_circle_outline : Icons.lightbulb_outline);

    return Container(
      key: Key('advice_$i'),
      decoration: BoxDecoration(border: Border(left: BorderSide(color: color, width: 4))),
      padding: const EdgeInsets.fromLTRB(12, 12, 14, 12),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: <Widget>[
        Icon(icon, color: color, size: 22),
        const SizedBox(width: 10),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: <Widget>[
            Text('${a['title']}', style: const TextStyle(fontWeight: FontWeight.w800, color: Colors.white)),
            const SizedBox(height: 3),
            Text('${a['detail']}', style: kMoneyCaption.copyWith(color: Colors.white70)),
          ]),
        ),
      ]),
    );
  }
}

/// Asks for the month's profit target. Owns its text box, so the box lives exactly as long as the dialog (closing animation included).
class _TargetDialog extends StatefulWidget {
  const _TargetDialog({required this.month, this.current});

  final String month;
  final int? current;

  @override
  State<_TargetDialog> createState() => _TargetDialogState();
}

class _TargetDialogState extends State<_TargetDialog> {
  late final TextEditingController _c = TextEditingController(text: widget.current == null ? '' : widget.current.toString());

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final bool sw = LocalizationService.instance.isSwahili;

    return AlertDialog(
      title: Text('${sw ? 'Lengo la faida' : 'Profit target'}: ${monthName(widget.month, sw: sw)}'),
      content: TextField(
        key: const Key('target_amount'),
        controller: _c,
        autofocus: true,
        keyboardType: TextInputType.number,
        style: salonInputStyle,
        decoration: salonInput(labelText: sw ? 'Faida unayotaka (TSh)' : 'Profit you want (TSh)', hintText: sw ? '0 = ondoa lengo' : '0 clears the target'),
      ),
      actions: <Widget>[
        TextButton(onPressed: () => Navigator.pop(context), child: Text(sw ? 'Ghairi' : 'Cancel')),
        FilledButton(key: const Key('target_save'), onPressed: () => Navigator.pop(context, double.tryParse(_c.text.replaceAll(',', '').trim()) ?? -1), child: Text(sw ? 'Hifadhi' : 'Save')),
      ],
    );
  }
}

/// A plain month calendar: the year with back and forward, and its twelve months to tap (none after [last]).
class _MonthPicker extends StatefulWidget {
  const _MonthPicker({required this.month, required this.last, required this.sw});

  final String month;
  final String last;
  final bool sw;

  @override
  State<_MonthPicker> createState() => _MonthPickerState();
}

class _MonthPickerState extends State<_MonthPicker> {
  late int _year = int.parse(widget.month.split('-').first);

  @override
  Widget build(BuildContext context) {
    final int lastYear = int.parse(widget.last.split('-').first);

    return AlertDialog(
      backgroundColor: ThemeConstants.primaryBlue,
      title: Text(widget.sw ? 'Chagua mwezi' : 'Choose a month', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800)),
      content: SizedBox(
        width: 320,
        child: Column(mainAxisSize: MainAxisSize.min, children: <Widget>[
          Row(children: <Widget>[
            IconButton(key: const Key('picker_year_prev'), icon: const Icon(Icons.chevron_left, color: Colors.white), onPressed: () => setState(() => _year--)),
            Expanded(child: Text('$_year', textAlign: TextAlign.center, style: const TextStyle(color: Colors.white, fontSize: 18, fontWeight: FontWeight.w900))),
            IconButton(key: const Key('picker_year_next'), icon: const Icon(Icons.chevron_right, color: Colors.white), onPressed: _year >= lastYear ? null : () => setState(() => _year++)),
          ]),
          const SizedBox(height: 8),
          GridView.count(
            crossAxisCount: 3,
            shrinkWrap: true,
            mainAxisSpacing: 8,
            crossAxisSpacing: 8,
            childAspectRatio: 2.2,
            physics: const NeverScrollableScrollPhysics(),
            children: <Widget>[
              for (int m = 1; m <= 12; m++)
                Builder(builder: (BuildContext c) {
                  final String key = '$_year-${m.toString().padLeft(2, '0')}';
                  final bool on = key == widget.month;
                  final bool allowed = key.compareTo(widget.last) <= 0;
                  return OutlinedButton(
                    key: Key('picker_month_$key'),
                    style: OutlinedButton.styleFrom(
                      padding: EdgeInsets.zero,
                      backgroundColor: on ? ThemeConstants.invAccent : Colors.transparent,
                      foregroundColor: on ? const Color(0xFF04202A) : Colors.white,
                      side: BorderSide(color: on ? ThemeConstants.invAccent : Colors.white24),
                    ),
                    onPressed: allowed ? () => Navigator.pop(context, key) : null,
                    child: Text((widget.sw ? _monthsSw : _monthsEn)[m - 1].substring(0, 3), style: const TextStyle(fontWeight: FontWeight.w800)),
                  );
                }),
            ],
          ),
        ]),
      ),
      actions: <Widget>[TextButton(onPressed: () => Navigator.pop(context), child: Text(widget.sw ? 'Ghairi' : 'Cancel'))],
    );
  }
}

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:provider/provider.dart';

import '../../../../constants/theme_constants.dart';
import '../../../../providers/auth_provider.dart';
import '../../../../services/localization_service.dart';
import '../../../../utils/server_message.dart';
import '../../models/late_in_out.dart';
import '../../providers/inventory_provider.dart';
import '../../services/salon_api.dart';
import '../money/report_grid_table.dart';
import '../widgets/inventory_widgets.dart';
import 'salon_period.dart';
import 'salon_text.dart';

/// Late in/out: the salon's Late in/out services (kept out of the business at the till) per staff member, and what is paid to them out of
/// it. Never an expense of the business. Paying, taking a payment back and cancelling a line are for the business admin and the accountant.
class LateInOutScreen extends StatefulWidget {
  const LateInOutScreen({super.key, this.api, this.today, this.mayPay});

  /// The server calls (a fake in tests).
  final SalonApi? api;

  /// What day it is (a fixed day in tests).
  final DateTime? today;

  /// Whether this person may pay (the settings right); read from the signed-in person when null.
  final bool? mayPay;

  @override
  State<LateInOutScreen> createState() => _LateInOutScreenState();
}

class _LateInOutScreenState extends State<LateInOutScreen> {
  late final SalonApi _api = widget.api ?? SalonApi();

  SalonPeriod _period = SalonPeriod.thisMonth;
  DateTimeRange? _custom;
  LateReport? _report;
  String? _error;
  bool _loading = true;

  DateTime get _today {
    final DateTime now = widget.today ?? DateTime.now();
    return DateTime(now.year, now.month, now.day);
  }

  (DateTime, DateTime) get _range => salonRange(_period, _today, custom: _custom);

  bool get _mayPay {
    if (widget.mayPay != null) return widget.mayPay!;
    try {
      final p = context.read<AuthProvider>().permissions;
      return p.has('inv_manage_settings') || p.has('inv_view_cash');
    } on Object {
      return false;
    }
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  void _apply(final SalonPeriodChoice c) {
    setState(() {
      _period = c.period;
      _custom = c.custom;
    });
    _load();
  }

  Future<void> _load() async {
    final (DateTime from, DateTime to) = _range;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final LateReport r = await _api.late(from: from, to: to);
      if (!mounted || _range != (from, to)) return;
      setState(() {
        _report = r;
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

  Future<void> _view(final LateStaff s) async {
    final (DateTime from, DateTime to) = _range;
    final bool? changed = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (BuildContext sheet) => _StaffSheet(api: _api, staff: s, from: from, to: to, mayPay: _mayPay, onPay: () => _pay(s)),
    );
    if (changed == true && mounted) _load();
  }

  Future<void> _pay(final LateStaff s) async {
    final bool? saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (BuildContext sheet) => _PaySheet(api: _api, staff: s, today: _today, pool: _report?.balance ?? 0),
    );
    if (saved == true && mounted) _load();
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
    final LateReport? r = _report;
    if (_loading && r == null) {
      return <Widget>[Padding(padding: EdgeInsets.only(top: 60.h), child: const Center(child: CircularProgressIndicator(color: Colors.white70)))];
    }
    if (_error != null && r == null) {
      return <Widget>[
        InvEmptyState(icon: Icons.error_outline, message: _error!),
        Center(child: TextButton(key: const ValueKey<String>('late_retry'), onPressed: _load, child: Text(sw ? 'Jaribu tena' : 'Try again', style: const TextStyle(color: Colors.white)))),
      ];
    }
    final LateReport d = r!;

    return <Widget>[
      Row(children: <Widget>[
        Expanded(child: InvStatTile(key: const ValueKey<String>('late_collected'), label: sw ? 'Zilizokusanywa' : 'Collected', value: tsh(d.collected), icon: Icons.savings_outlined)),
        SizedBox(width: 8.w),
        Expanded(child: InvStatTile(label: sw ? 'Wamelipwa' : 'Paid to staff', value: tsh(d.paid), icon: Icons.payments_outlined, accent: ThemeConstants.successGreen)),
        SizedBox(width: 8.w),
        Expanded(
          child: InvStatTile(
            key: const ValueKey<String>('late_balance'),
            label: sw ? 'Salio la akaunti' : 'Account balance',
            value: tsh(d.balance),
            icon: Icons.account_balance_wallet_outlined,
            accent: d.balance > 0 ? ThemeConstants.warningAmber : ThemeConstants.successGreen,
          ),
        ),
      ]),
      SizedBox(height: 8.h),
      if (d.tiles.isEmpty)
        Text(
          sw ? 'Hakuna huduma iliyowekwa Late in/out bado (iwashe kwenye fomu ya huduma).' : 'No service is marked Late in/out yet (switch it on in the service form).',
          style: ThemeConstants.captionStyle,
        )
      else
        Wrap(
          spacing: 8.w,
          runSpacing: 8.h,
          children: <Widget>[
            for (final LateService s in d.tiles)
              SizedBox(
                width: (MediaQuery.of(context).size.width - 24.w - 8.w) / 2,
                child: InvStatTile(label: '${s.name} · ${s.count}', value: tsh(s.amount), icon: Icons.content_cut_rounded, accent: const Color(0xFFC084FC)),
              ),
          ],
        ),
      SizedBox(height: 14.h),
      Text(sw ? 'Wafanyakazi' : 'Staff', style: ThemeConstants.bodyStyle.copyWith(fontWeight: FontWeight.w900)),
      SizedBox(height: 6.h),
      ReportGridTable(
        actions: true,
        columns: <ReportGridColumn>[
          ReportGridColumn(sw ? 'Jina' : 'Name'),
          ReportGridColumn(sw ? 'Alizoingiza' : 'Brought in', number: true),
          ReportGridColumn(sw ? 'Amelipwa' : 'Paid', number: true),
        ],
        rows: <ReportGridRow>[
          for (final LateStaff s in d.staff)
            ReportGridRow(
              key: 'late_staff_${s.staffId}',
              cells: <String>[s.name, formatAmount(s.earned), formatAmount(s.paid)],
              sub: '${sw ? 'Huduma' : 'Services'} ${s.services}',
              action: PopupMenuButton<String>(
                key: ValueKey<String>('late_menu_${s.staffId}'),
                icon: const Icon(Icons.more_vert, color: Colors.white70),
                color: ThemeConstants.bgMid,
                onSelected: (final String v) => v == 'pay' ? _pay(s) : _view(s),
                itemBuilder: (BuildContext _) => <PopupMenuEntry<String>>[
                  PopupMenuItem<String>(value: 'view', child: Text(sw ? 'Angalia' : 'View', style: const TextStyle(color: Colors.white))),
                  if (_mayPay)
                    PopupMenuItem<String>(
                      key: ValueKey<String>('late_pay_${s.staffId}'),
                      value: 'pay',
                      enabled: d.balance > 0,
                      child: Text(sw ? 'Lipa' : 'Pay', style: TextStyle(color: d.balance > 0 ? ThemeConstants.successGreen : Colors.white38, fontWeight: FontWeight.w800)),
                    ),
                ],
              ),
            ),
        ],
        total: <String>[sw ? 'Jumla' : 'Total', formatAmount(d.collected), formatAmount(d.paid)],
      ),
      if (d.staff.isEmpty) Padding(padding: EdgeInsets.only(top: 8.h), child: Text(sw ? 'Hakuna wafanyakazi bado.' : 'No staff yet.', style: ThemeConstants.captionStyle)),
    ];
  }
}

/// One staff member: the Late in/out services they did in the period and what they were paid.
class _StaffSheet extends StatefulWidget {
  const _StaffSheet({required this.api, required this.staff, required this.from, required this.to, required this.mayPay, required this.onPay});

  final SalonApi api;
  final LateStaff staff;
  final DateTime from;
  final DateTime to;
  final bool mayPay;
  final VoidCallback onPay;

  @override
  State<_StaffSheet> createState() => _StaffSheetState();
}

class _StaffSheetState extends State<_StaffSheet> {
  LateStaffPage? _page;
  String? _error;
  bool _changed = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    try {
      final LateStaffPage p = await widget.api.lateStaff(widget.staff.staffId, from: widget.from, to: widget.to);
      if (mounted) setState(() => _page = p);
    } on Exception catch (e) {
      if (mounted) setState(() => _error = readableErrorMessage(e));
    }
  }

  Future<bool> _sure(final String title, final String body, final String yes) async {
    final bool sw = context.read<LocalizationService>().isSwahili;
    final bool? ok = await showDialog<bool>(
      context: context,
      builder: (BuildContext d) => AlertDialog(
        title: Text(title),
        content: Text(body),
        actions: <Widget>[
          TextButton(key: const ValueKey<String>('late_no'), onPressed: () => Navigator.pop(d, false), child: Text(sw ? 'Hapana' : 'No')),
          TextButton(key: const ValueKey<String>('late_yes'), onPressed: () => Navigator.pop(d, true), child: Text(yes)),
        ],
      ),
    );
    return ok == true;
  }

  Future<void> _removePayment(final LatePayment p) async {
    final bool sw = context.read<LocalizationService>().isSwahili;
    if (!await _sure(sw ? 'Futa malipo haya?' : 'Delete this payment?', tsh(p.amount), sw ? 'Futa' : 'Delete')) return;
    try {
      await widget.api.deleteLatePayment(p.id);
      _changed = true;
      await _load();
    } on Exception catch (e) {
      if (mounted) setState(() => _error = readableErrorMessage(e));
    }
  }

  Future<void> _cancelEntry(final LateEntry e) async {
    final bool sw = context.read<LocalizationService>().isSwahili;
    final TextEditingController why = TextEditingController();
    final String? reason = await showDialog<String>(
      context: context,
      builder: (BuildContext d) => AlertDialog(
        title: Text(sw ? 'Futa ${e.service}?' : 'Cancel ${e.service}?'),
        content: TextField(key: const ValueKey<String>('late_reason'), controller: why, decoration: InputDecoration(labelText: sw ? 'Sababu' : 'Reason')),
        actions: <Widget>[
          TextButton(onPressed: () => Navigator.pop(d), child: Text(sw ? 'Hapana' : 'No')),
          TextButton(key: const ValueKey<String>('late_reason_yes'), onPressed: () => Navigator.pop(d, why.text.trim()), child: Text(sw ? 'Futa' : 'Cancel it')),
        ],
      ),
    );
    why.dispose();
    if (reason == null || reason.length < 3) return;
    try {
      await widget.api.cancelLateEntry(e.id, reason);
      _changed = true;
      await _load();
    } on Exception catch (err) {
      if (mounted) setState(() => _error = readableErrorMessage(err));
    }
  }

  @override
  Widget build(BuildContext context) {
    final bool sw = context.watch<LocalizationService>().isSwahili;
    final LateStaffPage? p = _page;

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (final bool didPop, final Object? _) {
        if (!didPop) Navigator.pop(context, _changed);
      },
      child: InvSheetShell(
        title: widget.staff.name,
        children: <Widget>[
          if (p == null)
            Padding(
              padding: EdgeInsets.symmetric(vertical: 24.h),
              child: Center(child: _error == null ? const CircularProgressIndicator(color: Colors.white70) : Text(_error!, style: ThemeConstants.captionStyle)),
            )
          else ...<Widget>[
            Row(children: <Widget>[
              Expanded(child: InvStatTile(label: sw ? 'Alizoingiza' : 'Brought in', value: tsh(p.earned), icon: Icons.savings_outlined)),
              SizedBox(width: 8.w),
              Expanded(child: InvStatTile(label: sw ? 'Amelipwa' : 'Paid', value: tsh(p.paid), icon: Icons.payments_outlined, accent: ThemeConstants.successGreen)),
              SizedBox(width: 8.w),
              Expanded(child: InvStatTile(key: const ValueKey<String>('late_one_balance'), label: sw ? 'Salio la akaunti' : 'Account balance', value: tsh(p.pool), icon: Icons.account_balance_wallet_outlined, accent: ThemeConstants.warningAmber)),
            ]),
            SizedBox(height: 10.h),
            Text(sw ? 'Huduma' : 'Services', style: ThemeConstants.bodyStyle.copyWith(fontWeight: FontWeight.w900)),
            SizedBox(height: 6.h),
            ReportGridTable(
              actions: widget.mayPay,
              columns: <ReportGridColumn>[ReportGridColumn(sw ? 'Huduma' : 'Service'), ReportGridColumn(sw ? 'Kiasi' : 'Amount', number: true, width: 90)],
              rows: <ReportGridRow>[
                for (final LateEntry e in p.entries)
                  ReportGridRow(
                    key: 'late_entry_${e.id}',
                    cells: <String>['${e.service}${e.quantity > 1 ? ' × ${e.quantity}' : ''}', formatAmount(e.amount)],
                    sub: '${e.at.length >= 16 ? '${e.at.substring(8, 10)}/${e.at.substring(5, 7)} ${e.at.substring(11, 16)}' : e.at}${e.client.isEmpty ? '' : ' • ${e.client}'}',
                    action: widget.mayPay
                        ? IconButton(key: ValueKey<String>('late_cancel_${e.id}'), onPressed: () => _cancelEntry(e), icon: const Icon(Icons.close_rounded, color: Colors.white54, size: 18))
                        : null,
                  ),
              ],
            ),
            if (p.entries.isEmpty) Padding(padding: EdgeInsets.only(top: 6.h), child: Text(sw ? 'Hakuna katika kipindi hiki.' : 'None in this period.', style: ThemeConstants.captionStyle)),
            SizedBox(height: 12.h),
            Text(sw ? 'Malipo' : 'Payments', style: ThemeConstants.bodyStyle.copyWith(fontWeight: FontWeight.w900)),
            SizedBox(height: 6.h),
            ReportGridTable(
              actions: widget.mayPay,
              columns: <ReportGridColumn>[ReportGridColumn(sw ? 'Tarehe' : 'Date'), ReportGridColumn(sw ? 'Kiasi' : 'Amount', number: true, width: 90)],
              rows: <ReportGridRow>[
                for (final LatePayment x in p.payments)
                  ReportGridRow(
                    key: 'late_payment_${x.id}',
                    cells: <String>[x.paidOn.length >= 10 ? dayLabel(DateTime.parse(x.paidOn.substring(0, 10))) : x.paidOn, formatAmount(x.amount)],
                    sub: '${channelLabel(sw: sw, channel: x.method)}${x.reference.isEmpty ? '' : ' • ${x.reference}'}${x.note.isEmpty ? '' : ' • ${x.note}'}',
                    action: widget.mayPay
                        ? IconButton(key: ValueKey<String>('late_remove_${x.id}'), onPressed: () => _removePayment(x), icon: const Icon(Icons.delete_outline, color: Colors.white54, size: 18))
                        : null,
                  ),
              ],
            ),
            if (p.payments.isEmpty) Padding(padding: EdgeInsets.only(top: 6.h), child: Text(sw ? 'Hajalipwa katika kipindi hiki.' : 'Not paid in this period.', style: ThemeConstants.captionStyle)),
            if (widget.mayPay && p.pool > 0) ...<Widget>[
              SizedBox(height: 14.h),
              InvPrimaryButton(
                key: const ValueKey<String>('late_sheet_pay'),
                busy: false,
                label: sw ? 'Lipa' : 'Pay',
                onPressed: () {
                  Navigator.pop(context, _changed);
                  widget.onPay();
                },
              ),
            ],
          ],
        ],
      ),
    );
  }
}

/// Pay a staff member (anyone, whoever brought the money in) out of the Late in/out account.
class _PaySheet extends StatefulWidget {
  const _PaySheet({required this.api, required this.staff, required this.today, required this.pool});

  final SalonApi api;
  final LateStaff staff;
  final DateTime today;
  final double pool;

  @override
  State<_PaySheet> createState() => _PaySheetState();
}

class _PaySheetState extends State<_PaySheet> {
  final TextEditingController _amount = TextEditingController();
  final TextEditingController _ref = TextEditingController();
  final TextEditingController _note = TextEditingController();
  String _method = 'cash';
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
  }

  @override
  void dispose() {
    _amount.dispose();
    _ref.dispose();
    _note.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final bool sw = context.read<LocalizationService>().isSwahili;
    final double amount = parseAmount(_amount.text);
    String? problem;
    if (amount <= 0) {
      problem = sw ? 'Andika kiasi.' : 'Write the amount.';
    } else if (amount > widget.pool + 0.01) {
      problem = sw ? 'Inazidi kilichopo kwenye akaunti ya Late in/out (${tsh(widget.pool)}).' : 'More than the Late in/out account holds (${tsh(widget.pool)}).';
    } else if (_method != 'cash' && _ref.text.trim().isEmpty) {
      problem = sw ? 'Weka namba ya muamala (si taslimu).' : 'Give the transaction reference (not cash).';
    }
    if (problem != null) {
      setState(() => _error = problem);
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await widget.api.payLate(staffId: widget.staff.staffId, amount: amount, paidOn: widget.today, method: _method, reference: _ref.text, note: _note.text);
      if (!mounted) return;
      Navigator.pop(context, true);
    } on Exception catch (e) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = readableErrorMessage(e);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final bool sw = context.watch<LocalizationService>().isSwahili;

    return InvSheetShell(
      title: sw ? 'Lipa ${widget.staff.name}' : 'Pay ${widget.staff.name}',
      children: <Widget>[
        Text(
          sw ? 'Akaunti ya Late in/out ina ${tsh(widget.pool)}. Mhudumu yeyote anaweza kulipwa kutoka humo.' : 'The Late in/out account holds ${tsh(widget.pool)}. Any staff member can be paid out of it.',
          style: ThemeConstants.captionStyle,
        ),
        SizedBox(height: 10.h),
        InvTextField(key: const ValueKey<String>('late_amount'), controller: _amount, label: sw ? 'Kiasi (TZS)' : 'Amount (TZS)', keyboardType: TextInputType.number, inputFormatters: <TextInputFormatter>[ThousandsFormatter()]),
        SizedBox(height: 10.h),
        Text(sw ? 'Imelipwa kwa' : 'Paid by', style: ThemeConstants.captionStyle),
        SizedBox(height: 4.h),
        Wrap(
          spacing: 8.w,
          runSpacing: 4.h,
          children: <Widget>[
            for (final String c in InventoryProvider.paymentChannels)
              ChoiceChip(key: ValueKey<String>('late_method_$c'), label: Text(channelLabel(sw: sw, channel: c)), selected: _method == c, onSelected: (_) => setState(() => _method = c)),
          ],
        ),
        if (_method != 'cash') ...<Widget>[
          SizedBox(height: 10.h),
          InvTextField(key: const ValueKey<String>('late_ref'), controller: _ref, label: sw ? 'Namba ya muamala' : 'Transaction reference'),
        ],
        SizedBox(height: 10.h),
        InvTextField(key: const ValueKey<String>('late_note'), controller: _note, label: sw ? 'Maelezo' : 'Note', isOptional: true),
        Padding(
          padding: EdgeInsets.only(top: 6.h),
          child: Text(sw ? 'Inalipwa kutoka pesa za Late in/out: si matumizi ya biashara.' : 'Paid out of the Late in/out money: never an expense of the business.', style: ThemeConstants.captionStyle),
        ),
        if (_error != null)
          Padding(padding: EdgeInsets.only(top: 10.h), child: Text(_error!, key: const ValueKey<String>('late_error'), style: ThemeConstants.captionStyle.copyWith(color: ThemeConstants.errorText, fontSize: 12.sp))),
        SizedBox(height: 14.h),
        InvPrimaryButton(key: const ValueKey<String>('late_save'), busy: _saving, label: sw ? 'Hifadhi malipo' : 'Save payment', onPressed: _save),
      ],
    );
  }
}

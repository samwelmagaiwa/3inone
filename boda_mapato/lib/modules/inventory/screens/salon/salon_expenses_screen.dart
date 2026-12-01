import 'dart:async';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:image_picker/image_picker.dart';
import 'package:provider/provider.dart';

import '../../../../constants/theme_constants.dart';
import '../../../../providers/auth_provider.dart';
import '../../../../services/localization_service.dart';
import '../../../../utils/server_message.dart';
import '../../models/salon_models.dart';
import '../../providers/inventory_provider.dart';
import '../../services/salon_api.dart';
import '../widgets/inventory_widgets.dart';
import 'salon_text.dart';
import '../widgets/glow_list_card.dart';
import 'salon_period.dart';

/// What the salon spends: rent, salaries, products, electricity and water, transport, repairs, marketing, licences. Each
/// expense says who supplied, how it was paid and carries a photo of the receipt. What the owner or a manager records
/// counts at once; what anyone else records waits for their approval. Only approved spending is a cost in the profit.
class SalonExpensesScreen extends StatefulWidget {
  const SalonExpensesScreen({super.key, this.api, this.today, this.pickReceipt});

  /// The server calls (a fake in tests).
  final SalonApi? api;

  /// What "today" is (a test fixes it); the real clock otherwise.
  final DateTime? today;

  /// Pick a receipt photo: its bytes and file name, or null when none was chosen (a test gives its own; the phone's
  /// gallery otherwise).
  final Future<(Uint8List, String)?> Function()? pickReceipt;

  @override
  State<SalonExpensesScreen> createState() => _SalonExpensesScreenState();
}

class _SalonExpensesScreenState extends State<SalonExpensesScreen> {
  late final SalonApi _api = widget.api ?? SalonApi();

  SalonPeriod _range = SalonPeriod.thisMonth;
  List<SalonExpense> _items = <SalonExpense>[];
  /// The salon's units, to name each expense's and to choose one in the form (null until read).
  List<SalonDepartment>? _units;
  String? _error;
  bool _loading = true;
  bool _busy = false;

  DateTime get _today {
    final DateTime d = widget.today ?? DateTime.now();
    return DateTime(d.year, d.month, d.day);
  }

  (DateTime, DateTime) get _dates => salonRange(_range, _today, custom: _custom);

  /// The two days the person picked (for the "Pick dates" chip).
  DateTimeRange? _custom;

  /// What was chosen on the sheet: one of the usual periods, or the exact days picked there.
  void _apply(final SalonPeriodChoice c) {
    if (c.period == _range && c.period != SalonPeriod.custom) return;
    setState(() {
      _range = c.period;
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
    final SalonPeriod asked = _range;
    final (DateTime from, DateTime to) = _dates;
    setState(() {
      _loading = true;
      _error = null;
    });
    if (_units == null) unawaited(_loadUnits());
    try {
      final List<SalonExpense> rows = await _api.expenses(from, to);
      if (!mounted || asked != _range) return;
      setState(() {
        _items = rows;
        _loading = false;
      });
    } on Exception catch (e) {
      if (!mounted || asked != _range) return;
      setState(() {
        _error = readableErrorMessage(e);
        _loading = false;
      });
    }
  }

  Future<void> _loadUnits() async {
    try {
      final List<SalonDepartment> units = await _api.departments();
      if (mounted) setState(() => _units = units);
    } on Exception {
      // the form reads them again when it opens
    }
  }

  String _unitName(final SalonExpense e, final bool sw) {
    final List<SalonDepartment> units = _units ?? const <SalonDepartment>[];
    final SalonDepartment? d = e.departmentId == null ? null : units.where((SalonDepartment u) => u.id == e.departmentId).firstOrNull;
    return d == null ? salonDepartmentLabel(sw: sw) : d.label(sw: sw);
  }

  Future<void> _openForm({final SalonExpense? expense}) async {
    final bool? saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (BuildContext sheet) => _ExpenseSheet(api: _api, expense: expense, today: _today, units: _units),
    );
    if (saved == true && mounted) _load();
  }

  Future<void> _decide(final SalonExpense e, final bool approve) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      await _api.decideExpense(e.id, approve: approve);
      if (!mounted) return;
      setState(() => _busy = false);
      await _load();
    } on Exception catch (err) {
      if (!mounted) return;
      setState(() => _busy = false);
      ThemeConstants.showErrorSnackBar(context, readableErrorMessage(err));
    }
  }

  Future<(Uint8List, String)?> _pick() async {
    if (widget.pickReceipt != null) return widget.pickReceipt!();
    final XFile? file = await ImagePicker().pickImage(source: ImageSource.gallery, imageQuality: 70, maxWidth: 1600);
    if (file == null) return null;

    return (await file.readAsBytes(), file.name);
  }

  Future<void> _attach(final SalonExpense e) async {
    final bool sw = context.read<LocalizationService>().isSwahili;
    final (Uint8List, String)? picked = await _pick();
    if (picked == null || !mounted) return;
    setState(() => _busy = true);
    try {
      await _api.attachReceipt(e.id, picked.$1, picked.$2);
      if (!mounted) return;
      setState(() => _busy = false);
      ThemeConstants.showSuccessSnackBar(context, sw ? 'Risiti imehifadhiwa.' : 'Receipt saved.');
      await _load();
    } on Exception catch (err) {
      if (!mounted) return;
      setState(() => _busy = false);
      ThemeConstants.showErrorSnackBar(context, readableErrorMessage(err));
    }
  }

  @override
  Widget build(BuildContext context) {
    final bool sw = context.watch<LocalizationService>().isSwahili;
    // Approving what others spent is a right of its own: the owner and managers have it, an accountant only when the owner switches it on.
    final bool manager = context.watch<AuthProvider>().user?.access.has('inv_approve_expenses') ?? false;

    return Material(
      color: ThemeConstants.primaryBlue,
      child: RefreshIndicator(
        onRefresh: _load,
        backgroundColor: Colors.white,
        color: ThemeConstants.primaryBlue,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(parent: BouncingScrollPhysics()),
          padding: EdgeInsets.fromLTRB(12.w, 12.h, 12.w, 24.h),
          children: _body(sw, manager),
        ),
      ),
    );
  }

  List<Widget> _body(final bool sw, final bool manager) {
    final double total = _items.where((SalonExpense e) => e.status == 'approved').fold<double>(0, (double s, SalonExpense e) => s + e.amount);
    final int waiting = _items.where((SalonExpense e) => e.isPending).length;

    return <Widget>[
      SalonPeriodButton(period: _range, custom: _custom, today: _today, sw: sw, onChanged: _apply),
      SizedBox(height: 10.h),
      Row(
        children: <Widget>[
          Expanded(child: InvStatTile(label: sw ? 'Matumizi' : 'Spent', value: tsh(total), icon: Icons.receipt_long_outlined, accent: ThemeConstants.warningAmber)),
          SizedBox(width: 8.w),
          Expanded(child: InvStatTile(label: sw ? 'Yanasubiri idhini' : 'Waiting approval', value: '$waiting', icon: Icons.hourglass_empty_rounded)),
        ],
      ),
      SizedBox(height: 10.h),
      InvPrimaryButton(key: const ValueKey<String>('expense_add'), busy: false, label: sw ? 'Andika matumizi' : 'Record an expense', onPressed: () => _openForm()),
      SizedBox(height: 12.h),
      if (_loading && _items.isEmpty)
        Padding(padding: EdgeInsets.only(top: 60.h), child: const Center(child: CircularProgressIndicator(color: Colors.white70)))
      else if (_error != null && _items.isEmpty) ...<Widget>[
        InvEmptyState(icon: Icons.error_outline, message: _error!),
        Center(child: TextButton(key: const ValueKey<String>('expense_retry'), onPressed: _load, child: Text(sw ? 'Jaribu tena' : 'Try again', style: const TextStyle(color: Colors.white)))),
      ] else if (_items.isEmpty)
        InvEmptyState(icon: Icons.receipt_long_outlined, message: sw ? 'Hakuna matumizi kwa kipindi hiki.' : 'No expenses in this period.')
      else
        GlowListCard(
          dividerKey: 'expense_divider',
          children: <Widget>[
        for (final SalonExpense e in _items)
          _ExpenseCard(
            expense: e,
            unit: _units == null ? null : _unitName(e, sw),
            sw: sw,
            manager: manager,
            onEdit: () => _openForm(expense: e),
            onApprove: () => _decide(e, true),
            onReject: () => _decide(e, false),
            onReceipt: () => _attach(e),
          ),
          ],
        ),
    ];
  }
}

class _ExpenseCard extends StatelessWidget {
  const _ExpenseCard({required this.expense, required this.sw, required this.manager, required this.onEdit, required this.onApprove, required this.onReject, required this.onReceipt, this.unit});

  final SalonExpense expense;

  /// The unit's name (null while the units are not read yet).
  final String? unit;
  final bool sw;
  final bool manager;
  final VoidCallback onEdit;
  final VoidCallback onApprove;
  final VoidCallback onReject;
  final VoidCallback onReceipt;

  @override
  Widget build(BuildContext context) {
    final SalonExpense e = expense;
    final Color statusColor = e.isPending ? ThemeConstants.warningAmber : ThemeConstants.errorRed;

    return KeyedSubtree(
      key: ValueKey<String>('expense_${e.id}'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Expanded(child: Text(e.description, maxLines: 2, overflow: TextOverflow.ellipsis, style: ThemeConstants.bodyStyle.copyWith(fontWeight: FontWeight.w700))),
              SizedBox(width: 8.w),
              Text(tsh(e.amount), style: ThemeConstants.bodyStyle.copyWith(fontWeight: FontWeight.w800, color: ThemeConstants.warningAmber)),
            ],
          ),
          SizedBox(height: 4.h),
          Text(
            <String>[
              if (unit != null) unit!,
              expenseCategoryLabel(sw: sw, category: e.category),
              dayLabel(e.date),
              if (e.supplier != null) e.supplier!,
              if (e.paymentMethod != null) channelLabel(sw: sw, channel: e.paymentMethod!),
              if (e.createdByName != null) e.createdByName!,
            ].join(' • '),
            style: ThemeConstants.captionStyle,
          ),
          SizedBox(height: 6.h),
          Wrap(
            spacing: 6.w,
            runSpacing: 4.h,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: <Widget>[
              if (e.status != 'approved') InvBadge(label: e.isPending ? (sw ? 'Inasubiri idhini' : 'Waiting approval') : (sw ? 'Imekataliwa' : 'Rejected'), color: statusColor),
              if (e.receiptUrl != null)
                InkWell(
                  key: ValueKey<String>('expense_receipt_${e.id}'),
                  onTap: () => showDialog<void>(
                    context: context,
                    builder: (BuildContext d) => Dialog(child: InteractiveViewer(child: Image.network(e.receiptUrl!, fit: BoxFit.contain, errorBuilder: (_, __, ___) => Padding(padding: EdgeInsets.all(24.w), child: Text(sw ? 'Picha haipatikani.' : 'The photo could not be loaded.'))))),
                  ),
                  child: Row(mainAxisSize: MainAxisSize.min, children: <Widget>[Icon(Icons.image_outlined, size: 16.sp, color: ThemeConstants.primaryCyan), SizedBox(width: 4.w), Text(sw ? 'Risiti' : 'Receipt', style: ThemeConstants.captionStyle.copyWith(color: ThemeConstants.primaryCyan))]),
                )
              else
                InkWell(
                  key: ValueKey<String>('expense_attach_${e.id}'),
                  onTap: onReceipt,
                  child: Row(mainAxisSize: MainAxisSize.min, children: <Widget>[Icon(Icons.add_a_photo_outlined, size: 16.sp, color: Colors.white70), SizedBox(width: 4.w), Text(sw ? 'Ongeza picha ya risiti' : 'Add receipt photo', style: ThemeConstants.captionStyle)]),
                ),
              InkWell(
                key: ValueKey<String>('expense_edit_${e.id}'),
                onTap: onEdit,
                child: Row(mainAxisSize: MainAxisSize.min, children: <Widget>[Icon(Icons.edit_outlined, size: 16.sp, color: Colors.white70), SizedBox(width: 4.w), Text(sw ? 'Hariri' : 'Edit', style: ThemeConstants.captionStyle)]),
              ),
            ],
          ),
          if (e.isPending && manager) ...<Widget>[
            SizedBox(height: 8.h),
            Row(
              children: <Widget>[
                Expanded(child: OutlinedButton(key: ValueKey<String>('expense_reject_${e.id}'), onPressed: onReject, child: Text(sw ? 'Kataa' : 'Reject', style: const TextStyle(color: ThemeConstants.errorText, fontWeight: FontWeight.w800)))),
                SizedBox(width: 8.w),
                Expanded(child: ElevatedButton(key: ValueKey<String>('expense_approve_${e.id}'), onPressed: onApprove, style: ElevatedButton.styleFrom(backgroundColor: ThemeConstants.successGreen), child: Text(sw ? 'Idhinisha' : 'Approve', style: const TextStyle(color: Colors.white)))),
              ],
            ),
          ],
        ],
      ),
    );
  }
}

/// The form for one expense, in a sheet. Pops `true` when it was saved.
class _ExpenseSheet extends StatefulWidget {
  const _ExpenseSheet({required this.api, required this.today, this.expense, this.units});

  final SalonApi api;

  /// The units already read by the screen (read here when not).
  final List<SalonDepartment>? units;
  final SalonExpense? expense;
  final DateTime today;

  @override
  State<_ExpenseSheet> createState() => _ExpenseSheetState();
}

class _ExpenseSheetState extends State<_ExpenseSheet> {
  final TextEditingController _description = TextEditingController();
  final TextEditingController _amount = TextEditingController();
  final TextEditingController _supplier = TextEditingController();
  String _category = 'supplies';
  String? _method;
  /// The unit chosen: it must be, so every shilling is in a unit's figures.
  int? _unit;
  List<SalonDepartment>? _units;
  bool _unitsFailed = false;
  late DateTime _date = widget.today;
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final SalonExpense? e = widget.expense;
    if (e != null) {
      _description.text = e.description;
      _amount.text = formatAmount(e.amount);
      _supplier.text = e.supplier ?? '';
      _category = expenseCategories.contains(e.category) ? e.category : 'other';
      _method = e.paymentMethod;
      _date = DateTime(e.date.year, e.date.month, e.date.day);
      _unit = e.departmentId;
    }
    _units = widget.units;
    if (_units == null) _readUnits();
  }

  Future<void> _readUnits() async {
    try {
      final List<SalonDepartment> units = await widget.api.departments();
      if (mounted) setState(() => _units = units);
    } on Exception {
      if (mounted) setState(() => _unitsFailed = true);
    }
  }

  @override
  void dispose() {
    _description.dispose();
    _amount.dispose();
    _supplier.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final bool sw = context.read<LocalizationService>().isSwahili;
    final double amount = parseAmount(_amount.text);
    if (_description.text.trim().isEmpty) {
      setState(() => _error = sw ? 'Andika matumizi ni ya nini.' : 'Say what it was for.');
      return;
    }
    if (amount <= 0) {
      setState(() => _error = sw ? 'Andika kiasi.' : 'Write the amount.');
      return;
    }
    if (_unit == null) {
      setState(() => _error = sw ? 'Chagua kitengo cha matumizi haya.' : 'Choose the unit this expense belongs to.');
      if (_unitsFailed) _readUnits();
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await widget.api.saveExpense(
        id: widget.expense?.id,
        category: _category,
        description: _description.text.trim(),
        amount: amount,
        date: _date,
        supplier: _supplier.text.trim(),
        paymentMethod: _method,
        departmentId: _unit,
      );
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
      title: widget.expense == null ? (sw ? 'Andika matumizi' : 'Record an expense') : (sw ? 'Hariri matumizi' : 'Edit expense'),
      children: <Widget>[
        Text(sw ? 'Kitengo *' : 'Unit *', style: ThemeConstants.captionStyle),
        SizedBox(height: 4.h),
        if (_units == null)
          Text(_unitsFailed ? (sw ? 'Vitengo havikusomeka.' : 'The units could not be read.') : (sw ? 'Inapakia vitengo…' : 'Loading the units…'), style: ThemeConstants.captionStyle)
        else
          Wrap(
            spacing: 8.w,
            runSpacing: 4.h,
            children: <Widget>[
              for (final SalonDepartment d in _units!)
                if (d.active || d.id == _unit)
                  ChoiceChip(
                    key: ValueKey<String>('expense_unit_${d.code ?? d.id}'),
                    label: Text(d.label(sw: sw)),
                    selected: _unit == d.id,
                    onSelected: (_) => setState(() => _unit = d.id),
                  ),
            ],
          ),
        SizedBox(height: 10.h),
        Text(sw ? 'Aina ya matumizi' : 'Kind of expense', style: ThemeConstants.captionStyle),
        SizedBox(height: 4.h),
        Wrap(
          spacing: 8.w,
          runSpacing: 4.h,
          children: <Widget>[
            for (final String c in expenseCategories)
              ChoiceChip(
                key: ValueKey<String>('expense_cat_$c'),
                label: Text(expenseCategoryLabel(sw: sw, category: c)),
                selected: _category == c,
                onSelected: (_) => setState(() => _category = c),
              ),
          ],
        ),
        SizedBox(height: 10.h),
        InvTextField(key: const ValueKey<String>('expense_description'), controller: _description, label: sw ? 'Matumizi ni ya nini' : 'What it was for'),
        SizedBox(height: 10.h),
        InvTextField(
          key: const ValueKey<String>('expense_amount'),
          controller: _amount,
          label: sw ? 'Kiasi (TZS)' : 'Amount (TZS)',
          keyboardType: TextInputType.number,
          inputFormatters: <TextInputFormatter>[ThousandsFormatter()],
        ),
        SizedBox(height: 10.h),
        InvDateField(label: sw ? 'Tarehe' : 'Date', value: _date, onChanged: (DateTime? d) => setState(() => _date = d ?? _date)),
        SizedBox(height: 10.h),
        InvTextField(key: const ValueKey<String>('expense_supplier'), controller: _supplier, label: sw ? 'Muuzaji / msambazaji' : 'Supplier', isOptional: true),
        SizedBox(height: 10.h),
        Text(sw ? 'Imelipwa kwa' : 'Paid by', style: ThemeConstants.captionStyle),
        SizedBox(height: 4.h),
        Wrap(
          spacing: 8.w,
          runSpacing: 4.h,
          children: <Widget>[
            for (final String c in InventoryProvider.paymentChannels)
              ChoiceChip(
                key: ValueKey<String>('expense_method_$c'),
                label: Text(channelLabel(sw: sw, channel: c)),
                selected: _method == c,
                onSelected: (bool on) => setState(() => _method = on ? c : null),
              ),
          ],
        ),
        if (_error != null)
          Padding(padding: EdgeInsets.only(top: 10.h), child: Text(_error!, key: const ValueKey<String>('expense_error'), style: ThemeConstants.captionStyle.copyWith(color: ThemeConstants.errorText, fontSize: 12.sp))),
        SizedBox(height: 14.h),
        InvPrimaryButton(key: const ValueKey<String>('expense_save'), busy: _saving, label: sw ? 'Hifadhi' : 'Save', onPressed: _save),
      ],
    );
  }
}

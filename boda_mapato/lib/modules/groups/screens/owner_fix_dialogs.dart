import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../../constants/theme_constants.dart';
import '../../../services/localization_service.dart';
import '../models/group_models.dart';
import 'groups_text.dart';

/// The business owner (the group admin) puts mistakes right. These two forms check what is typed and return the change; the screen then
/// asks yes/no before it is sent. The server checks again (balances, what is owed, closed years).

String _iso(final DateTime d) => '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

double? _parseAmount(final String v) => double.tryParse(v.replaceAll(',', '').replaceAll(' ', '').trim());

Widget _dayRow(final BuildContext context, {required final String title, required final DateTime day, required final DateTime last, required final ValueChanged<DateTime> picked, required final Key key}) =>
    ListTile(
      key: key,
      contentPadding: EdgeInsets.zero,
      leading: const Icon(Icons.event_outlined, color: Colors.white54),
      title: Text(title, style: const TextStyle(color: Colors.white70)),
      trailing: Text(dateLabel(_iso(day)), style: const TextStyle(color: Colors.white)),
      onTap: () async {
        final DateTime? d = await showDatePicker(context: context, initialDate: day.isAfter(last) ? last : day, firstDate: DateTime(2000), lastDate: last);
        if (d != null) picked(d);
      },
    );

/// Change a payment: amount, day (never in the future), way, reference (needed for money in that is not cash), note, and who was paid
/// for an expense. Returns the body for PUT /transactions/{id}, or null.
class PaymentFixDialog extends StatefulWidget {
  const PaymentFixDialog({required this.payment, required this.methods, super.key});

  final GroupTransaction payment;
  final List<String> methods;

  @override
  State<PaymentFixDialog> createState() => _PaymentFixDialogState();
}

class _PaymentFixDialogState extends State<PaymentFixDialog> {
  late final TextEditingController _amount = TextEditingController(text: widget.payment.amount.round().toString());
  late final TextEditingController _ref = TextEditingController(text: widget.payment.externalRef ?? '');
  late final TextEditingController _note = TextEditingController(text: widget.payment.note ?? '');
  late final TextEditingController _payee = TextEditingController(text: widget.payment.payee ?? '');
  late DateTime _day = DateTime.tryParse(widget.payment.paidOn) ?? DateTime.now();
  late String _method = widget.payment.method;
  String? _problem;

  List<String> get _ways => <String>[...widget.methods, if (!widget.methods.contains(widget.payment.method)) widget.payment.method];

  @override
  void dispose() {
    _amount.dispose();
    _ref.dispose();
    _note.dispose();
    _payee.dispose();
    super.dispose();
  }

  void _save(final bool sw) {
    final double? amount = _parseAmount(_amount.text);
    final GroupTransaction t = widget.payment;
    String? problem;
    if (amount == null || amount < 1) {
      problem = sw ? 'Weka kiasi sahihi.' : 'Enter a valid amount.';
    } else if (t.direction == 'in' && _method != 'cash' && _ref.text.trim().isEmpty) {
      problem = sw ? 'Weka namba ya muamala (reference) kwa malipo yasiyo ya taslimu.' : 'Enter the transaction reference for a non-cash payment.';
    } else if (t.category == 'expense' && _payee.text.trim().isEmpty) {
      problem = sw ? 'Andika aliyelipwa.' : 'Write who was paid.';
    }
    if (problem != null) {
      setState(() => _problem = problem);
      return;
    }
    Navigator.pop(context, <String, dynamic>{
      'amount': amount,
      'paid_on': _iso(_day),
      'method': _method,
      'external_ref': _method == 'cash' || _ref.text.trim().isEmpty ? null : _ref.text.trim(),
      'note': _note.text.trim().isEmpty ? null : _note.text.trim(),
      if (t.category == 'expense') 'payee': _payee.text.trim(),
    });
  }

  @override
  Widget build(final BuildContext context) {
    final bool sw = context.watch<LocalizationService>().isSwahili;
    final DateTime now = DateTime.now();
    return AlertDialog(
      key: const Key('grp_fix_payment_dialog'),
      insetPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 24),
      backgroundColor: ThemeConstants.bgMid,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
      title: Text(sw ? 'Badilisha malipo' : 'Change the payment', style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w800)),
      content: SingleChildScrollView(
        child: Column(mainAxisSize: MainAxisSize.min, children: <Widget>[
          const SizedBox(width: double.maxFinite),
          TextField(
            key: const Key('grp_fix_amount'),
            controller: _amount,
            keyboardType: TextInputType.number,
            style: const TextStyle(color: Colors.white),
            decoration: ThemeConstants.darkField(sw ? 'Kiasi *' : 'Amount *'),
          ),
          const SizedBox(height: 8),
          _dayRow(context, key: const Key('grp_fix_day'), title: sw ? 'Tarehe ya malipo' : 'Paid on', day: _day, last: DateTime(now.year, now.month, now.day),
              picked: (final DateTime d) => setState(() => _day = d)),
          DropdownButtonFormField<String>(
            key: const Key('grp_fix_method'),
            initialValue: _method,
            dropdownColor: ThemeConstants.bgMid,
            style: const TextStyle(color: Colors.white),
            decoration: ThemeConstants.darkField(sw ? 'Njia ya malipo' : 'Method'),
            items: <DropdownMenuItem<String>>[for (final String m in _ways) DropdownMenuItem<String>(value: m, child: Text(methodLabel(sw: sw, method: m)))],
            onChanged: (final String? m) => setState(() => _method = m ?? _method),
          ),
          if (_method != 'cash') ...<Widget>[
            const SizedBox(height: 8),
            TextField(
              key: const Key('grp_fix_ref'),
              controller: _ref,
              style: const TextStyle(color: Colors.white),
              decoration: ThemeConstants.darkField(sw ? 'Namba ya muamala' : 'Reference'),
            ),
          ],
          if (widget.payment.category == 'expense') ...<Widget>[
            const SizedBox(height: 8),
            TextField(
              key: const Key('grp_fix_payee'),
              controller: _payee,
              style: const TextStyle(color: Colors.white),
              decoration: ThemeConstants.darkField(sw ? 'Aliyelipwa *' : 'Paid to *'),
            ),
          ],
          const SizedBox(height: 8),
          TextField(controller: _note, maxLength: 255, style: const TextStyle(color: Colors.white), decoration: ThemeConstants.darkField(sw ? 'Maelezo' : 'Note')),
          if (_problem != null)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text(_problem!, key: const Key('grp_fix_problem'), style: const TextStyle(color: ThemeConstants.errorRed, fontSize: 12)),
            ),
        ]),
      ),
      actions: <Widget>[
        TextButton(onPressed: () => Navigator.pop(context), child: Text(sw ? 'Ghairi' : 'Cancel', style: const TextStyle(color: Colors.white60))),
        TextButton(
          key: const Key('grp_fix_save'),
          onPressed: () => _save(sw),
          child: Text(sw ? 'Endelea' : 'Next', style: const TextStyle(color: ThemeConstants.successGreen, fontWeight: FontWeight.w800)),
        ),
      ],
    );
  }
}

/// Change what one member was asked to pay: the amount (never below what is paid), the due date and what it is for. Returns
/// {amount_due, due_date, label}, or null.
class ChargeFixDialog extends StatefulWidget {
  const ChargeFixDialog({required this.charge, super.key});

  final GroupObligation charge;

  @override
  State<ChargeFixDialog> createState() => _ChargeFixDialogState();
}

class _ChargeFixDialogState extends State<ChargeFixDialog> {
  late final TextEditingController _amount = TextEditingController(text: widget.charge.amountDue.round().toString());
  late final TextEditingController _label = TextEditingController(text: widget.charge.label ?? '');
  late DateTime _due = DateTime.tryParse(widget.charge.dueDate) ?? DateTime.now();
  String? _problem;

  @override
  void dispose() {
    _amount.dispose();
    _label.dispose();
    super.dispose();
  }

  void _save(final bool sw) {
    final double? amount = _parseAmount(_amount.text);
    if (amount == null || amount < 1) {
      setState(() => _problem = sw ? 'Weka kiasi sahihi.' : 'Enter a valid amount.');
      return;
    }
    if (amount < widget.charge.paid) {
      setState(() => _problem = sw ? 'Kiasi hakiwezi kuwa chini ya kilicholipwa (${tsh(widget.charge.paid)}).' : 'The amount cannot be less than what is paid (${tsh(widget.charge.paid)}).');
      return;
    }
    Navigator.pop(context, <String, dynamic>{'amount_due': amount, 'due_date': _iso(_due), 'label': _label.text.trim()});
  }

  @override
  Widget build(final BuildContext context) {
    final bool sw = context.watch<LocalizationService>().isSwahili;
    final DateTime now = DateTime.now();
    return AlertDialog(
      key: const Key('grp_fix_charge_dialog'),
      insetPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 24),
      backgroundColor: ThemeConstants.bgMid,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
      title: Text('${sw ? 'Badilisha deni' : 'Change the charge'} · ${widget.charge.memberName ?? ''}', style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w800)),
      content: Column(mainAxisSize: MainAxisSize.min, children: <Widget>[
        const SizedBox(width: double.maxFinite),
        TextField(
          key: const Key('grp_fix_charge_amount'),
          controller: _amount,
          keyboardType: TextInputType.number,
          style: const TextStyle(color: Colors.white),
          decoration: ThemeConstants.darkField(sw ? 'Kiasi kinachodaiwa *' : 'Amount due *'),
        ),
        const SizedBox(height: 8),
        _dayRow(context, key: const Key('grp_fix_charge_due'), title: sw ? 'Tarehe ya mwisho' : 'Due date', day: _due, last: DateTime(now.year + 2, 12, 31),
            picked: (final DateTime d) => setState(() => _due = d)),
        TextField(controller: _label, maxLength: 120, style: const TextStyle(color: Colors.white), decoration: ThemeConstants.darkField(sw ? 'Ni kwa ajili ya' : 'What it is for')),
        if (_problem != null)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Text(_problem!, key: const Key('grp_fix_charge_problem'), style: const TextStyle(color: ThemeConstants.errorRed, fontSize: 12)),
          ),
      ]),
      actions: <Widget>[
        TextButton(onPressed: () => Navigator.pop(context), child: Text(sw ? 'Ghairi' : 'Cancel', style: const TextStyle(color: Colors.white60))),
        TextButton(
          key: const Key('grp_fix_charge_save'),
          onPressed: () => _save(sw),
          child: Text(sw ? 'Endelea' : 'Next', style: const TextStyle(color: ThemeConstants.successGreen, fontWeight: FontWeight.w800)),
        ),
      ],
    );
  }
}

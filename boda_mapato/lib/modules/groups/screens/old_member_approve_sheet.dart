import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../../../constants/theme_constants.dart';
import '../../../services/localization_service.dart';
import '../../../utils/server_message.dart';
import '../models/group_models.dart';
import '../services/groups_api.dart';
import 'groups_text.dart';
import 'widgets/groups_ui.dart';

/// The business admin approves someone who was a member before the app: the day they joined, their old number, and whether they paid
/// the joining fee back then (then how much, on which day, how, and the reference of mobile money or a bank). Whoever did not pay is
/// asked for the fee like anyone, so approval waits for it. True when approved.
Future<bool> showOldMemberApprove(final BuildContext context, {required final GroupsApi api, required final GroupMember member}) async {
  final bool? done = await showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    backgroundColor: ThemeConstants.bgMid,
    shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
    builder: (final BuildContext c) => Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(c).viewInsets.bottom),
      child: OldMemberApproveForm(api: api, member: member),
    ),
  );
  return done ?? false;
}

/// The checked details as the server takes them; null and [problem] set when something is missing.
Map<String, dynamic>? oldMemberBody({
  required final DateTime? joined,
  required final String number,
  required final bool paid,
  required final String amount,
  required final DateTime? paidOn,
  required final String method,
  required final String reference,
  required final bool sw,
  required final void Function(String) problem,
}) {
  String day(final DateTime d) => '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
  if (joined == null) {
    problem(sw ? 'Chagua tarehe aliyojiunga.' : 'Choose the day they joined.');
    return null;
  }
  final Map<String, dynamic> body = <String, dynamic>{
    'action': 'approve',
    'existing': true,
    'joined_on': day(joined),
    'joining_paid': paid,
    if (number.trim().isNotEmpty) 'member_number': number.trim(),
  };
  if (!paid) return body;
  final double money = double.tryParse(amount.replaceAll(',', '').trim()) ?? 0;
  if (money <= 0) {
    problem(sw ? 'Weka kiasi alicholipa.' : 'Give the amount paid.');
    return null;
  }
  if (paidOn == null) {
    problem(sw ? 'Chagua tarehe ya malipo.' : 'Choose the day it was paid.');
    return null;
  }
  if (method != 'cash' && reference.trim().isEmpty) {
    problem(sw ? 'Weka namba ya muamala wa malipo hayo.' : 'Give the reference of that payment.');
    return null;
  }
  return body
    ..addAll(<String, dynamic>{
      'joining_amount': money,
      'joining_paid_on': day(paidOn),
      'joining_method': method,
      if (method != 'cash') 'joining_ref': reference.trim(),
    });
}

class OldMemberApproveForm extends StatefulWidget {
  const OldMemberApproveForm({required this.api, required this.member, super.key});

  final GroupsApi api;
  final GroupMember member;

  @override
  State<OldMemberApproveForm> createState() => _OldMemberApproveFormState();
}

class _OldMemberApproveFormState extends State<OldMemberApproveForm> {
  final TextEditingController _number = TextEditingController();
  final TextEditingController _amount = TextEditingController();
  final TextEditingController _ref = TextEditingController();
  DateTime? _joined;
  DateTime? _paidOn;
  bool _paid = false;
  String _method = 'cash';
  String? _error;
  bool _busy = false;

  @override
  void dispose() {
    _number.dispose();
    _amount.dispose();
    _ref.dispose();
    super.dispose();
  }

  String _day(final DateTime d) => '${d.day.toString().padLeft(2, '0')}/${d.month.toString().padLeft(2, '0')}/${d.year}';

  Future<DateTime?> _pick(final DateTime? initial) => showDatePicker(context: context, initialDate: initial ?? DateTime.now(), firstDate: DateTime(1990), lastDate: DateTime.now());

  Future<void> _send() async {
    final bool sw = context.read<LocalizationService>().isSwahili;
    final Map<String, dynamic>? body = oldMemberBody(
      joined: _joined,
      number: _number.text,
      paid: _paid,
      amount: _amount.text,
      paidOn: _paidOn,
      method: _method,
      reference: _ref.text,
      sw: sw,
      problem: (final String p) => setState(() => _error = p),
    );
    if (body == null) return;
    final bool ok = await groupConfirm(
      context,
      title: sw ? 'Idhinisha mwanachama wa zamani?' : 'Approve this member from before the app?',
      message: _paid
          ? (sw
              ? '${widget.member.fullName} atakuwa mwanachama hai. Ada ya kujiunga ya ${tsh(body['joining_amount'] as double)} itahifadhiwa kama malipo ya zamani.'
              : '${widget.member.fullName} becomes an active member. The joining fee of ${tsh(body['joining_amount'] as double)} is kept as a payment of the past.')
          : (sw
              ? '${widget.member.fullName} hakulipa ada ya kujiunga: ataidhinishwa akishalipa.'
              : '${widget.member.fullName} did not pay the joining fee: they are approved once they pay.'),
      yes: sw ? 'Idhinisha' : 'Approve',
      tone: GroupTone.positive,
    );
    if (!ok || !mounted) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.api.moveMemberWith(widget.member.id, body);
      if (mounted) Navigator.pop(context, true);
    } on Exception catch (e) {
      if (mounted) setState(() => _error = readableErrorMessage(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(final BuildContext context) {
    final bool sw = context.watch<LocalizationService>().isSwahili;
    return SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            Text(
              '${sw ? 'Mwanachama wa zamani' : 'Member from before the app'}: ${widget.member.fullName}',
              textAlign: TextAlign.center,
              style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w800),
            ),
            const Divider(color: Colors.white12, height: 24),
            ListTile(
              key: const Key('grp_old_joined'),
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.event_outlined, color: Colors.white54),
              title: Text(sw ? 'Tarehe ya kujiunga *' : 'Joined on *', style: const TextStyle(color: Colors.white70)),
              trailing: Text(_joined == null ? (sw ? 'Chagua' : 'Choose') : _day(_joined!), style: const TextStyle(color: Colors.white)),
              onTap: () async {
                final DateTime? d = await _pick(_joined);
                if (d != null) setState(() => _joined = d);
              },
            ),
            TextField(
              key: const Key('grp_old_number'),
              controller: _number,
              maxLength: 30,
              style: const TextStyle(color: Colors.white),
              decoration: ThemeConstants.darkField(sw ? 'Namba ya uanachama (acha wazi itolewe)' : 'Member number (leave empty to give one)'),
            ),
            SwitchListTile(
              key: const Key('grp_old_paid'),
              contentPadding: EdgeInsets.zero,
              value: _paid,
              onChanged: (final bool v) => setState(() => _paid = v),
              title: Text(sw ? 'Alilipa ada ya kujiunga zamani' : 'Paid the joining fee back then', style: const TextStyle(color: Colors.white)),
              subtitle: Text(
                sw ? 'Asipolipa, ataidhinishwa akishalipa ada.' : 'If not, they are approved once they pay the fee.',
                style: const TextStyle(color: Colors.white60, fontSize: 12),
              ),
            ),
            if (_paid) ...<Widget>[
              const SizedBox(height: 8),
              TextField(
                key: const Key('grp_old_amount'),
                controller: _amount,
                keyboardType: TextInputType.number,
                inputFormatters: <TextInputFormatter>[FilteringTextInputFormatter.allow(RegExp(r'[0-9.]'))],
                style: const TextStyle(color: Colors.white),
                decoration: ThemeConstants.darkField(sw ? 'Kiasi (TSH)' : 'Amount (TSH)'),
              ),
              ListTile(
                key: const Key('grp_old_paid_on'),
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.event_available_outlined, color: Colors.white54),
                title: Text(sw ? 'Tarehe ya malipo' : 'Paid on', style: const TextStyle(color: Colors.white70)),
                trailing: Text(_paidOn == null ? (sw ? 'Chagua' : 'Choose') : _day(_paidOn!), style: const TextStyle(color: Colors.white)),
                onTap: () async {
                  final DateTime? d = await _pick(_paidOn ?? _joined);
                  if (d != null) setState(() => _paidOn = d);
                },
              ),
              DropdownButtonFormField<String>(
                key: const Key('grp_old_method'),
                initialValue: _method,
                dropdownColor: ThemeConstants.bgMid,
                style: const TextStyle(color: Colors.white),
                decoration: ThemeConstants.darkField(sw ? 'Njia ya malipo' : 'Paid by'),
                items: <DropdownMenuItem<String>>[
                  for (final String m in paymentMethods) DropdownMenuItem<String>(value: m, child: Text(methodLabel(sw: sw, method: m))),
                ],
                onChanged: (final String? v) => setState(() => _method = v ?? 'cash'),
              ),
              if (_method != 'cash') ...<Widget>[
                const SizedBox(height: 12),
                TextField(
                  key: const Key('grp_old_ref'),
                  controller: _ref,
                  maxLength: 60,
                  style: const TextStyle(color: Colors.white),
                  decoration: ThemeConstants.darkField(sw ? 'Namba ya muamala (reference)' : 'Transaction reference'),
                ),
              ],
              Text(
                sw
                    ? 'Malipo ya zamani yanahesabiwa kwa mwanachama lakini si fedha taslimu za sasa.'
                    : 'An old payment counts for the member but is not cash now.',
                style: const TextStyle(color: Colors.white60, fontSize: 12),
              ),
            ],
            if (_error != null) ...<Widget>[
              const SizedBox(height: 10),
              Text(_error!, key: const Key('grp_old_error'), style: const TextStyle(color: ThemeConstants.errorText)),
            ],
            const SizedBox(height: 14),
            FilledButton.icon(
              key: const Key('grp_old_send'),
              style: FilledButton.styleFrom(backgroundColor: ThemeConstants.successGreen, padding: const EdgeInsets.symmetric(vertical: 14)),
              onPressed: _busy ? null : _send,
              icon: _busy ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Icon(Icons.verified_rounded),
              label: Text(sw ? 'Idhinisha' : 'Approve'),
            ),
          ],
        ),
      ),
    );
  }
}

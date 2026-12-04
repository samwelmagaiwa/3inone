import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../../../constants/theme_constants.dart';
import '../../../screens/settings/business_profile_screen.dart';
import '../../../services/localization_service.dart';
import '../../../utils/server_message.dart';
import '../../inventory/screens/widgets/glow_list_card.dart';
import '../models/group_models.dart';
import '../services/groups_api.dart';
import 'dividends_screen.dart';
import 'groups_text.dart';
import 'records_screens.dart';
import 'welfare_screen.dart';
import 'year_close_screen.dart';
import 'payment_methods_screen.dart';
import 'widgets/groups_ui.dart';
import 'widgets/repayment_schedule.dart';

/// More: the group's settings, who holds which office, and the activity log -- each shown only to whoever may open it.
class GroupMoreScreen extends StatelessWidget {
  const GroupMoreScreen({required this.me, required this.api, required this.onChanged, super.key});

  final GroupMe me;
  final GroupsApi api;
  final Future<void> Function() onChanged;

  @override
  Widget build(final BuildContext context) {
    final bool sw = context.watch<LocalizationService>().isSwahili;
    Widget entry(final Key key, final IconData icon, final String label, final Widget Function() page) => ListTile(
          key: key,
          leading: Icon(icon, color: ThemeConstants.invAccent),
          title: Text(label, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600)),
          trailing: const Icon(Icons.chevron_right, color: Colors.white38),
          onTap: () async {
            await Navigator.push<void>(context, MaterialPageRoute<void>(builder: (_) => page()));
            await onChanged();
          },
        );

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
      children: joinGlowCards(<Widget>[
        GlowListCard(
          dividerKey: 'grp_more_div',
          padding: const EdgeInsets.symmetric(horizontal: 4),
          children: <Widget>[
            // The business admin: the group's own logo (receipts, statements, the header) and the business details.
            if (me.isOwner)
              entry(const Key('grp_more_logo'), Icons.image_rounded, sw ? 'Nembo na taarifa za kikundi' : 'Group logo and details',
                  () => const BusinessProfileScreen(canEdit: true, logoService: 'groups')),
            if (me.can('manage_settings'))
              entry(const Key('grp_more_settings'), Icons.tune_rounded, sw ? 'Mipangilio ya kikundi' : 'Group settings', () => GroupSettingsScreen(api: api)),
            entry(const Key('grp_more_paymethods'), Icons.account_balance_wallet_rounded, sw ? 'Njia za malipo' : 'Payment methods', () => PaymentMethodsScreen(api: api, me: me)),
            if (me.can('view_finance')) entry(const Key('grp_more_reports'), Icons.insights_rounded, sw ? 'Ripoti na nakala' : 'Reports and exports', () => GroupReportsScreen(api: api, me: me)),
            if (me.can('view_members')) entry(const Key('grp_more_tree'), Icons.account_tree_rounded, sw ? 'Mti wa uanachama' : 'Membership tree', () => ReferralTreeScreen(api: api, whole: true)),
            if (me.can('manage_members')) entry(const Key('grp_more_codes'), Icons.qr_code_rounded, sw ? 'Namba za mwaliko' : 'Invitation codes', () => InviteScreen(api: api, me: me)),
            if (me.can('prepare_dividends') || me.can('approve_dividends') || me.can('view_finance'))
              entry(const Key('grp_more_dividends'), Icons.savings_rounded, sw ? 'Gawio' : 'Dividends', () => DividendsScreen(api: api, me: me)),
            if (me.can('manage_settings'))
              entry(const Key('grp_more_btypes'), Icons.volunteer_activism_rounded, sw ? 'Aina za msaada' : 'Kinds of help', () => BenefitTypesScreen(api: api)),
            if (me.can('view_members')) entry(const Key('grp_more_offices'), Icons.workspace_premium_rounded, sw ? 'Uongozi' : 'Management', () => GroupOfficesScreen(api: api)),
            // the year's books, closed year by year
            if (me.can('view_finance') || me.can('record_payments') || me.can('verify_payments'))
              entry(const Key('grp_more_years'), Icons.event_available_rounded, sw ? 'Kufunga mwaka' : 'Year close', () => GroupYearsScreen(api: api, me: me)),
            if (me.can('view_audit')) entry(const Key('grp_more_activity'), Icons.history_rounded, sw ? 'Kumbukumbu za shughuli' : 'Activity log', () => GroupActivityScreen(api: api)),
          ],
        ),
      ]),
    );
  }
}

/// The group's own values. A change starts on a day (today unless chosen) and never rewrites what applied before; every change needs a
/// reason and is listed below with who made it.
class GroupSettingsScreen extends StatefulWidget {
  const GroupSettingsScreen({required this.api, super.key});

  final GroupsApi api;

  @override
  State<GroupSettingsScreen> createState() => _GroupSettingsScreenState();
}

class _GroupSettingsScreenState extends State<GroupSettingsScreen> {
  final TextEditingController _joining = TextEditingController();
  final TextEditingController _shares = TextEditingController();
  final TextEditingController _multiplier = TextEditingController();
  final TextEditingController _prefix = TextEditingController();
  final TextEditingController _instructions = TextEditingController();
  final TextEditingController _rate = TextEditingController();
  final TextEditingController _maxMonths = TextEditingController();
  final TextEditingController _guarantors = TextEditingController();
  String _method = '';
  String _repay = 'monthly';
  int _repayDays = 30;
  String _daysRule = 'both';
  String _sharesFor = 'loans';
  bool _reminders = false;
  bool _amounts = false;
  Map<String, dynamic> _current = const <String, dynamic>{};
  List<Map<String, dynamic>> _history = const <Map<String, dynamic>>[];
  DateTime? _from;
  bool _loading = true;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  @override
  void dispose() {
    for (final TextEditingController c in <TextEditingController>[_joining, _shares, _multiplier, _prefix, _instructions, _rate, _maxMonths, _guarantors]) {
      c.dispose();
    }
    super.dispose();
  }

  String _plain(final Object? v) {
    final double? d = double.tryParse('${v ?? ''}');
    return d == null ? '${v ?? ''}' : (d == d.roundToDouble() ? d.toStringAsFixed(0) : '$d');
  }

  void _fill(final Map<String, dynamic> data) {
    final Map<String, dynamic> s = data['settings'] is Map ? Map<String, dynamic>.from(data['settings'] as Map) : <String, dynamic>{};
    _current = s;
    _joining.text = _plain(s['joining_fee']);
    _shares.text = _plain(s['share_amount']);
    _multiplier.text = _plain(s['loan_multiplier']);
    _prefix.text = '${s['member_prefix'] ?? ''}';
    _instructions.text = '${s['payment_instructions'] ?? ''}';
    _sharesFor = '${s['shares_required_for'] ?? 'loans'}';
    _reminders = s['sms_reminders'] == 'on';
    _rate.text = '${s['loan_interest_rate'] ?? ''}';
    _method = '${s['loan_interest_method'] ?? ''}';
    _repay = '${s['loan_repayment'] ?? 'monthly'}';
    _repayDays = int.tryParse('${s['loan_repayment_days'] ?? '30'}') ?? 30;
    _daysRule = '${s['hire_days_rule'] ?? 'both'}';
    _maxMonths.text = '${s['loan_max_months'] ?? '12'}';
    _guarantors.text = '${s['loan_guarantors'] ?? '1'}';
    _amounts = s['sms_show_amounts'] == 'on';
    _history = <Map<String, dynamic>>[for (final dynamic h in (data['history'] as List? ?? const <dynamic>[])) Map<String, dynamic>.from(h as Map)];
  }

  Future<void> _load() async {
    try {
      final Map<String, dynamic> data = await widget.api.settings();
      if (!mounted) return;
      setState(() {
        _fill(data);
        _loading = false;
      });
    } on Exception catch (e) {
      if (mounted) {
        setState(() {
          _error = readableErrorMessage(e);
          _loading = false;
        });
      }
    }
  }

  Map<String, dynamic> _changes() {
    final Map<String, dynamic> wanted = <String, dynamic>{
      'joining_fee': _joining.text.trim(),
      'share_amount': _shares.text.trim(),
      'loan_multiplier': _multiplier.text.trim(),
      'member_prefix': _prefix.text.trim().toUpperCase(),
      'payment_instructions': _instructions.text.trim(),
      'shares_required_for': _sharesFor,
      'sms_reminders': _reminders ? 'on' : 'off',
      'sms_show_amounts': _amounts ? 'on' : 'off',
      'loan_interest_rate': _rate.text.trim(),
      'loan_interest_method': _method,
      'loan_repayment': _repay,
      if (_repay == 'custom') 'loan_repayment_days': '$_repayDays',
      'loan_max_months': _maxMonths.text.trim(),
      'loan_guarantors': _guarantors.text.trim(),
      'hire_days_rule': _daysRule,
    };
    return <String, dynamic>{
      for (final MapEntry<String, dynamic> e in wanted.entries)
        if (_plain(e.value) != _plain(_current[e.key])) e.key: e.value,
    };
  }

  String _label(final bool sw, final String key) => switch (key) {
        'joining_fee' => sw ? 'Ada ya kujiunga' : 'Joining fee',
        'share_amount' => sw ? 'Hisa za mradi' : 'Project shares',
        'loan_multiplier' => sw ? 'Mkopo hadi mara (x akiba)' : 'Loan up to (x savings)',
        'member_prefix' => sw ? 'Mwanzo wa namba ya uanachama' : 'Member number prefix',
        'payment_instructions' => sw ? 'Jinsi ya kulipa' : 'How to pay',
        'shares_required_for' => sw ? 'Hisa zinahitajika kwa' : 'Shares are required for',
        'sms_reminders' => sw ? 'Ujumbe wa vikumbusho' : 'Reminder texts',
        'sms_show_amounts' => sw ? 'Kiasi kwenye ujumbe' : 'Amounts in texts',
        'loan_interest_rate' => sw ? 'Riba kwa mwezi (%)' : 'Interest a month (%)',
        'loan_interest_method' => sw ? 'Njia ya riba' : 'Interest method',
        'loan_repayment' => sw ? 'Ratiba ya marejesho' : 'Repayment schedule',
        'loan_repayment_days' => sw ? 'Siku kati ya malipo' : 'Days between payments',
        'loan_max_months' => sw ? 'Muda mrefu zaidi (miezi)' : 'Longest term (months)',
        'loan_guarantors' => sw ? 'Wadhamini wanaohitajika' : 'Guarantors needed',
        'hire_days_rule' => sw ? 'Siku za kukodi zinazohesabiwa' : 'Hire days charged',
        _ => key,
      };

  String _sharesForLabel(final bool sw, final String v) => switch (v) {
        'none' => sw ? 'Hapana' : 'Nothing',
        'loans' => sw ? 'Kukopa' : 'Borrowing',
        'membership' => sw ? 'Uanachama' : 'Membership',
        _ => v,
      };

  Future<void> _save() async {
    final bool sw = context.read<LocalizationService>().isSwahili;
    final Map<String, dynamic> changes = _changes();
    if (changes.isEmpty) {
      ThemeConstants.showInfoSnackBar(context, sw ? 'Hakuna kilichobadilika.' : 'Nothing changed.');
      return;
    }
    final String from = _from == null ? (sw ? 'leo' : 'today') : dateLabel(_from!.toIso8601String());
    final String? reason = await groupReason(
      context,
      title: sw ? 'Hifadhi mabadiliko?' : 'Save the changes?',
      message: '${changes.keys.map((final String k) => _label(sw, k)).join(', ')}.\n'
          '${sw ? 'Yataanza $from; ya zamani yanabaki kwenye historia. Andika sababu (mfano: uamuzi wa kikao).' : "They start $from; the old values stay in the history. Write the reason (e.g. the meeting's decision)."}',
      yes: sw ? 'Hifadhi' : 'Save',
      tone: GroupTone.positive,
    );
    if (reason == null || !mounted) return;
    setState(() => _busy = true);
    try {
      final Map<String, dynamic> data = await widget.api.saveSettings(
        changes,
        reason: reason,
        effectiveFrom: _from == null ? null : '${_from!.year.toString().padLeft(4, '0')}-${_from!.month.toString().padLeft(2, '0')}-${_from!.day.toString().padLeft(2, '0')}',
      );
      if (!mounted) return;
      setState(() {
        _fill(data);
        _busy = false;
        _from = null;
      });
      ThemeConstants.showSuccessSnackBar(context, sw ? 'Mipangilio imehifadhiwa.' : 'Settings saved.');
    } on Exception catch (e) {
      if (!mounted) return;
      setState(() => _busy = false);
      ThemeConstants.showErrorSnackBar(context, readableErrorMessage(e));
    }
  }

  Widget _money(final TextEditingController c, final String label, final Key key) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: TextField(
          key: key,
          controller: c,
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          inputFormatters: <TextInputFormatter>[FilteringTextInputFormatter.allow(RegExp(r'[0-9.]'))],
          style: const TextStyle(color: Colors.white),
          decoration: ThemeConstants.darkField(label),
        ),
      );

  @override
  Widget build(final BuildContext context) {
    final bool sw = context.watch<LocalizationService>().isSwahili;
    return Scaffold(
      backgroundColor: ThemeConstants.primaryBlue,
      appBar: ThemeConstants.buildAppBar(sw ? 'Mipangilio ya kikundi' : 'Group settings', flat: true),
      body: SafeArea(
        child: _loading
            ? const Center(child: CircularProgressIndicator())
            : _error != null
                ? GroupEmpty(_error!)
                : ListView(
                    padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
                    children: joinGlowCards(<Widget>[
                      GlowCard(
                        title: sw ? 'Ada na hisa' : 'Fees and shares',
                        children: <Widget>[
                          _money(_joining, _label(sw, 'joining_fee'), const Key('grp_set_joining')),
                          _money(_shares, _label(sw, 'share_amount'), const Key('grp_set_shares')),
                          Text(_label(sw, 'shares_required_for'), style: const TextStyle(color: Colors.white70)),
                          Wrap(spacing: 8, children: <Widget>[
                            for (final String v in const <String>['none', 'loans', 'membership'])
                              ChoiceChip(
                                key: Key('grp_set_sharesfor_$v'),
                                label: Text(_sharesForLabel(sw, v)),
                                selected: _sharesFor == v,
                                onSelected: (_) => setState(() => _sharesFor = v),
                              ),
                          ]),
                        ],
                      ),
                      GlowCard(
                        title: sw ? 'Mikopo na namba' : 'Loans and numbers',
                        children: <Widget>[
                          _money(_multiplier, _label(sw, 'loan_multiplier'), const Key('grp_set_multiplier')),
                          Padding(
                            padding: const EdgeInsets.symmetric(vertical: 6),
                            child: TextField(
                              key: const Key('grp_set_prefix'),
                              controller: _prefix,
                              maxLength: 8,
                              textCapitalization: TextCapitalization.characters,
                              style: const TextStyle(color: Colors.white),
                              decoration: ThemeConstants.darkField(_label(sw, 'member_prefix'), helper: sw ? 'Mfano: MEG → MEG-0001' : 'e.g. MEG → MEG-0001'),
                            ),
                          ),
                        ],
                      ),
                      GlowCard(
                        title: sw ? 'Masharti ya mikopo' : 'Loan terms',
                        children: <Widget>[
                          _money(_rate, _label(sw, 'loan_interest_rate'), const Key('grp_set_rate')),
                          Text(_label(sw, 'loan_interest_method'), style: const TextStyle(color: Colors.white70)),
                          Wrap(spacing: 8, children: <Widget>[
                            for (final String m in const <String>['flat', 'reducing'])
                              ChoiceChip(
                                key: Key('grp_set_method_$m'),
                                label: Text(interestMethodLabel(sw: sw, method: m)),
                                selected: _method == m,
                                onSelected: (_) => setState(() => _method = m),
                              ),
                          ]),
                          if (_rate.text.trim().isEmpty || _method.isEmpty)
                            Text(
                              sw ? 'Hadi riba na njia yake viwekwe, hakuna anayeweza kuomba mkopo.' : 'Until the rate and the method are set, nobody can apply for a loan.',
                              key: const Key('grp_set_terms_missing'),
                              style: const TextStyle(color: ThemeConstants.warningAmber, fontSize: 12),
                            ),
                          Padding(
                            padding: const EdgeInsets.symmetric(vertical: 6),
                            child: RepaymentTile(
                              every: _repay,
                              days: _repayDays,
                              onTap: () async {
                                final (String, int)? picked = await showRepaymentPicker(context, every: _repay, days: _repayDays);
                                if (picked != null) {
                                  setState(() {
                                    _repay = picked.$1;
                                    _repayDays = picked.$2;
                                  });
                                }
                              },
                            ),
                          ),
                          _money(_maxMonths, _label(sw, 'loan_max_months'), const Key('grp_set_max_months')),
                          _money(_guarantors, _label(sw, 'loan_guarantors'), const Key('grp_set_guarantors')),
                        ],
                      ),
                      GlowCard(
                        title: _label(sw, 'hire_days_rule'),
                        children: <Widget>[
                          Padding(
                            key: const Key('grp_set_days_rule'),
                            padding: const EdgeInsets.symmetric(vertical: 4),
                            child: Text(
                              sw
                                  ? 'Kila ukodishaji lazima uwe na tarehe ya kuchukua na ya kurudisha. Gharama ya kuchelewa huhesabiwa kuanzia usiku unaofuata siku ya kurudisha, na inaendelea kila usiku hadi kitu kirudishwe.'
                                  : 'Every hire must have a collection date and a return date. Lateness is charged from the night after the return day, and keeps counting every night until the item is back.',
                              style: const TextStyle(color: Colors.white70, height: 1.35),
                            ),
                          ),
                        ],
                      ),
                      GlowCard(
                        title: _label(sw, 'payment_instructions'),
                        children: <Widget>[
                          // The methods and where to pay for each are chosen on their own screen.
                          ListTile(
                            key: const Key('grp_set_paymethods'),
                            contentPadding: EdgeInsets.zero,
                            leading: const Icon(Icons.account_balance_wallet_rounded, color: ThemeConstants.invAccent),
                            title: Text(sw ? 'Njia za malipo na namba' : 'Payment methods and numbers', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700)),
                            subtitle: Text(sw ? 'Benki, M-Pesa, Mixx by Yas, HaloPesa, Airtel Money' : 'Bank, M-Pesa, Mixx by Yas, HaloPesa, Airtel Money', style: const TextStyle(color: Colors.white54, fontSize: 12)),
                            trailing: const Icon(Icons.chevron_right, color: Colors.white38),
                            onTap: () => Navigator.push<void>(context, MaterialPageRoute<void>(builder: (_) => PaymentMethodsScreen(api: widget.api))),
                          ),
                          TextField(
                            key: const Key('grp_set_instructions'),
                            controller: _instructions,
                            maxLines: 4,
                            minLines: 2,
                            maxLength: 255,
                            style: const TextStyle(color: Colors.white),
                            decoration: ThemeConstants.darkField(
                              sw ? 'Namba ya M-Pesa, akaunti ya benki ...' : 'M-Pesa number, bank account ...',
                              helper: sw ? 'Wanachama wanaiona wanapolipa.' : 'Members see it when they pay.',
                            ),
                          ),
                        ],
                      ),
                      GlowCard(
                        title: sw ? 'Ujumbe kwa wanachama' : 'Texts to members',
                        children: <Widget>[
                          SwitchListTile(
                            key: const Key('grp_set_reminders'),
                            contentPadding: EdgeInsets.zero,
                            value: _reminders,
                            onChanged: (final bool v) => setState(() => _reminders = v),
                            title: Text(_label(sw, 'sms_reminders'), style: const TextStyle(color: Colors.white)),
                            subtitle: Text(
                              sw ? 'Mchango ukikaribia (siku 3), ukipita muda, na siku ya ahadi. Inatumia SMS za kikundi.' : "A contribution due in 3 days, overdue, and a promise's day. Uses the group's SMS.",
                              style: const TextStyle(color: Colors.white60, fontSize: 12),
                            ),
                          ),
                          SwitchListTile(
                            key: const Key('grp_set_amounts'),
                            contentPadding: EdgeInsets.zero,
                            value: _amounts,
                            onChanged: _reminders ? (final bool v) => setState(() => _amounts = v) : null,
                            title: Text(_label(sw, 'sms_show_amounts'), style: TextStyle(color: _reminders ? Colors.white : Colors.white38)),
                            subtitle: Text(
                              sw ? 'Bila hivi, ujumbe hautaji kiasi (simu inaweza kusomwa na wengine).' : 'Off: texts name no amount (a phone may be read by others).',
                              style: const TextStyle(color: Colors.white60, fontSize: 12),
                            ),
                          ),
                        ],
                      ),
                      GlowCard(
                        children: <Widget>[
                          ListTile(
                            key: const Key('grp_set_from'),
                            contentPadding: EdgeInsets.zero,
                            leading: const Icon(Icons.event_outlined, color: Colors.white54),
                            title: Text(sw ? 'Yanaanza' : 'They start', style: const TextStyle(color: Colors.white70)),
                            trailing: Text(_from == null ? (sw ? 'Leo' : 'Today') : dateLabel(_from!.toIso8601String()), style: const TextStyle(color: Colors.white)),
                            onTap: () async {
                              final DateTime now = DateTime.now();
                              final DateTime? d = await showDatePicker(context: context, initialDate: _from ?? now, firstDate: DateTime(now.year, now.month, now.day), lastDate: DateTime(now.year + 3));
                              if (d != null) setState(() => _from = d);
                            },
                          ),
                          FilledButton.icon(
                            key: const Key('grp_set_save'),
                            style: FilledButton.styleFrom(backgroundColor: ThemeConstants.successGreen, padding: const EdgeInsets.symmetric(vertical: 14)),
                            onPressed: _busy ? null : _save,
                            icon: const Icon(Icons.save_rounded),
                            label: Text(sw ? 'Hifadhi' : 'Save'),
                          ),
                        ],
                      ),
                      if (_history.isNotEmpty)
                        GlowCard(
                          title: sw ? 'Historia ya mabadiliko' : 'History of changes',
                          children: <Widget>[
                            for (final Map<String, dynamic> h in _history)
                              Text(
                                '${dateLabel('${h['effective_from']}')} · ${_label(sw, '${h['key']}')}: '
                                '${h['key'] == 'hire_days_rule' ? (h['value'] == 'between' ? (sw ? 'Usiku kati yake tu' : 'Only the nights between') : (sw ? 'Siku zote mbili' : 'Both days')) : h['key'] == 'loan_interest_method' ? interestMethodLabel(sw: sw, method: '${h['value'] ?? ''}') : h['key'] == 'shares_required_for' ? _sharesForLabel(sw, '${h['value']}') : (h['value'] == 'on' ? (sw ? 'Imewashwa' : 'On') : h['value'] == 'off' ? (sw ? 'Imezimwa' : 'Off') : _plain(h['value']))}'
                                '${h['reason'] == null ? '' : ' · ${h['reason']}'}${h['changed_by_name'] == null ? '' : ' · ${h['changed_by_name']}'}',
                                style: const TextStyle(color: Colors.white70, fontSize: 12),
                              ),
                          ],
                        ),
                    ]),
                  ),
      ),
    );
  }
}

/// Who holds each office now, with what the office is for.
class GroupOfficesScreen extends StatefulWidget {
  const GroupOfficesScreen({required this.api, super.key});

  final GroupsApi api;

  @override
  State<GroupOfficesScreen> createState() => _GroupOfficesScreenState();
}

class _GroupOfficesScreenState extends State<GroupOfficesScreen> {
  List<GroupMember> _holders = const <GroupMember>[];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    try {
      final GroupMemberPage page = await widget.api.members(office: 'any');
      if (mounted) {
        setState(() {
          _holders = page.members;
          _loading = false;
        });
      }
    } on Exception catch (e) {
      if (mounted) {
        setState(() {
          _error = readableErrorMessage(e);
          _loading = false;
        });
      }
    }
  }

  @override
  Widget build(final BuildContext context) {
    final bool sw = context.watch<LocalizationService>().isSwahili;
    return Scaffold(
      backgroundColor: ThemeConstants.primaryBlue,
      appBar: ThemeConstants.buildAppBar(sw ? 'Uongozi' : 'Management', flat: true),
      body: SafeArea(
        child: _loading
            ? const Center(child: CircularProgressIndicator())
            : _error != null
                ? GroupEmpty(_error!)
                : ListView(
                    padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
                    children: joinGlowCards(<Widget>[
                      GlowListCard(
                        dividerKey: 'grp_offices_div',
                        padding: const EdgeInsets.symmetric(horizontal: 4),
                        children: <Widget>[
                          for (final String o in groupOffices)
                            ListTile(
                              key: Key('grp_office_$o'),
                              title: Text(officeLabel(sw: sw, office: o), style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700)),
                              subtitle: Text(officeDuty(sw: sw, office: o), style: const TextStyle(color: Colors.white60, fontSize: 12)),
                              trailing: Text(
                                _holders.where((final GroupMember m) => m.office == o).map((final GroupMember m) => m.fullName).join('\n').ifEmpty(sw ? 'Wazi' : 'Vacant'),
                                textAlign: TextAlign.end,
                                style: TextStyle(
                                  color: _holders.any((final GroupMember m) => m.office == o) ? Colors.white : ThemeConstants.warningAmber,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ),
                        ],
                      ),
                    ]),
                  ),
      ),
    );
  }
}

extension on String {
  String ifEmpty(final String other) => isEmpty ? other : this;
}

/// The group's activity log: who did what, newest first, a page at a time.
class GroupActivityScreen extends StatefulWidget {
  const GroupActivityScreen({required this.api, super.key});

  final GroupsApi api;

  @override
  State<GroupActivityScreen> createState() => _GroupActivityScreenState();
}

class _GroupActivityScreenState extends State<GroupActivityScreen> {
  final List<Map<String, dynamic>> _entries = <Map<String, dynamic>>[];
  bool _loading = true;
  bool _hasMore = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load({final bool more = false}) async {
    setState(() => _loading = true);
    try {
      final int? before = more && _entries.isNotEmpty ? (_entries.last['id'] as num?)?.toInt() : null;
      final List<Map<String, dynamic>> got = await widget.api.activity(before: before);
      if (!mounted) return;
      setState(() {
        if (!more) _entries.clear();
        _entries.addAll(got);
        _hasMore = got.length >= 50;
        _loading = false;
      });
    } on Exception catch (e) {
      if (mounted) {
        setState(() {
          _error = readableErrorMessage(e);
          _loading = false;
        });
      }
    }
  }

  @override
  Widget build(final BuildContext context) {
    final bool sw = context.watch<LocalizationService>().isSwahili;
    return Scaffold(
      backgroundColor: ThemeConstants.primaryBlue,
      appBar: ThemeConstants.buildAppBar(sw ? 'Kumbukumbu za shughuli' : 'Activity log', flat: true),
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: _load,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
            children: joinGlowCards(<Widget>[
              if (_error != null) GroupEmpty(_error!),
              if (!_loading && _error == null && _entries.isEmpty) GroupEmpty(sw ? 'Bado hakuna shughuli.' : 'Nothing done yet.'),
              if (_entries.isNotEmpty)
                GlowListCard(
                  dividerKey: 'grp_activity_div',
                  children: <Widget>[
                    for (final Map<String, dynamic> e in _entries)
                      Column(crossAxisAlignment: CrossAxisAlignment.start, children: <Widget>[
                        Text(activityLabel(sw: sw, action: '${e['action'] ?? ''}'), style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700)),
                        Text('${e['summary'] ?? ''}', style: const TextStyle(color: Colors.white70, fontSize: 12)),
                        const SizedBox(height: 2),
                        Text('${dateLabel('${e['created_at'] ?? ''}')} · ${e['by_name'] ?? '-'}', style: const TextStyle(color: Colors.white60, fontSize: 12)),
                      ]),
                  ],
                ),
              if (_loading) const Padding(padding: EdgeInsets.all(16), child: Center(child: CircularProgressIndicator())),
              if (_hasMore && !_loading)
                TextButton(
                  onPressed: () => _load(more: true),
                  child: Text(LocalizationService.instance.translate('list_show_more'), style: const TextStyle(color: ThemeConstants.primaryOrange)),
                ),
            ]),
          ),
        ),
      ),
    );
  }
}

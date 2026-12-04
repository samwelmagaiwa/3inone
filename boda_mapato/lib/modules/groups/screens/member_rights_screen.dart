import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../../constants/theme_constants.dart';
import '../../../services/localization_service.dart';
import '../../../utils/server_message.dart';
import '../../inventory/screens/widgets/glow_list_card.dart';
import '../models/group_models.dart';
import '../services/groups_api.dart';
import 'groups_text.dart';

/// A right: its key, and its words in the language chosen.
typedef GroupRight = (String, String Function(bool sw));

/// An area of rights: its key, its name in the language chosen, and its rights.
typedef GroupRightArea = (String, String Function(bool sw), List<GroupRight>);

/// Every right a leader can hold, in the areas this screen shows them in (the same list as the web's core/groups/rights.ts and the
/// server's GroupOffices::RIGHTS), each with its words in Swahili and in English.
final List<GroupRightArea> groupRightAreas = <GroupRightArea>[
  ('members', (final bool sw) => sw ? 'Wanachama' : 'Members', <GroupRight>[
    ('view_members', (final bool sw) => sw ? 'Kuona wanachama' : 'See members'),
    ('manage_members', (final bool sw) => sw ? 'Kuongeza na kubadili wanachama' : 'Add and edit members'),
    ('approve_members', (final bool sw) => sw ? 'Kuidhinisha, kusimamisha au kuondoa wanachama' : 'Approve, suspend or remove members'),
    ('view_sensitive', (final bool sw) => sw ? 'Kuona NIDA na taarifa binafsi' : 'See NIDA and private details'),
    ('manage_offices', (final bool sw) => sw ? 'Kutoa nafasi za uongozi na ruhusa' : 'Give management roles and permissions'),
  ]),
  ('money', (final bool sw) => sw ? 'Fedha' : 'Money', <GroupRight>[
    ('view_finance', (final bool sw) => sw ? 'Kuona fedha za kikundi' : "See the group's money"),
    ('record_payments', (final bool sw) => sw ? 'Kurekodi malipo' : 'Record payments'),
    ('verify_payments', (final bool sw) => sw ? 'Kuhakiki malipo' : 'Verify payments'),
    ('reverse_payments', (final bool sw) => sw ? 'Kurudisha malipo yaliyokosewa' : 'Reverse payments made by mistake'),
    ('verify_own_payments', (final bool sw) => sw ? 'Kuthibitisha malipo aliyoyaingiza mwenyewe au yake mwenyewe' : 'Verify payments they recorded themselves, or their own'),
    ('correct_records', (final bool sw) => sw ? 'Kubadilisha au kufuta malipo, michango na madeni yaliyokosewa' : 'Change or delete payments, contributions and charges entered by mistake'),
    ('record_payouts', (final bool sw) => sw ? 'Kurekodi fedha zilizotolewa' : 'Record money paid out'),
    ('manage_payment_methods', (final bool sw) => sw ? 'Namba za kulipia' : 'Payment numbers'),
  ]),
  ('contributions', (final bool sw) => sw ? 'Michango' : 'Contributions', <GroupRight>[
    ('manage_contributions', (final bool sw) => sw ? 'Kuweka na kuitisha michango' : 'Set and raise contributions'),
    ('grant_exemptions', (final bool sw) => sw ? 'Kumpa mwanachama udhuru wa mchango' : 'Excuse a member from a contribution'),
  ]),
  ('loans', (final bool sw) => sw ? 'Mikopo' : 'Loans', <GroupRight>[
    ('view_loans', (final bool sw) => sw ? 'Kuona mikopo' : 'See loans'),
    ('recommend_loans', (final bool sw) => sw ? 'Kupendekeza mikopo' : 'Recommend loans'),
    ('approve_loans', (final bool sw) => sw ? 'Kuidhinisha mikopo' : 'Approve loans'),
  ]),
  ('welfare', (final bool sw) => sw ? 'Msaada' : 'Welfare', <GroupRight>[
    ('view_benefits', (final bool sw) => sw ? 'Kuona maombi ya msaada' : 'See welfare requests'),
    ('approve_benefits', (final bool sw) => sw ? 'Kuamua maombi ya msaada' : 'Decide welfare requests'),
  ]),
  ('spending', (final bool sw) => sw ? 'Matumizi' : 'Spending', <GroupRight>[
    ('request_expenses', (final bool sw) => sw ? 'Kuomba matumizi ya kikundi' : 'Request group spending'),
    ('view_expenses', (final bool sw) => sw ? 'Kuona matumizi ya kikundi' : 'See group spending'),
    ('approve_expenses', (final bool sw) => sw ? 'Kuidhinisha matumizi ya kikundi' : 'Approve group spending'),
  ]),
  ('assets', (final bool sw) => sw ? 'Mali' : 'Assets', <GroupRight>[
    ('manage_assets', (final bool sw) => sw ? 'Kusimamia mali na ukodishaji' : 'Look after assets and hire'),
    ('decide_hire_charges', (final bool sw) => sw ? 'Kuamua gharama za uharibifu wa mali' : 'Decide hire damage charges'),
  ]),
  ('dividends', (final bool sw) => sw ? 'Gawio' : 'Dividends', <GroupRight>[
    ('prepare_dividends', (final bool sw) => sw ? 'Kuandaa gawio' : 'Prepare dividends'),
    ('approve_dividends', (final bool sw) => sw ? 'Kuidhinisha gawio' : 'Approve dividends'),
  ]),
  ('meetings', (final bool sw) => sw ? 'Vikao na matangazo' : 'Meetings and notices', <GroupRight>[
    ('call_meetings', (final bool sw) => sw ? 'Kuitisha vikao' : 'Call meetings'),
    ('record_meetings', (final bool sw) => sw ? 'Kurekodi vikao na kumbukumbu' : 'Record meetings and minutes'),
    ('approve_minutes', (final bool sw) => sw ? 'Kuidhinisha kumbukumbu za vikao' : 'Approve minutes'),
    ('post_announcements', (final bool sw) => sw ? 'Kutoa matangazo' : 'Post notices'),
    ('send_texts', (final bool sw) => sw ? 'Kutuma ujumbe mfupi (SMS)' : 'Send text messages'),
  ]),
  ('projects', (final bool sw) => sw ? 'Miradi' : 'Projects', <GroupRight>[
    ('view_projects', (final bool sw) => sw ? 'Kuona miradi' : 'See projects'),
    ('manage_projects', (final bool sw) => sw ? 'Kuendesha miradi' : 'Run projects'),
    ('recommend_projects', (final bool sw) => sw ? 'Kupendekeza miradi' : 'Recommend projects'),
    ('approve_projects', (final bool sw) => sw ? 'Kuidhinisha miradi' : 'Approve projects'),
  ]),
  ('votings', (final bool sw) => sw ? 'Kura' : 'Voting', <GroupRight>[
    ('manage_votings', (final bool sw) => sw ? 'Kuendesha kura' : 'Run votes'),
    ('publish_voting_results', (final bool sw) => sw ? 'Kutangaza matokeo ya kura' : 'Publish vote results'),
    ('view_voting_reports', (final bool sw) => sw ? 'Kuona ripoti za kura' : 'See vote reports'),
  ]),
  ('settings', (final bool sw) => sw ? 'Mipangilio' : 'Settings', <GroupRight>[
    ('manage_settings', (final bool sw) => sw ? 'Kubadili kanuni na ada za kikundi' : "Change the group's rules and fees"),
    ('view_audit', (final bool sw) => sw ? 'Kuona historia ya mabadiliko' : 'See the history of changes'),
  ]),
];

/// One leader's permissions: the management role gives its own; whoever gives roles may add to them or take some away for this leader
/// alone. A right the person choosing does not hold cannot be switched on (the server refuses it too).
class MemberRightsScreen extends StatefulWidget {
  const MemberRightsScreen({required this.api, required this.me, required this.member, super.key});

  final GroupsApi api;
  final GroupMe me;
  final GroupMember member;

  @override
  State<MemberRightsScreen> createState() => _MemberRightsScreenState();
}

class _MemberRightsScreenState extends State<MemberRightsScreen> {
  late Set<String> _on = widget.member.rights.toSet();
  bool _busy = false;

  Set<String> get _fromRole => widget.member.officeRights.toSet();

  bool get _changed {
    final Set<String> now = widget.member.rights.toSet();
    return now.length != _on.length || _on.any((final String r) => !now.contains(r));
  }

  Future<void> _save() async {
    final bool sw = context.read<LocalizationService>().isSwahili;
    setState(() => _busy = true);
    try {
      await widget.api.setRights(widget.member.id, _on.toList());
      if (!mounted) return;
      ThemeConstants.showSuccessSnackBar(context, sw ? 'Ruhusa zimehifadhiwa.' : 'Permissions saved.');
      Navigator.pop(context, true);
    } on Exception catch (e) {
      if (mounted) ThemeConstants.showErrorSnackBar(context, readableErrorMessage(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(final BuildContext context) {
    final bool sw = context.watch<LocalizationService>().isSwahili;
    final GroupMember m = widget.member;
    return Scaffold(
      backgroundColor: ThemeConstants.primaryBlue,
      appBar: ThemeConstants.buildAppBar(sw ? 'Ruhusa za kiongozi' : 'Leader permissions', flat: true),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 32),
          children: <Widget>[
            Text('${m.fullName} · ${officeLabel(sw: sw, office: m.office)}', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 16)),
            const SizedBox(height: 4),
            Text(
              sw
                  ? 'Nafasi ya uongozi inatoa ruhusa zake; unaweza kumwongezea au kumpunguzia kiongozi huyu peke yake. Ruhusa ${_on.length}.'
                  : 'The management role gives its permissions; you can add to them or take some away for this leader alone. ${_on.length} permissions.',
              style: const TextStyle(color: Colors.white70, fontSize: 12),
            ),
            const SizedBox(height: 12),
            ...joinGlowCards(<Widget>[
              for (final (String area, String Function(bool) areaName, List<GroupRight> rights) in groupRightAreas)
                GlowCard(
                  key: Key('grp_perm_area_$area'),
                  title: areaName(sw),
                  dividerKey: 'grp_perm_div',
                  children: <Widget>[
                    for (final (String r, String Function(bool) rName) in rights)
                      SwitchListTile(
                        key: Key('grp_perm_$r'),
                        contentPadding: EdgeInsets.zero,
                        title: Text(rName(sw), style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600)),
                        subtitle: Text(
                          _on.contains(r) && !_fromRole.contains(r)
                              ? (sw ? 'Imeongezwa' : 'Added')
                              : !_on.contains(r) && _fromRole.contains(r)
                                  ? (sw ? 'Imeondolewa' : 'Taken away')
                                  : _fromRole.contains(r)
                                      ? (sw ? 'Kutoka nafasi yake' : 'From the role')
                                      : (widget.me.can(r) || widget.me.isOwner ? '' : (sw ? 'Huna ruhusa hii, huwezi kuitoa' : 'You do not hold this, so you cannot give it')),
                          style: TextStyle(
                            color: _on.contains(r) && !_fromRole.contains(r)
                                ? ThemeConstants.successGreen
                                : !_on.contains(r) && _fromRole.contains(r)
                                    ? ThemeConstants.errorText
                                    : Colors.white54,
                            fontSize: 12,
                          ),
                        ),
                        value: _on.contains(r),
                        // switching ON needs the right yourself; switching OFF is always allowed
                        onChanged: !_on.contains(r) && !(widget.me.can(r) || widget.me.isOwner)
                            ? null
                            : (final bool v) => setState(() {
                                  _on = <String>{..._on};
                                  if (v) {
                                    _on.add(r);
                                  } else {
                                    _on.remove(r);
                                  }
                                }),
                      ),
                  ],
                ),
            ]),
            const SizedBox(height: 8),
            Row(
              children: <Widget>[
                Expanded(
                  child: OutlinedButton(
                    key: const Key('grp_perm_reset'),
                    style: OutlinedButton.styleFrom(foregroundColor: Colors.white, side: const BorderSide(color: Colors.white38), padding: const EdgeInsets.symmetric(vertical: 14)),
                    onPressed: _busy ? null : () => setState(() => _on = _fromRole),
                    child: Text(sw ? 'Rudisha za nafasi' : 'Back to the role'),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: FilledButton.icon(
                    key: const Key('grp_perm_save'),
                    style: FilledButton.styleFrom(backgroundColor: ThemeConstants.successGreen, padding: const EdgeInsets.symmetric(vertical: 14)),
                    onPressed: _busy || !_changed ? null : _save,
                    icon: const Icon(Icons.save_rounded),
                    label: Text(sw ? 'Hifadhi ruhusa' : 'Save permissions'),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

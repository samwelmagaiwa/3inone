import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../../constants/theme_constants.dart';
import '../../../services/localization_service.dart';
import '../../../utils/server_message.dart';
import '../../inventory/screens/widgets/glow_list_card.dart';
import '../models/group_models.dart';
import '../services/groups_api.dart';
import 'groups_text.dart';

/// Every right a leader can hold, in the areas this screen shows them in (the same list as the web's core/groups/rights.ts and the
/// server's GroupOffices::RIGHTS). Each right is [key, Swahili, English].
const List<(String, String, String, List<(String, String, String)>)> groupRightAreas = <(String, String, String, List<(String, String, String)>)>[
  ('members', 'Wanachama', 'Members', <(String, String, String)>[
    ('view_members', 'Kuona wanachama', 'See members'),
    ('manage_members', 'Kuongeza na kubadili wanachama', 'Add and edit members'),
    ('approve_members', 'Kuidhinisha, kusimamisha au kuondoa wanachama', 'Approve, suspend or remove members'),
    ('view_sensitive', 'Kuona NIDA na taarifa binafsi', 'See NIDA and private details'),
    ('manage_offices', 'Kutoa nafasi za uongozi na ruhusa', 'Give management roles and permissions'),
  ]),
  ('money', 'Fedha', 'Money', <(String, String, String)>[
    ('view_finance', 'Kuona fedha za kikundi', "See the group's money"),
    ('record_payments', 'Kurekodi malipo', 'Record payments'),
    ('verify_payments', 'Kuhakiki malipo', 'Verify payments'),
    ('reverse_payments', 'Kurudisha malipo yaliyokosewa', 'Reverse payments made by mistake'),
    ('record_payouts', 'Kurekodi fedha zilizotolewa', 'Record money paid out'),
    ('manage_payment_methods', 'Namba za kulipia', 'Payment numbers'),
  ]),
  ('contributions', 'Michango', 'Contributions', <(String, String, String)>[
    ('manage_contributions', 'Kuweka na kuitisha michango', 'Set and raise contributions'),
    ('grant_exemptions', 'Kumpa mwanachama udhuru wa mchango', 'Excuse a member from a contribution'),
  ]),
  ('loans', 'Mikopo', 'Loans', <(String, String, String)>[
    ('view_loans', 'Kuona mikopo', 'See loans'),
    ('recommend_loans', 'Kupendekeza mikopo', 'Recommend loans'),
    ('approve_loans', 'Kuidhinisha mikopo', 'Approve loans'),
  ]),
  ('welfare', 'Msaada', 'Welfare', <(String, String, String)>[
    ('view_benefits', 'Kuona maombi ya msaada', 'See welfare requests'),
    ('approve_benefits', 'Kuamua maombi ya msaada', 'Decide welfare requests'),
  ]),
  ('spending', 'Matumizi', 'Spending', <(String, String, String)>[
    ('request_expenses', 'Kuomba matumizi ya kikundi', 'Request group spending'),
    ('view_expenses', 'Kuona matumizi ya kikundi', 'See group spending'),
    ('approve_expenses', 'Kuidhinisha matumizi ya kikundi', 'Approve group spending'),
  ]),
  ('assets', 'Mali', 'Assets', <(String, String, String)>[
    ('manage_assets', 'Kusimamia mali na ukodishaji', 'Look after assets and hire'),
    ('decide_hire_charges', 'Kuamua gharama za uharibifu wa mali', 'Decide hire damage charges'),
  ]),
  ('dividends', 'Gawio', 'Dividends', <(String, String, String)>[
    ('prepare_dividends', 'Kuandaa gawio', 'Prepare dividends'),
    ('approve_dividends', 'Kuidhinisha gawio', 'Approve dividends'),
  ]),
  ('meetings', 'Vikao na matangazo', 'Meetings and notices', <(String, String, String)>[
    ('call_meetings', 'Kuitisha vikao', 'Call meetings'),
    ('record_meetings', 'Kurekodi vikao na kumbukumbu', 'Record meetings and minutes'),
    ('approve_minutes', 'Kuidhinisha kumbukumbu za vikao', 'Approve minutes'),
    ('post_announcements', 'Kutoa matangazo', 'Post notices'),
    ('send_texts', 'Kutuma ujumbe mfupi (SMS)', 'Send text messages'),
  ]),
  ('projects', 'Miradi', 'Projects', <(String, String, String)>[
    ('view_projects', 'Kuona miradi', 'See projects'),
    ('manage_projects', 'Kuendesha miradi', 'Run projects'),
    ('recommend_projects', 'Kupendekeza miradi', 'Recommend projects'),
    ('approve_projects', 'Kuidhinisha miradi', 'Approve projects'),
  ]),
  ('votings', 'Kura', 'Voting', <(String, String, String)>[
    ('manage_votings', 'Kuendesha kura', 'Run votes'),
    ('publish_voting_results', 'Kutangaza matokeo ya kura', 'Publish vote results'),
    ('view_voting_reports', 'Kuona ripoti za kura', 'See vote reports'),
  ]),
  ('settings', 'Mipangilio', 'Settings', <(String, String, String)>[
    ('manage_settings', 'Kubadili kanuni na ada za kikundi', "Change the group's rules and fees"),
    ('view_audit', 'Kuona historia ya mabadiliko', 'See the history of changes'),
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
              for (final (String area, String areaSw, String areaEn, List<(String, String, String)> rights) in groupRightAreas)
                GlowCard(
                  key: Key('grp_perm_area_$area'),
                  title: sw ? areaSw : areaEn,
                  dividerKey: 'grp_perm_div',
                  children: <Widget>[
                    for (final (String r, String rSw, String rEn) in rights)
                      SwitchListTile(
                        key: Key('grp_perm_$r'),
                        contentPadding: EdgeInsets.zero,
                        title: Text(sw ? rSw : rEn, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600)),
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

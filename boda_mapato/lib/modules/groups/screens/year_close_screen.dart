import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../../constants/theme_constants.dart';
import '../../../services/localization_service.dart';
import '../../../utils/server_message.dart';
import '../../inventory/screens/widgets/glow_list_card.dart';
import '../models/group_models.dart';
import '../services/groups_api.dart';
import 'groups_text.dart';
import 'widgets/groups_ui.dart';

/// Year close (kufunga mwaka): the group's years, newest first. A year is closed by the chair once it has ended (from its December) and
/// nothing of it waits for verification; its figures are kept and nothing more can be recorded on its days. The next year is then the open
/// one, and debts not paid carry on into it. Only the business owner opens the latest closed year again, with the reason.
class GroupYearsScreen extends StatefulWidget {
  const GroupYearsScreen({required this.api, required this.me, super.key});

  final GroupsApi api;
  final GroupMe me;

  @override
  State<GroupYearsScreen> createState() => _GroupYearsScreenState();
}

class _GroupYearsScreenState extends State<GroupYearsScreen> {
  List<GroupYear> _years = const <GroupYear>[];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final List<GroupYear> got = await widget.api.years();
      if (!mounted) return;
      setState(() {
        _years = got;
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

  static String _why(final bool sw, final String? code) => switch (code) {
        'pending_in_year' => sw ? 'Kuna malipo ya mwaka huu yanayosubiri uthibitisho; yathibitishe au uyakatae kwanza.' : 'Payments of this year are waiting for verification; verify or turn them down first.',
        'close_earlier_first' => sw ? 'Funga kwanza mwaka uliotangulia.' : 'Close the year before it first.',
        'already_closed' => sw ? 'Mwaka huu tayari umefungwa.' : 'This year is already closed.',
        _ => sw ? 'Mwaka unaendelea; unafungwa kuanzia Desemba yake.' : 'The year is running; it can be closed from its December.',
      };

  Future<void> _act(final GroupYear y) async {
    final bool sw = context.read<LocalizationService>().isSwahili;
    final String? picked = await groupActions(context, title: '${y.year}', actions: <GroupSheetAction>[
      GroupSheetAction(icon: Icons.table_chart_outlined, label: sw ? 'Angalia hesabu za mwaka' : "See the year's figures", value: 'view'),
      if (!y.closed && widget.me.can('manage_settings'))
        GroupSheetAction(icon: Icons.lock_rounded, label: sw ? 'Funga mwaka' : 'Close the year', value: 'close', tone: GroupTone.positive),
      if (y.canReopen && widget.me.isOwner) GroupSheetAction(icon: Icons.lock_open_rounded, label: sw ? 'Fungua mwaka tena' : 'Open the year again', value: 'reopen', tone: GroupTone.danger),
    ]);
    if (picked == null || !mounted) return;
    try {
      switch (picked) {
        case 'view':
          final Map<String, dynamic> summary = y.summary ?? await widget.api.yearSummary(y.year);
          if (!mounted) return;
          await Navigator.push<void>(context, MaterialPageRoute<void>(builder: (_) => _YearFiguresScreen(year: y.year, summary: summary)));
        case 'close':
          if (!y.canClose) {
            ThemeConstants.showErrorSnackBar(context, _why(sw, y.blockedBy));
            return;
          }
          final bool ok = await groupConfirm(
            context,
            title: sw ? 'Funga mwaka ${y.year}?' : 'Close ${y.year}?',
            message: sw
                ? 'Hesabu zake zitahifadhiwa na hakuna kitakachorekodiwa tena kwa tarehe zake. Madeni ambayo hayajalipwa yanaendelea mwaka ${y.year + 1}.'
                : 'Its figures are kept and nothing more can be recorded on its days. Debts not paid carry on into ${y.year + 1}.',
            yes: sw ? 'Funga' : 'Close',
            tone: GroupTone.positive,
          );
          if (!ok) return;
          await widget.api.closeYear(y.year);
          if (!mounted) return;
          ThemeConstants.showSuccessSnackBar(context, sw ? 'Mwaka ${y.year} umefungwa.' : '${y.year} is closed.');
          await _load();
        case 'reopen':
          final String? reason = await groupReason(context, title: sw ? 'Fungua mwaka ${y.year} tena?' : 'Open ${y.year} again?', message: sw ? 'Andika sababu (itahifadhiwa).' : 'Write the reason (it is kept).', yes: sw ? 'Fungua' : 'Open');
          if (reason == null || reason.trim().length < 3) return;
          await widget.api.reopenYear(y.year, reason.trim());
          if (!mounted) return;
          ThemeConstants.showSuccessSnackBar(context, sw ? 'Mwaka umefunguliwa tena.' : 'The year is open again.');
          await _load();
      }
    } on Exception catch (e) {
      if (mounted) ThemeConstants.showErrorSnackBar(context, readableErrorMessage(e));
    }
  }

  @override
  Widget build(final BuildContext context) {
    final bool sw = context.watch<LocalizationService>().isSwahili;
    return Scaffold(
      backgroundColor: ThemeConstants.primaryBlue,
      appBar: ThemeConstants.buildAppBar(sw ? 'Kufunga mwaka' : 'Year close', flat: true),
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: _load,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
            children: joinGlowCards(<Widget>[
              if (_error != null) GroupEmpty(_error!),
              if (_years.isNotEmpty)
                GlowListCard(
                  dividerKey: 'grp_years_div',
                  padding: const EdgeInsets.symmetric(horizontal: 4),
                  children: <Widget>[
                    for (final GroupYear y in _years)
                      ListTile(
                        key: Key('grp_year_${y.year}'),
                        onTap: () => _act(y),
                        leading: Icon(y.closed ? Icons.lock_rounded : Icons.lock_open_rounded, color: y.closed ? ThemeConstants.successGreen : ThemeConstants.warningAmber),
                        title: Text('${y.year}', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800)),
                        subtitle: Text(
                          y.closed
                              ? '${sw ? 'Fedha mwishoni' : 'Cash at end'} ${tsh(y.figure('cash_end'))} · ${sw ? 'Madeni' : 'Debts'} ${tsh(y.figure('owing_contributions') + y.figure('owing_loans'))}'
                              : (y.canClose ? (sw ? 'Iko tayari kufungwa' : 'Ready to be closed') : _why(sw, y.blockedBy)),
                          style: const TextStyle(color: Colors.white60, fontSize: 12),
                        ),
                        trailing: GroupPill(y.closed ? (sw ? 'Umefungwa' : 'Closed') : (sw ? 'Uko wazi' : 'Open'), color: y.closed ? ThemeConstants.successGreen : ThemeConstants.warningAmber),
                      ),
                  ],
                ),
              if (_loading) const Padding(padding: EdgeInsets.all(16), child: Center(child: CircularProgressIndicator())),
            ]),
          ),
        ),
      ),
    );
  }
}

/// A year's figures: the group's money, then each member's balances and what they still owe.
class _YearFiguresScreen extends StatelessWidget {
  const _YearFiguresScreen({required this.year, required this.summary});

  final int year;
  final Map<String, dynamic> summary;

  double _n(final Object? v) => v is num ? v.toDouble() : double.tryParse('${v ?? ''}') ?? 0;

  @override
  Widget build(final BuildContext context) {
    final bool sw = context.watch<LocalizationService>().isSwahili;
    final List<Map<String, dynamic>> members = <Map<String, dynamic>>[
      for (final dynamic m in (summary['members'] as List? ?? const <dynamic>[])) Map<String, dynamic>.from(m as Map),
    ];
    return Scaffold(
      backgroundColor: ThemeConstants.primaryBlue,
      appBar: ThemeConstants.buildAppBar(sw ? 'Hesabu za mwaka $year' : 'The figures of $year', flat: true),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
          children: joinGlowCards(<Widget>[
            GlowCard(
              title: sw ? 'Fedha za kikundi' : "The group's money",
              dividerKey: 'grp_year_money_div',
              children: <Widget>[
                GroupDetailRow(sw ? 'Fedha mwanzoni' : 'Cash at start', tsh(_n(summary['cash_start']))),
                GroupDetailRow(sw ? 'Zilizoingia' : 'Money in', tsh(_n(summary['money_in'])), valueColor: ThemeConstants.successGreen),
                GroupDetailRow(sw ? 'Zilizotoka' : 'Money out', tsh(_n(summary['money_out'])), valueColor: ThemeConstants.errorText),
                GroupDetailRow(sw ? 'Fedha mwishoni' : 'Cash at end', tsh(_n(summary['cash_end'])), valueColor: ThemeConstants.invAccent),
                GroupDetailRow(sw ? 'Akiba ya wanachama' : "Members' savings", tsh(_n(summary['savings_total']))),
                GroupDetailRow(sw ? 'Hisa' : 'Shares', tsh(_n(summary['shares_total']))),
                GroupDetailRow(sw ? 'Michango isiyolipwa' : 'Unpaid contributions', tsh(_n(summary['owing_contributions'])), valueColor: ThemeConstants.warningAmber),
                GroupDetailRow(sw ? 'Mikopo inayodaiwa' : 'Loans owed', tsh(_n(summary['owing_loans'])), valueColor: ThemeConstants.warningAmber),
              ],
            ),
            if (members.isNotEmpty)
              GlowListCard(
                dividerKey: 'grp_year_members_div',
                children: <Widget>[
                  for (final Map<String, dynamic> m in members)
                    ListTile(
                      key: Key('grp_year_member_${m['id']}'),
                      title: Text('${m['name'] ?? ''}', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700)),
                      subtitle: Text(
                        '${m['number'] ?? '—'} · ${sw ? 'Akiba' : 'Savings'} ${tsh(_n(m['savings']))} · ${sw ? 'Hisa' : 'Shares'} ${tsh(_n(m['shares']))}'
                        ' · ${sw ? 'Michango mwakani' : 'Contributions in the year'} ${tsh(_n(m['contributions_paid']))}',
                        style: const TextStyle(color: Colors.white60, fontSize: 12),
                      ),
                      trailing: Text(tsh(_n(m['owing_total'])), style: TextStyle(color: _n(m['owing_total']) > 0 ? ThemeConstants.errorText : Colors.white54, fontWeight: FontWeight.w800)),
                    ),
                ],
              ),
          ]),
        ),
      ),
    );
  }
}

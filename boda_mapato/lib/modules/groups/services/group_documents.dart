import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:path_provider/path_provider.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:printing/printing.dart';
import 'package:share_plus/share_plus.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../constants/theme_constants.dart';
import '../../../utils/server_message.dart';
import '../models/group_loan_models.dart';
import '../models/group_models.dart';
import '../models/group_receipt_models.dart';
import '../models/group_records_models.dart';
import '../models/group_voting_models.dart';
import '../screens/groups_text.dart';
import '../screens/widgets/groups_ui.dart';
import 'docx_writer.dart';
import 'group_doc.dart';
import 'groups_api.dart';

/// The documents of the Groups (Vikundi) service: a receipt (with a QR code that checks it), a member's statement with what is still owed,
/// a loan statement with its repayment schedule, the group's report and the voting report. Each is described once as a [GroupDoc] from what
/// the server sent, then made on the phone as a PDF, a picture (when it fits one page) or a Word file, and shared. PDF text is plain Latin
/// (its built-in font has no other letters); the Word file keeps every letter.
class GroupDocuments {
  const GroupDocuments._();

  static const PdfColor _ink = PdfColor.fromInt(0xFF1A1A1A);
  static const PdfColor _muted = PdfColor.fromInt(0xFF666666);
  static const PdfColor _line = PdfColor.fromInt(0xFFCCCCCC);

  static String _date(final String? iso) => dateLabel(iso);

  /// The group's logo address (Groups Home sets it from /groups/me). Printed in the letterhead; the group's first letter when there is none.
  static String? logoUrl;

  /// How the logo's bytes are fetched. The app downloads them (once per address); tests supply their own.
  static Future<Uint8List?> Function(String url) logoLoader = _download;

  static final Map<String, Uint8List?> _logos = <String, Uint8List?>{};

  static Future<Uint8List?> _download(final String url) async {
    try {
      final http.Response r = await http.get(Uri.parse(url)).timeout(const Duration(seconds: 8));
      return r.statusCode == 200 && r.bodyBytes.isNotEmpty ? r.bodyBytes : null;
    } on Exception {
      return null;
    }
  }

  /// The logo as a picture the PDF can draw, or null (none, not reachable, or a kind the PDF cannot read such as webp).
  static Future<pw.ImageProvider?> _logo() async {
    final String? url = logoUrl;
    if (url == null || url.isEmpty) return null;
    final Uint8List? bytes = _logos.containsKey(url) ? _logos[url] : (_logos[url] = await logoLoader(url));
    if (bytes == null) return null;
    try {
      return pw.MemoryImage(bytes);
    } on Object {
      return null;
    }
  }

  // ------------------------------------------------------------------------------------------------ the documents, as content

  /// A receipt: who gave it, its number, what was paid and how, who verified it, and the QR code that checks it.
  static GroupDoc receiptDoc(final GroupReceipt r, {required final bool sw}) {
    final GroupTransaction t = r.transaction;
    return GroupDoc(
      group: r.group,
      title: sw ? 'RISITI' : 'RECEIPT',
      small: true,
      fileName: t.receiptNumber ?? 'receipt',
      blocks: <DocBlock>[
        DocRows(<DocRow>[
          DocRow(sw ? 'Namba ya risiti' : 'Receipt number', t.receiptNumber ?? '-', bold: true),
          if (t.memberName != null) DocRow(sw ? 'Mwanachama' : 'Member', '${t.memberName}${t.memberNumber == null ? '' : ' (${t.memberNumber})'}'),
          if (t.payee != null) DocRow(sw ? 'Aliyelipwa' : 'Paid to', t.payee!),
          DocRow(sw ? 'Kuhusu' : 'For', t.obligationLabel ?? categoryLabel(sw: sw, category: t.category)),
          DocRow(sw ? 'Kiasi' : 'Amount', tsh(t.amount), bold: true),
          DocRow(sw ? 'Tarehe' : 'Date', _date(t.verifiedAt ?? t.paidOn)),
          DocRow(sw ? 'Njia ya malipo' : 'Payment method', methodLabel(sw: sw, method: t.method)),
          if (t.externalRef != null) DocRow(sw ? 'Namba ya muamala' : 'Transaction reference', t.externalRef!),
          DocRow(sw ? 'Hali' : 'Status', r.reversed ? (sw ? 'IMEREKEBISHWA' : 'REVERSED') : (sw ? 'Imethibitishwa' : 'Verified')),
          if (t.verifiedByName != null) DocRow(sw ? 'Aliyethibitisha' : 'Verified by', t.verifiedByName!),
          if ((t.note ?? '').isNotEmpty) DocRow(sw ? 'Maelezo' : 'Note', t.note!),
          // where the member stood right after this payment
          if (r.after?['obligation'] is Map) ...<DocRow>[
            DocRow(sw ? 'Kiasi cha mchango huu' : 'This contribution', tsh(_num((r.after!['obligation'] as Map)['amount_due']))),
            DocRow(sw ? 'Kilicholipwa hadi sasa' : 'Paid so far', tsh(_num((r.after!['obligation'] as Map)['paid']))),
            DocRow(sw ? 'Kilichobaki' : 'Left', _num((r.after!['obligation'] as Map)['left']) > 0 ? tsh(_num((r.after!['obligation'] as Map)['left'])) : (sw ? 'IMELIPWA YOTE' : 'PAID IN FULL'), bold: true),
          ],
          if (r.after != null && r.after!['total_of_kind'] != null)
            DocRow(_afterLabel(sw: sw, category: '${r.after!['category']}'), tsh(_num(r.after!['total_of_kind'])), bold: true),
          if (r.loan != null) ...<DocRow>[
            DocRow(sw ? 'Mkopo' : 'Loan', '${r.loan!['reference'] ?? ''} · ${tsh(_num(r.loan!['amount']))}'),
            DocRow(sw ? 'Jumla ya kulipa (pamoja na riba)' : 'Total to repay (with interest)', tsh(_num(r.loan!['total_due']))),
            DocRow(sw ? 'Kilicholipwa hadi sasa' : 'Paid so far', tsh(_num(r.loan!['paid']))),
            DocRow(sw ? 'Salio la deni' : 'Balance owed', r.loan!['cleared'] == true ? (sw ? 'IMELIPWA YOTE' : 'PAID IN FULL') : tsh(_num(r.loan!['balance'])), bold: true),
          ],
        ]),
        DocQr(r.verifyUrl, sw ? 'Changanua kuthibitisha risiti hii' : 'Scan to check this receipt'),
        DocNote(sw ? 'Risiti hii imetolewa na mfumo baada ya malipo kuthibitishwa.' : 'Issued by the system once the payment was verified.'),
      ],
    );
  }

  /// A member's statement with everything in it: who they are, the account (what the group holds for them), the period's totals, what is
  /// owed, the loans, every transaction with the account after it, what waits or was turned down, and the promises.
  static GroupDoc statementDoc(
    final GroupStatementData d, {
    required final bool sw,
    required final String group,
    required final String memberName,
    final List<GroupLoan> loans = const <GroupLoan>[],
  }) {
    final GroupStatementMember? m = d.member;
    final GroupStatementPeriod p = d.period;
    final String periodText = p.from == null && p.to == null ? (sw ? 'Muda wote' : 'All time') : '${_date(p.from)} - ${_date(p.to ?? DateTime.now().toIso8601String())}';
    String what(final GroupTransaction t) => <String>[
          '${t.isReversal ? (sw ? 'Marekebisho: ' : 'Reversal: ') : ''}${t.category == 'savings' && t.direction == 'out' && !t.isReversal ? (sw ? 'Kutoa akiba' : 'Savings withdrawal') : (t.obligationLabel ?? categoryLabel(sw: sw, category: t.category))}',
          methodLabel(sw: sw, method: t.method),
          if (t.externalRef != null) t.externalRef!,
        ].join(' - ');
    String money(final double v) => v == 0 ? '' : tsh(v);
    return GroupDoc(
      group: group,
      title: '${sw ? 'Taarifa ya fedha' : 'Statement'} - $memberName',
      fileName: 'statement',
      blocks: <DocBlock>[
        DocHeading(sw ? 'Mwanachama' : 'Member'),
        DocRows(<DocRow>[
          DocRow(sw ? 'Jina' : 'Name', m?.fullName ?? memberName, bold: true),
          if (m?.memberNumber != null || m?.applicationRef != null) DocRow(sw ? 'Namba ya uanachama' : 'Member number', m!.memberNumber ?? m.applicationRef!),
          if (m != null && m.phone.isNotEmpty) DocRow(sw ? 'Simu' : 'Phone', m.phone),
          if (m?.status != null) DocRow(sw ? 'Hali' : 'Status', statusLabel(sw: sw, status: m!.status!)),
          if (m?.joinedOn != null) DocRow(sw ? 'Alijiunga' : 'Joined', _date(m!.joinedOn)),
          DocRow(sw ? 'Kipindi' : 'Period', periodText),
          DocRow(sw ? 'Imetolewa' : 'Printed', _date(DateTime.now().toIso8601String())),
        ]),
        DocHeading(sw ? 'Akaunti' : 'Account'),
        DocRows(<DocRow>[
          DocRow(sw ? 'Anachoshikiliwa na kikundi hadi sasa' : 'Held for the member by the group so far', tsh(d.account), bold: true),
          DocRow(categoryLabel(sw: sw, category: 'savings'), tsh(d.balances['savings'] ?? 0)),
          DocRow(categoryLabel(sw: sw, category: 'shares'), tsh(d.balances['shares'] ?? 0)),
          DocRow(sw ? 'Zilizolipwa kwa kikundi: ada ya kujiunga' : 'Paid to the group: joining fee', tsh(d.balances['joining_fee'] ?? 0)),
          DocRow(sw ? 'Zilizolipwa kwa kikundi: michango' : 'Paid to the group: contributions', tsh(d.balances['contribution'] ?? 0)),
          DocRow(sw ? 'Deni la michango' : 'Contributions owed', tsh(d.owingTotal)),
        ]),
        DocHeading('${sw ? 'Muhtasari wa kipindi' : 'Summary of the period'} - $periodText'),
        DocRows(<DocRow>[
          if (p.from != null) DocRow(sw ? 'Akaunti mwanzoni' : 'Account at the start', tsh(p.opening)),
          DocRow(sw ? 'Iliyoingia' : 'Money in', tsh(p.moneyIn)),
          DocRow(sw ? 'Iliyotoka' : 'Money out', tsh(p.moneyOut)),
          DocRow(sw ? 'Akaunti mwishoni' : 'Account at the end', tsh(p.closing), bold: true),
          DocRow(sw ? 'Idadi ya miamala' : 'Number of transactions', '${p.count}'),
        ]),
        if (d.owing.isNotEmpty) ...<DocBlock>[
          DocHeading(sw ? 'Kinachodaiwa' : 'Owed'),
          DocTable(
            <String>[sw ? 'Mchango' : 'Contribution', sw ? 'Mwisho' : 'Due', sw ? 'Hali' : 'State', sw ? 'Imelipwa' : 'Paid', sw ? 'Imebaki' : 'Left'],
            <List<String>>[for (final GroupObligation o in d.owing) <String>[o.title, _date(o.dueDate), obligationStateLabel(sw: sw, state: o.state), tsh(o.paid), tsh(o.remaining)]],
          ),
        ],
        if (loans.isNotEmpty) ...<DocBlock>[
          DocHeading(sw ? 'Mikopo' : 'Loans'),
          DocTable(
            <String>[sw ? 'Mkopo' : 'Loan', sw ? 'Kiasi' : 'Amount', sw ? 'Muda' : 'Term', sw ? 'Riba' : 'Interest', sw ? 'Hali' : 'Status', sw ? 'Imepita muda' : 'Overdue', sw ? 'Deni' : 'Owed'],
            <List<String>>[
              for (final GroupLoan l in loans)
                <String>[
                  l.reference,
                  tsh(l.amountApproved ?? l.amountRequested),
                  '${l.termMonths} ${sw ? 'mi.' : 'mo.'}',
                  '${l.interestRate}%',
                  loanStateLabel(sw: sw, state: l.state),
                  tsh(l.arrears ?? 0),
                  tsh(l.status == 'active' ? (l.outstanding ?? 0) : 0),
                ],
            ],
          ),
        ],
        DocHeading(sw ? 'Miamala yote iliyothibitishwa' : 'Every verified transaction'),
        if (d.lines.isEmpty)
          DocNote(sw ? 'Hakuna katika kipindi hiki.' : 'None in this period.')
        else
          DocTable(
            <String>[sw ? 'Tarehe' : 'Date', sw ? 'Risiti' : 'Receipt', sw ? 'Kuhusu' : 'For', sw ? 'Imeingia' : 'In', sw ? 'Imetoka' : 'Out', sw ? 'Akaunti' : 'Account'],
            <List<String>>[
              for (final GroupTransaction t in d.lines.reversed)
                <String>[
                  _date(t.verifiedAt ?? t.paidOn),
                  t.receiptNumber ?? t.reference,
                  what(t),
                  t.signedAmount > 0 ? money(t.signedAmount) : '',
                  t.signedAmount < 0 ? money(-t.signedAmount) : '',
                  d.accountAfter[t.id] == null ? '' : tsh(d.accountAfter[t.id]!),
                ],
            ],
            widths: <int, double>{0: 56, 1: 62, 3: 62, 4: 62, 5: 66},
          ),
        if (d.waiting.isNotEmpty) ...<DocBlock>[
          DocHeading(sw ? 'Yanasubiri uthibitisho (bado hayajaingia kwenye akaunti)' : 'Waiting for verification (not in the account yet)'),
          DocTable(
            <String>[sw ? 'Tarehe' : 'Date', sw ? 'Kuhusu' : 'For', sw ? 'Kiasi' : 'Amount'],
            <List<String>>[for (final GroupTransaction t in d.waiting) <String>[_date(t.paidOn), what(t), tsh(t.amount)]],
            widths: <int, double>{0: 60, 2: 80},
          ),
        ],
        if (d.declined.isNotEmpty) ...<DocBlock>[
          DocHeading(sw ? 'Yaliyokataliwa' : 'Turned down'),
          DocTable(
            <String>[sw ? 'Tarehe' : 'Date', sw ? 'Kuhusu' : 'For', sw ? 'Kiasi' : 'Amount', sw ? 'Sababu' : 'Reason'],
            <List<String>>[for (final GroupTransaction t in d.declined) <String>[_date(t.paidOn), what(t), tsh(t.amount), t.rejectReason ?? '']],
            widths: <int, double>{0: 60, 2: 80},
          ),
        ],
        if (d.promises.isNotEmpty) ...<DocBlock>[
          DocHeading(sw ? 'Ahadi' : 'Promises'),
          DocTable(
            <String>[sw ? 'Tarehe' : 'Date', sw ? 'Kiasi' : 'Amount', sw ? 'Kuhusu' : 'For', sw ? 'Hali' : 'State'],
            <List<String>>[for (final GroupPromise pr in d.promises) <String>[_date(pr.promisedOn), tsh(pr.amount), pr.obligationLabel ?? pr.note ?? '', promiseStateLabel(sw: sw, state: pr.state)]],
          ),
        ],
        DocNote(sw
            ? 'Akaunti ni akiba (pamoja na gawio) na hisa za mwanachama. Ada ya kujiunga na michango ni malipo kwa kikundi. Malipo yanayosubiri au yaliyokataliwa hayajabadilisha akaunti.'
            : 'The account is the member\'s savings (with dividends) and shares. The joining fee and contributions are payments to the group. Payments waiting or turned down have not changed the account.'),
      ],
    );
  }

  /// One loan: its terms and where it stands, and the repayment schedule.
  static GroupDoc loanDoc(final GroupLoan l, {required final bool sw, required final String group}) => GroupDoc(
        group: group,
        title: '${sw ? 'Taarifa ya mkopo' : 'Loan statement'} ${l.reference}',
        fileName: l.reference,
        blocks: <DocBlock>[
          DocRows(<DocRow>[
            DocRow(sw ? 'Mwanachama' : 'Member', l.memberName ?? '-', bold: true),
            DocRow(sw ? 'Kiasi kilichokubaliwa' : 'Agreed amount', tsh(l.amountApproved ?? l.amountRequested)),
            DocRow(sw ? 'Muda' : 'Term', '${l.termMonths} ${sw ? 'miezi' : 'month(s)'}'),
            DocRow(sw ? 'Riba' : 'Interest', '${l.interestRate}% ${sw ? 'kwa mwezi' : 'a month'} - ${interestMethodLabel(sw: sw, method: l.interestMethod)}'),
            if (l.disbursedOn != null) DocRow(sw ? 'Kilitolewa' : 'Paid out on', _date(l.disbursedOn)),
            DocRow(sw ? 'Matumizi' : 'Purpose', l.purpose),
          ]),
          DocHeading(sw ? 'Hali ya mkopo' : 'Where it stands'),
          DocRows(<DocRow>[
            DocRow(sw ? 'Msingi uliolipwa' : 'Principal repaid', tsh(l.principalPaid)),
            DocRow(sw ? 'Riba iliyolipwa' : 'Interest paid', tsh(l.interestPaid)),
            DocRow(sw ? 'Msingi uliobaki' : 'Principal left', tsh(l.outstandingPrincipal)),
            DocRow(sw ? 'Riba iliyobaki' : 'Interest left', tsh(l.outstandingInterest)),
            if ((l.arrears ?? 0) > 0) DocRow(sw ? 'Imepita muda' : 'Overdue', tsh(l.arrears!)),
            if (l.nextDue != null) DocRow(sw ? 'Rejesho lijalo' : 'Next instalment', '${tsh(l.nextAmount ?? 0)} - ${_date(l.nextDue)}'),
            DocRow(sw ? 'Deni lote' : 'Total still owed', tsh(l.outstanding ?? 0), bold: true),
          ]),
          if (l.instalments.isNotEmpty) ...<DocBlock>[
            DocHeading(sw ? 'Ratiba ya marejesho' : 'Repayment schedule'),
            DocTable(
              <String>['#', sw ? 'Tarehe' : 'Due', sw ? 'Msingi' : 'Principal', sw ? 'Riba' : 'Interest', sw ? 'Jumla' : 'Total', sw ? 'Imelipwa' : 'Paid', sw ? 'Hali' : 'State'],
              <List<String>>[
                for (final GroupInstalment i in l.instalments)
                  <String>['${i.number}', _date(i.dueDate), tsh(i.principalDue), tsh(i.interestDue), tsh(i.total), tsh(i.paid), i.state == null ? '' : obligationStateLabel(sw: sw, state: i.state!)],
              ],
              widths: <int, double>{0: 24},
            ),
          ],
        ],
      );

  /// The group's report for a period: members, verified money, contributions and loans.
  static GroupDoc reportDoc(final GroupReport r, {required final bool sw, required final String group, required final String from, required final String to}) => GroupDoc(
        group: group,
        title: '${sw ? 'Ripoti ya kikundi' : 'Group report'} ${_date(from)} - ${_date(to)}',
        fileName: 'ripoti_${from}_$to',
        blocks: <DocBlock>[
          DocHeading(sw ? 'Wanachama' : 'Members'),
          DocRows(<DocRow>[
            for (final MapEntry<String, int> e in r.byStatus.entries)
              if (e.value > 0) DocRow(statusLabel(sw: sw, status: e.key), '${e.value}'),
            DocRow(sw ? 'Waliojiunga katika kipindi' : 'Joined in the period', '${r.joined}'),
            DocRow(sw ? 'Vikao vilivyofanyika' : 'Meetings held', '${r.meetingsHeld}'),
          ]),
          DocHeading(sw ? 'Fedha (zilizothibitishwa)' : 'Money (verified)'),
          if (r.money.isEmpty)
            DocNote(sw ? 'Hakuna katika kipindi hiki.' : 'Nothing in this period.')
          else
            DocTable(
              <String>[sw ? 'Aina' : 'Kind', sw ? 'Imeingia' : 'In', sw ? 'Imetoka' : 'Out'],
              <List<String>>[for (final MapEntry<String, (double, double)> e in r.money.entries) <String>[categoryLabel(sw: sw, category: e.key), tsh(e.value.$1), tsh(e.value.$2)]],
            ),
          DocHeading(sw ? 'Michango' : 'Contributions'),
          DocRows(<DocRow>[
            DocRow(sw ? 'Iliyotarajiwa' : 'Expected', tsh(r.contributions['expected'] ?? 0)),
            DocRow(sw ? 'Iliyolipwa' : 'Collected', tsh(r.contributions['collected'] ?? 0)),
            DocRow(sw ? 'Iliyopita muda (sasa)' : 'Overdue (now)', '${tsh(r.contributions['overdue_now'] ?? 0)} - ${(r.contributions['overdue_members'] ?? 0).toStringAsFixed(0)} ${sw ? 'wanachama' : 'members'}'),
          ]),
          DocHeading(sw ? 'Mikopo (sasa)' : 'Loans (now)'),
          DocRows(<DocRow>[
            DocRow(sw ? 'Msingi unaodaiwa' : 'Principal owed', tsh(r.loans['principal'] ?? 0)),
            DocRow(sw ? 'Riba inayodaiwa' : 'Interest owed', tsh(r.loans['interest'] ?? 0)),
            DocRow(sw ? 'Imepita muda' : 'Overdue', tsh(r.loans['arrears'] ?? 0)),
          ]),
          DocNote('${sw ? 'Imetolewa' : 'Printed'} ${_date(DateTime.now().toIso8601String())}'),
        ],
      );

  /// The report of one voting: the decision, the results, who has taken part (never what a secret ballot chose).
  static GroupDoc votingDoc(final VotingReport r, {required final bool sw, required final String group, required final String decisionLabel}) {
    String person(final Map<String, dynamic> t) => '${t['name']}${'${t['member_number'] ?? ''}'.isEmpty ? '' : ' (${t['member_number']})'}';
    return GroupDoc(
      group: group,
      title: '${sw ? 'Ripoti ya kura' : 'Voting report'} - ${r.voting.target}',
      fileName: 'kura_${r.voting.reference}',
      blocks: <DocBlock>[
        DocRows(<DocRow>[
          DocRow(sw ? 'Kura' : 'Voting', r.voting.reference),
          DocRow(sw ? 'Uamuzi' : 'Decision', decisionLabel, bold: true),
          DocRow(sw ? 'Hali' : 'Standing', r.isFinal ? (sw ? 'Ya mwisho' : 'Final') : (sw ? 'Bado inaendelea' : 'Still running')),
          DocRow(sw ? 'Waliopiga kura' : 'Turnout', '${r.results.turnout} / ${r.results.eligible} (${r.results.participationPercent.toStringAsFixed(1)}%)'),
          DocRow(sw ? 'Akidi' : 'Quorum', '${r.results.quorumPercent.toStringAsFixed(0)}% - ${r.results.quorumMet ? (sw ? 'imefikiwa' : 'met') : (sw ? 'haijafikiwa' : 'not met')}'),
        ]),
        DocHeading(sw ? 'Matokeo' : 'Results'),
        DocTable(
          <String>[sw ? 'Chaguo' : 'Option', sw ? 'Kura' : 'Votes', '%'],
          <List<String>>[for (final VotingResultRow o in r.results.options) <String>[o.label, '${o.votes}', o.percent.toStringAsFixed(1)]],
        ),
        DocHeading(sw ? 'Waliopiga kura (${r.turnout.length})' : 'Who has voted (${r.turnout.length})'),
        if (r.turnout.isEmpty) DocNote(sw ? 'Bado hakuna.' : 'Nobody yet.') else DocTable(<String>[sw ? 'Jina' : 'Name', sw ? 'Tarehe' : 'Date'], <List<String>>[for (final Map<String, dynamic> t in r.turnout) <String>[person(t), '${t['date'] ?? ''}']]),
        DocHeading(sw ? 'Hawajapiga kura (${r.notVoted.length})' : 'Not yet voted (${r.notVoted.length})'),
        if (r.notVoted.isEmpty) DocNote(sw ? 'Wote wameshiriki.' : 'Everyone has taken part.') else DocTable(<String>[sw ? 'Jina' : 'Name'], <List<String>>[for (final Map<String, dynamic> t in r.notVoted) <String>[person(t)]]),
        if (r.secret)
          DocNote(sw ? 'Kura ya siri: ulichochagua kila mtu hakirekodiwi kamwe.' : 'Secret ballot: what each person chose is never recorded.')
        else if (r.individual != null) ...<DocBlock>[
          DocHeading(sw ? 'Kura za mmoja mmoja' : 'Individual votes'),
          DocTable(<String>[sw ? 'Jina' : 'Name', sw ? 'Chaguo' : 'Choice'], <List<String>>[for (final Map<String, dynamic> i in r.individual!) <String>[person(i), '${i['option'] ?? ''}']]),
        ],
      ],
    );
  }

  /// A CSV from the server (a member register, a period's payments) as a table, so it too can be a PDF or a Word file.
  static GroupDoc csvDoc(final Uint8List csv, {required final String group, required final String title, required final String fileName}) {
    final List<List<String>> rows = parseCsv(utf8.decode(csv.length >= 3 && csv[0] == 0xEF && csv[1] == 0xBB && csv[2] == 0xBF ? csv.sublist(3) : csv, allowMalformed: true));
    final List<String> head = rows.isEmpty ? const <String>[] : rows.first;
    return GroupDoc(
      group: group,
      title: title,
      wide: true,
      fileName: fileName,
      blocks: <DocBlock>[if (head.isNotEmpty) DocTable(head, <List<String>>[for (final List<String> r in rows.skip(1)) <String>[for (int i = 0; i < head.length; i++) i < r.length ? r[i] : '']])],
    );
  }

  /// A small CSV reader: commas, quotes with doubled quotes inside, and line breaks inside quotes.
  static List<List<String>> parseCsv(final String text) {
    final List<List<String>> rows = <List<String>>[];
    List<String> row = <String>[];
    final StringBuffer cell = StringBuffer();
    bool quoted = false;
    bool any = false;
    void endCell() {
      row.add(cell.toString());
      cell.clear();
    }

    void endRow() {
      endCell();
      if (row.length > 1 || row.first.isNotEmpty) rows.add(row);
      row = <String>[];
      any = false;
    }

    for (int i = 0; i < text.length; i++) {
      final String c = text[i];
      if (quoted) {
        if (c == '"') {
          if (i + 1 < text.length && text[i + 1] == '"') {
            cell.write('"');
            i++;
          } else {
            quoted = false;
          }
        } else {
          cell.write(c);
        }
      } else if (c == '"') {
        quoted = true;
        any = true;
      } else if (c == ',') {
        endCell();
        any = true;
      } else if (c == '\n') {
        endRow();
      } else if (c != '\r') {
        cell.write(c);
        any = true;
      }
    }
    if (any || cell.isNotEmpty) endRow();
    return rows;
  }

  // ------------------------------------------------------------------------------------------------ making the files

  // The group's colours on paper: the dark teal of the app, and its gold for headings.
  static const PdfColor _teal = PdfColor.fromInt(0xFF0D3D4D);
  static const PdfColor _gold = PdfColor.fromInt(0xFFF5C451);
  static const PdfColor _tint = PdfColor.fromInt(0xFFE8F1F3);
  static const PdfColor _zebra = PdfColor.fromInt(0xFFF6F9FA);

  static ({pw.Font regular, pw.Font bold})? _fontCache;

  /// The app's own Noto Sans (every letter, Swahili names too); the PDF's plain built-in font when the asset cannot be read.
  static Future<({pw.Font regular, pw.Font bold})?> _fonts() async {
    if (_fontCache != null) return _fontCache;
    try {
      final ByteData regular = await rootBundle.load('assets/fonts/NotoSans-Regular.ttf');
      final ByteData bold = await rootBundle.load('assets/fonts/NotoSans-Bold.ttf');
      return _fontCache = (regular: pw.Font.ttf(regular), bold: pw.Font.ttf(bold));
    } on Object {
      return null;
    }
  }

  static final RegExp _figure = RegExp(r'^[+\-−]?\s*(TSH|TSh|Tsh)?\s*[+\-−]?[0-9][0-9,.]*\s*%?$');

  /// A column of figures is set against its right edge so the digits line up.
  static bool _numeric(final DocTable t, final int col) {
    final List<String> cells = <String>[for (final List<String> r in t.rows) if (col < r.length && r[col].trim().isNotEmpty) r[col].trim()];
    return cells.isNotEmpty && cells.every(_figure.hasMatch);
  }

  static pw.Widget _row(final DocRow r, {required final bool boxed}) => pw.Container(
        padding: const pw.EdgeInsets.symmetric(vertical: 4),
        decoration: const pw.BoxDecoration(border: pw.Border(bottom: pw.BorderSide(color: _line, width: 0.4))),
        child: pw.Row(crossAxisAlignment: pw.CrossAxisAlignment.start, children: <pw.Widget>[
          pw.SizedBox(width: boxed ? 110 : 150, child: pw.Text(r.label, style: const pw.TextStyle(color: _muted, fontSize: 9.5))),
          pw.Expanded(child: pw.Text(r.value, style: pw.TextStyle(color: _ink, fontSize: r.bold ? 12 : 10.5, fontWeight: r.bold ? pw.FontWeight.bold : pw.FontWeight.normal))),
        ]),
      );

  static pw.Widget _table(final DocTable t) {
    final List<bool> right = <bool>[for (int c = 0; c < t.head.length; c++) _numeric(t, c)];
    pw.Widget cell(final String text, final int c, {final bool head = false}) => pw.Padding(
          padding: const pw.EdgeInsets.symmetric(vertical: 4, horizontal: 4),
          child: pw.Align(
            alignment: right[c] ? pw.Alignment.centerRight : pw.Alignment.centerLeft,
            child: pw.Text(text, style: pw.TextStyle(fontSize: 9, color: head ? _teal : _ink, fontWeight: head ? pw.FontWeight.bold : pw.FontWeight.normal)),
          ),
        );
    return pw.Table(
      columnWidths: <int, pw.TableColumnWidth>{if (t.widths != null) for (final MapEntry<int, double> w in t.widths!.entries) w.key: pw.FixedColumnWidth(w.value)},
      border: const pw.TableBorder(bottom: pw.BorderSide(color: _teal, width: 0.8), horizontalInside: pw.BorderSide(color: _line, width: 0.3)),
      children: <pw.TableRow>[
        // The header line comes again at the top of every page the table runs over.
        pw.TableRow(repeat: true, decoration: const pw.BoxDecoration(color: _tint), children: <pw.Widget>[for (int c = 0; c < t.head.length; c++) cell(t.head[c], c, head: true)]),
        for (int i = 0; i < t.rows.length; i++)
          pw.TableRow(
            decoration: pw.BoxDecoration(color: i.isOdd ? _zebra : PdfColors.white),
            children: <pw.Widget>[for (int c = 0; c < t.head.length; c++) cell(c < t.rows[i].length ? t.rows[i][c] : '', c)],
          ),
      ],
    );
  }

  static pw.Widget _block(final DocBlock b, {required final bool boxed}) {
    switch (b) {
      case DocHeading():
        return pw.Padding(
          padding: const pw.EdgeInsets.only(top: 14, bottom: 6),
          child: pw.Column(crossAxisAlignment: pw.CrossAxisAlignment.start, children: <pw.Widget>[
            pw.Text(b.text, style: pw.TextStyle(fontSize: 12, fontWeight: pw.FontWeight.bold, color: _teal)),
            pw.SizedBox(height: 2),
            pw.Container(width: 36, height: 2, color: _gold),
          ]),
        );
      case DocRows():
        return pw.Column(children: <pw.Widget>[for (final DocRow r in b.rows) _row(r, boxed: boxed)]);
      case DocTable():
        return pw.Padding(padding: const pw.EdgeInsets.only(top: 4), child: _table(b));
      case DocNote():
        return pw.Padding(padding: const pw.EdgeInsets.only(top: 8), child: pw.Text(b.text, style: const pw.TextStyle(fontSize: 8, color: _muted)));
      case DocQr():
        return pw.Padding(
          padding: const pw.EdgeInsets.only(top: 12),
          child: pw.Row(crossAxisAlignment: pw.CrossAxisAlignment.center, children: <pw.Widget>[
            pw.Container(
              padding: const pw.EdgeInsets.all(4),
              decoration: pw.BoxDecoration(border: pw.Border.all(color: _line, width: 0.6), borderRadius: pw.BorderRadius.circular(3)),
              child: pw.SizedBox(width: 78, height: 78, child: pw.BarcodeWidget(barcode: pw.Barcode.qrCode(), data: b.data)),
            ),
            pw.SizedBox(width: 10),
            pw.Expanded(child: pw.Text(b.caption, style: const pw.TextStyle(fontSize: 8.5, color: _muted))),
          ]),
        );
    }
  }

  /// The letterhead: the group's name on a band of the app's teal with a gold rule, then the document's title and the date.
  static pw.Widget _letterhead(final GroupDoc d, final pw.ImageProvider? logo) => pw.Column(crossAxisAlignment: pw.CrossAxisAlignment.stretch, children: <pw.Widget>[
        pw.Container(
          padding: const pw.EdgeInsets.symmetric(horizontal: 16, vertical: 14),
          decoration: const pw.BoxDecoration(color: _teal, borderRadius: pw.BorderRadius.only(topLeft: pw.Radius.circular(4), topRight: pw.Radius.circular(4))),
          child: pw.Row(crossAxisAlignment: pw.CrossAxisAlignment.center, children: <pw.Widget>[
            pw.Container(
              width: 34,
              height: 34,
              alignment: pw.Alignment.center,
              decoration: pw.BoxDecoration(color: logo == null ? _gold : PdfColors.white, shape: pw.BoxShape.circle),
              child: logo != null
                  ? pw.Padding(padding: const pw.EdgeInsets.all(3), child: pw.ClipOval(child: pw.Image(logo, fit: pw.BoxFit.contain)))
                  : pw.Text(d.group.trim().isEmpty ? 'G' : d.group.trim().substring(0, 1).toUpperCase(), style: pw.TextStyle(fontSize: 17, fontWeight: pw.FontWeight.bold, color: _teal)),
            ),
            pw.SizedBox(width: 12),
            pw.Expanded(child: pw.Text(d.group, style: pw.TextStyle(fontSize: 18, fontWeight: pw.FontWeight.bold, color: PdfColors.white))),
          ]),
        ),
        pw.Container(height: 3, color: _gold),
        pw.SizedBox(height: 10),
        pw.Row(crossAxisAlignment: pw.CrossAxisAlignment.end, children: <pw.Widget>[
          pw.Expanded(child: pw.Text(d.title, style: pw.TextStyle(fontSize: d.small ? 15 : 14, fontWeight: pw.FontWeight.bold, color: _ink))),
          pw.Text(_date(DateTime.now().toIso8601String()), style: const pw.TextStyle(fontSize: 9, color: _muted)),
        ]),
        pw.SizedBox(height: 6),
        pw.Divider(color: _line, thickness: 0.6),
      ]);

  /// The PDF of [d]: a letterhead on the first page, a short running head and page numbers after, tables that keep their header line.
  static Future<Uint8List> pdf(final GroupDoc d) async {
    final ({pw.Font bold, pw.Font regular})? f = await _fonts();
    final pw.ImageProvider? logo = await _logo();
    final pw.Document doc = pw.Document(
      title: d.title,
      author: d.group,
      creator: d.group,
      theme: f == null ? null : pw.ThemeData.withFont(base: f.regular, bold: f.bold, italic: f.regular, boldItalic: f.bold),
    );
    final PdfPageFormat format = d.small ? PdfPageFormat.a5 : (d.wide ? PdfPageFormat.a4.landscape : PdfPageFormat.a4);
    doc.addPage(pw.MultiPage(
      pageFormat: format,
      margin: pw.EdgeInsets.fromLTRB(d.small ? 28 : 36, d.small ? 28 : 32, d.small ? 28 : 36, d.small ? 28 : 32),
      header: (final pw.Context ctx) => ctx.pageNumber == 1
          ? pw.SizedBox()
          : pw.Padding(
              padding: const pw.EdgeInsets.only(bottom: 10),
              child: pw.Column(children: <pw.Widget>[
                pw.Row(children: <pw.Widget>[
                  pw.Expanded(child: pw.Text(d.group, style: pw.TextStyle(fontSize: 9, fontWeight: pw.FontWeight.bold, color: _teal))),
                  pw.Text(d.title, style: const pw.TextStyle(fontSize: 8, color: _muted)),
                ]),
                pw.SizedBox(height: 3),
                pw.Container(height: 1.5, color: _gold),
              ]),
            ),
      footer: (final pw.Context ctx) => pw.Padding(
        padding: const pw.EdgeInsets.only(top: 8),
        child: pw.Row(children: <pw.Widget>[
          pw.Expanded(child: pw.Text(d.group, style: const pw.TextStyle(fontSize: 7.5, color: _muted))),
          pw.Text('${ctx.pageNumber} / ${ctx.pagesCount}', style: const pw.TextStyle(fontSize: 8, color: _muted)),
        ]),
      ),
      build: (_) => <pw.Widget>[
        _letterhead(d, logo),
        if (d.small)
          // A receipt sits in a framed card.
          pw.Container(
            padding: const pw.EdgeInsets.all(12),
            decoration: pw.BoxDecoration(border: pw.Border.all(color: _teal, width: 0.8), borderRadius: pw.BorderRadius.circular(4)),
            child: pw.Column(crossAxisAlignment: pw.CrossAxisAlignment.stretch, children: <pw.Widget>[for (final DocBlock b in d.blocks) _block(b, boxed: true)]),
          )
        else
          for (final DocBlock b in d.blocks) _block(b, boxed: false),
      ],
    ));
    return doc.save();
  }

  /// The Word file of [d].
  static Uint8List docx(final GroupDoc d) => DocxWriter.build(d);

  // The documents as PDF, kept for the screens and tests that already call them.
  static Future<Uint8List> receipt(final GroupReceipt r, {required final bool sw}) => pdf(receiptDoc(r, sw: sw));

  static Future<Uint8List> statement(
    final GroupStatementData d, {
    required final bool sw,
    required final String group,
    required final String memberName,
    final List<GroupLoan> loans = const <GroupLoan>[],
  }) =>
      pdf(statementDoc(d, sw: sw, group: group, memberName: memberName, loans: loans));

  static Future<Uint8List> loanStatement(final GroupLoan l, {required final bool sw, required final String group}) => pdf(loanDoc(l, sw: sw, group: group));

  // ------------------------------------------------------------------------------------------------ sharing

  /// Opens the phone's share sheet with the PDF.
  static Future<void> share(final Uint8List bytes, final String filename) => Printing.sharePdf(bytes: bytes, filename: filename);

  static Future<void> _shareFile(final Uint8List bytes, final String name, final String mime) async {
    final Directory dir = await getTemporaryDirectory();
    final File file = File('${dir.path}/$name');
    await file.writeAsBytes(bytes, flush: true);
    await Share.shareXFiles(<XFile>[XFile(file.path, mimeType: mime)], subject: name);
  }

  /// Makes the pages of a PDF into pictures (the phone's own renderer); tests put a stand-in here.
  @visibleForTesting
  static Future<List<Uint8List>> Function(Uint8List pdfBytes) pictureMaker = _pictures;

  /// The pages of [pdfBytes] as pictures; empty when this phone cannot make them.
  static Future<List<Uint8List>> _pictures(final Uint8List pdfBytes) async {
    try {
      final List<Uint8List> out = <Uint8List>[];
      await for (final PdfRaster page in Printing.raster(pdfBytes, dpi: 150)) {
        out.add(await page.toPng());
      }
      return out;
    } on Object {
      return const <Uint8List>[];
    }
  }

  /// Asks which form to share [d] in: PDF; a picture, only when the document fits one page; or Word. [csv] adds the spreadsheet form.
  static Future<void> shareDoc(final BuildContext context, final GroupDoc d, {required final bool sw, final Uint8List? csv}) async {
    try {
      final Uint8List bytes = await pdf(d);
      final List<Uint8List> pictures = await pictureMaker(bytes);
      if (!context.mounted) return;
      final String? picked = await groupActions(
        context,
        title: sw ? 'Tuma ripoti kama' : 'Share as',
        actions: <GroupSheetAction>[
          GroupSheetAction(icon: Icons.picture_as_pdf_rounded, label: 'PDF', value: 'pdf'),
          if (pictures.length == 1) GroupSheetAction(icon: Icons.image_rounded, label: sw ? 'Picha (ukurasa mmoja)' : 'Picture (one page)', value: 'image'),
          GroupSheetAction(icon: Icons.description_rounded, label: sw ? 'Word (.docx)' : 'Word (.docx)', value: 'docx'),
          if (csv != null) GroupSheetAction(icon: Icons.table_view_rounded, label: sw ? 'Jedwali (CSV)' : 'Spreadsheet (CSV)', value: 'csv'),
        ],
      );
      switch (picked) {
        case 'pdf':
          await share(bytes, '${d.fileName}.pdf');
        case 'image':
          await _shareFile(pictures.first, '${d.fileName}.png', 'image/png');
        case 'docx':
          await _shareFile(docx(d), '${d.fileName}.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
        case 'csv':
          await _shareFile(csv!, '${d.fileName}.csv', 'text/csv');
      }
    } on Exception catch (e) {
      if (context.mounted) ThemeConstants.showErrorSnackBar(context, readableErrorMessage(e));
    }
  }

  /// A Tanzanian number in international form for WhatsApp (0754 100 200 -> 255754100200).
  static String internationalPhone(final String phone) {
    final String digits = phone.replaceAll(RegExp(r'[^0-9]'), '');
    if (digits.startsWith('0')) return '255${digits.substring(1)}';
    return digits;
  }

  /// The words that go with a receipt when it is sent to the member.
  static String receiptMessage(final GroupReceipt r, {required final bool sw}) {
    final GroupTransaction t = r.transaction;
    final String what = t.obligationLabel ?? categoryLabel(sw: sw, category: t.category);
    return sw
        ? 'Risiti ${t.receiptNumber ?? ''} - ${r.group}: ${tsh(t.amount)} imepokelewa (${what}) tarehe ${_date(t.verifiedAt ?? t.paidOn)}. Thibitisha risiti: ${r.verifyUrl}'
        : 'Receipt ${t.receiptNumber ?? ''} - ${r.group}: ${tsh(t.amount)} received ($what) on ${_date(t.verifiedAt ?? t.paidOn)}. Check the receipt: ${r.verifyUrl}';
  }

  /// Send a receipt to the member: a text message or WhatsApp to their number (their own apps open with the words ready), or the file in
  /// any form (PDF, picture, Word) through the share sheet.
  static Future<void> sendReceipt(final BuildContext context, final GroupReceipt r, {required final bool sw}) async {
    final String? phone = r.memberPhone == null || r.memberPhone!.trim().isEmpty ? null : r.memberPhone!.trim();
    final String message = receiptMessage(r, sw: sw);
    final String? picked = await groupActions(
      context,
      title: sw ? 'Tuma risiti ${r.transaction.receiptNumber ?? ''}${r.transaction.memberName == null ? '' : ' kwa ${r.transaction.memberName}'}' : 'Send receipt ${r.transaction.receiptNumber ?? ''}${r.transaction.memberName == null ? '' : ' to ${r.transaction.memberName}'}',
      actions: <GroupSheetAction>[
        if (phone != null) GroupSheetAction(icon: Icons.sms_rounded, label: sw ? 'Ujumbe mfupi (SMS) kwa $phone' : 'Text message (SMS) to $phone', value: 'sms'),
        if (phone != null) GroupSheetAction(icon: Icons.chat_rounded, label: 'WhatsApp $phone', value: 'whatsapp'),
        GroupSheetAction(icon: Icons.attach_file_rounded, label: sw ? 'Faili: PDF, picha au Word' : 'File: PDF, picture or Word', value: 'file'),
      ],
    );
    if (picked == null || !context.mounted) return;
    try {
      switch (picked) {
        case 'sms':
          await launchUrl(Uri.parse('sms:$phone?body=${Uri.encodeComponent(message)}'));
        case 'whatsapp':
          await launchUrl(Uri.parse('https://wa.me/${internationalPhone(phone!)}?text=${Uri.encodeComponent(message)}'), mode: LaunchMode.externalApplication);
        case 'file':
          await shareDoc(context, receiptDoc(r, sw: sw), sw: sw);
      }
    } on Exception catch (e) {
      if (context.mounted) ThemeConstants.showErrorSnackBar(context, readableErrorMessage(e));
    }
  }

  /// The receipt of a loan paid off in full: the loan, its interest and total, the day it was cleared, and every repayment.
  static GroupDoc clearedReceiptDoc(final Map<String, dynamic> r, {required final bool sw}) {
    final Map<String, dynamic> l = Map<String, dynamic>.from(r['loan'] as Map? ?? const <String, dynamic>{});
    final List<dynamic> pays = r['payments'] as List? ?? const <dynamic>[];
    return GroupDoc(
      group: '${r['group'] ?? ''}',
      title: sw ? 'RISITI YA KUMALIZA MKOPO' : 'LOAN PAID-OFF RECEIPT',
      small: true,
      fileName: 'paid-off-${l['reference'] ?? 'loan'}',
      blocks: <DocBlock>[
        DocRows(<DocRow>[
          DocRow(sw ? 'Mkopo' : 'Loan', '${l['reference'] ?? ''}', bold: true),
          DocRow(sw ? 'Mwanachama' : 'Member', '${l['member_name'] ?? ''}${l['member_number'] == null ? '' : ' (${l['member_number']})'}'),
          DocRow(sw ? 'Kiasi cha mkopo' : 'Loan amount', tsh(_num(l['amount']))),
          DocRow(sw ? 'Riba' : 'Interest', tsh(_num(l['interest']))),
          DocRow(sw ? 'Jumla ya kulipa' : 'Total to repay', tsh(_num(l['total']))),
          DocRow(sw ? 'Kilicholipwa' : 'Paid', tsh(_num(l['paid'])), bold: true),
          if (l['disbursed_on'] != null) DocRow(sw ? 'Ulitolewa' : 'Paid out on', _date('${l['disbursed_on']}')),
          DocRow(sw ? 'Ulimalizwa' : 'Paid off on', _date('${l['cleared_on'] ?? ''}')),
          DocRow(sw ? 'Salio la deni' : 'Balance owed', sw ? 'IMELIPWA YOTE' : 'PAID IN FULL', bold: true),
        ]),
        DocTable(<String>[sw ? 'Risiti' : 'Receipt', sw ? 'Tarehe' : 'Date', sw ? 'Njia' : 'Method', sw ? 'Kiasi' : 'Amount'], <List<String>>[
          for (final dynamic p in pays)
            if (p is Map) <String>['${p['receipt_number'] ?? '-'}', _date('${p['paid_on'] ?? ''}'), methodLabel(sw: sw, method: '${p['method'] ?? ''}'), tsh(_num(p['amount']))],
        ]),
        DocNote(sw ? 'Risiti hii imetolewa na mfumo baada ya deni kulipwa lote.' : 'Issued by the system once the loan was paid in full.'),
      ],
    );
  }

  /// Fetches the paid-off receipt of loan [loanId] and offers to share it; says why when it cannot (the loan is not paid off yet).
  static Future<void> shareClearedReceipt(final BuildContext context, final GroupsApi api, final int loanId, {required final bool sw}) async {
    try {
      final Map<String, dynamic> r = await api.clearedReceipt(loanId);
      if (!context.mounted) return;
      await shareDoc(context, clearedReceiptDoc(r, sw: sw), sw: sw);
    } on Exception catch (e) {
      if (context.mounted) ThemeConstants.showErrorSnackBar(context, readableErrorMessage(e));
    }
  }

  static double _num(final dynamic v) => v is num ? v.toDouble() : double.tryParse('$v') ?? 0;

  static String _afterLabel({required final bool sw, required final String category}) => switch (category) {
        'savings' => sw ? 'Jumla ya akiba yako baada ya malipo haya' : 'Your savings after this payment',
        'shares' => sw ? 'Jumla ya hisa zako baada ya malipo haya' : 'Your shares after this payment',
        'joining_fee' => sw ? 'Ada ya kujiunga iliyolipwa hadi sasa' : 'Joining fee paid so far',
        _ => sw ? 'Jumla ya michango yako hadi sasa' : 'All your contributions so far',
      };

  /// Fetches the receipt of payment [id] and offers to send or share it; says why when it cannot.
  static Future<void> shareReceipt(final BuildContext context, final GroupsApi api, final int id, {required final bool sw}) async {
    try {
      final GroupReceipt r = await api.receipt(id);
      if (!context.mounted) return;
      await sendReceipt(context, r, sw: sw);
    } on Exception catch (e) {
      if (context.mounted) ThemeConstants.showErrorSnackBar(context, readableErrorMessage(e));
    }
  }
}

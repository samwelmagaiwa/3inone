import 'dart:math' as math;

import 'package:flutter/material.dart';

/// One column of a [ReportGridTable]: its heading, and whether it holds a number (right-aligned, fixed width) or text (takes the rest).
class ReportGridColumn {
  const ReportGridColumn(this.label, {this.number = false, this.width = 104});

  final String label;
  final bool number;

  /// The width of a number column; a text column takes what is left.
  final double width;
}

/// One row: its cells (in the columns' order), and the key its first cell carries so tests and taps can find it.
class ReportGridRow {
  const ReportGridRow({required this.cells, this.key, this.onTap, this.sub, this.action});

  final List<String> cells;
  final String? key;
  final VoidCallback? onTap;

  /// A small line under the first cell.
  final String? sub;

  /// The row's three dots (shown in the last column when the table has [ReportGridTable.actions]).
  final Widget? action;
}

/// The monthly report's small lists as grid tables, in the look of Profit by category: a teal-to-blue heading with white capitals, numbered
/// rows with lines between every cell and soft stripes, and an optional total row at the foot. On a narrow phone it scrolls sideways.
class ReportGridTable extends StatelessWidget {
  const ReportGridTable({super.key, required this.columns, required this.rows, this.total, this.numbered = true, this.actions = false});

  final List<ReportGridColumn> columns;
  final List<ReportGridRow> rows;

  /// A last row in bold on a tinted band (its first cell is the label).
  final List<String>? total;
  final bool numbered;

  /// A narrow last column holding each row's three dots ([ReportGridRow.action]).
  final bool actions;

  static const double _actW = 44;

  static const Color _line = Colors.white24;
  static const double _noW = 34;
  static const double _textMinW = 140;

  Map<int, TableColumnWidth> get _widths {
    final Map<int, TableColumnWidth> w = <int, TableColumnWidth>{};
    int i = 0;
    if (numbered) w[i++] = const FixedColumnWidth(_noW);
    for (final ReportGridColumn c in columns) {
      w[i++] = c.number ? FixedColumnWidth(c.width) : const FlexColumnWidth();
    }
    if (actions) w[i] = const FixedColumnWidth(_actW);
    return w;
  }

  @override
  Widget build(final BuildContext context) {
    return LayoutBuilder(builder: (final BuildContext context, final BoxConstraints box) {
      final double needed = (numbered ? _noW : 0) + (actions ? _actW : 0) + columns.fold<double>(0, (final double s, final ReportGridColumn c) => s + (c.number ? c.width : _textMinW));
      final double width = box.maxWidth.isFinite ? math.max(box.maxWidth, needed) : needed;
      const TextStyle head = TextStyle(color: Colors.white, fontSize: 11.5, fontWeight: FontWeight.w900, letterSpacing: 0.6);

      final Widget table = SizedBox(
        width: width,
        child: DecoratedBox(
          decoration: BoxDecoration(border: Border.all(color: _line, width: 0.8), borderRadius: BorderRadius.circular(10)),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(10),
            child: Table(
              columnWidths: _widths,
              defaultVerticalAlignment: TableCellVerticalAlignment.middle,
              border: const TableBorder(horizontalInside: BorderSide(color: _line, width: 0.8), verticalInside: BorderSide(color: _line, width: 0.8)),
              children: <TableRow>[
                TableRow(
                  decoration: const BoxDecoration(gradient: LinearGradient(colors: <Color>[Color(0xFF0E7490), Color(0xFF1D4ED8)])),
                  children: <Widget>[
                    if (numbered) _cell(const Text('#', style: head)),
                    for (final ReportGridColumn c in columns) _cell(Text(c.label.toUpperCase(), style: head, textAlign: c.number ? TextAlign.right : TextAlign.left), right: c.number),
                    if (actions) const SizedBox.shrink(),
                  ],
                ),
                for (int r = 0; r < rows.length; r++)
                  TableRow(
                    decoration: BoxDecoration(color: Colors.white.withValues(alpha: r.isOdd ? 0.07 : 0.025)),
                    children: <Widget>[
                      if (numbered) _tap(rows[r], _cell(Text('${r + 1}', style: const TextStyle(color: Colors.white60, fontSize: 12, fontWeight: FontWeight.w700)))),
                      for (int c = 0; c < columns.length; c++) _tap(rows[r], _body(rows[r], c), first: c == 0),
                      if (actions) Center(child: rows[r].action ?? const SizedBox.shrink()),
                    ],
                  ),
                if (total != null)
                  TableRow(
                    decoration: const BoxDecoration(color: Color(0x5220B8CE)),
                    children: <Widget>[
                      if (numbered) const SizedBox.shrink(),
                      for (int c = 0; c < columns.length; c++)
                        _cell(
                          Text(c < total!.length ? total![c] : '', textAlign: columns[c].number ? TextAlign.right : TextAlign.left, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w900, fontSize: 13)),
                          right: columns[c].number,
                        ),
                      if (actions) const SizedBox.shrink(),
                    ],
                  ),
              ],
            ),
          ),
        ),
      );

      return width > box.maxWidth ? SingleChildScrollView(scrollDirection: Axis.horizontal, child: table) : table;
    });
  }

  Widget _body(final ReportGridRow row, final int c) {
    final ReportGridColumn col = columns[c];
    final String text = c < row.cells.length ? row.cells[c] : '';
    if (col.number) {
      final Widget value = Text(text, textAlign: TextAlign.right, style: TextStyle(color: Colors.white, fontWeight: c == columns.length - 1 ? FontWeight.w800 : FontWeight.w600, fontSize: 12.5));
      // a row that opens something shows the arrow at its end, as the lists did before
      if (row.onTap != null && c == columns.length - 1) {
        return _cell(Row(mainAxisSize: MainAxisSize.min, children: <Widget>[Flexible(child: value), const Icon(Icons.chevron_right, size: 16, color: Colors.white38)]), right: true);
      }
      return _cell(value, right: true);
    }
    return _cell(Column(crossAxisAlignment: CrossAxisAlignment.start, children: <Widget>[
      Text(text, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 13)),
      if (c == 0 && row.sub != null) Padding(padding: const EdgeInsets.only(top: 2), child: Text(row.sub!, style: const TextStyle(color: Colors.white60, fontSize: 11))),
    ]));
  }

  /// A cell that opens the row when it has somewhere to go; the first cell carries the row's key.
  static Widget _tap(final ReportGridRow row, final Widget child, {final bool first = false}) {
    final Widget cell = row.onTap == null ? child : InkWell(onTap: row.onTap, child: child);
    return first && row.key != null ? KeyedSubtree(key: Key(row.key!), child: cell) : cell;
  }

  static Widget _cell(final Widget child, {final bool right = false}) =>
      Padding(padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 8), child: Align(alignment: right ? Alignment.centerRight : Alignment.centerLeft, child: child));
}

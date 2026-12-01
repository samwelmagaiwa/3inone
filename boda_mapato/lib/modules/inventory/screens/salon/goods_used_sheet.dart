import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:provider/provider.dart';

import '../../../../constants/theme_constants.dart';
import '../../../../services/localization_service.dart';
import '../../models/inv_product.dart';
import '../../models/inv_sale.dart';
import '../../providers/inventory_provider.dart';
import '../../services/salon_api.dart';
import '../products/add_edit_product_screen.dart';
import '../widgets/inventory_widgets.dart';
import 'salon_input.dart';
import 'salon_text.dart';

/// What the goods a service line used are called in a few words, for the cart line ("Dye ×3, Shampoo ×1").
String usedGoodsSummary(final List<InvUsedGood>? goods, {required final bool sw}) {
  if (goods == null) return sw ? 'Bidhaa: za kawaida' : 'Goods: the usual';
  final List<InvUsedGood> used = goods.where((InvUsedGood g) => g.qty > 0).toList();
  if (used.isEmpty) return sw ? 'Bidhaa: hakuna' : 'Goods: none';

  return '${sw ? 'Bidhaa' : 'Goods'}: ${used.map((InvUsedGood g) => '${g.name} ×${g.qty}').join(', ')}';
}

/// The salon's goods (shampoo, dye, oil...) listed for the till: say which ones this visit used up and how many. It starts
/// from what the service usually uses, so an ordinary visit is one tap on Save. Saves onto the cart line.
Future<void> pickGoodsUsed(BuildContext context, InventoryProvider inv, InvSaleItem item, {SalonApi? api}) async {
  List<Map<String, dynamic>> usual = <Map<String, dynamic>>[];
  try {
    usual = await (api ?? SalonApi()).usualGoods(item.productId);
  } on Exception {
    // no usual list: the till starts empty
  }
  if (!context.mounted) return;

  final Map<int, int> start = <int, int>{
    if (item.usedGoods != null)
      for (final InvUsedGood g in item.usedGoods!) g.productId: g.qty
    else
      for (final Map<String, dynamic> u in usual) (u['product_id'] as num).toInt(): (u['quantity'] as num).toInt() * (item.qty < 1 ? 1 : item.qty),
  };

  await showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    backgroundColor: Colors.transparent,
    builder: (BuildContext sheet) => _GoodsSheet(item: item, inv: inv, start: start),
  );
}

class _GoodsSheet extends StatefulWidget {
  const _GoodsSheet({required this.item, required this.inv, required this.start});

  final InvSaleItem item;
  final InventoryProvider inv;
  final Map<int, int> start;

  @override
  State<_GoodsSheet> createState() => _GoodsSheetState();
}

class _GoodsSheetState extends State<_GoodsSheet> {
  late final Map<int, int> _qty = Map<int, int>.of(widget.start);

  /// Why the last choice was refused: a good with none left, or not enough of it ('' = nothing wrong).
  String _error = '';

  /// Why [need] of this good cannot be used for this line ('' when it can): none left in stock, or fewer than needed.
  String _problem(final InvProduct p, final int need) {
    final bool sw = LocalizationService.instance.isSwahili;
    if (p.quantity <= 0) {
      return sw
          ? '${p.name} haipatikani: hakuna iliyobaki dukani. Chagua bidhaa nyingine, au ongeza stoo kwanza.'
          : '${p.name} is not available: there is none left in stock. Choose other goods, or add stock first.';
    }
    if (need > p.quantity) {
      final String have = '${p.quantity}';
      return sw ? 'Zimebaki $have tu za ${p.name}, na huduma hii inahitaji $need.' : 'Only $have of ${p.name} left in stock, and this service needs $need.';
    }
    return '';
  }

  /// How many of the service the goods are for (each is needed that many times).
  int get _lineQty => widget.item.qty < 1 ? 1 : widget.item.qty;

  /// Use [qty] of a good (for one service), or say plainly why not.
  void _set(final InvProduct p, final int qty) {
    final String why = qty > (_qty[p.id] ?? 0) ? _problem(p, qty * _lineQty) : '';
    setState(() {
      _error = why;
      if (why.isEmpty) _qty[p.id] = qty;
    });
  }

  /// The salon's goods (never its services), as the product list has them now.
  List<InvProduct> get _goods => widget.inv.products.where((InvProduct p) => !p.isService && p.status != 'inactive').toList();

  /// Nothing to pick from, or something missing: open the add-goods page, and come back to a list that includes it.
  Future<void> _addGoods() async {
    await Navigator.of(context).push(MaterialPageRoute<void>(
      builder: (_) => ChangeNotifierProvider<InventoryProvider>.value(value: widget.inv, child: const AddEditProductScreen(goodsOnly: true)),
    ));
    await widget.inv.fetchProducts();
    if (mounted) setState(() {});
  }

  void _save() {
    // nothing is saved while a good is short (a service's usual goods may have run out)
    for (final InvProduct p in _goods) {
      final int q = _qty[p.id] ?? 0;
      if (q <= 0) continue;
      final String why = _problem(p, q * _lineQty);
      if (why.isNotEmpty) return setState(() => _error = why);
    }
    widget.item.usedGoods = <InvUsedGood>[
      for (final InvProduct p in _goods)
        // with its price: the client pays the service and these goods together
        if ((_qty[p.id] ?? 0) > 0) InvUsedGood(productId: p.id, name: p.name, qty: _qty[p.id]!, price: p.sellingPrice, cost: p.costPrice),
    ];
    Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    final bool sw = LocalizationService.instance.isSwahili;
    final List<InvProduct> goods = _goods;
    // Only what this visit used is listed; the rest is picked from the select box below.
    final List<InvProduct> chosen = <InvProduct>[for (final InvProduct p in goods) if ((_qty[p.id] ?? 0) > 0) p];
    final List<InvProduct> rest = <InvProduct>[for (final InvProduct p in goods) if ((_qty[p.id] ?? 0) <= 0) p]
      ..sort((InvProduct a, InvProduct b) => a.name.toLowerCase().compareTo(b.name.toLowerCase()));
    final double cost = <double>[for (final InvProduct p in goods) (_qty[p.id] ?? 0) * p.costPrice].fold(0, (double a, double b) => a + b);

    return InvSheetShell(
      title: sw ? 'Bidhaa zilizotumika: ${widget.item.name}' : 'Goods used: ${widget.item.name}',
      children: <Widget>[
        Material(
          type: MaterialType.transparency,
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: <Widget>[
            Text(sw ? 'Chagua bidhaa zote zilizotumika kwa mtindo huu.' : 'Choose every item used for this style.', style: ThemeConstants.captionStyle),
            SizedBox(height: 8.h),
            if (_error.isNotEmpty)
              Container(
                key: const ValueKey<String>('goods_error'),
                width: double.infinity,
                margin: EdgeInsets.only(bottom: 8.h),
                padding: EdgeInsets.symmetric(horizontal: 12.w, vertical: 10.h),
                decoration: BoxDecoration(
                  color: Colors.red.withValues(alpha: 0.16),
                  borderRadius: BorderRadius.circular(10.r),
                  border: Border.all(color: Colors.red.withValues(alpha: 0.5)),
                ),
                child: Text(_error, style: TextStyle(color: const Color(0xFFFECACA), fontWeight: FontWeight.w700, fontSize: 13.sp)),
              ),
            if (goods.isEmpty)
              Padding(
                padding: EdgeInsets.symmetric(vertical: 8.h),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: <Widget>[
                  Text(sw ? 'Hakuna bidhaa bado.' : 'No goods yet.', key: const ValueKey<String>('goods_empty'), style: ThemeConstants.captionStyle),
                  SizedBox(height: 8.h),
                  OutlinedButton.icon(key: const ValueKey<String>('goods_add_first'), onPressed: _addGoods, icon: const Icon(Icons.add), label: Text(sw ? 'Ongeza bidhaa' : 'Add goods')),
                ]),
              )
            else ...<Widget>[
              // The select box: pick a good and it joins the list below with one used.
              DropdownButtonFormField<int>(
                key: ValueKey<String>('goods_select_${chosen.length}'),
                isExpanded: true,
                dropdownColor: ThemeConstants.invFill,
                style: salonInputStyle,
                iconEnabledColor: Colors.white70,
                decoration: salonInput(labelText: sw ? 'Chagua bidhaa' : 'Select goods'),
                items: <DropdownMenuItem<int>>[
                  for (final InvProduct p in rest)
                    DropdownMenuItem<int>(
                      value: p.id,
                      child: Text(
                        '${p.name}  (${sw ? 'zilizopo' : 'in stock'} ${p.quantity})${p.quantity <= 0 ? (sw ? ' · imeisha' : ' · out of stock') : ''}',
                        overflow: TextOverflow.ellipsis,
                        style: p.quantity <= 0 ? const TextStyle(color: Color(0xFFFCA5A5)) : null,
                      ),
                    ),
                ],
                onChanged: rest.isEmpty ? null : (int? id) => _set(goods.firstWhere((InvProduct g) => g.id == id), 1),
              ),
              for (final InvProduct p in chosen)
                ListTile(
                  key: ValueKey<String>('good_${p.id}'),
                  contentPadding: EdgeInsets.zero,
                  dense: true,
                  title: Text(p.name, style: ThemeConstants.bodyStyle),
                  subtitle: Text('${sw ? 'Zilizopo' : 'In stock'}: ${p.quantity}', style: ThemeConstants.captionStyle),
                  trailing: Row(mainAxisSize: MainAxisSize.min, children: <Widget>[
                    IconButton(
                      key: ValueKey<String>('good_minus_${p.id}'),
                      icon: const Icon(Icons.remove_circle_outline, color: Colors.white70),
                      onPressed: () => setState(() {
                        _error = '';
                        _qty[p.id] = (_qty[p.id] ?? 0) - 1;
                      }),
                    ),
                    SizedBox(width: 24.w, child: Text('${_qty[p.id] ?? 0}', textAlign: TextAlign.center, style: ThemeConstants.bodyStyle.copyWith(fontWeight: FontWeight.w800))),
                    IconButton(
                      key: ValueKey<String>('good_plus_${p.id}'),
                      icon: const Icon(Icons.add_circle_outline, color: ThemeConstants.invAccent),
                      onPressed: () => _set(p, (_qty[p.id] ?? 0) + 1),
                    ),
                  ]),
                ),
              Align(alignment: Alignment.centerLeft, child: TextButton.icon(key: const ValueKey<String>('goods_add_more'), onPressed: _addGoods, icon: const Icon(Icons.add, size: 18), label: Text(sw ? 'Bidhaa mpya' : 'New goods'))),
            ],
            SizedBox(height: 8.h),
            Text('${sw ? 'Gharama ya bidhaa' : 'Cost of the goods'}: ${tsh(cost)}', key: const ValueKey<String>('goods_cost'), style: ThemeConstants.bodyStyle.copyWith(fontWeight: FontWeight.w700)),
            SizedBox(height: 8.h),
            SizedBox(
              width: double.infinity,
              child: FilledButton(key: const ValueKey<String>('goods_save'), onPressed: _save, child: Text(sw ? 'Hifadhi' : 'Save')),
            ),
          ]),
        ),
      ],
    );
  }
}

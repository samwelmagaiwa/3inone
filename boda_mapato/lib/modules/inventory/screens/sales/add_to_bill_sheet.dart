import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:provider/provider.dart';

import '../../../../constants/theme_constants.dart';
import '../../../../services/localization_service.dart';
import '../../models/inv_product.dart';
import '../../models/inv_sale.dart';
import '../../providers/inventory_provider.dart';
import '../../services/salon_api.dart';
import '../widgets/inventory_widgets.dart';

/// Salon: the client came back for more. Services or goods are added to the SAME bill (never a second sale), each service with the person
/// who did it and the goods it used. Two labelled fields, one for services and one for goods, each with its own list.
Future<void> showAddToBillSheet(BuildContext context, InvSale sale, {SalonApi? api}) async {
  final InventoryProvider inv = context.read<InventoryProvider>();
  // refreshed each time it opens: someone may have been added since
  inv.fetchSalonStaff();
  await showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    backgroundColor: ThemeConstants.primaryBlue,
    shape: RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20.r))),
    builder: (BuildContext ctx) => ChangeNotifierProvider<InventoryProvider>.value(value: inv, child: _AddToBillSheet(sale: sale, api: api)),
  );
}

/// One line being added: the product, how many, its price, who did it (services) and the goods it used up.
class _AddLine {
  _AddLine({required this.product, String? price}) : price = TextEditingController(text: price ?? product.sellingPrice.toStringAsFixed(0));

  final InvProduct product;
  final TextEditingController qty = TextEditingController(text: '1');
  final TextEditingController price;
  String? staffId;
  final List<_AddGood> goods = <_AddGood>[];
}

class _AddGood {
  _AddGood({required this.productId, required this.name, required int qty}) : qty = TextEditingController(text: '$qty');

  final int productId;
  final String name;
  final TextEditingController qty;
}

class _AddToBillSheet extends StatefulWidget {
  const _AddToBillSheet({required this.sale, this.api});

  final InvSale sale;
  final SalonApi? api;

  @override
  State<_AddToBillSheet> createState() => _AddToBillSheetState();
}

class _AddToBillSheetState extends State<_AddToBillSheet> {
  final List<_AddLine> _lines = <_AddLine>[];
  bool _busy = false;
  String? _problem;

  bool get _sw => LocalizationService.instance.isSwahili;

  Future<void> _choose(final InvProduct p) async {
    final _AddLine line = _AddLine(product: p);
    setState(() => _lines.add(line));
    if (!p.isService) return;
    try {
      final List<Map<String, dynamic>> usual = await (widget.api ?? SalonApi()).usualGoods(p.id);
      if (!mounted) return;
      setState(() {
        for (final Map<String, dynamic> u in usual) {
          line.goods.add(_AddGood(productId: (u['product_id'] as num).toInt(), name: '${u['name'] ?? ''}', qty: (u['quantity'] as num).toInt()));
        }
      });
    } on Exception {
      // the usual goods are only a help: the server uses them when none are sent
    }
  }

  double _sum() => _lines.fold<double>(0, (double a, _AddLine l) => a + (parseAmount(l.price.text) * (int.tryParse(l.qty.text.trim()) ?? 0)));

  Future<void> _save() async {
    final bool sw = _sw;
    if (_lines.isEmpty) return setState(() => _problem = sw ? 'Chagua huduma au bidhaa ya kuongeza.' : 'Choose a service or goods to add.');
    if (_lines.any((_AddLine l) => (int.tryParse(l.qty.text.trim()) ?? 0) < 1 || l.price.text.trim().isEmpty)) {
      return setState(() => _problem = sw ? 'Idadi lazima iwe 1 au zaidi na bei iandikwe.' : 'The quantity must be 1 or more and the price written.');
    }
    if (_lines.any((_AddLine l) => l.product.isService && (l.staffId == null || l.staffId!.isEmpty))) {
      return setState(() => _problem = sw ? 'Chagua mhudumu aliyefanya kila huduma.' : 'Choose who did every service.');
    }
    setState(() {
      _busy = true;
      _problem = null;
    });
    final String? error = await context.read<InventoryProvider>().addItemsToSale(
      widget.sale.id,
      <Map<String, dynamic>>[
        for (final _AddLine l in _lines)
          <String, dynamic>{
            'product_id': l.product.id,
            'quantity': int.parse(l.qty.text.trim()),
            'unit_price': parseAmount(l.price.text),
            if (l.staffId != null && l.staffId!.isNotEmpty) 'staff_id': l.staffId,
            if (l.product.isService)
              'materials': <Map<String, dynamic>>[
                for (final _AddGood g in l.goods)
                  if ((int.tryParse(g.qty.text.trim()) ?? 0) > 0) <String, dynamic>{'product_id': g.productId, 'quantity': int.parse(g.qty.text.trim())},
              ],
          },
      ],
    );
    if (!mounted) return;
    if (error != null) {
      setState(() {
        _busy = false;
        _problem = error;
      });
      return;
    }
    Navigator.pop(context);
    ThemeConstants.showSuccessSnackBar(context, sw ? 'Imeongezwa kwenye bili: TZS ${_sum().toStringAsFixed(0)}' : 'Added to the bill: TZS ${_sum().toStringAsFixed(0)}');
  }

  /// One labelled field with its own list: [services] or goods. Choosing an item adds a line and the field is free again.
  Widget _field({required final bool services, required final List<InvProduct> pool}) {
    final bool sw = _sw;
    final String kind = services ? 'service' : 'goods';
    return DropdownButtonFormField<InvProduct>(
      key: ValueKey<String>('add_field_$kind'),
      value: null,
      isExpanded: true,
      dropdownColor: ThemeConstants.primaryBlue,
      decoration: ThemeConstants.invInputDecoration(services ? (sw ? 'Huduma' : 'Service') : (sw ? 'Bidhaa' : 'Goods')),
      hint: Text(services ? (sw ? 'Chagua huduma ya kuongeza' : 'Choose a service to add') : (sw ? 'Chagua bidhaa ya kuongeza' : 'Choose goods to add'), style: ThemeConstants.captionStyle),
      style: ThemeConstants.bodyStyle,
      items: <DropdownMenuItem<InvProduct>>[
        for (final InvProduct p in pool)
          DropdownMenuItem<InvProduct>(
            key: ValueKey<String>('add_pick_${p.id}'),
            value: p,
            child: Text('${p.name} — ${p.sellingPrice.toStringAsFixed(0)}', overflow: TextOverflow.ellipsis),
          ),
      ],
      onChanged: (InvProduct? p) {
        if (p != null) _choose(p);
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final bool sw = _sw;
    final InventoryProvider inv = context.watch<InventoryProvider>();
    final List<InvProduct> active = inv.products.where((InvProduct p) => p.status == 'active').toList()..sort((InvProduct a, InvProduct b) => a.name.toLowerCase().compareTo(b.name.toLowerCase()));
    final List<InvProduct> services = active.where((InvProduct p) => p.isService).toList();
    final List<InvProduct> goods = active.where((InvProduct p) => !p.isService).toList();

    return Padding(
      padding: EdgeInsets.fromLTRB(20.w, 20.h, 20.w, MediaQuery.of(context).viewInsets.bottom + 20.h),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Text('${sw ? 'Ongeza kwenye bili' : 'Add to the bill'} — #${widget.sale.number}', style: ThemeConstants.bodyStyle.copyWith(fontWeight: FontWeight.bold, fontSize: 15.sp)),
            SizedBox(height: 4.h),
            Text(
              sw ? 'Zinaongezwa kwenye bili hii hii, si mauzo mapya. Bili iliyolipwa itakuwa ya malipo sehemu hadi ulipe tofauti.' : 'They are added to this same bill, not a new sale. A paid bill becomes partly paid until the difference is paid.',
              style: ThemeConstants.captionStyle,
            ),
            SizedBox(height: 12.h),
            _field(services: true, pool: services),
            SizedBox(height: 10.h),
            _field(services: false, pool: goods),
            SizedBox(height: 12.h),
            for (int i = 0; i < _lines.length; i++) _lineCard(i, inv),
            if (_lines.isNotEmpty)
              Text(
                sw ? 'Bili inaongezeka kwa: TZS ${_sum().toStringAsFixed(0)}' : 'The bill grows by: TZS ${_sum().toStringAsFixed(0)}',
                key: const ValueKey<String>('add_sum'),
                style: ThemeConstants.bodyStyle.copyWith(fontWeight: FontWeight.w700),
              ),
            if (_problem != null)
              Padding(
                padding: EdgeInsets.only(top: 8.h),
                child: Text(_problem!, key: const ValueKey<String>('add_error'), style: ThemeConstants.captionStyle.copyWith(color: ThemeConstants.errorText)),
              ),
            SizedBox(height: 16.h),
            InvPrimaryButton(key: const ValueKey<String>('add_save'), busy: _busy, label: sw ? 'Ongeza kwenye bili' : 'Add to the bill', onPressed: _save),
          ],
        ),
      ),
    );
  }

  Widget _lineCard(final int i, final InventoryProvider inv) {
    final bool sw = _sw;
    final _AddLine l = _lines[i];
    // A service can name who may do it; then only those people are offered.
    final List<Map<String, String>> staff = <Map<String, String>>[
      for (final Map<String, String> s in inv.salonStaff)
        if (l.product.staffIds.isEmpty || l.product.staffIds.contains(s['id'])) s,
    ];
    return Container(
      key: ValueKey<String>('add_line_$i'),
      margin: EdgeInsets.only(bottom: 10.h),
      padding: EdgeInsets.all(10.w),
      decoration: BoxDecoration(border: Border.all(color: Colors.white24), borderRadius: BorderRadius.circular(10.r)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Expanded(child: Text(l.product.name, style: ThemeConstants.bodyStyle.copyWith(fontWeight: FontWeight.w700))),
              IconButton(key: ValueKey<String>('add_remove_$i'), onPressed: () => setState(() => _lines.removeAt(i)), icon: Icon(Icons.close_rounded, color: ThemeConstants.errorRed, size: 20.sp)),
            ],
          ),
          Row(
            children: <Widget>[
              Expanded(
                child: InvTextField(key: ValueKey<String>('add_qty_$i'), controller: l.qty, label: sw ? 'Idadi' : 'Quantity', keyboardType: TextInputType.number, inputFormatters: <TextInputFormatter>[FilteringTextInputFormatter.digitsOnly]),
              ),
              SizedBox(width: 10.w),
              Expanded(
                child: InvTextField(key: ValueKey<String>('add_price_$i'), controller: l.price, label: sw ? 'Bei (TZS)' : 'Price (TZS)', keyboardType: TextInputType.number, inputFormatters: <TextInputFormatter>[ThousandsFormatter()]),
              ),
            ],
          ),
          if (l.product.isService) ...<Widget>[
            SizedBox(height: 8.h),
            DropdownButtonFormField<String>(
              key: ValueKey<String>('add_staff_$i'),
              value: staff.any((Map<String, String> s) => s['id'] == l.staffId) ? l.staffId : null,
              isExpanded: true,
              dropdownColor: ThemeConstants.primaryBlue,
              decoration: ThemeConstants.invInputDecoration(sw ? 'Muhudumu' : 'Staff member'),
              style: ThemeConstants.bodyStyle,
              items: <DropdownMenuItem<String>>[
                for (final Map<String, String> s in staff) DropdownMenuItem<String>(value: s['id'], child: Text(s['name'] ?? '')),
              ],
              onChanged: (String? v) => setState(() => l.staffId = v),
            ),
            if (l.goods.isNotEmpty) ...<Widget>[
              SizedBox(height: 8.h),
              Text(sw ? 'Bidhaa zilizotumika' : 'Goods used', style: ThemeConstants.captionStyle),
              for (int g = 0; g < l.goods.length; g++)
                Padding(
                  padding: EdgeInsets.only(top: 6.h),
                  child: Row(
                    children: <Widget>[
                      Expanded(child: Text(l.goods[g].name, style: ThemeConstants.bodyStyle)),
                      SizedBox(
                        width: 80.w,
                        child: InvTextField(key: ValueKey<String>('add_good_${i}_$g'), controller: l.goods[g].qty, label: sw ? 'Idadi' : 'Qty', keyboardType: TextInputType.number, inputFormatters: <TextInputFormatter>[FilteringTextInputFormatter.digitsOnly]),
                      ),
                    ],
                  ),
                ),
            ],
          ],
        ],
      ),
    );
  }
}

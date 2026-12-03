import 'dart:math' as math;

import 'package:auto_size_text/auto_size_text.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:provider/provider.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../../../../constants/theme_constants.dart';
import '../../../../providers/auth_provider.dart';
import '../../../../services/localization_service.dart';
import '../../models/inv_brand.dart';
import '../../models/inv_capabilities.dart';
import '../../models/inv_category.dart';
import '../../models/inv_product.dart';
import '../../models/inv_product_unit.dart';
import '../../models/salon_models.dart';
import '../../services/salon_api.dart';
import '../../providers/inventory_provider.dart';
import '../inventory_home.dart';
import '../salon/service_materials_screen.dart';
import '../widgets/inventory_widgets.dart';
import '../widgets/joined_sections.dart';
import 'product_form_logic.dart';
import 'product_form_sections.dart';
import 'product_units_screen.dart';
import '../../../../utils/localized_name.dart';

class AddEditProductScreen extends StatefulWidget {
  const AddEditProductScreen({super.key, this.product, this.goodsOnly = false});
  /// null => add mode, otherwise edit this existing product.
  final InvProduct? product;

  /// Opened from a service's goods list: it is goods being added, so the service switch is off and not shown.
  final bool goodsOnly;

  /// How the salon's units are read (the server; tests replace it).
  static Future<List<SalonDepartment>> Function() unitsReader = () => SalonApi().departments();

  @override
  State<AddEditProductScreen> createState() => _AddEditProductScreenState();
}

class _AddEditProductScreenState extends State<AddEditProductScreen> {
  // Basic controllers
  final TextEditingController _name = TextEditingController();
  final TextEditingController _sku = TextEditingController();
  final TextEditingController _category = TextEditingController();
  final TextEditingController _cost = TextEditingController();
  final TextEditingController _price = TextEditingController();
  final TextEditingController _qty = TextEditingController();
  final TextEditingController _minStock = TextEditingController(text: '0');
  final TextEditingController _barcode = TextEditingController();
  final TextEditingController _description = TextEditingController();

  // Salon: a SERVICE has no stock; how long it takes, and after how many weeks to remind the client to come back.
  bool _isService = false;
  /// Salon: the unit (hair, nails, spa ...) it belongs to, and the units to choose from (null until read).
  int? _departmentId;
  List<SalonDepartment>? _units;
  final TextEditingController _duration = TextEditingController();
  final TextEditingController _rebook = TextEditingController();
  final TextEditingController _commission = TextEditingController();
  final TextEditingController _commissionFixed = TextEditingController();
  bool _commissionOn = false;
  // Salon: a Late in/out service (its money is the staff's, never the business's)
  bool _lateInOut = false;
  final TextEditingController _packageSessions = TextEditingController();
  final TextEditingController _packageDays = TextEditingController();
  bool _isPackage = false;
  int? _packageServiceId;
  // Salon: who may do this service (none chosen = anyone) and its price options (short / medium / long hair).
  final Set<String> _staffIds = <String>{};
  final List<_OptionDraft> _options = <_OptionDraft>[];

  String _unit = 'crate';
  // How many of `_unit` the cost/selling price below cover, e.g. "5" for "per 5 KG".
  final TextEditingController _unitFactor = TextEditingController(text: '1');
  bool _active = true;
  bool _isWholesale = true; // ON = wholesale (default)
  int? _categoryId;
  int? _brandId;
  bool _saving = false;

  // What kind of goods (counted, by weight, by volume); only a new product chooses it.
  ProductMeasure _measure = ProductMeasure.count;
  // Extra ways to sell it (carton, pack ...) being typed, and sizes / colours being typed.
  final List<UnitDraft> _unitDrafts = <UnitDraft>[];
  final List<VariantDraft> _variantDrafts = <VariantDraft>[];
  bool _hasVariants = false;
  // The product's own unit's price at the OTHER level (retail <-> wholesale), optional.
  final TextEditingController _otherPrice = TextEditingController();
  // This product's VAT rate; empty = the business's default.
  final TextEditingController _vat = TextEditingController();
  // Stock is typed in this unit: 1 = the base unit (g, ml, pcs), 1000 = kg / litre. Always whole numbers.
  int _stockUnitFactor = 1;
  // Once the user has picked a unit themselves we stop choosing one for them.
  bool _unitTouched = false;
  // The other sizes / colours of this product (edit mode).
  List<InvProduct> _family = <InvProduct>[];
  final TextEditingController _variantLabel = TextEditingController();
  String? _saveError;

  // Editing goods by weight or volume: the prices on screen are per kg / litre (they are stored per gram /
  // millilitre). Done once, as soon as the business's settings say this is not a depot.
  bool _editPricesConverted = false;

  bool _isSkuAutoGenerated = true;
  String _lastGeneratedSku = '';

  // Barcode mirrors SKU until the user manually types something different.
  bool _isBarcodeAutoGenerated = true;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final InvProduct? p = widget.product;
    if (p == null || _editPricesConverted) return;
    // The settings may arrive after the page opens, so this waits for them instead of guessing at initState.
    final InvCapabilities caps = Provider.of<InventoryProvider>(context).capabilities;
    if (!caps.isDepot && _measure != ProductMeasure.count) {
      _editPricesConverted = true;
      // By weight or volume the price is typed per kg / litre, the stock in grams / millilitres.
      _cost.text = formatAmount(p.costPrice * _measure.bigFactor);
      _price.text = formatAmount(p.sellingPrice * _measure.bigFactor);
    }
  }

  Future<void> _readUnits() async {
    try {
      final List<SalonDepartment> units = await AddEditProductScreen.unitsReader();
      if (mounted) setState(() => _units = units);
    } on Object {
      // the unit is not offered; the item stays in the salon as a whole
    }
  }

  @override
  void initState() {
    super.initState();
    if (context.read<InventoryProvider>().salonMode) _readUnits();
    final InvProduct? p = widget.product;
    final InvCapabilities caps = context.read<InventoryProvider>().capabilities;
    if (p == null) {
      _generateSku();
      // A new thing in a salon is a service far more often than goods.
      _isService = context.read<InventoryProvider>().salonMode && !widget.goodsOnly;
      // A depot starts on crates; everyone else on single pieces.
      if (!caps.isDepot) {
        _unit = 'pcs';
        _isWholesale = caps.saleTier == 'wholesale';
      }
    } else {
      _isSkuAutoGenerated = false;
      _name.text = p.name;
      _sku.text = p.sku;
      _description.text = p.description ?? '';
      _category.text = p.categoryName ?? p.category;
      _cost.text = formatAmount(p.costPrice);
      _price.text = formatAmount(p.sellingPrice);
      _qty.text = p.quantity.toString();
      _minStock.text = p.minStock.toString();
      _barcode.text = p.barcode;
      _unit = p.unit;
      _unitFactor.text = p.unitFactor.toString();
      _active = p.status == 'active';
      _categoryId = p.categoryId;
      _brandId = p.brandId;
      _isWholesale = p.isWholesale;
      _measure = ProductMeasure.parse(p.measure);
      _vat.text = p.taxPercent == null ? '' : _plainNumber(p.taxPercent!);
      _hasVariants = p.isVariant;
      _variantLabel.text = p.variantLabel ?? '';
      _isService = p.isService;
      _departmentId = p.departmentId;
      _duration.text = p.durationMinutes?.toString() ?? '';
      _rebook.text = p.rebookAfterWeeks?.toString() ?? '';
      _commission.text = p.commissionPercent == null ? '' : _plainNumber(p.commissionPercent!);
      _commissionFixed.text = p.commissionFixed == null ? '' : formatAmount(p.commissionFixed);
      _commissionOn = p.commissionPercent != null || p.commissionFixed != null;
      _lateInOut = p.lateInOut;
      _isPackage = p.isPackage;
      _packageServiceId = p.packageServiceId;
      _packageSessions.text = p.packageSessions?.toString() ?? '';
      _packageDays.text = p.packageValidDays?.toString() ?? '';
      _staffIds.addAll(p.staffIds);
      for (final PriceOption o in p.priceOptions) {
        _options.add(_OptionDraft(o.label, formatAmount(o.price)));
      }
    }
    _name.addListener(_onNameChanged);
    if (context.read<InventoryProvider>().salonMode) {
      // the people to pick from ("who can do it")
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) context.read<InventoryProvider>().fetchSalonStaff();
      });
    }
    _sku.addListener(_onSkuChanged);
    _barcode.addListener(_onBarcodeChanged);
    _cost.addListener(_rebuild);
    _price.addListener(_rebuild);
    _unitFactor.addListener(_rebuild);
    _qty.addListener(_rebuild);

    WidgetsBinding.instance.addPostFrameCallback((_) {
      final InventoryProvider inv = context.read<InventoryProvider>()
        ..fetchCategories()
        ..fetchBrands()
        ..fetchCapabilities();
      final InvProduct? existing = widget.product;
      if (existing != null && existing.familyId != null) {
        inv.fetchFamily(existing.familyId!).then((List<InvProduct> family) {
          if (mounted) setState(() => _family = family);
        });
      }
    });
  }

  void _onNameChanged() {
    if (_isSkuAutoGenerated && widget.product == null) {
      _generateSku(_name.text);
    }
  }

  void _onSkuChanged() {
    if (_sku.text != _lastGeneratedSku) {
      _isSkuAutoGenerated = false;
    }
    // Keep barcode in sync with SKU as long as the user hasn't customized it.
    if (_isBarcodeAutoGenerated) {
      _barcode.value = TextEditingValue(
        text: _sku.text,
        selection: TextSelection.collapsed(offset: _sku.text.length),
      );
    }
    if (mounted) setState(() {});
  }

  void _onBarcodeChanged() {
    // If the user typed something different from the current SKU, stop auto-sync.
    if (_barcode.text != _sku.text) {
      _isBarcodeAutoGenerated = false;
    }
    if (mounted) setState(() {});
  }

  void _generateSku([String? inputName]) {
    String prefix = 'SKU';
    final name = (inputName ?? _name.text).trim();
    if (name.isNotEmpty) {
      final parts = name.split(RegExp(r'\s+'));
      if (parts.length >= 2) {
        String p1 = parts[0].replaceAll(RegExp(r'[^a-zA-Z]'), '').toUpperCase();
        String p2 = parts[1].replaceAll(RegExp(r'[^a-zA-Z]'), '').toUpperCase();
        p1 = p1.length >= 3 ? p1.substring(0, 3) : (p1.isEmpty ? 'SKU' : p1.padRight(3, 'X'));
        p2 = p2.length >= 3 ? p2.substring(0, 3) : (p2.isEmpty ? '' : p2.padRight(3, 'X'));
        prefix = p2.isEmpty ? p1 : '$p1-$p2';
      } else {
        String p1 = parts[0].replaceAll(RegExp(r'[^a-zA-Z]'), '').toUpperCase();
        p1 = p1.length >= 3 ? p1.substring(0, 3) : (p1.isEmpty ? 'SKU' : p1.padRight(3, 'X'));
        prefix = p1;
      }
    }
    final int randomNum = 1000 + math.Random().nextInt(9000);
    _lastGeneratedSku = '$prefix-$randomNum';
    _isSkuAutoGenerated = true; // temporarily set true to bypass listener
    
    // update controller without triggering the focus change or caret reset if possible, 
    // but text update resets caret. To prevent caret jump when typing _name, 
    // we only update _sku value if it's not focused.
    _sku.value = TextEditingValue(
      text: _lastGeneratedSku,
      selection: TextSelection.collapsed(offset: _lastGeneratedSku.length),
    );
    // Mirror to barcode if user hasn't customized it.
    if (_isBarcodeAutoGenerated) {
      _barcode.value = TextEditingValue(
        text: _lastGeneratedSku,
        selection: TextSelection.collapsed(offset: _lastGeneratedSku.length),
      );
    }
  }

  void _rebuild() {
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    _name.removeListener(_onNameChanged);
    _sku.removeListener(_onSkuChanged);
    _barcode.removeListener(_onBarcodeChanged);
    _cost.removeListener(_rebuild);
    _price.removeListener(_rebuild);
    _qty.removeListener(_rebuild);
    _unitFactor.removeListener(_rebuild);
    _name.dispose();
    _sku.dispose();
    _category.dispose();
    _cost.dispose();
    _price.dispose();
    _qty.dispose();
    _minStock.dispose();
    _barcode.dispose();
    _unitFactor.dispose();
    _description.dispose();
    _otherPrice.dispose();
    _vat.dispose();
    _variantLabel.dispose();
    _duration.dispose();
    _rebook.dispose();
    _commission.dispose();
    _commissionFixed.dispose();
    _packageSessions.dispose();
    _packageDays.dispose();
    for (final _OptionDraft o in _options) {
      o.dispose();
    }
    for (final UnitDraft d in _unitDrafts) {
      d.dispose();
    }
    for (final VariantDraft d in _variantDrafts) {
      d.dispose();
    }
    super.dispose();
  }

  /// 18 -> "18", 16.5 -> "16.5" (no trailing ".0").
  String _plainNumber(double v) => v % 1 == 0 ? v.toInt().toString() : v.toString();

  @override
  Widget build(BuildContext context) {
    final loc = context.watch<LocalizationService>();
    // What this business's inventory is set up to do. A depot keeps this page as it always was; every other
    // kind of business gets the same page without the crate / Jumla mode and with selling units, sizes and VAT.
    final InvCapabilities caps = context.watch<InventoryProvider>().capabilities;
    final bool sw = loc.isSwahili;
    final bool creating = widget.product == null;
    final bool salon = context.watch<InventoryProvider>().salonMode;
    // A salon's service is a name, a price, a time and a rate: none of the shelf's paperwork (SKU, barcode, packs, VAT).
    final bool salonService = salon && _isService;
    if (creating && !_unitTouched && !caps.isDepot && _unit == 'crate') {
      _unit = 'pcs'; // the settings arrived after the page opened
    }
    return Scaffold(
      backgroundColor: Colors.transparent,
      appBar: ThemeConstants.buildAppBar(
        salon
            ? (sw
                ? '${widget.product == null ? 'Ongeza' : 'Hariri'} ${_isService ? 'huduma' : 'bidhaa'}'
                : '${widget.product == null ? 'Add' : 'Edit'} ${_isService ? 'service' : 'goods'}')
            : widget.product == null
                ? loc.translate('add_product')
                : loc.translate('edit_product'),
        actions: [
          TextButton.icon(
            onPressed: _saving ? null : _onSave,
            icon: _saving
                ? SizedBox(
                    width: 16.w,
                    height: 16.w,
                    child: const CircularProgressIndicator(
                        strokeWidth: 2, color: Colors.white),
                  )
                : Icon(Icons.save, size: 18.sp, color: Colors.greenAccent.shade400),
            label: Text(
              loc.translate('save'),
              style: TextStyle(
                  color: Colors.greenAccent.shade400,
                  fontWeight: FontWeight.bold,
                  fontSize: 13.sp),
            ),
            style: TextButton.styleFrom(
              foregroundColor: Colors.greenAccent.shade400,
              padding: EdgeInsets.symmetric(horizontal: 10.w),
            ),
          ),
          IconButton(
            icon: Icon(Icons.delete_outline, size: 20.sp),
            tooltip: loc.translate('delete'),
            onPressed: _onDelete,
          ),
        ],
      ),
      // The inventory's own footer, lit on Products (this is where the form belongs). Its buttons bring the
      // inventory home back to the front on the section they stand for: the gear is the inventory's Settings.
      bottomNavigationBar: InventoryFooter(
        salon: context.read<InventoryProvider>().salonMode,
        index: InvFooterSlot.products,
        productsIndex: InvFooterSlot.products,
        salesIndex: -1,
        settingsIndex: -1,
        onTap: (int slot) => InventoryHome.goToFooterSlot(context, slot),
      ),
      body: Stack(
        children: [
          const ColoredBox(
            color: ThemeConstants.primaryBlue,
            child: SizedBox.expand(),
          ),
          SafeArea(
            child: SingleChildScrollView(
              // Room around the card so its shadow is seen on the sides and underneath, not clipped at the edge.
              padding: EdgeInsets.fromLTRB(9.w, 12.h, 9.w, 28.h),
              // One joined card, the Depot settings look (glass fill, cyan edge and glow): the sections are told
              // apart by glowing divider lines, not by gaps, and the fields sitting side by side by a vertical one.
              child: Container(
                key: const ValueKey<String>('product_card'),
                clipBehavior: Clip.antiAlias,
                decoration: joinedCardDecoration(),
                foregroundDecoration: joinedCardBorder(),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                      // Business Mode Toggle (Wholesale vs Retail) -- a depot prices each product its own way;
                      // every other kind of business has its price level set once, for the whole business.
                      if (caps.isDepot) ...[
                      Padding(
                        padding: EdgeInsets.all(10.w),
                        child: Container(
                        padding: EdgeInsets.symmetric(horizontal: 12.w, vertical: 8.h),
                        decoration: BoxDecoration(
                          color: _isWholesale
                              ? ThemeConstants.primaryCyan.withValues(alpha: 0.12)
                              : ThemeConstants.primaryOrange.withValues(alpha: 0.12),
                          borderRadius: BorderRadius.circular(14.r),
                          border: Border.all(
                            color: _isWholesale
                                ? ThemeConstants.primaryCyan.withValues(alpha: 0.35)
                                : ThemeConstants.primaryOrange.withValues(alpha: 0.35),
                          ),
                        ),
                        child: Row(
                          children: [
                            Icon(
                              _isWholesale ? Icons.inventory_2_outlined : Icons.shopping_cart_outlined,
                              color: _isWholesale ? ThemeConstants.primaryCyan : ThemeConstants.primaryOrange,
                              size: 22.sp,
                            ),
                            SizedBox(width: 10.w),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    _isWholesale ? LocalizationService.instance.translate('wholesale_mode') : LocalizationService.instance.translate('retail_mode'),
                                    style: ThemeConstants.bodyStyle.copyWith(
                                      fontWeight: FontWeight.bold,
                                      color: _isWholesale ? ThemeConstants.primaryCyan : ThemeConstants.primaryOrange,
                                    ),
                                  ),
                                  Text(
                                    _isWholesale
                                        ? LocalizationService.instance.translate('wholesale_hides_variants_and_the_actual')
                                        : LocalizationService.instance.translate('retail_default_shows_single_unit_measures'),
                                    style: ThemeConstants.captionStyle.copyWith(fontSize: 10.sp),
                                  ),
                                ],
                              ),
                            ),
                            Switch(
                              value: _isWholesale,
                              activeThumbColor: ThemeConstants.primaryCyan,
                              onChanged: (v) {
                                setState(() {
                                  _unitTouched = true;
                                  _isWholesale = v;
                                  if (_isWholesale && (_unit == 'pcs' || _unit == 'bottle')) {
                                    _unit = 'crate';
                                  } else if (!_isWholesale && _unit == 'crate') {
                                    _unit = 'pcs';
                                  }
                                });
                              },
                            ),
                          ],
                        ),
                      ),
                      ),
                      _sectionDivider('mode'),
                      ],

                      _section(
                        id: 'details',
                        icon: Icons.inventory_2_outlined,
                        title: salonService ? (sw ? 'Taarifa za huduma' : 'Service details') : (sw ? 'Taarifa za bidhaa' : 'Product details'),
                        children: [
                          if (salonService)
                            _input(loc.translate('name'), _name, hint: sw ? 'mf. Kusuka rasta (ndefu)' : 'e.g. Braids (long)')
                          else
                          _twoCol(
                            left: _input(loc.translate('name'), _name,
                                hint: 'e.g. Coca-Cola 350ml'),
                            right: _input(loc.translate('sku_code'), _sku,
                                hint: 'e.g. COC-8429',
                                readOnly: true,
                                suffixIcon: IconButton(
                                  icon: const Icon(Icons.refresh, color: ThemeConstants.primaryOrange, size: 20),
                                  onPressed: _generateSku,
                                  tooltip: loc.translate('auto_generate_sku'),
                                  padding: EdgeInsets.zero,
                                )),
                          ),
                          SizedBox(height: 10.h),
                          _sectionTitle(salonService ? (sw ? 'Maelezo (si lazima)' : 'Notes (optional)') : loc.translate('product_description')),
                          _boxField(_description,
                              hint: salonService
                                  ? (sw ? 'mf. Inajumuisha kuosha na mafuta.' : 'e.g. Includes a wash and oil.')
                                  : 'e.g. Cold carbonated soft drink in 350ml glass bottles.'),
                          // A salon sells services too; nobody else is asked about them.
                          if ((salon || _isService) && !widget.goodsOnly) ..._serviceFields(sw),
                        ],
                      ),
                      // A depot in retail mode sells it in packs too: the real selling units (they used to be
                      // inputs that were never saved).
                      if (caps.isDepot && !_isWholesale && creating) ...[
                        _sectionDivider('depot_units'),
                        _section(
                          id: 'depot_units',
                          children: [
                        UnitsEditor(
                          drafts: _unitDrafts,
                          baseUnit: _unit,
                          sw: sw,
                          depotLabels: true,
                          onAdd: () => setState(() => _unitDrafts.add(UnitDraft())),
                          onRemove: (UnitDraft d) => setState(() {
                            _unitDrafts.remove(d);
                            d.dispose();
                          }),
                        ),
                          ],
                        ),
                      ],

                      _sectionDivider('pricing'),
                      _section(
                        id: 'pricing',
                        icon: Icons.payments_outlined,
                        title: _isService ? (sw ? 'Bei na kundi' : 'Price & category') : loc.translate('inventory_pricing'),
                        children: [
                          _twoCol(
                            left: _categoryPicker(loc),
                            right: _brandPicker(loc, service: salonService),
                          ),
                          // A service is named by what it is (Knotless braids, Eyebrow shaping): that goes in the name. The brand
                          // is only the make of a product the service uses, and many services use none.
                          if (salonService)
                            Padding(
                              padding: EdgeInsets.only(top: 6.h),
                              child: Text(
                                sw
                                    ? 'Kundi: chagua aina ya huduma (mmiliki huyaongeza kwenye Makundi). Chapa: si lazima, chagua tu kama huduma inatumia bidhaa ya chapa fulani; huduma nyingi (kama kutengeneza nyusi) hazihitaji. Jina la mtindo, kama Knotless Braids, liandikwe kwenye jina la huduma.'
                                    : 'Category: the kind of service (the owner adds categories under Categories). Brand: optional, only if the service uses a product of a particular brand; many services (like eyebrow shaping) need none. A style name such as Knotless Braids belongs in the service name.',
                                key: const Key('service_brand_hint'),
                                style: ThemeConstants.bodyStyle.copyWith(fontSize: 11.sp, color: Colors.white70),
                              ),
                            ),
                          SizedBox(height: 8.h),
                          ..._unitPriceStock(loc, caps),
                          if (_int(_qty.text) < _int(_minStock.text))
                            Padding(
                              padding: EdgeInsets.only(top: 6.h),
                              child: Container(
                                padding: EdgeInsets.symmetric(
                                    horizontal: 8.w, vertical: 6.h),
                                decoration: BoxDecoration(
                                    color: Colors.orange.shade700,
                                    borderRadius: BorderRadius.circular(10.r)),
                                child: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    Icon(Icons.warning_amber_rounded,
                                        color: Colors.white, size: 18.sp),
                                    SizedBox(width: 6.w),
                                    Text(loc.translate('low_stock_alert'),
                                        style: ThemeConstants.captionStyle.copyWith(
                                            color: Colors.white, fontSize: 11.sp)),
                                  ],
                                ),
                              ),
                            ),
                        ],
                      ),
                      // ---- everything beyond the basics: other ways to sell it, sizes / colours, VAT ----
                      if (!salonService) ...[
                      _sectionDivider('extras'),
                      _section(
                        id: 'extras',
                        // A depot's only extra is the VAT section, which has a title of its own.
                        icon: caps.isDepot ? null : Icons.tune_rounded,
                        title: caps.isDepot ? null : (sw ? 'Mengineyo (si lazima)' : 'Extra options (optional)'),
                        children: _extras(loc, caps),
                      ),
                      ],
                      if (_saveError != null)
                        Padding(
                          padding: EdgeInsets.fromLTRB(10.w, 10.h, 10.w, 0),
                          child: Text(_saveError!,
                              key: const ValueKey<String>('product_save_error'),
                              style: ThemeConstants.captionStyle.copyWith(color: ThemeConstants.errorText, fontSize: 12.sp)),
                        ),
                      // (Who created the product is not shown here: the server records it from the signed-in user.)
                      _sectionDivider('barcode'),
                      _section(
                        id: 'barcode',
                        icon: Icons.qr_code_2_rounded,
                        title: salonService ? (sw ? 'Hali' : 'Status') : (sw ? 'Barcode na hali' : 'Barcode & status'),
                        children: [
                          // Each size / colour carries its own barcode; the status still applies to all of them.
                          // (A service has no barcode to print.)
                          if ((creating && _hasVariants) || salonService) ...[
                            _switchRow(loc.translate('status'), _active, (v) => setState(() => _active = v)),
                          ] else ...[
                          _twoCol(
                            left: _input(
                              loc.translate('barcode_qr'),
                              _barcode,
                              hint: loc.translate('auto_filled_from_sku'),
                              readOnly: true,
                              suffixIcon: _isBarcodeAutoGenerated
                                  ? Tooltip(
                                      message: loc.translate('auto_synced_with_sku'),
                                      child: Icon(Icons.link,
                                          color: Colors.greenAccent, size: 18.sp),
                                    )
                                  : IconButton(
                                      icon: Icon(Icons.sync,
                                          color: ThemeConstants.primaryOrange,
                                          size: 18.sp),
                                      tooltip: loc.translate('reset_to_sku'),
                                      padding: EdgeInsets.zero,
                                      onPressed: () => setState(() {
                                        _isBarcodeAutoGenerated = true;
                                        _barcode.text = _sku.text;
                                      }),
                                    ),
                            ),
                            right: _switchRow(loc.translate('status'), _active,
                                (v) => setState(() => _active = v)),
                          ),
                          // The QR code of the barcode, under it: the last thing on the page.
                          if (_barcode.text.isNotEmpty) ...[
                            SizedBox(height: 10.h),
                            _qrPreview(loc),
                          ],
                          ],
                        ],
                      ),

                  ],
                ),
              ),
            ),
          )
        ],
      ),
    );
  }

  // UI building blocks

  /// The QR code of the barcode, with what it says. The last thing on the page: it only mirrors the barcode above.
  Widget _qrPreview(LocalizationService loc) => Container(
        key: const ValueKey<String>('qr_preview'),
        padding: EdgeInsets.all(10.w),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(12.r),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.center,
          children: [
            QrImageView(
              data: _barcode.text,
              version: QrVersions.auto,
              size: 80.w,
              backgroundColor: Colors.white,
            ),
            SizedBox(width: 12.w),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(loc.translate('qr_preview'),
                      style: TextStyle(color: Colors.black87, fontWeight: FontWeight.bold, fontSize: 12.sp)),
                  SizedBox(height: 4.h),
                  Text(_barcode.text,
                      style: TextStyle(color: Colors.black54, fontSize: 11.sp, fontFamily: 'monospace'),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis),
                  SizedBox(height: 4.h),
                  Text(
                    _isBarcodeAutoGenerated ? '✓ ${loc.translate('barcode_equals_sku')}' : '⚠ ${loc.translate('custom_barcode')}',
                    style: TextStyle(
                        color: _isBarcodeAutoGenerated ? Colors.green.shade700 : Colors.orange.shade700, fontSize: 10.sp),
                  ),
                ],
              ),
            ),
          ],
        ),
      );


  /// One section of the joined card: an optional icon + title, then its fields. Sections are told apart by
  /// [_sectionDivider], not by gaps or boxes of their own.
  Widget _section({required String id, String? title, IconData? icon, required List<Widget> children}) {
    return Padding(
      key: ValueKey<String>('product_section_$id'),
      padding: EdgeInsets.symmetric(horizontal: 10.w, vertical: 12.h),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          if (title != null) ...<Widget>[
            Row(
              children: <Widget>[
                if (icon != null) ...<Widget>[
                  Icon(icon, color: Colors.white70, size: 18.sp),
                  SizedBox(width: 8.w),
                ],
                Expanded(
                  child: Text(
                    title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: ThemeConstants.headingStyle.copyWith(fontSize: 15.sp),
                  ),
                ),
              ],
            ),
            SizedBox(height: 10.h),
          ],
          ...children,
        ],
      ),
    );
  }

  /// The unit to save: the one chosen, or the salon as a whole ("general") when none is (only once the units were read).
  int? _unitToSend() {
    final List<SalonDepartment>? units = _units;
    if (units == null || units.isEmpty) return null;
    return _departmentId ?? units.where((SalonDepartment d) => d.isGeneral).firstOrNull?.id;
  }

  /// The glowing line between two sections (the one Depot settings and the dashboard draw).
  Widget _sectionDivider(String above) => SectionGlowDivider(key: ValueKey<String>('product_section_divider_$above'));

  /// Salon: is this a service (no stock), how long it takes, and when to remind the client to come back.
  List<Widget> _serviceFields(bool sw) => <Widget>[
        // the unit it belongs to, for what each unit earns (none = the salon as a whole)
        if (_units != null && _units!.isNotEmpty) ...<Widget>[
          SizedBox(height: 10.h),
          DropdownButtonFormField<int?>(
            key: const ValueKey<String>('product_department'),
            initialValue: _units!.any((SalonDepartment d) => d.id == _departmentId && !d.isGeneral) ? _departmentId : null,
            isExpanded: true,
            dropdownColor: ThemeConstants.primaryBlue,
            style: ThemeConstants.bodyStyle,
            decoration: _decoration(sw ? 'Kitengo' : 'Unit'),
            items: <DropdownMenuItem<int?>>[
              DropdownMenuItem<int?>(child: Text(sw ? 'Salon (jumla)' : 'Salon (general)', style: ThemeConstants.bodyStyle)),
              for (final SalonDepartment d in _units!)
                if (!d.isGeneral && (d.active || d.id == _departmentId))
                  DropdownMenuItem<int?>(value: d.id, child: Text(d.label(sw: sw), overflow: TextOverflow.ellipsis, style: ThemeConstants.bodyStyle)),
            ],
            onChanged: (int? v) => setState(() => _departmentId = v),
          ),
        ],
        SizedBox(height: 10.h),
        _switchRow(sw ? 'Hii ni huduma (haina stock)' : 'This is a service (no stock)', _isService,
            (bool v) => setState(() => _isService = v)),
        if (_isService) ...[
          SizedBox(height: 8.h),
          _twoCol(
            left: _input(sw ? 'Muda (dakika)' : 'Duration (minutes)', _duration,
                keyboard: TextInputType.number, hint: 'e.g. 120', inputFormatters: [FilteringTextInputFormatter.digitsOnly]),
            right: _input(sw ? 'Mkumbushe baada ya (wiki)' : 'Remind after (weeks)', _rebook,
                keyboard: TextInputType.number, hint: 'e.g. 6', inputFormatters: [FilteringTextInputFormatter.digitsOnly]),
          ),
          SizedBox(height: 8.h),
          _switchRow(sw ? 'Huduma ya Late in/out' : 'Late in/out service', _lateInOut, (bool v) => setState(() => _lateInOut = v), key: const ValueKey<String>('service_late_switch')),
          Padding(
            padding: EdgeInsets.only(top: 4.h, left: 4.w),
            child: Text(
              sw ? 'Inachoingiza si cha biashara: kinawekwa kando kwa wafanyakazi (Late in/out) na hakihesabiwi kwenye mauzo.' : 'What it brings in does not belong to the business: it is kept apart for the staff (Late in/out) and never counted in sales.',
              style: ThemeConstants.captionStyle,
            ),
          ),
          SizedBox(height: 8.h),
          _switchRow(sw ? 'Mhudumu apate kamisheni' : 'Stylist earns a commission', _commissionOn, (bool v) => setState(() => _commissionOn = v), key: const ValueKey<String>('service_commission_switch')),
          if (_commissionOn) ...[
            SizedBox(height: 8.h),
            _twoCol(
              left: _input(sw ? 'Asilimia (%)' : 'Percent (%)', _commission, keyboard: const TextInputType.numberWithOptions(decimal: true), hint: 'e.g. 30'),
              right: _input(sw ? 'Au kiasi (TZS)' : 'Or fixed (TZS)', _commissionFixed, keyboard: TextInputType.number, hint: 'e.g. 2,000', inputFormatters: [ThousandsFormatter()]),
            ),
          ],
          ..._staffAndOptions(sw),
          ..._packageSection(sw),
        ],
      ];

  /// Salon: sell this as a package (several visits of one service, paid once).
  List<Widget> _packageSection(bool sw) {
    final InventoryProvider inv = context.watch<InventoryProvider>();
    final List<InvProduct> targets = inv.products.where((InvProduct p) => p.isService && !p.isPackage && p.id != widget.product?.id && p.status == 'active').toList();

    return <Widget>[
      SizedBox(height: 14.h),
      Row(children: <Widget>[
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: <Widget>[
            Text(sw ? 'Huu ni kifurushi' : 'This is a package', style: ThemeConstants.bodyStyle),
            Text(sw ? 'Ziara kadhaa, malipo mara moja' : 'Several visits, paid once', style: ThemeConstants.captionStyle),
          ]),
        ),
        Switch(key: const ValueKey<String>('service_is_package'), value: _isPackage, activeThumbColor: ThemeConstants.invAccent, onChanged: (bool on) => setState(() => _isPackage = on)),
      ]),
      if (_isPackage) ...<Widget>[
        DropdownButtonFormField<int>(
          key: const ValueKey<String>('package_service'),
          initialValue: targets.any((InvProduct p) => p.id == _packageServiceId) ? _packageServiceId : null,
          items: <DropdownMenuItem<int>>[for (final InvProduct p in targets) DropdownMenuItem<int>(value: p.id, child: Text(p.name))],
          onChanged: (int? v) => setState(() => _packageServiceId = v),
          decoration: ThemeConstants.invInputDecoration(sw ? 'Huduma ya kifurushi' : 'Service the package is for'),
          dropdownColor: const Color(0xFF0B3D4F),
          style: ThemeConstants.bodyStyle,
        ),
        SizedBox(height: 8.h),
        _twoCol(
          left: _input(sw ? 'Idadi ya ziara' : 'Number of visits', _packageSessions, keyboard: TextInputType.number, hint: 'e.g. 5', inputFormatters: [FilteringTextInputFormatter.digitsOnly]),
          right: _input(sw ? 'Siku za matumizi (si lazima)' : 'Valid for days (optional)', _packageDays, keyboard: TextInputType.number, hint: 'e.g. 90', inputFormatters: [FilteringTextInputFormatter.digitsOnly]),
        ),
      ],
      // The goods this service uses up (a saved service only: the goods belong to its id).
      if (widget.product != null) ...<Widget>[
        SizedBox(height: 8.h),
        OutlinedButton.icon(
          key: const ValueKey<String>('service_materials'),
          icon: const Icon(Icons.inventory_2_outlined),
          label: Text(sw ? 'Bidhaa zinazotumika kwenye huduma hii' : 'Goods this service uses up'),
          onPressed: () => Navigator.push<bool>(context, MaterialPageRoute<bool>(builder: (_) => ServiceMaterialsScreen(serviceId: widget.product!.id, serviceName: widget.product!.name))),
        ),
      ],
    ];
  }

  /// Salon: who may do this service, and its price options. Both are optional: nobody chosen means anyone may do it,
  /// and no options means the one price above.
  List<Widget> _staffAndOptions(bool sw) {
    final List<Map<String, String>> staff = context.watch<InventoryProvider>().salonStaff;

    return <Widget>[
      SizedBox(height: 14.h),
      _sectionTitle(sw ? 'Anayefanya huduma hii (acha wazi = yeyote)' : 'Done by (leave empty = anyone)'),
      Wrap(
        spacing: 8.w,
        runSpacing: 4.h,
        children: <Widget>[
          for (final Map<String, String> m in staff)
            FilterChip(
              key: ValueKey<String>('service_staff_${m['id']}'),
              label: Text(m['name'] ?? ''),
              selected: _staffIds.contains(m['id']),
              onSelected: (bool on) => setState(() => on ? _staffIds.add(m['id'] ?? '') : _staffIds.remove(m['id'])),
            ),
        ],
      ),
      SizedBox(height: 14.h),
      _sectionTitle(sw ? 'Bei nyingine (si lazima)' : 'Other prices (optional)'),
      Text(
        sw ? 'mf. fupi, kati, ndefu' : 'e.g. short, medium, long',
        key: const ValueKey<String>('service_options_hint'),
        style: ThemeConstants.captionStyle.copyWith(fontSize: 11.sp, color: Colors.white70),
      ),
      SizedBox(height: 6.h),
      for (int i = 0; i < _options.length; i++)
        Padding(
          key: ValueKey<String>('service_option_$i'),
          padding: EdgeInsets.only(bottom: 8.h),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Expanded(flex: 3, child: _boxField(_options[i].label, hint: sw ? 'mf. Ndefu' : 'e.g. Long')),
              SizedBox(width: 8.w),
              Expanded(
                flex: 2,
                child: TextField(
                  controller: _options[i].price,
                  keyboardType: TextInputType.number,
                  inputFormatters: <TextInputFormatter>[ThousandsFormatter()],
                  style: ThemeConstants.bodyStyle,
                  decoration: ThemeConstants.invInputDecoration('60,000').copyWith(hintText: '60,000'),
                ),
              ),
              IconButton(
                key: ValueKey<String>('service_option_remove_$i'),
                onPressed: () => setState(() => _options.removeAt(i).dispose()),
                icon: const Icon(Icons.close, color: Colors.white54, size: 18),
              ),
            ],
          ),
        ),
      Align(
        alignment: Alignment.centerLeft,
        child: TextButton.icon(
          key: const ValueKey<String>('service_option_add'),
          onPressed: () => setState(() => _options.add(_OptionDraft('', ''))),
          icon: const Icon(Icons.add_circle_outline, color: Colors.white70),
          label: Text(sw ? 'Ongeza bei' : 'Add a price', style: const TextStyle(color: Colors.white70)),
        ),
      ),
    ];
  }

  /// The price options typed in, or null when a row is half filled (the message is then in [_saveError]).
  List<PriceOption>? _readOptions(bool sw) {
    final List<PriceOption> out = <PriceOption>[];
    for (final _OptionDraft d in _options) {
      final String label = d.label.text.trim();
      final double price = parseAmount(d.price.text);
      if (label.isEmpty && d.price.text.trim().isEmpty) continue; // an untouched row
      if (label.isEmpty || price <= 0) {
        setState(() => _saveError = sw ? 'Kila bei nyingine inahitaji jina (mf. Ndefu) na bei.' : 'Each other price needs a name (e.g. Long) and a price.');
        return null;
      }
      out.add(PriceOption(label: label, price: price));
    }
    return out;
  }

  /// The unit, price and stock fields. A depot's are exactly what they always were; the others quote prices
  /// per the unit they think in (a piece, a kg, a litre) and count stock in whole base units.
  /// Has the owner chosen another kind of measure for an item that already exists?
  bool get _measureChanged => widget.product != null && ProductMeasure.parse(widget.product!.measure) != _measure;

  List<Widget> _unitPriceStock(LocalizationService loc, InvCapabilities caps) {
    final bool sw = loc.isSwahili;
    final bool creating = widget.product == null;
    final bool weighed = !caps.isDepot && _measure != ProductMeasure.count;
    final bool hideStock = creating && _hasVariants; // each size / colour carries its own

    // A service has no unit, cost or stock to count: its price is all there is to say.
    if (_isService) {
      return <Widget>[
        _input(sw ? 'Bei ya huduma (TZS)' : 'Service price (TZS)', _price,
            keyboard: TextInputType.number, inputFormatters: [ThousandsFormatter()], hint: 'e.g. 15,000'),
      ];
    }

    // ---- the unit row
    final Widget unitRow;
    if (caps.isDepot) {
      final List<String> unitOptions = ['pcs', 'crate', 'carton', 'katoni', 'pack', 'box', 'tray', 'dozen', 'sack', 'kg', 'litre'];
      if (!unitOptions.contains(_unit)) {
        unitOptions.add(_unit);
      }
      unitRow = _twoCol(
        leftFlex: 2,
        // Aligned along the bottom, as this row always was.
        align: CrossAxisAlignment.end,
        left: _dropdown(loc.translate('unit'), _unit, unitOptions, (v) {
          setState(() {
            _unitTouched = true;
            _unit = v!;
          });
        }),
        right: _input(
          loc.translate('unit_quantity'),
          _unitFactor,
          keyboard: TextInputType.number,
          hint: 'e.g. 1',
        ),
      );
    } else if (weighed) {
      unitRow = const SizedBox.shrink();
    } else {
      final List<String> unitOptions = ['pcs', 'pack', 'box', 'dozen', 'bottle', 'tray', 'sack', 'carton', 'katoni', 'crate'];
      if (!unitOptions.contains(_unit)) {
        unitOptions.add(_unit);
      }
      unitRow = _dropdown(sw ? 'Kipimo cha stoo' : 'Counted in', _unit, unitOptions, (v) {
        setState(() {
          _unitTouched = true;
          _unit = v!;
        });
      });
    }

    // ---- prices
    final int factor = caps.isDepot ? (_int(_unitFactor.text) < 1 ? 1 : _int(_unitFactor.text)) : 1;
    final String per = weighed ? _measure.bigUnit : _unit;
    final String unitLabel = (caps.isDepot ? _unit : per).trim().toUpperCase();
    final double costVal = parseAmount(_cost.text);
    final double priceVal = parseAmount(_price.text);
    final double profitPerUnit = priceVal - costVal;
    final String tier = caps.isDepot ? (_isWholesale ? 'wholesale' : 'retail') : (caps.saleTier == 'wholesale' ? 'wholesale' : 'retail');
    final String costLabel = caps.isDepot
        ? '${loc.translate('cost_price_per').replaceFirst(RegExp(r'1$'), '$factor')} $unitLabel)'
        : '${sw ? 'Bei ya kununua' : 'Cost price'} (${sw ? 'kwa' : 'per'} $unitLabel)';
    final String priceLabel = caps.isDepot
        ? '${loc.translate('selling_price_per').replaceFirst(RegExp(r'1$'), '$factor')} $unitLabel)'
        : '${tier == 'wholesale' ? (sw ? 'Bei ya jumla' : 'Wholesale price') : (sw ? 'Bei ya kuuza' : 'Selling price')} (${sw ? 'kwa' : 'per'} $unitLabel)';
    final String otherLabel = tier == 'wholesale'
        ? '${sw ? 'Bei ya rejareja' : 'Retail price'} (${sw ? 'si lazima' : 'optional'})'
        : '${sw ? 'Bei ya jumla' : 'Wholesale price'} (${sw ? 'si lazima' : 'optional'})';

    return <Widget>[
      if (!caps.isDepot) ...[
        MeasureChips(
          value: _measure,
          sw: sw,
          // A new item chooses freely. An existing one may change how it is measured too (it was kg, make it pieces) while its stock is
          // 0; the server checks that and says why when it cannot. A size or colour of a product cannot.
          enabled: creating || !(widget.product?.isVariant ?? false),
          onChanged: (ProductMeasure m) => setState(() {
            _measure = m;
            _stockUnitFactor = 1;
            if (m == ProductMeasure.count && (_unit == 'g' || _unit == 'ml')) _unit = 'pcs';
            if (m != ProductMeasure.count) _hasVariants = false;
          }),
        ),
        if (!creating && _measureChanged)
          Padding(
            padding: EdgeInsets.only(top: 8.h),
            child: Container(
              key: const ValueKey<String>('measure_change_note'),
              padding: EdgeInsets.all(10.w),
              decoration: BoxDecoration(color: ThemeConstants.warningAmber.withValues(alpha: 0.15), borderRadius: BorderRadius.circular(12.r), border: Border.all(color: ThemeConstants.warningAmber.withValues(alpha: 0.6))),
              child: Text(
                sw
                    ? 'Unabadilisha jinsi bidhaa inavyopimwa. Stoo lazima iwe 0, na njia za kuuza (kama kg) zitatengenezwa upya. Weka bei ya kipimo kipya.'
                    : 'You are changing how this item is measured. Its stock must be 0, and its selling units (like kg) are made again. Enter the price for the new measure.',
                style: ThemeConstants.captionStyle,
              ),
            ),
          ),
        // Weighed goods: type the stock in kg or in grams (litres or millilitres) -- whole numbers either way.
        // Right under the choice that brings them in.
        if (weighed && creating)
          Padding(
            padding: EdgeInsets.only(top: 8.h),
            child: Wrap(
              spacing: 8.w,
              children: [
                for (final (int f, String label) in <(int, String)>[(1, _measure.baseUnit), (_measure.bigFactor, _measure.bigUnit)])
                  glassChoiceChip(
                    key: ValueKey<String>('stock_unit_$f'),
                    label: label,
                    selected: _stockUnitFactor == f,
                    onSelected: (_) => setState(() => _stockUnitFactor = f),
                  ),
              ],
            ),
          ),
        SizedBox(height: 8.h),
      ],
      unitRow,
      SizedBox(height: 8.h),
      _twoCol(
        left: _input(costLabel, _cost,
            keyboard: TextInputType.number, inputFormatters: [ThousandsFormatter()], hint: 'e.g. 20,000'),
        right: _input(priceLabel, _price,
            keyboard: TextInputType.number, inputFormatters: [ThousandsFormatter()], hint: 'e.g. 25,000'),
      ),
      Padding(
        padding: EdgeInsets.symmetric(vertical: 4.h, horizontal: 2.w),
        child: Text(
          '💡 ${loc.translate('profit_hint')}  (${formatAmount(priceVal)} − ${formatAmount(costVal)} = TZS ${formatAmount(profitPerUnit)} / ${caps.isDepot ? '$factor $_unit' : per})',
          style: ThemeConstants.captionStyle.copyWith(
            color: Colors.greenAccent.shade400,
            fontSize: 11.sp,
          ),
        ),
      ),
      // The same unit at the other level: a business that sells at both can give both prices.
      if (!caps.isDepot && caps.offersWholesalePrice && creating) ...[
        SizedBox(height: 4.h),
        _input(otherLabel, _otherPrice,
            keyboard: TextInputType.number, inputFormatters: [ThousandsFormatter()], hint: 'e.g. 22,000'),
      ],
      if (!hideStock) ...[
        SizedBox(height: 8.h),
        _twoCol(
          left: _input(
            '${loc.translate('quantity_in_stock')} (${weighed ? (_stockUnitFactor == 1 ? _measure.baseUnit : _measure.bigUnit) : _unit})',
            _qty,
            keyboard: TextInputType.number,
            hint: 'e.g. 100',
            inputFormatters: [FilteringTextInputFormatter.digitsOnly],
          ),
          right: _input(loc.translate('stock_alert_threshold'), _minStock,
              keyboard: TextInputType.number, hint: 'e.g. 24', inputFormatters: [FilteringTextInputFormatter.digitsOnly]),
        ),
      ],
    ];
  }

  /// Other ways to sell it, sizes / colours and VAT -- for everyone but the sections a depot does not use.
  List<Widget> _extras(LocalizationService loc, InvCapabilities caps) {
    final bool sw = loc.isSwahili;
    final bool creating = widget.product == null;
    final InvProduct? p = widget.product;

    return <Widget>[
      // Said once, so nobody feels they must fill these in.
      if (!caps.isDepot) ...[
        Text(
          sw ? 'Ruka haya kama hayahusu bidhaa hii.' : "Skip these if they don't apply to this product.",
          key: const ValueKey<String>('extras_hint'),
          style: ThemeConstants.captionStyle.copyWith(fontSize: 12.sp, color: Colors.white70),
        ),
        SizedBox(height: 10.h),
      ],
      // ---- other ways to sell it (the depot's own sits next to the name, in retail mode); a service has none
      if (!_isService) ...[
      if (!caps.isDepot) ...[
        if (creating)
          UnitsEditor(
            drafts: _unitDrafts,
            baseUnit: _measure == ProductMeasure.count ? _unit : _measure.baseUnit,
            sw: sw,
            showWholesale: caps.offersWholesalePrice,
            onAdd: () => setState(() => _unitDrafts.add(UnitDraft())),
            onRemove: (UnitDraft d) => setState(() {
              _unitDrafts.remove(d);
              d.dispose();
            }),
          )
        else
          ExtraOptionCard(
            icon: Icons.inventory_2_rounded,
            color: ThemeConstants.warningAmber,
            title: sw ? 'Vifurushi na katoni' : 'Packs and cartons',
            subtitle: sw
                ? 'Badilisha jinsi bidhaa hii inavyouzwa kwa vifurushi au katoni, na bei zake.'
                : 'Change how this product is sold in packs or cartons, and what each costs.',
            children: [_manageUnitsButton(loc)],
          ),
      ] else if (!creating) ...[
        SizedBox(height: 8.h),
        _manageUnitsButton(loc),
      ],
      ],

      // ---- sizes / colours: separate stock for everyone but a depot, counted goods only
      if (!caps.isDepot && !_isService && _measure == ProductMeasure.count) ...[
        SizedBox(height: 12.h),
        if (p != null && p.isVariant) ...[
          _input(sw ? 'Saizi / rangi ya bidhaa hii' : 'Size / colour of this product', _variantLabel, hint: 'e.g. M / Red'),
          SizedBox(height: 8.h),
        ],
        VariantsEditor(
          enabled: _hasVariants,
          sw: sw,
          family: _family,
          currentId: p?.id,
          drafts: _variantDrafts,
          onToggle: (bool on) => setState(() {
            _hasVariants = on;
            if (on && _variantDrafts.isEmpty) _variantDrafts.add(VariantDraft());
          }),
          onAdd: () => setState(() => _variantDrafts.add(VariantDraft())),
          onRemove: (VariantDraft d) => setState(() {
            _variantDrafts.remove(d);
            d.dispose();
          }),
        ),
      ],

      // ---- VAT, optional (nothing above it when a depot creates a product, so no gap)
      if (!caps.isDepot || !creating) SizedBox(height: caps.isDepot ? 8.h : 12.h),
      VatSection(controller: _vat, defaultPercent: caps.defaultTaxPercent, sw: sw, card: !caps.isDepot),
    ];
  }

  Widget _manageUnitsButton(LocalizationService loc) {
    final InvProduct p = widget.product!;
    return Align(
      alignment: Alignment.centerLeft,
      child: OutlinedButton.icon(
        key: const ValueKey<String>('manage_units'),
        style: OutlinedButton.styleFrom(
          foregroundColor: ThemeConstants.invAccent,
          side: BorderSide(color: ThemeConstants.invAccent.withValues(alpha: 0.4)),
        ),
        onPressed: () => Navigator.of(context).push(
          MaterialPageRoute<void>(builder: (_) => ProductUnitsScreen(product: p)),
        ),
        icon: Icon(Icons.straighten, size: 18.sp),
        label: Text(loc.isSwahili ? 'Dhibiti njia za kuuza na bei' : 'Manage selling units and prices'),
      ),
    );
  }

  Widget _sectionTitle(String text) => Padding(
        padding: EdgeInsets.symmetric(vertical: 4.h),
        child: AutoSizeText(
          text,
          style: ThemeConstants.headingStyle.copyWith(fontSize: 14.sp),
          maxLines: 1,
          minFontSize: 11,
        ),
      );

  /// Two fields side by side with a glowing vertical line between them. (The line is laid over the row rather
  /// than made with IntrinsicHeight, which the labels' AutoSizeText cannot answer.)
  Widget _twoCol({
    required Widget left,
    required Widget right,
    int leftFlex = 1,
    int rightFlex = 1,
    CrossAxisAlignment align = CrossAxisAlignment.center,
  }) =>
      LayoutBuilder(
        builder: (BuildContext context, BoxConstraints box) {
          final double gap = 13.w;
          // The line goes in the middle of the gap, whatever the two columns' widths are.
          const double lineWidth = SectionGlowVerticalDivider.lineWidth;
          final double lineLeft = (box.maxWidth - gap) * leftFlex / (leftFlex + rightFlex) + gap / 2 - lineWidth / 2;
          return Stack(
            children: [
              Row(
                crossAxisAlignment: align == CrossAxisAlignment.center ? CrossAxisAlignment.start : align,
                children: [
                  Expanded(flex: leftFlex, child: left),
                  SizedBox(width: gap),
                  Expanded(flex: rightFlex, child: right),
                ],
              ),
              Positioned(
                left: lineLeft,
                top: 0,
                bottom: 0,
                width: lineWidth,
                child: const IgnorePointer(
                  child: SectionGlowVerticalDivider(key: ValueKey<String>('product_col_divider')),
                ),
              ),
            ],
          );
        },
      );

  Widget _boxField(TextEditingController c, {String? hint}) => TextField(
        controller: c,
        maxLines: 2,
        decoration: _decoration(hint ?? ''),
        style: ThemeConstants.bodyStyle,
      );

  Widget _input(String label, TextEditingController c,
          {String? hint, TextInputType? keyboard, Widget? suffixIcon, List<TextInputFormatter>? inputFormatters, bool readOnly = false}) =>
      Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _sectionTitle(label),
          TextField(
            controller: c,
            keyboardType: keyboard,
            inputFormatters: inputFormatters,
            readOnly: readOnly,
            decoration: (suffixIcon != null
                ? _decoration(hint ?? label).copyWith(suffixIcon: suffixIcon)
                : _decoration(hint ?? label))
              .copyWith(
                fillColor: readOnly ? Colors.white.withOpacity(0.05) : null,
              ),
            style: ThemeConstants.bodyStyle.copyWith(
              color: readOnly ? Colors.white54 : null,
            ),
          ),
        ],
      );

  InputDecoration _decoration(String hint) => ThemeConstants.invInputDecoration(hint);

  Widget _dropdown(String label, String value, List<String> items,
          ValueChanged<String?> onChanged) =>
      Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _sectionTitle(label),
          Container(
            padding: EdgeInsets.symmetric(horizontal: 10.w),
            decoration: BoxDecoration(
              color: ThemeConstants.invFill,
              borderRadius: BorderRadius.circular(14.r),
              border: Border.all(color: ThemeConstants.invBorder),
            ),
            child: DropdownButton<String>(
              value: value,
              isExpanded: true,
              dropdownColor: ThemeConstants.primaryBlue,
              underline: const SizedBox.shrink(),
              style: ThemeConstants.bodyStyle,
              items: items
                  .map(
                      (e) => DropdownMenuItem<String>(value: e, child: Text(e)))
                  .toList(),
              onChanged: onChanged,
            ),
          ),
        ],
      );

  Widget _switchRow(String label, bool val, ValueChanged<bool> onChanged, {Key? key}) =>
      Container(
        key: key,
        padding: EdgeInsets.symmetric(horizontal: 10.w, vertical: 12.h),
        decoration: BoxDecoration(
          color: ThemeConstants.invFill,
          borderRadius: BorderRadius.circular(14.r),
          border: Border.all(color: ThemeConstants.invBorder),
        ),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            // Flexible: this sits in half a row, and on the narrowest phones the label and
            // the switch together are wider than that. The label gives way, not the layout.
            Flexible(
              child: Text(label,
                  style: ThemeConstants.bodyStyle,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis),
            ),
            Switch(
              value: val,
              onChanged: onChanged,
              activeThumbColor: Colors.white,
              activeTrackColor: ThemeConstants.invAccent,
            ),
          ],
        ),
      );

  // Helpers
  int _int(String? s) => int.tryParse(s ?? '') ?? 0;

  Widget _categoryPicker(LocalizationService loc) {
    final InventoryProvider inv = context.watch<InventoryProvider>();
    final bool validCategory = _categoryId == null ||
        _categoryId == -1 ||
        inv.categories.any((InvCategory c) => c.id == _categoryId);
    final int? selectedValue = validCategory ? _categoryId : null;

    return DropdownButtonFormField<int?>(
      key: ValueKey<String>('cat_$selectedValue'),
      initialValue: selectedValue,
      isExpanded: true,
      dropdownColor: ThemeConstants.primaryBlue,
      style: ThemeConstants.bodyStyle,
      decoration: _decoration(loc.translate('category')),
      items: <DropdownMenuItem<int?>>[
        DropdownMenuItem<int?>(
          child: Text(loc.translate('no_category'),
              style: ThemeConstants.bodyStyle),
        ),
        ...inv.categories.map(
          (InvCategory c) => DropdownMenuItem<int?>(
            value: c.id,
            child: Text(localizedName(c.name),
                overflow: TextOverflow.ellipsis,
                style: ThemeConstants.bodyStyle),
          ),
        ),
        if (_canManageCatalog)
          DropdownMenuItem<int?>(
            value: -1,
            child: Text('+ ${loc.translate('add_category')}',
                style: const TextStyle(color: ThemeConstants.primaryOrange)),
          ),
      ],
      onChanged: (int? v) {
        if (v == -1) {
          Future.microtask(() => _createCategoryDialog(loc));
          return;
        }
        setState(() {
          _categoryId = v;
          final match = inv.categories.where((InvCategory c) => c.id == v);
          _category.text = match.isEmpty ? '' : match.first.name;
        });
      },
    );
  }

  /// Creating a category or brand needs inv_manage_products. A user who may
  /// only add products (sales_officer, inv_create_products) can still pick an
  /// existing one, but must not be offered the "+ add" entry -- the server
  /// would reject it.
  bool get _canManageCatalog =>
      context.read<AuthProvider>().permissions.has('inv_manage_products');

  Widget _brandPicker(LocalizationService loc, {bool service = false}) {
    final InventoryProvider inv = context.watch<InventoryProvider>();
    final bool validBrand = _brandId == null ||
        _brandId == -1 ||
        inv.brands.any((InvBrand b) => b.id == _brandId);
    final int? selectedValue = validBrand ? _brandId : null;

    return DropdownButtonFormField<int?>(
      key: ValueKey<String>('brand_$selectedValue'),
      initialValue: selectedValue,
      isExpanded: true,
      dropdownColor: ThemeConstants.primaryBlue,
      style: ThemeConstants.bodyStyle,
      decoration: _decoration(service ? (loc.isSwahili ? 'Chapa ya bidhaa (si lazima)' : 'Product brand (optional)') : '${loc.translate('brand')} ${loc.isSwahili ? '(si lazima)' : '(optional)'}'),
      items: <DropdownMenuItem<int?>>[
        DropdownMenuItem<int?>(
          child:
              Text(loc.translate('no_brand'), style: ThemeConstants.bodyStyle),
        ),
        ...inv.brands.map(
          (InvBrand b) => DropdownMenuItem<int?>(
            value: b.id,
            child: Text(b.name,
                overflow: TextOverflow.ellipsis,
                style: ThemeConstants.bodyStyle),
          ),
        ),
        if (_canManageCatalog)
          DropdownMenuItem<int?>(
            value: -1,
            child: Text('+ ${loc.translate('add_brand')}',
                style: const TextStyle(color: ThemeConstants.primaryOrange)),
          ),
      ],
      onChanged: (int? v) {
        if (v == -1) {
          Future.microtask(() => _createBrandDialog(loc));
          return;
        }
        setState(() => _brandId = v);
      },
    );
  }

  Future<void> _createCategoryDialog(LocalizationService loc) async {
    // No TextEditingController here on purpose: disposing one right after
    // the dialog's exit *transition* (which spans several frames after
    // showDialog resolves, not just the next one) raced the still-mounted
    // TextField reading it - "used after being disposed", then cascading
    // Overlay/GlobalKey errors. Plain onChanged has nothing to dispose.
    String draft = '';
    final String? name = await showDialog<String>(
      context: context,
      builder: (BuildContext ctx) => AlertDialog(
        backgroundColor: ThemeConstants.primaryBlue,
        shape:
            RoundedRectangleBorder(borderRadius: BorderRadius.circular(16.r)),
        title: Text(loc.translate('add_category'),
            style: ThemeConstants.headingStyle),
        content: TextField(
          autofocus: true,
          style: ThemeConstants.bodyStyle,
          decoration: _decoration(loc.translate('new_category_name')),
          onChanged: (String v) => draft = v,
          onSubmitted: (String v) => Navigator.pop(ctx, v.trim()),
        ),
        actions: <Widget>[
          TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: Text(loc.translate('cancel'))),
          TextButton(
            onPressed: () => Navigator.pop(ctx, draft.trim()),
            child: Text(loc.translate('save')),
          ),
        ],
      ),
    );
    if (name == null || name.isEmpty || !mounted) return;

    final int? id =
        await context.read<InventoryProvider>().createCategory(name: name);
    if (id != null && mounted) {
      setState(() {
        _categoryId = id;
        _category.text = name;
      });
    }
  }

  Future<void> _createBrandDialog(LocalizationService loc) async {
    // See _createCategoryDialog for why this deliberately has no
    // TextEditingController.
    String draft = '';
    final String? name = await showDialog<String>(
      context: context,
      builder: (BuildContext ctx) => AlertDialog(
        backgroundColor: ThemeConstants.primaryBlue,
        shape:
            RoundedRectangleBorder(borderRadius: BorderRadius.circular(16.r)),
        title: Text(loc.translate('add_brand'),
            style: ThemeConstants.headingStyle),
        content: TextField(
          autofocus: true,
          style: ThemeConstants.bodyStyle,
          decoration: _decoration(loc.translate('new_brand_name')),
          onChanged: (String v) => draft = v,
          onSubmitted: (String v) => Navigator.pop(ctx, v.trim()),
        ),
        actions: <Widget>[
          TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: Text(loc.translate('cancel'))),
          TextButton(
            onPressed: () => Navigator.pop(ctx, draft.trim()),
            child: Text(loc.translate('save')),
          ),
        ],
      ),
    );
    if (name == null || name.isEmpty || !mounted) return;

    final int? id =
        await context.read<InventoryProvider>().createBrand(name: name);
    if (id != null && mounted) {
      setState(() => _brandId = id);
    }
  }

  Future<void> _onSave() async {
    final LocalizationService loc = LocalizationService.instance;
    final bool sw = loc.isSwahili;

    if (_name.text.trim().isEmpty || _sku.text.trim().isEmpty) {
      ThemeConstants.showWarningSnackBar(
          context, loc.translate('field_required'));
      return;
    }

    final InventoryProvider inv = context.read<InventoryProvider>();
    final InvCapabilities caps = inv.capabilities;
    final bool creating = widget.product == null;
    final bool withVariants = _hasVariants && !_isService && !caps.isDepot && _measure == ProductMeasure.count;

    // A service: how long it takes and when to bring the client back must be sensible numbers (or empty).
    final int? duration = int.tryParse(_duration.text.trim());
    final int? rebookWeeks = int.tryParse(_rebook.text.trim());
    final double? commission = !_commissionOn ? null : double.tryParse(_commission.text.trim().replaceAll(',', '.'));
    final double? commissionFixed = !_commissionOn || _commissionFixed.text.trim().isEmpty ? null : parseAmount(_commissionFixed.text);
    // A package says which service it is for and how many visits (at least two) it holds.
    final int? packageSessions = int.tryParse(_packageSessions.text.trim());
    final int? packageDays = int.tryParse(_packageDays.text.trim());
    if (_isService && _isPackage && (_packageServiceId == null || packageSessions == null || packageSessions < 2)) {
      ThemeConstants.showErrorSnackBar(context, sw ? 'Kifurushi kinahitaji huduma na ziara 2 au zaidi.' : 'A package needs a service and 2 or more visits.');
      return;
    }
    List<PriceOption> options = const <PriceOption>[];
    if (_isService) {
      final List<PriceOption>? read = _readOptions(sw);
      if (read == null) return;
      options = read;
    }
    if (_isService) {
      if (commission != null && (commission < 0 || commission > 100)) {
        setState(() => _saveError = sw ? 'Kamisheni iwe kati ya 0 na 100.' : 'The commission must be between 0 and 100 percent.');
        return;
      }
      if (duration != null && (duration < 1 || duration > 1440)) {
        setState(() => _saveError = sw ? 'Muda uwe kati ya dakika 1 na 1440.' : 'The duration must be between 1 and 1440 minutes.');
        return;
      }
      if (rebookWeeks != null && (rebookWeeks < 1 || rebookWeeks > 52)) {
        setState(() => _saveError = sw ? 'Wiki za kumkumbusha mteja ziwe kati ya 1 na 52.' : 'The weeks to remind the client must be between 1 and 52.');
        return;
      }
    }

    // Selling units: a row with only half filled in is a mistake worth saying, not silently dropping.
    final List<UnitInput> units = <UnitInput>[];
    for (final UnitDraft d in _unitDrafts) {
      if (d.isEmpty && wholeNumber(d.factor.text) == 0) continue; // an untouched row
      final UnitInput? u = d.toInput();
      if (u == null) {
        setState(() => _saveError = sw ? 'Kila njia ya kuuza inahitaji jina na idadi (mfano katoni = 24).' : 'Each selling unit needs a name and how many it holds (e.g. carton = 24).');
        return;
      }
      units.add(u);
    }

    final List<VariantInput> variants = <VariantInput>[];
    if (withVariants) {
      for (final VariantDraft d in _variantDrafts) {
        final bool untouched = d.label.text.trim().isEmpty && d.qty.text.trim().isEmpty && d.price.text.trim().isEmpty;
        if (untouched) continue;
        final VariantInput? v = d.toInput();
        if (v == null) {
          setState(() => _saveError = sw ? 'Kila saizi/rangi inahitaji jina.' : 'Each size or colour needs a name.');
          return;
        }
        variants.add(v);
      }
      if (creating && variants.isEmpty) {
        setState(() => _saveError = sw ? 'Ongeza angalau saizi au rangi moja.' : 'Add at least one size or colour.');
        return;
      }
    }

    // The VAT rate: empty = the business default; a number (0 = exempt) is the product's own.
    final String vatText = _vat.text.trim();
    final double? vat = vatText.isEmpty ? null : double.tryParse(vatText.replaceAll(',', '.'));
    if (vatText.isNotEmpty && (vat == null || vat < 0 || vat > 100)) {
      setState(() => _saveError = sw ? 'VAT lazima iwe kati ya 0 na 100.' : 'VAT must be between 0 and 100.');
      return;
    }

    final ProductRequest req = buildProductRequest(
      caps: caps,
      // A depot does not work in kg / litres (the page shows plain units), so its goods are never converted.
      measure: caps.isDepot ? ProductMeasure.count : _measure,
      depotWholesaleMode: _isWholesale,
      unit: _unit,
      unitFactor: _int(_unitFactor.text),
      cost: _isService ? 0 : parseAmount(_cost.text),
      price: parseAmount(_price.text),
      otherPrice: _isService ? null : optionalAmount(_otherPrice.text),
      quantity: _isService ? 0 : _int(_qty.text),
      minStock: _isService ? 0 : _int(_minStock.text),
      stockUnitFactor: _stockUnitFactor,
      // A depot's selling units only count in retail mode (that is where it showed them).
      extraUnits: (caps.isDepot && _isWholesale) || _isService ? const <UnitInput>[] : units,
      variants: variants,
    );

    setState(() {
      _saving = true;
      _saveError = null;
    });
    final String? description =
        _description.text.trim().isEmpty ? null : _description.text.trim();
    final String? category =
        _category.text.trim().isEmpty ? null : _category.text.trim();
    final String? barcode =
        _barcode.text.trim().isEmpty ? null : _barcode.text.trim();

    bool ok;
    if (!creating) {
      final InvProduct existing = widget.product!;
      final bool changesMeasure = !caps.isDepot && !_isService && _measureChanged;
      // Said here at once; the server checks it again and gives its own reason for anything else.
      if (changesMeasure && existing.quantity > 0) {
        setState(() {
          _saving = false;
          _saveError = sw
              ? 'Bidhaa ina stoo (${existing.quantity}). Maliza au futa stoo (iwe 0) kwanza, kisha ubadilishe kipimo.'
              : 'It still has stock (${existing.quantity}). Bring the stock to 0 first (sell it or write it off), then change how it is measured.';
        });
        return;
      }
      ok = await inv.updateProduct(
        id: existing.id,
        name: _name.text.trim(),
        description: description,
        costPrice: req.costPrice,
        sellingPrice: req.sellingPrice,
        quantity: req.quantity,
        minStock: req.minStock,
        category: category,
        categoryId: _categoryId,
        brandId: _brandId,
        unit: caps.isDepot ? _unit : req.unit,
        unitFactor: caps.isDepot ? req.unitFactor : null,
        measure: changesMeasure ? _measure.wire : null,
        status: _active ? 'active' : 'inactive',
        barcode: barcode,
        priceTier: req.priceTier,
        taxPercent: vat,
        clearTax: vat == null && existing.taxPercent != null,
        variantLabel: existing.isVariant && _variantLabel.text.trim() != (existing.variantLabel ?? '') ? _variantLabel.text.trim() : null,
        isService: _isService,
        durationMinutes: duration,
        rebookAfterWeeks: rebookWeeks,
        departmentId: _unitToSend(),
        commissionPercent: _isService ? commission : null,
        commissionFixed: _isService ? commissionFixed : null,
        lateInOut: _isService ? _lateInOut : null,
        packageSessions: _isService && _isPackage ? packageSessions : null,
        packageServiceId: _isService && _isPackage ? _packageServiceId : null,
        packageValidDays: _isService && _isPackage ? packageDays : null,
        staffIds: _isService ? _staffIds.toList() : null,
        priceOptions: _isService ? options : null,
      );
      if (ok) {
        await _saveOtherPrices(inv, existing, caps, req);
        if (withVariants && variants.isNotEmpty) {
          ok = await inv.addVariants(existing.id, req.variantsJson);
        }
      }
    } else {
      ok = await inv.createProduct(
        name: _name.text.trim(),
        description: description,
        sku: _sku.text.trim(),
        costPrice: req.costPrice,
        sellingPrice: req.sellingPrice,
        quantity: withVariants ? 0 : req.quantity,
        minStock: req.minStock,
        category: category,
        categoryId: _categoryId,
        brandId: _brandId,
        unit: req.unit,
        unitFactor: req.unitFactor,
        status: _active ? 'active' : 'inactive',
        barcode: withVariants ? null : barcode,
        priceTier: req.priceTier,
        taxPercent: vat,
        measure: req.measure.wire,
        otherPrice: req.otherPrice,
        units: req.unitsJson,
        variants: withVariants ? req.variantsJson : const <Map<String, dynamic>>[],
        isService: _isService,
        durationMinutes: _isService ? duration : null,
        rebookAfterWeeks: _isService ? rebookWeeks : null,
        departmentId: _unitToSend(),
        commissionPercent: _isService ? commission : null,
        commissionFixed: _isService ? commissionFixed : null,
        lateInOut: _isService ? _lateInOut : null,
        packageSessions: _isService && _isPackage ? packageSessions : null,
        packageServiceId: _isService && _isPackage ? _packageServiceId : null,
        packageValidDays: _isService && _isPackage ? packageDays : null,
        staffIds: _isService ? _staffIds.toList() : null,
        priceOptions: _isService ? options : null,
      );
    }

    if (!mounted) return;
    setState(() => _saving = false);
    if (ok) {
      ThemeConstants.showSuccessSnackBar(context, loc.translate('saved'));
      Navigator.pop(context);
    } else {
      // The server's own reason (a size that already exists, a SKU in use ...) when it gave one.
      final String message = inv.lastError ?? loc.translate('operation_failed');
      setState(() => _saveError = message);
      ThemeConstants.showErrorSnackBar(context, message);
    }
  }

  /// Editing: the prices that live on selling units rather than on the product -- the product's own unit at the
  /// other level, and (for goods by weight or volume) the kg / litre unit the price is quoted in.
  Future<void> _saveOtherPrices(InventoryProvider inv, InvProduct product, InvCapabilities caps, ProductRequest req) async {
    if (caps.isDepot) return;
    final List<InvProductUnit> units = await inv.fetchUnits(product.id);
    final InvProductUnit? base = units.where((InvProductUnit u) => u.isBase).firstOrNull;
    final bool wholesaleLevel = req.priceTier == 'wholesale';
    final InvPriceTier ownTier = wholesaleLevel ? InvPriceTier.wholesale : InvPriceTier.retail;

    if (_measure != ProductMeasure.count) {
      final InvProductUnit? big = units.where((InvProductUnit u) => !u.isBase && u.factor == _measure.bigFactor).firstOrNull;
      if (big != null && parseAmount(_price.text) > 0) {
        await inv.setUnitPrice(product.id, big.id, tier: ownTier, price: parseAmount(_price.text), reason: 'Edited');
      }
    }
    final double? other = optionalAmount(_otherPrice.text);
    if (base != null && other != null) {
      await inv.setUnitPrice(
        product.id,
        base.id,
        tier: wholesaleLevel ? InvPriceTier.retail : InvPriceTier.wholesale,
        price: req.otherPrice ?? other,
        reason: 'Edited',
      );
    }
  }

  Future<void> _onDelete() async {
    final LocalizationService loc = LocalizationService.instance;
    final InvProduct? p = widget.product;
    if (p == null) {
      // Nothing to delete yet in add mode.
      return;
    }

    final bool? confirmed = await showDialog<bool>(
      context: context,
      builder: (BuildContext ctx) => AlertDialog(
        backgroundColor: ThemeConstants.primaryBlue,
        shape:
            RoundedRectangleBorder(borderRadius: BorderRadius.circular(16.r)),
        title: Text(loc.translate('delete'), style: ThemeConstants.headingStyle),
        content: Text(p.name, style: ThemeConstants.bodyStyle),
        actions: <Widget>[
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: Text(loc.translate('cancel')),
          ),
          TextButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(loc.translate('delete')),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;

    setState(() => _saving = true);
    final String? err = await context.read<InventoryProvider>().deleteProduct(p.id);
    if (!mounted) return;
    setState(() => _saving = false);
    if (err == null) {
      ThemeConstants.showSuccessSnackBar(context, loc.translate('moved_to_trash'));
      Navigator.pop(context);
    } else if (err.toLowerCase().contains('sales history')) {
      final archive = await showDialog<bool>(
        context: context,
        builder: (dCtx) => AlertDialog(
          backgroundColor: ThemeConstants.primaryBlue,
          title: Text(LocalizationService.instance.translate('inv_cannot_delete'),
              style: ThemeConstants.bodyStyle
                  .copyWith(fontWeight: FontWeight.bold)),
          content: Text(
            '${LocalizationService.instance.translateWith('inv_has_sales_history', <Object?>[p.name])}\n\n'
            '${LocalizationService.instance.translate('inv_archive_instead')}',
            style: ThemeConstants.captionStyle,
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dCtx, false),
              child: Text(LocalizationService.instance.translate('cancel_2'),
                  style: const TextStyle(color: Colors.white70)),
            ),
            ElevatedButton(
              style: ElevatedButton.styleFrom(
                  backgroundColor: Colors.orange),
              onPressed: () => Navigator.pop(dCtx, true),
              child: Text(LocalizationService.instance.translate('inv_archive')),
            ),
          ],
        ),
      );
      if (archive == true && mounted) {
        final err2 = await context
            .read<InventoryProvider>()
            .deleteProduct(p.id, force: true);
        if (mounted) {
          if (err2 == null) {
            ThemeConstants.showSuccessSnackBar(
                context, LocalizationService.instance.translate('inv_product_archived'));
            Navigator.pop(context);
          } else {
            ThemeConstants.showErrorSnackBar(context, err2);
          }
        }
      }
    } else {
      ThemeConstants.showErrorSnackBar(context, err);
    }
  }
}

/// One row of the price options being typed in a service's form: a name ("Long") and its price.
class _OptionDraft {
  _OptionDraft(final String label, final String price)
      : label = TextEditingController(text: label),
        price = TextEditingController(text: price);

  final TextEditingController label;
  final TextEditingController price;

  void dispose() {
    label.dispose();
    price.dispose();
  }
}

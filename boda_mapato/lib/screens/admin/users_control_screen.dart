import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../constants/theme_constants.dart';
import '../../providers/auth_provider.dart';
import '../../services/api_service.dart';
import '../../services/localization_service.dart';
import '../../widgets/scrolling_chip_row.dart';
import '../../modules/inventory/screens/widgets/joined_sections.dart'
    show SectionGlowDivider;
import '../../utils/server_message.dart';
import '../settings/business_sms_controls_screen.dart';
import '../settings/user_permissions_management_screen.dart';

/// The super admin's control of every account on the platform: find anyone, create, edit, change role and services, set access
/// rights, reset a password, switch off, delete, and place a staff member under a business admin. The server decides what is
/// allowed (and refuses a person removing their own super admin access); this screen only makes it easy and safe to ask.
class UsersControlScreen extends StatefulWidget {
  const UsersControlScreen({super.key, this.api});

  /// For tests: the server calls come from here instead of the network.
  final ApiService? api;

  @override
  State<UsersControlScreen> createState() => _UsersControlScreenState();
}

/// The roles the server knows, grouped by what the person is on the platform.
class _Roles {
  static const String superAdmin = 'super_admin';
  static const List<String> owners = <String>[
    'admin',
    'administrator',
    'landlord'
  ];
  // A group member is given their sign-in from the Groups service's member register, never added here.
  static const List<String> outside = <String>['driver', 'tenant', 'vendor', 'group_member'];
  static const List<String> all = <String>[
    'super_admin',
    'admin',
    'landlord',
    'manager',
    'accountant',
    'sales_officer',
    'operator',
    'hair_stylist',
    'nail_technician',
    'lash_artist',
    'makeup_artist',
    'spa_therapist',
    'caretaker',
    'driver',
    'tenant',
    'viewer',
  ];

  /// The services a role works in. Roles missing here (the owners, manager, viewer) fit any service.
  static const Map<String, List<String>> servicesOf = <String, List<String>>{
    'sales_officer': <String>['inventory'],
    'operator': <String>['inventory'],
    'accountant': <String>['inventory', 'salon'],
    'hair_stylist': <String>['salon'],
    'nail_technician': <String>['salon'],
    'lash_makeup_artist': <String>['salon'],
    'lash_artist': <String>['salon'],
    'makeup_artist': <String>['salon'],
    'spa_therapist': <String>['salon'],
    'driver': <String>['transport'],
    'landlord': <String>['rental'],
    'caretaker': <String>['rental'],
    'tenant': <String>['rental'],
  };

  /// The roles that make sense for the services ticked: those of a ticked service, and the ones that fit every service.
  static List<String> forServices(final Set<String> services) => <String>[
        for (final String r in all)
          if (r == superAdmin ||
              !servicesOf.containsKey(r) ||
              servicesOf[r]!.any(services.contains))
            r,
      ];

  static bool isOwner(final String role) => owners.contains(role);
  static bool isStaff(final String role) =>
      role != superAdmin && !isOwner(role) && !outside.contains(role);

  static String label(final String role, final bool sw) => switch (role) {
        'super_admin' => 'Super Admin',
        'admin' ||
        'administrator' =>
          sw ? 'Msimamizi wa biashara' : 'Business admin',
        'landlord' => sw ? 'Mwenye nyumba' : 'Landlord',
        'manager' => sw ? 'Meneja' : 'Manager',
        'accountant' => sw ? 'Mhasibu' : 'Accountant',
        'sales_officer' => sw ? 'Afisa mauzo' : 'Sales officer',
        'operator' => sw ? 'Mwendeshaji' : 'Operator',
        'hair_stylist' => sw ? 'Mfanyakazi wa nywele' : 'Hair stylist',
        'nail_technician' => sw ? 'Fundi wa kucha' : 'Nail technician',
        'lash_makeup_artist' =>
          sw ? 'Mpambaji wa kope na uso' : 'Lash & makeup artist',
        'lash_artist' => sw ? 'Mtaalamu wa kope' : 'Lash artist',
        'makeup_artist' => sw ? 'Mpambaji wa uso (makeup)' : 'Makeup artist',
        'spa_therapist' => sw ? 'Mtaalamu wa spa' : 'Spa therapist',
        'caretaker' => sw ? 'Mlinzi wa nyumba' : 'Caretaker',
        'driver' => sw ? 'Dereva' : 'Driver',
        'tenant' => sw ? 'Mpangaji' : 'Tenant',
        'vendor' => sw ? 'Muuzaji' : 'Vendor',
        'group_member' => sw ? 'Mwanachama wa kikundi' : 'Group member',
        'viewer' => sw ? 'Mtazamaji' : 'Viewer',
        _ => role,
      };

  static Color color(final String role) {
    if (role == superAdmin) return const Color(0xFFF59E0B);
    if (isOwner(role)) return const Color(0xFF8B5CF6);
    if (outside.contains(role)) return const Color(0xFF64748B);

    return ThemeConstants.invAccent;
  }
}

const List<String> _services = <String>[
  'inventory',
  'salon',
  'transport',
  'rental',
  'groups'
];

enum _RoleFilter { all, superAdmins, owners, staff }

enum _StatusFilter { all, active, off }

class _UsersControlScreenState extends State<UsersControlScreen> with WidgetsBindingObserver {
  late final ApiService _api = widget.api ?? ApiService();
  final TextEditingController _search = TextEditingController();

  List<Map<String, dynamic>> _users = <Map<String, dynamic>>[];
  bool _loading = true;
  String? _error;

  // A page at a time from the server, with the filters and the search applied there: with thousands of accounts the whole list can no
  // longer be loaded at once (it used to stop at 500).
  static const int _pageSize = 50;
  int _page = 1;
  bool _hasMore = false;
  bool _loadingMore = false;
  int? _matching; // how many match the filters, on the server
  Map<String, dynamic>? _counts; // the numbers at the top, over everyone
  List<Map<String, dynamic>>? _adminList; // the business admins to place someone under
  int _request = 0; // a newer load makes an older answer useless
  Timer? _searchDelay;
  _RoleFilter _roleFilter = _RoleFilter.all;
  _StatusFilter _statusFilter = _StatusFilter.all;
  String? _serviceFilter;

  bool get _sw => LocalizationService.instance.isSwahili;
  String get _myId =>
      Provider.of<AuthProvider>(context, listen: false).user?.id.toString() ??
      '';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _load();
  }

  /// Coming back to the app, the list is read again by itself, so it is never stale.
  @override
  void didChangeAppLifecycleState(final AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _load();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _searchDelay?.cancel();
    _search.dispose();
    super.dispose();
  }

  // ------------------------------------------------------------------ data

  String _id(final Map<String, dynamic> u) =>
      '${u['id'] ?? u['user_id'] ?? ''}';
  String _role(final Map<String, dynamic> u) =>
      '${u['role'] ?? ''}'.toLowerCase();
  bool _isActive(final Map<String, dynamic> u) =>
      u['is_active'] == true || u['is_active'] == 1;
  List<String> _servicesOf(final Map<String, dynamic> u) => <String>[
        if (u['service_types'] is List)
          for (final dynamic s in u['service_types'] as List) '$s'
      ];

  String? get _roleGroup => switch (_roleFilter) {
        _RoleFilter.all => null,
        _RoleFilter.superAdmins => 'super',
        _RoleFilter.owners => 'owners',
        _RoleFilter.staff => 'staff',
      };

  String? get _statusParam => switch (_statusFilter) {
        _StatusFilter.all => null,
        _StatusFilter.active => 'active',
        _StatusFilter.off => 'off',
      };

  Future<Map<String, dynamic>> _fetch(final int page) => _api.getUsers(
        page: page,
        limit: _pageSize,
        query: _search.text.trim(),
        serviceType: _serviceFilter,
        roleGroup: _roleGroup,
        status: _statusParam,
        withCounts: page == 1,
      );

  static List<Map<String, dynamic>> _rows(final Map<String, dynamic> res) {
    final dynamic data = res['data'];
    final dynamic raw = data is Map ? data['users'] : (res['users'] ?? data);
    return <Map<String, dynamic>>[
      if (raw is List)
        for (final dynamic e in raw)
          if (e is Map) Map<String, dynamic>.from(e)
    ];
  }

  /// The first page for the filters as they are now (and the numbers at the top).
  Future<void> _load() async {
    final int request = ++_request;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final Map<String, dynamic> res = await _fetch(1);
      if (!mounted || request != _request) return;
      final dynamic data = res['data'];
      final Map<dynamic, dynamic> paging = data is Map && data['pagination'] is Map ? data['pagination'] as Map : <dynamic, dynamic>{};
      setState(() {
        _users = _rows(res);
        _page = 1;
        _hasMore = paging['has_more_pages'] == true;
        _matching = (paging['total'] as num?)?.toInt();
        if (data is Map && data['counts'] is Map) _counts = Map<String, dynamic>.from(data['counts'] as Map);
      });
    } on Exception catch (e) {
      if (mounted && request == _request) setState(() => _error = readableErrorMessage(e));
    }
    if (mounted && request == _request) setState(() => _loading = false);
    _loadAdmins();
  }

  /// The next page, added under the ones already shown.
  Future<void> _loadMore() async {
    if (_loadingMore || !_hasMore) return;
    final int request = _request;
    setState(() => _loadingMore = true);
    try {
      final Map<String, dynamic> res = await _fetch(_page + 1);
      if (!mounted || request != _request) return;
      final dynamic data = res['data'];
      final Map<dynamic, dynamic> paging = data is Map && data['pagination'] is Map ? data['pagination'] as Map : <dynamic, dynamic>{};
      final Set<String> have = _users.map(_id).toSet();
      setState(() {
        _users = <Map<String, dynamic>>[..._users, ..._rows(res).where((final Map<String, dynamic> u) => !have.contains(_id(u)))];
        _page += 1;
        _hasMore = paging['has_more_pages'] == true;
      });
    } on Exception catch (e) {
      if (mounted) ThemeConstants.showErrorSnackBar(context, readableErrorMessage(e));
    } finally {
      if (mounted) setState(() => _loadingMore = false);
    }
  }

  /// The business admins someone can be placed under: read on their own, whatever the list shows.
  Future<void> _loadAdmins() async {
    try {
      final Map<String, dynamic> res = await _api.getUsers(limit: 100, roleGroup: 'owners', status: 'active');
      final List<Map<String, dynamic>> rows = _rows(res).where((final Map<String, dynamic> u) => _Roles.isOwner(_role(u)) && _isActive(u)).toList();
      if (mounted) setState(() => _adminList = rows);
    } on Exception {
      // the pickers fall back to the admins on screen
    }
  }

  /// A filter changed: read the first page again from the server.
  void _refilter(final VoidCallback change) {
    setState(change);
    _load();
  }

  /// Runs a server action, then reloads and says what happened (or why it was refused).
  Future<void> _run(final Future<Map<String, dynamic>> Function() action,
      final String done) async {
    try {
      await action();
      if (!mounted) return;
      ThemeConstants.showSuccessSnackBar(context, done);
      await _load();
    } on Exception catch (e) {
      if (mounted)
        ThemeConstants.showErrorSnackBar(context, readableErrorMessage(e));
    }
  }

  List<Map<String, dynamic>> get _shown {
    final String q = _search.text.trim().toLowerCase();

    return _users.where((Map<String, dynamic> u) {
      final String role = _role(u);
      final bool roleOk = switch (_roleFilter) {
        _RoleFilter.all => true,
        _RoleFilter.superAdmins => role == _Roles.superAdmin,
        _RoleFilter.owners => _Roles.isOwner(role),
        _RoleFilter.staff => !_Roles.isOwner(role) && role != _Roles.superAdmin,
      };
      final bool statusOk = switch (_statusFilter) {
        _StatusFilter.all => true,
        _StatusFilter.active => _isActive(u),
        _StatusFilter.off => !_isActive(u),
      };
      final bool serviceOk =
          _serviceFilter == null || _servicesOf(u).contains(_serviceFilter);
      final bool textOk = q.isEmpty ||
          '${u['name']} ${u['email']} ${u['phone_number']}'
              .toLowerCase()
              .contains(q);

      return roleOk && statusOk && serviceOk && textOk;
    }).toList();
  }

  List<Map<String, dynamic>> get _admins {
    final List<Map<String, dynamic>>? loaded = _adminList;
    if (loaded != null && loaded.isNotEmpty) return loaded;
    return _users.where((Map<String, dynamic> u) => _Roles.isOwner(_role(u)) && _isActive(u)).toList();
  }

  // ------------------------------------------------------------------ build

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: ThemeConstants.primaryBlue,
      appBar: AppBar(
        backgroundColor: ThemeConstants.bgTop,
        foregroundColor: Colors.white,
        title: Text((_sw ? 'Watumiaji na ruhusa' : 'Users & access'),
            style: const TextStyle(fontWeight: FontWeight.w800)),
        actions: <Widget>[
          IconButton(
              key: const Key('uc_refresh'),
              tooltip: (_sw ? 'Onyesha upya' : 'Refresh'),
              icon: const Icon(Icons.refresh_rounded),
              onPressed: _load)
        ],
      ),
      floatingActionButton: FloatingActionButton.extended(
        key: const Key('uc_add'),
        backgroundColor: ThemeConstants.primaryOrange,
        foregroundColor: Colors.white,
        onPressed: _create,
        icon: const Icon(Icons.person_add_alt_1_rounded),
        label: Text((_sw ? 'Ongeza mtumiaji' : 'Add user'),
            style: const TextStyle(fontWeight: FontWeight.w700)),
      ),
      body: Column(children: <Widget>[
        _stats(),
        const SizedBox(height: 12),
        const SectionGlowDivider(lift: false),
        _searchBox(),
        _filters(),
        const SectionGlowDivider(lift: false),
        const SizedBox(height: 4),
        Expanded(child: _body()),
      ]),
    );
  }

  Widget _stats() {
    // Over everyone, as the server counted them; the list itself is only the pages read so far.
    final Map<String, dynamic>? c = _counts;
    final int total = (c?['total'] as num?)?.toInt() ?? _users.length;
    final int active = (c?['active'] as num?)?.toInt() ?? _users.where(_isActive).length;
    final int owners = (c?['owners'] as num?)?.toInt() ??
        _users.where((Map<String, dynamic> u) => _Roles.isOwner(_role(u))).length;
    final int supers = (c?['super'] as num?)?.toInt() ??
        _users.where((Map<String, dynamic> u) => _role(u) == _Roles.superAdmin).length;
    Widget tile(final String key, final String label, final int n,
            final IconData icon, final Color color) =>
        Expanded(
          child: Container(
            key: Key(key),
            padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 8),
            decoration: BoxDecoration(
                color: Colors.white.withValues(alpha: 0.07),
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: Colors.white12)),
            child: Row(children: <Widget>[
              Icon(icon, color: color, size: 20),
              const SizedBox(width: 6),
              Expanded(
                child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Text('$n',
                          style: const TextStyle(
                              color: Colors.white,
                              fontWeight: FontWeight.w800,
                              fontSize: 17)),
                      Text(label,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                              color: Colors.white60, fontSize: 10.5)),
                    ]),
              ),
            ]),
          ),
        );

    return Padding(
      padding: const EdgeInsets.fromLTRB(14, 12, 14, 0),
      child: Row(children: <Widget>[
        tile('uc_stat_total', (_sw ? 'Watumiaji' : 'Users'), total,
            Icons.groups_rounded, ThemeConstants.invAccent),
        const SizedBox(width: 8),
        tile('uc_stat_active', (_sw ? 'Hai' : 'Active'), active,
            Icons.verified_rounded, ThemeConstants.successGreen),
        const SizedBox(width: 8),
        tile('uc_stat_owners', (_sw ? 'Wasimamizi' : 'Admins'), owners,
            Icons.storefront_rounded, const Color(0xFF8B5CF6)),
        const SizedBox(width: 8),
        tile('uc_stat_super', 'Super', supers, Icons.shield_rounded,
            const Color(0xFFF59E0B)),
      ]),
    );
  }

  Widget _searchBox() => Padding(
        padding: const EdgeInsets.fromLTRB(14, 12, 14, 4),
        child: TextField(
          key: const Key('uc_search'),
          controller: _search,
          onChanged: (_) {
            setState(() {});
            // The search runs on the server once typing pauses, not on every letter.
            _searchDelay?.cancel();
            _searchDelay = Timer(const Duration(milliseconds: 400), _load);
          },
          style: const TextStyle(color: Colors.white),
          decoration: InputDecoration(
            hintText: (_sw
                ? 'Tafuta jina, barua pepe au simu'
                : 'Search name, email or phone'),
            hintStyle: const TextStyle(color: Colors.white54),
            prefixIcon: const Icon(Icons.search_rounded, color: Colors.white54),
            suffixIcon: _search.text.isEmpty
                ? null
                : IconButton(
                    icon:
                        const Icon(Icons.close_rounded, color: Colors.white54),
                    onPressed: () => _refilter(_search.clear)),
            filled: true,
            fillColor: Colors.white.withValues(alpha: 0.08),
            contentPadding: const EdgeInsets.symmetric(vertical: 12),
            border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(14),
                borderSide: BorderSide.none),
          ),
        ),
      );

  /// A filter as a button: raised, with a clear edge. A tapped one slides to the start of the row, so the hidden ones after it
  /// come into view.
  Widget _chip(final String key, final String label, final bool selected, final VoidCallback onTap) => Padding(
        padding: const EdgeInsets.only(right: 8),
        child: Builder(
          builder: (BuildContext chipContext) => ChoiceChip(
            key: Key(key),
            label: Text(label),
            selected: selected,
            onSelected: (_) {
              onTap();
              WidgetsBinding.instance.addPostFrameCallback((_) {
                if (chipContext.mounted) ScrollingChipRow.reveal(chipContext);
              });
            },
            elevation: selected ? 4 : 2,
            pressElevation: 0,
            shadowColor: selected ? ThemeConstants.invAccent : Colors.black,
            labelStyle: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 13),
            labelPadding: const EdgeInsets.symmetric(horizontal: 8),
            selectedColor: ThemeConstants.invAccent.withValues(alpha: 0.7),
            backgroundColor: Colors.white.withValues(alpha: 0.14),
            side: BorderSide(color: selected ? Colors.white : Colors.white38, width: selected ? 1.6 : 1.1),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
            showCheckmark: false,
          ),
        ),
      );

  bool get _filtered => _roleFilter != _RoleFilter.all || _statusFilter != _StatusFilter.all || _serviceFilter != null || _search.text.isNotEmpty;

  /// Back to everyone: no role, status, service or search narrows the list.
  void _clearFilters() => _refilter(() {
        _roleFilter = _RoleFilter.all;
        _statusFilter = _StatusFilter.all;
        _serviceFilter = null;
        _search.clear();
      });

  Widget _filters() => ScrollingChipRow(
        padding: const EdgeInsets.fromLTRB(14, 8, 14, 8),
        children: <Widget>[
              _chip('uc_role_all', (_sw ? 'Wote' : 'Everyone'), !_filtered, _clearFilters),
              _chip(
                  'uc_role_super',
                  'Super Admin',
                  _roleFilter == _RoleFilter.superAdmins,
                  () => _refilter(() => _roleFilter = _RoleFilter.superAdmins)),
              _chip(
                  'uc_role_owners',
                  (_sw ? 'Wasimamizi' : 'Admins'),
                  _roleFilter == _RoleFilter.owners,
                  () => _refilter(() => _roleFilter = _RoleFilter.owners)),
              _chip(
                  'uc_role_staff',
                  (_sw ? 'Wafanyakazi' : 'Staff'),
                  _roleFilter == _RoleFilter.staff,
                  () => _refilter(() => _roleFilter = _RoleFilter.staff)),
              const SizedBox(width: 6),
              _chip(
                  'uc_status_off',
                  (_sw ? 'Waliozimwa' : 'Switched off'),
                  _statusFilter == _StatusFilter.off,
                  () => _refilter(() => _statusFilter =
                      _statusFilter == _StatusFilter.off
                          ? _StatusFilter.all
                          : _StatusFilter.off)),
              const SizedBox(width: 6),
              for (final String s in _services)
                _chip(
                    'uc_svc_$s',
                    _serviceName(s),
                    _serviceFilter == s,
                    () => _refilter(
                        () => _serviceFilter = _serviceFilter == s ? null : s)),
        ],
      );

  String _serviceName(final String s) => switch (s) {
        'inventory' => (_sw ? 'Bidhaa' : 'Inventory'),
        'salon' => (_sw ? 'Saluni' : 'Salon'),
        'transport' => (_sw ? 'Usafiri' : 'Transport'),
        'rental' => (_sw ? 'Upangishaji' : 'Rental'),
        'groups' => (_sw ? 'Vikundi' : 'Groups'),
        _ => s,
      };

  Widget _body() {
    if (_loading && _users.isEmpty)
      return const Center(child: CircularProgressIndicator());
    if (_error != null && _users.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(mainAxisSize: MainAxisSize.min, children: <Widget>[
            Text(_error!,
                textAlign: TextAlign.center,
                style: const TextStyle(color: Colors.white70)),
            const SizedBox(height: 12),
            FilledButton(
                onPressed: _load,
                child: Text((_sw ? 'Jaribu tena' : 'Try again'))),
          ]),
        ),
      );
    }
    final List<Map<String, dynamic>> shown = _shown;
    if (shown.isEmpty) {
      return Center(
        child: Column(mainAxisSize: MainAxisSize.min, children: <Widget>[
          Text((_sw ? 'Hakuna anayelingana.' : 'No one matches.'), key: const Key('uc_empty'), style: const TextStyle(color: Colors.white60)),
          if (_filtered) ...<Widget>[
            const SizedBox(height: 12),
            FilledButton.tonalIcon(
              key: const Key('uc_clear_filters'),
              onPressed: _clearFilters,
              icon: const Icon(Icons.filter_alt_off_rounded),
              label: Text(_sw ? 'Ondoa vichujio' : 'Clear filters'),
            ),
          ],
        ]),
      );
    }

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView.separated(
        padding: const EdgeInsets.fromLTRB(14, 6, 14, 96),
        itemCount: shown.length + 1,
        // the glowing line of the inventory dashboard between one person and the next
        separatorBuilder: (_, __) => const Padding(padding: EdgeInsets.symmetric(vertical: 8), child: SectionGlowDivider(lift: false)),
        itemBuilder: (_, int i) => i < shown.length ? _card(shown[i]) : _more(shown.length),
      ),
    );
  }

  /// Under the list: how many are shown of how many match, and the button for the next page.
  Widget _more(final int shown) => Padding(
        key: const Key('uc_more_row'),
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Column(children: <Widget>[
          if (_matching != null)
            Text(
              _sw ? 'Unaona $shown kati ya $_matching' : 'Showing $shown of $_matching',
              key: const Key('uc_showing'),
              style: const TextStyle(color: Colors.white60, fontSize: 12.5),
            ),
          if (_hasMore) ...<Widget>[
            const SizedBox(height: 8),
            OutlinedButton.icon(
              key: const Key('uc_more'),
              onPressed: _loadingMore ? null : _loadMore,
              icon: _loadingMore
                  ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                  : const Icon(Icons.expand_more_rounded),
              label: Text(_sw ? 'Onyesha zaidi' : 'Show more'),
              style: OutlinedButton.styleFrom(foregroundColor: Colors.white, side: const BorderSide(color: Colors.white38)),
            ),
          ],
        ]),
      );

  Widget _card(final Map<String, dynamic> u) {
    final String name = '${u['name'] ?? ''}';
    final String role = _role(u);
    final bool active = _isActive(u);
    final Color color = _Roles.color(role);
    final List<String> svcs = _servicesOf(u);

    return Material(
      key: Key('uc_user_${_id(u)}'),
      color: Colors.white.withValues(alpha: active ? 0.08 : 0.04),
      borderRadius: BorderRadius.circular(16),
      child: InkWell(
        borderRadius: BorderRadius.circular(16),
        onTap: () => _actions(u),
        child: Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(16),
              border: Border.all(
                  color: color.withValues(alpha: active ? 0.45 : 0.15))),
          child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                CircleAvatar(
                  radius: 22,
                  backgroundColor: color.withValues(alpha: 0.25),
                  child: Text(name.isEmpty ? '?' : name.trim()[0].toUpperCase(),
                      style: TextStyle(
                          color: color,
                          fontWeight: FontWeight.w800,
                          fontSize: 18)),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Row(children: <Widget>[
                          Flexible(
                              child: Text(name,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                      color: active
                                          ? Colors.white
                                          : Colors.white54,
                                      fontWeight: FontWeight.w700,
                                      fontSize: 15))),
                          if (_id(u) == _myId)
                            Padding(
                                padding: const EdgeInsets.only(left: 6),
                                child: Text((_sw ? '(wewe)' : '(you)'),
                                    style: const TextStyle(
                                        color: Colors.white54, fontSize: 11))),
                        ]),
                        const SizedBox(height: 2),
                        Text('${u['email'] ?? ''}',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                                color: Colors.white60, fontSize: 12)),
                        if ('${u['phone_number'] ?? ''}'.isNotEmpty)
                          Text('${u['phone_number']}',
                              style: const TextStyle(
                                  color: Colors.white38, fontSize: 11.5)),
                        const SizedBox(height: 8),
                        Wrap(spacing: 6, runSpacing: 6, children: <Widget>[
                          _pill(_Roles.label(role, _sw), color),
                          for (final String s in svcs)
                            _pill(_serviceName(s), Colors.white54),
                          if (u['full_access'] == true || u['full_access'] == 1)
                            _pill((_sw ? 'Ufikiaji kamili' : 'Full access'),
                                const Color(0xFFF59E0B)),
                          if (!active)
                            _pill((_sw ? 'Amezimwa' : 'Switched off'),
                                ThemeConstants.errorRed),
                        ]),
                      ]),
                ),
                Icon(Icons.more_vert_rounded,
                    color: Colors.white.withValues(alpha: 0.5)),
              ]),
        ),
      ),
    );
  }

  Widget _pill(final String text, final Color color) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
        decoration: BoxDecoration(
            color: color.withValues(alpha: 0.16),
            borderRadius: BorderRadius.circular(20),
            border: Border.all(color: color.withValues(alpha: 0.5))),
        child: Text(text,
            style: TextStyle(
                color: color, fontSize: 10.5, fontWeight: FontWeight.w700)),
      );

  // ------------------------------------------------------------------ one person's actions

  Future<void> _actions(final Map<String, dynamic> u) async {
    final bool me = _id(u) == _myId;
    final String role = _role(u);
    final bool active = _isActive(u);
    final String? choice = await showModalBottomSheet<String>(
      context: context,
      backgroundColor: ThemeConstants.bgMid,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(22))),
      builder: (BuildContext ctx) {
        Widget item(final String key, final IconData icon, final String label,
                {final String? hint,
                final Color color = Colors.white,
                final bool enabled = true}) =>
            ListTile(
              key: Key('uc_act_$key'),
              enabled: enabled,
              leading: Icon(icon, color: enabled ? color : Colors.white24),
              title: Text(label,
                  style: TextStyle(
                      color: enabled ? color : Colors.white30,
                      fontWeight: FontWeight.w600)),
              subtitle: hint == null
                  ? null
                  : Text(hint,
                      style:
                          const TextStyle(color: Colors.white38, fontSize: 11)),
              onTap: () => Navigator.pop(ctx, key),
            );

        return SafeArea(
          child: SingleChildScrollView(
            child: Column(mainAxisSize: MainAxisSize.min, children: <Widget>[
              const SizedBox(height: 8),
              Container(
                  width: 40,
                  height: 4,
                  decoration: BoxDecoration(
                      color: Colors.white24,
                      borderRadius: BorderRadius.circular(4))),
              ListTile(
                leading: CircleAvatar(
                    backgroundColor: _Roles.color(role).withValues(alpha: 0.25),
                    child: Text(
                        '${u['name']}'.isEmpty
                            ? '?'
                            : '${u['name']}'.trim()[0].toUpperCase(),
                        style: TextStyle(
                            color: _Roles.color(role),
                            fontWeight: FontWeight.w800))),
                title: Text('${u['name']}',
                    style: const TextStyle(
                        color: Colors.white, fontWeight: FontWeight.w800)),
                subtitle: Text(
                    '${_Roles.label(role, _sw)}  ·  ${u['email'] ?? ''}',
                    style:
                        const TextStyle(color: Colors.white60, fontSize: 12)),
              ),
              const SectionGlowDivider(lift: false),
              item('edit', Icons.edit_rounded,
                  (_sw ? 'Hariri taarifa' : 'Edit details')),
              const SectionGlowDivider(lift: false),
              item('role', Icons.manage_accounts_rounded,
                  (_sw ? 'Badilisha wadhifa' : 'Change role'),
                  enabled: !me,
                  hint: me
                      ? (_sw
                          ? 'Huwezi kubadilisha wadhifa wako mwenyewe'
                          : 'You cannot change your own role')
                      : null),
              const SectionGlowDivider(lift: false),
              item('services', Icons.apps_rounded,
                  (_sw ? 'Huduma' : 'Services')),
              const SectionGlowDivider(lift: false),
              item('rights', Icons.security_rounded,
                  (_sw ? 'Ruhusa za kufikia' : 'Access rights'),
                  hint: (_sw
                      ? 'Anachoruhusiwa kufungua na kufanya'
                      : 'What this person may open and do')),
              const SectionGlowDivider(lift: false),
              if (_Roles.isStaff(role))
                item('place', Icons.supervisor_account_rounded,
                    (_sw ? 'Weka chini ya admin' : 'Place under an admin'),
                    color: Colors.amberAccent,
                    hint: (_sw
                        ? 'Anajiunga na biashara ya admin huyo'
                        : "They join that admin's business")),
              const SectionGlowDivider(lift: false),
              item('password', Icons.lock_reset_rounded,
                  (_sw ? 'Weka nywila mpya' : 'Reset password')),
              const SectionGlowDivider(lift: false),
              item(
                  'toggle',
                  active ? Icons.block_rounded : Icons.check_circle_rounded,
                  active
                      ? (_sw ? 'Zima akaunti' : 'Switch off')
                      : (_sw ? 'Washa akaunti' : 'Switch on'),
                  enabled: !(me && active)),
              const SectionGlowDivider(lift: false),
              // Every SMS control of this owner's business on one page: counter, limit, switch, sender name, recent texts.
              if (_Roles.isOwner(role)) ...<Widget>[
                item('sms', Icons.sms_rounded,
                    (_sw ? 'Udhibiti wa SMS' : 'SMS controls'),
                    color: Colors.lightBlueAccent,
                    hint: (_sw
                        ? 'Kihesabu, kikomo, kuzima au kuwasha SMS za biashara hii'
                        : 'Counter, limit, switch this business\'s SMS off or on')),
                const SectionGlowDivider(lift: false),
              ],
              // The owner of a business is removed WITH the business (its people and its data), never alone.
              if (_Roles.isOwner(role))
                item('remove_business', Icons.domain_disabled_rounded,
                    (_sw ? 'Ondoa biashara hii' : 'Remove this business'),
                    color: ThemeConstants.errorRed,
                    enabled: !me,
                    hint: (_sw
                        ? 'Biashara, watumiaji wake wote na data yake yote'
                        : 'The business, all its users and all its data'))
              else
                item('delete', Icons.delete_forever_rounded,
                    (_sw ? 'Futa' : 'Delete'),
                    color: ThemeConstants.errorRed, enabled: !me),
              const SizedBox(height: 8),
            ]),
          ),
        );
      },
    );
    if (choice == null || !mounted) return;
    switch (choice) {
      case 'edit':
        return _edit(u);
      case 'role':
        return _changeRole(u);
      case 'services':
        return _editServices(u);
      case 'rights':
        return _rights(u);
      case 'place':
        return _placeUnderAdmin(u);
      case 'password':
        return _resetPassword(u);
      case 'toggle':
        return _toggleActive(u, active);
      case 'delete':
        return _delete(u);
      case 'remove_business':
        return _removeBusiness(u);
      case 'sms':
        await Navigator.of(context).push(MaterialPageRoute<void>(
            builder: (_) => BusinessSmsControlsScreen(userId: _id(u), title: '${u['name']}', api: _api)));
        return;
    }
  }

  // ------------------------------------------------------------------ the dialogs

  /// A closed dialog is still on screen while it fades out: its text boxes are released only after that.
  void _disposeLater(final List<TextEditingController> controllers) {
    Future<void>.delayed(const Duration(milliseconds: 500), () {
      for (final TextEditingController c in controllers) {
        c.dispose();
      }
    });
  }

  Future<bool> _confirm(final String title, final String message,
      {final String yes = 'OK', final bool danger = false}) async {
    final bool? ok = await showDialog<bool>(
      context: context,
      builder: (BuildContext ctx) => AlertDialog(
        key: const Key('uc_confirm'),
        backgroundColor: ThemeConstants.bgMid,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
        title: Text(title,
            style: const TextStyle(
                color: Colors.white,
                fontSize: 16,
                fontWeight: FontWeight.w800)),
        content: Text(message, style: const TextStyle(color: Colors.white70)),
        actions: <Widget>[
          TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: Text((_sw ? 'Ghairi' : 'Cancel'),
                  style: const TextStyle(color: Colors.white60))),
          TextButton(
              key: const Key('uc_confirm_yes'),
              onPressed: () => Navigator.pop(ctx, true),
              child: Text(yes,
                  style: TextStyle(
                      color: danger
                          ? ThemeConstants.errorRed
                          : ThemeConstants.primaryOrange,
                      fontWeight: FontWeight.w800))),
        ],
      ),
    );

    return ok == true;
  }

  InputDecoration _field(final String label, {final IconData? icon}) =>
      InputDecoration(
        labelText: label,
        labelStyle: const TextStyle(color: Colors.white60),
        prefixIcon:
            icon == null ? null : Icon(icon, color: Colors.white54, size: 20),
        filled: true,
        fillColor: Colors.white.withValues(alpha: 0.08),
        border: OutlineInputBorder(
            borderRadius: BorderRadius.circular(12),
            borderSide: BorderSide.none),
      );

  Future<void> _edit(final Map<String, dynamic> u) async {
    final TextEditingController name =
        TextEditingController(text: '${u['name'] ?? ''}');
    final TextEditingController email =
        TextEditingController(text: '${u['email'] ?? ''}');
    final TextEditingController phone =
        TextEditingController(text: '${u['phone_number'] ?? ''}');
    final bool? ok = await showDialog<bool>(
      context: context,
      builder: (BuildContext ctx) => AlertDialog(
        backgroundColor: ThemeConstants.bgMid,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
        title: Text((_sw ? 'Hariri taarifa' : 'Edit details'),
            style: const TextStyle(
                color: Colors.white,
                fontSize: 16,
                fontWeight: FontWeight.w800)),
        content: SingleChildScrollView(
          child: Column(mainAxisSize: MainAxisSize.min, children: <Widget>[
            TextField(
                key: const Key('uc_edit_name'),
                controller: name,
                style: const TextStyle(color: Colors.white),
                decoration: _field((_sw ? 'Jina kamili' : 'Full name'),
                    icon: Icons.person_rounded)),
            const SizedBox(height: 10),
            TextField(
                key: const Key('uc_edit_email'),
                controller: email,
                keyboardType: TextInputType.emailAddress,
                style: const TextStyle(color: Colors.white),
                decoration: _field((_sw ? 'Barua pepe' : 'Email'),
                    icon: Icons.email_rounded)),
            const SizedBox(height: 10),
            TextField(
                key: const Key('uc_edit_phone'),
                controller: phone,
                keyboardType: TextInputType.phone,
                style: const TextStyle(color: Colors.white),
                decoration: _field((_sw ? 'Simu' : 'Phone'),
                    icon: Icons.phone_rounded)),
          ]),
        ),
        actions: <Widget>[
          TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: Text((_sw ? 'Ghairi' : 'Cancel'),
                  style: const TextStyle(color: Colors.white60))),
          TextButton(
              key: const Key('uc_edit_save'),
              onPressed: () => Navigator.pop(ctx, true),
              child: Text((_sw ? 'Hifadhi' : 'Save'),
                  style: const TextStyle(
                      color: ThemeConstants.primaryOrange,
                      fontWeight: FontWeight.w800))),
        ],
      ),
    );
    final Map<String, dynamic> body = <String, dynamic>{
      'name': name.text.trim(),
      'email': email.text.trim(),
      'phone_number': phone.text.trim()
    };
    _disposeLater(<TextEditingController>[name, email, phone]);
    if (ok != true || '${body['name']}'.isEmpty || '${body['email']}'.isEmpty)
      return;
    await _run(() => _api.updateUser(_id(u), body),
        (_sw ? 'Taarifa zimehifadhiwa' : 'Details saved'));
  }

  Future<void> _changeRole(final Map<String, dynamic> u) async {
    String role = _role(u);
    final String? picked = await showDialog<String>(
      context: context,
      builder: (BuildContext ctx) => StatefulBuilder(
        builder: (BuildContext ctx, void Function(void Function()) setDialog) =>
            AlertDialog(
          backgroundColor: ThemeConstants.bgMid,
          shape:
              RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
          title: Text((_sw ? 'Badilisha wadhifa' : 'Change role'),
              style: const TextStyle(
                  color: Colors.white,
                  fontSize: 16,
                  fontWeight: FontWeight.w800)),
          content: SizedBox(
            width: 320,
            child: SingleChildScrollView(
              child: Column(mainAxisSize: MainAxisSize.min, children: <Widget>[
                for (final String r in <String>[..._Roles.all, if (!_Roles.all.contains(role)) role])
                  RadioListTile<String>(
                    key: Key('uc_role_$r'),
                    dense: true,
                    value: r,
                    groupValue: role,
                    activeColor: ThemeConstants.primaryOrange,
                    title: Text(_Roles.label(r, _sw),
                        style: TextStyle(
                            color: _Roles.color(r),
                            fontWeight: FontWeight.w600)),
                    onChanged: (String? v) => setDialog(() => role = v ?? role),
                  ),
              ]),
            ),
          ),
          actions: <Widget>[
            TextButton(
                onPressed: () => Navigator.pop(ctx),
                child: Text((_sw ? 'Ghairi' : 'Cancel'),
                    style: const TextStyle(color: Colors.white60))),
            TextButton(
                key: const Key('uc_role_save'),
                onPressed: () => Navigator.pop(ctx, role),
                child: Text((_sw ? 'Hifadhi' : 'Save'),
                    style: const TextStyle(
                        color: ThemeConstants.primaryOrange,
                        fontWeight: FontWeight.w800))),
          ],
        ),
      ),
    );
    if (picked == null || picked == _role(u)) return;
    if (picked == _Roles.superAdmin &&
        !await _confirmSuperAdmin('${u['name']}')) return;
    await _run(() => _api.updateUser(_id(u), <String, dynamic>{'role': picked}),
        (_sw ? 'Wadhifa umebadilishwa' : 'Role changed'));
  }

  Future<bool> _confirmSuperAdmin(final String name) => _confirm(
        (_sw ? 'Kumfanya $name Super Admin?' : 'Make $name a Super Admin?'),
        (_sw
            ? 'Mtu huyu atakuwa na ufikiaji kamili wa kila kitu: biashara zote, watumiaji, malipo na mipangilio ya jukwaa.'
            : 'This person will have full access to everything: every business, user, payment and platform setting.'),
        yes: (_sw ? 'Ndiyo, mfanye Super Admin' : 'Yes, make Super Admin'),
        danger: true,
      );

  Future<void> _editServices(final Map<String, dynamic> u) async {
    final Set<String> chosen = _servicesOf(u).toSet();
    final bool? ok = await showDialog<bool>(
      context: context,
      builder: (BuildContext ctx) => StatefulBuilder(
        builder: (BuildContext ctx, void Function(void Function()) setDialog) =>
            AlertDialog(
          backgroundColor: ThemeConstants.bgMid,
          shape:
              RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
          title: Text((_sw ? 'Huduma' : 'Services'),
              style: const TextStyle(
                  color: Colors.white,
                  fontSize: 16,
                  fontWeight: FontWeight.w800)),
          content: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                    (_sw
                        ? 'Huduma ambazo mtu huyu anaweza kufungua.'
                        : 'The services this person can open.'),
                    style:
                        const TextStyle(color: Colors.white60, fontSize: 12)),
                const SizedBox(height: 10),
                Wrap(spacing: 8, runSpacing: 8, children: <Widget>[
                  for (final String s in _services)
                    FilterChip(
                      key: Key('uc_svcpick_$s'),
                      label: Text(_serviceName(s)),
                      selected: chosen.contains(s),
                      showCheckmark: false,
                      selectedColor:
                          ThemeConstants.invAccent.withValues(alpha: 0.55),
                      backgroundColor: Colors.white.withValues(alpha: 0.07),
                      labelStyle: const TextStyle(color: Colors.white),
                      onSelected: (bool on) => setDialog(
                          () => on ? chosen.add(s) : chosen.remove(s)),
                    ),
                ]),
              ]),
          actions: <Widget>[
            TextButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: Text((_sw ? 'Ghairi' : 'Cancel'),
                    style: const TextStyle(color: Colors.white60))),
            TextButton(
                key: const Key('uc_svc_save'),
                onPressed: () => Navigator.pop(ctx, true),
                child: Text((_sw ? 'Hifadhi' : 'Save'),
                    style: const TextStyle(
                        color: ThemeConstants.primaryOrange,
                        fontWeight: FontWeight.w800))),
          ],
        ),
      ),
    );
    if (ok != true) return;
    await _run(
        () => _api.updateUser(
            _id(u), <String, dynamic>{'service_types': chosen.toList()}),
        (_sw ? 'Huduma zimesasishwa' : 'Services updated'));
  }

  Future<void> _rights(final Map<String, dynamic> u) async {
    final List<String> svcs = _servicesOf(u);
    final String service = svcs.isNotEmpty ? svcs.first : 'inventory';
    await Navigator.push(
        context,
        MaterialPageRoute<void>(
            builder: (_) => UserPermissionsManagementScreen(
                user: u, serviceType: service)));
    if (mounted) await _load();
  }

  Future<void> _placeUnderAdmin(final Map<String, dynamic> u) async {
    final List<Map<String, dynamic>> admins = _admins;
    if (admins.isEmpty) {
      ThemeConstants.showErrorSnackBar(context,
          (_sw ? 'Hakuna admin wa biashara.' : 'There is no business admin.'));
      return;
    }
    String? adminId;
    final bool? ok = await showDialog<bool>(
      context: context,
      builder: (BuildContext ctx) => StatefulBuilder(
        builder: (BuildContext ctx, void Function(void Function()) setDialog) =>
            AlertDialog(
          backgroundColor: ThemeConstants.bgMid,
          shape:
              RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
          title: Text(
              (_sw
                  ? 'Weka ${u['name']} chini ya admin'
                  : 'Place ${u['name']} under an admin'),
              style: const TextStyle(
                  color: Colors.white,
                  fontSize: 16,
                  fontWeight: FontWeight.w800)),
          content: SizedBox(
            width: 320,
            child: SingleChildScrollView(
              child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      (_sw
                          ? 'Atafanya kazi kwenye biashara ya admin utakayemchagua na ataona data zake tu. Ataingia tena ili kuona mabadiliko.'
                          : 'They will work in the chosen admin\'s business and see only its data. They sign in again to see the change.'),
                      style:
                          const TextStyle(color: Colors.white60, fontSize: 12),
                    ),
                    for (final Map<String, dynamic> a in admins)
                      RadioListTile<String>(
                        key: Key('uc_admin_${_id(a)}'),
                        dense: true,
                        value: _id(a),
                        groupValue: adminId,
                        activeColor: ThemeConstants.primaryOrange,
                        title: Text('${a['name']}',
                            style: const TextStyle(color: Colors.white)),
                        subtitle: Text('${a['email'] ?? ''}',
                            style: const TextStyle(
                                color: Colors.white54, fontSize: 11)),
                        onChanged: (String? v) => setDialog(() => adminId = v),
                      ),
                  ]),
            ),
          ),
          actions: <Widget>[
            TextButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: Text((_sw ? 'Ghairi' : 'Cancel'),
                    style: const TextStyle(color: Colors.white60))),
            TextButton(
                key: const Key('uc_place_save'),
                onPressed:
                    adminId == null ? null : () => Navigator.pop(ctx, true),
                child: Text((_sw ? 'Weka' : 'Place'),
                    style: const TextStyle(
                        color: ThemeConstants.primaryOrange,
                        fontWeight: FontWeight.w800))),
          ],
        ),
      ),
    );
    if (ok != true || adminId == null) return;
    await _run(() => _api.assignUserToAdmin(userId: _id(u), adminId: adminId!),
        (_sw ? 'Amewekwa chini ya admin' : 'Placed under the admin'));
  }

  Future<void> _resetPassword(final Map<String, dynamic> u) async {
    final TextEditingController password = TextEditingController();
    final bool? ok = await showDialog<bool>(
      context: context,
      builder: (BuildContext ctx) => AlertDialog(
        backgroundColor: ThemeConstants.bgMid,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
        title: Text((_sw ? 'Weka nywila mpya' : 'Reset password'),
            style: const TextStyle(
                color: Colors.white,
                fontSize: 16,
                fontWeight: FontWeight.w800)),
        content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Text(
                  (_sw
                      ? '${u['name']} atachagua nywila yake mwenyewe atakapoingia tena.'
                      : '${u['name']} must choose their own password at the next sign-in.'),
                  style: const TextStyle(color: Colors.white60, fontSize: 12)),
              const SizedBox(height: 10),
              TextField(
                  key: const Key('uc_pw'),
                  controller: password,
                  style: const TextStyle(color: Colors.white),
                  decoration: _field(
                      (_sw
                          ? 'Nywila mpya (herufi 8 au zaidi)'
                          : 'New password (8 or more characters)'),
                      icon: Icons.lock_rounded)),
            ]),
        actions: <Widget>[
          TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: Text((_sw ? 'Ghairi' : 'Cancel'),
                  style: const TextStyle(color: Colors.white60))),
          TextButton(
              key: const Key('uc_pw_save'),
              onPressed: () => Navigator.pop(ctx, true),
              child: Text((_sw ? 'Weka' : 'Reset'),
                  style: const TextStyle(
                      color: ThemeConstants.primaryOrange,
                      fontWeight: FontWeight.w800))),
        ],
      ),
    );
    final String value = password.text.trim();
    _disposeLater(<TextEditingController>[password]);
    if (ok != true) return;
    if (!mounted) return;
    if (value.length < 8) {
      ThemeConstants.showErrorSnackBar(context,
          (_sw ? 'Tumia angalau herufi 8.' : 'Use at least 8 characters.'));
      return;
    }
    await _run(() => _api.resetUserPassword(userId: _id(u), newPassword: value),
        (_sw ? 'Nywila imewekwa' : 'Password reset'));
  }

  Future<void> _toggleActive(
      final Map<String, dynamic> u, final bool active) async {
    final bool sure = await _confirm(
      active
          ? (_sw
              ? 'Kuzima akaunti ya ${u['name']}?'
              : 'Switch off ${u['name']}?')
          : (_sw
              ? 'Kuwasha akaunti ya ${u['name']}?'
              : 'Switch on ${u['name']}?'),
      active
          ? (_sw
              ? 'Mtu huyu hataweza kuingia hadi uiwashe tena. Hakuna kinachofutwa.'
              : 'This person cannot sign in until you switch it on again. Nothing is deleted.')
          : (_sw
              ? 'Mtu huyu ataweza kuingia tena.'
              : 'This person will be able to sign in again.'),
      yes: active
          ? (_sw ? 'Zima' : 'Switch off')
          : (_sw ? 'Washa' : 'Switch on'),
      danger: active,
    );
    if (!sure) return;
    await _run(
        () => _api.updateUser(_id(u), <String, dynamic>{'is_active': !active}),
        active
            ? (_sw ? 'Akaunti imezimwa' : 'Account switched off')
            : (_sw ? 'Akaunti imewashwa' : 'Account switched on'));
  }

  Future<void> _delete(final Map<String, dynamic> u) async {
    final bool sure = await _confirm(
      (_sw ? 'Kufuta ${u['name']}?' : 'Delete ${u['name']}?'),
      (_sw
          ? 'Akaunti inaondolewa na mtu huyu hataweza kuingia tena. Hili haliwezi kurudishwa.'
          : 'The account is removed and the person can no longer sign in. This cannot be undone.'),
      yes: (_sw ? 'Futa' : 'Delete'),
      danger: true,
    );
    if (!sure) return;
    await _run(() => _api.deleteUser(_id(u)),
        (_sw ? 'Mtumiaji amefutwa' : 'User deleted'));
  }

  // ------------------------------------------------------------------ remove a whole business

  /// What would go is read from the server first and shown in the warning; then the word REMOVE (capital letters), the super admin's
  /// password and a reason are needed before the button works. The server checks all three again and saves a full backup first.
  Future<void> _removeBusiness(final Map<String, dynamic> u) async {
    final String id = _id(u);
    Map<String, dynamic> plan;
    try {
      final Map<String, dynamic> res = await _api.get('/admin/users/$id/business-removal');
      plan = res['data'] is Map ? Map<String, dynamic>.from(res['data'] as Map) : <String, dynamic>{};
    } on Exception catch (e) {
      if (mounted) ThemeConstants.showErrorSnackBar(context, readableErrorMessage(e));
      return;
    }
    if (!mounted) return;

    final Map<String, dynamic> business = plan['business'] is Map ? Map<String, dynamic>.from(plan['business'] as Map) : <String, dynamic>{};
    final String name = '${business['name'] ?? u['name']}';
    final String word = '${plan['confirm_word'] ?? 'REMOVE'}';
    final List<Map<String, dynamic>> people = <Map<String, dynamic>>[
      if (plan['users'] is List)
        for (final dynamic p in plan['users'] as List)
          if (p is Map) Map<String, dynamic>.from(p)
    ];
    final Map<String, dynamic> tables = plan['tables'] is Map ? Map<String, dynamic>.from(plan['tables'] as Map) : <String, dynamic>{};
    int count(final String t) => (tables[t] as num?)?.toInt() ?? 0;
    final int rows = tables.values.fold<int>(0, (final int a, final dynamic v) => a + ((v as num?)?.toInt() ?? 0));

    final TextEditingController typed = TextEditingController();
    final TextEditingController password = TextEditingController();
    final TextEditingController reason = TextEditingController();
    bool hide = true;
    const TextStyle white = TextStyle(color: Colors.white);
    final List<String> lines = <String>[
      _sw ? 'Watumiaji ${people.length}: ${people.map((final Map<String, dynamic> p) => p['name']).join(', ')}' : '${people.length} user(s): ${people.map((final Map<String, dynamic> p) => p['name']).join(', ')}',
      if (count('inventory_products') > 0) _sw ? 'Bidhaa ${count('inventory_products')}' : '${count('inventory_products')} product(s)',
      if (count('inventory_sales') > 0) _sw ? 'Mauzo ${count('inventory_sales')}' : '${count('inventory_sales')} sale(s)',
      if (count('inventory_customers') > 0) _sw ? 'Wateja ${count('inventory_customers')}' : '${count('inventory_customers')} customer(s)',
      if (count('rental_properties') > 0) _sw ? 'Majengo ${count('rental_properties')}' : '${count('rental_properties')} rental propert(ies)',
      if (count('drivers') > 0) _sw ? 'Madereva ${count('drivers')}' : '${count('drivers')} driver(s)',
      _sw ? 'Jumla ya kumbukumbu $rows katika majedwali ${tables.length}' : '$rows record(s) in ${tables.length} table(s) in all',
    ];

    final bool? go = await showDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (final BuildContext ctx) => StatefulBuilder(
        builder: (final BuildContext ctx, final StateSetter setLocal) {
          final bool ready = typed.text.trim() == word && password.text.isNotEmpty && reason.text.trim().length >= 5;
          return AlertDialog(
            key: const Key('uc_remove_business'),
            backgroundColor: ThemeConstants.bgMid,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
            title: Row(children: <Widget>[
              const Icon(Icons.warning_amber_rounded, color: ThemeConstants.errorRed),
              const SizedBox(width: 8),
              Expanded(
                child: Text(_sw ? 'Ondoa "$name" yote?' : 'Remove "$name" completely?',
                    style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w800)),
              ),
            ]),
            content: SingleChildScrollView(
              child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: <Widget>[
                Text(
                  _sw
                      ? 'Biashara hii, watumiaji wake wote na data yake yote katika kila huduma vitafutwa. Biashara nyingine haziguswi. Nakala kamili ya usalama inahifadhiwa kwanza.'
                      : 'This business, all its users and all its data in every service are deleted. Other businesses are not touched. A full safety backup is saved first.',
                  style: const TextStyle(color: Colors.white70),
                ),
                const SizedBox(height: 10),
                for (final String l in lines)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 3),
                    child: Text('•  $l', style: const TextStyle(color: Colors.white, fontSize: 13)),
                  ),
                const SizedBox(height: 14),
                // A code the server made up for this removal (new each time the warning opens, good for 15 minutes).
                Text(_sw ? 'Andika msimbo huu kuthibitisha:' : 'Type this code to confirm:', style: const TextStyle(color: Colors.white70, fontSize: 13)),
                const SizedBox(height: 6),
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.symmetric(vertical: 10),
                  decoration: BoxDecoration(
                    color: ThemeConstants.errorRed.withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: ThemeConstants.errorRed.withValues(alpha: 0.6)),
                  ),
                  child: SelectableText(
                    word,
                    key: const Key('uc_remove_code'),
                    textAlign: TextAlign.center,
                    style: const TextStyle(color: Colors.white, fontSize: 24, fontWeight: FontWeight.w900, letterSpacing: 6),
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  key: const Key('uc_remove_word'),
                  controller: typed,
                  style: white,
                  cursorColor: Colors.white,
                  textCapitalization: TextCapitalization.characters,
                  decoration: _field(_sw ? 'Andika msimbo' : 'Type the code', icon: Icons.keyboard_rounded),
                  onChanged: (final String _) => setLocal(() {}),
                ),
                const SizedBox(height: 10),
                TextField(
                  key: const Key('uc_remove_password'),
                  controller: password,
                  style: white,
                  cursorColor: Colors.white,
                  obscureText: hide,
                  decoration: _field(_sw ? 'Nywila yako (super admin)' : 'Your super admin password', icon: Icons.lock_outline_rounded).copyWith(
                    suffixIcon: IconButton(
                      icon: Icon(hide ? Icons.visibility : Icons.visibility_off, color: Colors.white54),
                      onPressed: () => setLocal(() => hide = !hide),
                    ),
                  ),
                  onChanged: (final String _) => setLocal(() {}),
                ),
                const SizedBox(height: 10),
                TextField(
                  key: const Key('uc_remove_reason'),
                  controller: reason,
                  style: white,
                  cursorColor: Colors.white,
                  minLines: 2,
                  maxLines: 4,
                  maxLength: 500,
                  decoration: _field(_sw ? 'Sababu ya kuifuta' : 'Why it is being removed', icon: Icons.edit_note_rounded),
                  onChanged: (final String _) => setLocal(() {}),
                ),
              ]),
            ),
            actions: <Widget>[
              TextButton(
                  onPressed: () => Navigator.pop(ctx, false),
                  child: Text((_sw ? 'Ghairi' : 'Cancel'), style: const TextStyle(color: Colors.white60))),
              FilledButton(
                key: const Key('uc_remove_yes'),
                style: FilledButton.styleFrom(backgroundColor: ThemeConstants.errorRed),
                onPressed: ready ? () => Navigator.pop(ctx, true) : null,
                child: Text(_sw ? 'Ondoa biashara' : 'Remove business'),
              ),
            ],
          );
        },
      ),
    );
    final String word0 = typed.text.trim();
    final String pass = password.text;
    final String why = reason.text.trim();
    _disposeLater(<TextEditingController>[typed, password, reason]);
    if (go != true || !mounted) return;

    // The server makes the safety copy and removes the business in the background: it answers at once, and the business leaves the list
    // a moment later (read again then).
    await _run(
      () => _api.post('/admin/users/$id/business-removal', <String, dynamic>{'confirm': word0, 'password': pass, 'reason': why}),
      (_sw ? 'Biashara "$name" inaondolewa; itatoweka kwenye orodha baada ya muda mfupi' : 'Business "$name" is being removed; it leaves the list in a moment'),
    );
    Future<void>.delayed(const Duration(seconds: 6), () {
      if (mounted) _load();
    });
  }

  // ------------------------------------------------------------------ create

  Future<void> _create() async {
    final TextEditingController name = TextEditingController();
    final TextEditingController email = TextEditingController();
    final TextEditingController phone = TextEditingController();
    final TextEditingController password = TextEditingController();
    String role = 'manager';
    final Set<String> services = <String>{'inventory'};
    String? businessId;
    String? error;
    final List<Map<String, dynamic>> admins = _admins;

    final bool? ok = await showDialog<bool>(
      context: context,
      builder: (BuildContext ctx) => StatefulBuilder(
        builder: (BuildContext ctx, void Function(void Function()) setDialog) {
          final bool staff = _Roles.isStaff(role);
          final List<String> roles = _Roles.forServices(services);

          return AlertDialog(
            backgroundColor: ThemeConstants.bgMid,
            shape:
                RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
            title: Text((_sw ? 'Ongeza mtumiaji' : 'Add user'),
                style: const TextStyle(
                    color: Colors.white,
                    fontSize: 17,
                    fontWeight: FontWeight.w800)),
            content: SizedBox(
              width: 340,
              child: SingleChildScrollView(
                child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      TextField(
                          key: const Key('uc_new_name'),
                          controller: name,
                          style: const TextStyle(color: Colors.white),
                          decoration: _field(
                              (_sw ? 'Jina kamili' : 'Full name'),
                              icon: Icons.person_rounded)),
                      const SizedBox(height: 10),
                      TextField(
                          key: const Key('uc_new_email'),
                          controller: email,
                          keyboardType: TextInputType.emailAddress,
                          style: const TextStyle(color: Colors.white),
                          decoration: _field((_sw ? 'Barua pepe' : 'Email'),
                              icon: Icons.email_rounded)),
                      const SizedBox(height: 10),
                      TextField(
                          key: const Key('uc_new_phone'),
                          controller: phone,
                          keyboardType: TextInputType.phone,
                          style: const TextStyle(color: Colors.white),
                          decoration: _field((_sw ? 'Simu' : 'Phone'),
                              icon: Icons.phone_rounded)),
                      const SizedBox(height: 10),
                      TextField(
                          key: const Key('uc_new_password'),
                          controller: password,
                          style: const TextStyle(color: Colors.white),
                          decoration: _field(
                              (_sw
                                  ? 'Nywila (herufi 8 au zaidi)'
                                  : 'Password (8 or more characters)'),
                              icon: Icons.lock_rounded)),
                      const SizedBox(height: 10),
                      DropdownButtonFormField<String>(
                        key: Key('uc_new_role_${roles.length}'),
                        initialValue: role,
                        isExpanded: true,
                        dropdownColor: ThemeConstants.bgMid,
                        style: const TextStyle(color: Colors.white),
                        decoration: _field((_sw ? 'Wadhifa' : 'Role'),
                            icon: Icons.verified_user_rounded),
                        items: <DropdownMenuItem<String>>[
                          for (final String r in roles)
                            DropdownMenuItem<String>(
                                value: r,
                                child: Text(_Roles.label(r, _sw),
                                    style: TextStyle(color: _Roles.color(r))))
                        ],
                        onChanged: (String? v) =>
                            setDialog(() => role = v ?? role),
                      ),
                      if (role != _Roles.superAdmin) ...<Widget>[
                        const SizedBox(height: 12),
                        Text((_sw ? 'Huduma' : 'Services'),
                            style: const TextStyle(
                                color: Colors.white70, fontSize: 12)),
                        const SizedBox(height: 6),
                        Wrap(spacing: 8, runSpacing: 6, children: <Widget>[
                          for (final String s in _services)
                            FilterChip(
                              key: Key('uc_newsvc_$s'),
                              label: Text(_serviceName(s)),
                              selected: services.contains(s),
                              showCheckmark: false,
                              selectedColor: ThemeConstants.invAccent
                                  .withValues(alpha: 0.55),
                              backgroundColor:
                                  Colors.white.withValues(alpha: 0.07),
                              labelStyle: const TextStyle(color: Colors.white),
                              onSelected: (bool on) => setDialog(() {
                                on ? services.add(s) : services.remove(s);
                                // A role that no longer fits the ticked services gives way to the one that fits all of them.
                                if (!_Roles.forServices(services)
                                    .contains(role)) role = 'manager';
                              }),
                            ),
                        ]),
                      ],
                      if (staff && admins.isNotEmpty) ...<Widget>[
                        const SizedBox(height: 12),
                        DropdownButtonFormField<String?>(
                          key: const Key('uc_new_business'),
                          initialValue: businessId,
                          isExpanded: true,
                          dropdownColor: ThemeConstants.bgMid,
                          style: const TextStyle(color: Colors.white),
                          decoration: _field(
                              (_sw
                                  ? 'Anafanya kazi kwenye biashara ya'
                                  : 'Works in the business of'),
                              icon: Icons.storefront_rounded),
                          items: <DropdownMenuItem<String?>>[
                            DropdownMenuItem<String?>(
                                value: null,
                                child: Text(
                                    (_sw
                                        ? 'Bado hana biashara'
                                        : 'No business yet'),
                                    style: const TextStyle(
                                        color: Colors.white60))),
                            for (final Map<String, dynamic> a in admins)
                              DropdownMenuItem<String?>(
                                  value: _id(a),
                                  child: Text('${a['name']}',
                                      overflow: TextOverflow.ellipsis)),
                          ],
                          onChanged: (String? v) =>
                              setDialog(() => businessId = v),
                        ),
                      ],
                      if (error != null)
                        Padding(
                            padding: const EdgeInsets.only(top: 10),
                            child: Text(error!,
                                key: const Key('uc_new_error'),
                                style: const TextStyle(
                                    color: ThemeConstants.errorText,
                                    fontSize: 12))),
                    ]),
              ),
            ),
            actions: <Widget>[
              TextButton(
                  onPressed: () => Navigator.pop(ctx, false),
                  child: Text((_sw ? 'Ghairi' : 'Cancel'),
                      style: const TextStyle(color: Colors.white60))),
              TextButton(
                key: const Key('uc_new_save'),
                onPressed: () {
                  final String? problem = _validateNew(name.text, email.text,
                      phone.text, password.text, role, services);
                  if (problem != null) {
                    setDialog(() => error = problem);
                    return;
                  }
                  Navigator.pop(ctx, true);
                },
                child: Text((_sw ? 'Unda' : 'Create'),
                    style: const TextStyle(
                        color: ThemeConstants.primaryOrange,
                        fontWeight: FontWeight.w800)),
              ),
            ],
          );
        },
      ),
    );

    final Map<String, dynamic> body = <String, dynamic>{
      'name': name.text.trim(),
      'email': email.text.trim(),
      'phone_number': phone.text.trim(),
      'password': password.text,
      'password_confirmation': password.text,
      'role': role,
      'is_active': true,
      if (role != _Roles.superAdmin) 'service_types': services.toList(),
      if (businessId != null && _Roles.isStaff(role))
        'business_owner_id': businessId,
    };
    _disposeLater(<TextEditingController>[name, email, phone, password]);
    if (ok != true) return;
    if (role == _Roles.superAdmin &&
        !await _confirmSuperAdmin('${body['name']}')) return;
    await _run(() => _api.createUser(body),
        (_sw ? 'Mtumiaji ameundwa' : 'User created'));
  }

  String? _validateNew(
      final String name,
      final String email,
      final String phone,
      final String password,
      final String role,
      final Set<String> services) {
    if (name.trim().length < 2)
      return (_sw ? 'Andika jina kamili.' : 'Write the full name.');
    if (!RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(email.trim()))
      return (_sw ? 'Andika barua pepe sahihi.' : 'Write a valid email.');
    if (phone.trim().length < 9)
      return (_sw ? 'Andika namba ya simu.' : 'Write the phone number.');
    if (password.length < 8)
      return (_sw
          ? 'Nywila iwe na herufi 8 au zaidi.'
          : 'The password needs 8 or more characters.');
    if (role != _Roles.superAdmin && !_Roles.isOwner(role) && services.isEmpty)
      return (_sw
          ? 'Chagua angalau huduma moja.'
          : 'Choose at least one service.');

    return null;
  }
}

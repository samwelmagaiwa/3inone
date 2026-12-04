// ignore_for_file: avoid_equals_and_hash_code_on_mutable_classes, avoid_dynamic_calls
/// User permissions model for role-based access control.
///
/// Resolution order (highest to lowest priority):
///   1. super_admin / fullAccess flag → unrestricted
///   2. Per-user explicit grants stored in `users.permissions` (DB column)
///   3. Role-default permission set
///
/// Use [UserPermissions.fromUser] whenever you have a full [UserData] object.
/// Use [UserPermissions.fromRole] only for role-only checks (no user context).
class UserPermissions {
  const UserPermissions({
    List<String>? permissions,
    this.role,
  }) : _permissions = permissions ?? const [];

  /// Create empty permissions (most restrictive)
  const UserPermissions.empty() : this();

  /// Create permissions from role defaults only.
  UserPermissions.fromRole(String userRole)
      : role = userRole,
        _permissions = _getPermissionsForRole(userRole);

  /// Create permissions from explicit list only (no role fallback).
  const UserPermissions.fromList(List<String> permissions)
      : _permissions = permissions,
        role = null;

  /// Hybrid constructor — role defaults UNION per-user explicit grants.
  /// This is the correct constructor to use for any real logged-in user.
  UserPermissions.fromUser({
    required String userRole,
    List<String>? explicitGrants,
  })  : role = userRole,
        _permissions = _merge(
          _getPermissionsForRole(userRole),
          explicitGrants ?? const [],
        );

  /// The rights exactly as the server worked them out: the role's own, plus what the owner added, minus what the owner took back.
  /// The role's defaults are NOT added again here, which would give back what was taken away.
  const UserPermissions.fromEffective({
    required String userRole,
    required List<String> permissions,
  })  : role = userRole,
        _permissions = permissions;

  /// Merge two permission lists, deduplicating.
  static List<String> _merge(List<String> base, List<String> extra) {
    final Set<String> merged = {...base, ...extra};
    return merged.toList();
  }

  final List<String> _permissions;
  final String? role;

  /// super_admin is the top role: full access to every service, matching
  /// the backend's role_any middleware, which bypasses its role list
  /// entirely for super_admin rather than relying on a maintained list.
  bool get _isSuperAdmin =>
      role?.toLowerCase() == 'super_admin' || role?.toLowerCase() == 'superadmin';

  /// True only for super_admin — the one role that bypasses every gate
  /// across all services without needing explicit service bindings.
  bool get _isSuperAdminOrFullAccess => _isSuperAdmin;

  /// Check if user has a specific permission
  bool has(String permission) {
    return _isSuperAdminOrFullAccess || _permissions.contains(permission);
  }

  /// Check if user has all of the given permissions
  bool hasAll(List<String> permissions) {
    return _isSuperAdminOrFullAccess || permissions.every(_permissions.contains);
  }

  /// Check if user has any of the given permissions
  bool hasAny(List<String> permissions) {
    return _isSuperAdminOrFullAccess || permissions.any(_permissions.contains);
  }

  /// Get all permissions as a list
  List<String> get all => List.unmodifiable(_permissions);

  /// Check if user is an admin
  bool get isAdmin =>
      role?.toLowerCase() == 'admin' ||
      role?.toLowerCase() == 'administrator' ||
      role?.toLowerCase() == 'super_admin' ||
      role?.toLowerCase() == 'superadmin';

  /// Check if user is a manager
  bool get isManager => role?.toLowerCase() == 'manager';

  /// Check if user is an operator
  bool get isOperator => role?.toLowerCase() == 'operator';

  /// Check if user is a viewer
  bool get isViewer => role?.toLowerCase() == 'viewer';

  /// Check if permissions are empty
  bool get isEmpty => _permissions.isEmpty;

  /// Check if permissions are not empty
  bool get isNotEmpty => _permissions.isNotEmpty;

  @override
  String toString() {
    return 'UserPermissions(role: $role, permissions: $_permissions)';
  }

  @override
  bool operator ==(Object other) {
    if (identical(this, other)) return true;
    return other is UserPermissions &&
        other.role == role &&
        _listEquals(other._permissions, _permissions);
  }

  @override
  int get hashCode => role.hashCode ^ _permissions.hashCode;

  /// Helper method to get permissions for a role
  static List<String> _getPermissionsForRole(String userRole) {
    switch (userRole.toLowerCase()) {
      // super_admin has full access across all services — no restrictions.
      // The _isSuperAdmin bypass in has() makes this list irrelevant for
      // permission checks, but it is returned for completeness.
      case 'super_admin':
      case 'superadmin':
        return const [
          'view_drivers', 'manage_drivers', 'view_vehicles', 'manage_vehicles',
          'view_payments', 'manage_payments', 'view_debts', 'manage_debts',
          'view_analytics', 'view_reports', 'generate_reports', 'view_reminders',
          'manage_reminders', 'view_communications', 'manage_communications',
          'generate_receipts', 'manage_settings',
          'inv_view_products', 'inv_manage_products', 'inv_manage_stock',
          'inv_create_sales', 'inv_manage_sales', 'inv_cancel_sales', 'inv_return_sales', 'inv_view_reminders',
          'inv_view_purchasing', 'inv_view_credit', 'inv_view_cash',
          'inv_view_crates', 'inv_view_reports', 'inv_view_dashboard', 'inv_view_kind_details', 'inv_view_monthly_report', 'inv_view_expenses',
          'inv_manage_expenses', 'inv_manage_settings',
          'inv_salon_appointments', 'inv_salon_walkins', 'inv_salon_rebook', 'inv_salon_stylists', 'inv_salon_team', 'inv_salon_feedback', 'inv_salon_equipment', 'inv_salon_branch_stock', 'inv_salon_branch_sales', 'inv_salon_insights', 'inv_salon_money',
          'inv_salon_reports', 'inv_salon_profit', 'inv_salon_payroll', 'inv_salon_cashbook', 'inv_salon_export', 'inv_salon_schedule', 'inv_approve_expenses', 'inv_salon_devices', 'inv_salon_offices', 'inv_salon_attendance_log', 'inv_salon_attendance_policy',
          'view_tenants', 'view_properties', 'view_rent_payments', 'view_arrears',
          'view_rental_reports', 'view_sms_history', 'view_maintenance',
          'manage_maintenance', 'view_vendors', 'manage_vendors',
        ];

      // admin has full permissions within the service(s) assigned to them by a
      // super_admin, but service access is enforced via service bindings — not by
      // a bypass.  They see the same permission set as super_admin so every feature
      // inside their assigned service works; the service guard is what limits scope.
      case 'admin':
      case 'administrator':
        return const [
          'view_drivers', 'manage_drivers', 'view_vehicles', 'manage_vehicles',
          'view_payments', 'manage_payments', 'view_debts', 'manage_debts',
          'view_analytics', 'view_reports', 'generate_reports', 'view_reminders',
          'manage_reminders', 'view_communications', 'manage_communications',
          'generate_receipts', 'manage_settings',
          'inv_view_products', 'inv_manage_products', 'inv_manage_stock',
          'inv_create_sales', 'inv_manage_sales', 'inv_cancel_sales', 'inv_return_sales', 'inv_view_reminders',
          'inv_view_purchasing', 'inv_view_credit', 'inv_view_cash',
          'inv_view_crates', 'inv_view_reports', 'inv_view_dashboard', 'inv_view_kind_details', 'inv_view_monthly_report', 'inv_view_expenses',
          'inv_manage_expenses', 'inv_manage_settings',
          'inv_salon_appointments', 'inv_salon_walkins', 'inv_salon_rebook', 'inv_salon_stylists', 'inv_salon_team', 'inv_salon_feedback', 'inv_salon_equipment', 'inv_salon_branch_stock', 'inv_salon_branch_sales', 'inv_salon_insights', 'inv_salon_money',
          'inv_salon_reports', 'inv_salon_profit', 'inv_salon_payroll', 'inv_salon_cashbook', 'inv_salon_export', 'inv_salon_schedule', 'inv_approve_expenses', 'inv_salon_devices', 'inv_salon_offices', 'inv_salon_attendance_log', 'inv_salon_attendance_policy',
          'view_tenants', 'view_properties', 'view_rent_payments', 'view_arrears',
          'view_rental_reports', 'view_sms_history', 'view_maintenance',
          'manage_maintenance', 'view_vendors', 'manage_vendors',
        ];
      case 'manager':
        return const [
          'view_drivers',
          'view_vehicles',
          'view_payments',
          'manage_payments',
          'view_debts',
          'manage_debts',
          'view_analytics',
          'view_reports',
          'view_reminders',
          'view_communications',
          'generate_receipts',
          // Inventory — manager has full operational access
          'inv_view_products',
          'inv_manage_products',
          'inv_manage_stock',
          'inv_create_sales',
          'inv_manage_sales',
          'inv_cancel_sales',
          'inv_return_sales',
          'inv_view_reminders',
          'inv_view_purchasing',
          'inv_view_credit',
          'inv_view_cash',
          'inv_view_crates',
          'inv_view_reports', 'inv_view_dashboard', 'inv_view_kind_details', 'inv_view_monthly_report',
          'inv_view_expenses',
          'inv_manage_expenses',
          'inv_salon_appointments', 'inv_salon_walkins', 'inv_salon_rebook', 'inv_salon_stylists', 'inv_salon_team', 'inv_salon_feedback', 'inv_salon_equipment', 'inv_salon_branch_stock', 'inv_salon_branch_sales', 'inv_salon_insights', 'inv_salon_money',
          'inv_salon_reports', 'inv_salon_profit', 'inv_salon_payroll', 'inv_salon_cashbook', 'inv_salon_export', 'inv_salon_schedule', 'inv_approve_expenses',
          // Rental
          'view_tenants',
          'view_properties',
          'view_rent_payments',
          'view_arrears',
          'view_rental_reports',
          'view_sms_history',
        ];
      case 'sales_officer':
        // Point-of-sale focused: sell against stock that already exists,
        // check a customer's credit standing before selling on debt, run
        // their own cash till, and see crate deposits when relevant.
        // Deliberately NOT included (admin/manager only): catalog
        // management (categories, product edits, past orders), physical
        // stock control (stock in/out/transfer, batches, stock counts,
        // write-offs), broader sales management/returns, purchasing,
        // reports, and the depot's own operating-expense ledger.
        return const [
          'inv_view_products',
          // May add NEW products only (no edit/delete/pricing/categories).
          'inv_create_products',
          'inv_create_sales',
          'inv_view_reminders',
          'inv_view_credit',
          'inv_view_cash',
          'inv_view_crates',
          // Can flag damaged/expired/broken stock without full
          // stock-management rights; approving still needs inv_manage_stock.
          'inv_report_damage',
          'inv_salon_appointments', 'inv_salon_walkins', 'inv_salon_rebook', 'inv_salon_stylists', 'inv_salon_team', 'inv_salon_feedback',
        ];
      case 'operator':
        return const [
          'view_drivers',
          'view_vehicles',
          'view_payments',
          'view_debts',
          'generate_receipts',
          // Inventory
          'inv_view_products',
          'inv_manage_products',
          'inv_create_sales',
          'inv_view_reminders',
        ];
      // ---- The salon's roles (mirror User::$INV_ROLE_DEFAULTS on the server) ----
      // The owner (admin) runs everything. The accountant keeps the till and the books: sales, bookings, payments, returns,
      // the daily cash, clients' credit, expenses, reports and payroll. The people who do the work see only their own.
      case 'hair_stylist':
      case 'nail_technician':
      case 'lash_makeup_artist':
      case 'lash_artist':
      case 'makeup_artist':
      case 'spa_therapist':
        // Selling at the counter and seeing what clients said about oneself start switched off: the owner gives them on the access screen.
        return const ['inv_view_products', 'inv_view_reminders', 'inv_report_damage', 'inv_salon_appointments', 'inv_salon_walkins', 'inv_salon_rebook', 'inv_salon_stylists', 'inv_salon_team'];
      case 'accountant':
        return const [
          'inv_view_products', 'inv_create_products', 'inv_create_sales', 'inv_manage_sales', 'inv_view_credit', 'inv_view_cash',
          'inv_view_reports', 'inv_view_dashboard', 'inv_view_kind_details', 'inv_view_monthly_report', 'inv_view_expenses', 'inv_manage_expenses', 'inv_view_reminders',
          'inv_salon_appointments', 'inv_salon_team', 'inv_salon_insights', 'inv_salon_money',
        ];
      case 'viewer':
        return const [
          'view_drivers',
          'view_vehicles',
          'view_payments',
          'view_reports',
          // Inventory
          'inv_view_products',
        ];
      case 'customer':
        return const [
          // Inventory customer-facing
          'inv_view_products',
          'inv_view_reminders',
        ];
      default:
        return const [];
    }
  }

  /// Helper method to compare lists
  bool _listEquals<T>(List<T>? a, List<T>? b) {
    if (a == null) return b == null;
    if (b == null || a.length != b.length) return false;
    if (identical(a, b)) return true;
    for (int index = 0; index < a.length; index += 1) {
      if (a[index] != b[index]) return false;
    }
    return true;
  }
}

/// Extension on dynamic (Map / UserData) to resolve the effective permissions.
/// Always prefer calling this over constructing UserPermissions directly.
extension UserDataPermissions on dynamic {
  UserPermissions get permissions {
    if (this is Map) {
      final String role = (this['role'] as String?) ?? '';
      final dynamic resolved = this['effective_permissions'];
      if (resolved is List && !resolved.contains('__all__')) {
        return UserPermissions.fromEffective(userRole: role, permissions: List<String>.from(resolved.map((e) => e.toString())));
      }
      final dynamic raw = this['permissions'];
      List<String>? explicit;
      if (raw is List) {
        explicit = List<String>.from(raw.map((e) => e.toString()));
      }
      // fullAccess / super_admin are handled inside UserPermissions._isSuperAdmin
      // and the has() method, so just pass them through.
      return UserPermissions.fromUser(
        userRole: role,
        explicitGrants: explicit,
      );
    }
    return UserPermissions.fromRole('viewer');
  }
}

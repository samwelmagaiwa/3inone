import 'dart:typed_data';

import '../../../services/api_service.dart';
import '../models/kind_details.dart';
import '../models/late_in_out.dart';
import '../models/salon_models.dart';

/// The salon's calls to the server. The screens take one of these so a test can hand them a fake with canned
/// answers; the app uses the real one. A failed call throws the [ApiException] of the server's own words.
class SalonApi {
  SalonApi({final ApiService? api}) : _api = api ?? ApiService();

  final ApiService _api;

  static String _day(final DateTime d) =>
      '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

  Map<String, dynamic> _data(final Map<String, dynamic> res) => res['data'] is Map ? Map<String, dynamic>.from(res['data'] as Map) : <String, dynamic>{};

  /// How each stylist did between two days (this month when none are given).
  Future<StylistReport> stylists({final DateTime? from, final DateTime? to}) async {
    final List<String> q = <String>[if (from != null) 'from=${_day(from)}', if (to != null) 'to=${_day(to)}'];
    final Map<String, dynamic> res = await _api.get('/inventory/salon/stylists${q.isEmpty ? '' : '?${q.join('&')}'}');
    return StylistReport.fromJson(_data(res));
  }

  /// What each person is set to bring in for [month] (`2026-11`), and how they stand.
  Future<StylistTargets> stylistTargets(final String month) async =>
      StylistTargets.fromJson(_data(await _api.get('/inventory/salon/stylist-targets?month=$month')));

  /// Sets the targets of the people named for [month] (0 removes one); the others are left as they are.
  Future<StylistTargets> saveStylistTargets(final String month, final Map<String, double> targets) async => StylistTargets.fromJson(_data(await _api.put(
        '/inventory/salon/stylist-targets',
        <String, dynamic>{
          'month': month,
          'targets': <Map<String, dynamic>>[for (final MapEntry<String, double> e in targets.entries) <String, dynamic>{'staff_id': e.key, 'revenue_target': e.value}],
        },
      )));

  /// Every service behind one stylist's total for the period; [staffId] null = "nobody named".
  Future<StylistPage> stylistPage(final String? staffId, {final DateTime? from, final DateTime? to}) async {
    final List<String> q = <String>[if (from != null) 'from=${_day(from)}', if (to != null) 'to=${_day(to)}'];
    final Map<String, dynamic> res = await _api.get('/inventory/salon/stylists/${staffId ?? 'none'}/transactions${q.isEmpty ? '' : '?${q.join('&')}'}');
    return StylistPage.fromJson(_data(res));
  }

  /// What each service brought in for the period, with every time it was done and for which client.
  Future<ServiceReport> serviceSales({final DateTime? from, final DateTime? to}) async {
    final List<String> q = <String>[if (from != null) 'from=${_day(from)}', if (to != null) 'to=${_day(to)}'];
    final Map<String, dynamic> res = await _api.get('/inventory/salon/services${q.isEmpty ? '' : '?${q.join('&')}'}');
    return ServiceReport.fromJson(_data(res));
  }

  /// Everything about the salon's services or its goods between two days (the "All service details" / "All goods details" pages).
  Future<KindDetails> kindDetails({required final String kind, required final DateTime from, required final DateTime to}) async {
    final Map<String, dynamic> res = await _api.get('/inventory/salon/kind-details?kind=$kind&from=${_day(from)}&to=${_day(to)}');
    return KindDetails.fromJson(_data(res));
  }

  // ---------------------------------------------------------------- payment references

  /// Every payment that came with a reference number, oldest first (Money > References).
  Future<PaymentReferencePage> paymentReferences({final DateTime? from, final DateTime? to, final String? query, final String? channel, final int page = 1}) async {
    final List<String> q = <String>[
      if (from != null) 'from=${_day(from)}',
      if (to != null) 'to=${_day(to)}',
      if (query != null && query.trim().isNotEmpty) 'q=${Uri.encodeQueryComponent(query.trim())}',
      if (channel != null && channel.isNotEmpty) 'channel=$channel',
      if (page > 1) 'page=$page',
    ];
    final Map<String, dynamic> res = await _api.get('/inventory/payment-references${q.isEmpty ? '' : '?${q.join('&')}'}');

    return PaymentReferencePage.fromJson(res);
  }

  /// One sale in full: its items, totals and every payment with its reference.
  Future<Map<String, dynamic>> saleDetail(final int id) async => _data(await _api.get('/inventory/sales/$id'));

  // ---------------------------------------------------------------- expenses

  /// The salon's units (hair, nails, spa ...): every expense goes against one. [all] adds the switched-off ones (to name old records).
  Future<List<SalonDepartment>> departments({final bool all = true}) async {
    final Map<String, dynamic> res = await _api.get('/inventory/salon/departments${all ? '?all=1' : ''}');
    final dynamic rows = res['data'];
    return <SalonDepartment>[
      if (rows is List)
        for (final dynamic r in rows)
          if (r is Map) SalonDepartment.fromJson(Map<String, dynamic>.from(r)),
    ];
  }

  /// What each unit brought in, spent and earned between two days.
  Future<SalonDepartmentReport> departmentReport(final DateTime from, final DateTime to) async =>
      SalonDepartmentReport.fromJson(_data(await _api.get('/inventory/salon/departments/report?from=${_day(from)}&to=${_day(to)}')));

  Future<List<SalonExpense>> expenses(final DateTime from, final DateTime to) async {
    final Map<String, dynamic> res = await _api.get('/inventory/expenses?from=${_day(from)}&to=${_day(to)}');
    final dynamic rows = res['data'];
    return <SalonExpense>[
      if (rows is List)
        for (final dynamic r in rows)
          if (r is Map) SalonExpense.fromJson(Map<String, dynamic>.from(r)),
    ];
  }

  /// Record an expense ([id] null) or change one. What a stylist records waits for the owner's approval.
  Future<SalonExpense> saveExpense({
    final int? id,
    required final String category,
    required final String description,
    required final double amount,
    required final DateTime date,
    final String? supplier,
    final String? paymentMethod,
    final int? departmentId,
  }) async {
    final Map<String, dynamic> body = <String, dynamic>{
      'category': category,
      'description': description,
      'amount': amount,
      'expense_date': _day(date),
      'supplier': supplier ?? '',
      if (paymentMethod != null) 'payment_method': paymentMethod,
      if (departmentId != null) 'department_id': departmentId,
    };
    final Map<String, dynamic> res = id == null ? await _api.post('/inventory/expenses', body) : await _api.put('/inventory/expenses/$id', body);
    return SalonExpense.fromJson(_data(res));
  }

  Future<SalonExpense> decideExpense(final int id, {required final bool approve}) async => SalonExpense.fromJson(
      _data(await _api.post('/inventory/expenses/$id/approval', <String, dynamic>{'decision': approve ? 'approve' : 'reject'})));

  /// A photo of the receipt.
  Future<SalonExpense> attachReceipt(final int id, final Uint8List bytes, final String filename) async =>
      SalonExpense.fromJson(_data(await _api.uploadFile('/inventory/expenses/$id/receipt', 'photo', bytes, filename)));

  // ---------------------------------------------------------------- the dashboard

  /// The overview; with [from]..[to] (`2026-12-01`) the money received, the best services and stylists and `selected` follow that period.
  Future<SalonOverview> overview({final String? from, final String? to}) async =>
      SalonOverview.fromJson(_data(await _api.get('/inventory/salon/overview${from != null && to != null ? '?from=$from&to=$to' : ''}')));

  // ---------------------------------------------------------------- profit and loss

  Future<ProfitLoss> profitLoss(final DateTime from, final DateTime to) async =>
      ProfitLoss.fromJson(_data(await _api.get('/inventory/salon/profit-loss?from=${_day(from)}&to=${_day(to)}')));

  // ---------------------------------------------------------------- payroll

  Future<PayrollReport> payroll(final String month) async => PayrollReport.fromJson(_data(await _api.get('/inventory/salon/payroll?month=$month')));

  Future<List<Payout>> payouts(final String month) async {
    final Map<String, dynamic> res = await _api.get('/inventory/salon/payouts?month=$month');
    final dynamic rows = res['data'];
    return <Payout>[
      if (rows is List)
        for (final dynamic r in rows)
          if (r is Map) Payout.fromJson(Map<String, dynamic>.from(r)),
    ];
  }

  /// Record a salary, commission or advance paid to someone. [kind]: salary, commission or advance.
  Future<void> savePayout({
    required final String staffId,
    required final String kind,
    required final double amount,
    required final DateTime paidOn,
    required final String method,
    final String? periodMonth,
    final String? note,
  }) async {
    await _api.post('/inventory/salon/payouts', <String, dynamic>{
      'staff_id': staffId,
      'kind': kind,
      'amount': amount,
      'paid_on': _day(paidOn),
      if (periodMonth != null) 'period_month': periodMonth,
      'method': method,
      if (note != null && note.trim().isNotEmpty) 'note': note.trim(),
    });
  }

  Future<void> deletePayout(final int id) async {
    await _api.delete('/inventory/salon/payouts/$id');
  }

  // ---------------------------------------------------------------- Late in/out (never the business's money)

  Future<LateReport> late({required final DateTime from, required final DateTime to}) async =>
      LateReport.fromJson(_data(await _api.get('/inventory/salon/late?from=${_day(from)}&to=${_day(to)}')));

  Future<LateStaffPage> lateStaff(final String staffId, {required final DateTime from, required final DateTime to}) async =>
      LateStaffPage.fromJson(_data(await _api.get('/inventory/salon/late/staff/$staffId?from=${_day(from)}&to=${_day(to)}')));

  /// Pays a staff member out of what their Late in/out services brought in (never more than their balance; not cash needs a reference).
  Future<void> payLate({required final String staffId, required final double amount, required final DateTime paidOn, required final String method, final String? reference, final String? note}) async {
    await _api.post('/inventory/salon/late/payments', <String, dynamic>{
      'staff_id': staffId,
      'amount': amount,
      'paid_on': _day(paidOn),
      'method': method,
      if (method != 'cash' && reference != null && reference.trim().isNotEmpty) 'reference': reference.trim(),
      if (note != null && note.trim().isNotEmpty) 'note': note.trim(),
    });
  }

  Future<void> deleteLatePayment(final int id) async {
    await _api.delete('/inventory/salon/late/payments/$id');
  }

  Future<void> cancelLateEntry(final int id, final String reason) async {
    await _api.post('/inventory/salon/late/entries/$id/cancel', <String, dynamic>{'reason': reason});
  }

  Future<List<StaffProfile>> staffProfiles() async {
    final Map<String, dynamic> res = await _api.get('/inventory/salon/staff-profiles');
    final dynamic rows = res['data'];
    return <StaffProfile>[
      if (rows is List)
        for (final dynamic r in rows)
          if (r is Map) StaffProfile.fromJson(Map<String, dynamic>.from(r)),
    ];
  }

  Future<void> saveStaffProfile(
    final String staffId, {
    final String? specialization,
    final double? monthlySalary,
    final double? commissionPercent,
    final bool clearCommission = false,
    final List<int>? workDays,
    final String? shiftStart,
    final String? shiftEnd,
    final bool clearHours = false,
  }) async {
    await _api.put('/inventory/salon/staff-profiles/$staffId', <String, dynamic>{
      if (specialization != null) 'specialization': specialization,
      if (monthlySalary != null) 'monthly_salary': monthlySalary,
      if (commissionPercent != null || clearCommission) 'commission_percent': commissionPercent,
      if (workDays != null) 'work_days': workDays,
      if (shiftStart != null || clearHours) 'shift_start': shiftStart,
      if (shiftEnd != null || clearHours) 'shift_end': shiftEnd,
    });
  }

  // ---------------------------------------------------------------- people at work

  Future<AttendanceNow> attendanceToday() async => AttendanceNow.fromJson(_data(await _api.get('/inventory/salon/attendance/today')));

  /// Start work ([staffId] null = me; the owner and managers may clock someone else in).
  Future<void> clockIn({final String? staffId}) async {
    await _api.post('/inventory/salon/attendance/clock-in', <String, dynamic>{if (staffId != null) 'staff_id': staffId});
  }

  Future<void> clockOut({final String? staffId}) async {
    await _api.post('/inventory/salon/attendance/clock-out', <String, dynamic>{if (staffId != null) 'staff_id': staffId});
  }

  // ---------------------------------------------------------------- attendance from one's own approved device

  /// My device (null until I ask), its status, whether device checks are on, and the offices I may start work at.
  Future<Map<String, dynamic>> myDevice() async => _data(await _api.get('/inventory/salon/attendance/device'));

  /// Ask for this phone to be registered (an administrator approves it).
  Future<Map<String, dynamic>> enrollDevice({
    required final String uuid,
    required final String publicKey,
    final String? platform,
    final String? name,
    final String? manufacturer,
    final String? model,
    final String? osName,
    final String? osVersion,
    final String? appVersion,
  }) async =>
      _data(await _api.post('/inventory/salon/attendance/device/enroll', <String, dynamic>{
        'device_uuid': uuid,
        'public_key': publicKey,
        // The person has agreed (the app asks before this is called): the server refuses a registration without it.
        'consent': true,
        if (platform != null) 'platform': platform,
        if (name != null) 'name': name,
        if (manufacturer != null) 'manufacturer': manufacturer,
        if (model != null) 'model': model,
        if (osName != null) 'os_name': osName,
        if (osVersion != null) 'os_version': osVersion,
        if (appVersion != null) 'app_version': appVersion,
      }));

  /// A short-lived, single-use challenge to sign: {challenge_id, payload, ...}. [purpose] is 'in' or 'out'.
  Future<Map<String, dynamic>> attendanceChallenge({required final String deviceUuid, required final String purpose, final int? officeId, final String? deviceName}) async =>
      _data(await _api.post('/inventory/salon/attendance/challenge', <String, dynamic>{
        'device_uuid': deviceUuid,
        'purpose': purpose,
        if (officeId != null) 'office_id': officeId,
        // kept in the log next to the registered phone, so a different phone can be told apart
        if (deviceName != null && deviceName.isNotEmpty) 'device_name': deviceName,
      }));

  /// The signed challenge (and where the phone is): starts or finishes work when the server's checks all pass.
  Future<Map<String, dynamic>> attendanceVerify({
    required final int challengeId,
    required final String signature,
    final double? latitude,
    final double? longitude,
    final double? accuracy,
    final DateTime? locationAt,
    final bool mocked = false,
  }) async =>
      _data(await _api.post('/inventory/salon/attendance/verify', <String, dynamic>{
        if (mocked) 'mocked': true,
        'challenge_id': challengeId,
        'signature': signature,
        if (latitude != null && longitude != null) ...<String, dynamic>{'latitude': latitude, 'longitude': longitude},
        if (accuracy != null) 'accuracy': accuracy,
        if (locationAt != null) 'location_at': locationAt.toUtc().toIso8601String(),
      }));

  Future<List<Map<String, dynamic>>> attendanceDevices() => _list('/inventory/salon/attendance/admin/devices');

  /// [decision]: approve, reject, block or reset.
  Future<void> decideDevice(final int id, final String decision, {final String? note}) async {
    await _api.post('/inventory/salon/attendance/admin/devices/$id/decision', <String, dynamic>{'decision': decision, if (note != null && note.isNotEmpty) 'note': note});
  }

  Future<List<Map<String, dynamic>>> attendanceChecks({final String? outcome}) =>
      _list('/inventory/salon/attendance/admin/checks${outcome == null ? '' : '?outcome=$outcome'}');

  /// Mark a "not the logged-in device" case as seen (the person's whole open spell).
  Future<void> acknowledgeCheck(final int id) async {
    await _api.post('/inventory/salon/attendance/admin/checks/$id/acknowledge', <String, dynamic>{});
  }

  Future<List<Map<String, dynamic>>> attendanceOffices() => _list('/inventory/salon/attendance/admin/offices');

  Future<void> saveAttendanceOffice({
    final int? id,
    final int? branchId,
    required final String name,
    final String? address,
    final double? latitude,
    final double? longitude,
    final double? accuracy,
    final int radiusM = 150,
    final bool geofenceRequired = false,
    final bool active = true,
  }) async {
    final Map<String, dynamic> body = <String, dynamic>{
      if (branchId != null) 'branch_id': branchId else 'name': name,
      'address': address,
      'latitude': latitude,
      'longitude': longitude,
      if (accuracy != null) 'accuracy': accuracy,
      'radius_m': radiusM,
      'geofence_required': geofenceRequired,
      'active': active,
    };
    if (id == null) {
      await _api.post('/inventory/salon/attendance/admin/offices', body);
    } else {
      await _api.put('/inventory/salon/attendance/admin/offices/$id', body);
    }
  }

  Future<void> setOfficeStaff(final int officeId, final List<String> userIds) async {
    await _api.put('/inventory/salon/attendance/admin/offices/$officeId/staff', <String, dynamic>{'user_ids': userIds});
  }

  /// Capture the place ONE person is measured from (from the administrator's phone); it wins over the office's.
  Future<void> setPersonPlace(final int officeId, final String userId, {required final double latitude, required final double longitude, final double? accuracy, final int? radiusM}) async {
    await _api.put('/inventory/salon/attendance/admin/offices/$officeId/staff/$userId/place', <String, dynamic>{
      'latitude': latitude,
      'longitude': longitude,
      if (accuracy != null) 'accuracy': accuracy,
      if (radiusM != null) 'radius_m': radiusM,
    });
  }

  Future<void> clearPersonPlace(final int officeId, final String userId) async {
    await _api.delete('/inventory/salon/attendance/admin/offices/$officeId/staff/$userId/place');
  }

  Future<Map<String, dynamic>> attendancePolicy() async => _data(await _api.get('/inventory/salon/attendance/admin/policy'));

  Future<void> saveAttendancePolicy({required final bool enabled, final String? timezone}) async {
    await _api.put('/inventory/salon/attendance/admin/policy', <String, dynamic>{'enabled': enabled, if (timezone != null) 'timezone': timezone});
  }

  Future<List<AttendancePerson>> attendance(final String month) async {
    final Map<String, dynamic> res = await _api.get('/inventory/salon/attendance?month=$month');
    final Map<String, dynamic> data = _data(res);
    final dynamic rows = data['staff'];
    return <AttendancePerson>[
      if (rows is List)
        for (final dynamic r in rows)
          if (r is Map) AttendancePerson.fromJson(Map<String, dynamic>.from(r)),
    ];
  }

  Future<List<DayOff>> daysOff(final String month) async {
    final Map<String, dynamic> res = await _api.get('/inventory/salon/days-off?month=$month');
    final dynamic rows = res['data'];
    return <DayOff>[
      if (rows is List)
        for (final dynamic r in rows)
          if (r is Map) DayOff.fromJson(Map<String, dynamic>.from(r)),
    ];
  }

  /// The client's own private link (their page: visits, points, packages, what they owe). With [send] it is texted to them too.
  Future<({String url, bool sent})> clientLink(final int customerId, {final bool send = false}) async {
    final Map<String, dynamic> data = _data(await _api.post('/inventory/salon/clients/$customerId/link', <String, dynamic>{if (send) 'send': true}));

    return (url: '${data['url'] ?? ''}', sent: data['sent'] == true);
  }

  /// The days off asked for: my own, or everyone's when I may decide them. [canDecide] says which.
  Future<(bool, List<DayOffRequest>)> dayOffRequests() async {
    final Map<String, dynamic> data = _data(await _api.get('/inventory/salon/days-off/requests'));
    final dynamic rows = data['requests'];

    return (
      data['can_decide'] == true,
      <DayOffRequest>[
        if (rows is List)
          for (final dynamic r in rows)
            if (r is Map) DayOffRequest.fromJson(Map<String, dynamic>.from(r)),
      ],
    );
  }

  Future<void> requestDayOff(final DateTime day, {final String? reason}) async {
    await _api.post('/inventory/salon/days-off/requests', <String, dynamic>{'off_on': _day(day), if (reason != null && reason.trim().isNotEmpty) 'reason': reason.trim()});
  }

  Future<void> decideDayOffRequest(final int id, {required final bool approve}) async {
    await _api.post('/inventory/salon/days-off/requests/$id/decision', <String, dynamic>{'decision': approve ? 'approve' : 'reject'});
  }

  Future<void> addDayOff(final String staffId, final DateTime day, {final String? reason}) async {
    await _api.post('/inventory/salon/days-off', <String, dynamic>{'staff_id': staffId, 'off_on': _day(day), if (reason != null && reason.trim().isNotEmpty) 'reason': reason.trim()});
  }

  Future<void> deleteDayOff(final int id) async {
    await _api.delete('/inventory/salon/days-off/$id');
  }

  /// My open shift, with what I have taken so far; null when none is open.
  Future<SalonShift?> currentShift() async {
    final Map<String, dynamic> res = await _api.get('/inventory/salon/shifts/current');
    return res['data'] is Map ? SalonShift.fromJson(Map<String, dynamic>.from(res['data'] as Map)) : null;
  }

  Future<SalonShift> openShift(final double openingFloat) async =>
      SalonShift.fromJson(_data(await _api.post('/inventory/salon/shifts/open', <String, dynamic>{'opening_float': openingFloat})));

  /// Count the cash and hand it over; the answer says what the till should have held and the difference.
  Future<SalonShift> closeShift(final int id, {required final double countedCash, final String? handedToId, final String? note}) async =>
      SalonShift.fromJson(_data(await _api.post('/inventory/salon/shifts/$id/close', <String, dynamic>{
        'counted_cash': countedCash,
        if (handedToId != null) 'handed_to_id': handedToId,
        if (note != null && note.trim().isNotEmpty) 'note': note.trim(),
      })));

  Future<ShiftsReport> shifts(final String month) async => ShiftsReport.fromJson(_data(await _api.get('/inventory/salon/shifts?month=$month')));

  /// The "come back" settings and who is due now.
  Future<RebookOverview> rebookOverview() async => RebookOverview.fromJson(_data(await _api.get('/inventory/salon/rebook/due')));

  Future<RebookSettings> saveRebookSettings({final bool? enabled, final int? weeks}) async {
    final Map<String, dynamic> res = await _api.put('/inventory/salon/settings', <String, dynamic>{
      if (enabled != null) 'rebook_enabled': enabled,
      if (weeks != null) 'rebook_weeks': weeks,
    });
    return RebookSettings.fromJson(_data(res));
  }

  /// The settings as they are now ("come back" reminders and appointment reminders).
  Future<RebookSettings> salonSettings() async => RebookSettings.fromJson(_data(await _api.get('/inventory/salon/settings')));

  Future<RebookSettings> saveDailySummary(final bool on) async =>
      RebookSettings.fromJson(_data(await _api.put('/inventory/salon/settings', <String, dynamic>{'daily_summary': on})));

  Future<RebookSettings> saveAppointmentReminders(final bool on) async =>
      RebookSettings.fromJson(_data(await _api.put('/inventory/salon/settings', <String, dynamic>{'appointment_reminders': on})));

  static String _stamp(final DateTime d) => '${_day(d)} ${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';

  /// The appointments of one day, earliest first.
  Future<List<SalonAppointment>> appointments(final DateTime day) async {
    final Map<String, dynamic> res = await _api.get('/inventory/salon/appointments?date=${_day(day)}');
    final dynamic rows = res['data'];
    return <SalonAppointment>[
      if (rows is List)
        for (final dynamic r in rows)
          if (r is Map) SalonAppointment.fromJson(Map<String, dynamic>.from(r)),
    ];
  }

  /// Book a new appointment ([id] null) or change one. The server refuses a stylist already booked then, unless
  /// [force] says to book anyway.
  Future<SalonAppointment> saveAppointment({
    final int? id,
    final int? customerId,
    required final String clientName,
    final String? clientPhone,
    final String? staffId,
    required final DateTime startsAt,
    required final List<AppointmentService> services,
    final String? notes,
    final double? depositAmount,
    final String? depositMethod,
    final bool force = false,
  }) async {
    final Map<String, dynamic> body = <String, dynamic>{
      if (depositAmount != null) 'deposit_amount': depositAmount,
      if (depositAmount != null && depositAmount > 0 && depositMethod != null) 'deposit_method': depositMethod,
      if (customerId != null) 'customer_id': customerId,
      'client_name': clientName,
      'client_phone': clientPhone ?? '',
      'staff_id': staffId,
      'starts_at': _stamp(startsAt),
      'services': <Map<String, dynamic>>[
        for (final AppointmentService s in services)
          <String, dynamic>{'product_id': s.productId, 'price': s.price, if (s.label != null) 'label': s.label},
      ],
      'notes': notes ?? '',
      if (force) 'force': true,
    };
    final Map<String, dynamic> res = id == null ? await _api.post('/inventory/salon/appointments', body) : await _api.put('/inventory/salon/appointments/$id', body);
    return SalonAppointment.fromJson(_data(res));
  }

  /// confirmed, in_progress, done, cancelled or no_show.
  Future<SalonAppointment> setAppointmentStatus(final int id, final String status) async =>
      SalonAppointment.fromJson(_data(await _api.post('/inventory/salon/appointments/$id/status', <String, dynamic>{'status': status})));

  Future<ClientHistory> clientHistory(final int customerId) async =>
      ClientHistory.fromJson(_data(await _api.get('/inventory/salon/clients/$customerId/history')));

  /// Notes about a client and whether they may be texted. Only what is given is changed.
  Future<void> saveClient(final int customerId, {final String? notes, final bool? smsOptOut, final String? birthday, final Map<String, String>? preferences}) async {
    await _api.put('/inventory/salon/clients/$customerId', <String, dynamic>{
      if (notes != null) 'notes': notes,
      if (smsOptOut != null) 'sms_opt_out': smsOptOut,
      if (birthday != null) 'birthday': birthday.isEmpty ? null : birthday,
      if (preferences != null) 'preferences': preferences,
    });
  }

  Future<List<Map<String, dynamic>>> clientPackages(final int customerId) => _list('/inventory/salon/clients/$customerId/packages');

  Future<List<Map<String, dynamic>>> clientPhotos(final int customerId) => _list('/inventory/salon/clients/$customerId/photos');

  /// Keep a photo of a style; the client has agreed (the server insists on it).
  Future<void> uploadClientPhoto(final int customerId, final Uint8List bytes, final String filename, {final String? caption}) async {
    await _api.uploadFile('/inventory/salon/clients/$customerId/photos', 'photo', bytes, filename,
        fields: <String, String>{'consent': '1', if (caption != null && caption.isNotEmpty) 'caption': caption});
  }

  Future<void> deleteClientPhoto(final int photoId) async {
    await _api.delete('/inventory/salon/photos/$photoId');
  }

  // ---------------------------------------------------------------- branches

  Future<List<SalonBranchInfo>> branches() async {
    final Map<String, dynamic> res = await _api.get('/inventory/salon/branches');
    final dynamic rows = res['data'];
    return <SalonBranchInfo>[
      if (rows is List)
        for (final dynamic r in rows)
          if (r is Map) SalonBranchInfo.fromJson(Map<String, dynamic>.from(r)),
    ];
  }

  Future<void> saveBranch({final int? id, required final String name, final String? address, final String? phone, final bool? active, final String? region, final String? district, final String? ward, final String? street}) async {
    final Map<String, dynamic> body = <String, dynamic>{
      'name': name,
      if (address != null) 'address': address,
      if (phone != null) 'phone': phone,
      if (active != null) 'active': active,
      if (region != null) 'region': region,
      if (district != null) 'district': district,
      if (ward != null) 'ward': ward,
      if (street != null) 'street': street,
    };
    if (id == null) {
      await _api.post('/inventory/salon/branches', body);
    } else {
      await _api.put('/inventory/salon/branches/$id', body);
    }
  }

  Future<void> deleteBranch(final int id) async {
    await _api.delete("/inventory/salon/branches/$id");
  }

  // ---------------------------------------------------------------- equipment

  /// {equipment: [...], totals: {...}} as the server sends it.
  Future<Map<String, dynamic>> equipment() async => _data(await _api.get('/inventory/salon/equipment'));

  Future<void> saveEquipment(final Map<String, dynamic> body, {final int? id}) async {
    if (id == null) {
      await _api.post('/inventory/salon/equipment', body);
    } else {
      await _api.put('/inventory/salon/equipment/$id', body);
    }
  }

  Future<void> deleteEquipment(final int id) async {
    await _api.delete('/inventory/salon/equipment/$id');
  }

  Future<List<Map<String, dynamic>>> equipmentLogs(final int id) async {
    final dynamic rows = (await _api.get('/inventory/salon/equipment/$id/logs'))['data'];
    return <Map<String, dynamic>>[
      if (rows is List)
        for (final dynamic r in rows)
          if (r is Map) Map<String, dynamic>.from(r),
    ];
  }

  Future<void> addEquipmentLog(final int id, final Map<String, dynamic> body) async {
    await _api.post('/inventory/salon/equipment/$id/logs', body);
  }

  // ---------------------------------------------------------------- feedback

  /// {summary: {...}, feedback: [...]}; [status] 'new' / 'resolved' narrows it.
  Future<Map<String, dynamic>> feedback({final String? status}) async =>
      _data(await _api.get('/inventory/salon/feedback${status == null ? '' : '?status=$status'}'));

  Future<void> resolveFeedback(final int id, {final String? note}) async {
    await _api.post('/inventory/salon/feedback/$id/resolve', <String, dynamic>{if (note != null && note.isNotEmpty) 'note': note});
  }

  // ---------------------------------------------------------------- settings, loyalty, offers, exports

  Future<Map<String, dynamic>> salonSettingsMap() async => _data(await _api.get('/inventory/salon/settings'));

  Future<Map<String, dynamic>> saveSalonSettingsMap(final Map<String, dynamic> body) async => _data(await _api.put('/inventory/salon/settings', body));

  Future<Map<String, dynamic>> loyaltySettings() async => _data(await _api.get('/inventory/salon/loyalty/settings'));

  Future<Map<String, dynamic>> saveLoyaltySettings(final Map<String, dynamic> body) async => _data(await _api.put('/inventory/salon/loyalty/settings', body));

  Future<List<Map<String, dynamic>>> vouchers() => _list('/inventory/salon/vouchers');

  Future<void> saveVoucher(final Map<String, dynamic> body, {final int? id}) async {
    if (id == null) {
      await _api.post('/inventory/salon/vouchers', body);
    } else {
      await _api.put('/inventory/salon/vouchers/$id', body);
    }
  }

  Future<void> deleteVoucher(final int id) async {
    await _api.delete('/inventory/salon/vouchers/$id');
  }

  /// {segments: [{segment, members, reachable}], campaigns: [...], max_per_message}.
  Future<Map<String, dynamic>> campaigns() async => _data(await _api.get('/inventory/salon/campaigns'));

  Future<void> sendCampaign({required final String segment, required final String message, final String? name}) async {
    await _api.post('/inventory/salon/campaigns', <String, dynamic>{'segment': segment, 'message': message, if (name != null && name.isNotEmpty) 'name': name});
  }

  /// A report as a file: [type] sales / expenses / payroll / stylists / profit-loss / tax, [format] csv / pdf.
  Future<Uint8List> exportReport(final String type, {required final String format, required final bool sw, required final DateTime from, required final DateTime to}) =>
      _api.getFileBytes('/inventory/salon/export/$type?format=$format&lang=${sw ? 'sw' : 'en'}&from=${_day(from)}&to=${_day(to)}&month=${_day(to).substring(0, 7)}');

  Future<List<Map<String, dynamic>>> _list(final String path) async {
    final dynamic rows = (await _api.get(path))['data'];
    return <Map<String, dynamic>>[
      if (rows is List)
        for (final dynamic r in rows)
          if (r is Map) Map<String, dynamic>.from(r),
    ];
  }

  /// What a voucher would take off a sale of [subtotal]; throws the server's words when it cannot be used.
  Future<double> voucherDiscount(final String code, final double subtotal) async {
    final Map<String, dynamic> d = _data(await _api.get('/inventory/salon/vouchers/check?code=${Uri.encodeQueryComponent(code)}&subtotal=${subtotal.toStringAsFixed(2)}'));
    final dynamic v = d['discount'];

    return v is num ? v.toDouble() : double.tryParse('$v') ?? 0;
  }

  /// {on, balance, worth, per, value, ledger} for one client's points.
  Future<Map<String, dynamic>> clientLoyalty(final int customerId) async => _data(await _api.get('/inventory/salon/clients/$customerId/loyalty'));

  /// Give or take points by hand (owner and managers), with a reason.
  Future<void> adjustLoyalty(final int customerId, {required final int points, required final String note}) async {
    await _api.post('/inventory/salon/clients/$customerId/loyalty/adjust', <String, dynamic>{'points': points, 'note': note});
  }

  // ---------------------------------------------------------------- the owner's books, queue, setup

  /// {places: {cash|mobile|bank: {opening, in, out, closing, days}}, total, moves}.
  Future<Map<String, dynamic>> cashbook(final DateTime from, final DateTime to) async => _data(await _api.get('/inventory/salon/cashbook?from=${_day(from)}&to=${_day(to)}'));

  /// [kind] opening / owner_deposit / owner_withdrawal; [method] cash / mobile / bank.
  Future<void> addCashMove({required final String kind, required final String method, required final double amount, final String? note}) async {
    await _api.post('/inventory/salon/cashbook/moves', <String, dynamic>{'kind': kind, 'method': method, 'amount': amount, if (note != null && note.isNotEmpty) 'note': note});
  }

  Future<void> deleteCashMove(final int id) async {
    await _api.delete('/inventory/salon/cashbook/moves/$id');
  }

  /// Count what is really held; answers {expected, difference}.
  Future<Map<String, dynamic>> countCash({required final String method, required final double counted, final String? note}) async =>
      _data(await _api.post('/inventory/salon/cashbook/counts', <String, dynamic>{'method': method, 'counted': counted, if (note != null && note.isNotEmpty) 'note': note}));

  Future<Map<String, dynamic>> analytics({final int months = 6}) async => _data(await _api.get('/inventory/salon/analytics?months=$months'));

  /// {queue: [...], waiting, serving, done, left}.
  Future<Map<String, dynamic>> queue() async => _data(await _api.get('/inventory/salon/queue'));

  Future<void> addToQueue({required final String name, final String? phone, final int? productId, final String? staffId, final String? note}) async {
    await _api.post('/inventory/salon/queue', <String, dynamic>{
      'name': name,
      if (phone != null && phone.isNotEmpty) 'phone': phone,
      if (productId != null) 'product_id': productId,
      if (staffId != null) 'staff_id': staffId,
      if (note != null && note.isNotEmpty) 'note': note,
    });
  }

  Future<void> setQueueStatus(final int id, final String status) async {
    await _api.post('/inventory/salon/queue/$id/status', <String, dynamic>{'status': status});
  }

  /// The goods a service usually uses, for the till to start from (anyone who sells may ask).
  Future<List<Map<String, dynamic>>> usualGoods(final int serviceId) => _list('/inventory/salon/services/$serviceId/usual-goods');

  Future<List<Map<String, dynamic>>> serviceMaterials(final int serviceId) => _list('/inventory/salon/services/$serviceId/materials');

  Future<void> saveServiceMaterials(final int serviceId, final List<Map<String, dynamic>> items) async {
    await _api.put('/inventory/salon/services/$serviceId/materials', <String, dynamic>{'items': items});
  }

  /// Add the standard salon categories that are not there yet; answers {added: [...], already}.
  Future<Map<String, dynamic>> addCategoryPresets() async => _data(await _api.post('/inventory/salon/category-presets', <String, dynamic>{}));

  // ---------------------------------------------------------------- goods by branch

  /// {branches: [...], products: [{id, name, total, unallocated, over_allocated, branches: [...]}]}.
  Future<Map<String, dynamic>> branchStock() async => _data(await _api.get('/inventory/salon/branch-stock'));

  /// Move goods; a null place is the main store.
  Future<void> transferBranchStock({required final int productId, final int? fromBranchId, final int? toBranchId, required final int quantity}) async {
    await _api.post('/inventory/salon/branch-stock/transfer', <String, dynamic>{
      'product_id': productId,
      'from_branch_id': fromBranchId,
      'to_branch_id': toBranchId,
      'quantity': quantity,
    });
  }

  /// Say when a branch is told a product is running low ([minQuantity] null = no alert).
  Future<void> setBranchLevel({required final int productId, required final int branchId, final int? minQuantity}) async {
    await _api.put('/inventory/salon/branch-stock/level', <String, dynamic>{'product_id': productId, 'branch_id': branchId, 'min_quantity': minQuantity});
  }

  /// Goods moved between the main store and branches, newest first.
  Future<List<Map<String, dynamic>>> branchTransfers({final int? productId, final int? branchId}) =>
      _list('/inventory/salon/branch-stock/transfers?limit=100${productId == null ? '' : '&product_id=$productId'}${branchId == null ? '' : '&branch_id=$branchId'}');

  /// All the salon's reports for a period (takings by service, stylist, payment and branch, the diary, clients, debts, stock).
  Future<Map<String, dynamic>> salonReports(final DateTime from, final DateTime to) async => _data(await _api.get('/inventory/salon/reports?from=${_day(from)}&to=${_day(to)}'));

  /// What one sale's services and goods each earned (empty when the server has none: a shop's sale, or no right to see it).
  Future<Map<String, dynamic>> saleBreakdown(final int saleId) async {
    final Map<String, dynamic> d = _data(await _api.get('/inventory/sales/$saleId'));

    return d['salon_breakdown'] is Map ? Map<String, dynamic>.from(d['salon_breakdown'] as Map) : <String, dynamic>{};
  }
}

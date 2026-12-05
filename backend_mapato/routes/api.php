<?php

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use App\Http\Controllers\API\AuthController;
use App\Http\Controllers\API\RegistrationController;
use App\Http\Controllers\API\BusinessController;
use App\Http\Controllers\API\BusinessSubscriptionController;
use App\Http\Controllers\API\SmsSenderController;
use App\Http\Controllers\API\PlanPriceController;
use App\Http\Controllers\API\LocationController;
use App\Http\Controllers\API\Transport\AdminController;
use App\Http\Controllers\API\Transport\AdminReportController;
use App\Http\Controllers\API\Transport\DriverViewController;
use App\Http\Controllers\API\Transport\DeviceController;
use App\Http\Controllers\API\Transport\DriverController;
use App\Http\Controllers\API\Transport\PaymentController;
use App\Http\Controllers\API\Transport\TransactionController;
use App\Http\Controllers\API\Transport\ReceiptController;
use App\Http\Controllers\API\Transport\ReportController;
use App\Http\Controllers\API\Transport\TestController;
use App\Http\Controllers\API\Transport\TestReportController;
use App\Http\Controllers\API\Transport\PaymentReceiptController;
use App\Http\Controllers\API\Transport\CommunicationController;
use App\Http\Controllers\API\Transport\DriverAgreementController;
use App\Http\Controllers\API\Transport\DashboardController;
use App\Http\Controllers\API\Inventory\ProductController as InventoryProductController;
use App\Http\Controllers\API\Inventory\CategoryController as InventoryCategoryController;
use App\Http\Controllers\API\Inventory\BrandController as InventoryBrandController;
use App\Http\Controllers\API\Inventory\ProductUnitController as InventoryProductUnitController;
use App\Http\Controllers\API\Inventory\BatchController as InventoryBatchController;
use App\Http\Controllers\API\Inventory\StockCountController as InventoryStockCountController;
use App\Http\Controllers\API\Inventory\WriteOffController as InventoryWriteOffController;
use App\Http\Controllers\API\Inventory\PurchasingController as InventoryPurchasingController;
use App\Http\Controllers\API\Inventory\CreditController as InventoryCreditController;
use App\Http\Controllers\API\Inventory\CashController as InventoryCashController;
use App\Http\Controllers\API\Inventory\CrateController as InventoryCrateController;
use App\Http\Controllers\API\Inventory\PosController as InventoryPosController;
use App\Http\Controllers\API\Inventory\DispatchController as InventoryDispatchController;
use App\Http\Controllers\API\Inventory\NotificationController as InventoryNotificationController;
use App\Http\Controllers\API\Inventory\BarcodeController as InventoryBarcodeController;
use App\Http\Controllers\API\Inventory\ReportController as InventoryReportController;
use App\Http\Controllers\API\Inventory\AlertController as InventoryAlertController;
use App\Http\Controllers\API\Inventory\CustomerController as InventoryCustomerController;
use App\Http\Controllers\API\Inventory\AppointmentController;
use App\Http\Controllers\API\Inventory\SalonBooksController;
use App\Http\Controllers\API\Inventory\SalonBranchController;
use App\Http\Controllers\API\Inventory\SalonBranchStockController;
use App\Http\Controllers\API\Inventory\SalonQueueController;
use App\Http\Controllers\API\Inventory\SalonReportsController;
use App\Http\Controllers\API\Inventory\SalonSetupController;
use App\Http\Controllers\API\Inventory\SalonClientController;
use App\Http\Controllers\API\Inventory\BusinessMoneyController;
use App\Http\Controllers\API\Inventory\SalonController;
use App\Http\Controllers\API\Inventory\SalonEquipmentController;
use App\Http\Controllers\API\Inventory\SalonExportController;
use App\Http\Controllers\API\Inventory\SalonFeedbackController;
use App\Http\Controllers\API\Inventory\SalonPublicBookingController;
use App\Http\Controllers\API\Inventory\SalonMoneyController;
use App\Http\Controllers\API\Inventory\SalonPerksController;
use App\Http\Controllers\API\Inventory\SalonStaffController;
use App\Http\Controllers\API\Inventory\AssistantController;
use App\Http\Controllers\API\Inventory\SalesController as InventorySalesController;
use App\Http\Controllers\API\Inventory\StockMovementController as InventoryStockMovementController;
use App\Http\Controllers\API\Inventory\ReminderController as InventoryReminderController;
use App\Http\Controllers\API\Inventory\ExpenseController as InventoryExpenseController;
use App\Http\Controllers\API\Rental\PropertyController;
use App\Http\Controllers\API\Rental\BlockController;
use App\Http\Controllers\API\Rental\HouseController;
use App\Http\Controllers\API\Rental\TenantController;
use App\Http\Controllers\API\Rental\BillingController;
use App\Http\Controllers\API\Rental\CaretakerController;
use App\Http\Controllers\API\Rental\AgreementController;
use App\Http\Controllers\API\Rental\MaintenanceController;
use App\Http\Controllers\API\Groups\GroupAssetController;
use App\Http\Controllers\API\Groups\GroupCommunicationController;
use App\Http\Controllers\API\Groups\GroupContributionController;
use App\Http\Controllers\API\Groups\GroupDashboardController;
use App\Http\Controllers\API\Groups\GroupDividendController;
use App\Http\Controllers\API\Groups\GroupHireController;
use App\Http\Controllers\API\Groups\GroupLoanController;
use App\Http\Controllers\API\Groups\GroupMeController;
use App\Http\Controllers\API\Groups\GroupMemberController;
use App\Http\Controllers\API\Groups\GroupPublicController;
use App\Http\Controllers\API\Groups\GroupPaymentMethodController;
use App\Http\Controllers\API\Groups\GroupRecordsController;
use App\Http\Controllers\API\Groups\GroupVotingController;
use App\Http\Controllers\API\Groups\GroupSettingsController;
use App\Http\Controllers\API\Groups\GroupTransactionController;
use App\Http\Controllers\API\Groups\GroupExpenseController;
use App\Http\Controllers\API\Groups\GroupMeetingRecordController;
use App\Http\Controllers\API\Groups\GroupProjectController;
use App\Http\Controllers\API\Groups\GroupReceiptController;
use App\Http\Controllers\API\Groups\GroupWelfareController;


/*
|--------------------------------------------------------------------------
| API Routes
|--------------------------------------------------------------------------
|
| Here is where you can register API routes for your application. These
| routes are loaded by the RouteServiceProvider and all of them will
| be assigned to the "api" middleware group. Make something great!
|
*/

// Location endpoints
Route::prefix('locations')->group(function () {
    Route::get('regions', [LocationController::class, 'getRegions']);
    Route::get('districts', [LocationController::class, 'getDistricts']);
    Route::get('wards', [LocationController::class, 'getWards']);
    Route::get('streets', [LocationController::class, 'getStreets']);
    Route::get('places', [LocationController::class, 'getPlaces']);
});

// Public routes (no authentication required)
Route::prefix('auth')->group(function () {
    // Brute-force guard: keyed by email + IP so one office NAT can't lock out everyone.
    Route::post('login', [AuthController::class, 'login'])->middleware('throttle:login');
    // Sign in with Google (an owner who is already registered signs in; someone new is sent to the registration form).
    Route::post('google', [\App\Http\Controllers\API\GoogleAuthController::class, 'signIn'])->middleware('throttle:20,1');
    // Rate-limited: both steps are unauthenticated and check identity by
    // email/phone, so without a limit they'd be a brute-force target.
    // A business owner registers themselves; a super admin then reviews and assigns
    // services. Public, so it is rate-limited per IP.
    // Step 1 of signing up by email: email + phone + password, then a text code (register/verify-phone) confirms the phone.
    Route::post('signup', [RegistrationController::class, 'signup'])->middleware('throttle:10,10');
    Route::post('register', [RegistrationController::class, 'register'])->middleware('throttle:10,10');
    // The applicant proves the phone number is theirs with the code texted at registration.
    Route::post('register/verify-phone', [RegistrationController::class, 'verifyPhone'])->middleware('throttle:10,10');
    Route::post('register/resend-code', [RegistrationController::class, 'resendCode'])->middleware('throttle:5,10');
    Route::post('forgot-password', [AuthController::class, 'forgotPassword'])->middleware('throttle:5,1');
    Route::post('reset-password', [AuthController::class, 'resetPassword'])->middleware('throttle:5,1');
});

// Public house listings (no authentication required)
Route::get('public/houses', [HouseController::class, 'publicListing']);

// The plans, how many services each covers and what they cost: the registration form shows it before sign-in.
Route::get('plans', [PlanPriceController::class, 'publicIndex'])->middleware('throttle:60,1');

// Payment Receipt routes - PROTECTED
// Transport receipts across all drivers: admin-level only (or the payments grant).
Route::middleware(['auth:sanctum', 'role:admin', 'service:transport'])->prefix('payment-receipts')->group(function () {
    Route::get('pending', [PaymentReceiptController::class, 'getPendingReceipts']);
    Route::post('generate', [PaymentReceiptController::class, 'generateReceipt']);
    Route::get('{receiptId}/preview', [PaymentReceiptController::class, 'getReceiptPreview']);
    Route::post('send', [PaymentReceiptController::class, 'sendReceipt']);
    Route::get('', [PaymentReceiptController::class, 'getReceipts']);
    Route::get('{receiptId}', [PaymentReceiptController::class, 'getReceiptPreview']);
});

// ACCOUNT MANAGEMENT -- staff of the caller's own business. Not tied to one service:
// an owner may create staff for whichever services they were given (the controller
// checks that), so these are deliberately outside the service: gates below.
// A client's answer to "how was your visit": opened from a link in a text, so nobody is signed in. The secret is the
// token in the link (one use, a few days); every call is throttled.
// (Each limit has its own name: without one, every limit on the same address counts the same requests.)
Route::prefix('public/salon')->middleware('throttle:120,1,public-salon')->group(function () {
    Route::get('feedback/{token}', [SalonFeedbackController::class, 'show']);
    Route::post('feedback/{token}', [SalonFeedbackController::class, 'answer']);
    // A client booking for themselves from the salon's own page.
    Route::get('book/{slug}', [SalonPublicBookingController::class, 'catalog']);
    Route::get('book/{slug}/slots', [SalonPublicBookingController::class, 'slots']);
    Route::post('book/{slug}', [SalonPublicBookingController::class, 'book'])->middleware('throttle:10,1,salon-book');
    // A client's own page (from a private link): what is coming up, points, packages, history; cancel their own appointment; ask for the link by phone.
    Route::get('me/{token}', [\App\Http\Controllers\API\Inventory\SalonPortalController::class, 'show']);
    Route::post('me/{token}/appointments/{id}/cancel', [\App\Http\Controllers\API\Inventory\SalonPortalController::class, 'cancel'])->middleware('throttle:20,1,salon-portal-cancel');
    Route::post('book/{slug}/my-link', [\App\Http\Controllers\API\Inventory\SalonPortalController::class, 'requestLink'])->middleware('throttle:5,1,salon-my-link');
});

Route::middleware(['auth:sanctum', 'role:admin'])->prefix('admin')->group(function () {
    // Users management
    Route::prefix('users')->group(function () {
        Route::get('mine', [\App\Http\Controllers\API\UserManagementController::class, 'myUsers']);
        Route::get('by-service', [\App\Http\Controllers\API\UserManagementController::class, 'usersByService']);
        Route::get('', [\App\Http\Controllers\API\UserManagementController::class, 'myUsers']); // fallback with created_by=me assumption
        Route::post('', [\App\Http\Controllers\API\UserManagementController::class, 'store']);
        Route::put('{id}', [\App\Http\Controllers\API\UserManagementController::class, 'update']);
        // What this person may open, as switches the owner turns on and off (and puts back to the role's own).
        Route::get('{id}/access', [\App\Http\Controllers\API\UserAccessController::class, 'show']);
        Route::put('{id}/access', [\App\Http\Controllers\API\UserAccessController::class, 'update']);
        Route::post('{id}/access/reset', [\App\Http\Controllers\API\UserAccessController::class, 'reset']);
        Route::put('{id}/services', [\App\Http\Controllers\API\UserManagementController::class, 'bindServices']); // super_admin only
        Route::put('{id}/assign-admin', [\App\Http\Controllers\API\UserManagementController::class, 'assignToAdmin']); // super_admin only
        Route::delete('{id}', [\App\Http\Controllers\API\UserManagementController::class, 'destroy']);
        Route::post('{id}/reset-password', [\App\Http\Controllers\API\UserManagementController::class, 'resetPassword']);
    });
});

// BUSINESS REGISTRATIONS -- super admin only. A business owner registers themselves
// (POST /auth/register); the super admin reviews the details here and assigns services.
Route::middleware(['auth:sanctum', 'role:super_admin'])->prefix('admin/registrations')->group(function () {
    Route::get('', [RegistrationController::class, 'index']);
    Route::get('{id}', [RegistrationController::class, 'show']);
    Route::post('{id}/approve', [RegistrationController::class, 'approve']);
    Route::post('{id}/reject', [RegistrationController::class, 'reject']);
});

// BUSINESSES -- super admin only: every business with its owner, services and plan, and the one
// place a plan / valid_until is changed (an owner can never change their own billing).
Route::middleware(['auth:sanctum', 'role:super_admin'])->prefix('admin/businesses')->group(function () {
    Route::get('', [BusinessController::class, 'adminIndex']);
    Route::get('{id}', [BusinessController::class, 'adminShow']);
    Route::put('{id}', [BusinessController::class, 'adminUpdate']);
    // A payment moves the paid-until date on and opens a held-back business again at once.
    Route::get('{id}/payments', [BusinessSubscriptionController::class, 'adminIndex']);
    Route::post('{id}/payments', [BusinessSubscriptionController::class, 'adminStore']);
    // Switch ONE business's texts off (or on); the owner cannot undo it. Super admin password; off also needs the word ZIMA.
    Route::get('{id}/sms-switch', [\App\Http\Controllers\API\BusinessSmsSwitchController::class, 'adminShow']);
    Route::put('{id}/sms-switch', [\App\Http\Controllers\API\BusinessSmsSwitchController::class, 'adminUpdate'])->middleware('throttle:5,1');
});

// PLATFORM SETTINGS -- super admin only: where people pay (phone numbers), the days of a trial and of grace, and whether a business that
// has not paid is held back. A saved value wins over the server's .env value.
Route::middleware(['auth:sanctum', 'role:super_admin'])->prefix('admin/platform-settings')->group(function () {
    Route::get('', [\App\Http\Controllers\API\PlatformSettingsController::class, 'show']);
    Route::put('', [\App\Http\Controllers\API\PlatformSettingsController::class, 'update'])->middleware('throttle:10,1');
});

// PLAN PRICES -- super admin only: what each plan costs for 1, 3, 6 and 12 months. The registration form shows
// them as soon as they are saved.
Route::middleware(['auth:sanctum', 'role:super_admin'])->prefix('admin/plan-prices')->group(function () {
    Route::get('', [PlanPriceController::class, 'adminIndex']);
    Route::put('', [PlanPriceController::class, 'adminUpdate']);
});

// REMOVE A WHOLE BUSINESS -- super admin only: see what would go, then remove the business, its people and its data (the word REMOVE,
// the super admin's password and a reason; a full safety backup is written first).
Route::middleware(['auth:sanctum', 'role:super_admin'])->prefix('admin/users')->group(function () {
    Route::get('{id}/business-removal', [\App\Http\Controllers\API\BusinessRemovalController::class, 'show']);
    Route::post('{id}/business-removal', [\App\Http\Controllers\API\BusinessRemovalController::class, 'destroy'])->middleware('throttle:5,1');
    // Every SMS control of the business this person owns (switch, counter and limit, sender name, recent texts), for Users & access.
    Route::get('{id}/sms-controls', [\App\Http\Controllers\API\SmsUsageController::class, 'byOwner']);
});

// SMS COUNTERS -- super admin only: how many SMS each business used against the limit set for it, and its texts of the last 3 days.
Route::middleware(['auth:sanctum', 'role:super_admin'])->prefix('admin/sms-usage')->group(function () {
    Route::get('', [\App\Http\Controllers\API\SmsUsageController::class, 'adminIndex']);
    Route::get('{id}', [\App\Http\Controllers\API\SmsUsageController::class, 'adminShow']);
    Route::put('{id}/limit', [\App\Http\Controllers\API\SmsUsageController::class, 'setLimit']);
});

// SMS SENDER NAMES -- super admin only: which registered sender name each business's texts go out under.
// A name works only once the super admin has registered it with the SMS provider and marked it approved.
Route::middleware(['auth:sanctum', 'role:super_admin'])->prefix('admin/sms-senders')->group(function () {
    Route::get('', [SmsSenderController::class, 'index']);
    Route::put('{id}', [SmsSenderController::class, 'update']);
    // One real text under the name: costs a message, so it is limited.
    Route::post('{id}/test', [SmsSenderController::class, 'test'])->middleware('throttle:10,1');
});

// GROUPS (Vikundi), for someone OUTSIDE the group holding an invitation code: the group's name, applying to join, asking to hire.
// No sign-in; limited per address; nothing else of the group is shown.
Route::prefix('public/groups')->middleware('throttle:30,1,public-groups')->group(function () {
    Route::get('receipts/{token}', [GroupReceiptController::class, 'verify'])->where('token', '[A-Za-z0-9.\-]{20,120}');
    Route::get('{code}', [GroupPublicController::class, 'show'])->where('code', '[A-Za-z0-9]{6,12}');
    Route::get('{code}/assets/{assetId}/availability', [GroupPublicController::class, 'availability'])->where('code', '[A-Za-z0-9]{6,12}')->whereNumber('assetId');
    Route::post('{code}/apply', [GroupPublicController::class, 'apply'])->where('code', '[A-Za-z0-9]{6,12}')->middleware('throttle:5,10,public-groups-apply');
    Route::post('{code}/hire', [GroupPublicController::class, 'hire'])->where('code', '[A-Za-z0-9]{6,12}')->middleware('throttle:5,10,public-groups-hire');
});

// GROUPS (Vikundi) -- a savings / economic group. Everyone who holds the service reaches /groups/me (their own file and money);
// everything else needs a right from the office they hold (group_right:...), see App\Support\Groups\GroupOffices.
Route::middleware(['auth:sanctum', 'service:groups', \App\Http\Middleware\GroupViewAs::class])->prefix('groups')->group(function () {
    Route::get('me', [GroupMeController::class, 'show']);
    // The leaders' dashboard: members for whoever sees them, money only for whoever sees the group's money.
    Route::get('dashboard', [GroupDashboardController::class, 'show'])->middleware('group_right:view_members,view_finance');
    Route::get('me/transactions', [GroupMeController::class, 'transactions']);
    Route::post('me/payments', [GroupMeController::class, 'pay'])->middleware('throttle:20,1');
    Route::get('settings', [GroupSettingsController::class, 'show']);

    // A member registers another member (tied to them as the one who brought them in); the one-time password goes to the new member's phone.
    Route::post('members/register', [GroupMemberController::class, 'registerFor'])->middleware('throttle:20,1');
    // Any member finds a fellow member by name or number (to choose loan guarantors): name and number only.
    Route::get('members/directory', [GroupMemberController::class, 'directory'])->middleware('throttle:60,1');
    Route::post('members/{id}/resend-otp', [GroupMemberController::class, 'resendOtp'])->whereNumber('id')->middleware('throttle:6,1');
    Route::middleware('group_right:view_members')->group(function () {
        Route::get('members', [GroupMemberController::class, 'index']);
        Route::get('members/{id}', [GroupMemberController::class, 'show'])->whereNumber('id');
    });
    Route::middleware('group_right:manage_members')->group(function () {
        Route::post('members', [GroupMemberController::class, 'store']);
        Route::put('members/{id}', [GroupMemberController::class, 'update'])->whereNumber('id');
        Route::post('members/{id}/dependants', [GroupMemberController::class, 'saveDependant'])->whereNumber('id');
        Route::put('members/{id}/dependants/{dependantId}', [GroupMemberController::class, 'saveDependant'])->whereNumber(['id', 'dependantId']);
        Route::delete('members/{id}/dependants/{dependantId}', [GroupMemberController::class, 'deleteDependant'])->whereNumber(['id', 'dependantId']);
        Route::post('members/{id}/sign-in', [GroupMemberController::class, 'signIn'])->whereNumber('id')->middleware('throttle:20,1');
    });
    Route::post('members/{id}/status', [GroupMemberController::class, 'move'])->whereNumber('id')->middleware('group_right:approve_members');
    Route::post('members/approve', [GroupMemberController::class, 'approveMany'])->middleware(['group_right:approve_members', 'throttle:20,1']);
    Route::put('members/{id}/office', [GroupMemberController::class, 'office'])->whereNumber('id')->middleware('group_right:manage_offices');
    // A leader's own permissions on top of the office (whoever gives offices chooses them; see GroupMemberController::rights).
    Route::put('members/{id}/rights', [GroupMemberController::class, 'rights'])->whereNumber('id')->middleware('group_right:manage_offices');
    // Previous data (before the app): any leader enters a member's totals and running loan; the controller checks "a leader, not for themself".
    Route::get('members/{id}/previous', [\App\Http\Controllers\API\Groups\GroupPreviousController::class, 'index'])->whereNumber('id');
    Route::post('members/{id}/previous', [\App\Http\Controllers\API\Groups\GroupPreviousController::class, 'store'])->whereNumber('id')->middleware('throttle:60,1');
    Route::post('members/{id}/previous/loan', [\App\Http\Controllers\API\Groups\GroupPreviousController::class, 'loan'])->whereNumber('id')->middleware('throttle:30,1');
    Route::delete('previous/entries/{txId}', [\App\Http\Controllers\API\Groups\GroupPreviousController::class, 'removeEntry'])->whereNumber('txId');
    Route::delete('previous/loans/{loanId}', [\App\Http\Controllers\API\Groups\GroupPreviousController::class, 'removeLoan'])->whereNumber('loanId');

    Route::middleware('group_right:view_finance,verify_payments')->group(function () {
        Route::get('transactions', [GroupTransactionController::class, 'index']);
        Route::get('transactions/summary', [GroupTransactionController::class, 'summary']);
    });
    Route::post('transactions', [GroupTransactionController::class, 'store'])->middleware(['group_right:record_payments', 'throttle:60,1']);
    Route::middleware('group_right:verify_payments')->group(function () {
        Route::post('transactions/{id}/verify', [GroupTransactionController::class, 'verify'])->whereNumber('id');
        Route::post('transactions/{id}/reject', [GroupTransactionController::class, 'reject'])->whereNumber('id');
    });
    Route::post('transactions/{id}/reverse', [GroupTransactionController::class, 'reverse'])->whereNumber('id')->middleware('group_right:reverse_payments');
    // putting mistakes right: the business owner (the group admin) only, checked in the controller
    Route::put('transactions/{id}', [\App\Http\Controllers\API\Groups\GroupCorrectionController::class, 'updatePayment'])->whereNumber('id');
    Route::delete('transactions/{id}', [\App\Http\Controllers\API\Groups\GroupCorrectionController::class, 'deletePayment'])->whereNumber('id');
    Route::delete('contribution-types/{id}', [\App\Http\Controllers\API\Groups\GroupCorrectionController::class, 'deleteType'])->whereNumber('id');
    Route::put('obligations/{id}', [\App\Http\Controllers\API\Groups\GroupCorrectionController::class, 'updateObligation'])->whereNumber('id');
    Route::delete('obligations/{id}', [\App\Http\Controllers\API\Groups\GroupCorrectionController::class, 'deleteObligation'])->whereNumber('id');

    // Contributions, what members owe, udhuru, promises and statements (phase 2).
    Route::get('me/statement', [GroupContributionController::class, 'myStatement']);
    Route::post('me/promises', [GroupContributionController::class, 'myPromise'])->middleware('throttle:20,1');
    Route::post('promises/{id}/cancel', [GroupContributionController::class, 'cancelPromise'])->whereNumber('id');
    Route::get('contribution-types', [GroupContributionController::class, 'types'])->middleware('group_right:view_finance,manage_contributions,record_payments');
    Route::middleware('group_right:manage_contributions')->group(function () {
        Route::post('contribution-types', [GroupContributionController::class, 'saveType']);
        Route::put('contribution-types/{id}', [GroupContributionController::class, 'saveType'])->whereNumber('id');
        Route::post('contribution-types/{id}/raise', [GroupContributionController::class, 'raise'])->whereNumber('id');
    });
    Route::middleware('group_right:view_finance,record_payments,verify_payments')->group(function () {
        Route::get('obligations', [GroupContributionController::class, 'obligations']);
        Route::get('debts', [GroupContributionController::class, 'debts']);
        // the year's books: closed year by year (the chair), opened again only by the business owner
        Route::get('years', [\App\Http\Controllers\API\Groups\GroupYearController::class, 'index']);
        Route::get('years/{year}', [\App\Http\Controllers\API\Groups\GroupYearController::class, 'show'])->whereNumber('year');
        Route::get('members/{id}/statement', [GroupContributionController::class, 'statement'])->whereNumber('id');
        Route::get('promises', [GroupContributionController::class, 'promises']);
    });
    Route::post('promises', [GroupContributionController::class, 'storePromise'])->middleware('group_right:record_payments');
    Route::post('years/{year}/close', [\App\Http\Controllers\API\Groups\GroupYearController::class, 'close'])->whereNumber('year')->middleware('group_right:manage_settings');
    Route::post('years/{year}/reopen', [\App\Http\Controllers\API\Groups\GroupYearController::class, 'reopen'])->whereNumber('year')->middleware('group_right:manage_settings');
    Route::post('obligations/{id}/exempt', [GroupContributionController::class, 'exempt'])->whereNumber('id')->middleware('group_right:grant_exemptions');

    // Loans (phase 3): the member's side, the guarantors, then each leader's step.
    Route::get('me/loan-eligibility', [GroupLoanController::class, 'myEligibility']);
    Route::get('me/loans', [GroupLoanController::class, 'mine']);
    Route::post('me/loans', [GroupLoanController::class, 'applyMine'])->middleware('throttle:10,1');
    Route::post('me/loans/{id}/guarantors', [GroupLoanController::class, 'addGuarantor'])->whereNumber('id');
    Route::post('me/loans/{id}/cancel', [GroupLoanController::class, 'cancel'])->whereNumber('id');
    Route::post('guarantees/{id}/respond', [GroupLoanController::class, 'respond'])->whereNumber('id');
    Route::get('loans/{id}', [GroupLoanController::class, 'detail'])->whereNumber('id');
    Route::get('loans', [GroupLoanController::class, 'index'])->middleware('group_right:view_loans');
    Route::post('loans', [GroupLoanController::class, 'applyForMember'])->middleware('group_right:record_payments');
    Route::post('loans/{id}/recommend', [GroupLoanController::class, 'recommend'])->whereNumber('id')->middleware('group_right:recommend_loans');
    Route::post('loans/{id}/approve', [GroupLoanController::class, 'approve'])->whereNumber('id')->middleware('group_right:approve_loans');
    Route::post('loans/{id}/reject', [GroupLoanController::class, 'reject'])->whereNumber('id')->middleware('group_right:approve_loans,recommend_loans');
    Route::post('loans/{id}/disburse', [GroupLoanController::class, 'disburse'])->whereNumber('id')->middleware('group_right:record_payouts');

    // Welfare (phase 3).
    Route::get('benefit-types', [GroupWelfareController::class, 'types']);
    Route::post('benefit-types', [GroupWelfareController::class, 'saveType'])->middleware('group_right:manage_settings');
    Route::put('benefit-types/{id}', [GroupWelfareController::class, 'saveType'])->whereNumber('id')->middleware('group_right:manage_settings');
    Route::get('me/benefits', [GroupWelfareController::class, 'mine']);
    Route::post('me/benefits', [GroupWelfareController::class, 'apply'])->middleware('throttle:10,1');
    Route::post('me/benefits/{id}/cancel', [GroupWelfareController::class, 'cancel'])->whereNumber('id');
    Route::get('benefits', [GroupWelfareController::class, 'index'])->middleware('group_right:view_benefits');
    Route::post('benefits/{id}/decide', [GroupWelfareController::class, 'decide'])->whereNumber('id')->middleware('group_right:approve_benefits');
    Route::post('benefits/{id}/pay', [GroupWelfareController::class, 'pay'])->whereNumber('id')->middleware('group_right:record_payouts');
    // Projects (miradi): members see the running ones; the committee reviews, the chair decides, the Projects Chairperson runs them.
    Route::get('projects', [GroupProjectController::class, 'index']);
    Route::get('projects/{id}', [GroupProjectController::class, 'show'])->whereNumber('id');
    Route::post('projects', [GroupProjectController::class, 'propose'])->middleware('throttle:10,1');
    Route::post('projects/{id}/withdraw', [GroupProjectController::class, 'withdraw'])->whereNumber('id');
    Route::post('projects/{id}/review', [GroupProjectController::class, 'review'])->whereNumber('id')->middleware('group_right:recommend_projects');
    Route::post('projects/{id}/decide', [GroupProjectController::class, 'decide'])->whereNumber('id')->middleware('group_right:approve_projects');
    Route::put('projects/{id}', [GroupProjectController::class, 'update'])->whereNumber('id')->middleware('group_right:manage_projects');
    Route::post('projects/{id}/progress', [GroupProjectController::class, 'progress'])->whereNumber('id');
    Route::post('projects/{id}/close', [GroupProjectController::class, 'close'])->whereNumber('id')->middleware('group_right:manage_projects');
    // Expenses (matumizi): an official asks, the treasurer or chair approves, the treasurer pays, someone else verifies.
    // Receipts: the receipt of a verified payment (one's own, or any for whoever sees the finances).
    Route::get('receipts/{id}', [GroupReceiptController::class, 'show'])->whereNumber('id');
    Route::get('loans/{id}/cleared-receipt', [GroupReceiptController::class, 'loanCleared'])->whereNumber('id');
    Route::get('expenses', [GroupExpenseController::class, 'index']);
    Route::post('expenses', [GroupExpenseController::class, 'store'])->middleware(['group_right:request_expenses', 'throttle:20,1']);
    Route::post('expenses/{id}/cancel', [GroupExpenseController::class, 'cancel'])->whereNumber('id');
    Route::post('expenses/{id}/decide', [GroupExpenseController::class, 'decide'])->whereNumber('id')->middleware('group_right:approve_expenses');
    Route::post('expenses/{id}/pay', [GroupExpenseController::class, 'pay'])->whereNumber('id')->middleware('group_right:record_payouts');

    // Assets and hiring them out (phase 4). The keeper of an asset handles its hires; the controllers check that.
    Route::get('assets', [GroupAssetController::class, 'index']);
    Route::get('assets/{id}', [GroupAssetController::class, 'show'])->whereNumber('id');
    Route::get('assets/{id}/availability', [GroupAssetController::class, 'availability'])->whereNumber('id');
    Route::post('assets', [GroupAssetController::class, 'save'])->middleware('group_right:manage_assets');
    Route::put('assets/{id}', [GroupAssetController::class, 'save'])->whereNumber('id')->middleware('group_right:manage_assets');
    Route::post('assets/{id}/events', [GroupAssetController::class, 'event'])->whereNumber('id')->middleware('group_right:manage_assets');
    Route::get('me/hires', [GroupHireController::class, 'mine']);
    Route::post('me/hires', [GroupHireController::class, 'askMine'])->middleware('throttle:20,1');
    Route::post('me/hires/{id}/cancel', [GroupHireController::class, 'cancelMine'])->whereNumber('id');
    Route::get('hires', [GroupHireController::class, 'index']);
    Route::post('hires', [GroupHireController::class, 'askFor'])->middleware('throttle:60,1');
    Route::post('hires/{id}/decide', [GroupHireController::class, 'decide'])->whereNumber('id');
    Route::post('hires/{id}/issue', [GroupHireController::class, 'issue'])->whereNumber('id');
    Route::post('hires/{id}/return', [GroupHireController::class, 'return'])->whereNumber('id');
    Route::post('hires/{id}/pay', [GroupHireController::class, 'pay'])->whereNumber('id')->middleware('throttle:60,1');
    Route::post('hires/{id}/close', [GroupHireController::class, 'close'])->whereNumber('id');
    Route::post('hires/{id}/charge', [GroupHireController::class, 'charge'])->whereNumber('id')->middleware('group_right:decide_hire_charges');

    // Dividends, meetings, announcements and texts to members (phase 5a).
    Route::get('me/dividends', [GroupDividendController::class, 'mine']);
    Route::get('dividends', [GroupDividendController::class, 'index'])->middleware('group_right:prepare_dividends,approve_dividends,view_finance');
    Route::get('dividends/{id}', [GroupDividendController::class, 'show'])->whereNumber('id')->middleware('group_right:prepare_dividends,approve_dividends,view_finance');
    Route::post('dividends', [GroupDividendController::class, 'prepare'])->middleware('group_right:prepare_dividends');
    Route::post('dividends/{id}/discard', [GroupDividendController::class, 'discard'])->whereNumber('id')->middleware('group_right:prepare_dividends');
    Route::post('dividends/{id}/post', [GroupDividendController::class, 'post'])->whereNumber('id')->middleware('group_right:approve_dividends');
    Route::get('meetings', [GroupCommunicationController::class, 'meetings']);
    Route::post('meetings', [GroupCommunicationController::class, 'callMeeting'])->middleware('group_right:call_meetings');
    Route::post('meetings/{id}/cancel', [GroupCommunicationController::class, 'cancelMeeting'])->whereNumber('id')->middleware('group_right:call_meetings');
    Route::post('meetings/{id}/record', [GroupCommunicationController::class, 'recordMeeting'])->whereNumber('id')->middleware('group_right:record_meetings');
    // The record of a meeting: resolutions and actions, the chair's approval of the minutes, and the follow-up of the actions.
    Route::post('meetings/{id}/items', [GroupMeetingRecordController::class, 'addItem'])->whereNumber('id')->middleware('group_right:record_meetings');
    Route::delete('meetings/{id}/items/{itemId}', [GroupMeetingRecordController::class, 'removeItem'])->whereNumber('id')->whereNumber('itemId')->middleware('group_right:record_meetings');
    Route::post('meetings/{id}/items/{itemId}/done', [GroupMeetingRecordController::class, 'completeItem'])->whereNumber('id')->whereNumber('itemId');
    Route::post('meetings/{id}/approve-minutes', [GroupMeetingRecordController::class, 'approveMinutes'])->whereNumber('id')->middleware('group_right:approve_minutes');
    Route::post('meetings/{id}/reopen-minutes', [GroupMeetingRecordController::class, 'reopenMinutes'])->whereNumber('id')->middleware('group_right:approve_minutes');
    Route::get('meeting-actions', [GroupMeetingRecordController::class, 'actions']);
    Route::get('announcements', [GroupCommunicationController::class, 'announcements']);
    Route::post('announcements', [GroupCommunicationController::class, 'postAnnouncement'])->middleware('group_right:post_announcements');
    Route::post('announcements/{id}/remove', [GroupCommunicationController::class, 'removeAnnouncement'])->whereNumber('id')->middleware('group_right:post_announcements');
    Route::middleware('group_right:send_texts')->group(function () {
        Route::post('messages/estimate', [GroupCommunicationController::class, 'estimate']);
        Route::post('messages', [GroupCommunicationController::class, 'send'])->middleware('throttle:10,1');
        Route::get('messages', [GroupCommunicationController::class, 'messages']);
    });

    // Invitations, the referral tree, documents, reports (phase 5b).
    Route::get('invitations', [GroupRecordsController::class, 'invitations']);
    Route::post('invitations', [GroupRecordsController::class, 'newGroupCode'])->middleware('group_right:manage_members');
    Route::post('invitations/{id}/stop', [GroupRecordsController::class, 'stopCode'])->whereNumber('id');
    Route::get('me/referrals', [GroupRecordsController::class, 'myBranch']);
    Route::get('tree', [GroupRecordsController::class, 'tree'])->middleware('group_right:view_members');
    Route::post('members/me/photo', [GroupRecordsController::class, 'uploadMine'])->middleware('throttle:20,1');
    Route::get('members/{id}/documents', [GroupRecordsController::class, 'documents'])->whereNumber('id')->middleware('group_right:view_members');
    Route::post('members/{id}/documents', [GroupRecordsController::class, 'upload'])->whereNumber('id')->middleware(['group_right:manage_members', 'throttle:30,1']);
    Route::delete('members/{id}/documents/{documentId}', [GroupRecordsController::class, 'removeDocument'])->whereNumber(['id', 'documentId'])->middleware('group_right:manage_members');
    Route::middleware('group_right:view_finance')->group(function () {
        Route::get('reports/summary', [GroupRecordsController::class, 'summary']);
        Route::get('reports/transactions.csv', [GroupRecordsController::class, 'exportTransactions']);
    });
    Route::get('reports/members.csv', [GroupRecordsController::class, 'exportMembers'])->middleware('group_right:view_members');

    // The payment methods the group authorises and where each is paid: everyone reads them, the Mwenyekiti and the Makamu choose them.
    Route::get('payment-methods', [GroupPaymentMethodController::class, 'index']);
    Route::put('payment-methods', [GroupPaymentMethodController::class, 'update'])->middleware('group_right:manage_payment_methods');
    // Voting: many independent processes. Every member sees them and votes in the ones they may; leaders prepare and run them.
    Route::get('votings', [GroupVotingController::class, 'index']);
    Route::get('votings/{id}', [GroupVotingController::class, 'show'])->whereNumber('id');
    Route::post('votings/{id}/vote', [GroupVotingController::class, 'vote'])->whereNumber('id')->middleware('throttle:60,1');
    Route::get('me/notifications', [GroupVotingController::class, 'notifications']);
    Route::post('me/notifications/read', [GroupVotingController::class, 'readNotifications']);
    Route::middleware('group_right:manage_votings')->group(function () {
        Route::post('votings', [GroupVotingController::class, 'store']);
        Route::put('votings/{id}', [GroupVotingController::class, 'update'])->whereNumber('id');
        Route::delete('votings/{id}', [GroupVotingController::class, 'destroy'])->whereNumber('id');
        Route::post('votings/{id}/publish', [GroupVotingController::class, 'publish'])->whereNumber('id');
        Route::post('votings/{id}/pause', [GroupVotingController::class, 'pause'])->whereNumber('id');
        Route::post('votings/{id}/resume', [GroupVotingController::class, 'resume'])->whereNumber('id');
        Route::post('votings/{id}/close', [GroupVotingController::class, 'close'])->whereNumber('id');
        Route::post('votings/{id}/cancel', [GroupVotingController::class, 'cancel'])->whereNumber('id');
        Route::post('votings/{id}/extend', [GroupVotingController::class, 'extend'])->whereNumber('id');
    });
    Route::post('votings/{id}/publish-results', [GroupVotingController::class, 'publishResults'])->whereNumber('id')->middleware('group_right:publish_voting_results');
    Route::middleware('group_right:view_voting_reports')->group(function () {
        Route::get('votings/{id}/report', [GroupVotingController::class, 'reportShow'])->whereNumber('id');
        Route::get('votings/{id}/report.csv', [GroupVotingController::class, 'reportCsv'])->whereNumber('id');
    });

    Route::put('settings', [GroupSettingsController::class, 'update'])->middleware('group_right:manage_settings');
    Route::get('audit', [GroupSettingsController::class, 'audit'])->middleware('group_right:view_audit');
});

// PROTECTED ADMIN ROUTES -- the Transport service
Route::middleware(['auth:sanctum', 'role:admin', 'service:transport'])->prefix('admin')->group(function () {
    // Dashboard
    Route::get('dashboard', [AdminController::class, 'dashboard']);
    Route::get('dashboard-data', [DashboardController::class, 'index']);
    Route::get('dashboard-stats', [DashboardController::class, 'getStats']);

    // Individual Dashboard Card Endpoints
    // Branches of the transport business (yards, garages): vehicles and drivers belong to one, and every figure can be looked at per branch.
    Route::prefix('branches')->group(function () {
        Route::get('', [\App\Http\Controllers\API\BusinessBranchController::class, 'index'])->defaults('service', 'transport');
        Route::post('', [\App\Http\Controllers\API\BusinessBranchController::class, 'store'])->defaults('service', 'transport');
        Route::put('{id}', [\App\Http\Controllers\API\BusinessBranchController::class, 'update'])->defaults('service', 'transport')->whereNumber('id');
        Route::delete('{id}', [\App\Http\Controllers\API\BusinessBranchController::class, 'destroy'])->defaults('service', 'transport')->whereNumber('id');
    });

    Route::prefix('dashboard')->group(function () {
        Route::get('active-drivers-count', [DashboardController::class, 'getActiveDriversCount']);
        Route::get('active-devices-count', [DashboardController::class, 'getActiveDevicesCount']);
        Route::get('unpaid-debts-count', [DashboardController::class, 'getUnpaidDebtsCount']);
        Route::get('generated-receipts-count', [DashboardController::class, 'getGeneratedReceiptsCount']);
        Route::get('pending-receipts-count', [DashboardController::class, 'getPendingReceiptsCountApi']);
        Route::get('daily-revenue', [DashboardController::class, 'getDailyRevenueApi']);
        Route::get('weekly-revenue', [DashboardController::class, 'getWeeklyRevenueApi']);
        Route::get('monthly-revenue', [DashboardController::class, 'getMonthlyRevenueApi']);
    });

    // Drivers
    Route::get('drivers', [AdminController::class, 'getDrivers']);
    Route::get('drivers/{id}', [AdminController::class, 'getDriver']);
    Route::post('drivers', [AdminController::class, 'createDriver']);
    Route::put('drivers/{id}', [AdminController::class, 'updateDriver']);
    Route::delete('drivers/{id}', [AdminController::class, 'deleteDriver']);
    Route::get('drivers/{driverId}/debt-trends', [AdminController::class, 'getDriverDebtTrends']);
    Route::get('drivers/{driverId}/payment-trends', [AdminController::class, 'getDriverPaymentTrends']);
    Route::get('drivers/{driverId}/prediction', [\App\Http\Controllers\API\Transport\PredictionController::class, 'getDriverPrediction']);
    Route::get('drivers/{driverId}/history-pdf', [\App\Http\Controllers\API\Transport\DriverReportController::class, 'driverHistoryPdf']);

    // Vehicles
    Route::get('vehicles', [AdminController::class, 'getVehicles']);
    Route::post('vehicles', [AdminController::class, 'createVehicle']);
    Route::put('vehicles/{id}', [AdminController::class, 'updateVehicle']);
    Route::delete('vehicles/{id}', [AdminController::class, 'deleteVehicle']);
    Route::post('vehicles/{id}/unassign', [AdminController::class, 'unassignDriverFromVehicle']);
    Route::post('assign-driver', [AdminController::class, 'assignDriverToVehicle']);

    // Payments (use PaymentController under admin/payments)
    Route::prefix('payments')->group(function () {
        Route::get('drivers-with-debts', [PaymentController::class, 'getDriversWithDebts']);
        Route::get('driver-debt-summary/{driverId}', [PaymentController::class, 'getDriverDebtSummary']);
        Route::get('driver-debts/{driverId}', [PaymentController::class, 'getDriverDebtRecords']);
        Route::post('record', [PaymentController::class, 'recordPayment']);
        Route::get('history', [PaymentController::class, 'getPaymentHistory']);
        Route::put('{paymentId}', [PaymentController::class, 'updatePayment']);
        Route::delete('{paymentId}', [PaymentController::class, 'deletePayment']);
        Route::get('summary', [PaymentController::class, 'getPaymentSummary']);
        Route::put('mark-debt-paid/{debtId}', [PaymentController::class, 'markDebtAsPaid']);
        Route::post('new', [PaymentController::class, 'storeNewPayment']);
        Route::get('new-payments-map', [PaymentController::class, 'getNewPaymentsMap']);
    });

    // Debts
    Route::prefix('debts')->group(function () {
        Route::get('drivers', [\App\Http\Controllers\API\Transport\DebtsController::class, 'listDrivers']);
        Route::get('driver/{driverId}/records', [\App\Http\Controllers\API\Transport\DebtsController::class, 'listDriverRecords']);
        Route::post('bulk-create', [\App\Http\Controllers\API\Transport\DebtsController::class, 'bulkCreate']);
        Route::put('records/{id}', [\App\Http\Controllers\API\Transport\DebtsController::class, 'updateRecord']);
        Route::delete('records/{id}', [\App\Http\Controllers\API\Transport\DebtsController::class, 'deleteRecord']);
    });

    // Driver agreements
    Route::prefix('driver-agreements')->group(function () {
        Route::get('', [DriverAgreementController::class, 'index']);
        Route::post('', [DriverAgreementController::class, 'store']);
        Route::get('{id}', [DriverAgreementController::class, 'show']);
        Route::put('{id}', [DriverAgreementController::class, 'update']);
        Route::delete('{id}', [DriverAgreementController::class, 'destroy']);
        Route::get('driver/{driverId}', [DriverAgreementController::class, 'getByDriver']);
        Route::post('calculate-preview', [DriverAgreementController::class, 'calculatePreview']);
    });

    // Reminders
    Route::prefix('reminders')->group(function () {
        Route::get('', [AdminController::class, 'getReminders']);
        Route::post('', [AdminController::class, 'addReminder']);
        Route::put('{id}', [AdminController::class, 'updateReminder']);
        Route::delete('{id}', [AdminController::class, 'deleteReminder']);
    });

    // Receipts Management (admin view)
    //
    // `{receiptId}` is a number. Without that, "stats" and "search" (declared further down) were taken for a receipt id
    // by the `{receiptId}` route above them, and answered 500 because the controller wants an int.
    Route::prefix('receipts')->group(function () {
        Route::get('pending', [PaymentReceiptController::class, 'getPendingReceipts']);
        Route::post('generate', [PaymentReceiptController::class, 'generateReceipt']);
        Route::get('{receiptId}/preview', [PaymentReceiptController::class, 'getReceiptPreview'])->whereNumber('receiptId');
        Route::post('send', [PaymentReceiptController::class, 'sendReceipt']);
        Route::get('', [PaymentReceiptController::class, 'getReceipts']);
        Route::get('{receiptId}', [PaymentReceiptController::class, 'getReceiptPreview'])->whereNumber('receiptId');
        Route::put('{receiptId}/status', [PaymentReceiptController::class, 'updateReceiptStatus'])->whereNumber('receiptId');
        Route::put('{receiptId}/cancel', [PaymentReceiptController::class, 'cancelReceipt'])->whereNumber('receiptId');
        Route::delete('{receiptId}', [PaymentReceiptController::class, 'deleteReceipt'])->whereNumber('receiptId');
        Route::get('stats', [PaymentReceiptController::class, 'getReceiptStats']);
        Route::post('export', [PaymentReceiptController::class, 'exportReceipts']);
        Route::post('bulk-generate', [PaymentReceiptController::class, 'generateBulkReceipts']);
        Route::get('search', [PaymentReceiptController::class, 'searchReceipts']);
    });

    // Reports
    Route::prefix('reports')->group(function () {
        Route::get('dashboard', [AdminReportController::class, 'getDashboardReport']);
        Route::get('revenue', [AdminReportController::class, 'getRevenueReport']);
        Route::get('expenses', [AdminReportController::class, 'getExpenseReport']);
        Route::get('profit-loss', [AdminReportController::class, 'getProfitLossReport']);
        Route::get('device-performance', [AdminReportController::class, 'getDevicePerformanceReport']);
        Route::post('export-pdf', [AdminReportController::class, 'exportToPdf']);
    });

    // Analytics
    Route::prefix('analytics')->group(function () {
        Route::get('overview', [AdminReportController::class, 'getAnalyticsOverview']);
        Route::get('top-performers', [AdminReportController::class, 'getTopPerformers']);
        Route::get('live', [AdminReportController::class, 'getLiveAnalytics']);
        Route::get('trends', [AdminReportController::class, 'getRevenueReport']);
    });
});

// Public file proxy for web images (CORS-enabled)
Route::get('files/public/{path}', [\App\Http\Controllers\API\MediaController::class, 'publicFile'])->where('path', '.*');

// Private uploads (lease documents, tenant and repair photos, reports): only through a signed,
// expiring link that the API gives to people allowed to see the record. Signed on the path alone
// ("relative") so it still validates behind the proxy that turns https into http.
Route::get('files/private/{path}', [\App\Http\Controllers\API\MediaController::class, 'privateFile'])
    ->where('path', '.*')
    ->middleware(['signed:relative', 'throttle:240,1'])
    ->name('files.private');

// Protected routes (authentication required)
Route::middleware(['auth:sanctum'])->group(function () {
    // The AI assistant: one for every service. Whoever is signed in may ask; what it can read is decided per person, tool by tool,
    // by the same rights the matching screens use (see App\Support\Ai\AssistantTools).
    Route::middleware(['throttle:15,1,assistant', \App\Http\Middleware\GroupViewAs::class])->group(function () {
        Route::get('assistant',  [AssistantController::class, 'status']);
        Route::post('assistant', [AssistantController::class, 'ask']);
    });


    // The signed-in user's own business: anyone who works for it reads it; only its owner edits
    // the profile and logo. Billing (plan / valid_until) is read here, changed only by a super admin.
    Route::prefix('business')->group(function () {
        Route::get('', [BusinessController::class, 'show']);
        // What it paid, when it started and when it ends. Stays reachable when the business is held back.
        Route::get('subscription', [BusinessSubscriptionController::class, 'show']);
        Route::put('', [BusinessController::class, 'update']);
        // The owner asks for the name customers' phones should show; it then waits for the super admin.
        Route::post('sms-sender', [SmsSenderController::class, 'request']);
        Route::delete('sms-sender', [SmsSenderController::class, 'withdraw']);
        // The owner's master switch for every text the business sends (owner only, with password; off also needs the word ZIMA).
        Route::get('sms-switch', [\App\Http\Controllers\API\BusinessSmsSwitchController::class, 'show']);
        Route::put('sms-switch', [\App\Http\Controllers\API\BusinessSmsSwitchController::class, 'update'])->middleware('throttle:5,1');
        // The owner's SMS counter: used / limit / left (the badge in the ⋮ menu).
        Route::get('sms-usage', [\App\Http\Controllers\API\SmsUsageController::class, 'ownerShow']);
        Route::post('logo', [BusinessController::class, 'uploadLogo']);
        Route::delete('logo', [BusinessController::class, 'removeLogo']);
    });

    // Auth routes
    Route::prefix('auth')->group(function () {
        Route::post('logout', [AuthController::class, 'logout']);
        Route::get('user', [AuthController::class, 'user']);
        Route::get('user/services', [AuthController::class, 'myServices']);
        Route::post('refresh', [AuthController::class, 'refresh']);
        // Profile avatar upload (multipart)
        Route::post('profile/avatar', [AuthController::class, 'uploadAvatar']);
        Route::post('profile/photo', [AuthController::class, 'uploadAvatar']);
        Route::post('profile/image', [AuthController::class, 'uploadAvatar']);
        // Security
        Route::post('change-password', [\App\Http\Controllers\API\SecurityController::class, 'changePassword']);
        Route::get('security', [\App\Http\Controllers\API\SecurityController::class, 'getSecuritySettings']);
        Route::post('two-factor', [\App\Http\Controllers\API\SecurityController::class, 'setTwoFactor']);
        Route::get('login-history', [\App\Http\Controllers\API\SecurityController::class, 'getLoginHistory']);
        Route::delete('login-history', [\App\Http\Controllers\API\SecurityController::class, 'clearLoginHistory']);

        // Backup / Restore — super_admin only
        Route::prefix('admin')->group(function () {
            Route::get('backup', [\App\Http\Controllers\API\BackupController::class, 'status']);
            Route::post('backup', [\App\Http\Controllers\API\BackupController::class, 'create']);
            Route::post('restore', [\App\Http\Controllers\API\BackupController::class, 'restore']);
        });
    });

    // =========================================================================
    // INVENTORY — granular permission gates via inv_perm middleware.
    // Every route checks User::hasInventoryPermission() which resolves:
    //   1. super_admin / admin / full_access       → always allowed
    //   2. Explicit per-user grant (users.permissions JSON column)
    //   3. Role-default permission set (User::$INV_ROLE_DEFAULTS)
    // Admin can extend any individual's access via UserManagement → Permissions.
    // =========================================================================

    // ── Products & Catalog (inv_view_products / inv_manage_products) ──────────
    Route::middleware('inv_perm:inv_view_products')->group(function () {
        Route::get('inventory/products',          [InventoryProductController::class, 'index']);
        Route::get('products',                    [InventoryProductController::class, 'index']);
        Route::get('inventory/categories',        [InventoryCategoryController::class, 'index']);
        Route::get('inventory/categories/{id}',   [InventoryCategoryController::class, 'show']);
        Route::get('categories',                  [InventoryCategoryController::class, 'index']);
        Route::get('inventory/brands',            [InventoryBrandController::class, 'index']);
        Route::get('inventory/brands/{id}',       [InventoryBrandController::class, 'show']);
        Route::get('inventory/alerts',            [InventoryAlertController::class, 'index']);
        Route::post('inventory/alerts/{id}/acknowledge', [InventoryAlertController::class, 'acknowledge']);
    });

    // Creating a product accepts either full catalogue management OR the narrower
    // create-only grant (sales_officer); edit/delete stay manage-only below.
    Route::middleware('inv_perm:inv_manage_products,inv_create_products')->group(function () {
        Route::post('inventory/products',        [InventoryProductController::class, 'store']);
        // A new category or brand is part of adding goods, so the same narrow grant allows it; changing or deleting stays manage-only.
        Route::post('inventory/categories',      [InventoryCategoryController::class, 'store']);
        Route::post('inventory/brands',          [InventoryBrandController::class, 'store']);
    });

    Route::middleware('inv_perm:inv_manage_products')->group(function () {
        Route::put('inventory/products/{id}',    [InventoryProductController::class, 'update']);
        // More sizes / colours for an existing product (each a stock item of its own).
        Route::post('inventory/products/{id}/variants', [InventoryProductController::class, 'addVariants']);
        Route::delete('inventory/products/{id}', [InventoryProductController::class, 'destroy']);
        Route::put('inventory/categories/{id}',    [InventoryCategoryController::class, 'update']);
        Route::delete('inventory/categories/{id}', [InventoryCategoryController::class, 'destroy']);
        Route::put('inventory/brands/{id}',    [InventoryBrandController::class, 'update']);
        Route::delete('inventory/brands/{id}', [InventoryBrandController::class, 'destroy']);
        Route::get('inventory/customers/duplicates', [InventoryCustomerController::class, 'duplicates']);
        Route::post('inventory/customers/{id}/merge', [InventoryCustomerController::class, 'merge']);
        Route::put('inventory/customers/{id}',     [InventoryCustomerController::class, 'update']);
        Route::delete('inventory/customers/{id}',  [InventoryCustomerController::class, 'destroy']);
    });

    // Listing and adding customers is part of SELLING (pick or create the buyer
    // at the POS, sell on credit), so it must work for anyone who can create
    // sales -- not only those who manage the catalogue. Editing/deleting a
    // customer stays inv_manage_products (above).
    Route::middleware('inv_perm:inv_manage_products,inv_create_sales,inv_view_credit,inv_salon_appointments')->group(function () {
        Route::get('inventory/customers',          [InventoryCustomerController::class, 'index']);
        Route::get('customers',                    [InventoryCustomerController::class, 'index']);
    });
    Route::middleware('inv_perm:inv_manage_products,inv_create_sales,inv_view_credit,inv_salon_appointments')->group(function () {
        Route::get('inventory/customers/lookup', [InventoryCustomerController::class, 'lookup']);
    });
    Route::middleware('inv_perm:inv_manage_products,inv_create_sales,inv_salon_appointments')->group(function () {
        Route::post('inventory/customers',         [InventoryCustomerController::class, 'store']);
    });

    // ── The owner's money tools: debts from before the app, the monthly report with its target, and advice.
    Route::middleware('inv_perm:inv_view_credit,inv_manage_products')->group(function () {
        Route::get('inventory/opening-debts',                    [BusinessMoneyController::class, 'debts']);
        Route::post('inventory/opening-debts',                   [BusinessMoneyController::class, 'addDebt']);
        Route::post('inventory/opening-debts/{id}/payments',     [BusinessMoneyController::class, 'payDebt']);
        Route::get('inventory/opening-debts/{id}/payments',      [BusinessMoneyController::class, 'debtPayments']);
        Route::delete('inventory/opening-debts/{id}',            [BusinessMoneyController::class, 'deleteDebt']);
        Route::put('inventory/opening-debts/{id}',               [BusinessMoneyController::class, 'updateDebt']);
    });
    // the monthly report (the dashboard reads it too)
    Route::middleware('inv_perm:inv_view_monthly_report,inv_view_dashboard')->group(function () {
        Route::get('inventory/monthly-report',                  [BusinessMoneyController::class, 'report']);
        Route::get('inventory/monthly-report/lists',            [BusinessMoneyController::class, 'reportLists']);
        Route::get('inventory/sales/by-category',               [BusinessMoneyController::class, 'byCategory']);
        Route::get('inventory/advice',                           [BusinessMoneyController::class, 'advice']);
        Route::get('inventory/payment-references',               [BusinessMoneyController::class, 'paymentReferences']);
    });
    Route::middleware('inv_perm:inv_manage_settings')->group(function () {
        Route::put('inventory/monthly-target',                   [BusinessMoneyController::class, 'setTarget']);
    });

    // ── Salon units (vitengo: hair, nails, lashes, makeup, spa, the salon as a whole ...): each expense and each service / product
    // belongs to one, so the owner sees what each unit brought in, spent and earned. The list is for whoever records either.
    Route::middleware('inv_perm:inv_view_expenses,inv_manage_expenses,inv_view_products,inv_manage_products')->group(function () {
        Route::get('inventory/salon/departments', [\App\Http\Controllers\API\Inventory\SalonDepartmentController::class, 'index']);
    });
    Route::middleware('inv_perm:inv_manage_settings')->group(function () {
        Route::post('inventory/salon/departments', [\App\Http\Controllers\API\Inventory\SalonDepartmentController::class, 'store']);
        Route::put('inventory/salon/departments/{id}', [\App\Http\Controllers\API\Inventory\SalonDepartmentController::class, 'update'])->whereNumber('id');
    });
    Route::middleware('inv_perm:inv_manage_products')->group(function () {
        Route::post('inventory/salon/departments/{id}/assign', [\App\Http\Controllers\API\Inventory\SalonDepartmentController::class, 'assign'])->whereNumber('id');
    });
    Route::middleware('inv_perm:inv_view_reports,inv_salon_money')->group(function () {
        Route::get('inventory/salon/departments/report', [\App\Http\Controllers\API\Inventory\SalonDepartmentController::class, 'report'])->middleware('salon_module:inv_salon_money');
    });
    // the web's "All service details" / "All goods details": sales, expenses (the Shop unit's are the goods') and cash in hand
    Route::middleware('inv_perm:inv_view_kind_details')->group(function () {
        Route::get('inventory/salon/kind-details', [\App\Http\Controllers\API\Inventory\SalonDepartmentController::class, 'kindDetails']);
    });

    // ── Salon: stylists, client history, "come back" reminders (see SalonController). It runs on the sales
    // engine, so these use the same permissions: whoever may sell may look a client up and note them down.
    Route::middleware('inv_perm:inv_manage_products,inv_create_sales,inv_view_credit,inv_salon_appointments')->group(function () {
        Route::get('inventory/salon/staff',                [SalonController::class, 'staff']);
        Route::post('inventory/salon/clients/{id}/link',   [\App\Http\Controllers\API\Inventory\SalonPortalController::class, 'link']);
        Route::get('inventory/salon/services/{id}/usual-goods', [SalonSetupController::class, 'usualGoods']);
        Route::get('inventory/salon/settings',             [SalonController::class, 'settings']);
        Route::get('inventory/salon/clients/overview',     [SalonClientController::class, 'overview']);
        Route::get('inventory/salon/clients/{id}/history', [SalonController::class, 'clientHistory']);
        Route::get('inventory/salon/clients/{id}/photos',  [SalonClientController::class, 'photos']);
        Route::get('inventory/salon/clients/{id}/loyalty', [SalonPerksController::class, 'loyalty']);
        Route::get('inventory/salon/clients/{id}/packages', [SalonPerksController::class, 'packages']);
        Route::get('inventory/salon/loyalty/settings',     [SalonPerksController::class, 'loyaltySettings']);
        Route::get('inventory/salon/vouchers/check',       [SalonPerksController::class, 'checkVoucher']);
        Route::get('inventory/salon/vouchers',             [SalonPerksController::class, 'vouchers']);
        Route::post('inventory/salon/vouchers',            [SalonPerksController::class, 'storeVoucher']);
        Route::match(['put', 'patch'], 'inventory/salon/vouchers/{id}', [SalonPerksController::class, 'updateVoucher']);
        Route::delete('inventory/salon/vouchers/{id}',     [SalonPerksController::class, 'destroyVoucher']);
        Route::put('inventory/salon/loyalty/settings',     [SalonPerksController::class, 'saveLoyaltySettings']);
        Route::post('inventory/salon/clients/{id}/loyalty/adjust', [SalonPerksController::class, 'adjustLoyalty']);
        Route::post('inventory/salon/clients/{id}/photos', [SalonClientController::class, 'storePhoto']);
        Route::delete('inventory/salon/photos/{id}',       [SalonClientController::class, 'destroyPhoto']);
        Route::get('inventory/salon/campaigns',            [SalonClientController::class, 'campaigns']);
        // Equipment and its upkeep (the owner, managers and the stock manager: checked in the controller).
        // The owner's books and the walk-in queue, ready-made categories and the goods a service uses up.
        // Branches and the goods held in each work for a shop or depot too (the same controllers, without "salon" in the address).
        Route::get('inventory/branch-stock',               [SalonBranchStockController::class, 'index'])->middleware('salon_module:inv_salon_branch_stock');
        Route::post('inventory/branch-stock/transfer',     [SalonBranchStockController::class, 'transfer'])->middleware('salon_module:inv_salon_branch_stock');
        Route::put('inventory/branch-stock/level',         [SalonBranchStockController::class, 'level'])->middleware('salon_module:inv_salon_branch_stock');
        Route::get('inventory/branch-stock/transfers',     [SalonBranchStockController::class, 'transfers'])->middleware('salon_module:inv_salon_branch_stock');
        Route::get('inventory/salon/branch-stock',         [SalonBranchStockController::class, 'index'])->middleware('salon_module:inv_salon_branch_stock');
        Route::post('inventory/salon/branch-stock/transfer', [SalonBranchStockController::class, 'transfer'])->middleware('salon_module:inv_salon_branch_stock');
        Route::put('inventory/salon/branch-stock/level',   [SalonBranchStockController::class, 'level'])->middleware('salon_module:inv_salon_branch_stock');
        Route::get('inventory/salon/branch-stock/transfers', [SalonBranchStockController::class, 'transfers'])->middleware('salon_module:inv_salon_branch_stock');
        Route::get('inventory/salon/reports',              [SalonReportsController::class, 'index'])->middleware('salon_module:inv_salon_reports');
        Route::get('inventory/salon/cashbook',             [SalonBooksController::class, 'cashbook'])->middleware('salon_module:inv_salon_cashbook');
        Route::post('inventory/salon/cashbook/moves',      [SalonBooksController::class, 'storeMove'])->middleware('salon_module:inv_salon_cashbook');
        Route::delete('inventory/salon/cashbook/moves/{id}', [SalonBooksController::class, 'destroyMove'])->middleware('salon_module:inv_salon_cashbook');
        Route::post('inventory/salon/cashbook/counts',     [SalonBooksController::class, 'storeCount'])->middleware('salon_module:inv_salon_cashbook');
        Route::get('inventory/salon/analytics',            [SalonBooksController::class, 'analytics'])->middleware('salon_module:inv_salon_insights');
        Route::get('inventory/salon/queue',                [SalonQueueController::class, 'index'])->middleware('salon_module:inv_salon_walkins');
        Route::post('inventory/salon/queue',               [SalonQueueController::class, 'store'])->middleware('salon_module:inv_salon_walkins');
        Route::post('inventory/salon/queue/{id}/status',   [SalonQueueController::class, 'status'])->middleware('salon_module:inv_salon_walkins');
        Route::post('inventory/salon/category-presets',    [SalonSetupController::class, 'presets']);
        Route::get('inventory/salon/services/{id}/materials', [SalonSetupController::class, 'materials']);
        Route::put('inventory/salon/services/{id}/materials', [SalonSetupController::class, 'saveMaterials']);
        Route::get('inventory/salon/materials-usage',      [SalonSetupController::class, 'usage']);
        // Branches: everyone sees the list; the owner and managers change it (checked in the controller).
        Route::get('inventory/branches',                   [SalonBranchController::class, 'index']);
        Route::post('inventory/branches',                  [SalonBranchController::class, 'store']);
        Route::match(['put', 'patch'], 'inventory/branches/{id}', [SalonBranchController::class, 'update']);
        Route::delete('inventory/branches/{id}',           [SalonBranchController::class, 'destroy']);
        Route::get('inventory/branch-team',                [\App\Http\Controllers\API\Inventory\BranchTeamController::class, 'index']);
        Route::put('inventory/branch-team/{staffId}',      [\App\Http\Controllers\API\Inventory\BranchTeamController::class, 'assign']);
        Route::get('inventory/branch-sales',               [\App\Http\Controllers\API\Inventory\BranchTeamController::class, 'sales'])->middleware('salon_module:inv_salon_branch_sales');
        Route::get('inventory/salon/branches',             [SalonBranchController::class, 'index']);
        Route::post('inventory/salon/branches',            [SalonBranchController::class, 'store']);
        Route::match(['put', 'patch'], 'inventory/salon/branches/{id}', [SalonBranchController::class, 'update']);
        Route::delete('inventory/salon/branches/{id}',     [SalonBranchController::class, 'destroy']);
        Route::get('inventory/salon/equipment',            [SalonEquipmentController::class, 'index'])->middleware('salon_module:inv_salon_equipment');
        Route::post('inventory/salon/equipment',           [SalonEquipmentController::class, 'store'])->middleware('salon_module:inv_salon_equipment');
        Route::match(['put', 'patch'], 'inventory/salon/equipment/{id}', [SalonEquipmentController::class, 'update'])->middleware('salon_module:inv_salon_equipment');
        Route::delete('inventory/salon/equipment/{id}',    [SalonEquipmentController::class, 'destroy'])->middleware('salon_module:inv_salon_equipment');
        Route::get('inventory/salon/equipment/{id}/logs',  [SalonEquipmentController::class, 'logs'])->middleware('salon_module:inv_salon_equipment');
        Route::post('inventory/salon/equipment/{id}/logs', [SalonEquipmentController::class, 'addLog'])->middleware('salon_module:inv_salon_equipment');
        // Reports as a PDF or a CSV (the owner, managers and accountants: checked in the controller).
        Route::get('inventory/salon/export/{type}',        [SalonExportController::class, 'export'])->middleware('salon_module:inv_salon_export');
        Route::get('inventory/salon/feedback',             [SalonFeedbackController::class, 'index'])->middleware('salon_module:inv_salon_feedback');
        Route::post('inventory/salon/feedback',            [SalonFeedbackController::class, 'store'])->middleware('salon_module:inv_salon_feedback');
        Route::post('inventory/salon/feedback/{id}/resolve', [SalonFeedbackController::class, 'resolve'])->middleware('salon_module:inv_salon_feedback');
        Route::post('inventory/salon/campaigns',           [SalonClientController::class, 'sendCampaign']);
        Route::get('inventory/salon/rebook/due',           [SalonController::class, 'rebookDue'])->middleware('salon_module:inv_salon_rebook');
        // The diary: whoever may sell may look at it and book.
        Route::get('inventory/salon/appointments',         [AppointmentController::class, 'index'])->middleware('salon_module:inv_salon_appointments');
        Route::post('inventory/salon/appointments',        [AppointmentController::class, 'store'])->middleware('salon_module:inv_salon_appointments');
        Route::match(['put', 'patch'], 'inventory/salon/appointments/{id}', [AppointmentController::class, 'update'])->middleware('salon_module:inv_salon_appointments');
        Route::post('inventory/salon/appointments/{id}/status', [AppointmentController::class, 'status'])->middleware('salon_module:inv_salon_appointments');
        // People at work: attendance, days off and the cash of each shift. A person sees only their own; the owner
        // and managers see everyone's (checked in the controller).
        Route::get('inventory/salon/days-off/requests',    [SalonStaffController::class, 'dayOffRequests'])->middleware('salon_module:inv_salon_team');
        Route::post('inventory/salon/days-off/requests',   [SalonStaffController::class, 'requestDayOff'])->middleware('salon_module:inv_salon_team');
        Route::post('inventory/salon/days-off/requests/{id}/decision', [SalonStaffController::class, 'decideDayOffRequest'])->middleware('salon_module:inv_salon_team');
        Route::get('inventory/salon/days-off',             [SalonStaffController::class, 'daysOff'])->middleware('salon_module:inv_salon_team');
        Route::post('inventory/salon/days-off',            [SalonStaffController::class, 'storeDayOff'])->middleware('salon_module:inv_salon_team');
        Route::delete('inventory/salon/days-off/{id}',     [SalonStaffController::class, 'destroyDayOff'])->middleware('salon_module:inv_salon_team');
        Route::get('inventory/salon/shifts',               [SalonStaffController::class, 'shifts'])->middleware('salon_module:inv_salon_team');
        Route::get('inventory/salon/shifts/current',       [SalonStaffController::class, 'currentShift'])->middleware('salon_module:inv_salon_team');
        Route::post('inventory/salon/shifts/open',         [SalonStaffController::class, 'openShift'])->middleware('salon_module:inv_salon_team');
        Route::post('inventory/salon/shifts/{id}/close',   [SalonStaffController::class, 'closeShift'])->middleware('salon_module:inv_salon_team');
    });
    // Attendance (start/finish work from one's own approved phone) is for EVERY service that has staff: the salon and the shop or depot.
    // It has its own group, so it never depends on a right that has nothing to do with it (a shop's viewer can still start work), and the
    // administrator's four rights are enforced in both services (attendance_right), the books being split by service as everywhere else.
    Route::group([], function () {
            Route::get('inventory/salon/attendance',           [SalonStaffController::class, 'attendance'])->middleware('salon_module:inv_salon_team');
            Route::get('inventory/salon/attendance/today',     [SalonStaffController::class, 'attendanceToday'])->middleware('salon_module:inv_salon_team');
            // Attendance from one's own approved device: the person's side (rate limited) and the administrator's.
            Route::get('inventory/salon/attendance/device',    [\App\Http\Controllers\API\Inventory\SalonDeviceController::class, 'mine'])->middleware('salon_module:inv_salon_team');
            Route::post('inventory/salon/attendance/device/enroll', [\App\Http\Controllers\API\Inventory\SalonDeviceController::class, 'enroll'])->middleware(['salon_module:inv_salon_team', 'throttle:6,1,device-enroll']);
            Route::post('inventory/salon/attendance/challenge', [\App\Http\Controllers\API\Inventory\SalonDeviceController::class, 'challenge'])->middleware(['salon_module:inv_salon_team', 'throttle:30,1,device-challenge']);
            Route::post('inventory/salon/attendance/verify',   [\App\Http\Controllers\API\Inventory\SalonDeviceController::class, 'verify'])->middleware(['salon_module:inv_salon_team', 'throttle:30,1,device-verify']);
            // Four rights, so a business admin can hand out exactly what they mean to: the phones, the offices and places, the log, the on/off switch.
            Route::middleware('attendance_right:inv_salon_devices')->prefix('inventory/salon/attendance/admin')->group(function () {
                Route::get('devices',                 [\App\Http\Controllers\API\Inventory\SalonDeviceController::class, 'devices']);
                Route::post('devices/{id}/decision',  [\App\Http\Controllers\API\Inventory\SalonDeviceController::class, 'decide']);
            });
            Route::middleware('attendance_right:inv_salon_attendance_log')->prefix('inventory/salon/attendance/admin')->group(function () {
                Route::get('checks',                  [\App\Http\Controllers\API\Inventory\SalonDeviceController::class, 'checks']);
                Route::post('checks/{id}/acknowledge', [\App\Http\Controllers\API\Inventory\SalonDeviceController::class, 'acknowledge']);
            });
            Route::middleware('attendance_right:inv_salon_offices')->prefix('inventory/salon/attendance/admin')->group(function () {
                Route::get('offices',                 [\App\Http\Controllers\API\Inventory\SalonDeviceController::class, 'offices']);
                Route::post('offices',                [\App\Http\Controllers\API\Inventory\SalonDeviceController::class, 'storeOffice']);
                Route::put('offices/{id}',            [\App\Http\Controllers\API\Inventory\SalonDeviceController::class, 'updateOffice']);
                Route::put('offices/{id}/staff',      [\App\Http\Controllers\API\Inventory\SalonDeviceController::class, 'setOfficeStaff']);
                Route::put('offices/{id}/staff/{userId}/place',    [\App\Http\Controllers\API\Inventory\SalonDeviceController::class, 'setPersonPlace']);
                Route::delete('offices/{id}/staff/{userId}/place', [\App\Http\Controllers\API\Inventory\SalonDeviceController::class, 'clearPersonPlace']);
            });
            Route::middleware('attendance_right:inv_salon_attendance_policy')->prefix('inventory/salon/attendance/admin')->group(function () {
                Route::get('policy',                  [\App\Http\Controllers\API\Inventory\SalonDeviceController::class, 'policy']);
                Route::put('policy',                  [\App\Http\Controllers\API\Inventory\SalonDeviceController::class, 'savePolicy']);
            });
            Route::post('inventory/salon/attendance/clock-in', [SalonStaffController::class, 'clockIn'])->middleware('salon_module:inv_salon_team');
            Route::post('inventory/salon/attendance/clock-out', [SalonStaffController::class, 'clockOut'])->middleware('salon_module:inv_salon_team');
    });
    Route::middleware('inv_perm:inv_manage_products,inv_create_sales,inv_salon_appointments')->group(function () {
        // PUT as well as PATCH: the app's HTTP client has PUT, and this changes only the two fields it is given.
        Route::match(['put', 'patch'], 'inventory/salon/clients/{id}', [SalonController::class, 'updateClient']);
    });
    // Results per stylist: the owner and managers see everyone, a stylist only their own line.
    Route::middleware('inv_perm:inv_view_reports,inv_view_dashboard,inv_create_sales,inv_salon_stylists')->group(function () {
        Route::get('inventory/salon/stylists',             [SalonController::class, 'stylists'])->middleware('salon_module:inv_salon_stylists');
        Route::get('inventory/salon/stylist-targets',      [\App\Http\Controllers\API\Inventory\StylistTargetController::class, 'show'])->middleware('salon_module:inv_salon_stylists');
        Route::put('inventory/salon/stylist-targets',      [\App\Http\Controllers\API\Inventory\StylistTargetController::class, 'save'])->middleware('salon_module:inv_salon_stylists');
        Route::get('inventory/salon/stylists/{staffId}/transactions', [SalonController::class, 'stylistTransactions'])->middleware('salon_module:inv_salon_stylists');
        Route::get('inventory/salon/services',             [SalonController::class, 'serviceSales']);
        // Profit and loss, the dashboard figures and payroll: the owner and managers only (checked in the controller too).
        Route::get('inventory/salon/profit-loss',          [SalonMoneyController::class, 'profitLoss'])->middleware('salon_module:inv_salon_money');
        Route::get('inventory/salon/overview',             [SalonMoneyController::class, 'overview']);
        Route::get('inventory/salon/staff-profiles',       [SalonMoneyController::class, 'profiles'])->middleware('salon_module:inv_salon_schedule,inv_salon_payroll');
        Route::get('inventory/salon/payroll',              [SalonMoneyController::class, 'payroll'])->middleware('salon_module:inv_salon_payroll');
        Route::get('inventory/salon/payouts',              [SalonMoneyController::class, 'payouts'])->middleware('salon_module:inv_salon_payroll');
        // Late in/out: services kept out of the business, paid to the staff (the owner and managers; checked in the controller too).
        Route::get('inventory/salon/late',                 [\App\Http\Controllers\API\Inventory\SalonLateController::class, 'index'])->middleware('salon_module:inv_salon_payroll,inv_view_cash');
        Route::get('inventory/salon/late/staff/{staffId}', [\App\Http\Controllers\API\Inventory\SalonLateController::class, 'staff'])->middleware('salon_module:inv_salon_payroll,inv_view_cash');
        // paying staff out of it, taking a payment back, cancelling a line: the owner and the accountant (checked in the controller too)
        Route::post('inventory/salon/late/payments',       [\App\Http\Controllers\API\Inventory\SalonLateController::class, 'pay'])->middleware('salon_module:inv_salon_payroll,inv_view_cash');
        Route::delete('inventory/salon/late/payments/{id}', [\App\Http\Controllers\API\Inventory\SalonLateController::class, 'destroyPayment'])->whereNumber('id')->middleware('salon_module:inv_salon_payroll,inv_view_cash');
        Route::post('inventory/salon/late/entries/{id}/cancel', [\App\Http\Controllers\API\Inventory\SalonLateController::class, 'cancel'])->whereNumber('id')->middleware('salon_module:inv_salon_payroll,inv_view_cash');
    });
    Route::middleware('inv_perm:inv_manage_settings')->group(function () {
        Route::put('inventory/salon/settings',             [SalonController::class, 'updateSettings']);
        Route::match(['put', 'patch'], 'inventory/salon/staff-profiles/{staffId}', [SalonMoneyController::class, 'saveProfile'])->middleware('salon_module:inv_salon_schedule,inv_salon_payroll');
        Route::post('inventory/salon/payouts',             [SalonMoneyController::class, 'storePayout'])->middleware('salon_module:inv_salon_payroll');
        Route::delete('inventory/salon/payouts/{id}',      [SalonMoneyController::class, 'destroyPayout'])->middleware('salon_module:inv_salon_payroll');
    });

    // ── Product units & pricing ───────────────────────────────────────────────
    Route::middleware('inv_perm:inv_view_products')->group(function () {
        Route::get('inventory/products/{productId}/units', [InventoryProductUnitController::class, 'index']);
        Route::get('inventory/products/{product}/units',   [InventoryProductUnitController::class, 'index']);
        Route::get('inventory/products/{productId}/units/{unitId}/price-history', [InventoryProductUnitController::class, 'priceHistory']);
        Route::get('inventory/products/{product}/units/{unit}/price-history',     [InventoryProductUnitController::class, 'priceHistory']);
    });
    Route::middleware('inv_perm:inv_manage_products')->group(function () {
        Route::post('inventory/products/{productId}/units',              [InventoryProductUnitController::class, 'store']);
        Route::put('inventory/products/{productId}/units/{unitId}',      [InventoryProductUnitController::class, 'update']);
        Route::delete('inventory/products/{productId}/units/{unitId}',   [InventoryProductUnitController::class, 'destroy']);
        Route::post('inventory/products/{productId}/units/{unitId}/price',[InventoryProductUnitController::class, 'setPrice']);
        Route::post('inventory/products/{product}/units',                [InventoryProductUnitController::class, 'store']);
        Route::put('inventory/products/{product}/units/{unit}',          [InventoryProductUnitController::class, 'update']);
        Route::delete('inventory/products/{product}/units/{unit}',       [InventoryProductUnitController::class, 'destroy']);
        Route::post('inventory/products/{product}/units/{unit}/price',   [InventoryProductUnitController::class, 'setPrice']);
    });

    // ── Stock management (inv_manage_stock) ───────────────────────────────────
    Route::middleware('inv_perm:inv_manage_stock')->group(function () {
        Route::get('inventory/stock-movements',   [InventoryStockMovementController::class, 'index']);
        Route::get('stock-movements',             [InventoryStockMovementController::class, 'index']);
        Route::post('inventory/stock-movements',  [InventoryStockMovementController::class, 'store']);
        Route::post('stock-movements',            [InventoryStockMovementController::class, 'store']);
        Route::get('inventory/batches',           [InventoryBatchController::class, 'index']);
        Route::post('inventory/batches',          [InventoryBatchController::class, 'store']);
        Route::put('inventory/batches/{id}',      [InventoryBatchController::class, 'update']);
        Route::get('inventory/expiry-summary',    [InventoryBatchController::class, 'expirySummary']);
        Route::get('inventory/stock-counts',              [InventoryStockCountController::class, 'index']);
        Route::post('inventory/stock-counts',             [InventoryStockCountController::class, 'store']);
        Route::get('inventory/stock-counts/{id}',         [InventoryStockCountController::class, 'show']);
        Route::post('inventory/stock-counts/{id}/lines',  [InventoryStockCountController::class, 'saveLine']);
        Route::delete('inventory/stock-counts/{id}/lines/{line}', [InventoryStockCountController::class, 'deleteLine']);
        Route::post('inventory/stock-counts/{id}/post',   [InventoryStockCountController::class, 'post']);
        Route::post('inventory/stock-counts/{id}/cancel', [InventoryStockCountController::class, 'cancel']);
        Route::post('inventory/write-offs/{id}/decide', [InventoryWriteOffController::class, 'decide']);
        // Barcodes: generate needs manage_stock; resolve/labels only need view_products (above)
        Route::post('inventory/barcodes',        [InventoryBarcodeController::class, 'generate']);
    });
    // Reporting damage doesn't need full stock-management rights -- a narrower
    // inv_report_damage permission (e.g. sales_officer) can submit/view
    // write-offs alongside inv_manage_stock holders, but approving them
    // (above) stays exclusive to inv_manage_stock so nobody can self-approve
    // their own damage report.
    Route::middleware('inv_perm:inv_manage_stock,inv_report_damage')->group(function () {
        Route::get('inventory/write-offs',  [InventoryWriteOffController::class, 'index']);
        Route::post('inventory/write-offs', [InventoryWriteOffController::class, 'store']);
    });
    Route::middleware('inv_perm:inv_view_products')->group(function () {
        Route::get('inventory/barcodes/resolve', [InventoryBarcodeController::class, 'resolve']);
        Route::post('inventory/barcodes/labels', [InventoryBarcodeController::class, 'labels']);
    });

    // ── Sales (inv_create_sales / inv_manage_sales) ───────────────────────────
    Route::middleware('inv_perm:inv_create_sales')->group(function () {
        Route::get('inventory/kpis',                    [InventorySalesController::class, 'kpis']);
        Route::get('inventory/sales/monthly-chart',     [InventorySalesController::class, 'monthlyChart']);
        Route::get('inventory/sales/summary',           [InventorySalesController::class, 'summary']);
        Route::get('inventory/sales-officers',          [InventorySalesController::class, 'officers']);
        Route::get('inventory/sales',          [InventorySalesController::class, 'index']);
        Route::get('sales',                    [InventorySalesController::class, 'index']);
        Route::get('inventory/sales/{id}',     [InventorySalesController::class, 'show']);
        Route::get('sales/{id}',               [InventorySalesController::class, 'show']);
        Route::post('inventory/sales',         [InventorySalesController::class, 'store']);
        Route::post('sales',                   [InventorySalesController::class, 'store']);
        Route::post('inventory/sales/{id}/payments', [InventorySalesController::class, 'recordPayment']);
        Route::get('inventory/parked-sales',           [InventoryPosController::class, 'parkedSales']);
        Route::post('inventory/parked-sales',          [InventoryPosController::class, 'parkSale']);
        Route::post('inventory/parked-sales/{id}/resume',  [InventoryPosController::class, 'resumeParkedSale']);
        Route::delete('inventory/parked-sales/{id}',       [InventoryPosController::class, 'discardParkedSale']);
        Route::get('inventory/returns',        [InventoryPosController::class, 'returns']);
        Route::post('inventory/returns',       [InventoryPosController::class, 'storeReturn']);
        Route::get('inventory/discount-check', [InventoryPosController::class, 'checkDiscount']);
    });
    // Deleting a sale is its own right (the owner's); the accountant asks for it with a comment instead (a request at inventory/returns).
    Route::middleware('inv_perm:inv_cancel_sales')->group(function () {
        Route::post('inventory/sales/{id}/cancel',      [InventorySalesController::class, 'cancel']);
        // A discount after the sale (the client was not happy): money already booked, so the same right as deleting a sale.
        Route::post('inventory/sales/{id}/discount',    [InventorySalesController::class, 'discount']);
    });
    // Approving or turning down such a request: the right for what it asks (checked again in the controller).
    Route::middleware('inv_perm:inv_cancel_sales,inv_return_sales')->group(function () {
        Route::post('inventory/returns/{id}/decide',    [InventoryPosController::class, 'decideReturn']);
    });
    Route::middleware('inv_perm:inv_manage_sales')->group(function () {
        Route::put('inventory/sales/{id}',              [InventorySalesController::class, 'update']);
        // How a sale already made was paid (the way and the amount of each payment): the owner, the admin and the accountant
        Route::put('inventory/sales/{id}/payments',     [InventorySalesController::class, 'updatePayments']);
        // Services or goods added to a bill already made (the client came back for more), salon only
        Route::post('inventory/sales/{id}/items',       [InventorySalesController::class, 'addItems']);
        Route::get('inventory/dispatches',              [InventoryDispatchController::class, 'index']);
        Route::get('inventory/dispatches/{id}',         [InventoryDispatchController::class, 'show']);
        Route::post('inventory/dispatches',             [InventoryDispatchController::class, 'store']);
        Route::post('inventory/dispatches/{id}/reconcile', [InventoryDispatchController::class, 'reconcile']);
    });

    // ── Reminders (inv_view_reminders) ────────────────────────────────────────
    Route::middleware('inv_perm:inv_view_reminders')->group(function () {
        Route::get('inventory/reminders',              [InventoryReminderController::class, 'index']);
        Route::put('inventory/reminders/{id}/done',    [InventoryReminderController::class, 'markDone']);
        Route::put('inventory/reminders/{id}/snooze',  [InventoryReminderController::class, 'snooze']);
    });

    // ── Purchasing / Supply chain (inv_view_purchasing) ───────────────────────
    Route::middleware('inv_perm:inv_view_purchasing')->group(function () {
        Route::get('inventory/suppliers',            [InventoryPurchasingController::class, 'suppliers']);
        Route::post('inventory/suppliers',           [InventoryPurchasingController::class, 'storeSupplier']);
        Route::put('inventory/suppliers/{id}',       [InventoryPurchasingController::class, 'updateSupplier']);
        Route::delete('inventory/suppliers/{id}',    [InventoryPurchasingController::class, 'destroySupplier']);
        Route::get('inventory/purchase-orders',     [InventoryPurchasingController::class, 'purchaseOrders']);
        Route::get('inventory/purchase-orders/{id}',[InventoryPurchasingController::class, 'showPurchaseOrder']);
        Route::post('inventory/purchase-orders',               [InventoryPurchasingController::class, 'storePurchaseOrder']);
        Route::post('inventory/purchase-orders/{id}/status',   [InventoryPurchasingController::class, 'setPurchaseOrderStatus']);
        Route::get('inventory/goods-receipts',      [InventoryPurchasingController::class, 'goodsReceipts']);
        Route::post('inventory/goods-receipts',     [InventoryPurchasingController::class, 'receiveGoods']);
        Route::get('inventory/supplier-invoices',   [InventoryPurchasingController::class, 'supplierInvoices']);
        Route::post('inventory/supplier-payments',  [InventoryPurchasingController::class, 'paySupplier']);
    });

    // ── Credit / Customers (inv_view_credit) ──────────────────────────────────
    Route::middleware('inv_perm:inv_view_credit')->group(function () {
        Route::get('inventory/credit/customers',            [InventoryCreditController::class, 'customers']);
        Route::put('inventory/credit/customers/{id}',       [InventoryCreditController::class, 'updateCredit']);
        Route::get('inventory/credit/customers/{id}/check', [InventoryCreditController::class, 'creditCheck']);
        Route::get('inventory/credit/customers/{id}/statement', [InventoryCreditController::class, 'statement']);
        // The old debt, the new debt and the total of both, with what was paid on each.
        Route::get('inventory/credit/customers/{id}/debt-summary', [InventoryCreditController::class, 'debtSummary']);
        // The whole account of one customer on one page, with every payment.
        Route::get('inventory/credit/customers/{id}/account', [InventoryCreditController::class, 'account']);
        Route::get('inventory/credit/customers/{id}/report', [InventoryCreditController::class, 'report']);
        // The owner reminds a customer by text of what they owe.
        Route::post('inventory/credit/customers/{id}/remind', [InventoryCreditController::class, 'remind']);
        Route::get('inventory/credit/debtors-ageing',       [InventoryCreditController::class, 'debtorsAgeing']);
    });

    // ── Daily Cash (inv_view_cash) ────────────────────────────────────────────
    Route::middleware('inv_perm:inv_view_cash')->group(function () {
        Route::post('inventory/payments',                    [InventoryCashController::class, 'receivePayment']);
        Route::get('inventory/cash-sessions',                [InventoryCashController::class, 'sessions']);
        Route::post('inventory/cash-sessions',               [InventoryCashController::class, 'openSession']);
        Route::get('inventory/cash-sessions/{id}',           [InventoryCashController::class, 'sessionSummary']);
        Route::post('inventory/cash-sessions/{id}/expenses', [InventoryCashController::class, 'addExpense']);
        Route::post('inventory/cash-sessions/{id}/close',    [InventoryCashController::class, 'closeSession']);
    });

    // ── Crates & Empties (inv_view_crates) ────────────────────────────────────
    Route::middleware('inv_perm:inv_view_crates')->group(function () {
        Route::get('inventory/crate-types',       [InventoryCrateController::class, 'types']);
        Route::get('inventory/crate-movements',   [InventoryCrateController::class, 'movements']);
        Route::post('inventory/crate-movements',  [InventoryCrateController::class, 'move']);
        Route::get('inventory/crate-balances',    [InventoryCrateController::class, 'customerBalances']);
        Route::get('inventory/crate-position',    [InventoryCrateController::class, 'depotPosition']);
    });

    // Crate types and the security deposit charged per crate are depot configuration,
    // so changing them needs the settings permission, not just access to crates.
    Route::middleware('inv_perm:inv_manage_settings')->group(function () {
        Route::post('inventory/crate-types',        [InventoryCrateController::class, 'storeType']);
        Route::put('inventory/crate-types/{id}',    [InventoryCrateController::class, 'updateType']);
        Route::delete('inventory/crate-types/{id}', [InventoryCrateController::class, 'destroyType']);
    });

    // ── Reports (inv_view_reports) ────────────────────────────────────────────
    Route::middleware('inv_perm:inv_view_reports')->group(function () {
        Route::get('inventory/reports',      [InventoryReportController::class, 'index']);
        Route::get('inventory/reports/{key}',[InventoryReportController::class, 'show']);
        Route::get('inventory/audit-log',    [InventoryAlertController::class, 'auditLog']);
    });

    // ── Expenses (inv_view_expenses / inv_manage_expenses) ────────────────────
    Route::middleware('inv_perm:inv_view_expenses')->group(function () {
        Route::get('inventory/expenses/summary',    [InventoryExpenseController::class, 'summary']);
        Route::get('inventory/expenses/categories', [InventoryExpenseController::class, 'categories']);
        Route::get('inventory/expenses',            [InventoryExpenseController::class, 'index']);
    });
    Route::middleware('inv_perm:inv_manage_expenses')->group(function () {
        Route::post('inventory/expenses',       [InventoryExpenseController::class, 'store']);
        Route::put('inventory/expenses/{id}',   [InventoryExpenseController::class, 'update']);
        Route::post('inventory/expenses/{id}/approval', [InventoryExpenseController::class, 'approval']);
        Route::post('inventory/expenses/{id}/receipt',  [InventoryExpenseController::class, 'receipt']);
        Route::delete('inventory/expenses/{id}',[InventoryExpenseController::class, 'destroy']);
    });

    // ── Depot Settings (inv_manage_settings) ──────────────────────────────────
    // Reading is needed to SELL (shop name/address/tax on the receipt, the
    // max-discount and tax limits at the POS), so anyone who can create sales
    // may read it. Only inv_manage_settings may change it.
    Route::middleware('inv_perm:inv_manage_settings,inv_create_sales')->group(function () {
        Route::get('inventory/settings',  [InventoryAlertController::class, 'settings']);
    });
    Route::middleware('inv_perm:inv_manage_settings')->group(function () {
        Route::put('inventory/settings',  [InventoryAlertController::class, 'updateSettings']);
        // The Trash: the owner and the admins look, restore, and remove for good (checked again in the controller)
        Route::get('inventory/trash',                          [\App\Http\Controllers\API\Inventory\TrashController::class, 'index']);
        Route::post('inventory/trash/{type}/{id}/restore',     [\App\Http\Controllers\API\Inventory\TrashController::class, 'restore']);
        Route::delete('inventory/trash/{type}/{id}',           [\App\Http\Controllers\API\Inventory\TrashController::class, 'remove']);
    });

    // ── Approval notifications (any authenticated user, own inbox only) ──────
    // (The Salon service uses the same inbox: its alerts about cash, spending and bookings arrive here.)
    Route::middleware('service:inventory,salon')->group(function () {
        Route::get('inventory/notifications',               [InventoryNotificationController::class, 'index']);
        Route::post('inventory/notifications/{id}/read',    [InventoryNotificationController::class, 'markRead']);
        Route::post('inventory/notifications/read-all',     [InventoryNotificationController::class, 'markAllRead']);
    });

    // Admin routes (Vehicle Owner/Admin only)
    Route::middleware(['role:admin', 'service:transport'])->group(function () {
        Route::prefix('admin')->group(function () {
            // Dashboard
            Route::get('dashboard', [AdminController::class, 'dashboard']);

            // Vehicle management
            Route::get('vehicles', [AdminController::class, 'getVehicles']);
            Route::post('vehicles', [AdminController::class, 'createVehicle']);
            Route::post('assign-driver', [AdminController::class, 'assignDriverToVehicle']);

            // Payment management
            Route::post('record-payment', [AdminController::class, 'recordPayment']);
            Route::get('payment-history', [AdminController::class, 'getPaymentHistory']);

            // Receipt management
            Route::post('generate-receipt', [AdminController::class, 'generateReceipt']);

            // Reminders/Notes
            Route::post('reminders', [AdminController::class, 'addReminder']);

            // Reports (admin view) - DISABLED - Using temporary routes instead
            // Route::prefix('reports')->group(function () {
            //     Route::get('dashboard', [ReportController::class, 'dashboard']);
            //     Route::get('revenue', [ReportController::class, 'revenue']);
            //     Route::get('expenses', [ReportController::class, 'expenses']);
            //     Route::get('profit-loss', [ReportController::class, 'profitLoss']);
            //     Route::get('device-performance', [ReportController::class, 'devicePerformance']);
            //     Route::post('export-pdf', [ReportController::class, 'exportPdf']);
            // });
        });
    });

    // Driver routes (Read-only view for drivers)
    Route::middleware(['role:driver', 'service:transport'])->group(function () {
        Route::prefix('driver')->group(function () {
            // Driver dashboard (read-only)
            Route::get('dashboard', [DriverViewController::class, 'dashboard']);
            Route::get('profile', [DriverViewController::class, 'getProfile']);

            // Payments summary (driver-authorized)
            Route::get('payments/summary', [DriverViewController::class, 'getPaymentsSummary']);

            // Payments list and history
            Route::get('payments', [DriverViewController::class, 'getPayments']);
            Route::get('payment-history', [DriverViewController::class, 'getPaymentHistory']);

            // Debts for driver
            Route::get('debts/records', [DriverViewController::class, 'getDebtRecords']);

            // View receipts
            Route::get('receipts', [DriverViewController::class, 'getReceipts']);

            // Submit payment request (for admin approval)
            Route::post('submit-payment-request', [DriverViewController::class, 'submitPaymentRequest']);

            // View reminders from admin
            Route::get('reminders', [DriverViewController::class, 'getReminders']);
        });
    });

    // Rental Service Module
    Route::prefix('rental')->middleware('service:rental')->group(function () {
        // Landlord & Admin routes
        Route::middleware(['role:admin,landlord'])->group(function () {
            // Branches of the rental business (offices, areas): properties belong to one, and everything on them follows.
            Route::prefix('branches')->group(function () {
                Route::get('', [\App\Http\Controllers\API\BusinessBranchController::class, 'index'])->defaults('service', 'rental');
                Route::post('', [\App\Http\Controllers\API\BusinessBranchController::class, 'store'])->defaults('service', 'rental');
                Route::put('{id}', [\App\Http\Controllers\API\BusinessBranchController::class, 'update'])->defaults('service', 'rental')->whereNumber('id');
                Route::delete('{id}', [\App\Http\Controllers\API\BusinessBranchController::class, 'destroy'])->defaults('service', 'rental')->whereNumber('id');
            });

            // Properties
            Route::prefix('properties')->group(function () {
                Route::get('', [PropertyController::class, 'index']);
                Route::get('stats', [PropertyController::class, 'stats']);
                Route::get('trashed', [PropertyController::class, 'trashed']);
                Route::post('', [PropertyController::class, 'store']);
                Route::get('{id}', [PropertyController::class, 'show']);
                Route::put('{id}', [PropertyController::class, 'update']);
                Route::delete('{id}', [PropertyController::class, 'destroy']);
                Route::post('{id}/restore', [PropertyController::class, 'restore']);
                Route::post('{id}/houses', [PropertyController::class, 'addHouse']);
                Route::get('{id}/houses', [HouseController::class, 'getByProperty']);
            });

            // Blocks
            Route::prefix('blocks')->group(function () {
                Route::get('{propertyId}', [BlockController::class, 'index']);
                Route::post('{propertyId}', [BlockController::class, 'store']);
                Route::get('block/{id}', [BlockController::class, 'show']);
                Route::put('block/{id}', [BlockController::class, 'update']);
                Route::delete('block/{id}', [BlockController::class, 'destroy']);
            });

            // Houses
            Route::prefix('houses')->group(function () {
                Route::get('', [HouseController::class, 'index']);
                Route::post('', [HouseController::class, 'store']);
                Route::get('{id}', [HouseController::class, 'show']);
                Route::put('{id}', [HouseController::class, 'update']);
                Route::delete('{id}', [HouseController::class, 'destroy']);
            });

            // Tenants
            Route::prefix('tenants')->group(function () {
                Route::get('', [TenantController::class, 'index']);
                Route::get('system', [TenantController::class, 'availableSystemTenants']);
                Route::get('{id}', [TenantController::class, 'show']);
                Route::post('onboard', [TenantController::class, 'onboard']);
                Route::put('{id}/status', [TenantController::class, 'updateStatus']);
                Route::delete('{id}', [TenantController::class, 'terminate']);
            });

            // Payments
            Route::prefix('payments')->group(function () {
                Route::get('', [BillingController::class, 'getPayments']);
                Route::post('record', [BillingController::class, 'recordPayment']);
            });

            // Receipts
            Route::prefix('receipts')->group(function () {
                Route::get('', [BillingController::class, 'getReceipts']);
                Route::get('{id}', [BillingController::class, 'getReceipt']);
                Route::post('{id}/dispatch', [BillingController::class, 'dispatchReceipt']);
            });

            // Reports
            Route::get('dashboard', [BillingController::class, 'getDashboard']);
            Route::get('reports/arrears', [BillingController::class, 'getArrears']);
            Route::get('reports/revenue', [BillingController::class, 'getRevenue']);
            Route::get('reports/occupancy', [BillingController::class, 'getOccupancy']);
            Route::get('reports/houses', [HouseController::class, 'index']);

            // Caretakers
            Route::prefix('caretakers')->group(function () {
                Route::get('', [CaretakerController::class, 'index']);
                Route::post('', [CaretakerController::class, 'store']);
                Route::put('{id}', [CaretakerController::class, 'update']);
                Route::delete('{id}', [CaretakerController::class, 'destroy']);
                Route::post('{id}/assign', [CaretakerController::class, 'assignProperties']);
            });

            // Lease Agreements
            Route::prefix('agreements')->group(function () {
                Route::get('', [AgreementController::class, 'index']);
                Route::get('expiring', [AgreementController::class, 'getExpiring']);
                Route::post('', [AgreementController::class, 'store']);
                Route::get('{id}', [AgreementController::class, 'show']);
                Route::post('{id}/renew', [AgreementController::class, 'renew']);
                Route::post('{id}/terminate', [AgreementController::class, 'terminate']);
                Route::post('{id}/documents', [AgreementController::class, 'uploadDocument']);
            });
        });

        // Shared Maintenance Routes (Landlords, Tenants, Caretakers, Vendors)
        Route::middleware(['role:admin,landlord,caretaker,tenant,vendor'])->prefix('maintenance')->group(function () {
            // View/Create Requests & Vendors
            Route::get('requests', [MaintenanceController::class, 'index']);
            Route::post('requests', [MaintenanceController::class, 'store']);
            Route::get('requests/{id}', [MaintenanceController::class, 'show']);
            Route::get('vendors', [MaintenanceController::class, 'getVendors']);

            // Vendors and management can update status
            Route::put('requests/{id}/status', [MaintenanceController::class, 'updateStatus'])->middleware('role:admin,landlord,vendor');

            // Marketplace and Roster functionality (Landlords only)
            Route::middleware(['role:admin,landlord,caretaker'])->group(function () {
                Route::get('marketplace/vendors', [MaintenanceController::class, 'getMarketplaceVendors']);
                Route::post('vendors/{id}/save', [MaintenanceController::class, 'saveToRoster']);
                Route::post('vendors/{id}/remove', [MaintenanceController::class, 'removeFromRoster']);
            });

            // Strictly restricted management routes
            Route::middleware(['role:admin,landlord'])->group(function () {
                Route::post('requests/{id}/assign', [MaintenanceController::class, 'assign']);

                Route::post('vendors', [MaintenanceController::class, 'storeVendor']);

                Route::get('preventive', [MaintenanceController::class, 'getPreventive']);
                Route::post('preventive', [MaintenanceController::class, 'storePreventive']);
            });
        });

        // Tenant self-service routes (admins/landlords can preview empty views safely)
        Route::middleware(['role:tenant,admin,landlord'])->group(function () {
            Route::get('tenant/bills', [TenantController::class, 'myBills']);
            Route::get('tenant/payments', [TenantController::class, 'myPayments']);
            Route::get('tenant/receipts', [TenantController::class, 'myReceipts']);
        });

        // Common routes (Landlord, Caretaker, Tenant)
        Route::middleware(['role:admin,landlord,caretaker,tenant'])->group(function () {
            Route::get('billing/bills', [BillingController::class, 'getBills']);
        });
    });


    // Common routes (all authenticated users)
    Route::prefix('common')->group(function () {
        // Basic user info
        Route::get('profile', [AuthController::class, 'user']);
    });
});

// Health check route
Route::get('health', function () {
    // No PHP or framework version here: this is public, and it is nobody's business what the server runs.
    return response()->json([
        'status' => 'success',
        'message' => '3 in One API is running',
        'timestamp' => now()->toISOString(),
        'version' => config('app.api_version'),
        'server_time' => date('Y-m-d H:i:s'),
    ]);
});

// Removed testing and debug routes for production

// Fallback route for undefined API endpoints
Route::fallback(function () {
    return response()->json([
        'status' => 'error',
        'message' => 'API endpoint not found',
        'requested_url' => request()->fullUrl(),
        'available_endpoints' => [
            'GET /api/health',
            'GET /api/test',
            'GET /api/debug',
            'POST /api/auth/login',
            'POST /api/auth/forgot-password',
            'POST /api/auth/reset-password',
        ],
    ], 404);
});
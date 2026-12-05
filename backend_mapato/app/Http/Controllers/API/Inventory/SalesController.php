<?php

namespace App\Http\Controllers\API\Inventory;

use App\Services\Inventory\AuditTrail;
use App\Services\Inventory\CrateLedgerService;
use App\Services\Inventory\ProductUnits;
use App\Services\Inventory\StockLedger;
use App\Support\SqlDate;
use App\Support\ClientTime;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Routing\Controller;
use OpenApi\Attributes as OA;

#[OA\Tag(name: 'Inventory / Sales', description: 'POS checkout, sales history, and dashboard KPIs. Every list here is scoped to the caller\'s own sales unless they hold admin/super_admin/manager (see the officer_id filter).')]
class SalesController extends Controller
{
    public function __construct(
        private readonly StockLedger        $ledger,
        private readonly AuditTrail         $audit,
        private readonly CrateLedgerService $crateLedger,
        private readonly ProductUnits       $units,
    ) {
    }

    #[OA\Get(
        path: '/inventory/sales',
        summary: 'List sales (scoped to the caller, unless privileged)',
        description: 'A `sales_officer` always sees only their own sales. `admin`/`super_admin`/'
            . '`manager` see everything, or one specific officer via `officer_id`.',
        security: [['bearerAuth' => []]],
        tags: ['Inventory / Sales'],
        parameters: [
            new OA\Parameter(name: 'status', in: 'query', schema: new OA\Schema(type: 'string', enum: ['paid', 'debt', 'partial'])),
            new OA\Parameter(name: 'from', in: 'query', schema: new OA\Schema(type: 'string', format: 'date')),
            new OA\Parameter(name: 'to', in: 'query', schema: new OA\Schema(type: 'string', format: 'date')),
            new OA\Parameter(name: 'q', in: 'query', description: 'Search sale number/customer name/phone', schema: new OA\Schema(type: 'string')),
            new OA\Parameter(name: 'officer_id', in: 'query', description: 'Admin/super_admin/manager only: filter to one sales officer', schema: new OA\Schema(type: 'string', format: 'uuid')),
            new OA\Parameter(name: 'page', in: 'query', schema: new OA\Schema(type: 'integer', default: 1)),
        ],
        responses: [
            new OA\Response(response: 200, description: 'Paginated sales list', content: new OA\JsonContent(properties: [
                new OA\Property(property: 'data', type: 'array', items: new OA\Items(type: 'object')),
                new OA\Property(property: 'meta', ref: '#/components/schemas/PaginationMeta'),
            ], type: 'object')),
        ],
    )]
    #[OA\Get(
        path: '/sales',
        summary: 'List sales (scoped to the caller, unless privileged)',
        description: 'A `sales_officer` always sees only their own sales. `admin`/`super_admin`/'
            . '`manager` see everything, or one specific officer via `officer_id`.',
        security: [['bearerAuth' => []]],
        tags: ['Inventory / Sales'],
        parameters: [
            new OA\Parameter(name: 'status', in: 'query', schema: new OA\Schema(type: 'string', enum: ['paid', 'debt', 'partial'])),
            new OA\Parameter(name: 'from', in: 'query', schema: new OA\Schema(type: 'string', format: 'date')),
            new OA\Parameter(name: 'to', in: 'query', schema: new OA\Schema(type: 'string', format: 'date')),
            new OA\Parameter(name: 'q', in: 'query', description: 'Search sale number/customer name/phone', schema: new OA\Schema(type: 'string')),
            new OA\Parameter(name: 'officer_id', in: 'query', description: 'Admin/super_admin/manager only: filter to one sales officer', schema: new OA\Schema(type: 'string', format: 'uuid')),
            new OA\Parameter(name: 'page', in: 'query', schema: new OA\Schema(type: 'integer', default: 1)),
        ],
        responses: [
            new OA\Response(response: 200, description: 'Paginated sales list', content: new OA\JsonContent(properties: [
                new OA\Property(property: 'data', type: 'array', items: new OA\Items(type: 'object')),
                new OA\Property(property: 'meta', ref: '#/components/schemas/PaginationMeta'),
            ], type: 'object')),
        ],
    )]
    public function index(Request $request)
    {
        $status = $request->query('status');
        $from = $request->query('from');
        $to = $request->query('to');
        $q = $request->query('q');

        $query = $this->applyOfficerScope(
            DB::table('inventory_sales as s')
                ->leftJoin('inventory_customers as c', 'c.id', '=', 's.customer_id')
                ->select(
                    's.*',
                    DB::raw("COALESCE(c.name,  s.customer_name_override)  as customer_name"),
                    DB::raw("COALESCE(c.phone, s.customer_phone_override) as customer_phone"),
                ),
            $request,
            's.created_by',
        );
        // Newest first as always; ?order=asc gives the oldest first (a day read from its first sale, 01, 02, 03 ...)
        $request->query('order') === 'asc' ? $query->orderBy('s.id') : $query->orderByDesc('s.id');

        if ($status && in_array($status, ['paid', 'debt', 'partial'])) {
            $query->where('s.payment_status', $status);
        }

        if ($from) {
            $query->where('s.created_at', '>=', $from . ' 00:00:00');
        }

        if ($to) {
            $query->where('s.created_at', '<=', $to . ' 23:59:59');
        }

        if (!empty($q)) {
            $query->where(function ($sub) use ($q) {
                $sub->where('s.number', 'like', "%{$q}%")
                    ->orWhere('c.name', 'like', "%{$q}%")
                    ->orWhere('c.phone', 'like', "%{$q}%");
            });
        }

        // rows per page: 20 as always; a page of 10, 25, 50 or 100 when the web asks (per_page)
        $perPage = in_array((int) $request->query('per_page'), [10, 25, 50, 100], true) ? (int) $request->query('per_page') : 20;
        $sales = $query->paginate($perPage);
        $saleIds = collect($sales->items())->pluck('id')->filter();

        $itemsBySale = [];
        if ($saleIds->isNotEmpty()) {
            $rawItems = DB::table('inventory_sale_items as si')
                ->leftJoin('inventory_products as p', 'p.id', '=', 'si.product_id')
                ->whereIn('si.sale_id', $saleIds)
                ->select(
                    'si.*',
                    'p.name as product_name',
                    'p.sku as product_sku'
                )
                ->get()
                ->groupBy('sale_id');
            $itemsBySale = $rawItems;
        }

        // Also batch-load payments for these sales
        $paymentsBySale = [];
        if ($saleIds->isNotEmpty()) {
            $rawPayments = DB::table('inventory_sale_payments')
                ->whereIn('sale_id', $saleIds)
                ->orderBy('id')
                ->get()
                ->groupBy('sale_id');
            $paymentsBySale = $rawPayments;
        }

        // A salon's Late in/out services of these visits were paid at once and kept out of the sale: said apart, so the screen can show them.
        $lateBySale = [];
        if ($saleIds->isNotEmpty() && \App\Support\Salon\SalonLateShift::active() && \App\Support\Tenancy\TenantContext::service() === 'salon') {
            $lateBySale = DB::table('inventory_late_entries')->whereIn('sale_id', $saleIds)->whereNull('cancelled_at')->orderBy('id')
                ->get(['sale_id', 'product_name', 'quantity', 'amount', 'staff_name'])->groupBy('sale_id');
        }

        $data = collect($sales->items())->map(function ($s) use ($itemsBySale, $paymentsBySale, $lateBySale) {
            $sArray = (array) $s;
            $sLate = $lateBySale[$s->id] ?? collect();
            $sArray['late_in_out_total'] = (int) round((float) $sLate->sum('amount'));
            $sArray['late_in_out'] = $sLate->map(fn ($l) => ['name' => (string) $l->product_name, 'quantity' => (int) $l->quantity, 'amount' => (int) round((float) $l->amount), 'staff_name' => $l->staff_name])->values()->all();
            $sArray['subtotal']   = (int) $s->subtotal;
            $sArray['discount']   = (int) $s->discount;
            $sArray['discount_reason'] = $s->discount_reason ?? null;
            $sArray['tax']        = (int) $s->tax;
            $sArray['total']      = (int) $s->total;
            $sArray['paid_total'] = (int) $s->paid_total;
            $sItems = $itemsBySale[$s->id] ?? collect();
            $sArray['items'] = $sItems->map(fn ($it) => $this->itemPayload($it))->values()->all();
            $sPayments = $paymentsBySale[$s->id] ?? collect();
            $sArray['payments'] = $sPayments->map(function ($p) {
                return [
                    'id' => (int) $p->id,
                    'amount' => (int) $p->amount,
                    'method' => $p->method_extended ?? $p->method,
                    'reference' => $p->reference,
                    // the time in Tanzania, as the apps show it
                    'paid_at' => ClientTime::local($p->paid_at),
                ];
            })->values()->all();
            return $sArray;
        });

        return response()->json([
            'data' => $data,
            'meta' => [
                'current_page' => $sales->currentPage(),
                'last_page' => $sales->lastPage(),
                'per_page' => $sales->perPage(),
                'total' => $sales->total(),
            ],
        ]);
    }

    #[OA\Get(

        path: '/inventory/sales/{id}',

        summary: 'Get a single resource',

        security: [['bearerAuth' => []]],

        tags: ['Inventory / Sales'],

        parameters: [

            new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string')),

        ],

        responses: [new OA\Response(response: 200, description: 'Success')],

    )]
    #[OA\Get(
        path: '/sales/{id}',
        summary: 'Get a single resource',
        security: [['bearerAuth' => []]],
        tags: ['Inventory / Sales'],
        parameters: [
            new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string')),
        ],
        responses: [new OA\Response(response: 200, description: 'Success')],
    )]
    public function show($id)
    {
        $sale = DB::table('inventory_sales as s')
            ->leftJoin('inventory_customers as c', 'c.id', '=', 's.customer_id')
            ->select(
                's.*',
                DB::raw("COALESCE(c.name,  s.customer_name_override)  as customer_name"),
                DB::raw("COALESCE(c.phone, s.customer_phone_override) as customer_phone"),
                'c.address as customer_address'
            )
            ->where('s.id', $id)
            ->first();

        if (!$sale) {
            return response()->json(['message' => 'Sale not found'], 404);
        }

        $saleArray = (array) $sale;

        $items = DB::table('inventory_sale_items as si')
            ->leftJoin('inventory_products as p', 'p.id', '=', 'si.product_id')
            ->where('si.sale_id', $id)
            ->select('si.*', 'p.name as product_name', 'p.sku as product_sku')
            ->get();

        $saleArray['items'] = $items->map(fn ($it) => $this->itemPayload($it))->values()->all();

        // Cast sale-level decimals to int
        $saleArray['subtotal']   = (int) $sale->subtotal;
        $saleArray['discount']   = (int) $sale->discount;
        $saleArray['discount_reason'] = $sale->discount_reason ?? null;
        $saleArray['tax']        = (int) $sale->tax;
        $saleArray['total']      = (int) $sale->total;
        $saleArray['paid_total'] = (int) $sale->paid_total;

        $payments = DB::table('inventory_sale_payments')
            ->where('sale_id', $id)
            ->orderBy('id')
            ->get();

        $saleArray['payments'] = $payments->map(function ($p) {
            return [
                'id' => (int) $p->id,
                'amount' => (int) $p->amount,
                'method' => $p->method_extended ?? $p->method,
                'reference' => $p->reference,
                'paid_at' => ClientTime::local($p->paid_at),
            ];
        })->values()->all();

        // A salon sees what the service and the goods on this sale each earned.
        if (\App\Support\Tenancy\TenantContext::service() === 'salon') {
            $saleArray['salon_breakdown'] = \App\Support\Salon\SalonSaleBreakdown::for((int) $id);
        }

        return response()->json(['data' => $saleArray]);
    }

    #[OA\Put(path: '/inventory/sales/{id}', summary: 'Correct who a sale was for and when it must be paid (never its goods or amounts)', security: [['bearerAuth' => []]], tags: ['Inventory / Sales'], parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'integer'))], responses: [new OA\Response(response: 200, description: 'Success')])]
    public function update(Request $request, int $id)
    {
        $sale = DB::table('inventory_sales')->where('id', $id)->first();
        if (!$sale) {
            return response()->json(['message' => 'Sale not found'], 404);
        }
        if (!empty($sale->cancelled_at)) {
            return response()->json(['message' => 'Mauzo yaliyofutwa hayabadilishwi. / A cancelled sale cannot be changed.'], 422);
        }

        $data = $request->validate([
            'customer_id' => 'sometimes|nullable|integer|exists:inventory_customers,id',
            'customer_name' => 'sometimes|nullable|string|max:160',
            'customer_phone' => 'sometimes|nullable|string|max:40',
            'due_date' => 'sometimes|nullable|date',
        ]);

        $customerId = array_key_exists('customer_id', $data) ? ($data['customer_id'] === null ? null : (int) $data['customer_id']) : ($sale->customer_id === null ? null : (int) $sale->customer_id);
        // A sale paid later (or in part) is always for a customer: someone has to be asked for the rest.
        if ($customerId === null && in_array($sale->payment_status, ['debt', 'partial'], true)) {
            return response()->json(['message' => 'Mauzo ya deni yanahitaji mteja. / A sale paid later needs a customer.'], 422);
        }

        $update = ['updated_at' => now()];
        if (array_key_exists('customer_id', $data)) {
            $update['customer_id'] = $customerId;
        }
        if ($customerId !== null) {
            // a saved customer brings their own name and phone
            $update['customer_name_override'] = null;
            $update['customer_phone_override'] = null;
        } else {
            if (array_key_exists('customer_name', $data)) {
                $update['customer_name_override'] = ($data['customer_name'] ?? '') === '' ? null : trim((string) $data['customer_name']);
            }
            if (array_key_exists('customer_phone', $data)) {
                $update['customer_phone_override'] = ($data['customer_phone'] ?? '') === '' ? null : trim((string) $data['customer_phone']);
            }
        }
        if (array_key_exists('due_date', $data)) {
            $update['due_date'] = $sale->payment_status === 'paid' || empty($data['due_date']) ? null : \App\Support\ClientTime::parse($data['due_date'])->toDateString();
        }

        DB::table('inventory_sales')->where('id', $id)->update($update);
        if (array_key_exists('due_date', $update) && $update['due_date'] !== null) {
            DB::table('inventory_reminders')->where('type', 'payment_due')->where('related_id', $id)->where('status', 'open')->update(['due_at' => $update['due_date'], 'updated_at' => now()]);
        }
        $this->audit->record($request, 'sale', $id, 'updated', (array) $sale, $update, $sale->number);

        return $this->show($id);
    }

    /**
     * GET /inventory/kpis
     * Lightweight dashboard summary — today's sales, profit and 7/30 day trend.
     */
    #[OA\Get(
        path: '/inventory/kpis',
        summary: 'Dashboard KPIs: today, 7/30-day trend, top products',
        description: 'Same officer-scoping as GET /inventory/sales -- pass `officer_id` (privileged '
            . 'roles only) to filter the whole dashboard to one sales officer.',
        security: [['bearerAuth' => []]],
        tags: ['Inventory / Sales'],
        parameters: [
            new OA\Parameter(name: 'officer_id', in: 'query', schema: new OA\Schema(type: 'string', format: 'uuid')),
        ],
        responses: [
            new OA\Response(response: 200, description: 'KPI payload', content: new OA\JsonContent(properties: [
                new OA\Property(property: 'data', properties: [
                    new OA\Property(property: 'today', properties: [
                        new OA\Property(property: 'count', type: 'integer'),
                        new OA\Property(property: 'total', type: 'number'),
                        new OA\Property(property: 'paid', type: 'number'),
                        new OA\Property(property: 'profit', type: 'number'),
                        new OA\Property(property: 'cash', type: 'number'),
                        new OA\Property(property: 'expenses', type: 'number'),
                    ], type: 'object'),
                    new OA\Property(property: 'outstanding_debt', type: 'number'),
                    new OA\Property(property: 'week_trend', type: 'array', items: new OA\Items(type: 'object')),
                    new OA\Property(property: 'month_trend', type: 'array', items: new OA\Items(type: 'object')),
                    new OA\Property(property: 'top_products', type: 'array', items: new OA\Items(type: 'object')),
                ], type: 'object'),
            ], type: 'object')),
        ],
    )]
    public function kpis(Request $request)
    {
        // Days are Tanzanian days (a sale at 01:30 belongs to that morning, not to the day before in UTC).
        $tz = \App\Support\Inventory\MonthlyFigures::TIMEZONE;
        $todayLocal = \Illuminate\Support\Carbon::now($tz)->startOfDay();
        $weekAgo = now()->subDays(6)->toDateString();
        $monthAgo = now()->subDays(29)->toDateString();

        // The period the dashboard is looking at (?from=2026-12-01&to=2026-12-01: yesterday, a month, a year): every tile follows it.
        $range = $request->validate([
            'from' => 'nullable|date_format:Y-m-d',
            'to' => 'nullable|date_format:Y-m-d|after_or_equal:from|required_with:from',
        ]);
        $period = null;
        $previous = null;
        if (isset($range['from'], $range['to'])) {
            $from = \Illuminate\Support\Carbon::createFromFormat('!Y-m-d', $range['from'], $tz);
            $to = \Illuminate\Support\Carbon::createFromFormat('!Y-m-d', $range['to'], $tz);
            $days = (int) $from->diffInDays($to) + 1;
            if ($days > 367) {
                throw \Illuminate\Validation\ValidationException::withMessages(['to' => ['Kipindi ni kirefu mno (juu ya mwaka mmoja). / The period is too long (over a year).']]);
            }
            $period = $this->periodFigures($request, $from, $to);
            // The same number of days just before it (the day before, the days before a month ...), for the comparisons.
            $previous = $this->periodFigures($request, $from->copy()->subDays($days), $from->copy()->subDay());
        }

        $t = $this->periodFigures($request, $todayLocal, $todayLocal);

        // Outstanding debt (credit): everything still owed now, whatever the period.
        $debtTotal = (float) $this->applyOfficerScope(
            DB::table('inventory_sales')->whereNull('cancelled_at')->whereIn('payment_status', ['debt', 'partial']),
            $request,
        )->sum(DB::raw('total - paid_total'));

        // 7-day daily trend
        $weekTrend = $this->applyOfficerScope(
            DB::table('inventory_sales')->whereDate('created_at', '>=', $weekAgo),
            $request,
        )->groupBy(DB::raw('DATE(created_at)'))
            ->orderBy(DB::raw('DATE(created_at)'))
            ->get([
                DB::raw('DATE(created_at) as day'),
                DB::raw('COALESCE(SUM(total),0) as total'),
                DB::raw('COALESCE(SUM(paid_total),0) as paid'),
                DB::raw('COUNT(*) as count'),
            ]);

        // 30-day daily trend
        $monthTrend = $this->applyOfficerScope(
            DB::table('inventory_sales')->whereDate('created_at', '>=', $monthAgo),
            $request,
        )->groupBy(DB::raw('DATE(created_at)'))
            ->orderBy(DB::raw('DATE(created_at)'))
            ->get([
                DB::raw('DATE(created_at) as day'),
                DB::raw('COALESCE(SUM(total),0) as total'),
                DB::raw('COUNT(*) as count'),
            ]);

        // Top 5 products by revenue today
        $topProducts = $this->applyOfficerScope(
            DB::table('inventory_sale_items as si')
                ->join('inventory_sales as s', 's.id', '=', 'si.sale_id')
                ->join('inventory_products as p', 'p.id', '=', 'si.product_id')
                ->whereNull('s.cancelled_at')
                ->whereBetween('s.created_at', self::utcWindow($todayLocal, $todayLocal)),
            $request,
            's.created_by',
        )->groupBy('p.id', 'p.name')
            ->orderByDesc(DB::raw('SUM(si.total)'))
            ->limit(5)
            ->get([
                'p.name as product',
                DB::raw('SUM(si.quantity) as quantity'),
                DB::raw('SUM(si.total) as revenue'),
            ]);

        return response()->json(['data' => [
            'today' => [
                'count'   => $t['count'],
                'total'   => $t['sales'],
                'paid'    => $t['paid'],
                'profit'  => $t['gross_profit'],
                'cash'    => $t['cash'],
                'expenses'=> $t['expenses'],
            ],
            'outstanding_debt' => $debtTotal,
            // Only when ?from&to was asked: the chosen period and the one just before it.
            'period'           => $period,
            'previous'         => $previous,
            'week_trend'       => $weekTrend,
            'month_trend'      => $monthTrend,
            'top_products'     => $topProducts,
        ]]);
    }

    /** The UTC timestamps that hold the Tanzanian days [$first] to [$last] (both included). */
    private static function utcWindow(\Illuminate\Support\Carbon $first, \Illuminate\Support\Carbon $last): array
    {
        return [
            $first->copy()->startOfDay()->utc()->format('Y-m-d H:i:s'),
            $last->copy()->endOfDay()->utc()->format('Y-m-d H:i:s'),
        ];
    }

    /**
     * One period of the dashboard, every figure counted the same way (Tanzanian days, cancelled sales left out):
     *   sales, count      what was sold in the period (by the day of the sale), cash or on credit
     *   paid, credit      how much of those sales is paid, and how much of them is still owed
     *   cash, received    money that came in during the period (by the day it was paid, old debts paid then too): cash, and all kinds
     *   expenses          the business's approved spending on those days (not the owner's personal spending), as in the monthly report
     *   gross_profit      sales less what the goods cost
     *   net_profit        gross profit less expenses and write-offs (the monthly report's profit); for one officer: their gross profit
     *
     * @return array<string, mixed>
     */
    private function periodFigures(Request $request, \Illuminate\Support\Carbon $first, \Illuminate\Support\Carbon $last): array
    {
        $window = self::utcWindow($first, $last);
        $sales = fn () => $this->applyOfficerScope(
            DB::table('inventory_sales as s')->whereNull('s.cancelled_at')->where('s.payment_status', '!=', 'cancelled')->whereBetween('s.created_at', $window),
            $request,
            's.created_by',
        );
        $row = $sales()->selectRaw('COUNT(*) as c, COALESCE(SUM(s.total),0) as t, COALESCE(SUM(s.paid_total),0) as p')->first();
        $total = (float) ($row->t ?? 0);
        $paid = (float) ($row->p ?? 0);
        $credit = (float) $sales()->whereIn('s.payment_status', ['debt', 'partial'])->sum(DB::raw('s.total - s.paid_total'));

        $cogs = (float) $this->applyOfficerScope(
            DB::table('inventory_sale_items as si')->join('inventory_sales as s', 's.id', '=', 'si.sale_id')
                ->whereNull('s.cancelled_at')->where('s.payment_status', '!=', 'cancelled')->whereBetween('s.created_at', $window),
            $request,
            's.created_by',
        )->sum(DB::raw('si.unit_cost_snapshot * si.quantity'));
        if (\Illuminate\Support\Facades\Schema::hasTable('inventory_service_usage')) {
            $cogs += (float) $this->applyOfficerScope(
                DB::table('inventory_service_usage as u')->join('inventory_sales as s', 's.id', '=', 'u.sale_id')
                    ->whereNull('s.cancelled_at')->where('s.payment_status', '!=', 'cancelled')->whereBetween('s.created_at', $window),
                $request,
                's.created_by',
            )->sum(DB::raw('u.quantity * u.unit_cost'));
        }

        $payments = fn () => $this->applyOfficerScope(
            DB::table('inventory_sale_payments as p')->join('inventory_sales as s', 's.id', '=', 'p.sale_id')
                ->whereNull('s.cancelled_at')->whereBetween('p.paid_at', $window),
            $request,
            's.created_by',
        );
        $cash = (float) $payments()->where('p.method', 'cash')->sum('p.amount');
        $received = (float) $payments()->sum('p.amount');

        // Spending and write-offs are the business's, counted as in the monthly report (for the branch looked at, if one is).
        $books = \App\Support\Inventory\MonthlyFigures::between($first->copy(), $last->copy(), \App\Support\Salon\SalonBranch::selected($request));
        $gross = $total - $cogs;
        $officer = $request->query('officer_id');
        $oneOfficer = !$this->isPrivileged($request) || ($officer !== null && $officer !== '');
        $net = $oneOfficer ? $gross : $gross - (float) $books['expenses'] - (float) $books['write_offs'];

        return [
            'from' => $first->toDateString(),
            'to' => $last->toDateString(),
            'count' => (int) ($row->c ?? 0),
            'sales' => round($total, 2),
            'paid' => round($paid, 2),
            'credit' => round($credit, 2),
            'cash' => round($cash, 2),
            'received' => round($received, 2),
            'expenses' => (float) $books['expenses'],
            'gross_profit' => round($gross, 2),
            'net_profit' => round($net, 2),
        ];
    }

    /**
     * GET /inventory/sales/monthly-chart?year=2026&month=9
     * Returns per-day sales totals for a calendar month — used by the
     * dashboard chart so it always shows complete data, not just cached
     * page-1 sales that may not span the selected month.
     */
    #[OA\Get(
        path: '/inventory/sales/monthly-chart',
        summary: 'Monthly chart',
        security: [['bearerAuth' => []]],
        tags: ['Inventory / Sales'],
        parameters: [
            new OA\Parameter(name: 'year', in: 'query', schema: new OA\Schema(type: 'string')),
            new OA\Parameter(name: 'month', in: 'query', schema: new OA\Schema(type: 'string')),
        ],
        responses: [new OA\Response(response: 200, description: 'Success')],
    )]
    public function monthlyChart(Request $request)
    {
        $year  = (int) ($request->query('year',  now()->year));
        $month = (int) ($request->query('month', now()->month));

        // The month's days are Tanzanian days: a sale at 01:30 on the 5th is the 5th's, not the 4th's (UTC).
        $tz = \App\Support\Inventory\MonthlyFigures::TIMEZONE;
        $first = \Illuminate\Support\Carbon::create($year, $month, 1, 0, 0, 0, $tz);
        $daysInMonth = (int) $first->daysInMonth;
        $sales = $this->applyOfficerScope(
            DB::table('inventory_sales')->whereNull('cancelled_at')->whereBetween('created_at', self::utcWindow($first, $first->copy()->endOfMonth())),
            $request,
        )->get(['created_at', 'total']);
        $rows = [];
        foreach ($sales as $sale) {
            $d = (int) \Illuminate\Support\Carbon::parse($sale->created_at, 'UTC')->setTimezone($tz)->day;
            $rows[$d] ??= (object) ['day' => $d, 'total' => 0.0, 'count' => 0];
            $rows[$d]->total += (float) $sale->total;
            $rows[$d]->count++;
        }

        // Build a full array indexed 1..daysInMonth so the chart never has gaps
        $daily = array_fill(1, $daysInMonth, ['day' => 0, 'total' => 0.0, 'count' => 0]);
        foreach ($rows as $row) {
            $daily[(int)$row->day] = [
                'day'   => (int) $row->day,
                'total' => (float) $row->total,
                'count' => (int) $row->count,
            ];
        }

        return response()->json([
            'data' => [
                'year'  => $year,
                'month' => $month,
                'days'  => array_values($daily),
            ],
        ]);
    }

    /**
     * POST /inventory/sales/{id}/payments
     * Record a payment against an existing debt or partial sale.
     * Updates paid_total and recalculates payment_status automatically.
     */
    #[OA\Post(
        path: '/inventory/sales/{id}/payments',
        summary: 'Record payment',
        security: [['bearerAuth' => []]],
        tags: ['Inventory / Sales'],
        parameters: [
            new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string')),
        ],
                requestBody: new OA\RequestBody(
            required: true,
            content: new OA\JsonContent(
            required: ['amount', 'method'],
                properties: [
                new OA\Property(property: 'amount', type: 'number'),
                new OA\Property(property: 'method', type: 'string', enum: ['cash', 'mobile_money', 'bank_transfer']),
                new OA\Property(property: 'reference', type: 'string', nullable: true),
                new OA\Property(property: 'paid_at', type: 'string', format: 'date', nullable: true),
                ],
            ),
        ),
responses: [new OA\Response(response: 200, description: 'Success')],
    )]
    public function recordPayment(Request $request, int $id)
    {
        $v = Validator::make($request->all(), [
            'amount'    => 'required|numeric|min:0.01',
            'method'    => ['required', \Illuminate\Validation\Rule::in(\App\Support\PaymentChannels::all())],
            'reference' => 'nullable|string|max:100',
            'paid_at'   => 'nullable|date',
        ]);
        if ($v->fails()) {
            return response()->json(['message' => $v->errors()->first()], 422);
        }

        $response = DB::transaction(function () use ($request, $id) {
            $sale = DB::table('inventory_sales')->lockForUpdate()->find($id);
            if (!$sale) {
                return response()->json(['message' => 'Sale not found'], 404);
            }
            if (!empty($sale->cancelled_at)) {
                return response()->json(['message' => 'Cannot pay a cancelled sale'], 422);
            }
            if ($sale->payment_status === 'paid') {
                return response()->json(['message' => 'Sale is already fully paid'], 422);
            }

            $outstanding = (float) $sale->total - (float) $sale->paid_total;
            $amount = min((float) $request->amount, $outstanding); // never overpay

            [$method, $channel] = \App\Support\PaymentChannels::split($request->method);
            DB::table('inventory_sale_payments')->insert([
                'sale_id'    => $id,
                'amount'     => $amount,
                'method'     => $method,
                'method_extended' => $channel,
                'reference'  => $request->reference,
                'paid_at'    => ClientTime::parse($request->paid_at),
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            $newPaid = (float) $sale->paid_total + $amount;
            $newStatus = $newPaid >= (float) $sale->total
                ? 'paid'
                : ($newPaid > 0 ? 'partial' : 'debt');

            DB::table('inventory_sales')->where('id', $id)->update([
                'paid_total'     => $newPaid,
                'payment_status' => $newStatus,
                'updated_at'     => now(),
            ]);

            if ($newStatus === 'paid') {
                \App\Support\Salon\SalonPerks::onPaid((int) $id, optional($request->user())->id === null ? null : (string) $request->user()->id);
            }

            // Close the reminder when fully settled
            if ($newStatus === 'paid') {
                DB::table('inventory_reminders')
                    ->where('type', 'payment_due')
                    ->where('related_id', $id)
                    ->where('status', 'open')
                    ->update(['status' => 'done', 'updated_at' => now()]);
            }

            $this->audit->record($request, 'sale_payment', $id, 'payment_recorded', null, [
                'amount'     => $amount,
                'method'     => $request->method,
                'new_status' => $newStatus,
                'paid_total' => $newPaid,
            ], $sale->number);

            return response()->json([
                'message' => 'Payment recorded',
                'data'    => [
                    'sale_id'        => $id,
                    'sale_number'    => $sale->number,
                    'amount_paid'    => $amount,
                    'new_paid_total' => $newPaid,
                    'balance'        => max(0, (float) $sale->total - $newPaid),
                    'payment_status' => $newStatus,
                ],
            ]);
        });

        // A debt paid off completes the visit: a salon asks the client how it went.
        if ($response->getStatusCode() === 200 && ($response->getData(true)['data']['payment_status'] ?? '') === 'paid') {
            \App\Jobs\SendBusinessTextJob::later(\App\Jobs\SendBusinessTextJob::SALON_FEEDBACK, [(int) $id]);
        }

        // A shop or depot thanks the customer for paying on their debt and says what is left.
        if ($response->getStatusCode() === 200) {
            $paidSale = DB::table('inventory_sales')->where('id', $id)->first(['customer_id']);
            if ($paidSale?->customer_id !== null) {
                \App\Jobs\SendBusinessTextJob::later(\App\Jobs\SendBusinessTextJob::DEBT_THANKS, [(int) $paidSale->customer_id, (float) ($response->getData(true)['data']['amount_paid'] ?? 0)]);
            }
        }

        return $response;
    }

    /**
     * POST /inventory/sales/{id}/items
     * The client came back to the same bill and asked for more: services or goods are ADDED to the sale already made (never a second sale).
     * The lines are rung up as at the till (stock, the goods a service uses, the stylist's commission, VAT), the sale's subtotal and total grow,
     * and a bill that was paid in full is partly paid again by the new amount: the payments are then corrected or added as usual. A service
     * at a Late in/out price (1,000 to 2,000) goes to Late in/out as always and is paid at once, so it never changes the bill. Salon only,
     * for the right that changes sales.
     */
    #[OA\Post(path: '/inventory/sales/{id}/items', summary: 'Add services or goods to a sale already made', security: [['bearerAuth' => []]], tags: ['Inventory / Sales'], parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'integer'))], responses: [new OA\Response(response: 201, description: 'Success')])]
    public function addItems(Request $request, int $id)
    {
        if (\App\Support\Tenancy\TenantContext::service() !== 'salon') {
            return response()->json(['message' => 'Kuongeza kwenye bili ni kwa salon tu. / Adding to a bill is for a salon only.'], 403);
        }
        $data = $request->validate([
            'items' => 'required|array|min:1|max:30',
            'items.*.product_id' => 'required|exists:inventory_products,id',
            'items.*.quantity' => 'required|integer|min:1',
            'items.*.unit_price' => 'nullable|numeric|min:0',
            'items.*.unit_id' => 'nullable|integer',
            'items.*.staff_id' => ['nullable', new \App\Rules\UserInAccount($request->user())],
            'items.*.materials' => 'nullable|array|max:50',
            'items.*.materials.*.product_id' => 'required|integer|exists:inventory_products,id',
            'items.*.materials.*.quantity' => 'required|integer|min:1|max:100000',
        ]);
        $items = array_values($data['items']);

        $units = [];
        foreach ($items as $index => $item) {
            if (empty($item['unit_id'])) {
                continue;
            }
            $unit = DB::table('inventory_product_units')->where('id', (int) $item['unit_id'])->where('product_id', (int) $item['product_id'])->where('status', 'active')->first();
            if (! $unit) {
                return response()->json(['message' => 'That unit is not available for this product'], 422);
            }
            $units[$index] = $unit;
        }

        return DB::transaction(function () use ($request, $id, $items, $units) {
            $sale = DB::table('inventory_sales')->lockForUpdate()->find($id);
            if (!$sale) {
                return response()->json(['message' => 'Sale not found'], 404);
            }
            if (!empty($sale->cancelled_at)) {
                return response()->json(['message' => 'Mauzo yaliyofutwa hayabadilishwi. / A cancelled sale cannot be changed.'], 422);
            }

            // Late in/out lines (a marked service at 1,000 to 2,000) are kept apart, as at the till.
            $marked = DB::table('inventory_products')->whereIn('id', array_unique(array_map(fn ($i) => (int) $i['product_id'], $items)))->where('is_service', true)->where('late_in_out', true)->pluck('id')->all();
            $lateLines = [];
            $rest = [];
            $restUnits = [];
            foreach ($items as $index => $item) {
                $price = isset($item['unit_price']) ? (float) $item['unit_price'] : (float) DB::table('inventory_products')->where('id', $item['product_id'])->value('selling_price');
                if (\App\Support\Salon\SalonLateShift::active() && in_array((int) $item['product_id'], $marked, true) && \App\Support\Salon\SalonLateShift::isLatePrice($price)) {
                    if (empty($item['staff_id'])) {
                        return response()->json(['message' => 'Chagua mhudumu aliyefanya kila huduma ya Late in/out. / Choose the staff member who did every Late in/out service.'], 422);
                    }
                    $qty = max(1, (int) $item['quantity']);
                    $lateLines[] = [
                        'product_id' => (int) $item['product_id'],
                        'product_name' => (string) DB::table('inventory_products')->where('id', $item['product_id'])->value('name'),
                        'staff_id' => (string) $item['staff_id'], 'quantity' => $qty, 'unit_price' => round($price, 2), 'amount' => round($price * $qty, 2),
                        'materials' => $item['materials'] ?? null,
                    ];

                    continue;
                }
                if (isset($units[$index])) {
                    $restUnits[count($rest)] = $units[$index];
                }
                $rest[] = $item;
            }

            if ($rest !== [] && ($short = $this->stockShortfall($rest, $restUnits))) {
                return response()->json(['message' => $short['message'], 'code' => 'insufficient_stock', 'errors' => ['items' => $short['lines']]], 422);
            }

            $tillSettings = DB::table('inventory_settings')->whereIn('key', ['tax_percent', 'prices_include_vat', 'sale_tier'])->pluck('value', 'key')->all();
            $staffNames = \App\Models\User::query()->whereIn('id', collect($items)->pluck('staff_id')->filter()->unique()->values())->pluck('name', 'id');
            $number = (string) $sale->number;
            $added = 0.0;
            $addedTax = 0.0;

            foreach ($rest as $index => $item) {
                $product = DB::table('inventory_products')->find($item['product_id']);
                $isService = !empty($product->is_service);
                if ($isService && empty($item['staff_id'])) {
                    throw \Illuminate\Validation\ValidationException::withMessages(['items' => ['Chagua mhudumu aliyemhudumia mteja kwa kila huduma. / Choose the stylist who served the client on every service.']]);
                }
                $unit = $restUnits[$index] ?? null;
                $factor = $unit ? ProductUnits::factorOf($unit) : 1;
                $unitQty = (int) $item['quantity'];
                $qty = $unitQty * $factor;

                $allocations = [];
                if (!$isService) {
                    try {
                        $allocations = $this->ledger->issue((int) $item['product_id'], $qty, $number, 'sale', optional($request->user())->id ?? 1);
                    } catch (\Illuminate\Database\QueryException $e) {
                        DB::table('inventory_products')->where('id', $item['product_id'])->update(['quantity' => max(0, (int) $product->quantity - $qty), 'updated_at' => now()]);
                    }
                }
                $issuedQty = array_sum(array_column($allocations, 'quantity'));
                $issuedCost = 0.0;
                foreach ($allocations as $a) {
                    $issuedCost += $a['cost_price'] * $a['quantity'];
                }
                $unitPrice = isset($item['unit_price']) ? (float) $item['unit_price'] : $this->defaultUnitPrice($product, $unit, $item, $tillSettings, $sale->customer_id ? (int) $sale->customer_id : null);
                $unitCost = $issuedQty > 0 ? ($issuedCost / $issuedQty) : ($isService ? 0.0 : (float) ($product->cost_price ?? 0));
                $lineTotal = round($unitPrice * $unitQty, 2);
                $rate = (float) ($product->tax_percent ?? ($tillSettings['tax_percent'] ?? 0));
                $includesVat = ($tillSettings['prices_include_vat'] ?? '1') !== '0';
                $taxAmount = $rate > 0 ? round($includesVat ? $lineTotal * $rate / (100 + $rate) : $lineTotal * $rate / 100, 2) : 0.0;

                $itemId = DB::table('inventory_sale_items')->insertGetId([
                    'sale_id' => $id, 'product_id' => (int) $item['product_id'], 'quantity' => $qty, 'unit_price' => $unitPrice,
                    'unit_cost_snapshot' => $unitCost, 'total' => $lineTotal, 'unit_id' => $unit?->id, 'unit_name' => $unit?->name,
                    'unit_factor' => $factor, 'unit_qty' => $unitQty, 'tax_percent' => $rate > 0 ? $rate : null, 'tax_amount' => $taxAmount,
                    'is_service' => $isService, 'staff_id' => $item['staff_id'] ?? null,
                    'staff_name' => isset($item['staff_id']) ? ($staffNames[$item['staff_id']] ?? null) : null,
                    ...(\Illuminate\Support\Facades\Schema::hasColumn('inventory_sale_items', 'commission_amount')
                        ? ['commission_amount' => $this->commissionFor($product, $item['staff_id'] ?? null, $isService, (float) $lineTotal, (int) $unitQty, null)]
                        : []),
                    'created_at' => now(), 'updated_at' => now(),
                ]);
                if (!$isService && !empty($sale->branch_id)) {
                    \App\Support\Salon\SalonBranchStock::take((int) $item['product_id'], (int) $sale->branch_id, (int) $qty);
                }
                if ($isService) {
                    \App\Support\Salon\SalonMaterials::consume($this->ledger, $id, (int) $itemId, (int) $item['product_id'], (int) $unitQty, $number, optional($request->user())->id ?? 1, $item['materials'] ?? null);
                }
                $added += $lineTotal;
                $addedTax += $taxAmount;
            }

            $newSubtotal = round((float) $sale->subtotal + $added, 2);
            $newTotal = round((float) $sale->total + $added, 2);
            $paid = (float) $sale->paid_total;
            $newStatus = $paid + 0.01 >= $newTotal ? 'paid' : ($paid > 0 ? 'partial' : 'debt');
            if ($newStatus !== 'paid' && empty($sale->customer_id) && trim((string) ($sale->customer_name_override ?? '')) === '') {
                throw \Illuminate\Validation\ValidationException::withMessages(['items' => ['Mauzo yasiyolipwa yote yanahitaji mteja. / A sale not paid in full needs a customer.']]);
            }
            DB::table('inventory_sales')->where('id', $id)->update([
                'subtotal' => $newSubtotal, 'total' => $newTotal, 'tax' => round((float) $sale->tax + $addedTax, 2), 'payment_status' => $newStatus,
                'due_date' => $newStatus === 'paid' ? $sale->due_date : ($sale->due_date ?: now()->addDays(7)->toDateString()),
                'updated_at' => now(),
            ]);
            if ($newStatus !== 'paid' && $sale->payment_status === 'paid') {
                DB::table('inventory_reminders')->insert([
                    'type' => 'payment_due', 'related_id' => $id, 'title' => 'Payment Due', 'description' => 'Outstanding balance for sale ' . $number,
                    'due_at' => now()->addDays(7), 'status' => 'open', 'created_at' => now(), 'updated_at' => now(),
                ]);
            }

            if ($lateLines !== []) {
                $request->merge(['customer_id' => $sale->customer_id]);
                \App\Support\Salon\SalonLateShift::record(['lines' => $lateLines, 'amount' => array_sum(array_column($lateLines, 'amount')), 'method' => 'cash', 'only' => false], $id, $request);
            }

            $this->audit->record($request, 'sale', $id, 'items_added', [
                'subtotal' => (float) $sale->subtotal, 'total' => (float) $sale->total, 'payment_status' => $sale->payment_status,
            ], [
                'lines' => array_map(fn ($i) => ['product_id' => (int) $i['product_id'], 'quantity' => (int) $i['quantity'], 'unit_price' => $i['unit_price'] ?? null, 'staff_id' => $i['staff_id'] ?? null], $items),
                'added' => $added, 'late_in_out' => array_sum(array_column($lateLines, 'amount')), 'new_total' => $newTotal, 'new_status' => $newStatus,
            ], $sale->number);

            return $this->show($id)->setStatusCode(201);
        });
    }

    /**
     * PUT /inventory/sales/{id}/payments
     * Correct HOW a sale that is already booked was paid: the way (M-Pesa, cash ...) and the amount of each payment, add a way, take one
     * away. Who does it: the right that changes sales (the owner, the admin, the accountant). The new list is the whole truth for the
     * sale's payments; refunds already given (negative payments) stay as they are. What was paid in all can be less than the total (the
     * rest becomes a debt, a customer is then needed) but never more. The reason is kept with the old and the new list in the audit log.
     */
    #[OA\Put(path: '/inventory/sales/{id}/payments', summary: 'Correct the payments (way and amount) of a sale already made', security: [['bearerAuth' => []]], tags: ['Inventory / Sales'], parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'integer'))], responses: [new OA\Response(response: 200, description: 'Success')])]
    public function updatePayments(Request $request, int $id)
    {
        // A salon's feature only: the shop and depot books are not changed this way.
        if (\App\Support\Tenancy\TenantContext::service() !== 'salon') {
            return response()->json(['message' => 'Kubadilisha malipo ni kwa salon tu. / Changing payments is for a salon only.'], 403);
        }
        $data = $request->validate([
            'reason' => 'required|string|min:3|max:160',
            'payments' => 'required|array|min:1|max:8',
            'payments.*.id' => 'nullable|integer',
            'payments.*.method' => ['required', \Illuminate\Validation\Rule::in(\App\Support\PaymentChannels::all())],
            'payments.*.amount' => 'required|numeric|min:0.01',
            'payments.*.reference' => 'nullable|string|max:100',
            // The bill itself raised or lowered with no item added or taken off (the client paid more, or less than first said).
            'total' => 'nullable|numeric|min:1',
        ]);

        return DB::transaction(function () use ($request, $id, $data) {
            $sale = DB::table('inventory_sales')->lockForUpdate()->find($id);
            if (!$sale) {
                return response()->json(['message' => 'Sale not found'], 404);
            }
            if (!empty($sale->cancelled_at)) {
                return response()->json(['message' => 'Mauzo yaliyofutwa hayabadilishwi. / A cancelled sale cannot be changed.'], 422);
            }

            $existing = DB::table('inventory_sale_payments')->where('sale_id', $id)->orderBy('id')->get();
            $editable = $existing->filter(fn ($p) => (float) $p->amount > 0)->keyBy('id');
            $refunded = round((float) $existing->filter(fn ($p) => (float) $p->amount < 0)->sum('amount'), 2);

            $new = [];
            $kept = [];
            $sum = 0.0;
            foreach ($data['payments'] as $line) {
                $pid = isset($line['id']) ? (int) $line['id'] : null;
                if ($pid !== null && !$editable->has($pid)) {
                    return response()->json(['message' => 'Malipo hayo si ya mauzo haya. / That payment is not on this sale.'], 422);
                }
                if ($pid !== null && isset($kept[$pid])) {
                    return response()->json(['message' => 'Malipo yamerudiwa mara mbili. / A payment is listed twice.'], 422);
                }
                if ($pid !== null) {
                    $kept[$pid] = true;
                }
                $amount = round((float) $line['amount'], 2);
                $sum += $amount;
                $new[] = ['id' => $pid, 'amount' => $amount, 'method' => $line['method'], 'reference' => isset($line['reference']) && trim((string) $line['reference']) !== '' ? trim((string) $line['reference']) : null];
            }
            $sum = round($sum, 2);
            $oldTotal = (float) $sale->total;
            $total = isset($data['total']) ? round((float) $data['total'], 2) : $oldTotal;
            $adjusting = abs($total - $oldTotal) > 0.01;
            $newPaid = round($sum + $refunded, 2);
            // A changed bill is settled in full: what the client paid is the new bill, never a debt or a part payment.
            if ($adjusting && abs($newPaid - $total) > 0.01) {
                return response()->json(['message' => 'Bili mpya (' . self::money($total) . ') lazima ilingane na malipo yote (' . self::money($newPaid) . '). / The new bill (' . self::money($total) . ') must equal what was paid (' . self::money($newPaid) . ').'], 422);
            }
            if ($newPaid > $total + 0.01) {
                return response()->json(['message' => 'Malipo yamezidi jumla ya mauzo (' . self::money($total) . '). / The payments add up to more than the sale total (' . self::money($total) . ').'], 422);
            }
            $newStatus = $newPaid + 0.01 >= $total ? 'paid' : ($newPaid > 0 ? 'partial' : 'debt');
            if ($newStatus !== 'paid' && empty($sale->customer_id) && trim((string) ($sale->customer_name_override ?? '')) === '') {
                return response()->json(['message' => 'Mauzo yasiyolipwa yote yanahitaji mteja. / A sale not paid in full needs a customer.'], 422);
            }

            $before = $existing->map(fn ($p) => ['id' => (int) $p->id, 'method' => $p->method_extended ?? $p->method, 'amount' => (float) $p->amount, 'reference' => $p->reference])->values()->all();

            foreach ($editable as $pid => $row) {
                if (!isset($kept[$pid])) {
                    DB::table('inventory_sale_payments')->where('id', $pid)->delete();
                }
            }
            foreach ($new as $line) {
                [$method, $channel] = \App\Support\PaymentChannels::split($line['method']);
                if ($line['id'] !== null) {
                    DB::table('inventory_sale_payments')->where('id', $line['id'])->update([
                        'amount' => $line['amount'], 'method' => $method, 'method_extended' => $channel, 'reference' => $line['reference'], 'updated_at' => now(),
                    ]);
                } else {
                    DB::table('inventory_sale_payments')->insert([
                        'sale_id' => $id, 'amount' => $line['amount'], 'method' => $method, 'method_extended' => $channel, 'reference' => $line['reference'],
                        'paid_at' => $sale->created_at ?? now(), 'created_at' => now(), 'updated_at' => now(),
                    ]);
                }
            }

            $sales = ['paid_total' => $newPaid, 'payment_status' => $newStatus, 'updated_at' => now()];
            if ($adjusting) {
                // Tax stays as it was; the difference moves the subtotal, so total = subtotal - discount + tax still holds.
                $sales['total'] = $total;
                $sales['subtotal'] = round((float) $sale->subtotal + ($total - $oldTotal), 2);
            }
            DB::table('inventory_sales')->where('id', $id)->update($sales);

            if ($newStatus === 'paid' && $sale->payment_status !== 'paid') {
                \App\Support\Salon\SalonPerks::onPaid((int) $id, optional($request->user())->id === null ? null : (string) $request->user()->id);
                DB::table('inventory_reminders')->where('type', 'payment_due')->where('related_id', $id)->where('status', 'open')->update(['status' => 'done', 'updated_at' => now()]);
            }

            $after = DB::table('inventory_sale_payments')->where('sale_id', $id)->orderBy('id')->get()
                ->map(fn ($p) => ['id' => (int) $p->id, 'method' => $p->method_extended ?? $p->method, 'amount' => (float) $p->amount, 'reference' => $p->reference])->values()->all();
            $this->audit->record($request, 'sale_payment', $id, 'payments_corrected', [
                'payments' => $before, 'paid_total' => (float) $sale->paid_total, 'payment_status' => $sale->payment_status, 'total' => $oldTotal,
            ], [
                'payments' => $after, 'paid_total' => $newPaid, 'payment_status' => $newStatus, 'reason' => $data['reason'], 'total' => $total,
            ], $sale->number);

            return $this->show($id);
        });
    }

    /**
     * POST /inventory/sales/{id}/cancel
     * Cancels a sale and returns all issued stock back to the ledger.
     * Only allowed on today's sales (configurable) and by managers.
     */
    #[OA\Post(
        path: '/inventory/sales/{id}/cancel',
        summary: 'Cancel',
        security: [['bearerAuth' => []]],
        tags: ['Inventory / Sales'],
        parameters: [
            new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'string')),
        ],
                requestBody: new OA\RequestBody(
            required: true,
            content: new OA\JsonContent(
            required: ['reason'],
                properties: [
                new OA\Property(property: 'reason', type: 'string'),
                ],
            ),
        ),
responses: [new OA\Response(response: 200, description: 'Success')],
    )]
    public function cancel(Request $request, int $id)
    {
        $data = $request->validate([
            'reason' => 'required|string|max:255',
        ]);

        return DB::transaction(function () use ($request, $id, $data) {
            $sale = DB::table('inventory_sales')->lockForUpdate()->find($id);
            if (!$sale) {
                return response()->json(['message' => 'Sale not found'], 404);
            }
            if (!empty($sale->cancelled_at)) {
                return response()->json(['message' => 'Sale already cancelled'], 422);
            }

            // Re-stock every line item
            $items = DB::table('inventory_sale_items')->where('sale_id', $id)->get();
            foreach ($items as $item) {
                if (!empty($item->is_service)) {
                    continue; // a service was never taken out of stock, so there is nothing to put back
                }
                try {
                    $this->ledger->receive(
                        (int) $item->product_id,
                        (int) $item->quantity,
                        'CANCEL-' . now()->format('Ymd'),
                        null,
                        (float) $item->unit_cost_snapshot,
                        $sale->number,
                        optional($request->user())->id,
                    );
                } catch (\Throwable $e) {
                    // Fallback: direct quantity add if ledger can't create batch
                    DB::table('inventory_products')
                        ->where('id', $item->product_id)
                        ->increment('quantity', (int) $item->quantity, ['updated_at' => now()]);
                }
            }

            DB::table('inventory_sales')->where('id', $id)->update([
                'cancelled_at'        => now(),
                'cancellation_reason' => $data['reason'],
                'updated_at'          => now(),
            ]);

            // A salon's points, voucher, package sessions and packages go back as they were.
            \App\Support\Salon\SalonPerks::onCancel($sale, optional($request->user())->id === null ? null : (string) $request->user()->id);

            // Close any open reminders for this sale
            DB::table('inventory_reminders')
                ->where('type', 'payment_due')
                ->where('related_id', $id)
                ->where('status', 'open')
                ->update(['status' => 'done', 'updated_at' => now()]);

            // ...and goods go back on the shelf of the branch they were sold from.
            if (!empty($sale->branch_id)) {
                foreach ($items as $returned) {
                    if (empty($returned->is_service)) {
                        \App\Support\Salon\SalonBranchStock::giveBack((int) $returned->product_id, (int) $sale->branch_id, (int) $returned->quantity);
                    }
                }
            }

            \App\Support\Salon\SalonMaterials::restore($this->ledger, (int) $id, (string) $sale->number, optional($request->user())->id);

            // The visit's Late in/out services go with it (a cancelled visit is rung up again in full).
            if (\App\Support\Salon\SalonLateShift::active()) {
                DB::table('inventory_late_entries')->where('sale_id', $id)->whereNull('cancelled_at')->update([
                    'cancelled_at' => now(), 'cancelled_by' => optional($request->user())->id, 'cancel_reason' => mb_substr((string) $data['reason'], 0, 160), 'updated_at' => now(),
                ]);
            }

            $this->audit->record($request, 'sale', $id, 'cancelled', [
                'payment_status' => $sale->payment_status,
                'total'          => $sale->total,
            ], ['reason' => $data['reason']], $sale->number);

            return response()->json(['message' => 'Sale cancelled and stock restored']);
        });
    }

    /**
     * POST /inventory/sales/{id}/discount
     * A discount given AFTER the sale (the client was not happy with the goods): it comes off the sale's total and is written down
     * with its reason. What the client still owes shrinks first; if they had already paid more than the new total, the difference
     * goes back to them and is recorded as a refund (a negative payment), so the cash and the profit tell the truth.
     * The owner's right (the one that deletes a sale): it changes money already booked.
     */
    #[OA\Post(path: '/inventory/sales/{id}/discount', summary: 'Give a discount on a sale that is already booked', security: [['bearerAuth' => []]], tags: ['Inventory / Sales'], parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'integer'))], responses: [new OA\Response(response: 200, description: 'Success')])]
    public function discount(Request $request, int $id)
    {
        $data = $request->validate([
            'amount' => 'required|numeric|min:1',
            'reason' => 'required|string|min:3|max:160',
            'refund_method' => ['nullable', \Illuminate\Validation\Rule::in(\App\Support\PaymentChannels::all())],
        ]);

        return DB::transaction(function () use ($request, $id, $data) {
            $sale = DB::table('inventory_sales')->lockForUpdate()->find($id);
            if (!$sale) {
                return response()->json(['message' => 'Sale not found'], 404);
            }
            if (!empty($sale->cancelled_at)) {
                return response()->json(['message' => 'Mauzo yaliyofutwa hayabadilishwi. / A cancelled sale cannot be changed.'], 422);
            }

            $amount = round((float) $data['amount'], 2);
            $total = (float) $sale->total;
            if ($amount > $total) {
                return response()->json(['message' => 'Punguzo haliwezi kuzidi jumla ya mauzo (' . self::money($total) . '). / The discount cannot be more than the sale total (' . self::money($total) . ').'], 422);
            }

            $newTotal = round($total - $amount, 2);
            $paid = (float) $sale->paid_total;
            // Paid more than the new total: the difference is given back to the client.
            $refund = round(max(0.0, $paid - $newTotal), 2);
            $newPaid = round($paid - $refund, 2);
            $newStatus = $newPaid >= $newTotal ? 'paid' : ($newPaid > 0 ? 'partial' : 'debt');

            if ($refund > 0) {
                [$method, $channel] = \App\Support\PaymentChannels::split($data['refund_method'] ?? 'cash');
                DB::table('inventory_sale_payments')->insert([
                    'sale_id' => $id,
                    'amount' => -$refund,
                    'method' => $method,
                    'method_extended' => $channel,
                    'reference' => 'Rudisha punguzo / Discount refund',
                    'paid_at' => now(),
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }

            $previous = trim((string) ($sale->discount_reason ?? ''));
            $reasons = $previous !== '' ? $previous . '; ' . $data['reason'] : $data['reason'];
            $update = [
                'discount' => round((float) $sale->discount + $amount, 2),
                'total' => $newTotal,
                'paid_total' => $newPaid,
                'payment_status' => $newStatus,
                'updated_at' => now(),
            ];
            if (\Illuminate\Support\Facades\Schema::hasColumn('inventory_sales', 'discount_reason')) {
                $update['discount_reason'] = mb_substr($reasons, 0, 160);
            }
            DB::table('inventory_sales')->where('id', $id)->update($update);

            // Nothing left to collect: the "payment due" reminder is done.
            if ($newStatus === 'paid') {
                DB::table('inventory_reminders')->where('type', 'payment_due')->where('related_id', $id)->where('status', 'open')->update(['status' => 'done', 'updated_at' => now()]);
            }

            $this->audit->record($request, 'sale', $id, 'discounted', [
                'total' => $total, 'paid_total' => $paid, 'payment_status' => $sale->payment_status,
            ], [
                'discount_given' => $amount, 'reason' => $data['reason'], 'new_total' => $newTotal, 'refund' => $refund, 'new_paid_total' => $newPaid, 'new_status' => $newStatus,
            ], $sale->number);

            return response()->json([
                'message' => 'Discount recorded',
                'data' => [
                    'sale_id' => $id,
                    'discount_given' => $amount,
                    'new_total' => $newTotal,
                    'refund' => $refund,
                    'new_paid_total' => $newPaid,
                    'balance' => max(0, $newTotal - $newPaid),
                    'payment_status' => $newStatus,
                ],
            ]);
        });
    }

    /**
     * GET /inventory/sales/summary
     * Aggregated totals for the same filters as index — used by the history tab summary bar.
     */
    #[OA\Get(
        path: '/inventory/sales/summary',
        summary: 'Summary',
        security: [['bearerAuth' => []]],
        tags: ['Inventory / Sales'],
        parameters: [
            new OA\Parameter(name: 'status', in: 'query', schema: new OA\Schema(type: 'string')),
            new OA\Parameter(name: 'from', in: 'query', schema: new OA\Schema(type: 'string')),
            new OA\Parameter(name: 'to', in: 'query', schema: new OA\Schema(type: 'string')),
            new OA\Parameter(name: 'q', in: 'query', schema: new OA\Schema(type: 'string')),
        ],
        responses: [new OA\Response(response: 200, description: 'Success')],
    )]
    public function summary(Request $request)
    {
        $status = $request->query('status');
        $from   = $request->query('from');
        $to     = $request->query('to');
        $q      = $request->query('q');

        $query = $this->applyOfficerScope(
            DB::table('inventory_sales as s')
                ->leftJoin('inventory_customers as c', 'c.id', '=', 's.customer_id')
                ->whereNull('s.cancelled_at'),
            $request,
            's.created_by',
        );

        if ($status && in_array($status, ['paid', 'debt', 'partial'])) {
            $query->where('s.payment_status', $status);
        }
        if ($from) {
            $query->whereDate('s.created_at', '>=', $from);
        }
        if ($to) {
            $query->whereDate('s.created_at', '<=', $to);
        }
        if (!empty($q)) {
            $query->where(function ($sub) use ($q) {
                $sub->where('s.number', 'like', "%{$q}%")
                    ->orWhere('c.name', 'like', "%{$q}%")
                    ->orWhere('c.phone', 'like', "%{$q}%");
            });
        }

        $row = (clone $query)->selectRaw(
            'COUNT(s.id) as count,
             COALESCE(SUM(s.total),0) as total,
             COALESCE(SUM(s.paid_total),0) as paid'
        )->first();

        $debt = max(0, (int)($row->total ?? 0) - (int)($row->paid ?? 0));

        return response()->json(['data' => [
            'count'  => (int)($row->count ?? 0),
            'total'  => (int)($row->total ?? 0),
            'paid'   => (int)($row->paid ?? 0),
            'debt'   => (int) $debt,
        ]]);
    }

    /**
     * GET /inventory/sales-officers
     * Users a privileged viewer (admin/super_admin/manager) can filter the
     * dashboard down to. Sales officers get an empty list -- they never see
     * the filter, their view is always their own data.
     */
    #[OA\Get(
        path: '/inventory/sales-officers',
        summary: 'Officers',
        security: [['bearerAuth' => []]],
        tags: ['Inventory / Sales'],
        responses: [new OA\Response(response: 200, description: 'Success')],
    )]
    public function officers(Request $request)
    {
        if (!$this->isPrivileged($request)) {
            return response()->json(['data' => []]);
        }

        $viewer = $request->user();

        // `users` is shared by every business, so it is limited here by hand: a
        // business lists its own officers, never another's. (super_admin: all.)
        $officers = DB::table('users')
            ->whereIn('role', ['sales_officer', 'manager', 'operator'])
            ->when(!$viewer->seesAllAccounts(), fn ($q) => $q->whereIn('id', $viewer->accountMemberIds()))
            ->orderBy('name')
            ->get(['id', 'name', 'role']);

        return response()->json(['data' => $officers]);
    }

    /** Roles that may see every sales officer's data, not just their own. */
    private function isPrivileged(Request $request): bool
    {
        return \App\Support\Inventory\SalesVisibility::seesAll($request->user());
    }

    /**
     * Scope a sales-derived query to one sales officer:
     * - A non-privileged viewer (sales_officer etc.) is always locked to
     *   their own data -- the officer_id param is ignored for them.
     * - A privileged viewer (admin/super_admin/manager) sees everything,
     *   unless they pass ?officer_id= to filter the dashboard down to one
     *   specific officer.
     */
    private function applyOfficerScope($query, Request $request, string $column = 'created_by')
    {
        // A salon looking at one branch sees that branch's sales (every query here is over the sales table, whatever its alias).
        $branch = \App\Support\Salon\SalonBranch::selected($request);
        if ($branch !== null) {
            $query->where(str_contains($column, '.') ? explode('.', $column)[0] . '.branch_id' : 'branch_id', $branch);
        }

        if (!$this->isPrivileged($request)) {
            return $query->where($column, optional($request->user())->id);
        }

        // User ids are UUID strings, not integers -- do not (int) cast this.
        $officerId = $request->query('officer_id');
        if ($officerId !== null && $officerId !== '') {
            $query->where($column, $officerId);
        }

        return $query;
    }

    #[OA\Post(
        path: '/inventory/sales',
        summary: 'Record a sale (POS checkout)',
        description: 'Issues stock FEFO via the batch ledger, records payments, and optionally '
            . 'posts a crate exchange -- all inside one transaction.',
        security: [['bearerAuth' => []]],
        tags: ['Inventory / Sales'],
        requestBody: new OA\RequestBody(
            required: true,
            content: new OA\JsonContent(
                required: ['items', 'payment_status', 'subtotal', 'total', 'paid_total'],
                properties: [
                    new OA\Property(property: 'customer_id', type: 'integer', nullable: true),
                    new OA\Property(property: 'customer_name_override', type: 'string', nullable: true),
                    new OA\Property(property: 'customer_phone', type: 'string', nullable: true),
                    new OA\Property(property: 'payment_status', type: 'string', enum: ['paid', 'debt', 'partial']),
                    new OA\Property(property: 'items', type: 'array', items: new OA\Items(properties: [
                        new OA\Property(property: 'product_id', type: 'integer'),
                        new OA\Property(property: 'quantity', type: 'integer'),
                        new OA\Property(property: 'unit_price', type: 'number'),
                    ], type: 'object')),
                    new OA\Property(property: 'payments', type: 'array', items: new OA\Items(properties: [
                        new OA\Property(property: 'amount', type: 'number'),
                        new OA\Property(property: 'method', type: 'string', enum: ['cash', 'mobile_money', 'bank_transfer']),
                    ], type: 'object')),
                    new OA\Property(property: 'subtotal', type: 'number'),
                    new OA\Property(property: 'discount', type: 'number', nullable: true),
                    new OA\Property(property: 'tax', type: 'number', nullable: true),
                    new OA\Property(property: 'total', type: 'number'),
                    new OA\Property(property: 'paid_total', type: 'number'),
                    new OA\Property(property: 'due_date', type: 'string', format: 'date', nullable: true),
                ],
            ),
        ),
        responses: [
            new OA\Response(response: 201, description: 'Sale created', content: new OA\JsonContent(properties: [
                new OA\Property(property: 'message', type: 'string'),
                new OA\Property(property: 'data', type: 'object'),
            ], type: 'object')),
            new OA\Response(response: 422, description: 'Validation failed', content: new OA\JsonContent(ref: '#/components/schemas/ValidationErrorResponse')),
        ],
    )]
    #[OA\Post(
        path: '/sales',
        summary: 'Record a sale (POS checkout)',
        description: 'Issues stock FEFO via the batch ledger, records payments, and optionally '
            . 'posts a crate exchange -- all inside one transaction.',
        security: [['bearerAuth' => []]],
        tags: ['Inventory / Sales'],
        requestBody: new OA\RequestBody(
            required: true,
            content: new OA\JsonContent(
                required: ['items', 'payment_status', 'subtotal', 'total', 'paid_total'],
                properties: [
                    new OA\Property(property: 'customer_id', type: 'integer', nullable: true),
                    new OA\Property(property: 'customer_name_override', type: 'string', nullable: true),
                    new OA\Property(property: 'customer_phone', type: 'string', nullable: true),
                    new OA\Property(property: 'payment_status', type: 'string', enum: ['paid', 'debt', 'partial']),
                    new OA\Property(property: 'items', type: 'array', items: new OA\Items(properties: [
                        new OA\Property(property: 'product_id', type: 'integer'),
                        new OA\Property(property: 'quantity', type: 'integer'),
                        new OA\Property(property: 'unit_price', type: 'number'),
                    ], type: 'object')),
                    new OA\Property(property: 'payments', type: 'array', items: new OA\Items(properties: [
                        new OA\Property(property: 'amount', type: 'number'),
                        new OA\Property(property: 'method', type: 'string', enum: ['cash', 'mobile_money', 'bank_transfer']),
                    ], type: 'object')),
                    new OA\Property(property: 'subtotal', type: 'number'),
                    new OA\Property(property: 'discount', type: 'number', nullable: true),
                    new OA\Property(property: 'tax', type: 'number', nullable: true),
                    new OA\Property(property: 'total', type: 'number'),
                    new OA\Property(property: 'paid_total', type: 'number'),
                    new OA\Property(property: 'due_date', type: 'string', format: 'date', nullable: true),
                ],
            ),
        ),
        responses: [
            new OA\Response(response: 201, description: 'Sale created', content: new OA\JsonContent(properties: [
                new OA\Property(property: 'message', type: 'string'),
                new OA\Property(property: 'data', type: 'object'),
            ], type: 'object')),
            new OA\Response(response: 422, description: 'Validation failed', content: new OA\JsonContent(ref: '#/components/schemas/ValidationErrorResponse')),
        ],
    )]
    public function store(Request $request)
    {
        $v = Validator::make($request->all(), [
            'customer_id' => 'nullable|exists:inventory_customers,id',
            'customer_name_override' => 'nullable|string|max:120',
            'customer_phone' => 'nullable|string|max:30',
            'payment_status' => 'required|in:paid,debt,partial',
            'subtotal' => 'required|numeric|min:0',
            'discount' => 'nullable|numeric|min:0',
            'discount_reason' => 'nullable|string|max:160',
            'tax' => 'nullable|numeric|min:0',
            'total' => 'required|numeric|min:0',
            'paid_total' => 'required|numeric|min:0',
            'due_date' => 'nullable|date',
            'items' => 'required|array|min:1',
            'items.*.product_id' => 'required|exists:inventory_products,id',
            'items.*.quantity' => 'required|integer|min:1',
            'items.*.unit_price' => 'nullable|numeric|min:0',
            'items.*.unit_cost_snapshot' => 'nullable|numeric|min:0',
            // Sold in a selling unit (crate, kg, ...): `quantity` is then a count of THAT unit, always whole.
            'items.*.unit_id' => 'nullable|integer',
            'items.*.tax_percent' => 'nullable|numeric|min:0|max:100',
            'items.*.tier' => 'nullable|in:retail,wholesale',
            // Salon: who served the client for this line (someone in this business, never a stranger's id).
            'items.*.staff_id' => ['nullable', new \App\Rules\UserInAccount($request->user())],
            // Salon: the goods this visit used up for a service line (replaces the service's usual goods).
            'items.*.materials' => 'nullable|array|max:50',
            'items.*.materials.*.product_id' => 'required|integer|exists:inventory_products,id',
            'items.*.materials.*.quantity' => 'required|integer|min:1|max:100000',
            'payments' => 'sometimes|array',
            'payments.*.amount' => 'required|numeric|min:0.01',
            'payments.*.method' => ['required', \Illuminate\Validation\Rule::in(\App\Support\PaymentChannels::all())],
            'payments.*.reference' => 'nullable|string',
            'payments.*.paid_at' => 'nullable|date',
            // Optional crate exchange — recorded atomically with the sale
            'crate_type_id'  => 'nullable|integer|exists:inventory_crate_types,id',
            'crate_qty'      => 'nullable|integer|min:1',
            'crate_direction'=> 'nullable|in:issued,returned',
        ]);

        if ($v->fails()) {
            return response()->json(['message' => $v->errors()->first()], 422);
        }

        // A salon: a name and number typed at the till make her a real client (saved once, found again by her number), so
        // the visit is on her page and the thank-you text can reach her.
        $typed = \App\Support\Salon\SalonClientFromSale::resolve($request);
        if ($typed !== null) {
            $request->merge(['customer_id' => $typed, 'customer_name_override' => null]);
        }

        // Anywhere else: a name or number typed at the till that is already a saved customer's is that customer, so the sale lands on their
        // card (and their account) instead of on a second, nameless record. Nothing is created here.
        if (! $request->filled('customer_id')) {
            $known = \App\Support\Inventory\CustomerMatch::find(trim((string) $request->input('customer_name_override', '')), trim((string) $request->input('customer_phone', '')));
            if ($known !== null) {
                $request->merge(['customer_id' => $known, 'customer_name_override' => null]);
            }
        }

        // A salon's Late in/out services are not the business's: they leave the sale here (paid out of what the client gave) and are
        // written apart, per staff member. A visit of nothing else makes no sale.
        $late = \App\Support\Salon\SalonLateShift::split($request);
        if ($late !== null && $late['only']) {
            return \App\Support\Salon\SalonLateShift::answerAlone($late, $request);
        }

        if (in_array($request->payment_status, ['debt', 'partial']) && empty($request->customer_id)) {
            return response()->json(['message' => 'Customer required for debt/partial'], 422);
        }

        // A salon's vouchers, loyalty points and packages are checked before anything is written.
        $perksPlan = \App\Support\Salon\SalonPerks::check($request);
        if ($perksPlan['voucher'] !== null && trim((string) $request->discount_reason) === '') {
            $request->merge(['discount_reason' => 'Kuponi / Voucher ' . $perksPlan['voucher']->code]);
        } elseif ($perksPlan['points'] > 0 && trim((string) $request->discount_reason) === '') {
            $request->merge(['discount_reason' => 'Pointi / Loyalty points']);
        }

        // A salon records WHY a discount was given (the owner reads it when the takings are lower than expected).
        if (\App\Support\Tenancy\TenantContext::service() === 'salon' && (float) ($request->discount ?? 0) > 0 && trim((string) $request->discount_reason) === '') {
            return response()->json(['message' => 'Andika sababu ya punguzo. / Write the reason for the discount.'], 422);
        }

        // Each chosen selling unit must be an active unit of that very product.
        $units = [];
        foreach ($request->items as $index => $item) {
            if (empty($item['unit_id'])) {
                continue;
            }
            $unit = DB::table('inventory_product_units')
                ->where('id', (int) $item['unit_id'])
                ->where('product_id', (int) $item['product_id'])
                ->where('status', 'active')
                ->first();
            if (! $unit) {
                return response()->json(['message' => 'That unit is not available for this product'], 422);
            }
            $units[$index] = $unit;
        }

        $response = DB::transaction(function () use ($request, $units, $perksPlan, $late) {
            // Never sell more than is in stock. Checked first, for the whole cart and under a row lock, so
            // the same product on two lines (or two tills at once) cannot slip past, and nothing is written
            // when it is short.
            if ($short = $this->stockShortfall($request->items, $units)) {
                return response()->json([
                    'message' => $short['message'],
                    'code' => 'insufficient_stock',
                    'errors' => ['items' => $short['lines']],
                ], 422);
            }

            // The business's own till settings: its VAT default, whether prices include VAT, which price level.
            $tillSettings = DB::table('inventory_settings')
                ->whereIn('key', ['tax_percent', 'prices_include_vat', 'sale_tier'])
                ->pluck('value', 'key')
                ->all();
            $taxTotal = 0.0;

            // Insert with a placeholder number first so we can derive the
            // number from the guaranteed-unique auto-increment ID, avoiding the
            // max(id)+1 race condition under concurrent checkouts.
            $saleId = DB::table('inventory_sales')->insertGetId([
                'number' => 'PENDING',
                'customer_id' => $request->customer_id,
                'customer_name_override' => $request->customer_id ? null : $request->customer_name_override,
                'customer_phone_override' => $request->customer_phone,
                'payment_status' => $request->payment_status,
                'subtotal' => $request->subtotal,
                'discount' => $request->discount ?? 0,
                ...(\Illuminate\Support\Facades\Schema::hasColumn('inventory_sales', 'discount_reason')
                    ? ['discount_reason' => (float) ($request->discount ?? 0) > 0 ? (trim((string) $request->discount_reason) ?: null) : null]
                    : []),
                'tax' => $request->tax ?? 0,
                'total' => $request->total,
                'paid_total' => $request->paid_total,
                // the client may send ISO text with a time zone (the web app does): a DATE column takes only the day
                'due_date' => $request->payment_status === 'paid' ? null : ($request->due_date ? \App\Support\ClientTime::parse($request->due_date)->toDateString() : now()->addDays(7)->toDateString()),
                'created_by' => optional($request->user())->id ?? 1,
                ...(\Illuminate\Support\Facades\Schema::hasColumn('inventory_sales', 'branch_id') ? ['branch_id' => \App\Support\Salon\SalonBranch::forNew($request)] : []),
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            // S-20261205-01, -02 ...: starts again at 01 each day, counted per business
            $number = \App\Support\Inventory\SaleNumber::assign($saleId);

            // Who served each line, by name as it is today: kept on the line, so a renamed or removed
            // account never rewrites an old receipt.
            $staffNames = \App\Models\User::query()
                ->whereIn('id', collect($request->items)->pluck('staff_id')->filter()->unique()->values())
                ->pluck('name', 'id');

            $insertedItems = [];
            foreach ($request->items as $index => $item) {
                $product = DB::table('inventory_products')->find($item['product_id']);
                if (!$product) {
                    throw new \RuntimeException('Product not found: ' . $item['product_id']);
                }
                // A salon names who served the client on every service, so a complaint can say who it is about.
                if (!empty($product->is_service) && config('inventory.salon_stylist_required', true) && \App\Support\Tenancy\TenantContext::service() === 'salon' && empty($item['staff_id'])) {
                    throw \Illuminate\Validation\ValidationException::withMessages(['items' => ['Chagua mhudumu aliyemhudumia mteja kwa kila huduma. / Choose the stylist who served the client on every service.']]);
                }

                // How many of the chosen selling unit were sold, and how many BASE units that takes out of stock.
                $unit = $units[$index] ?? null;
                $factor = $unit ? ProductUnits::factorOf($unit) : 1;
                $unitQty = (int) $item['quantity'];
                $qty = $unitQty * $factor;
                // A service costs no stock and carries no cost of goods: nothing leaves a shelf.
                $isService = !empty($product->is_service);
                $fallbackUnitCost = $isService ? 0.0 : (float) ($item['unit_cost_snapshot'] ?? $product->cost_price ?? 0);

                if ($isService) {
                    $allocations = [];
                } else {
                    try {
                        $allocations = $this->ledger->issue(
                            (int) $item['product_id'],
                            $qty,
                            $number,
                            'sale',
                            optional($request->user())->id ?? 1
                        );
                    } catch (\Illuminate\Database\QueryException $e) {
                        // Fallback to direct stock reduction if the batch ledger tables are not there. Only a
                        // database problem lands here: "Insufficient stock" (a RuntimeException) must stop the
                        // sale, never be swallowed into a sale that empties the shelf.
                        $allocations = [];
                        $newQty = max(0, (int) $product->quantity - $qty);
                        DB::table('inventory_products')
                            ->where('id', $item['product_id'])
                            ->update(['quantity' => $newQty, 'updated_at' => now()]);
                    }
                }

                $issuedQty = array_sum(array_column($allocations, 'quantity'));
                $issuedCost = 0.0;
                foreach ($allocations as $a) {
                    $issuedCost += $a['cost_price'] * $a['quantity'];
                }

                // The price is per SELLING unit (a crate, a kg), the way it is shown and rung up. A line with
                // no price asked for one is priced the way the till would: that unit's price for the tier,
                // else (a unit with no price yet) the base unit's price times what the unit holds.
                $unitPrice = isset($item['unit_price'])
                    ? (float) $item['unit_price']
                    : $this->defaultUnitPrice($product, $unit, $item, $tillSettings, $request->integer('customer_id', 0) ?: null);
                // A visit paid for in a package is free at the till (the package was the sale); the stylist still earns on
                // what the service is worth.
                $commissionBasis = null;
                if (isset($perksPlan['redemptions'][$index])) {
                    $commissionBasis = round((float) $product->selling_price * $unitQty, 2);
                    $unitPrice = 0.0;
                }
                $unitCost = $issuedQty > 0 ? ($issuedCost / $issuedQty) : $fallbackUnitCost;
                $lineTotal = round($unitPrice * $unitQty, 2);

                // VAT on this line: the rate the till sent, else the product's own, else the business's default.
                $rate = (float) ($item['tax_percent'] ?? $product->tax_percent ?? ($tillSettings['tax_percent'] ?? 0));
                $includesVat = ($tillSettings['prices_include_vat'] ?? '1') !== '0';
                $taxAmount = $rate > 0
                    ? round($includesVat ? $lineTotal * $rate / (100 + $rate) : $lineTotal * $rate / 100, 2)
                    : 0.0;
                $taxTotal += $taxAmount;

                $itemId = DB::table('inventory_sale_items')->insertGetId([
                    'sale_id' => (int) $saleId,
                    'product_id' => (int) $item['product_id'],
                    // `quantity` is always BASE units, so stock, cost and every report keep adding up.
                    'quantity' => $qty,
                    'unit_price' => $unitPrice,
                    'unit_cost_snapshot' => $unitCost,
                    'total' => $lineTotal,
                    'unit_id' => $unit?->id,
                    'unit_name' => $unit?->name,
                    'unit_factor' => $factor,
                    'unit_qty' => $unitQty,
                    'tax_percent' => $rate > 0 ? $rate : null,
                    'tax_amount' => $taxAmount,
                    'is_service' => $isService,
                    'staff_id' => $item['staff_id'] ?? null,
                    'staff_name' => isset($item['staff_id']) ? ($staffNames[$item['staff_id']] ?? null) : null,
                    // What the stylist earns on this line, fixed now: a later change of the rate does not rewrite it.
                    ...(\Illuminate\Support\Facades\Schema::hasColumn('inventory_sale_items', 'commission_amount')
                        ? ['commission_amount' => $this->commissionFor($product, $item['staff_id'] ?? null, $isService, (float) $lineTotal, (int) $unitQty, $commissionBasis)]
                        : []),
                    ...(isset($perksPlan['redemptions'][$index]) && \Illuminate\Support\Facades\Schema::hasColumn('inventory_sale_items', 'package_id')
                        ? ['package_id' => (int) $perksPlan['redemptions'][$index]->id]
                        : []),
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);

                // Goods sold in a branch come off that branch's own shelf first.
                if (!$isService && \App\Support\Salon\SalonBranch::forNew($request) !== null) {
                    \App\Support\Salon\SalonBranchStock::take((int) $item['product_id'], (int) \App\Support\Salon\SalonBranch::forNew($request), (int) $qty);
                }

                // The goods a service uses up leave the shelf with it (never stopping the sale).
                if ($isService) {
                    \App\Support\Salon\SalonMaterials::consume($this->ledger, (int) $saleId, (int) $itemId, (int) $item['product_id'], (int) $unitQty, (string) $number, optional($request->user())->id ?? 1, isset($item['materials']) ? $item['materials'] : null);
                }

                $insertedItems[] = [
                    'id' => (int) $itemId,
                    'product_id' => (int) $item['product_id'],
                    'product_name' => $product->name,
                    'quantity' => $unitQty,
                    'qty' => $unitQty,
                    'base_quantity' => $qty,
                    'unit_id' => $unit?->id,
                    'unit_name' => $unit?->name,
                    'unit_factor' => $factor,
                    'unit_price' => $unitPrice,
                    'unit_cost_snapshot' => $unitCost,
                    'tax_percent' => $rate > 0 ? $rate : null,
                    'tax_amount' => $taxAmount,
                    'total' => $lineTotal,
                    'is_service' => $isService,
                    'staff_id' => $item['staff_id'] ?? null,
                    'staff_name' => isset($item['staff_id']) ? ($staffNames[$item['staff_id']] ?? null) : null,
                ];
            }

            // The VAT the sale carries is what its lines say (not what a client added up).
            if ($taxTotal > 0) {
                DB::table('inventory_sales')->where('id', $saleId)->update(['tax' => $taxTotal, 'updated_at' => now()]);
            }

            if (is_array($request->payments)) {
                foreach ($request->payments as $p) {
                    [$method, $channel] = \App\Support\PaymentChannels::split($p['method'] ?? 'cash');
                    DB::table('inventory_sale_payments')->insert([
                        'sale_id' => (int) $saleId,
                        'amount' => (float) $p['amount'],
                        'method' => $method,
                        'method_extended' => $channel,
                        'reference' => $p['reference'] ?? null,
                        'paid_at' => ClientTime::parse($p['paid_at'] ?? null),
                        'created_at' => now(),
                        'updated_at' => now(),
                    ]);
                }
            }

            // The salon's perks: the voucher and points spent, the packages sold or used, the points earned.
            \App\Support\Salon\SalonPerks::apply(
                (int) $saleId,
                $request->integer('customer_id', 0) ?: null,
                (string) $request->payment_status,
                (float) $request->total,
                $perksPlan,
                optional($request->user())->id === null ? null : (string) $request->user()->id,
            );

            if (in_array($request->payment_status, ['debt', 'partial'])) {
                DB::table('inventory_reminders')->insert([
                    'type' => 'payment_due',
                    'related_id' => (int) $saleId,
                    'title' => 'Payment Due',
                    'description' => 'Outstanding balance for sale ' . $number,
                    'due_at' => $request->due_date ? \App\Support\ClientTime::parse($request->due_date) : now()->addDays(7),
                    'status' => 'open',
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }

            // Crate exchange — record atomically so a crash between checkout
            // and a separate API call cannot leave the ledger inconsistent.
            $crateTypeId  = $request->integer('crate_type_id', 0) ?: null;
            $crateQty     = $request->integer('crate_qty', 0) ?: null;
            $crateDir     = $request->input('crate_direction');
            $crateCustomer = $request->integer('customer_id', 0) ?: null;

            // For walk-in customers (no customer_id), auto-create a customer
            // record from the name/phone override so the crate debt is still
            // tracked and appears in the Crates & Empties screen.
            if ($crateTypeId && $crateQty && $crateDir && ! $crateCustomer) {
                $nameOverride  = trim((string) $request->input('customer_name_override', ''));
                $phoneOverride = trim((string) $request->input('customer_phone', ''));
                if ($nameOverride !== '' || $phoneOverride !== '') {
                    $crateCustomer = \App\Support\Inventory\CustomerMatch::find($nameOverride, $phoneOverride);

                    if (! $crateCustomer) {
                        // a customer is saved only with a phone number (the till is told if it is missing)
                        $crateCustomer = \App\Support\Inventory\CustomerMatch::findOrCreate($nameOverride !== '' ? $nameOverride : $phoneOverride, $phoneOverride);
                        // Link the sale to the newly created customer record.
                        DB::table('inventory_sales')
                            ->where('id', $saleId)
                            ->update(['customer_id' => $crateCustomer, 'customer_name_override' => null]);
                    }
                }
            }

            if ($crateTypeId && $crateQty && $crateDir && $crateCustomer) {
                $this->crateLedger->post(
                    crateTypeId: $crateTypeId,
                    movementType: $crateDir,
                    quantity: $crateQty,
                    customerId: $crateCustomer,
                    reference: $number,
                    note: $crateDir === 'issued'
                        ? 'Auto: crates owed from sale ' . $number . ' (customer did not bring empties back)'
                        : 'Auto: customer returned crates at sale ' . $number,
                    userId: optional($request->user())->id,
                );
            }

            if ($late !== null) {
                \App\Support\Salon\SalonLateShift::record($late, (int) $saleId, $request);
            }

            $this->audit->record($request, 'sale', (int) $saleId, 'created', null, [
                'number' => $number,
                'total' => $request->total,
                'payment_status' => $request->payment_status,
                'items_count' => count($request->items),
            ], $number);

            return response()->json([
                'message' => 'Sale created successfully',
                'data' => [
                    'id' => (int) $saleId,
                    'number' => $number,
                    'customer_id' => $request->customer_id,
                    'payment_status' => $request->payment_status,
                    'subtotal' => (float) $request->subtotal,
                    'tax' => $taxTotal > 0 ? $taxTotal : (float) ($request->tax ?? 0),
                    'total' => (float) $request->total,
                    'paid_total' => (float) $request->paid_total,
                    'items' => $insertedItems,
                    // What this customer owes now, old debt and new apart and together, so the receipt can say it.
                    'customer_debt' => $request->customer_id ? \App\Support\Inventory\CustomerDebt::summary((int) $request->customer_id) : null,
                ],
            ], 201);
        });

        // A salon asks a client how the visit went, once the sale is made and paid (after it is safely saved).
        if ($response->getStatusCode() === 201 && (string) $request->payment_status === 'paid') {
            \App\Jobs\SendBusinessTextJob::later(\App\Jobs\SendBusinessTextJob::SALON_FEEDBACK, [(int) ($response->getData(true)['data']['id'] ?? 0)]);
        }

        // A shop or depot sends its customer the receipt (never a salon: it has its own texts).
        if ($response->getStatusCode() === 201) {
            // Sent by the queue worker, so the till answers at once whatever the SMS provider does.
            \App\Jobs\SendBusinessTextJob::later(\App\Jobs\SendBusinessTextJob::RECEIPT, [(int) ($response->getData(true)['data']['id'] ?? 0)]);
        }

        return $response;
    }

    /**
     * The first thing stopping this cart from leaving the shelf, or null when every product has enough.
     * Lines are added up per product in BASE units (a crate counts as what it holds) and compared with the
     * product's stock under a row lock. Must run inside the checkout transaction.
     *
     * @param  array<int, array<string, mixed>>  $items
     * @param  array<int, object>                $units  chosen selling unit per cart line index
     * @return array{message: string, lines: array<int, array<string, mixed>>}|null
     */
    private function stockShortfall(array $items, array $units): ?array
    {
        $needed = [];
        foreach ($items as $index => $item) {
            $factor = isset($units[$index]) ? ProductUnits::factorOf($units[$index]) : 1;
            $productId = (int) $item['product_id'];
            $needed[$productId] = ($needed[$productId] ?? 0) + (int) $item['quantity'] * $factor;
        }

        $lines = [];
        foreach ($needed as $productId => $requested) {
            $product = DB::table('inventory_products')->lockForUpdate()->find($productId);
            $available = max(0, (int) ($product->quantity ?? 0));
            // A service (a hair braiding, a manicure) has no shelf: it can never run out.
            if ($product && empty($product->is_service) && $requested > $available) {
                $lines[] = [
                    'product_id' => $productId,
                    'product_name' => $product->name,
                    'available' => $available,
                    'requested' => $requested,
                ];
            }
        }

        if (!$lines) {
            return null;
        }

        $first = $lines[0];
        $more = count($lines) - 1;
        $sw = "Stock haitoshi kwa {$first['product_name']}: zilizopo {$first['available']}, unazouza {$first['requested']}.";
        $en = "Not enough stock for {$first['product_name']}: {$first['available']} available, {$first['requested']} requested.";
        if ($more > 0) {
            $sw .= " Na bidhaa nyingine {$more}.";
            $en .= " Plus {$more} more product(s).";
        }

        return ['message' => "{$sw} / {$en}", 'lines' => $lines];
    }

    /**
     * What the till would charge for one selling unit when the request did not say: that unit's price for the
     * tier (a customer's special price first), else -- for a unit with no price yet -- the base unit's price
     * times how many base units it holds. A line sold in the product's own unit with no unit chosen keeps the
     * product's selling price, exactly as before.
     *
     * @param  array<string, string>  $tillSettings
     */
    private function defaultUnitPrice(object $product, ?object $unit, array $item, array $tillSettings, ?int $customerId): float
    {
        if ($unit === null) {
            return (float) ($product->selling_price ?? 0);
        }

        $tier = $item['tier'] ?? (in_array($tillSettings['sale_tier'] ?? '', ['retail', 'wholesale'], true) ? $tillSettings['sale_tier'] : 'retail');

        return $this->units->priceFor((int) $product->id, (int) $unit->id, $tier, $customerId)
            ?? (float) ($product->selling_price ?? 0) * ProductUnits::factorOf($unit);
    }

    /**
     * One sale line as the apps read it. `quantity` and `unit_price` are in the unit the line was sold in, so
     * quantity x unit_price = total always holds; `base_quantity` is what left the stock. Lines from before
     * selling units existed read exactly as they did (their unit is the base unit).
     */
    private function itemPayload(object $it): array
    {
        $unitQty = isset($it->unit_qty) ? (int) $it->unit_qty : (int) $it->quantity;

        return [
            'id' => (int) $it->id,
            'product_id' => (int) $it->product_id,
            'product_name' => $it->product_name ?? 'Product #' . $it->product_id,
            'quantity' => $unitQty,
            'qty' => $unitQty,
            'base_quantity' => (int) $it->quantity,
            'unit_id' => isset($it->unit_id) ? (int) $it->unit_id : null,
            'unit_name' => $it->unit_name ?? null,
            'unit_factor' => (int) ($it->unit_factor ?? 1),
            'unit_price' => self::money($it->unit_price),
            'unit_cost_snapshot' => self::money($it->unit_cost_snapshot),
            'tax_percent' => isset($it->tax_percent) ? (float) $it->tax_percent : null,
            'tax_amount' => self::money($it->tax_amount ?? 0),
            'total' => self::money($it->total),
            'is_service' => (bool) ($it->is_service ?? false),
            'staff_id' => $it->staff_id ?? null,
            'staff_name' => $it->staff_name ?? null,
        ];
    }

    /** Whole amounts stay whole numbers (as the apps always received them); only real fractions are kept. */
    private static function money(mixed $value): int|float
    {
        $amount = (float) $value;

        return $amount == floor($amount) ? (int) $amount : $amount;
    }

    /**
     * What the stylist earns on a service line: a fixed amount each time when the service names one, else its percent
     * of the line, else the person's own rate. Fixed when the sale is made, so a later change of rate never rewrites
     * what was earned. Goods and lines with nobody named earn nobody anything.
     */
    private function commissionFor(object $product, ?string $staffId, bool $isService, float $lineTotal, int $unitQty, ?float $basis = null): ?float
    {
        if (!$isService || $staffId === null || $staffId === '') {
            return null;
        }

        $fixed = (float) ($product->commission_fixed ?? 0);
        if ($fixed > 0) {
            return round($fixed * max(1, $unitQty), 2);
        }

        $percent = (float) ($product->commission_percent ?? 0);
        if ($percent <= 0 && \Illuminate\Support\Facades\Schema::hasTable('inventory_staff_profiles')) {
            $percent = (float) DB::table('inventory_staff_profiles')->where('staff_id', $staffId)->value('commission_percent');
        }

        return $percent > 0 ? round(($basis ?? $lineTotal) * $percent / 100, 2) : null;
    }
}

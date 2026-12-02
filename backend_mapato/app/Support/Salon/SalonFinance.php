<?php

namespace App\Support\Salon;

use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * The salon's money for a period, worked out in one place so the profit and loss page, the dashboard and the reports
 * all say the same thing. Runs for ONE business's salon (the tenant grammar limits every query to its rows).
 *
 * Words used here, and kept apart on purpose:
 *  - REVENUE is what the lines were sold for AFTER the sale's discount (each line carries its share of it).
 *  - COMMISSION is what stylists earn on their services (fixed on each sale line when it was sold).
 *  - COLLECTIONS are the payments received in the period, by how they were paid: they are money in hand, not revenue,
 *    and they include old debts being paid; the cash a stylist has handed over is yet another figure (see cash).
 */
final class SalonFinance
{
    /** A sale line's value after its share of the sale's discount. */
    private const NET = 'si.total - COALESCE(s.discount * si.total / NULLIF(s.subtotal, 0), 0)';

    private const SHARE = 'COALESCE(s.discount * si.total / NULLIF(s.subtotal, 0), 0)';

    /** @return array<string, mixed> */
    public static function summary(Carbon $from, Carbon $to, ?int $branch = null): array
    {
        $f = $from->toDateString();
        $t = $to->toDateString();
        // One branch's figures (a salon with one branch never asks for this).
        $b = $branch !== null && Schema::hasColumn('inventory_sales', 'branch_id');
        $onSales = fn ($q, string $col = 's.branch_id') => $b ? $q->where($col, $branch) : $q;

        $lines = $onSales(DB::table('inventory_sale_items as si')
            ->join('inventory_sales as s', 's.id', '=', 'si.sale_id')
            ->whereNull('s.cancelled_at')
            ->whereBetween('s.created_at', self::utcDays($f, $t)))
            ->groupBy('si.is_service')
            ->selectRaw('si.is_service as is_service, COALESCE(SUM(' . self::NET . '), 0) as net, COALESCE(SUM(' . self::SHARE . '), 0) as discount, '
                . 'COALESCE(SUM(si.unit_cost_snapshot * si.quantity), 0) as cost')
            ->get()
            ->keyBy(fn ($r) => (int) $r->is_service ? 'service' : 'goods');

        $serviceRevenue = (float) ($lines['service']->net ?? 0);
        $goodsRevenue = (float) ($lines['goods']->net ?? 0);
        $discounts = (float) ($lines['service']->discount ?? 0) + (float) ($lines['goods']->discount ?? 0);
        // Only goods cost something to give: a service takes no stock (its cost snapshot is zero anyway).
        $costOfGoods = (float) ($lines['goods']->cost ?? 0);
        // What the goods that were SOLD cost (before the goods the services used up are added below): the goods' own profit.
        $goodsCost = $costOfGoods;
        // ...and what the services used up (shampoo, dye, towels) once they are set up to use goods.
        $materialsCost = SalonMaterials::cost($f, $t, $b ? $branch : null);
        $costOfGoods += $materialsCost;
        $gross = $serviceRevenue + $goodsRevenue - $costOfGoods;

        $expenses = self::expensesBetween($f, $t, $b ? $branch : null);
        $commissions = Schema::hasColumn('inventory_sale_items', 'commission_amount')
            ? (float) $onSales(DB::table('inventory_sale_items as si')
                ->join('inventory_sales as s', 's.id', '=', 'si.sale_id')
                ->whereNull('s.cancelled_at')
                ->whereBetween('s.created_at', self::utcDays($f, $t)))
                ->sum('si.commission_amount')
            : 0.0;
        $salaries = Schema::hasTable('inventory_staff_payouts')
            ? (float) DB::table('inventory_staff_payouts')->where('kind', 'salary')->whereBetween('paid_on', [$f, $t])
                // A branch's salaries are those of the people whose home it is.
                ->when($b && Schema::hasColumn('inventory_staff_profiles', 'branch_id'), fn ($q) => $q->whereIn('staff_id', DB::table('inventory_staff_profiles')->where('branch_id', $branch)->pluck('staff_id')))
                ->sum('amount')
            : 0.0;
        $operating = $expenses['total'] + $commissions + $salaries;

        // The VAT in what was sold (per rate), for the tax return. Prices may or may not already include it.
        $includesVat = (DB::table('inventory_settings')->where('key', 'prices_include_vat')->value('value') ?? '1') !== '0';
        $vatRows = $onSales(DB::table('inventory_sale_items as si')
            ->join('inventory_sales as s', 's.id', '=', 'si.sale_id')
            ->whereNull('s.cancelled_at')
            ->where('si.tax_amount', '>', 0)
            ->whereBetween('s.created_at', self::utcDays($f, $t)))
            ->groupBy('si.tax_percent')
            ->orderBy('si.tax_percent')
            ->selectRaw('si.tax_percent as rate, SUM(si.total) as gross, SUM(si.tax_amount) as vat')
            ->get()
            ->map(fn ($r) => [
                'rate' => (float) $r->rate == floor((float) $r->rate) ? (int) $r->rate : (float) $r->rate,
                'taxable' => self::money($includesVat ? (float) $r->gross - (float) $r->vat : (float) $r->gross),
                'vat' => self::money($r->vat),
            ])->values();

        // A deposit the salon kept (a no-show, a late cancellation) is income, on the day it was settled; deposits
        // still held are the clients' money until then, and deposits put into a sale are in that sale's payment.
        $keptDeposits = collect();
        $heldDeposits = 0.0;
        if (Schema::hasColumn('inventory_appointments', 'deposit_status')) {
            $onAppointments = fn ($q) => $b && Schema::hasColumn('inventory_appointments', 'branch_id') ? $q->where('branch_id', $branch) : $q;
            $keptDeposits = $onAppointments(DB::table('inventory_appointments')
                ->where('deposit_status', 'forfeited')
                ->whereBetween('deposit_resolved_at', self::utcDays($f, $t)))
                ->groupBy('deposit_method')
                ->selectRaw('deposit_method as method, SUM(deposit_amount) as amount')
                ->pluck('amount', 'method');
            $heldDeposits = (float) $onAppointments(DB::table('inventory_appointments')->where('deposit_status', 'held'))->sum('deposit_amount');
        }
        $otherIncome = (float) $keptDeposits->sum();

        $collections = $onSales(DB::table('inventory_sale_payments as p')
            ->join('inventory_sales as s', 's.id', '=', 'p.sale_id')
            ->whereNull('s.cancelled_at')
            ->whereBetween('p.paid_at', self::utcDays($f, $t)))
            ->groupBy(DB::raw('COALESCE(p.method_extended, p.method)'))
            ->selectRaw('COALESCE(p.method_extended, p.method) as method, SUM(p.amount) as amount')
            ->orderByRaw('SUM(p.amount) DESC')
            ->get()
            ->map(fn ($r) => ['method' => (string) $r->method, 'amount' => (float) $r->amount])
            ->keyBy('method');
        foreach ($keptDeposits as $method => $amount) {
            $key = (string) ($method ?: 'cash');
            $collections[$key] = ['method' => $key, 'amount' => (float) ($collections[$key]['amount'] ?? 0) + (float) $amount];
        }
        $collections = $collections->sortByDesc('amount')->map(fn ($r) => ['method' => $r['method'], 'amount' => self::money($r['amount'])])->values();

        $sales = $onSales(DB::table('inventory_sales')
            ->whereNull('cancelled_at')
            ->whereBetween('created_at', self::utcDays($f, $t)), 'branch_id');
        $outstanding = (float) ((clone $sales)->whereIn('payment_status', ['debt', 'partial'])->selectRaw('COALESCE(SUM(total - paid_total), 0) as due')->first()->due ?? 0);
        $cancelled = $onSales(DB::table('inventory_sales')
            ->whereNotNull('cancelled_at')
            ->whereBetween('created_at', self::utcDays($f, $t)), 'branch_id')
            ->selectRaw('COUNT(*) as n, COALESCE(SUM(total), 0) as total')
            ->first();

        // Clients served: each different client once, plus each walk-in sale (nobody to count twice).
        $servedSales = $onSales(DB::table('inventory_sales as s')
            ->whereNull('s.cancelled_at')
            ->whereBetween('s.created_at', self::utcDays($f, $t)))
            ->whereExists(fn ($q) => $q->select(DB::raw(1))->from('inventory_sale_items as si')->whereColumn('si.sale_id', 's.id')->where('si.is_service', true));
        $clients = (int) (clone $servedSales)->whereNotNull('s.customer_id')->distinct()->count('s.customer_id')
            + (int) (clone $servedSales)->whereNull('s.customer_id')->count();

        return [
            'from' => $f,
            'to' => $t,
            'service_revenue' => self::money($serviceRevenue),
            'goods_revenue' => self::money($goodsRevenue),
            'revenue' => self::money($serviceRevenue + $goodsRevenue),
            'discounts' => self::money($discounts),
            'cost_of_goods' => self::money($costOfGoods),
            // Where the profit comes from, before the running costs (rent, salaries...): goods sold (rasta, shampoo) against services
            // (braiding). The goods' profit is what they sold for less what they cost; a service's is what it brought in less the goods
            // it used up and the stylists' commission on it. Together they are the gross profit less the commissions.
            'goods_cost' => self::money($goodsCost),
            'goods_profit' => self::money($goodsRevenue - $goodsCost),
            'services_profit' => self::money($serviceRevenue - $materialsCost - $commissions),
            'materials_cost' => self::money($materialsCost),
            'gross_profit' => self::money($gross),
            'expenses' => self::money($expenses['total']),
            'expenses_by_category' => $expenses['by_category'],
            'commissions' => self::money($commissions),
            'salaries' => self::money($salaries),
            'operating_costs' => self::money($operating),
            'vat' => ['total' => self::money($vatRows->sum('vat')), 'by_rate' => $vatRows->all()],
            'other_income' => self::money($otherIncome),
            'deposits_held' => self::money($heldDeposits),
            'net_profit' => self::money($gross - $operating + $otherIncome),
            'collections' => $collections,
            'collected' => self::money($collections->sum('amount')),
            'outstanding' => self::money($outstanding),
            'cancelled' => ['count' => (int) ($cancelled->n ?? 0), 'total' => self::money($cancelled->total ?? 0)],
            'sales' => (int) (clone $sales)->count(),
            'clients' => $clients,
        ];
    }

    /** The figures that are profit, or what staff are paid: shown only to those who hold the profit right. */
    public const PROFIT_KEYS = ['cost_of_goods', 'goods_cost', 'goods_profit', 'services_profit', 'materials_cost', 'gross_profit', 'commissions', 'salaries', 'operating_costs', 'net_profit'];

    /**
     * The same figures without any profit, and without what staff are paid (the keys are removed wherever they are, not zeroed: a zero
     * would read as "no profit"). `profit_hidden` tells the app why they are missing.
     *
     * @param  array<string, mixed>  $data
     * @param  array<int, string>  $also  more keys to drop (a report that names its own profit lines)
     * @return array<string, mixed>
     */
    public static function withoutProfit(array $data, array $also = []): array
    {
        $drop = array_merge(self::PROFIT_KEYS, $also);
        $strip = function (array $a) use (&$strip, $drop) {
            foreach ($a as $k => $v) {
                if (is_string($k) && in_array($k, $drop, true)) {
                    unset($a[$k]);
                } elseif (is_array($v)) {
                    $a[$k] = $strip($v);
                }
            }

            return $a;
        };

        // Collections and models inside the data are turned into plain arrays first, so nothing nested escapes the strip.
        $plain = json_decode(json_encode($data), true);

        return $strip($plain) + ['profit_hidden' => true];
    }

    /**
     * What the dashboard shows: the same figures for today, this week, this month and this year, who earned the
     * most, what sells best, and the day's diary.
     *
     * @return array<string, mixed>
     */
    /**
     * [$chosenFrom]..[$chosenTo] (days in Tanzania), when given, is the period the dashboard is looking at (yesterday, a past month): the money
     * received, the best services and stylists then follow it instead of this month, and `selected` holds its figures. The table of
     * today / this week / this month / this year stays as it is.
     */
    public static function overview(Carbon $today, ?int $branch = null, ?Carbon $chosenFrom = null, ?Carbon $chosenTo = null): array
    {
        $b = $branch !== null && Schema::hasColumn('inventory_sales', 'branch_id');
        $periods = [
            'today' => [$today->copy()->startOfDay(), $today],
            'week' => [$today->copy()->startOfWeek(), $today],
            'month' => [$today->copy()->startOfMonth(), $today],
            'year' => [$today->copy()->startOfYear(), $today],
        ];
        $out = [];
        foreach ($periods as $name => [$from, $to]) {
            $s = self::summary($from, $to, $branch);
            $out[$name] = [
                'revenue' => $s['revenue'],
                'expenses' => $s['expenses'],
                'net_profit' => $s['net_profit'],
                'clients' => $s['clients'],
                'sales' => $s['sales'],
            ];
        }

        $ranged = $chosenFrom !== null && $chosenTo !== null;
        $first = $ranged ? $chosenFrom->copy()->startOfDay() : $periods['month'][0];
        $last = $ranged ? $chosenTo->copy()->startOfDay() : $today;
        $month = self::summary($first, $last, $branch);
        $monthFrom = $first->toDateString();
        $monthTo = $last->toDateString();

        $topServices = DB::table('inventory_sale_items as si')
            ->join('inventory_sales as s', 's.id', '=', 'si.sale_id')
            ->leftJoin('inventory_products as p', 'p.id', '=', 'si.product_id')
            ->whereNull('s.cancelled_at')
            ->where('si.is_service', true)
            ->when($b, fn ($q) => $q->where('s.branch_id', $branch))
            ->whereBetween('s.created_at', self::utcDays($monthFrom, $monthTo))
            ->groupBy('si.product_id', 'p.name')
            ->selectRaw('p.name as name, SUM(COALESCE(si.unit_qty, si.quantity)) as times, SUM(' . self::NET . ') as revenue')
            ->orderByRaw('SUM(' . self::NET . ') DESC')
            ->limit(5)
            ->get()
            ->map(fn ($r) => ['name' => (string) ($r->name ?? ''), 'times' => (int) $r->times, 'revenue' => self::money($r->revenue)])
            ->values();

        $topStaff = DB::table('inventory_sale_items as si')
            ->join('inventory_sales as s', 's.id', '=', 'si.sale_id')
            ->whereNull('s.cancelled_at')
            ->where('si.is_service', true)
            ->when($b, fn ($q) => $q->where('s.branch_id', $branch))
            ->whereBetween('s.created_at', self::utcDays($monthFrom, $monthTo))
            ->groupBy('si.staff_id')
            ->selectRaw('si.staff_id as staff_id, MAX(si.staff_name) as name, SUM(' . self::NET . ') as revenue')
            ->orderByRaw('SUM(' . self::NET . ') DESC')
            ->limit(5)
            ->get()
            ->map(fn ($r) => ['staff_id' => $r->staff_id, 'name' => $r->name, 'revenue' => self::money($r->revenue)])
            ->values();

        $diary = ['today' => 0, 'upcoming' => 0];
        if (Schema::hasTable('inventory_appointments')) {
            $now = Carbon::now(AppointmentPlanner::TIMEZONE);
            $onBranch = fn ($q) => $b && Schema::hasColumn('inventory_appointments', 'branch_id') ? $q->where('branch_id', $branch) : $q;
            $diary['today'] = (int) $onBranch(DB::table('inventory_appointments'))
                ->whereIn('status', AppointmentPlanner::ACTIVE)
                ->whereBetween('starts_at', [$now->toDateString() . ' 00:00:00', $now->toDateString() . ' 23:59:59'])
                ->count();
            $diary['upcoming'] = (int) $onBranch(DB::table('inventory_appointments'))
                ->whereIn('status', AppointmentPlanner::ACTIVE)
                ->where('starts_at', '>', $now->toDateString() . ' 23:59:59')
                ->count();
        }

        return [
            'periods' => $out,
            // the period chosen on the dashboard (this month when none was)
            'range' => ['from' => $monthFrom, 'to' => $monthTo],
            'selected' => [
                'revenue' => $month['revenue'],
                'expenses' => $month['expenses'],
                'net_profit' => $month['net_profit'],
                'clients' => $month['clients'],
                'sales' => $month['sales'],
            ],
            'month' => [
                'collections' => $month['collections'],
                'outstanding' => $month['outstanding'],
                'discounts' => $month['discounts'],
            ],
            'top_services' => $topServices,
            'top_staff' => $topStaff,
            'bookings' => $diary,
        ];
    }

    /** @return array{total: float, by_category: array<int, array{category: string, total: int|float, count: int}>} */
    /**
     * What each unit (vitengo: hair, nails, lashes, makeup, spa, the salon as a whole, and any the owner added) brought in, cost and
     * earned between two days. A sale line belongs to the unit of its service or product, an expense to the unit it was recorded
     * against; anything without one is the salon's as a whole. The salaries and the deposits the salon kept belong to no single
     * unit, so they are the whole salon's too. The units together therefore come to exactly the profit and loss report's net profit.
     *
     * @return array<string, mixed>
     */
    public static function byDepartment(Carbon $from, Carbon $to, ?int $branch = null): array
    {
        $f = $from->toDateString();
        $t = $to->toDateString();
        $b = $branch !== null && Schema::hasColumn('inventory_sales', 'branch_id');
        $onSales = fn ($q, string $col = 's.branch_id') => $b ? $q->where($col, $branch) : $q;
        $general = SalonDepartments::generalId();
        $unit = fn ($id) => $id === null ? $general : (int) $id;

        $rows = [];
        foreach (SalonDepartments::all() as $d) {
            $rows[(int) $d->id] = SalonDepartments::present($d) + ['revenue' => 0.0, 'goods_cost' => 0.0, 'materials_cost' => 0.0, 'commissions' => 0.0, 'expenses' => 0.0, 'salaries' => 0.0, 'other_income' => 0.0, 'sales_lines' => 0, 'expense_count' => 0];
        }
        $add = function (?int $id, string $key, float $v) use (&$rows, $general) {
            $id = $id !== null && isset($rows[$id]) ? $id : $general;
            if ($id !== null && isset($rows[$id])) {
                $rows[$id][$key] += $v;
            }
        };

        // what was sold: each line by the unit of its service or product (now: putting a service in a unit sorts its past sales too)
        $hasCommission = Schema::hasColumn('inventory_sale_items', 'commission_amount');
        $lines = $onSales(DB::table('inventory_sale_items as si')
            ->join('inventory_sales as s', 's.id', '=', 'si.sale_id')
            ->leftJoin('inventory_products as p', 'p.id', '=', 'si.product_id')
            ->whereNull('s.cancelled_at')
            ->whereBetween('s.created_at', self::utcDays($f, $t)))
            ->groupBy('p.department_id')
            ->selectRaw('p.department_id as dep, COUNT(*) as n, COALESCE(SUM(' . self::NET . '), 0) as net, '
                . 'COALESCE(SUM(CASE WHEN si.is_service = 0 THEN si.unit_cost_snapshot * si.quantity ELSE 0 END), 0) as cost, '
                . ($hasCommission ? 'COALESCE(SUM(si.commission_amount), 0)' : '0') . ' as commission')
            ->get();
        foreach ($lines as $l) {
            $id = $unit($l->dep);
            $add($id, 'revenue', (float) $l->net);
            $add($id, 'goods_cost', (float) $l->cost);
            $add($id, 'commissions', (float) $l->commission);
            $add($id, 'sales_lines', (float) $l->n);
        }

        // the goods the services used up, by the unit of the service they were used for
        if (Schema::hasTable('inventory_service_usage')) {
            $used = $onSales(DB::table('inventory_service_usage as u')
                ->join('inventory_sales as s', 's.id', '=', 'u.sale_id')
                ->leftJoin('inventory_sale_items as si', 'si.id', '=', 'u.sale_item_id')
                ->leftJoin('inventory_products as p', 'p.id', '=', 'si.product_id')
                ->whereNull('s.cancelled_at')
                ->whereBetween('s.created_at', self::utcDays($f, $t)))
                ->groupBy('p.department_id')
                ->selectRaw('p.department_id as dep, COALESCE(SUM(u.quantity * u.unit_cost), 0) as cost')
                ->get();
            foreach ($used as $u) {
                $add($unit($u->dep), 'materials_cost', (float) $u->cost);
            }
        }

        // what was spent: the same expenses as the profit and loss report (approved only), by the unit they were recorded against
        $spent = DB::table('inventory_expenses')->whereBetween('expense_date', [$f, $t])
            ->when($b && Schema::hasColumn('inventory_expenses', 'branch_id'), fn ($q) => $q->where('branch_id', $branch))
            ->when(Schema::hasColumn('inventory_expenses', 'status'), fn ($q) => $q->where('status', 'approved'))
            // the owner's personal spending is not a unit's cost (as in the profit and loss)
            ->when(Schema::hasColumn('inventory_expenses', 'is_personal'), fn ($q) => $q->where('is_personal', false))
            ->groupBy('department_id')
            ->selectRaw('department_id as dep, COALESCE(SUM(amount), 0) as total, COUNT(*) as n')
            ->get();
        foreach ($spent as $e) {
            $add($unit($e->dep), 'expenses', (float) $e->total);
            $add($unit($e->dep), 'expense_count', (float) $e->n);
        }

        // salaries and the deposits kept: the salon's as a whole
        $whole = self::summary($from, $to, $branch);
        $add($general, 'salaries', (float) $whole['salaries']);
        $add($general, 'other_income', (float) $whole['other_income']);

        $out = [];
        foreach ($rows as $r) {
            $cost = $r['goods_cost'] + $r['materials_cost'];
            $profit = $r['revenue'] - $cost - $r['commissions'] - $r['expenses'] - $r['salaries'] + $r['other_income'];
            $nothing = $r['revenue'] == 0.0 && $cost == 0.0 && $r['expenses'] == 0.0 && $r['salaries'] == 0.0 && $r['other_income'] == 0.0;
            // a switched-off unit with nothing in the period is left out; one with figures stays so the totals add up
            if (!$r['active'] && $nothing) {
                continue;
            }
            $out[] = [
                'id' => $r['id'], 'code' => $r['code'], 'name' => $r['name'], 'label' => $r['label'], 'active' => $r['active'], 'built_in' => $r['built_in'],
                'revenue' => self::money($r['revenue']),
                'cost' => self::money($cost),
                'commissions' => self::money($r['commissions']),
                'expenses' => self::money($r['expenses']),
                'salaries' => self::money($r['salaries']),
                'other_income' => self::money($r['other_income']),
                'profit' => self::money($profit),
                'sales_lines' => (int) $r['sales_lines'],
                'expense_count' => (int) $r['expense_count'],
            ];
        }

        $sum = fn (string $k) => self::money(array_sum(array_column($out, $k)));

        return [
            'from' => $f,
            'to' => $t,
            'departments' => $out,
            'totals' => [
                'revenue' => $sum('revenue'), 'cost' => $sum('cost'), 'commissions' => $sum('commissions'), 'expenses' => $sum('expenses'),
                'salaries' => $sum('salaries'), 'other_income' => $sum('other_income'), 'profit' => $sum('profit'),
            ],
            // the same figure as the profit and loss report: the units add up to it
            'net_profit' => $whole['net_profit'],
        ];
    }

    /**
     * [$from]..[$to] (`2026-12-01`, days in Tanzania) as the two UTC moments sales and payments are stored in: a sale at 01:00 on
     * 2 December in Dar es Salaam is a sale of the 2nd, not of the 1st (the UTC date).
     *
     * @return array{0: string, 1: string}
     */
    private static function utcDays(string $from, string $to): array
    {
        $tz = AppointmentPlanner::TIMEZONE;

        return [
            Carbon::parse($from, $tz)->startOfDay()->utc()->format('Y-m-d H:i:s'),
            Carbon::parse($to, $tz)->endOfDay()->utc()->format('Y-m-d H:i:s'),
        ];
    }

    private static function expensesBetween(string $from, string $to, ?int $branch = null): array
    {
        $q = DB::table('inventory_expenses')->whereBetween('expense_date', [$from, $to])
            ->when($branch !== null && Schema::hasColumn('inventory_expenses', 'branch_id'), fn ($q) => $q->where('branch_id', $branch));
        if (Schema::hasColumn('inventory_expenses', 'status')) {
            // Waiting for approval or turned down is not yet a cost.
            $q->where('status', 'approved');
        }
        if (Schema::hasColumn('inventory_expenses', 'is_personal')) {
            // The owner's personal spending is not the business's: it is not taken off the profit (as in the monthly report).
            $q->where('is_personal', false);
        }
        $rows = $q->groupBy('category')
            ->orderByRaw('SUM(amount) DESC')
            ->selectRaw('category, SUM(amount) as total, COUNT(*) as n')
            ->get();

        return [
            'total' => (float) $rows->sum('total'),
            'by_category' => $rows->map(fn ($r) => ['category' => (string) $r->category, 'total' => self::money($r->total), 'count' => (int) $r->n])->values()->all(),
        ];
    }

    public static function money(mixed $v): int|float
    {
        $f = round((float) $v, 2);

        return $f == floor($f) ? (int) $f : $f;
    }
}

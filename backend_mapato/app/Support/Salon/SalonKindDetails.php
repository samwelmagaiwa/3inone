<?php

namespace App\Support\Salon;

use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Everything about one of the salon's two kinds of sales, for its own page on the web ("All service details", "All goods details").
 *
 *   sales       the lines of that kind sold in the period (by the Tanzanian day of the sale), cancelled sales left out
 *   expenses    the approved business expenses of that kind: one recorded in the Shop unit (duka) is a cost of the goods, one in any
 *               other unit (or none, which is "general") a cost of the services. The owner's personal spending is not counted.
 *   received    all the money received in the period, by how it was paid (cash, bank, M-Pesa ...); the cash part is
 *   cash        cash received in the period (by the day it was paid, old debts too), each payment shared between services and goods by
 *               what its sale held of each; the expenses paid in cash are taken off it, and what is left is the cash in hand.
 *
 * Tables: by unit, each service or product of that kind sold in the period (with its figures), each line sold, each expense.
 */
final class SalonKindDetails
{
    public const KINDS = ['services', 'goods'];

    /** The most lines and expenses one page lists (the totals count them all). */
    public const LIST_LIMIT = 1000;

    public static function build(string $kind, Carbon $from, Carbon $to, ?int $branch = null): array
    {
        $service = $kind === 'services';
        $f = $from->toDateString();
        $t = $to->toDateString();
        $window = self::utcDays($f, $t);
        $b = $branch !== null && Schema::hasColumn('inventory_sales', 'branch_id');
        $isService = Schema::hasColumn('inventory_sale_items', 'is_service') ? 'COALESCE(si.is_service, p.is_service, 0)' : 'COALESCE(p.is_service, 0)';
        $ofKind = fn ($q) => $q->whereRaw($isService . ' = ' . ($service ? '1' : '0'));
        $hasDeps = SalonDepartments::available() && Schema::hasColumn('inventory_products', 'department_id');
        $general = SalonDepartments::generalId();
        $shop = self::shopId();

        $units = [];
        foreach (SalonDepartments::all() as $d) {
            $units[(int) $d->id] = SalonDepartments::present($d) + ['sales' => 0.0, 'qty' => 0, 'lines' => 0, 'cost' => 0.0, 'expenses' => 0.0, 'expense_count' => 0];
        }
        $unitOf = fn ($id) => $id !== null && isset($units[(int) $id]) ? (int) $id : $general;

        // ── what was sold, line by line
        $lineQuery = fn () => $ofKind(DB::table('inventory_sale_items as si')
            ->join('inventory_sales as s', 's.id', '=', 'si.sale_id')
            ->leftJoin('inventory_products as p', 'p.id', '=', 'si.product_id')
            ->whereNull('s.cancelled_at')->where('s.payment_status', '!=', 'cancelled')
            ->whereBetween('s.created_at', $window)
            ->when($b, fn ($q) => $q->where('s.branch_id', $branch)));
        $qtyExpr = Schema::hasColumn('inventory_sale_items', 'unit_qty') ? 'COALESCE(si.unit_qty, si.quantity)' : 'si.quantity';

        $byProduct = $lineQuery()->groupBy('si.product_id')
            ->selectRaw('si.product_id as pid, COUNT(*) as n, SUM(' . $qtyExpr . ') as qty, SUM(si.total) as sales, SUM(si.unit_cost_snapshot * si.quantity) as cost')
            ->get()->keyBy('pid');

        // every service or product of the kind, the ones not sold in the period too
        $productCols = ['p.id', 'p.name', 'p.sku', 'p.category', 'p.selling_price', 'p.cost_price', 'p.quantity', 'p.min_stock', 'p.unit', 'p.status'];
        foreach (['department_id', 'duration_minutes', 'is_service'] as $c) {
            if (Schema::hasColumn('inventory_products', $c)) {
                $productCols[] = 'p.' . $c;
            }
        }
        $products = DB::table('inventory_products as p')
            ->when(Schema::hasColumn('inventory_products', 'deleted_at'), fn ($q) => $q->whereNull('p.deleted_at'))
            ->when(Schema::hasColumn('inventory_products', 'is_service'), fn ($q) => $q->where('p.is_service', $service))
            ->orderBy('p.name')->get($productCols)->keyBy('id');
        // a line of the kind whose product changed kind (or was removed) still shows, under its own name
        $missing = array_diff(array_map('intval', $byProduct->keys()->all()), array_map('intval', $products->keys()->all()));
        if ($missing) {
            foreach (DB::table('inventory_products as p')->whereIn('p.id', $missing)->get($productCols) as $p) {
                $products[$p->id] = $p;
            }
        }

        $items = [];
        $totals = ['sales' => 0.0, 'qty' => 0, 'lines' => 0, 'cost' => 0.0];
        foreach ($products as $p) {
            $sold = $byProduct[$p->id] ?? null;
            $unit = $unitOf($hasDeps ? ($p->department_id ?? null) : null);
            $sales = $sold ? (float) $sold->sales : 0.0;
            $qty = $sold ? (int) $sold->qty : 0;
            $cost = $sold && !$service ? (float) $sold->cost : 0.0;
            if ($unit !== null && isset($units[$unit])) {
                $units[$unit]['sales'] += $sales;
                $units[$unit]['qty'] += $qty;
                $units[$unit]['lines'] += $sold ? (int) $sold->n : 0;
                $units[$unit]['cost'] += $cost;
            }
            $totals['sales'] += $sales;
            $totals['qty'] += $qty;
            $totals['lines'] += $sold ? (int) $sold->n : 0;
            $totals['cost'] += $cost;
            $item = [
                'id' => (int) $p->id,
                'name' => (string) $p->name,
                'sku' => $p->sku,
                'category' => $p->category,
                'department_id' => $unit,
                'unit_label' => $unit !== null && isset($units[$unit]) ? $units[$unit]['label'] : null,
                'price' => SalonFinance::money($p->selling_price),
                'active' => ($p->status ?? 'active') === 'active',
                'qty' => $qty,
                'sales' => SalonFinance::money($sales),
            ];
            if ($service) {
                $item['duration_minutes'] = isset($p->duration_minutes) ? (int) $p->duration_minutes : null;
            } else {
                $item += [
                    'stock' => (int) $p->quantity,
                    'min_stock' => (int) $p->min_stock,
                    'measure' => $p->unit,
                    'cost_price' => SalonFinance::money($p->cost_price),
                    'stock_value' => SalonFinance::money((float) $p->quantity * (float) $p->cost_price),
                    'cost' => SalonFinance::money($cost),
                    'profit' => SalonFinance::money($sales - $cost),
                ];
            }
            $items[] = $item;
        }
        // sold first (the most first), then the rest by name
        // only what was sold in the period (the pages are about sales, not the price list), the most first
        $items = array_values(array_filter($items, fn ($i) => $i['qty'] > 0 || $i['sales'] != 0));
        usort($items, fn ($a, $c) => [$c['sales'], $a['name']] <=> [$a['sales'], $c['name']]);

        $staffCol = Schema::hasColumn('inventory_sale_items', 'staff_name') ? 'si.staff_name' : DB::raw('NULL as staff_name');
        $overrideCol = Schema::hasColumn('inventory_sales', 'customer_name_override') ? 's.customer_name_override' : DB::raw('NULL as customer_name_override');
        $lines = $lineQuery()->leftJoin('inventory_customers as c', 'c.id', '=', 's.customer_id')
            ->orderByDesc('s.created_at')->orderByDesc('si.id')->limit(self::LIST_LIMIT)
            ->get(['si.id', 's.id as sale_id', 's.number', 's.created_at', 's.payment_status', 'p.name as item', 'si.quantity', DB::raw($qtyExpr . ' as qty'), 'si.unit_price', 'si.total', 'si.unit_cost_snapshot', $staffCol, 'c.name as client', $overrideCol, $hasDeps ? 'p.department_id' : DB::raw('NULL as department_id')])
            ->map(fn ($l) => [
                'id' => (int) $l->id,
                'sale_id' => (int) $l->sale_id,
                'department_id' => $unitOf($l->department_id),
                'receipt' => $l->number,
                'at' => Carbon::parse($l->created_at, 'UTC')->setTimezone(AppointmentPlanner::TIMEZONE)->format('Y-m-d H:i'),
                'client' => $l->client ?: ($l->customer_name_override ?: null),
                'item' => $l->item,
                'staff' => $l->staff_name,
                'qty' => (int) $l->qty,
                'price' => SalonFinance::money($l->unit_price),
                'amount' => SalonFinance::money($l->total),
                'status' => $l->payment_status,
            ] + ($service ? [] : [
                'cost' => SalonFinance::money((float) $l->unit_cost_snapshot * (int) $l->quantity),
                'profit' => SalonFinance::money((float) $l->total - (float) $l->unit_cost_snapshot * (int) $l->quantity),
            ]))->all();

        // ── what was spent: the Shop unit's expenses are the goods', every other one the services'
        $expenses = self::expenseQuery($f, $t, $branch)
            ->when($service && $shop !== null, fn ($q) => $q->where(fn ($w) => $w->whereNull('department_id')->orWhere('department_id', '!=', $shop)))
            ->when(!$service, fn ($q) => $shop !== null ? $q->where('department_id', $shop) : $q->whereRaw('1 = 0'));
        $hasMethod = Schema::hasColumn('inventory_expenses', 'payment_method');
        $expenseRows = (clone $expenses)->orderByDesc('expense_date')->orderByDesc('id')->limit(self::LIST_LIMIT)
            ->get(['id', 'expense_date', 'category', 'description', 'amount', 'department_id', $hasMethod ? 'payment_method' : DB::raw('NULL as payment_method')]);
        $byUnit = (clone $expenses)->groupBy('department_id')->selectRaw('department_id as dep, SUM(amount) as total, COUNT(*) as n')->get();
        $spent = 0.0;
        foreach ($byUnit as $e) {
            $spent += (float) $e->total;
            $u = $unitOf($e->dep);
            if ($u !== null && isset($units[$u])) {
                $units[$u]['expenses'] += (float) $e->total;
                $units[$u]['expense_count'] += (int) $e->n;
            }
        }
        $cashSpent = (float) (clone $expenses)
            ->when($hasMethod, fn ($q) => $q->where(fn ($w) => $w->whereNull('payment_method')->orWhere('payment_method', 'cash')))
            ->sum('amount');

        // ── cash received: each cash payment shared by what its sale held of this kind
        $received = self::receivedByMethod($window, $b ? $branch : null, $isService, $service);
        $cashReceived = $received['cash'] ?? 0.0;

        $unitRows = [];
        foreach ($units as $u) {
            $nothing = $u['sales'] == 0.0 && $u['expenses'] == 0.0;
            if (!$u['active'] && $nothing) {
                continue;
            }
            $unitRows[] = [
                'id' => $u['id'], 'code' => $u['code'], 'name' => $u['name'], 'label' => $u['label'], 'active' => $u['active'],
                'sales' => SalonFinance::money($u['sales']), 'qty' => $u['qty'], 'lines' => $u['lines'],
                'expenses' => SalonFinance::money($u['expenses']), 'expense_count' => $u['expense_count'],
                'balance' => SalonFinance::money($u['sales'] - $u['expenses']),
            ] + ($service ? [] : ['cost' => SalonFinance::money($u['cost']), 'profit' => SalonFinance::money($u['sales'] - $u['cost'] - $u['expenses'])]);
        }

        $cards = [
            'sales' => SalonFinance::money($totals['sales']),
            'qty' => $totals['qty'],
            'lines' => $totals['lines'],
            'expenses' => SalonFinance::money($spent),
            'expense_count' => (int) $byUnit->sum('n'),
            'cash_received' => SalonFinance::money($cashReceived),
            'received_total' => SalonFinance::money(array_sum($received)),
            'cash_expenses' => SalonFinance::money($cashSpent),
            'cash_in_hand' => SalonFinance::money($cashReceived - $cashSpent),
            // what goes to the bank (the goods' to NBC, the services' to NMB): all the money received for this kind, by any way
            // (lipa namba, cash, bank), less all its expenses. Late in/out money is never in it (it is not in the sale's payments).
            'bank' => SalonFinance::money(array_sum($received) - $spent),
        ];
        if ($service) {
            $cards['services_count'] = count($items);
        } else {
            $cards += [
                'products_count' => count($items),
                'low_stock' => count(array_filter($items, fn ($i) => $i['active'] && $i['stock'] <= $i['min_stock'])),
                'stock_value' => SalonFinance::money(array_sum(array_column($items, 'stock_value'))),
                'cost' => SalonFinance::money($totals['cost']),
                'profit' => SalonFinance::money($totals['sales'] - $totals['cost'] - $spent),
            ];
        }

        return [
            'kind' => $kind,
            'from' => $f,
            'to' => $t,
            'shop_unit_id' => $shop,
            'cards' => $cards,
            'units' => $unitRows,
            // all the money received, by how it was paid (the cash card opens it)
            'received' => array_values(array_filter(array_map(fn ($way, $amount) => ['method' => $way, 'amount' => SalonFinance::money($amount)], array_keys($received), $received), fn ($r) => $r['amount'] != 0)),
            'items' => $items,
            'lines' => $lines,
            'expenses' => $expenseRows->map(fn ($e) => [
                'id' => (int) $e->id,
                'date' => (string) $e->expense_date,
                'category' => $e->category,
                'description' => $e->description,
                'amount' => SalonFinance::money($e->amount),
                'method' => $e->payment_method ?: 'cash',
                'department_id' => $unitOf($e->department_id),
                'unit_label' => ($u = $unitOf($e->department_id)) !== null && isset($units[$u]) ? $units[$u]['label'] : null,
            ])->all(),
            'truncated' => ['lines' => $totals['lines'] > count($lines), 'expenses' => (int) $byUnit->sum('n') > $expenseRows->count()],
        ];
    }

    /** The cost and profit figures, for whoever may not see them (they are removed, not zeroed). */
    public const OWNER_KEYS = ['cost', 'profit', 'cost_price', 'stock_value'];

    public static function shopId(): ?int
    {
        if (!SalonDepartments::available()) {
            return null;
        }
        SalonDepartments::ensure();
        $id = DB::table('inventory_departments')->where('code', SalonDepartments::SHOP)->value('id');

        return $id === null ? null : (int) $id;
    }

    private static function expenseQuery(string $f, string $t, ?int $branch)
    {
        return DB::table('inventory_expenses')->whereBetween('expense_date', [$f, $t])
            ->when($branch !== null && Schema::hasColumn('inventory_expenses', 'branch_id'), fn ($q) => $q->where('branch_id', $branch))
            ->when(Schema::hasColumn('inventory_expenses', 'status'), fn ($q) => $q->where('status', 'approved'))
            ->when(Schema::hasColumn('inventory_expenses', 'is_personal'), fn ($q) => $q->where('is_personal', false))
            ->when(Schema::hasColumn('inventory_expenses', 'deleted_at'), fn ($q) => $q->whereNull('deleted_at'));
    }

    /**
     * The money received in the period (by the day it was paid, old debts too) for this kind, by how it was paid: cash, bank, M-Pesa,
     * Mixx ... (the channel when one was named, else the method). Each payment is shared by what its sale held of each kind.
     *
     * @return array<string, float> way => amount
     */
    private static function receivedByMethod(array $window, ?int $branch, string $isService, bool $service): array
    {
        // Grouped by the plain columns (MariaDB's strict GROUP BY refuses an expression there); the way is worked out here.
        $extended = Schema::hasColumn('inventory_sale_payments', 'method_extended');
        $payments = DB::table('inventory_sale_payments as pay')->join('inventory_sales as s', 's.id', '=', 'pay.sale_id')
            ->whereNull('s.cancelled_at')->whereBetween('pay.paid_at', $window)
            ->when($branch !== null, fn ($q) => $q->where('s.branch_id', $branch))
            ->groupBy(array_merge(['pay.sale_id', 'pay.method'], $extended ? ['pay.method_extended'] : []))
            ->selectRaw('pay.sale_id as sid, pay.method as method, ' . ($extended ? 'pay.method_extended' : 'NULL') . ' as method_extended, SUM(pay.amount) as amount')->get()
            ->map(function ($p) {
                $p->way = ($p->method_extended ?? '') !== '' ? $p->method_extended : $p->method;

                return $p;
            });
        $by = [];
        foreach ($payments->chunk(500) as $chunk) {
            $shares = DB::table('inventory_sale_items as si')->leftJoin('inventory_products as p', 'p.id', '=', 'si.product_id')
                ->whereIn('si.sale_id', $chunk->pluck('sid')->unique()->all())->groupBy('si.sale_id')
                ->selectRaw('si.sale_id as sid, SUM(si.total) as all_total, SUM(CASE WHEN ' . $isService . ' = 1 THEN si.total ELSE 0 END) as svc_total')
                ->get()->keyBy('sid');
            foreach ($chunk as $p) {
                $s = $shares[$p->sid] ?? null;
                if ($s === null || (float) $s->all_total <= 0) {
                    continue;
                }
                $svc = (float) $s->svc_total / (float) $s->all_total;
                $way = (string) ($p->way ?: 'cash');
                $by[$way] = ($by[$way] ?? 0.0) + (float) $p->amount * ($service ? $svc : 1 - $svc);
            }
        }
        arsort($by);

        return $by;
    }

    private static function utcDays(string $from, string $to): array
    {
        $tz = AppointmentPlanner::TIMEZONE;

        return [
            Carbon::parse($from, $tz)->startOfDay()->utc()->format('Y-m-d H:i:s'),
            Carbon::parse($to, $tz)->endOfDay()->utc()->format('Y-m-d H:i:s'),
        ];
    }
}

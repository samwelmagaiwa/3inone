<?php

namespace App\Support\Inventory;

use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Everything the owner reads for a month, in one place: the figures, how they compare with the month before, where the
 * business stands (stock, debts, capital), the profit target and how close the month got, and the products and customers
 * behind the numbers. {@see MonthlyFigures} says how each number is worked out.
 */
final class MonthlyReport
{
    /** How many sleeping products and debtors the report page lists; the rest are one tap away ("More"). */
    public const SLEEPING_SHOWN = 6;
    public const DEBTORS_SHOWN = 10;

    /** @return array<string, mixed> */
    public static function build(string $month, ?int $branch = null): array
    {
        $current = MonthlyFigures::currentMonth();
        $isCurrent = $month === $current;
        $isFuture = $month > $current;
        [$first, $last] = MonthlyFigures::bounds($month);
        $today = Carbon::now(MonthlyFigures::TIMEZONE);

        $figures = MonthlyFigures::for($month, null, $branch);
        $prevMonth = MonthlyFigures::previousMonth($month);
        $prevFull = MonthlyFigures::for($prevMonth, null, $branch);
        // A month in progress is compared with the same days of the month before, so it is not "down" only because it is young.
        $elapsed = $isCurrent ? $today->day : null;
        $prevSame = $isCurrent ? MonthlyFigures::for($prevMonth, $elapsed, $branch) : $prevFull;

        $compare = [
            'sales' => MonthlyFigures::compare($figures['sales'], $prevSame['sales']),
            'gross_profit' => MonthlyFigures::compare($figures['gross_profit'], $prevSame['gross_profit']),
            'expenses' => MonthlyFigures::compare($figures['expenses'], $prevSame['expenses']),
            'net_profit' => MonthlyFigures::compare($figures['net_profit'], $prevSame['net_profit']),
            // a salon's two kinds of sales: its services and its goods
            'services' => MonthlyFigures::compare($figures['services_sales'], $prevSame['services_sales']),
            'goods' => MonthlyFigures::compare($figures['goods_sales'], $prevSame['goods_sales']),
        ];
        // For spending, "down" is good: the app says so with `good`, so the screen does not have to know.
        foreach ($compare as $k => &$c) {
            $c['good'] = $k === 'expenses' ? $c['direction'] !== 'up' : $c['direction'] !== 'down';
        }
        unset($c);

        // Where the business stands: live for this month (and remembered), as remembered for a past one.
        if ($isCurrent) {
            MonthlyFigures::remember($month);
        }
        $position = $isCurrent ? MonthlyFigures::position() : MonthlyFigures::remembered($month);
        $opening = MonthlyFigures::remembered($prevMonth);
        $capital = $position !== null && $opening !== null
            ? MonthlyFigures::compare((float) $position['capital'], (float) $opening['capital'])
            : null;

        // The full lists are worked out once; the report shows the first few and says how many there are, and the "More" pages show all.
        $sleeping = self::slowStock(100000);
        $owing = self::debtors(100000);

        return [
            'month' => $month,
            'branch_id' => $branch,
            'is_current' => $isCurrent,
            'is_future' => $isFuture,
            'days_elapsed' => $isCurrent ? $today->day : ($isFuture ? 0 : $first->daysInMonth),
            'days_in_month' => $first->daysInMonth,
            'figures' => $figures,
            'previous' => ['month' => $prevMonth, 'like_for_like' => $isCurrent, 'figures' => $prevSame, 'full' => $prevFull],
            'compare' => $compare,
            'overall' => self::overall($compare['net_profit'], $compare['sales']),
            'position' => $position === null ? null : $position + ['as_of' => $isCurrent ? $today->toDateString() : $last->toDateString()],
            'opening_position' => $opening,
            'capital_change' => $capital,
            'target' => self::target($month, (float) $figures['net_profit'], $isCurrent, $isFuture, $first->daysInMonth, $isCurrent ? $today->day : null),
            'top_products' => self::topProducts($first, $last, 5, $branch),
            'profit_by_category' => self::profitByCategory($first, $last, $branch),
            'top_customers' => self::topCustomers($first, $last, 5, $branch),
            'slow_stock' => array_slice($sleeping, 0, self::SLEEPING_SHOWN),
            'slow_stock_count' => count($sleeping),
            'slow_stock_value' => round((float) array_sum(array_column($sleeping, 'value')), 2),
            'debtors' => array_slice($owing, 0, self::DEBTORS_SHOWN),
            'debtors_count' => count($owing),
            'debtors_total' => round((float) array_sum(array_column($owing, 'owed')), 2),
            'creditors' => OpeningDebts::list(OpeningDebts::PAYABLE)->take(8)->all(),
            'owner_figures' => true,
        ];
    }

    /**
     * One day in full, in the same shape as a month (so every screen reads it alike): what was sold, spent and earned that day,
     * against the day before, with the day's best products, categories and customers. Where the business stands is known only for
     * today (the past cannot be recomputed from today's stock); a day has no target. `day` and `period` say it is a day.
     *
     * @return array<string, mixed>
     */
    public static function buildDay(string $day, ?int $branch = null): array
    {
        $d = Carbon::createFromFormat('!Y-m-d', $day, MonthlyFigures::TIMEZONE)->startOfDay();
        $today = Carbon::now(MonthlyFigures::TIMEZONE)->startOfDay();
        $isToday = $d->equalTo($today);
        $isFuture = $d->greaterThan($today);
        $month = $d->format('Y-m');

        $figures = MonthlyFigures::between($d, $d, $branch, $month) + ['day' => $d->toDateString()];
        $prevDay = $d->copy()->subDay();
        $prev = MonthlyFigures::between($prevDay, $prevDay, $branch) + ['day' => $prevDay->toDateString()];

        $compare = [
            'sales' => MonthlyFigures::compare($figures['sales'], $prev['sales']),
            'gross_profit' => MonthlyFigures::compare($figures['gross_profit'], $prev['gross_profit']),
            'expenses' => MonthlyFigures::compare($figures['expenses'], $prev['expenses']),
            'net_profit' => MonthlyFigures::compare($figures['net_profit'], $prev['net_profit']),
            'services' => MonthlyFigures::compare($figures['services_sales'], $prev['services_sales']),
            'goods' => MonthlyFigures::compare($figures['goods_sales'], $prev['goods_sales']),
        ];
        foreach ($compare as $k => &$c) {
            $c['good'] = $k === 'expenses' ? $c['direction'] !== 'up' : $c['direction'] !== 'down';
        }
        unset($c);

        $position = $isToday ? MonthlyFigures::position() : null;
        $sleeping = self::slowStock(100000);
        $owing = self::debtors(100000);

        return [
            'month' => $month,
            'day' => $d->toDateString(),
            'period' => 'day',
            'branch_id' => $branch,
            'is_current' => $isToday,
            'is_future' => $isFuture,
            'days_elapsed' => $isFuture ? 0 : 1,
            'days_in_month' => 1,
            'figures' => $figures,
            'previous' => ['month' => $prevDay->format('Y-m'), 'day' => $prevDay->toDateString(), 'like_for_like' => false, 'figures' => $prev, 'full' => $prev],
            'compare' => $compare,
            'overall' => self::overall($compare['net_profit'], $compare['sales']),
            'position' => $position === null ? null : $position + ['as_of' => $today->toDateString()],
            'opening_position' => null,
            'capital_change' => null,
            'target' => null,
            'top_products' => self::topProducts($d, $d, 5, $branch),
            'profit_by_category' => self::profitByCategory($d, $d, $branch),
            'top_customers' => self::topCustomers($d, $d, 5, $branch),
            'slow_stock' => array_slice($sleeping, 0, self::SLEEPING_SHOWN),
            'slow_stock_count' => count($sleeping),
            'slow_stock_value' => round((float) array_sum(array_column($sleeping, 'value')), 2),
            'debtors' => array_slice($owing, 0, self::DEBTORS_SHOWN),
            'debtors_count' => count($owing),
            'debtors_total' => round((float) array_sum(array_column($owing, 'owed')), 2),
            'creditors' => OpeningDebts::list(OpeningDebts::PAYABLE)->take(8)->all(),
            'owner_figures' => true,
        ];
    }

    /**
     * The report as a person without the owner's rights may see it: what was sold and spent, but not what the business earns or is
     * worth. Profit, cost of goods, the profit target, where the business stands (stock, debts, capital) and what it owes are taken
     * out. The structure stays the same (numbers are zero, the rest empty) so no screen breaks, and `owner_figures` says so.
     *
     * @param array<string, mixed> $r
     * @return array<string, mixed>
     */
    public static function withoutOwnerFigures(array $r): array
    {
        $strip = fn (array $f): array => ['cost_of_goods' => 0.0, 'gross_profit' => 0.0, 'net_profit' => 0.0, 'margin_percent' => null] + $f;
        $r['figures'] = $strip($r['figures']);
        $r['previous']['figures'] = $strip($r['previous']['figures']);
        $r['previous']['full'] = $strip($r['previous']['full']);
        $none = MonthlyFigures::compare(0.0, 0.0) + ['good' => true];
        $r['compare']['gross_profit'] = $none;
        $r['compare']['net_profit'] = $none;
        $r['overall'] = self::overall($none, $r['compare']['sales']);
        $r['position'] = null;
        $r['opening_position'] = null;
        $r['capital_change'] = null;
        $r['target'] = null;
        $r['creditors'] = [];
        $r['top_products'] = array_map(fn (array $p) => ['profit' => 0.0] + $p, $r['top_products']);
        // what each category sold stays; what it earned (and what it cost) does not
        $r['profit_by_category'] = self::withoutProfit($r['profit_by_category'] ?? []);
        $r['owner_figures'] = false;

        return $r;
    }

    /** The headline: did the month do better, the same, or worse than the one before, and by how much. */
    private static function overall(array $profit, array $sales): array
    {
        $lead = abs($profit['before']) > 0.005 || abs($profit['now']) > 0.005 ? $profit : $sales;

        return ['direction' => $lead['direction'], 'percent' => $lead['percent'], 'based_on' => $lead === $profit ? 'profit' : 'sales'];
    }

    /** @return array<string, mixed>|null */
    private static function target(string $month, float $profit, bool $isCurrent, bool $isFuture, int $daysInMonth, ?int $day): ?array
    {
        $row = Schema::hasTable('inventory_targets') ? DB::table('inventory_targets')->where('month', $month)->first() : null;
        if ($row === null) {
            return null;
        }
        $target = (float) $row->profit_target;
        $progress = $target > 0 ? round($profit / $target * 100, 1) : null;
        // What the month should have earned by today if the target is met evenly.
        $expected = $isCurrent && $day !== null ? round($target * $day / $daysInMonth, 2) : ($isFuture ? 0.0 : $target);
        $status = match (true) {
            $profit >= $target => 'reached',
            $isFuture => 'not_started',
            !$isCurrent => 'missed',
            $profit >= $expected => 'on_track',
            default => 'behind',
        };

        return [
            'profit_target' => round($target, 2),
            'profit' => round($profit, 2),
            'progress_percent' => $progress,
            'left' => round(max(0, $target - $profit), 2),
            'over_by' => round(max(0, $profit - $target), 2),
            'expected_by_today' => $expected,
            'days_left' => $isCurrent && $day !== null ? $daysInMonth - $day : 0,
            'status' => $status,
        ];
    }

    /** @return array<int, array<string, mixed>> */
    public static function topProducts(Carbon $first, Carbon $last, int $limit = 5, ?int $branch = null): array
    {
        $from = $first->copy()->startOfDay()->utc()->format('Y-m-d H:i:s');
        $to = $last->copy()->endOfDay()->utc()->format('Y-m-d H:i:s');

        return DB::table('inventory_sale_items as si')
            ->join('inventory_sales as s', 's.id', '=', 'si.sale_id')
            ->join('inventory_products as p', 'p.id', '=', 'si.product_id')
            ->whereNull('s.cancelled_at')->where('s.payment_status', '!=', 'cancelled')
            ->whereBetween('s.created_at', [$from, $to])
            ->when($branch !== null, fn ($q) => $q->where('s.branch_id', $branch))
            ->groupBy('p.id', 'p.name')
            ->orderByRaw('SUM(si.total - si.unit_cost_snapshot * si.quantity) DESC')
            ->limit($limit)
            ->get(['p.name', DB::raw('SUM(COALESCE(si.unit_qty, si.quantity)) as qty'), DB::raw('SUM(si.total) as sales'), DB::raw('SUM(si.total - si.unit_cost_snapshot * si.quantity) as profit')])
            ->map(fn ($r) => ['name' => $r->name, 'qty' => (int) $r->qty, 'sales' => round((float) $r->sales, 2), 'profit' => round((float) $r->profit, 2)])->all();
    }

    /**
     * What each CATEGORY earned in the month, so everything that belongs together is read together.
     *
     * A product's profit is what it sold for less what it cost. A SERVICE's profit is what it sold for less the goods it used up (shampoo, dye,
     * towels: kept against each sale), and under it come those goods, so the goods used by a service are read beside the profit of that
     * service. Each category has its goods, its services and a total of both; at the end come the totals of goods, of services and of all.
     * `goods` and `services` stay as two plain lists, for the apps that read them so.
     *
     * @return array{goods: array<int, array<string, mixed>>, services: array<int, array<string, mixed>>, categories: array<int, array<string, mixed>>, totals: array<string, array<string, mixed>>}
     */
    public static function profitByCategory(Carbon $first, Carbon $last, ?int $branch = null): array
    {
        $from = $first->copy()->startOfDay()->utc()->format('Y-m-d H:i:s');
        $to = $last->copy()->endOfDay()->utc()->format('Y-m-d H:i:s');

        $rows = DB::table('inventory_sale_items as si')
            ->join('inventory_sales as s', 's.id', '=', 'si.sale_id')
            ->join('inventory_products as p', 'p.id', '=', 'si.product_id')
            ->leftJoin('inventory_categories as c', 'c.id', '=', 'p.category_id')
            ->whereNull('s.cancelled_at')->where('s.payment_status', '!=', 'cancelled')
            ->whereBetween('s.created_at', [$from, $to])
            ->when($branch !== null, fn ($q) => $q->where('s.branch_id', $branch))
            ->groupBy('p.id', 'p.name', 'p.is_service', 'p.category', 'c.name')
            ->get([
                'p.id', 'p.name', 'p.is_service', DB::raw('COALESCE(c.name, p.category) as category'),
                DB::raw('SUM(COALESCE(si.unit_qty, si.quantity)) as qty'), DB::raw('SUM(si.total) as sales'),
                DB::raw('SUM(si.unit_cost_snapshot * si.quantity) as cost'),
            ]);

        // The goods each service used up this month: its cost, and which goods and how many.
        $used = [];
        if (Schema::hasTable('inventory_service_usage')) {
            $usage = DB::table('inventory_service_usage as u')
                ->join('inventory_sale_items as si', 'si.id', '=', 'u.sale_item_id')
                ->join('inventory_sales as s', 's.id', '=', 'u.sale_id')
                ->leftJoin('inventory_products as m', 'm.id', '=', 'u.material_product_id')
                ->whereNull('s.cancelled_at')->where('s.payment_status', '!=', 'cancelled')
                ->whereBetween('s.created_at', [$from, $to])
                ->when($branch !== null, fn ($q) => $q->where('s.branch_id', $branch))
                ->groupBy('si.product_id', 'u.material_product_id', 'm.name')
                ->get(['si.product_id as service_id', 'm.name as material', DB::raw('SUM(u.quantity) as qty'), DB::raw('SUM(u.quantity * u.unit_cost) as cost')]);
            foreach ($usage as $u) {
                $used[(int) $u->service_id][] = ['name' => (string) ($u->material ?? ''), 'qty' => (int) $u->qty, 'cost' => round((float) $u->cost, 2)];
            }
        }

        $groups = [];
        foreach ($rows as $r) {
            $kind = $r->is_service ? 'services' : 'goods';
            $name = trim((string) $r->category);
            $key = $kind . '|' . mb_strtolower($name);
            $groups[$key] ??= ['kind' => $kind, 'category' => $name === '' ? null : $name, 'qty' => 0, 'sales' => 0.0, 'cost' => 0.0, 'items' => []];
            $sales = (float) $r->sales;
            $materials = $kind === 'services' ? ($used[(int) $r->id] ?? []) : [];
            // a service's cost is the goods it used; a product's is what it cost
            $cost = $kind === 'services' ? (float) array_sum(array_column($materials, 'cost')) : (float) $r->cost;
            usort($materials, fn ($a, $b) => $b['cost'] <=> $a['cost']);
            $groups[$key]['qty'] += (int) $r->qty;
            $groups[$key]['sales'] += $sales;
            $groups[$key]['cost'] += $cost;
            $groups[$key]['items'][] = [
                'name' => $r->name, 'qty' => (int) $r->qty, 'sales' => round($sales, 2), 'cost' => round($cost, 2), 'profit' => round($sales - $cost, 2),
                ...($kind === 'services' ? ['materials' => $materials] : []),
            ];
        }

        $out = ['goods' => [], 'services' => []];
        foreach ($groups as $g) {
            usort($g['items'], fn ($a, $b) => $b['profit'] <=> $a['profit']);
            $out[$g['kind']][] = self::part($g['category'], $g['qty'], $g['sales'], $g['cost'], $g['items']);
        }
        foreach (['goods', 'services'] as $kind) {
            usort($out[$kind], fn ($a, $b) => $b['profit'] <=> $a['profit']);
        }

        // One block per category: its goods, its services and both together.
        $cats = [];
        foreach (['goods', 'services'] as $kind) {
            foreach ($out[$kind] as $row) {
                $key = mb_strtolower((string) ($row['category'] ?? ''));
                $cats[$key] ??= ['category' => $row['category'], 'goods' => null, 'services' => null];
                $cats[$key][$kind] = $row;
            }
        }
        $categories = [];
        foreach ($cats as $c) {
            $parts = array_filter([$c['goods'], $c['services']]);
            $categories[] = $c + ['total' => self::part($c['category'], (int) array_sum(array_column($parts, 'qty')), (float) array_sum(array_column($parts, 'sales')), (float) array_sum(array_column($parts, 'cost')), [])];
        }
        usort($categories, fn ($a, $b) => $b['total']['profit'] <=> $a['total']['profit']);
        foreach ($categories as &$c) {
            unset($c['total']['items'], $c['total']['category']);
        }
        unset($c);

        $sum = fn (array $list) => self::part(null, (int) array_sum(array_column($list, 'qty')), (float) array_sum(array_column($list, 'sales')), (float) array_sum(array_column($list, 'cost')), []);
        $totals = ['goods' => $sum($out['goods']), 'services' => $sum($out['services']), 'all' => $sum(array_merge($out['goods'], $out['services']))];
        foreach ($totals as &$tot) {
            unset($tot['items'], $tot['category']);
        }
        unset($tot);

        return $out + ['categories' => $categories, 'totals' => $totals];
    }

    /**
     * The by-category report for ANY period (the Sales screen's "By category"): the same blocks and totals as the month's report. The owner reads
     * profit; anyone else reads what each category sold (cost and profit are left at nothing).
     *
     * @return array<string, mixed>
     */
    public static function categoriesBetween(string $from, string $to, ?int $branch, bool $owner): array
    {
        $a = Carbon::createFromFormat('!Y-m-d', $from, MonthlyFigures::TIMEZONE);
        $b = Carbon::createFromFormat('!Y-m-d', $to, MonthlyFigures::TIMEZONE);
        $data = self::profitByCategory($a, $b, $branch);

        return ['from' => $from, 'to' => $to, 'owner_figures' => $owner] + ($owner ? $data : self::withoutProfit($data));
    }

    /** One row of the by-category report: what was sold, what it cost, what it earned and the margin. */
    private static function part(?string $category, int $qty, float $sales, float $cost, array $items): array
    {
        $profit = $sales - $cost;

        return [
            'category' => $category, 'qty' => $qty, 'sales' => round($sales, 2), 'cost' => round($cost, 2), 'profit' => round($profit, 2),
            'margin_percent' => $sales > 0 ? round($profit / $sales * 100, 1) : null, 'items' => $items,
        ];
    }

    /** What was earned, taken out of a by-category block (the owner's figure): the sales stay, the cost, profit and margin go to nothing. */
    private static function withoutProfit(array $a): array
    {
        foreach ($a as $k => $v) {
            if (is_array($v)) {
                $a[$k] = self::withoutProfit($v);
            } elseif ($k === 'profit' || $k === 'cost') {
                $a[$k] = 0.0;
            } elseif ($k === 'margin_percent') {
                $a[$k] = null;
            }
        }

        return $a;
    }

    /** @return array<int, array<string, mixed>> */
    public static function topCustomers(Carbon $first, Carbon $last, int $limit = 5, ?int $branch = null): array
    {
        $from = $first->copy()->startOfDay()->utc()->format('Y-m-d H:i:s');
        $to = $last->copy()->endOfDay()->utc()->format('Y-m-d H:i:s');

        return DB::table('inventory_sales as s')
            ->join('inventory_customers as c', 'c.id', '=', 's.customer_id')
            ->whereNull('s.cancelled_at')->where('s.payment_status', '!=', 'cancelled')
            ->whereBetween('s.created_at', [$from, $to])
            ->when($branch !== null, fn ($q) => $q->where('s.branch_id', $branch))
            ->groupBy('c.id', 'c.name')
            ->orderByRaw('SUM(s.total) DESC')
            ->limit($limit)
            ->get(['c.name', DB::raw('COUNT(*) as visits'), DB::raw('SUM(s.total) as spent')])
            ->map(fn ($r) => ['name' => $r->name, 'purchases' => (int) $r->visits, 'spent' => round((float) $r->spent, 2)])->all();
    }

    /**
     * The whole of the two lists the report cuts short: every sleeping product and everyone who owes, with their totals.
     *
     * @return array<string, mixed>
     */
    public static function lists(): array
    {
        $sleeping = self::slowStock(100000);
        $owing = self::debtors(100000);

        return [
            'sleeping_stock' => $sleeping,
            'sleeping_stock_value' => round((float) array_sum(array_column($sleeping, 'value')), 2),
            'debtors' => $owing,
            'debtors_total' => round((float) array_sum(array_column($owing, 'owed')), 2),
        ];
    }

    /**
     * Goods on the shelf that have not sold for 30 days, with the money tied up in them: where stock is sleeping.
     *
     * @return array<int, array<string, mixed>>
     */
    public static function slowStock(int $limit = 6): array
    {
        $since = now()->subDays(30)->format('Y-m-d H:i:s');
        $sold = DB::table('inventory_sale_items as si')->join('inventory_sales as s', 's.id', '=', 'si.sale_id')
            ->whereNull('s.cancelled_at')->where('s.created_at', '>=', $since)->select('si.product_id');

        return DB::table('inventory_products as p')
            ->where('p.is_service', false)->where('p.quantity', '>', 0)
            ->whereNotIn('p.id', $sold)
            ->orderByRaw('p.quantity * p.cost_price DESC')
            ->limit($limit)
            ->get(['p.name', 'p.quantity', DB::raw('p.quantity * p.cost_price as value')])
            ->map(fn ($r) => ['name' => $r->name, 'quantity' => (int) $r->quantity, 'value' => round((float) $r->value, 2)])->all();
    }

    /**
     * Who owes the business most, by name: customers' credit sales and the old debts together.
     *
     * @return array<int, array<string, mixed>>
     */
    public static function debtors(int $limit = 8): array
    {
        $rows = [];
        foreach (DB::table('inventory_sales as s')->join('inventory_customers as c', 'c.id', '=', 's.customer_id')
            ->whereNull('s.cancelled_at')->whereIn('s.payment_status', ['debt', 'partial'])
            ->groupBy('c.id', 'c.name')
            ->get(['c.id', 'c.name', DB::raw('SUM(s.total - s.paid_total) as owed'), DB::raw('MIN(s.created_at) as since')]) as $r) {
            $rows[(int) $r->id] = ['name' => $r->name, 'owed' => (float) $r->owed, 'since' => (string) $r->since];
        }
        foreach (OpeningDebts::list(OpeningDebts::RECEIVABLE) as $d) {
            $id = $d['customer_id'] ?? (-1 * $d['id']);
            $rows[$id] = [
                'name' => $d['name'],
                'owed' => ($rows[$id]['owed'] ?? 0) + $d['left'],
                'since' => min($rows[$id]['since'] ?? $d['started_on'], $d['started_on']),
            ];
        }
        $today = Carbon::now(MonthlyFigures::TIMEZONE)->startOfDay();

        return collect($rows)->filter(fn ($r) => $r['owed'] > 0)->sortByDesc('owed')->take($limit)->map(fn ($r) => [
            'name' => $r['name'], 'owed' => round($r['owed'], 2),
            'days' => max(0, (int) Carbon::parse($r['since'], MonthlyFigures::TIMEZONE)->startOfDay()->diffInDays($today)),
        ])->values()->all();
    }
}

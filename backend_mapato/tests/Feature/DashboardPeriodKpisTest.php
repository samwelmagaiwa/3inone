<?php

namespace Tests\Feature;

use App\Models\User;
use App\Support\Tenancy\TenantContext;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * The shop dashboard's period filter (GET /inventory/kpis?from&to): every tile follows the chosen period (a day, a month, a year),
 * and days are Tanzanian days. Reported case: filtered to yesterday, Cash showed an amount while Sales showed 0, because Cash was
 * always today's and the sales were counted from the phone's short list.
 */
class DashboardPeriodKpisTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    private int $product;

    private ?int $customer = null;

    protected function setUp(): void
    {
        parent::setUp();
        // 2 December 2026, 10:00 in Tanzania
        Carbon::setTestNow(Carbon::parse('2026-12-02 07:00:00', 'UTC'));
        $this->owner = $this->givenServices(User::factory()->create(['role' => 'admin', 'is_active' => true]), 'inventory');
        $this->product = $this->api('POST', '/api/inventory/products', ['name' => 'Cola', 'unit' => 'bottle', 'quantity' => 500, 'min_stock' => 5, 'status' => 'active', 'cost_price' => 700, 'selling_price' => 1000])->assertCreated()->json('data.id');
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function api(string $method, string $uri, array $body = [])
    {
        $token = $this->owner->createToken('test')->plainTextToken;
        $this->app['auth']->forgetGuards();

        return $this->withHeader('Authorization', "Bearer {$token}")->json($method, $uri, $body);
    }

    /** A sale of [$qty] bottles at 1,000 (cost 700), [$paid] paid in cash, made at [$utc] (UTC). Returns the sale id. */
    private function sale(int $qty, float $paid, string $utc): int
    {
        $total = $qty * 1000;
        $id = $this->api('POST', '/api/inventory/sales', [
            'payment_status' => $paid >= $total ? 'paid' : ($paid > 0 ? 'partial' : 'debt'),
            'customer_id' => $this->customer ??= $this->api('POST', '/api/inventory/customers', ['name' => 'Asha', 'phone' => '0754111222'])->assertCreated()->json('data.id'),
            'subtotal' => $total, 'discount' => 0, 'tax' => 0, 'total' => $total, 'paid_total' => $paid,
            'payments' => $paid > 0 ? [['amount' => $paid, 'method' => 'cash']] : [],
            'items' => [['product_id' => $this->product, 'quantity' => $qty, 'unit_price' => 1000]],
        ])->assertCreated()->json('data.id');
        TenantContext::runAs($this->owner, function () use ($id, $utc) {
            DB::table('inventory_sales')->where('id', $id)->update(['created_at' => $utc]);
            DB::table('inventory_sale_payments')->where('sale_id', $id)->update(['paid_at' => $utc]);
        });

        return $id;
    }

    private function pay(int $sale, float $amount, string $utc): void
    {
        $this->api('POST', "/api/inventory/sales/{$sale}/payments", ['amount' => $amount, 'method' => 'cash'])->assertSuccessful();
        TenantContext::runAs($this->owner, fn () => DB::table('inventory_sale_payments')->where('sale_id', $sale)->orderByDesc('id')->limit(1)->update(['paid_at' => $utc]));
    }

    private function expense(float $amount, string $day): void
    {
        TenantContext::runAs($this->owner, fn () => DB::table('inventory_expenses')->insert([
            'category' => 'rent', 'description' => 'Rent', 'amount' => $amount, 'expense_date' => $day, 'created_by' => $this->owner->id, 'created_at' => now(), 'updated_at' => now(),
        ]));
    }

    private function period(string $from, string $to): array
    {
        return $this->api('GET', "/api/inventory/kpis?from={$from}&to={$to}")->assertOk()->json('data');
    }

    public function test_yesterday_shows_yesterdays_sales_and_money_and_today_shows_todays(): void
    {
        // yesterday (1 Dec, 14:00 in Tanzania): 10 bottles on credit; today an old debt of 4,000 is paid on it, and a cash sale of 3
        $credit = $this->sale(10, 0, '2026-12-01 11:00:00');
        $this->pay($credit, 4000, '2026-12-02 06:00:00');
        $this->sale(3, 3000, '2026-12-02 06:30:00');

        $y = $this->period('2026-12-01', '2026-12-01')['period'];
        $this->assertSame(1, $y['count']);
        $this->assertEquals(10000, $y['sales']);
        $this->assertEquals(0, $y['cash'], 'no money came in yesterday');
        $this->assertEquals(6000, $y['credit'], 'what yesterday\'s sales still owe');
        $this->assertEquals(3000, $y['gross_profit']);

        $data = $this->period('2026-12-02', '2026-12-02');
        $t = $data['period'];
        $this->assertSame(1, $t['count']);
        $this->assertEquals(3000, $t['sales']);
        $this->assertEquals(7000, $t['cash'], 'today\'s cash: the sale and the old debt paid today');
        $this->assertEquals(7000, $t['received']);
        $this->assertEquals($t['sales'], $data['today']['total'], 'the today block is the same Tanzanian day');
        $this->assertEquals($t['cash'], $data['today']['cash']);
        $this->assertSame('2026-12-01', $data['previous']['from'], 'the day before, for the comparison');
        $this->assertEquals(10000, $data['previous']['sales']);
        $this->assertEquals(6000, $data['outstanding_debt']);
    }

    public function test_a_sale_after_midnight_in_tanzania_is_that_days_not_the_day_before(): void
    {
        // 30 Nov 22:30 UTC = 1 Dec 01:30 in Tanzania
        $this->sale(2, 2000, '2026-11-30 22:30:00');

        $this->assertSame(0, $this->period('2026-11-30', '2026-11-30')['period']['count']);
        $dec1 = $this->period('2026-12-01', '2026-12-01')['period'];
        $this->assertSame(1, $dec1['count']);
        $this->assertEquals(2000, $dec1['cash']);

        $chart = $this->api('GET', '/api/inventory/sales/monthly-chart?year=2026&month=12')->assertOk()->json('data.days');
        $this->assertEquals(2000, $chart[0]['total'], 'the chart puts it on 1 December');
        $nov = $this->api('GET', '/api/inventory/sales/monthly-chart?year=2026&month=11')->assertOk()->json('data.days');
        $this->assertEquals(0, $nov[29]['total']);
    }

    public function test_a_month_and_a_year_count_everything_and_agree_with_the_monthly_report(): void
    {
        $this->sale(5, 5000, '2026-11-10 09:00:00');
        $this->sale(4, 0, '2026-11-20 09:00:00');
        $this->sale(1, 1000, '2025-06-01 09:00:00');
        $this->expense(1500, '2026-11-15');

        $m = $this->period('2026-11-01', '2026-11-30')['period'];
        $this->assertSame(2, $m['count']);
        $this->assertEquals(9000, $m['sales']);
        $this->assertEquals(1500, $m['expenses']);
        $this->assertEquals(9000 - 6300 - 1500, $m['net_profit'], 'sales less cost of goods less expenses');
        $report = $this->api('GET', '/api/inventory/monthly-report?month=2026-11')->assertOk()->json('data.figures');
        $this->assertEquals($report['net_profit'], $m['net_profit'], 'the Profit tile and the monthly card agree');
        $this->assertEquals($report['sales'], $m['sales']);

        $y = $this->period('2026-01-01', '2026-12-31')['period'];
        $this->assertSame(2, $y['count'], 'the 2025 sale is not in 2026');
        $last = $this->period('2025-01-01', '2025-12-31')['period'];
        $this->assertSame(1, $last['count']);
        $this->assertEquals(1000, $last['sales']);
    }

    public function test_a_cancelled_sale_is_not_counted(): void
    {
        $id = $this->sale(2, 2000, '2026-12-02 06:00:00');
        TenantContext::runAs($this->owner, fn () => DB::table('inventory_sales')->where('id', $id)->update(['cancelled_at' => now()]));

        $p = $this->period('2026-12-02', '2026-12-02')['period'];
        $this->assertSame(0, $p['count']);
        $this->assertEquals(0, $p['sales']);
        $this->assertEquals(0, $p['cash']);
    }

    public function test_a_wrong_or_too_long_period_is_refused_and_no_period_keeps_the_old_answer(): void
    {
        $this->api('GET', '/api/inventory/kpis?from=2026-12-01')->assertStatus(422);
        $this->api('GET', '/api/inventory/kpis?from=2026-12-02&to=2026-12-01')->assertStatus(422);
        $this->api('GET', '/api/inventory/kpis?from=2024-01-01&to=2026-12-01')->assertStatus(422);

        $plain = $this->api('GET', '/api/inventory/kpis')->assertOk()->json('data');
        $this->assertNull($plain['period']);
        $this->assertArrayHasKey('today', $plain);
    }
}

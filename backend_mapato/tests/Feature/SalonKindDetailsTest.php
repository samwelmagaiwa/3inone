<?php

namespace Tests\Feature;

use App\Models\Business;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * The web's "All service details" and "All goods details": what each kind sold, what it spent (an expense in the Shop unit is the
 * goods', any other the services') and the cash in hand (cash received, shared by what each sale held, less the cash expenses).
 */
class SalonKindDetailsTest extends TestCase
{
    use RefreshDatabase;

    private int $seq = 0;

    private function salon(): User
    {
        $owner = $this->givenServices(User::factory()->create([
            'name' => 'Mary Owner', 'role' => 'admin', 'is_active' => true,
            'phone_number' => '0726' . str_pad((string) ++$this->seq, 6, '0', STR_PAD_LEFT),
        ]), 'salon');
        Business::forOwnerId($owner->id)->update(['name' => 'Mary Beauty']);

        return $owner;
    }

    private function person(User $owner, string $role): User
    {
        return $this->givenServices(User::factory()->create(['role' => $role, 'is_active' => true, 'created_by' => $owner->id]), 'salon');
    }

    private function api(User $as, string $method, string $uri, array $body = [])
    {
        $token = $as->createToken('test')->plainTextToken;
        $this->app['auth']->forgetGuards();
        $this->flushHeaders();

        return $this->withHeader('Authorization', "Bearer {$token}")->withHeader('X-Service', 'salon')->json($method, $uri, $body);
    }

    /** @return array<string, int> code => id */
    private function units(User $as): array
    {
        return collect($this->api($as, 'GET', '/api/inventory/salon/departments')->assertOk()->json('data'))
            ->filter(fn ($d) => $d['code'] !== null)->mapWithKeys(fn ($d) => [$d['code'] => $d['id']])->all();
    }

    private function item(User $as, string $name, int $price, bool $service, ?int $unit, int $cost = 0): int
    {
        return $this->api($as, 'POST', '/api/inventory/products', array_filter([
            'name' => $name, 'is_service' => $service, 'quantity' => $service ? 0 : 50, 'min_stock' => 0, 'status' => 'active',
            'cost_price' => $cost, 'selling_price' => $price, 'department_id' => $unit,
        ], fn ($v) => $v !== null))->assertCreated()->json('data.id');
    }

    /** @param array<int, array{0: int, 1: int}> $lines [product, price] */
    private function sell(User $as, array $lines, string $method = 'cash', ?int $paid = null): void
    {
        $total = array_sum(array_column($lines, 1));
        $paid ??= $total;
        $this->api($as, 'POST', '/api/inventory/sales', [
            'payment_status' => $paid >= $total ? 'paid' : 'partial', 'subtotal' => $total, 'discount' => 0, 'tax' => 0, 'total' => $total, 'paid_total' => $paid,
            'customer_name_override' => 'Asha', 'customer_phone' => '0711000111',
            'items' => array_map(fn ($l) => ['product_id' => $l[0], 'quantity' => 1, 'unit_price' => $l[1]], $lines),
            'payments' => $paid > 0 ? [['amount' => $paid, 'method' => $method, 'reference' => $method === 'cash' ? null : 'REF123']] : [],
        ])->assertCreated();
    }

    private function spend(User $as, int $amount, ?int $unit, string $method = 'cash')
    {
        return $this->api($as, 'POST', '/api/inventory/expenses', array_filter([
            'category' => 'supplies', 'description' => "Spent {$amount}", 'amount' => $amount, 'expense_date' => now('Africa/Dar_es_Salaam')->toDateString(),
            'department_id' => $unit, 'payment_method' => $method,
        ], fn ($v) => $v !== null))->assertCreated();
    }

    public function test_each_page_has_its_own_sales_expenses_and_cash_in_hand(): void
    {
        $mary = $this->salon();
        $acc = $this->person($mary, 'accountant');
        $u = $this->units($mary);
        $this->assertArrayHasKey('shop', $u, 'the Shop unit is built in');

        $braids = $this->item($mary, 'Braids', 40000, true, $u['hair']);
        $nails = $this->item($mary, 'Gel nails', 20000, true, $u['nails']);
        $shampoo = $this->item($mary, 'Shampoo', 10000, false, $u['shop'], 6000);
        $this->item($mary, 'Hair oil', 8000, false, $u['shop'], 5000); // not sold: not listed

        // one visit: a service and a bottle, 50,000 in cash -> 40,000 is the services', 10,000 the goods'
        $this->sell($mary, [[$braids, 40000], [$shampoo, 10000]]);
        // nails paid by M-Pesa: sold, but no cash
        $this->sell($mary, [[$nails, 20000]], 'mpesa');

        $this->spend($mary, 5000, $u['hair']);                 // services, cash
        $this->spend($mary, 3000, $u['general'], 'mpesa');     // services, not cash
        $this->spend($mary, 2000, $u['shop']);                 // goods, cash

        $s = $this->api($acc, 'GET', '/api/inventory/salon/kind-details?kind=services')->assertOk()->json('data');
        $this->assertEquals(60000, $s['cards']['sales']);
        $this->assertSame(2, $s['cards']['qty']);
        $this->assertEquals(8000, $s['cards']['expenses']);
        $this->assertEquals(40000, $s['cards']['cash_received']);
        $this->assertEquals(5000, $s['cards']['cash_expenses']);
        $this->assertEquals(35000, $s['cards']['cash_in_hand']);
        // everything received, by how it was paid: the cash card opens it
        $this->assertEquals([['method' => 'cash', 'amount' => 40000], ['method' => 'mpesa', 'amount' => 20000]], $s['received']);
        $this->assertEquals(60000, $s['cards']['received_total']);
        // to NMB: all received (cash and M-Pesa) less all the services' expenses
        $this->assertEquals(52000, $s['cards']['bank']);
        $this->assertSame(['Braids', 'Gel nails'], array_column($s['items'], 'name'));
        $this->assertCount(2, $s['lines']);
        $this->assertCount(2, $s['expenses']);
        $byUnit = collect($s['units'])->keyBy('code');
        $this->assertEquals(40000, $byUnit['hair']['sales']);
        $this->assertEquals(35000, $byUnit['hair']['balance']);
        $this->assertEquals(3000, $byUnit['general']['expenses']);

        $g = $this->api($mary, 'GET', '/api/inventory/salon/kind-details?kind=goods')->assertOk()->json('data');
        $this->assertEquals(10000, $g['cards']['sales']);
        $this->assertEquals(2000, $g['cards']['expenses']);
        $this->assertEquals(10000, $g['cards']['cash_received']);
        $this->assertEquals(8000, $g['cards']['cash_in_hand']);
        // to NBC: all the goods' money received less the Shop's expenses
        $this->assertEquals(8000, $g['cards']['bank']);
        $this->assertEquals([['method' => 'cash', 'amount' => 10000]], $g['received']);
        $this->assertEquals(6000, $g['cards']['cost']);
        $this->assertEquals(2000, $g['cards']['profit']);
        $this->assertSame(['Shampoo'], array_column($g['items'], 'name'), 'only what was sold');
        $this->assertSame(1, $g['cards']['products_count']);
        $this->assertSame(49, $g['items'][0]['stock']);
        $this->assertSame('Asha', $g['lines'][0]['client']);
        $this->assertSame($u['shop'], $g['lines'][0]['department_id'], 'each line sold names its unit (the page filters by it)');
        $this->assertSame($u['shop'], $g['expenses'][0]['department_id']);
        $this->assertFalse($g['profit_hidden']);

        // the two pages add up to what came in
        $this->assertEquals(70000, $s['cards']['sales'] + $g['cards']['sales']);
    }

    public function test_one_day_shows_only_that_day(): void
    {
        $mary = $this->salon();
        $u = $this->units($mary);
        $braids = $this->item($mary, 'Braids', 40000, true, $u['hair']);
        $this->sell($mary, [[$braids, 40000]]);
        $this->spend($mary, 5000, $u['hair']);
        $today = now('Africa/Dar_es_Salaam')->toDateString();
        $yesterday = now('Africa/Dar_es_Salaam')->subDay()->toDateString();

        $s = $this->api($mary, 'GET', "/api/inventory/salon/kind-details?kind=services&from={$today}&to={$today}")->assertOk()->json('data');
        $this->assertEquals(40000, $s['cards']['sales']);
        $this->assertEquals(35000, $s['cards']['cash_in_hand']);

        // a day with nothing done reads nothing: no sales, no cash, no spending
        $y = $this->api($mary, 'GET', "/api/inventory/salon/kind-details?kind=services&from={$yesterday}&to={$yesterday}")->assertOk()->json('data');
        $this->assertEquals(0, $y['cards']['sales']);
        $this->assertEquals(0, $y['cards']['expenses']);
        $this->assertEquals(0, $y['cards']['cash_in_hand']);
        $this->assertSame([], $y['lines']);
        $this->assertSame([], $y['items'], 'nothing sold, nothing listed');
    }

    public function test_cost_and_profit_need_the_profit_right_and_a_stylist_sees_nothing(): void
    {
        $mary = $this->salon();
        $acc = $this->person($mary, 'accountant');
        $acc->forceFill(['permissions' => ['inv_view_reports']])->save();
        $stylist = $this->person($mary, 'hair_stylist');
        $u = $this->units($mary);
        $shampoo = $this->item($mary, 'Shampoo', 10000, false, $u['shop'], 6000);
        $this->sell($mary, [[$shampoo, 10000]]);

        $g = $this->api($acc, 'GET', '/api/inventory/salon/kind-details?kind=goods')->assertOk()->json('data');
        $this->assertTrue($g['profit_hidden']);
        $this->assertEquals(10000, $g['cards']['sales']);
        $this->assertArrayNotHasKey('profit', $g['cards']);
        $this->assertArrayNotHasKey('cost_price', $g['items'][0]);
        $this->assertArrayHasKey('stock', $g['items'][0]);

        $this->api($stylist, 'GET', '/api/inventory/salon/kind-details?kind=goods')->assertForbidden();
        $this->api($mary, 'GET', '/api/inventory/salon/kind-details?kind=other')->assertStatus(422);
    }

    public function test_a_shop_has_no_such_page(): void
    {
        $shop = $this->givenServices(User::factory()->create(['role' => 'admin', 'is_active' => true, 'phone_number' => '0726900001']), 'inventory');
        $token = $shop->createToken('test')->plainTextToken;
        $this->withHeader('Authorization', "Bearer {$token}")->withHeader('X-Service', 'inventory')
            ->getJson('/api/inventory/salon/kind-details?kind=goods')->assertNotFound();
    }
}

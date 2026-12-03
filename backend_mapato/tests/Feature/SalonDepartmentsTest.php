<?php

namespace Tests\Feature;

use App\Models\Business;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * The salon's units (vitengo): every expense and every service / product belongs to one, and the owner sees what each unit brought in,
 * spent and earned, adding up to the profit and loss report's net profit.
 */
class SalonDepartmentsTest extends TestCase
{
    use RefreshDatabase;

    private int $seq = 0;

    private function salon(string $name = 'Mary Beauty'): User
    {
        $owner = $this->givenServices(User::factory()->create([
            'name' => "{$name} Owner", 'role' => 'admin', 'is_active' => true,
            'phone_number' => '0724' . str_pad((string) ++$this->seq, 6, '0', STR_PAD_LEFT),
        ]), 'salon');
        Business::forOwnerId($owner->id)->update(['name' => $name]);

        return $owner;
    }

    private function person(User $owner, string $role): User
    {
        return $this->givenServices(User::factory()->create(['role' => $role, 'is_active' => true, 'created_by' => $owner->id]), 'salon');
    }

    private function api(User $as, string $method, string $uri, array $body = [], string $service = 'salon')
    {
        $token = $as->createToken('test')->plainTextToken;
        $this->app['auth']->forgetGuards();
        $this->flushHeaders();

        return $this->withHeader('Authorization', "Bearer {$token}")->withHeader('X-Service', $service)->json($method, $uri, $body);
    }

    /** @return array<string, int> code => id */
    private function units(User $as): array
    {
        return collect($this->api($as, 'GET', '/api/inventory/salon/departments')->assertOk()->json('data'))
            ->filter(fn ($d) => $d['code'] !== null)->mapWithKeys(fn ($d) => [$d['code'] => $d['id']])->all();
    }

    private function item(User $as, string $name, int $price, bool $service, ?int $unit, int $cost = 0, ?int $commission = null): int
    {
        return $this->api($as, 'POST', '/api/inventory/products', array_filter([
            'name' => $name, 'is_service' => $service, 'quantity' => $service ? 0 : 50, 'min_stock' => 0, 'status' => 'active',
            'cost_price' => $cost, 'selling_price' => $price, 'department_id' => $unit, 'commission_percent' => $commission,
        ], fn ($v) => $v !== null))->assertCreated()->json('data.id');
    }

    private function sell(User $as, int $product, int $price, ?User $stylist = null): void
    {
        $this->api($as, 'POST', '/api/inventory/sales', [
            'payment_status' => 'paid', 'subtotal' => $price, 'discount' => 0, 'tax' => 0, 'total' => $price, 'paid_total' => $price,
            'items' => [array_filter(['product_id' => $product, 'quantity' => 1, 'unit_price' => $price, 'staff_id' => $stylist ? (string) $stylist->id : null])],
        ])->assertCreated();
    }

    private function spend(User $as, int $amount, ?int $unit, string $category = 'supplies')
    {
        return $this->api($as, 'POST', '/api/inventory/expenses', array_filter([
            'category' => $category, 'description' => "Spent {$amount}", 'amount' => $amount, 'expense_date' => now('Africa/Dar_es_Salaam')->toDateString(),
            'department_id' => $unit,
        ], fn ($v) => $v !== null));
    }

    public function test_every_salon_starts_with_the_six_units_and_the_accountant_can_read_them(): void
    {
        $mary = $this->salon();
        $acc = $this->person($mary, 'accountant');

        $this->assertSame(['hair', 'nails', 'lashes', 'makeup', 'spa', 'general', 'shop', 'cashier'], array_keys($this->units($mary)));
        $this->assertSame(array_values($this->units($mary)), array_values($this->units($acc)), 'the same units, made once');
        $this->assertSame(8, DB::table('inventory_departments')->count());
    }

    public function test_the_web_must_name_the_unit_of_a_salon_expense_while_an_old_phone_app_still_may_not(): void
    {
        $mary = $this->salon();
        $acc = $this->person($mary, 'accountant');
        $u = $this->units($mary);
        $body = ['category' => 'supplies', 'description' => 'Gloves', 'amount' => 4000, 'expense_date' => now('Africa/Dar_es_Salaam')->toDateString()];
        $web = function (User $as, string $method, string $uri, array $b) {
            $token = $as->createToken('test')->plainTextToken;
            $this->app['auth']->forgetGuards();
            $this->flushHeaders();

            return $this->withHeader('Authorization', "Bearer {$token}")->withHeader('X-Service', 'salon')->withHeader('X-Client', 'web')->json($method, $uri, $b);
        };

        // the accountant on the web: no unit, no expense
        $web($acc, 'POST', '/api/inventory/expenses', $body)->assertStatus(422)->assertJsonPath('code', 'unit_required')->assertJsonValidationErrors('department_id');
        $web($acc, 'POST', '/api/inventory/expenses', $body + ['department_id' => ''])->assertStatus(422);
        $this->assertSame(0, DB::table('inventory_expenses')->count());

        // with the unit it is recorded against it
        $id = $web($acc, 'POST', '/api/inventory/expenses', $body + ['department_id' => $u['nails']])->assertCreated()->assertJsonPath('data.department_id', $u['nails'])->json('data.id');

        // and an edit from the web cannot take the unit away
        $web($mary, 'PUT', "/api/inventory/expenses/{$id}", ['department_id' => null])->assertStatus(422)->assertJsonPath('code', 'unit_required');
        $this->assertSame($u['nails'], (int) DB::table('inventory_expenses')->where('id', $id)->value('department_id'));
        // an edit that does not touch the unit is fine
        $web($mary, 'PUT', "/api/inventory/expenses/{$id}", ['description' => 'Gloves and masks'])->assertOk();

        // an old phone app (it says nothing about itself) still records, on the salon as a whole
        $this->assertSame($u['general'], $this->spend($acc, 1000, null)->assertCreated()->json('data.department_id'));
    }

    public function test_an_expense_goes_against_the_unit_chosen_and_none_means_the_salon_as_a_whole(): void
    {
        $mary = $this->salon();
        $acc = $this->person($mary, 'accountant');
        $u = $this->units($mary);

        $this->assertSame($u['nails'], $this->spend($acc, 2000, $u['nails'])->assertCreated()->json('data.department_id'));
        // an old app that sends none
        $this->assertSame($u['general'], $this->spend($acc, 1000, null)->assertCreated()->json('data.department_id'));
        // the unit can be changed afterwards
        $id = $this->spend($mary, 3000, $u['hair'])->assertCreated()->json('data.id');
        $this->api($mary, 'PUT', "/api/inventory/expenses/{$id}", ['department_id' => $u['spa']])->assertOk()->assertJsonPath('data.department_id', $u['spa']);

        // another salon's unit is not one of hers
        $other = $this->salon('Other');
        $theirs = $this->units($other)['hair'];
        $this->spend($acc, 500, $theirs)->assertStatus(422);
        // nor is a unit that was switched off
        $this->api($mary, 'PUT', "/api/inventory/salon/departments/{$u['makeup']}", ['active' => false])->assertOk();
        $this->spend($acc, 500, $u['makeup'])->assertStatus(422);
    }

    public function test_the_owner_adds_renames_and_switches_units_and_the_salon_as_a_whole_always_stays(): void
    {
        $mary = $this->salon();
        $acc = $this->person($mary, 'accountant');
        $u = $this->units($mary);

        $massage = $this->api($mary, 'POST', '/api/inventory/salon/departments', ['name' => 'Massage'])->assertCreated()->json('data.id');
        $this->api($mary, 'POST', '/api/inventory/salon/departments', ['name' => 'massage'])->assertStatus(422);
        $this->api($mary, 'POST', '/api/inventory/salon/departments', ['name' => 'Nywele'])->assertStatus(422);
        $this->api($mary, 'PUT', "/api/inventory/salon/departments/{$massage}", ['name' => 'Massage & Sauna'])->assertOk()->assertJsonPath('data.name', 'Massage & Sauna');
        $this->api($mary, 'PUT', "/api/inventory/salon/departments/{$u['hair']}", ['name' => 'Hairs'])->assertStatus(422);
        $this->api($mary, 'PUT', "/api/inventory/salon/departments/{$u['general']}", ['active' => false])->assertStatus(422);
        // the accountant records against them but does not change them
        $this->api($acc, 'POST', '/api/inventory/salon/departments', ['name' => 'Barber'])->assertForbidden();
        // a switched-off unit is left out of the list unless all are asked for
        $this->api($mary, 'PUT', "/api/inventory/salon/departments/{$u['lashes']}", ['active' => false])->assertOk();
        $this->assertNotContains('lashes', array_keys($this->units($mary)));
        $this->assertCount(9, $this->api($mary, 'GET', '/api/inventory/salon/departments?all=1')->json('data'));
    }

    public function test_many_services_are_put_in_a_unit_at_once_and_only_her_own(): void
    {
        $mary = $this->salon();
        $u = $this->units($mary);
        $a = $this->item($mary, 'Braids', 40000, true, null);
        $b = $this->item($mary, 'Cornrows', 20000, true, null);
        $other = $this->salon('Other');
        $theirs = $this->item($other, 'Their braids', 30000, true, null);

        $this->api($mary, 'POST', "/api/inventory/salon/departments/{$u['hair']}/assign", ['product_ids' => [$a, $b, $theirs]])->assertOk()->assertJsonPath('data.updated', 2);
        $this->assertSame([$u['hair'], $u['hair']], DB::table('inventory_products')->whereIn('id', [$a, $b])->pluck('department_id')->map(fn ($v) => (int) $v)->all());
        $this->assertNull(DB::table('inventory_products')->where('id', $theirs)->value('department_id'));
        // the list of one unit, and of those with none yet
        $this->assertCount(2, $this->api($mary, 'GET', "/api/inventory/products?is_service=1&department_id={$u['hair']}")->json('data'));
    }

    public function test_each_unit_shows_what_it_brought_in_spent_and_earned_and_together_they_make_the_net_profit(): void
    {
        $mary = $this->salon();
        $u = $this->units($mary);
        $stylist = $this->person($mary, 'hair_stylist');
        $braids = $this->item($mary, 'Braids', 40000, true, $u['hair'], 0, 10);
        $gel = $this->item($mary, 'Gel nails', 20000, true, $u['nails']);
        $shampoo = $this->item($mary, 'Shampoo', 5000, false, null, 3000);
        $this->sell($mary, $braids, 40000, $stylist);
        $this->sell($mary, $gel, 20000);
        $this->sell($mary, $shampoo, 5000);
        $this->spend($mary, 5000, $u['hair'])->assertCreated();
        $this->spend($mary, 2000, $u['nails'])->assertCreated();
        $this->spend($mary, 10000, $u['general'], 'rent')->assertCreated();

        $r = $this->api($mary, 'GET', '/api/inventory/salon/departments/report')->assertOk()->json('data');
        $by = collect($r['departments'])->keyBy('code');
        $this->assertEquals(40000, $by['hair']['revenue']);
        $this->assertEquals(4000, $by['hair']['commissions']);
        $this->assertEquals(5000, $by['hair']['expenses']);
        $this->assertEquals(31000, $by['hair']['profit']);
        $this->assertEquals(18000, $by['nails']['profit']);
        // goods with no unit and the rent: the salon as a whole
        $this->assertEquals(5000, $by['general']['revenue']);
        $this->assertEquals(3000, $by['general']['cost']);
        $this->assertEquals(-8000, $by['general']['profit']);
        $this->assertEquals(0, $by['spa']['revenue']);

        $pl = $this->api($mary, 'GET', '/api/inventory/salon/profit-loss')->assertOk()->json('data');
        $this->assertEquals($pl['net_profit'], $r['totals']['profit'], 'the units add up to the profit and loss');
        $this->assertEquals($pl['net_profit'], $r['net_profit']);
        $this->assertEquals($pl['revenue'], $r['totals']['revenue']);
        $this->assertEquals($pl['expenses'], $r['totals']['expenses']);

        // putting a service in another unit later sorts its past sales too
        $this->api($mary, 'POST', "/api/inventory/salon/departments/{$u['spa']}/assign", ['product_ids' => [$gel]])->assertOk();
        $by = collect($this->api($mary, 'GET', '/api/inventory/salon/departments/report')->json('data.departments'))->keyBy('code');
        $this->assertEquals(20000, $by['spa']['revenue']);
        $this->assertEquals(0, $by['nails']['revenue']);
    }

    public function test_the_profit_needs_its_own_right_and_a_stylist_sees_no_report(): void
    {
        $mary = $this->salon();
        $acc = $this->person($mary, 'accountant');
        $stylist = $this->person($mary, 'hair_stylist');
        $acc->forceFill(['permissions' => ['inv_salon_money']])->save();

        $r = $this->api($acc, 'GET', '/api/inventory/salon/departments/report')->json();
        if (($r['data'] ?? null) !== null) {
            $this->assertTrue($r['data']['profit_hidden']);
            $this->assertArrayNotHasKey('profit', $r['data']['departments'][0]);
            $this->assertArrayHasKey('revenue', $r['data']['departments'][0]);
        }
        $this->api($stylist, 'GET', '/api/inventory/salon/departments/report')->assertForbidden();
    }

    public function test_a_shop_has_no_units_and_its_expenses_none(): void
    {
        $shop = $this->givenServices(User::factory()->create(['role' => 'admin', 'is_active' => true, 'phone_number' => '0725000001']), 'inventory');
        $this->api($shop, 'GET', '/api/inventory/salon/departments', [], 'inventory')->assertNotFound();
        $id = $this->api($shop, 'POST', '/api/inventory/expenses', ['category' => 'rent', 'description' => 'Rent', 'amount' => 1000, 'expense_date' => '2026-12-01'], 'inventory')->assertCreated()->json('data.id');
        $this->assertNull(DB::table('inventory_expenses')->where('id', $id)->value('department_id'));
    }
}

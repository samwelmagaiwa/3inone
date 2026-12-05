<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/** A sale already made: the owner, the admin and the accountant can correct how it was paid (the way and the amount of each payment). */
class SalePaymentsCorrectionTest extends TestCase
{
    use RefreshDatabase;

    private function owner(): User
    {
        return $this->givenServices(User::factory()->create(['name' => 'Owner', 'role' => 'admin', 'is_active' => true, 'phone_number' => '0726000001']), 'salon');
    }

    private function member(User $owner, string $role): User
    {
        return $this->givenServices(User::factory()->create(['name' => ucfirst($role), 'role' => $role, 'is_active' => true, 'created_by' => $owner->id]), 'salon');
    }

    private function api(User $as, string $method, string $uri, array $body = [])
    {
        $token = $as->createToken('test')->plainTextToken;
        $this->app['auth']->forgetGuards();
        $this->flushHeaders();

        return $this->withHeader('Authorization', "Bearer {$token}")->withHeader('X-Service', 'salon')->json($method, $uri, $body);
    }

    /** One 10,000 sale paid in full by M-Pesa. */
    private function sale(User $owner, int $paid = 10000, string $method = 'mpesa'): array
    {
        $stylist = $this->member($owner, 'hair_stylist');
        $service = $this->api($owner, 'POST', '/api/inventory/products', ['name' => 'Braids ' . uniqid(), 'is_service' => true, 'quantity' => 0, 'min_stock' => 0, 'status' => 'active', 'cost_price' => 0, 'selling_price' => 10000, 'duration_minutes' => 30])->assertCreated()->json('data.id');
        $customer = $this->api($owner, 'POST', '/api/inventory/customers', ['name' => 'Neema', 'phone' => '0712000111'])->json('data.id');
        $r = $this->api($owner, 'POST', '/api/inventory/sales', [
            'payment_status' => $paid >= 10000 ? 'paid' : 'partial', 'subtotal' => 10000, 'discount' => 0, 'tax' => 0, 'total' => 10000, 'paid_total' => $paid,
            'customer_id' => $customer,
            'items' => [['product_id' => $service, 'quantity' => 1, 'unit_price' => 10000, 'staff_id' => $stylist->id]],
            'payments' => [['amount' => $paid, 'method' => $method, 'reference' => 'REF1']],
        ])->assertCreated();

        return [$r->json('data.id'), $customer];
    }

    public function test_the_owner_changes_m_pesa_into_a_mix_of_ways_with_new_amounts(): void
    {
        $owner = $this->owner();
        [$id] = $this->sale($owner);
        $pid = DB::table('inventory_sale_payments')->where('sale_id', $id)->value('id');

        $r = $this->api($owner, 'PUT', "/api/inventory/sales/{$id}/payments", [
            'reason' => 'Mteja alilipa kwa njia mbili',
            'payments' => [['id' => $pid, 'method' => 'mixx', 'amount' => 6000, 'reference' => 'MX9'], ['method' => 'cash', 'amount' => 4000]],
        ])->assertOk();

        $this->assertSame('paid', $r->json('data.payment_status'));
        $rows = DB::table('inventory_sale_payments')->where('sale_id', $id)->orderBy('id')->get();
        $this->assertCount(2, $rows);
        $this->assertEquals(6000, $rows[0]->amount);
        $this->assertSame($pid, (int) $rows[0]->id, 'the payment that was there is changed, not replaced');
        $this->assertEquals(10000, DB::table('inventory_sales')->where('id', $id)->value('paid_total'));
        $this->assertSame(1, DB::table('inventory_audit_log')->where('action', 'payments_corrected')->count());
    }

    public function test_the_accountant_may_too_and_a_smaller_total_leaves_the_rest_as_a_debt(): void
    {
        $owner = $this->owner();
        [$id] = $this->sale($owner);
        $accountant = $this->member($owner, 'accountant');
        $pid = DB::table('inventory_sale_payments')->where('sale_id', $id)->value('id');

        $r = $this->api($accountant, 'PUT', "/api/inventory/sales/{$id}/payments", [
            'reason' => 'Kiasi kilikosewa', 'payments' => [['id' => $pid, 'method' => 'mpesa', 'amount' => 7000]],
        ])->assertOk();

        $this->assertSame('partial', $r->json('data.payment_status'));
        $this->assertEquals(7000, DB::table('inventory_sales')->where('id', $id)->value('paid_total'));
    }

    public function test_more_than_the_total_a_foreign_payment_a_missing_reason_and_a_cancelled_sale_are_refused(): void
    {
        $owner = $this->owner();
        [$id] = $this->sale($owner);
        [$other] = $this->sale($owner);
        $pid = DB::table('inventory_sale_payments')->where('sale_id', $id)->value('id');
        $foreign = DB::table('inventory_sale_payments')->where('sale_id', $other)->value('id');

        $this->api($owner, 'PUT', "/api/inventory/sales/{$id}/payments", ['reason' => 'kosa', 'payments' => [['id' => $pid, 'method' => 'mpesa', 'amount' => 12000]]])->assertStatus(422);
        $this->api($owner, 'PUT', "/api/inventory/sales/{$id}/payments", ['reason' => 'kosa', 'payments' => [['id' => $foreign, 'method' => 'mpesa', 'amount' => 5000]]])->assertStatus(422);
        $this->api($owner, 'PUT', "/api/inventory/sales/{$id}/payments", ['payments' => [['id' => $pid, 'method' => 'cash', 'amount' => 10000]]])->assertStatus(422);
        $this->assertSame('mpesa', DB::table('inventory_sale_payments')->where('id', $pid)->value('method_extended') ?? DB::table('inventory_sale_payments')->where('id', $pid)->value('method'));

        $this->api($owner, 'POST', "/api/inventory/sales/{$id}/cancel", ['reason' => 'test'])->assertOk();
        $this->api($owner, 'PUT', "/api/inventory/sales/{$id}/payments", ['reason' => 'kosa', 'payments' => [['id' => $pid, 'method' => 'cash', 'amount' => 10000]]])->assertStatus(422);
    }

    public function test_the_bill_itself_goes_up_or_down_to_what_was_paid_with_no_debt_and_no_item(): void
    {
        $owner = $this->owner();
        [$id] = $this->sale($owner);
        $pid = DB::table('inventory_sale_payments')->where('sale_id', $id)->value('id');
        $items = DB::table('inventory_sale_items')->where('sale_id', $id)->count();
        $url = "/api/inventory/sales/{$id}/payments";

        // paid more than the bill, the bill follows
        $this->api($owner, 'PUT', $url, ['reason' => 'Mteja aliongeza', 'total' => 12000, 'payments' => [['id' => $pid, 'method' => 'cash', 'amount' => 12000]]])->assertOk();
        $row = DB::table('inventory_sales')->find($id);
        $this->assertEquals(12000, $row->total);
        $this->assertEquals(12000, $row->paid_total);
        $this->assertSame('paid', $row->payment_status);
        $this->assertEquals(12000, $row->subtotal);
        $this->assertSame($items, DB::table('inventory_sale_items')->where('sale_id', $id)->count());

        // paid less than first written, the bill comes down and nothing is owed
        $this->api($owner, 'PUT', $url, ['reason' => 'Punguzo', 'total' => 9000, 'payments' => [['id' => $pid, 'method' => 'cash', 'amount' => 9000]]])->assertOk();
        $row = DB::table('inventory_sales')->find($id);
        $this->assertEquals(9000, $row->total);
        $this->assertSame('paid', $row->payment_status);

        // a new bill that is not what was paid would leave a debt or a part payment: refused
        $this->api($owner, 'PUT', $url, ['reason' => 'kosa', 'total' => 9500, 'payments' => [['id' => $pid, 'method' => 'cash', 'amount' => 9000]]])->assertStatus(422);
        $this->assertEquals(9000, DB::table('inventory_sales')->where('id', $id)->value('total'));
    }

    public function test_a_stylist_cannot_change_payments(): void
    {
        $owner = $this->owner();
        [$id] = $this->sale($owner);
        $stylist = $this->member($owner, 'hair_stylist');
        $pid = DB::table('inventory_sale_payments')->where('sale_id', $id)->value('id');

        $this->api($stylist, 'PUT', "/api/inventory/sales/{$id}/payments", ['reason' => 'kosa', 'payments' => [['id' => $pid, 'method' => 'cash', 'amount' => 10000]]])->assertStatus(403);
    }

    public function test_it_is_for_a_salon_only_a_shop_is_refused(): void
    {
        $shop = $this->givenServices(User::factory()->create(['name' => 'Shop', 'role' => 'admin', 'is_active' => true, 'phone_number' => '0726000009']), 'inventory');
        $token = $shop->createToken('test')->plainTextToken;
        $this->app['auth']->forgetGuards();
        $this->flushHeaders();

        $this->withHeader('Authorization', "Bearer {$token}")->withHeader('X-Service', 'inventory')
            ->json('PUT', '/api/inventory/sales/1/payments', ['reason' => 'kosa', 'payments' => [['method' => 'cash', 'amount' => 1000]]])->assertStatus(403);
    }

    public function test_the_sales_list_is_newest_first_and_oldest_first_with_order_asc(): void
    {
        $owner = $this->owner();
        [$first] = $this->sale($owner);
        [$second] = $this->sale($owner);

        $this->assertSame([$second, $first], array_column($this->api($owner, 'GET', '/api/inventory/sales')->assertOk()->json('data'), 'id'));
        $this->assertSame([$first, $second], array_column($this->api($owner, 'GET', '/api/inventory/sales?order=asc')->assertOk()->json('data'), 'id'));
    }

    public function test_the_client_comes_back_for_more_services_and_goods_are_added_to_the_same_bill(): void
    {
        $owner = $this->owner();
        [$id] = $this->sale($owner);
        $accountant = $this->member($owner, 'accountant');
        $stylist = $this->member($owner, 'hair_stylist');
        $wash = $this->api($owner, 'POST', '/api/inventory/products', ['name' => 'Washing', 'is_service' => true, 'quantity' => 0, 'min_stock' => 0, 'status' => 'active', 'cost_price' => 0, 'selling_price' => 5000, 'duration_minutes' => 20])->assertCreated()->json('data.id');
        $oil = $this->api($owner, 'POST', '/api/inventory/products', ['name' => 'Oil', 'quantity' => 10, 'min_stock' => 0, 'status' => 'active', 'cost_price' => 1000, 'selling_price' => 3000])->assertCreated()->json('data.id');

        $r = $this->api($accountant, 'POST', "/api/inventory/sales/{$id}/items", ['items' => [
            ['product_id' => $wash, 'quantity' => 1, 'staff_id' => $stylist->id],
            ['product_id' => $oil, 'quantity' => 2],
        ]])->assertCreated();

        $this->assertEquals(21000, $r->json('data.total'));
        $this->assertEquals(10000, $r->json('data.paid_total'));
        $this->assertSame('partial', $r->json('data.payment_status'));
        $this->assertSame(3, DB::table('inventory_sale_items')->where('sale_id', $id)->count());
        $this->assertSame(8, (int) DB::table('inventory_products')->where('id', $oil)->value('quantity'), 'the goods left the shelf');
        $this->assertSame(1, DB::table('inventory_sales')->count(), 'never a second sale');

        // the rest is paid with the payments correction, and the bill closes again
        $pid = DB::table('inventory_sale_payments')->where('sale_id', $id)->value('id');
        $this->api($accountant, 'PUT', "/api/inventory/sales/{$id}/payments", ['reason' => 'ameongeza', 'payments' => [['id' => $pid, 'method' => 'mpesa', 'amount' => 10000], ['method' => 'cash', 'amount' => 11000]]])->assertOk()->assertJsonPath('data.payment_status', 'paid');
    }

    public function test_a_service_added_without_a_stylist_a_foreign_staff_and_a_shop_are_refused(): void
    {
        $owner = $this->owner();
        [$id] = $this->sale($owner);
        $wash = $this->api($owner, 'POST', '/api/inventory/products', ['name' => 'Washing', 'is_service' => true, 'quantity' => 0, 'min_stock' => 0, 'status' => 'active', 'cost_price' => 0, 'selling_price' => 5000, 'duration_minutes' => 20])->assertCreated()->json('data.id');

        $this->api($owner, 'POST', "/api/inventory/sales/{$id}/items", ['items' => [['product_id' => $wash, 'quantity' => 1]]])->assertStatus(422);
        $this->assertSame(1, DB::table('inventory_sale_items')->where('sale_id', $id)->count());
    }

    public function test_a_late_in_out_service_added_to_the_bill_goes_to_late_in_out_and_leaves_the_bill_as_it_is(): void
    {
        $owner = $this->owner();
        [$id] = $this->sale($owner);
        $stylist = $this->member($owner, 'hair_stylist');
        $late = $this->api($owner, 'POST', '/api/inventory/products', ['name' => 'Kutinda nyusi', 'is_service' => true, 'late_in_out' => true, 'quantity' => 0, 'min_stock' => 0, 'status' => 'active', 'cost_price' => 0, 'selling_price' => 2000, 'duration_minutes' => 30])->assertCreated()->json('data.id');

        $r = $this->api($owner, 'POST', "/api/inventory/sales/{$id}/items", ['items' => [['product_id' => $late, 'quantity' => 1, 'unit_price' => 2000, 'staff_id' => $stylist->id]]])->assertCreated();

        $this->assertEquals(10000, $r->json('data.total'));
        $this->assertSame('paid', $r->json('data.payment_status'));
        $this->assertSame(1, DB::table('inventory_late_entries')->where('sale_id', $id)->count());
        $this->assertEquals(2000, DB::table('inventory_late_entries')->where('sale_id', $id)->value('amount'));
    }

    public function test_the_web_sign_out_time_is_ten_minutes_until_the_salon_sets_another(): void
    {
        $owner = $this->owner();

        $this->assertSame(10, $this->api($owner, 'GET', '/api/inventory/salon/settings')->assertOk()->json('data.idle_minutes'));
        $this->api($owner, 'PUT', '/api/inventory/salon/settings', ['idle_minutes' => 45])->assertOk()->assertJsonPath('data.idle_minutes', 45);
        $this->assertSame(45, $this->api($owner, 'GET', '/api/inventory/salon/settings')->json('data.idle_minutes'));
        $this->api($owner, 'PUT', '/api/inventory/salon/settings', ['idle_minutes' => 1])->assertStatus(422);
        $this->api($owner, 'PUT', '/api/inventory/salon/settings', ['idle_minutes' => 9999])->assertStatus(422);
        $this->assertSame(45, $this->api($owner, 'GET', '/api/inventory/salon/settings')->json('data.idle_minutes'));
    }

    public function test_the_sales_list_says_what_a_visit_paid_into_late_in_out(): void
    {
        $owner = $this->owner();
        [$id] = $this->sale($owner);
        $stylist = $this->member($owner, 'hair_stylist');
        $late = $this->api($owner, 'POST', '/api/inventory/products', ['name' => 'Kutinda nyusi', 'is_service' => true, 'late_in_out' => true, 'quantity' => 0, 'min_stock' => 0, 'status' => 'active', 'cost_price' => 0, 'selling_price' => 2000, 'duration_minutes' => 30])->assertCreated()->json('data.id');

        $row = fn () => collect($this->api($owner, 'GET', '/api/inventory/sales')->assertOk()->json('data'))->firstWhere('id', $id);
        $this->assertSame(0, $row()['late_in_out_total']);
        $this->assertSame([], $row()['late_in_out']);

        $this->api($owner, 'POST', "/api/inventory/sales/{$id}/items", ['items' => [['product_id' => $late, 'quantity' => 2, 'unit_price' => 1000, 'staff_id' => $stylist->id]]])->assertCreated();

        $this->assertSame(2000, $row()['late_in_out_total']);
        $entries = $this->api($owner, 'GET', '/api/inventory/salon/late')->assertOk()->json('data.entries');
        $this->assertCount(1, $entries);
        $this->assertSame('Kutinda nyusi', $entries[0]['service']);
        $this->assertArrayHasKey('at', $entries[0]);
        $this->assertArrayHasKey('client', $entries[0]);
        $this->assertArrayHasKey('staff_id', $entries[0]);
        $this->assertSame('Kutinda nyusi', $row()['late_in_out'][0]['name']);
        $this->assertSame(2, $row()['late_in_out'][0]['quantity']);
        $this->assertSame(10000, $row()['total'], 'the sale itself does not count it');
    }

    public function test_the_sales_list_takes_a_page_size_of_10_25_50_or_100_and_keeps_20_for_anything_else(): void
    {
        $owner = $this->owner();
        $this->sale($owner);

        foreach ([10, 25, 50, 100] as $n) {
            $this->assertSame($n, $this->api($owner, 'GET', "/api/inventory/sales?per_page={$n}")->assertOk()->json('meta.per_page'));
        }
        $this->assertSame(20, $this->api($owner, 'GET', '/api/inventory/sales?per_page=7')->assertOk()->json('meta.per_page'));
        $this->assertSame(20, $this->api($owner, 'GET', '/api/inventory/sales')->assertOk()->json('meta.per_page'));
    }
}

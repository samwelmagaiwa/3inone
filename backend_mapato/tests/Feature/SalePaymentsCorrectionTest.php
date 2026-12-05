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
        $service = $this->api($owner, 'POST', '/api/inventory/products', ['name' => 'Braids', 'is_service' => true, 'quantity' => 0, 'min_stock' => 0, 'status' => 'active', 'cost_price' => 0, 'selling_price' => 10000, 'duration_minutes' => 30])->assertCreated()->json('data.id');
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
}

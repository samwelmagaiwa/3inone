<?php

namespace Tests\Feature;

use App\Models\Business;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/** Late in/out and the accountant: they keep the till, so they see the page and pay staff out of it, like the owner. A stylist never does. */
class SalonLateAccountantTest extends TestCase
{
    use RefreshDatabase;

    private function api(User $as, string $method, string $uri, array $body = [])
    {
        $token = $as->createToken('test')->plainTextToken;
        $this->app['auth']->forgetGuards();
        $this->flushHeaders();

        return $this->withHeader('Authorization', "Bearer {$token}")->withHeader('X-Service', 'salon')->json($method, $uri, $body);
    }

    public function test_the_accountant_sees_and_pays_late_in_out_and_a_stylist_does_not(): void
    {
        $owner = $this->givenServices(User::factory()->create(['name' => 'Glow Owner', 'role' => 'admin', 'is_active' => true, 'phone_number' => '0726000901']), 'salon');
        Business::forOwnerId($owner->id)->update(['name' => 'Glow']);
        $asha = $this->givenServices(User::factory()->create(['name' => 'Asha', 'role' => 'hair_stylist', 'is_active' => true, 'created_by' => $owner->id]), 'salon');
        $acc = $this->givenServices(User::factory()->create(['name' => 'Acc', 'role' => 'accountant', 'is_active' => true, 'created_by' => $owner->id]), 'salon');

        $late = $this->api($owner, 'POST', '/api/inventory/products', ['name' => 'Nywele ya mkono', 'is_service' => true, 'late_in_out' => true, 'quantity' => 0, 'min_stock' => 0, 'status' => 'active', 'cost_price' => 0, 'selling_price' => 2000, 'duration_minutes' => 30])->assertCreated()->json('data.id');
        foreach ([1, 2] as $_) {
            $this->api($owner, 'POST', '/api/inventory/sales', [
                'payment_status' => 'paid', 'subtotal' => 2000, 'discount' => 0, 'tax' => 0, 'total' => 2000, 'paid_total' => 2000,
                'items' => [['product_id' => $late, 'quantity' => 1, 'unit_price' => 2000, 'staff_id' => $asha->id]],
                'payments' => [['amount' => 2000, 'method' => 'cash']],
            ])->assertCreated();
        }

        $this->assertEquals(4000, $this->api($acc, 'GET', '/api/inventory/salon/late')->assertOk()->json('data.totals.collected'));
        $this->api($acc, 'GET', "/api/inventory/salon/late/staff/{$asha->id}")->assertOk();

        // the accountant pays (never more than the balance), takes a payment back, and cancels a line rung up by mistake
        $this->api($acc, 'POST', '/api/inventory/salon/late/payments', ['staff_id' => $asha->id, 'amount' => 5000, 'method' => 'cash'])->assertStatus(422);
        $id = $this->api($acc, 'POST', '/api/inventory/salon/late/payments', ['staff_id' => $asha->id, 'amount' => 1500, 'method' => 'cash'])->assertCreated()->json('data.id');
        $this->assertSame((string) $acc->id, (string) DB::table('inventory_late_payments')->where('id', $id)->value('created_by'));
        $this->assertSame(0, DB::table('inventory_expenses')->count());
        $this->assertEquals(2500, $this->api($acc, 'GET', '/api/inventory/salon/late')->json('data.totals.balance'));
        $this->api($acc, 'DELETE', "/api/inventory/salon/late/payments/{$id}")->assertOk();
        $entry = DB::table('inventory_late_entries')->whereNull('cancelled_at')->value('id');
        $this->api($acc, 'POST', "/api/inventory/salon/late/entries/{$entry}/cancel", ['reason' => 'Mistake'])->assertOk();
        $this->assertEquals(2000, $this->api($acc, 'GET', '/api/inventory/salon/late')->json('data.totals.balance'));

        // a stylist sees none of it and pays nobody
        $this->api($asha, 'GET', '/api/inventory/salon/late')->assertForbidden();
        $this->api($asha, 'POST', '/api/inventory/salon/late/payments', ['staff_id' => $asha->id, 'amount' => 100, 'method' => 'cash'])->assertForbidden();

        // the owner took the reports away from this accountant: Late in/out does not need them, they still see and pay
        $acc->forceFill(['denied_permissions' => ['inv_view_reports']])->save();
        $this->assertEquals(2000, $this->api($acc->fresh(), 'GET', '/api/inventory/salon/late')->assertOk()->json('data.totals.balance'));
        $this->api($acc->fresh(), 'GET', "/api/inventory/salon/late/staff/{$asha->id}")->assertOk();

        // the owner can take the till's cash away from one accountant: then the page and paying go too
        $acc->forceFill(['denied_permissions' => ['inv_view_cash']])->save();
        $this->api($acc->fresh(), 'GET', '/api/inventory/salon/late')->assertForbidden();
        $this->api($acc->fresh(), 'POST', '/api/inventory/salon/late/payments', ['staff_id' => $asha->id, 'amount' => 100, 'method' => 'cash'])->assertForbidden();
    }
}

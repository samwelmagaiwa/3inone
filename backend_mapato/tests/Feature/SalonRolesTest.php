<?php

namespace Tests\Feature;

use App\Models\Business;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * The salon's roles: the owner (admin), the accountant (who also keeps the till, the bookings and the books) and the people
 * who do the work (hair stylist, nail technician, lash and makeup artist). Reception, cashier, manager and stock manager
 * are gone: their work belongs to these. What each may do, and above all what each may NOT see: a stylist never sees
 * anyone else's income, pay or diary; only the owner and the accountant see the business's money.
 */
class SalonRolesTest extends TestCase
{
    use RefreshDatabase;

    private const SALON_ROLES = ['hair_stylist', 'nail_technician', 'lash_makeup_artist', 'lash_artist', 'makeup_artist', 'spa_therapist', 'accountant'];
    private const REMOVED_ROLES = ['receptionist', 'cashier', 'stock_manager'];

    private int $seq = 0;

    protected function tearDown(): void
    {
        Carbon::setTestNow();

        parent::tearDown();
    }

    private function salon(string $name = 'Glow Salon'): User
    {
        $owner = $this->givenServices(User::factory()->create([
            'name' => "{$name} Owner", 'role' => 'admin', 'is_active' => true,
            'phone_number' => '0723' . str_pad((string) ++$this->seq, 6, '0', STR_PAD_LEFT),
        ]), 'salon');
        Business::forOwnerId($owner->id)->update(['name' => $name]);

        return $owner;
    }

    private function person(User $owner, string $name, string $role): User
    {
        return $this->givenServices(User::factory()->create(['name' => $name, 'role' => $role, 'is_active' => true, 'created_by' => $owner->id]), 'salon');
    }

    private function api(User $as, string $method, string $uri, array $body = [])
    {
        $token = $as->createToken('test')->plainTextToken;
        $this->app['auth']->forgetGuards();
        $this->flushHeaders();

        return $this->withHeader('Authorization', "Bearer {$token}")->withHeader('X-Service', 'salon')->json($method, $uri, $body);
    }

    private function service(User $as, string $name, int $price): int
    {
        return $this->api($as, 'POST', '/api/inventory/products', ['name' => $name, 'is_service' => true, 'quantity' => 0, 'min_stock' => 0, 'status' => 'active', 'cost_price' => 0, 'selling_price' => $price, 'duration_minutes' => 60])->assertCreated()->json('data.id');
    }

    private function sell(User $as, int $product, int $price, ?User $stylist = null)
    {
        return $this->api($as, 'POST', '/api/inventory/sales', [
            'payment_status' => 'paid', 'subtotal' => $price, 'discount' => 0, 'tax' => 0, 'total' => $price, 'paid_total' => $price,
            'items' => [array_filter(['product_id' => $product, 'quantity' => 1, 'unit_price' => $price, 'staff_id' => $stylist ? (string) $stylist->id : null])],
        ]);
    }

    public function test_every_salon_role_can_be_given_to_a_new_person_and_means_the_salon(): void
    {
        $owner = $this->salon();

        foreach (self::SALON_ROLES as $i => $role) {
            $res = $this->api($owner, 'POST', '/api/admin/users', [
                'name' => "Person {$i}", 'email' => "p{$i}@example.test", 'password' => 'password123', 'password_confirmation' => 'password123',
                'phone_number' => '07110000' . str_pad((string) $i, 2, '0', STR_PAD_LEFT), 'role' => $role, 'service_types' => ['salon'],
            ]);
            $res->assertSuccessful();
            $user = User::where('email', "p{$i}@example.test")->firstOrFail();
            $this->assertSame($role, $user->role, $role);
            $this->assertContains('salon', $user->allowedServiceTypes(), $role);
        }
    }

    public function test_lash_makeup_and_spa_are_roles_of_their_own_that_work_like_a_stylist(): void
    {
        $owner = $this->salon('Mary Beauty');
        $wash = $this->service($owner, 'Wash', 5000);

        foreach (['lash_artist', 'makeup_artist', 'spa_therapist'] as $i => $role) {
            $worker = $this->person($owner, ucfirst($role), $role);
            $this->assertContains('salon', $worker->allowedServiceTypes(), $role);
            // Their own diary only, no money, no goods to change.
            foreach (['inv_salon_appointments' => true, 'inv_report_damage' => true, 'inv_create_sales' => false, 'inv_view_reports' => false, 'inv_view_cash' => false, 'inv_manage_products' => false] as $perm => $allowed) {
                $this->assertSame($allowed, $worker->hasInventoryPermission($perm), "{$role} / {$perm}");
            }
            $this->api($worker, 'GET', '/api/inventory/salon/payroll')->assertStatus(403);
            // The accountant books a client for them; they cannot book for themselves.
            $this->api($owner, 'POST', '/api/inventory/salon/appointments', ['client_name' => "Client {$i}", 'starts_at' => '2026-10-08 1' . $i . ':00', 'services' => [['product_id' => $wash]], 'staff_id' => (string) $worker->id])->assertCreated();
            $this->api($worker, 'POST', '/api/inventory/salon/appointments', ['client_name' => 'Self', 'starts_at' => '2026-10-08 16:00', 'services' => [['product_id' => $wash]]])->assertStatus(403);
            $this->assertSame(["Client {$i}"], array_column($this->api($worker, 'GET', '/api/inventory/salon/appointments?date=2026-10-08')->json('data'), 'client_name'), $role);
        }
    }

    public function test_the_people_an_owner_creates_join_her_own_business_and_no_other(): void
    {
        $mary = $this->salon('Mary Beauty');
        $other = $this->salon('Other Salon');

        foreach (['lash_artist', 'makeup_artist', 'spa_therapist', 'hair_stylist'] as $i => $role) {
            $this->api($mary, 'POST', '/api/admin/users', [
                'name' => "Mary staff {$i}", 'email' => "ms{$i}@example.test", 'password' => 'password123', 'password_confirmation' => 'password123',
                'phone_number' => '07140000' . str_pad((string) $i, 2, '0', STR_PAD_LEFT), 'role' => $role, 'service_types' => ['salon'],
            ])->assertCreated();
            $made = User::where('email', "ms{$i}@example.test")->firstOrFail();
            $this->assertSame((string) $mary->id, (string) $made->created_by, $role);
            $this->assertSame((string) $mary->id, $made->accountHeadId(), $role);
        }

        // Her list has all four; the other salon sees none of them.
        $marys = array_column($this->api($mary, 'GET', '/api/admin/users/mine?created_by=me&limit=200')->assertOk()->json('data.users'), 'email');
        $others = array_column($this->api($other, 'GET', '/api/admin/users/mine?limit=200')->assertOk()->json('data.users'), 'email');
        foreach (range(0, 3) as $i) {
            $this->assertContains("ms{$i}@example.test", $marys);
            $this->assertNotContains("ms{$i}@example.test", $others);
        }

        // A business id sent by an owner is ignored: the person still joins her own business.
        $this->api($mary, 'POST', '/api/admin/users', [
            'name' => 'Sneaky', 'email' => 'sneaky@example.test', 'password' => 'password123', 'password_confirmation' => 'password123',
            'phone_number' => '0714999999', 'role' => 'spa_therapist', 'service_types' => ['salon'], 'business_owner_id' => (string) $other->id,
        ])->assertCreated();
        $this->assertSame((string) $mary->id, User::where('email', 'sneaky@example.test')->firstOrFail()->accountHeadId());

        // The other salon cannot change or remove Mary's people.
        $id = (string) User::where('email', 'ms0@example.test')->value('id');
        $this->api($other, 'PUT', "/api/admin/users/{$id}", ['role' => 'viewer'])->assertStatus(403);
        $this->assertSame('lash_artist', User::whereKey($id)->value('role'));

        // A salon working role needs the salon itself.
        $this->api($mary, 'POST', '/api/admin/users', [
            'name' => 'No salon', 'email' => 'nosalon@example.test', 'password' => 'password123', 'password_confirmation' => 'password123',
            'phone_number' => '0714888888', 'role' => 'makeup_artist', 'service_types' => ['inventory'],
        ])->assertStatus(422);

        // Mary moves an old "lash and makeup" person to one of the new roles.
        $old = $this->person($mary, 'Furaha', 'lash_makeup_artist');
        $this->api($mary, 'PUT', "/api/admin/users/{$old->id}", ['role' => 'makeup_artist'])->assertOk();
        $this->assertSame('makeup_artist', $old->fresh()->role);

        // Changing a person follows the same rules as creating one.
        $shop = $this->givenServices(User::factory()->create(['name' => 'Shop hand', 'role' => 'sales_officer', 'is_active' => true, 'created_by' => $mary->id]), 'inventory');
        $mary->services()->where('service_type', 'inventory')->delete();
        $this->api($mary, 'PUT', "/api/admin/users/{$shop->id}", ['role' => 'spa_therapist'])->assertStatus(422);
        $this->assertSame('sales_officer', $shop->fresh()->role);
        // a salon owner cannot hand out a service she does not have
        $this->api($mary, 'PUT', "/api/admin/users/{$old->id}", ['service_types' => ['salon', 'transport']])->assertStatus(403);
        $this->assertSame(['salon'], $old->fresh()->allowedServiceTypes());
        // nor take the salon away from someone whose role works there
        $this->api($mary, 'PUT', "/api/admin/users/{$old->id}", ['role' => 'makeup_artist', 'service_types' => []])->assertStatus(422);
        // an older account with no saved services gets the salon from its role, and can still be moved
        $bare = User::factory()->create(['name' => 'Bare', 'role' => 'hair_stylist', 'is_active' => true, 'created_by' => $mary->id]);
        $this->api($mary, 'PUT', "/api/admin/users/{$bare->id}", ['role' => 'spa_therapist'])->assertOk();
        $this->assertSame('spa_therapist', $bare->fresh()->role);
        // with the salon given, the spa role is fine
        $this->api($mary, 'PUT', "/api/admin/users/{$shop->id}", ['role' => 'spa_therapist', 'service_types' => ['salon']])->assertOk();
        $this->assertSame('spa_therapist', $shop->fresh()->role);
    }

    public function test_a_new_accountant_is_texted_how_to_sign_in_and_must_choose_her_own_password(): void
    {
        $owner = $this->salon('Mary Beauty');
        $res = $this->api($owner, 'POST', '/api/admin/users', [
            'name' => 'Aniter', 'email' => 'aniter@example.test', 'password' => 'ANITERAN', 'password_confirmation' => 'ANITERAN',
            'phone_number' => '0713222090', 'role' => 'accountant', 'service_types' => ['salon'],
        ])->assertCreated()->assertJsonPath('data.sms_sent', true);
        $this->assertTrue((bool) User::where('email', 'aniter@example.test')->value('must_change_password'));

        // The text reaches her own phone, with her email and the first password.
        $texts = $this->sms->to('0713222090');
        $this->assertCount(1, $texts);
        $this->assertStringContainsString('aniter@example.test', $texts[0]['message']);
        $this->assertStringContainsString('ANITERAN', $texts[0]['message']);

        // Signing in says she must choose her own password (the web and the phone both ask for it first).
        $this->app['auth']->forgetGuards();
        $this->flushHeaders();
        $this->postJson('/api/auth/login', ['email' => 'aniter@example.test', 'password' => 'ANITERAN'])->assertOk()->assertJsonPath('data.user.must_change_password', true);

        // A new first password from the owner is texted too.
        $id = (string) User::where('email', 'aniter@example.test')->value('id');
        $this->api($owner, 'POST', "/api/admin/users/{$id}/reset-password", ['password' => 'SECOND12', 'password_confirmation' => 'SECOND12'])
            ->assertOk()->assertJsonPath('data.sms_sent', true);
        $this->assertStringContainsString('SECOND12', $this->sms->to('0713222090')[1]['message']);
        $this->assertNotNull($res->json('data.user.id'));
    }

    public function test_the_roles_that_were_folded_away_cannot_be_given_any_more_and_carry_no_rights(): void
    {
        $owner = $this->salon();

        foreach (self::REMOVED_ROLES as $i => $role) {
            $this->api($owner, 'POST', '/api/admin/users', [
                'name' => "Old {$i}", 'email' => "old{$i}@example.test", 'password' => 'password123', 'password_confirmation' => 'password123',
                'phone_number' => '07120000' . str_pad((string) $i, 2, '0', STR_PAD_LEFT), 'role' => $role, 'service_types' => ['salon'],
            ])->assertStatus(422);

            // An account that somehow still has the old word gets nothing from it.
            $ghost = $this->person($owner, "Ghost {$i}", $role);
            foreach (['inv_create_sales', 'inv_view_cash', 'inv_view_reports', 'inv_manage_stock', 'inv_manage_products'] as $perm) {
                $this->assertFalse($ghost->hasInventoryPermission($perm), "{$role} / {$perm}");
            }
        }
    }

    public function test_a_role_nobody_made_is_still_refused(): void
    {
        $owner = $this->salon();

        $this->api($owner, 'POST', '/api/admin/users', [
            'name' => 'X', 'email' => 'x@example.test', 'password' => 'password123', 'password_confirmation' => 'password123',
            'phone_number' => '0711999999', 'role' => 'wizard', 'service_types' => ['salon'],
        ])->assertStatus(422);
    }

    public function test_what_each_role_may_do_in_the_inventory_engine(): void
    {
        $owner = $this->salon();
        $expect = [
            'hair_stylist' => ['inv_create_sales' => false, 'inv_salon_feedback' => false, 'inv_salon_appointments' => true, 'inv_report_damage' => true, 'inv_view_reports' => false, 'inv_view_expenses' => false, 'inv_view_cash' => false, 'inv_manage_settings' => false, 'inv_manage_stock' => false],
            'nail_technician' => ['inv_create_sales' => false, 'inv_report_damage' => true, 'inv_view_reports' => false, 'inv_manage_products' => false],
            'lash_makeup_artist' => ['inv_create_sales' => false, 'inv_report_damage' => true, 'inv_view_reports' => false, 'inv_manage_products' => false],
            // The accountant keeps the till and the books: sells, takes payment, handles returns, sees the daily cash and every
            // report, records spending. The owner alone changes the goods, the stock and the settings.
            'accountant' => ['inv_create_sales' => true, 'inv_manage_sales' => true, 'inv_view_cash' => true, 'inv_view_credit' => true, 'inv_view_reports' => true, 'inv_view_expenses' => true, 'inv_manage_expenses' => true, 'inv_manage_stock' => false, 'inv_manage_products' => false, 'inv_manage_settings' => false],
            'admin' => ['inv_create_sales' => true, 'inv_manage_sales' => true, 'inv_view_cash' => true, 'inv_view_reports' => true, 'inv_manage_expenses' => true, 'inv_manage_stock' => true, 'inv_manage_products' => true, 'inv_view_purchasing' => true, 'inv_manage_settings' => true],
        ];

        foreach ($expect as $role => $perms) {
            $user = $role === 'admin' ? $owner : $this->person($owner, ucfirst($role), $role);
            foreach ($perms as $perm => $allowed) {
                $this->assertSame($allowed, $user->hasInventoryPermission($perm), "{$role} / {$perm}");
            }
        }
    }

    public function test_the_accountant_books_for_everyone_but_a_stylist_only_works_her_own_diary(): void
    {
        $owner = $this->salon();
        $desk = $this->person($owner, 'Acc', 'accountant');
        $asha = $this->person($owner, 'Asha', 'hair_stylist');
        $bahati = $this->person($owner, 'Bahati', 'nail_technician');
        $wash = $this->service($owner, 'Wash', 5000);
        $book = fn (User $who, ?User $for, string $name) => $this->api($who, 'POST', '/api/inventory/salon/appointments', array_filter([
            'client_name' => $name, 'starts_at' => '2026-10-08 10:00', 'services' => [['product_id' => $wash]], 'staff_id' => $for ? (string) $for->id : null,
        ]));

        $mine = $book($desk, $asha, 'Neema')->assertCreated()->json('data.id');
        $theirs = $book($desk, $bahati, 'Rehema')->assertCreated()->json('data.id');
        $book($owner, null, 'Walk-in')->assertCreated();

        $this->api($asha, 'POST', '/api/inventory/salon/appointments', ['client_name' => 'Self booked', 'starts_at' => '2026-10-08 12:00', 'services' => [['product_id' => $wash]]])->assertStatus(403);
        $this->api($asha, 'PUT', "/api/inventory/salon/appointments/{$mine}", ['notes' => 'x'])->assertStatus(403);

        $ashasDay = $this->api($asha, 'GET', '/api/inventory/salon/appointments?date=2026-10-08')->assertOk()->json('data');
        $this->assertSame(['Neema'], array_column($ashasDay, 'client_name'), 'only her own');
        $this->assertCount(3, $this->api($desk, 'GET', '/api/inventory/salon/appointments?date=2026-10-08')->json('data'));

        $this->api($asha, 'POST', "/api/inventory/salon/appointments/{$mine}/status", ['status' => 'in_progress'])->assertOk();
        $this->api($asha, 'POST', "/api/inventory/salon/appointments/{$theirs}/status", ['status' => 'in_progress'])->assertStatus(403);
    }

    public function test_a_stylist_sees_her_own_sales_and_commission_never_anyone_elses(): void
    {
        $owner = $this->salon();
        $asha = $this->person($owner, 'Asha', 'hair_stylist');
        $bahati = $this->person($owner, 'Bahati', 'nail_technician');
        $cashier = $this->person($owner, 'Acc', 'accountant');
        foreach ([$asha, $bahati] as $w) {
            $w->forceFill(['permissions' => ['inv_create_sales']])->save(); // the owner gave them the till
        }
        $braids = $this->api($owner, 'POST', '/api/inventory/products', ['name' => 'Braids', 'is_service' => true, 'quantity' => 0, 'min_stock' => 0, 'status' => 'active', 'cost_price' => 0, 'selling_price' => 40000, 'commission_percent' => 10])->json('data.id');
        $this->sell($asha, $braids, 40000, $asha)->assertCreated();
        $this->sell($bahati, $braids, 40000, $bahati)->assertCreated();

        $report = $this->api($asha, 'GET', '/api/inventory/salon/stylists')->assertOk()->json('data.stylists');
        $this->assertSame(['Asha'], array_column($report, 'name'));
        $this->assertSame(4000, $report[0]['commission']);
        $this->api($asha, 'GET', "/api/inventory/salon/stylists/{$bahati->id}/transactions")->assertStatus(403);
        $this->assertCount(1, $this->api($asha, 'GET', '/api/inventory/sales')->json('data'), 'her own sales only');
        $this->assertCount(2, $this->api($cashier, 'GET', '/api/inventory/sales')->json('data'), 'the accountant works across everyone\'s');
    }

    public function test_only_the_owner_and_the_accountant_see_the_money_and_pay(): void
    {
        $owner = $this->salon();
        $uris = ['/api/inventory/salon/profit-loss', '/api/inventory/salon/payroll', '/api/inventory/salon/payouts', '/api/inventory/salon/overview', '/api/inventory/salon/staff-profiles'];

        // The money pages and the pay (payroll, payouts, who earns what) are rights of their own: the accountant starts with neither, the owner gives them.
        $pay = ['/api/inventory/salon/payroll', '/api/inventory/salon/payouts', '/api/inventory/salon/staff-profiles'];

        foreach (['manager' => true, 'accountant' => true, 'hair_stylist' => false, 'nail_technician' => false, 'lash_makeup_artist' => false] as $role => $sees) {
            $user = $this->person($owner, ucfirst($role), $role);
            foreach ($uris as $uri) {
                // the accountant opens the overview (the books) but none of the money pages or the pay: those are the owner's to give
                $allowed = $sees && !($role === 'accountant' && $uri !== '/api/inventory/salon/overview');
                $this->api($user, 'GET', $uri)->assertStatus($allowed ? 200 : 403);
            }
        }
    }

    public function test_the_accountant_keeps_the_till_and_the_books_and_a_stylist_cannot_spend(): void
    {
        $owner = $this->salon();
        $accountant = $this->person($owner, 'Acc', 'accountant');
        $asha = $this->person($owner, 'Asha', 'hair_stylist');
        $asha->forceFill(['permissions' => ['inv_create_sales']])->save(); // the owner gave her the till
        $braids = $this->service($owner, 'Braids', 40000);
        $this->sell($asha, $braids, 40000, $asha)->assertCreated();

        $made = $this->api($accountant, 'POST', '/api/inventory/expenses', ['category' => 'rent', 'description' => 'Rent', 'amount' => 1000, 'expense_date' => '2026-10-01'])->assertCreated();
        // The accountant records spending, but approving is the owner's: what the accountant records waits.
        $made->assertJsonPath('data.status', 'pending');
        $this->api($accountant, 'POST', '/api/inventory/expenses/' . $made->json('data.id') . '/approval', ['decision' => 'approve'])->assertForbidden();
        $this->api($owner, 'POST', '/api/inventory/expenses/' . $made->json('data.id') . '/approval', ['decision' => 'approve'])->assertOk()->assertJsonPath('data.status', 'approved');
        $this->api($asha, 'POST', '/api/inventory/expenses', ['category' => 'rent', 'description' => 'Nope', 'amount' => 1000, 'expense_date' => '2026-10-01'])->assertStatus(403);
        // How each stylist did is a right of its own: the accountant starts without it and has it once the owner switches it on.
        $this->api($accountant, 'GET', '/api/inventory/salon/stylists')->assertForbidden();
        $accountant->forceFill(['permissions' => ['inv_salon_stylists']])->save();
        $this->assertCount(1, $this->api($accountant, 'GET', '/api/inventory/salon/stylists')->json('data.stylists'));
        $accountant->forceFill(['permissions' => []])->save();

        // The till: the accountant rings up a sale and sees it among everyone's.
        $this->sell($accountant, $braids, 40000)->assertCreated();
        $this->assertCount(2, $this->api($accountant, 'GET', '/api/inventory/sales')->json('data'));
        $this->api($accountant, 'GET', '/api/inventory/salon/cashbook')->assertForbidden();
        $accountant->forceFill(['permissions' => ['inv_salon_cashbook']])->save();
        $this->api($accountant, 'GET', '/api/inventory/salon/cashbook')->assertOk();
        // The walk-in queue is the front desk's: the accountant does not start with it, and has it once the owner switches it on.
        $this->api($accountant, 'GET', '/api/inventory/salon/queue')->assertForbidden();
        $accountant->forceFill(['permissions' => ['inv_salon_walkins']])->save();
        $this->api($accountant, 'GET', '/api/inventory/salon/queue')->assertOk();
    }

    public function test_the_accountant_sells_goods_alone_without_a_service_or_a_stylist(): void
    {
        config(['inventory.salon_stylist_required' => true]); // as on the live server (a stylist is named on every SERVICE)
        $owner = $this->salon();
        $accountant = $this->person($owner, 'Acc', 'accountant');
        $shampoo = $this->api($owner, 'POST', '/api/inventory/products', ['name' => 'Shampoo', 'is_service' => false, 'quantity' => 10, 'min_stock' => 0, 'status' => 'active', 'cost_price' => 6000, 'selling_price' => 10000])
            ->assertCreated()->json('data.id');
        $braids = $this->service($owner, 'Braids', 40000);

        // Goods only: no service on the sale and nobody named, and it goes through; the stock goes down.
        $this->sell($accountant, $shampoo, 10000)->assertCreated();
        $this->assertSame(9, (int) \Illuminate\Support\Facades\DB::table('inventory_products')->where('id', $shampoo)->value('quantity'));

        // A service still needs the stylist who did it, whoever rings it up.
        $this->sell($accountant, $braids, 40000)->assertStatus(422);
        $asha = $this->person($owner, 'Asha', 'hair_stylist');
        $this->sell($accountant, $braids, 40000, $asha)->assertCreated();
    }

    public function test_the_owner_can_give_a_stylist_more_and_it_takes_effect(): void
    {
        $owner = $this->salon();
        $asha = $this->person($owner, 'Asha', 'hair_stylist');
        $this->assertFalse($asha->hasInventoryPermission('inv_view_cash'));

        $res = $this->api($owner, 'PUT', "/api/admin/users/{$asha->id}", ['permissions' => ['inv_view_cash']]);
        $res->assertSuccessful();
        $asha->refresh();
        $this->assertTrue($asha->hasInventoryPermission('inv_view_cash'), 'the extra right is honoured');
        $this->assertTrue($asha->hasInventoryPermission('inv_view_products'), 'and the role keeps its own');
        $this->assertFalse($asha->hasInventoryPermission('inv_view_reports'));
    }
}

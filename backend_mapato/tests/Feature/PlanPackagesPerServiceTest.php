<?php

namespace Tests\Feature;

use App\Models\User;
use App\Support\PlanCatalog;
use App\Support\Tenancy\TenantContext;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Every service (Shop, Salon, Groups, Rental, Transport) can have plan packages of its own, or use another service's package.
 * What no service has set falls back to the common list, which is also what old apps read.
 */
class PlanPackagesPerServiceTest extends TestCase
{
    use RefreshDatabase;

    private function root(): User
    {
        return User::factory()->create(['role' => 'super_admin', 'is_active' => true, 'phone_number' => '0617919104']);
    }

    private function as(User $user, string $method, string $uri, array $body = [])
    {
        $token = $user->createToken('test')->plainTextToken;
        $this->app['auth']->forgetGuards();

        return $this->withHeader('Authorization', "Bearer {$token}")->json($method, $uri, $body);
    }

    private function set(string $service, int $basicOneMonth, ?string $sharedWith = null)
    {
        $body = ['service' => $service, 'prices' => ['basic' => ['1' => $basicOneMonth, '3' => $basicOneMonth * 3]]];
        if ($sharedWith !== null) {
            $body['shared_with'] = $sharedWith;
        }

        return $this->as($this->root(), 'PUT', '/api/admin/plan-prices', $body);
    }

    public function test_each_service_keeps_its_own_prices_and_the_common_list_is_untouched(): void
    {
        $this->set('all', 10000)->assertOk();
        $this->set('salon', 20000)->assertOk();
        $this->set('groups', 5000)->assertOk();

        $this->assertSame(20000.0, PlanCatalog::priceFor('basic', 1, 'salon'));
        $this->assertSame(5000.0, PlanCatalog::priceFor('basic', 1, 'groups'));
        $this->assertSame(10000.0, PlanCatalog::priceFor('basic', 1), 'the common list is what nobody named');
        $this->assertSame(10000.0, PlanCatalog::priceFor('basic', 1, 'rental'), 'a service with nothing of its own uses the common list');
    }

    public function test_the_public_list_can_be_asked_for_one_service_and_old_apps_still_get_the_common_list(): void
    {
        $this->set('all', 10000);
        $this->set('salon', 20000);

        $this->assertSame(10000, $this->getJson('/api/plans')->assertOk()->json('data.plans.0.prices.0.amount'));
        $salon = $this->getJson('/api/plans?service=salon')->assertOk()->json('data');
        $this->assertSame(20000, $salon['plans'][0]['prices'][0]['amount']);
        $this->assertSame('salon', $salon['uses']);
        $this->assertFalse($salon['inherited']);

        $rental = $this->getJson('/api/plans?service=rental')->assertOk()->json('data');
        $this->assertSame(10000, $rental['plans'][0]['prices'][0]['amount']);
        $this->assertTrue($rental['inherited']);
        $this->assertSame('all', $rental['uses']);
    }

    public function test_a_service_can_use_the_package_of_another_and_follows_it_when_it_changes(): void
    {
        $this->set('salon', 20000);
        $this->as($this->root(), 'PUT', '/api/admin/plan-prices', ['service' => 'groups', 'shared_with' => 'salon'])->assertOk();

        $this->assertSame(20000.0, PlanCatalog::priceFor('basic', 1, 'groups'));
        $groups = $this->as($this->root(), 'GET', '/api/admin/plan-prices?service=groups')->assertOk()->json('data');
        $this->assertSame('salon', $groups['shared_with']);
        $this->assertSame('salon', $groups['uses']);

        $this->set('salon', 25000);
        $this->assertSame(25000.0, PlanCatalog::priceFor('basic', 1, 'groups'), 'it moves with the one it shares');
    }

    public function test_going_back_to_its_own_package_keeps_what_it_had(): void
    {
        $this->set('groups', 5000);
        $this->set('salon', 20000);
        $this->as($this->root(), 'PUT', '/api/admin/plan-prices', ['service' => 'groups', 'shared_with' => 'salon'])->assertOk();
        $this->assertSame(20000.0, PlanCatalog::priceFor('basic', 1, 'groups'));

        $this->as($this->root(), 'PUT', '/api/admin/plan-prices', ['service' => 'groups', 'shared_with' => null])->assertOk();
        $this->assertSame(5000.0, PlanCatalog::priceFor('basic', 1, 'groups'));
        $this->assertSame(0, DB::table('plan_price_sharing')->count());
    }

    public function test_sharing_is_one_step_only_and_never_with_itself_or_a_stranger(): void
    {
        $this->set('salon', 20000);
        $this->as($this->root(), 'PUT', '/api/admin/plan-prices', ['service' => 'groups', 'shared_with' => 'salon'])->assertOk();

        // salon is shared from, so it cannot start using someone else's
        $this->as($this->root(), 'PUT', '/api/admin/plan-prices', ['service' => 'salon', 'shared_with' => 'rental'])->assertStatus(422);
        // rental cannot use groups: groups itself shares
        $this->as($this->root(), 'PUT', '/api/admin/plan-prices', ['service' => 'rental', 'shared_with' => 'groups'])->assertStatus(422);
        // not itself, not a made-up service, and the common list takes no sharing
        $this->as($this->root(), 'PUT', '/api/admin/plan-prices', ['service' => 'rental', 'shared_with' => 'rental'])->assertStatus(422);
        $this->as($this->root(), 'PUT', '/api/admin/plan-prices', ['service' => 'rental', 'shared_with' => 'nonsense'])->assertStatus(422);
        $this->as($this->root(), 'PUT', '/api/admin/plan-prices', ['service' => 'all', 'shared_with' => 'salon'])->assertStatus(422);
        $this->as($this->root(), 'PUT', '/api/admin/plan-prices', ['service' => 'nonsense', 'prices' => []])->assertStatus(422);
        $this->as($this->root(), 'GET', '/api/admin/plan-prices?service=nonsense')->assertStatus(422);
    }

    public function test_the_admin_list_says_how_every_service_is_priced(): void
    {
        $this->set('all', 10000);
        $this->set('salon', 20000);
        $this->as($this->root(), 'PUT', '/api/admin/plan-prices', ['service' => 'groups', 'shared_with' => 'salon'])->assertOk();

        $by = collect($this->as($this->root(), 'GET', '/api/admin/plan-prices')->assertOk()->json('data.services'))->keyBy('service');
        $this->assertTrue($by['salon']['own']);
        $this->assertSame('salon', $by['groups']['shared_with']);
        $this->assertTrue($by['rental']['inherited']);
        $this->assertFalse($by['rental']['own']);
    }

    public function test_the_registration_shows_the_price_of_the_first_service_asked_for(): void
    {
        $this->set('all', 10000);
        $this->set('salon', 20000);

        $this->postJson('/api/auth/register', [
            'name' => 'Asha Owner', 'business_name' => 'Asha Salon', 'email' => 'asha@example.test',
            'phone_number' => '0743519100', 'password' => 'secret-pass-1', 'password_confirmation' => 'secret-pass-1',
            'requested_services' => ['salon'], 'requested_plan' => 'basic', 'requested_months' => 1,
        ])->assertCreated();

        $row = $this->as($this->root(), 'GET', '/api/admin/registrations')->assertOk()->json('data.0');
        $this->assertEquals(20000, $row['requested_price']);
    }

    public function test_only_a_super_admin_sets_a_package_and_each_change_is_logged_with_its_service(): void
    {
        $owner = User::factory()->create(['role' => 'admin', 'is_active' => true, 'phone_number' => '0724000001']);
        $this->as($owner, 'PUT', '/api/admin/plan-prices', ['service' => 'salon', 'prices' => ['basic' => ['1' => 1]]])->assertForbidden();

        $this->set('salon', 20000);
        $line = TenantContext::withoutScope(fn () => DB::table('inventory_audit_log')->where('action', 'plan_prices_changed')->orderByDesc('id')->value('summary'));
        $this->assertStringContainsString('of salon', (string) $line);
    }
}

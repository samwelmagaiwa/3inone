<?php

namespace Tests\Feature;

use App\Models\User;
use App\Support\Access\Modules;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * The super admin decides what a Rental or Transport person may open, the same way as for the shop and the salon: the switches are
 * listed, they save, "back to the role" undoes them, and the server (not just the menu) enforces what is switched on.
 */
class RentalTransportAccessSwitchesTest extends TestCase
{
    use RefreshDatabase;

    private int $seq = 0;

    private function make(string $role, string $service): User
    {
        return $this->givenServices(User::factory()->create([
            'role' => $role, 'is_active' => true,
            'phone_number' => '0727' . str_pad((string) ++$this->seq, 6, '0', STR_PAD_LEFT),
        ]), $service);
    }

    private function api(User $as, string $method, string $uri, array $body = [], string $service = 'transport')
    {
        $token = $as->createToken('test')->plainTextToken;
        $this->app['auth']->forgetGuards();
        $this->flushHeaders();

        return $this->withHeader('Authorization', "Bearer {$token}")->withHeader('X-Service', $service)->json($method, $uri, $body);
    }

    public function test_every_rental_and_transport_right_the_server_enforces_has_a_switch(): void
    {
        $keys = array_column(Modules::catalog(), 'key');
        foreach (User::SERVICE_PERMISSIONS as $key) {
            $this->assertContains($key, $keys, "{$key} is enforced by the server but has no switch");
            $switch = collect(Modules::catalog())->firstWhere('key', $key);
            $this->assertSame([User::serviceForPermission($key)], $switch['services']);
        }
    }

    public function test_the_super_admin_sees_the_transport_switches_for_a_transport_person_and_not_the_shops(): void
    {
        $root = User::factory()->create(['role' => 'super_admin', 'is_active' => true]);
        $person = $this->make('manager', 'transport');

        $mods = collect($this->api($root, 'GET', "/api/admin/users/{$person->id}/access")->assertOk()->json('data.modules'))->keyBy('key');

        $this->assertTrue($mods->has('manage_vehicles_transport'));
        $this->assertFalse($mods->has('manage_properties_rental'));
        $this->assertFalse($mods->has('inv_create_sales'));
        $this->assertFalse($mods['manage_vehicles_transport']['on']);
    }

    public function test_switching_one_on_saves_it_and_the_server_then_lets_the_person_in_and_back_to_the_role_takes_it_away(): void
    {
        $root = User::factory()->create(['role' => 'super_admin', 'is_active' => true]);
        $person = $this->make('manager', 'transport');

        $this->api($person, 'GET', '/api/admin/vehicles')->assertForbidden();

        $this->api($root, 'PUT', "/api/admin/users/{$person->id}/access", ['on' => ['manage_vehicles_transport']])->assertOk();
        $this->assertContains('manage_vehicles_transport', $person->refresh()->permissions);
        $this->api($person->refresh(), 'GET', '/api/admin/vehicles')->assertOk();
        // only that one: the drivers stay closed
        $this->api($person->refresh(), 'GET', '/api/admin/drivers')->assertForbidden();

        $this->api($root, 'POST', "/api/admin/users/{$person->id}/access/reset")->assertOk();
        $this->assertNotContains('manage_vehicles_transport', $person->refresh()->permissions ?? []);
        $this->api($person->refresh(), 'GET', '/api/admin/vehicles')->assertForbidden();
    }

    public function test_a_rental_person_gets_the_rental_switches_and_can_be_given_one(): void
    {
        $root = User::factory()->create(['role' => 'super_admin', 'is_active' => true]);
        $person = $this->make('manager', 'rental');

        $mods = collect($this->api($root, 'GET', "/api/admin/users/{$person->id}/access", [], 'rental')->assertOk()->json('data.modules'))->keyBy('key');
        $this->assertTrue($mods->has('manage_properties_rental'));
        $this->assertFalse($mods->has('manage_vehicles_transport'));

        $this->api($root, 'PUT', "/api/admin/users/{$person->id}/access", ['on' => ['view_reports_rental']], 'rental')->assertOk();
        $this->assertSame(['view_reports_rental'], $person->refresh()->permissions);
    }

    public function test_a_key_that_is_not_a_switch_is_still_refused(): void
    {
        $root = User::factory()->create(['role' => 'super_admin', 'is_active' => true]);
        $person = $this->make('manager', 'transport');

        $this->api($root, 'PUT', "/api/admin/users/{$person->id}/access", ['on' => ['made_up_key']])->assertStatus(422);
    }
}

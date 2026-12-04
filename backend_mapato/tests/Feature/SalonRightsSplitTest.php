<?php

namespace Tests\Feature;

use App\Models\Business;
use App\Models\User;
use App\Support\Access\Modules;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * The reports right no longer holds everything: the dashboard, the details pages and the monthly report are each their own switch,
 * and an accountant whose reports the owner took back still keeps the books.
 */
class SalonRightsSplitTest extends TestCase
{
    use RefreshDatabase;

    private function api(User $as, string $method, string $uri, array $body = [])
    {
        $token = $as->createToken('test')->plainTextToken;
        $this->app['auth']->forgetGuards();
        $this->flushHeaders();

        return $this->withHeader('Authorization', "Bearer {$token}")->withHeader('X-Service', 'salon')->json($method, $uri, $body);
    }

    private function setUpSalon(): array
    {
        $owner = $this->givenServices(User::factory()->create(['name' => 'Mary', 'role' => 'admin', 'is_active' => true, 'phone_number' => '0726000951']), 'salon');
        Business::forOwnerId($owner->id)->update(['name' => 'Mary Beauty']);
        $acc = $this->givenServices(User::factory()->create(['name' => 'Aniter', 'role' => 'accountant', 'is_active' => true, 'created_by' => $owner->id]), 'salon');

        return [$owner, $acc];
    }

    public function test_each_switch_stands_alone(): void
    {
        [$owner, $acc] = $this->setUpSalon();

        // the accountant starts with all of them, profit and adding new services excepted as before
        foreach (['inv_view_reports', 'inv_view_dashboard', 'inv_view_kind_details', 'inv_view_monthly_report'] as $r) {
            $this->assertTrue($acc->hasInventoryPermission($r), $r);
        }
        $this->assertFalse($acc->hasInventoryPermission('inv_salon_profit'));
        $this->api($acc, 'GET', '/api/inventory/salon/kind-details?kind=goods')->assertOk()->assertJsonPath('data.profit_hidden', true);
        $this->api($acc, 'GET', '/api/inventory/salon/overview')->assertOk();

        // reports taken away: the details pages, the dashboard and the books stay
        $acc->forceFill(['denied_permissions' => ['inv_view_reports']])->save();
        $acc = $acc->fresh();
        $this->api($acc, 'GET', '/api/inventory/salon/kind-details?kind=services')->assertOk();
        $this->api($acc, 'GET', '/api/inventory/salon/overview')->assertOk();
        $this->api($acc, 'GET', '/api/inventory/monthly-report')->assertOk();
        $this->assertTrue(\App\Support\Salon\SalonAccess::isManager($acc));

        // the details pages taken away: only they go
        $acc->forceFill(['denied_permissions' => ['inv_view_kind_details']])->save();
        $acc = $acc->fresh();
        $this->api($acc, 'GET', '/api/inventory/salon/kind-details?kind=goods')->assertForbidden();
        $this->api($acc, 'GET', '/api/inventory/salon/overview')->assertOk();

        // the dashboard taken away: only it goes
        $acc->forceFill(['denied_permissions' => ['inv_view_dashboard']])->save();
        $acc = $acc->fresh();
        $this->api($acc, 'GET', '/api/inventory/salon/overview')->assertForbidden();
        $this->api($acc, 'GET', '/api/inventory/salon/kind-details?kind=goods')->assertOk();

        // a stylist has none of them
        $asha = $this->givenServices(User::factory()->create(['name' => 'Asha', 'role' => 'hair_stylist', 'is_active' => true, 'created_by' => $owner->id]), 'salon');
        $this->api($asha, 'GET', '/api/inventory/salon/kind-details?kind=goods')->assertForbidden();
        $this->api($asha, 'GET', '/api/inventory/salon/overview')->assertForbidden();
        $this->assertFalse(\App\Support\Salon\SalonAccess::isManager($asha));
    }

    public function test_the_owner_sees_each_as_its_own_switch(): void
    {
        $keys = array_column(Modules::forServices(['salon']), 'key');
        foreach (['inv_view_reports', 'inv_view_dashboard', 'inv_view_kind_details', 'inv_view_monthly_report', 'inv_salon_profit', 'inv_create_products'] as $k) {
            $this->assertContains($k, $keys);
        }
        $reports = collect(Modules::catalog())->firstWhere('key', 'inv_view_reports');
        $this->assertStringNotContainsString('profit', strtolower($reports['en']), 'the reports switch no longer says profit');
    }

    public function test_people_keep_what_they_had(): void
    {
        [$owner, $acc] = $this->setUpSalon();
        $given = $this->givenServices(User::factory()->create(['name' => 'Viewer', 'role' => 'viewer', 'is_active' => true, 'created_by' => $owner->id]), 'salon');
        DB::table('users')->where('id', $acc->id)->update(['denied_permissions' => json_encode(['inv_create_products', 'inv_view_reports'])]);
        DB::table('users')->where('id', $given->id)->update(['permissions' => json_encode(['inv_view_reports'])]);

        $migration = require database_path('migrations/2026_12_24_000100_split_the_reports_right.php');
        $migration->up();

        $acc = $acc->fresh();
        $given = $given->fresh();
        foreach (['inv_view_dashboard', 'inv_view_kind_details', 'inv_view_monthly_report'] as $r) {
            $this->assertFalse($acc->hasInventoryPermission($r), "taken back before: {$r} stays off");
            $this->assertTrue($given->hasInventoryPermission($r), "given before: {$r} is on");
        }
        $this->assertFalse($acc->hasInventoryPermission('inv_create_products'));
    }
}

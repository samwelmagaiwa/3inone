<?php

namespace Tests\Feature;

use App\Models\User;
use App\Support\PlatformSettings;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/** The platform's own settings, changed by the super admin in the app: they win over the .env values, need the password for the heavy switch, and are audited. */
class PlatformSettingsTest extends TestCase
{
    use RefreshDatabase;

    private function api(User $as, string $method, string $uri, array $body = [])
    {
        $token = $as->createToken('test')->plainTextToken;
        $this->app['auth']->forgetGuards();
        $this->flushHeaders();

        return $this->withHeader('Authorization', "Bearer {$token}")->json($method, $uri, $body);
    }

    private function boss(): User
    {
        return User::factory()->create(['role' => 'super_admin', 'is_active' => true, 'password' => bcrypt('boss-pass-1')]);
    }

    protected function setUp(): void
    {
        parent::setUp();
        config(['billing.contact_phone' => '0617919104', 'billing.trial_days' => 30, 'billing.grace_days' => 7, 'billing.enforce' => false]);
        \Illuminate\Support\Facades\Cache::forget('platform_settings');
    }

    public function test_the_super_admin_reads_the_settings_with_the_values_of_the_server_file_when_none_is_saved(): void
    {
        $this->api($this->boss(), 'GET', '/api/admin/platform-settings')->assertOk()
            ->assertJsonPath('data.contact_phone', '0617919104')->assertJsonPath('data.trial_days', 30)
            ->assertJsonPath('data.grace_days', 7)->assertJsonPath('data.enforce', false)->assertJsonPath('data.saved', []);
    }

    public function test_a_saved_value_wins_and_is_used_by_the_rest_of_the_app(): void
    {
        $boss = $this->boss();

        $this->api($boss, 'PUT', '/api/admin/platform-settings', ['contact_phone' => '0617919104 / 0743519104', 'trial_days' => 14, 'grace_days' => 3])
            ->assertOk()->assertJsonPath('data.contact_phone', '0617919104 / 0743519104')->assertJsonPath('data.trial_days', 14);

        $this->assertSame(14, config('billing.trial_days'));
        $this->assertSame(3, config('billing.grace_days'));
        $this->assertSame('0617919104 / 0743519104', config('billing.contact_phone'));
        $this->assertEqualsCanonicalizing(['contact_phone', 'trial_days', 'grace_days'], $this->api($boss, 'GET', '/api/admin/platform-settings')->json('data.saved'));

        // a fresh request (the config is built again from the saved rows)
        config(['billing.trial_days' => 30]);
        PlatformSettings::apply();
        $this->assertSame(14, config('billing.trial_days'));
    }

    public function test_an_empty_phone_box_clears_the_saved_value_and_the_file_value_stands_again(): void
    {
        $boss = $this->boss();
        $this->api($boss, 'PUT', '/api/admin/platform-settings', ['contact_phone' => '0700000000'])->assertOk();
        $this->assertSame('0700000000', config('billing.contact_phone'));

        config(['billing.contact_phone' => '0617919104']);
        $this->api($boss, 'PUT', '/api/admin/platform-settings', ['contact_phone' => ''])->assertOk()->assertJsonPath('data.saved', []);
        $this->assertDatabaseMissing('platform_settings', ['key' => 'contact_phone']);
        $this->assertSame('0617919104', config('billing.contact_phone'));
    }

    public function test_holding_back_unpaid_businesses_needs_the_password(): void
    {
        $boss = $this->boss();

        $this->api($boss, 'PUT', '/api/admin/platform-settings', ['enforce' => true])->assertStatus(422);
        $this->api($boss, 'PUT', '/api/admin/platform-settings', ['enforce' => true, 'password' => 'wrong-pass'])->assertStatus(422)->assertJsonValidationErrors('password');
        $this->assertFalse(config('billing.enforce'));

        $this->api($boss, 'PUT', '/api/admin/platform-settings', ['enforce' => true, 'password' => 'boss-pass-1'])->assertOk()->assertJsonPath('data.enforce', true);
        $this->assertTrue(config('billing.enforce'));

        // saving the same value again asks for nothing
        $this->api($boss, 'PUT', '/api/admin/platform-settings', ['enforce' => true, 'trial_days' => 20])->assertOk();
    }

    public function test_the_numbers_are_checked(): void
    {
        $boss = $this->boss();
        $this->api($boss, 'PUT', '/api/admin/platform-settings', ['trial_days' => -1])->assertStatus(422);
        $this->api($boss, 'PUT', '/api/admin/platform-settings', ['trial_days' => 400])->assertStatus(422);
        $this->api($boss, 'PUT', '/api/admin/platform-settings', ['grace_days' => 100])->assertStatus(422);
    }

    public function test_only_the_super_admin_may_read_or_change_them_and_every_change_is_audited(): void
    {
        $owner = User::factory()->create(['role' => 'admin', 'is_active' => true]);
        $this->api($owner, 'GET', '/api/admin/platform-settings')->assertForbidden();
        $this->api($owner, 'PUT', '/api/admin/platform-settings', ['trial_days' => 1])->assertForbidden();
        $this->assertSame(30, config('billing.trial_days'));

        $this->api($this->boss(), 'PUT', '/api/admin/platform-settings', ['grace_days' => 2])->assertOk();
        $this->assertSame(1, DB::table('inventory_audit_log')->where('entity_type', 'platform')->where('action', 'settings_changed')->count());
    }

    public function test_with_no_table_or_no_database_the_app_still_starts_and_the_file_values_stand(): void
    {
        \Illuminate\Support\Facades\Schema::drop('platform_settings');
        \Illuminate\Support\Facades\Cache::forget('platform_settings');

        $this->assertSame([], PlatformSettings::stored());
        PlatformSettings::apply();
        $this->assertSame(30, config('billing.trial_days'));

        // and the empty answer is not kept: once the table is there the saved values are read
        \Illuminate\Support\Facades\Schema::create('platform_settings', function ($t) {
            $t->string('key', 60)->primary();
            $t->text('value')->nullable();
            $t->timestamps();
        });
        PlatformSettings::save(['trial_days' => 5]);
        $this->assertSame(['trial_days' => '5'], PlatformSettings::stored());
    }
}

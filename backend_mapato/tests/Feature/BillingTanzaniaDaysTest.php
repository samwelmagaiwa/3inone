<?php

namespace Tests\Feature;

use App\Models\Business;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * A plan's days are days in Tanzania. A super admin who sets "until 30 Dec" means midnight of 30 Dec in Dar es Salaam: the owner's screen
 * says 30 Dec (it once said 31 Dec, the UTC end of day read in Tanzania), and "days left" counts Tanzanian days, also in the hours after
 * midnight there while it is still the day before in UTC.
 */
class BillingTanzaniaDaysTest extends TestCase
{
    use RefreshDatabase;

    private function superAdmin(): User
    {
        return User::factory()->create(['role' => 'super_admin', 'is_active' => true]);
    }

    private function owner(): User
    {
        return $this->givenServices(User::factory()->create(['role' => 'admin', 'is_active' => true, 'phone_number' => '0722000001']), 'inventory');
    }

    private function as(User $user, string $method, string $uri, array $body = [])
    {
        $token = $user->createToken('test')->plainTextToken;
        $this->app['auth']->forgetGuards();

        return $this->withHeader('Authorization', "Bearer {$token}")->json($method, $uri, $body);
    }

    public function test_until_30_december_ends_at_midnight_in_tanzania_and_the_day_and_count_agree(): void
    {
        $this->travelTo(now()->setDate(2026, 12, 1)->setTime(9, 45)); // 12:45 in Dar es Salaam
        $super = $this->superAdmin();
        $owner = $this->owner();
        $business = Business::forOwnerId($owner->id);

        $this->as($super, 'PUT', "/api/admin/businesses/{$business->id}", ['plan' => 'trial', 'valid_until' => '2026-12-30'])->assertOk();

        $fresh = Business::forOwnerId($owner->id);
        $this->assertSame('2026-12-30 20:59:59', $fresh->valid_until->format('Y-m-d H:i:s'), '23:59:59 in Dar es Salaam');
        $this->assertSame('2026-12-30', $fresh->endsOn()->toDateString());
        $this->assertSame(29, $fresh->daysLeft(), 'from 1 Dec to 30 Dec');

        $this->as($owner, 'GET', '/api/business')->assertOk()
            ->assertJsonPath('data.billing.valid_until_date', '2026-12-30')
            ->assertJsonPath('data.billing.days_left', 29);

        // 00:30 on 1 Dec in Dar es Salaam is still 30 Nov in UTC: it is already 1 Dec for the owner
        $this->travelTo(now()->setDate(2026, 11, 30)->setTime(21, 30));
        $this->assertSame(29, Business::forOwnerId($owner->id)->daysLeft());

        // it works through the evening of 30 Dec and stops at midnight there, not three hours later
        $this->travelTo(now()->setDate(2026, 12, 30)->setTime(20, 59));
        $this->assertFalse(Business::forOwnerId($owner->id)->isExpired());
        $this->assertSame(0, Business::forOwnerId($owner->id)->daysLeft());
        $this->travelTo(now()->setDate(2026, 12, 30)->setTime(21, 1));
        $this->assertTrue(Business::forOwnerId($owner->id)->isExpired());
    }

    public function test_a_trial_and_a_paid_month_end_on_tanzanian_days(): void
    {
        config(['billing.trial_days' => 30]);
        $this->travelTo(now()->setDate(2026, 11, 30)->setTime(22, 0)); // 1 Dec, 01:00 in Dar es Salaam

        $this->assertSame('2026-12-31 20:59:59', Business::endOfBillingDay(now(Business::billingTimezone())->addDays(30))->format('Y-m-d H:i:s'));

        $owner = $this->owner();
        Business::forOwnerId($owner->id)->update(['plan' => 'trial', 'valid_until' => null]);
        $payment = Business::forOwnerId($owner->id)->recordPayment(['amount' => 10000, 'months' => 1]);
        $this->assertSame('2026-11-30 21:00:00', $payment->period_start->format('Y-m-d H:i:s'), 'midnight of 1 Dec in Dar es Salaam');
        $this->assertSame('2027-01-01 20:59:59', $payment->period_end->format('Y-m-d H:i:s'));
        $this->assertSame('2026-12-01', $payment->toApiArray()['period_start_date']);
        $this->assertSame('2027-01-01', $payment->toApiArray()['period_end_date'], 'a month on, as before');
    }

    public function test_the_migration_keeps_every_chosen_day(): void
    {
        $owner = $this->owner();
        $id = Business::forOwnerId($owner->id)->id;
        DB::table('businesses')->where('id', $id)->update(['valid_until' => '2026-12-30 23:59:59']); // set the old way
        DB::table('business_payments')->insert([
            'business_id' => $id, 'amount' => 1, 'currency' => 'TZS', 'plan' => 'basic',
            'period_start' => '2026-12-01 00:00:00', 'period_end' => '2026-12-30 23:59:59', 'paid_at' => now(), 'created_at' => now(), 'updated_at' => now(),
        ]);

        $migration = require database_path('migrations/2026_12_22_000100_billing_days_in_tanzania.php');
        $migration->up();
        $migration->up(); // a second run changes nothing

        $this->assertSame('2026-12-30 20:59:59', (string) DB::table('businesses')->where('id', $id)->value('valid_until'));
        $this->assertSame('2026-12-30', Business::forOwnerId($owner->id)->endsOn()->toDateString());
        $row = DB::table('business_payments')->where('business_id', $id)->first();
        $this->assertSame('2026-11-30 21:00:00', (string) $row->period_start);
        $this->assertSame('2026-12-30 20:59:59', (string) $row->period_end);
    }
}

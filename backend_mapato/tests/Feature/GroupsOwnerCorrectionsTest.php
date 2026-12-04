<?php

namespace Tests\Feature;

use App\Models\Business;
use App\Models\User;
use App\Support\Groups\GroupAccess;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Groups (Vikundi): the business owner (the group's admin, often its chair) puts mistakes right: changes or deletes a payment (even one they
 * entered themself), deletes a contribution made by mistake with its charges, and changes or deletes one member's charge. Nobody else can.
 */
class GroupsOwnerCorrectionsTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    /** @var array<string, User> */
    private array $people = [];

    /** @var array<string, int> */
    private array $ids = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutMiddleware(ThrottleRequests::class);
        Carbon::setTestNow(Carbon::parse('2026-12-10 08:00:00'));
        $this->owner = $this->givenServices(User::factory()->create(['name' => 'MEG Owner', 'role' => 'admin', 'is_active' => true, 'phone_number' => '0711000999']), 'groups');
        Business::forOwnerId($this->owner->id)->update(['name' => 'MEG']);
        foreach ([['chair', 'Mwenyekiti', '0712000001', 'mwenyekiti'], ['treasurer', 'Mweka Hazina', '0712000002', 'mweka_hazina'],
            ['assistant', 'Msaidizi', '0712000003', 'mweka_hazina_msaidizi'], ['secretary', 'Katibu', '0712000004', 'katibu'],
            ['asha', 'Asha Juma', '0713000001', null], ['juma', 'Juma Ali', '0713000002', null]] as [$key, $name, $phone, $office]) {
            $id = $this->api($this->owner, 'POST', '/members', ['full_name' => $name, 'phone' => $phone, 'existing' => true, 'joining_paid' => false, 'joined_on' => '2025-01-01'])->assertCreated()->json('data.member.id');
            if ($office !== null) {
                $this->api($this->owner, 'PUT', "/members/{$id}/office", ['office' => $office])->assertOk();
            }
            $this->api($this->owner, 'POST', "/members/{$id}/sign-in")->assertCreated();
            $this->ids[$key] = $id;
            $this->people[$key] = User::query()->find(DB::table('group_members')->where('id', $id)->value('user_id'));
        }
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function api(User $as, string $method, string $uri, array $body = [])
    {
        $token = $as->createToken('test')->plainTextToken;
        $this->app['auth']->forgetGuards();
        $this->flushHeaders();
        GroupAccess::forget();

        return $this->withHeader('Authorization', "Bearer {$token}")->json($method, '/api/groups' . $uri, $body);
    }

    private function pay(string $who, array $body, string $by = 'treasurer', string $checker = 'assistant'): int
    {
        $tx = $this->api($this->people[$by], 'POST', '/transactions', $body + ['member_id' => $this->ids[$who], 'method' => 'cash'])->assertCreated()->json('data.transaction.id');
        $this->api($this->people[$checker], 'POST', "/transactions/{$tx}/verify")->assertOk();

        return (int) $tx;
    }

    public function test_the_owner_changes_and_deletes_payments_they_entered(): void
    {
        $type = $this->api($this->owner, 'POST', '/contribution-types', ['name' => 'Harusi', 'amount' => 20000, 'frequency' => 'event', 'call_now' => true,
            'call_due_date' => '2026-12-20', 'call_label' => 'Harusi ya Juma'])->assertCreated()->json('data.type.id');
        $ob = (int) DB::table('group_obligations')->where('member_id', $this->ids['asha'])->value('id');

        // the owner records a payment, then turns it down: no longer "you cannot verify a payment you recorded yourself"
        $tx = $this->api($this->owner, 'POST', '/transactions', ['member_id' => $this->ids['asha'], 'method' => 'cash', 'category' => 'contribution', 'obligation_id' => $ob, 'amount' => 5000])
            ->assertCreated()->json('data.transaction.id');
        $this->api($this->owner, 'POST', "/transactions/{$tx}/reject", ['reason' => 'Nilikosea'])->assertOk();
        // and deletes it
        $this->api($this->owner, 'DELETE', "/transactions/{$tx}", [])->assertStatus(422); // the reason is needed
        $this->api($this->owner, 'DELETE', "/transactions/{$tx}", ['reason' => 'Nilikosea'])->assertOk();
        $this->assertNull(DB::table('group_transactions')->where('id', $tx)->first());
        $this->assertSame(1, DB::table('group_audit_log')->where('action', 'payment_deleted')->count());

        // a verified one: changed (amount, way, day), checked like a new one
        $tx = $this->pay('asha', ['category' => 'contribution', 'obligation_id' => $ob, 'amount' => 5000]);
        $edit = ['amount' => 8000, 'method' => 'cash', 'paid_on' => '2026-12-09', 'note' => 'sahihi'];
        $this->api($this->people['treasurer'], 'PUT', "/transactions/{$tx}", $edit)->assertStatus(403)->assertJsonPath('code', 'not_owner');
        $this->api($this->owner, 'PUT', "/transactions/{$tx}", ['amount' => 25000] + $edit)->assertStatus(422)->assertJsonPath('code', 'more_than_owed');
        $this->api($this->owner, 'PUT', "/transactions/{$tx}", ['method' => 'mpesa'] + $edit)->assertStatus(422)->assertJsonPath('code', 'reference_required');
        $this->api($this->owner, 'PUT', "/transactions/{$tx}", ['paid_on' => '2027-01-01'] + $edit)->assertStatus(422);
        $this->api($this->owner, 'PUT', "/transactions/{$tx}", $edit)->assertOk()->assertJsonPath('data.transaction.status', 'verified');
        $this->assertEquals(8000, DB::table('group_transactions')->where('id', $tx)->value('amount'));
        $this->assertSame('2026-12-09', substr((string) DB::table('group_transactions')->where('id', $tx)->value('paid_on'), 0, 10));
        $this->api($this->owner, 'PUT', "/transactions/{$tx}", ['amount' => 20000] + $edit)->assertOk(); // up to all of it
        $this->assertEquals(0, $this->api($this->people['asha'], 'GET', '/me')->json('data.debts.contributions'));

        // reversed: the reversal goes first, or both go when the payment is deleted
        $this->api($this->owner, 'POST', "/transactions/{$tx}/reverse", ['reason' => 'Kosa'])->assertOk();
        $this->api($this->owner, 'PUT', "/transactions/{$tx}", $edit)->assertStatus(409)->assertJsonPath('code', 'reversed_record');
        $this->api($this->owner, 'DELETE', "/transactions/{$tx}", ['reason' => 'Kosa'])->assertOk()->assertJsonCount(2, 'data.deleted');
        $this->assertSame(0, DB::table('group_transactions')->count());
        $this->assertEquals(20000, $this->api($this->people['asha'], 'GET', '/me')->json('data.debts.contributions'));

        // a leader without the right cannot; the chair holds it with the office; given in Roles & permissions, the treasurer can too
        $tx = $this->pay('asha', ['category' => 'contribution', 'obligation_id' => $ob, 'amount' => 5000]);
        $this->api($this->people['secretary'], 'DELETE', "/transactions/{$tx}", ['reason' => 'Kosa'])->assertStatus(403)->assertJsonPath('code', 'not_owner');
        $this->assertContains('correct_records', $this->api($this->people['chair'], 'GET', '/me')->json('data.rights'));
        $this->api($this->people['chair'], 'DELETE', "/transactions/{$tx}", ['reason' => 'Kosa'])->assertOk();
        $tx = $this->pay('asha', ['category' => 'contribution', 'obligation_id' => $ob, 'amount' => 5000]);
        $rights = array_merge(\App\Support\Groups\GroupOffices::rightsOf('mweka_hazina'), ['correct_records']);
        $this->api($this->owner, 'PUT', '/members/' . $this->ids['treasurer'] . '/rights', ['rights' => array_values(array_unique($rights))])->assertOk();
        $this->api($this->people['treasurer'], 'PUT', "/transactions/{$tx}", $edit + ['amount' => 6000])->assertOk();
        // nobody but the business owner corrects their own money
        $own = $this->pay('chair', ['category' => 'contribution', 'obligation_id' => (int) DB::table('group_obligations')->where('member_id', $this->ids['chair'])->value('id'), 'amount' => 5000]);
        $this->api($this->people['chair'], 'DELETE', "/transactions/{$own}", ['reason' => 'Kosa'])->assertStatus(403)->assertJsonPath('code', 'own_record');
        $this->api($this->owner, 'DELETE', "/transactions/{$own}", ['reason' => 'Kosa'])->assertOk();
        $this->assertNotNull(DB::table('group_transactions')->where('id', $tx)->first());
        // and the contribution cannot go while it has money on it
        $this->api($this->owner, 'DELETE', "/contribution-types/{$type}")->assertStatus(409)->assertJsonPath('code', 'type_has_payments')->assertJsonPath('payments', 1);
    }

    public function test_the_owner_deletes_a_contribution_and_fixes_one_members_charge(): void
    {
        $type = $this->api($this->owner, 'POST', '/contribution-types', ['name' => 'Sherehe ya Shani', 'amount' => 10000, 'frequency' => 'event', 'call_now' => true,
            'call_due_date' => '2026-12-20', 'call_label' => 'Sherehe'])->assertCreated()->assertJsonPath('data.created', 6)->json('data.type.id');
        $ob = (int) DB::table('group_obligations')->where('member_id', $this->ids['juma'])->value('id');

        // one member's charge: changed, never below what is paid and waiting
        $this->pay('juma', ['category' => 'contribution', 'obligation_id' => $ob, 'amount' => 4000]);
        $this->api($this->people['secretary'], 'PUT', "/obligations/{$ob}", ['amount_due' => 6000, 'due_date' => '2026-12-22'])->assertStatus(403);
        $this->api($this->people['juma'], 'PUT', "/obligations/{$ob}", ['amount_due' => 6000, 'due_date' => '2026-12-22'])->assertStatus(403);
        $this->api($this->owner, 'PUT', "/obligations/{$ob}", ['amount_due' => 3000, 'due_date' => '2026-12-22'])->assertStatus(422)->assertJsonPath('code', 'less_than_paid');
        $this->api($this->owner, 'PUT', "/obligations/{$ob}", ['amount_due' => 6000, 'due_date' => '2026-12-22', 'label' => 'Sherehe ya Shani'])->assertOk()
            ->assertJsonPath('data.obligation.remaining', 2000);
        $this->api($this->owner, 'DELETE', "/obligations/{$ob}")->assertStatus(409)->assertJsonPath('code', 'obligation_has_payments');
        $other = (int) DB::table('group_obligations')->where('member_id', $this->ids['asha'])->value('id');
        $this->api($this->owner, 'DELETE', "/obligations/{$other}")->assertOk();
        $this->assertSame(5, DB::table('group_obligations')->count());

        // the contribution made by mistake: once its payment is deleted, it goes with all its charges
        $tx = (int) DB::table('group_transactions')->value('id');
        $this->api($this->owner, 'DELETE', "/contribution-types/{$type}")->assertStatus(409);
        $this->api($this->owner, 'DELETE', "/transactions/{$tx}", ['reason' => 'Mchango wa kosa'])->assertOk();
        $this->api($this->people['treasurer'], 'DELETE', "/contribution-types/{$type}")->assertStatus(403);
        $this->api($this->people['chair'], 'DELETE', "/contribution-types/{$type}")->assertOk()->assertJsonPath('data.charges_deleted', 5);
        $this->assertSame(0, DB::table('group_obligations')->count());
        $this->assertSame(0, DB::table('group_contribution_types')->count());
        $this->assertSame(1, DB::table('group_audit_log')->where('action', 'contribution_type_deleted')->count());
    }

    public function test_nothing_in_a_closed_year_is_changed_or_deleted(): void
    {
        DB::table('group_years')->insert(['owner_id' => $this->owner->id, 'year' => 2025, 'status' => 'closed', 'closed_at' => now(), 'created_at' => now(), 'updated_at' => now()]);
        $old = DB::table('group_transactions')->insertGetId(['owner_id' => $this->owner->id, 'reference' => 'TRX-OLD1', 'member_id' => $this->ids['asha'], 'category' => 'savings',
            'direction' => 'in', 'amount' => 1000, 'method' => 'cash', 'paid_on' => '2025-06-01', 'status' => 'verified', 'submitted_by' => $this->owner->id, 'created_at' => now(), 'updated_at' => now()]);
        $this->api($this->owner, 'DELETE', "/transactions/{$old}", ['reason' => 'Kosa'])->assertStatus(409)->assertJsonPath('code', 'year_closed');
        $this->api($this->owner, 'PUT', "/transactions/{$old}", ['amount' => 900, 'method' => 'cash', 'paid_on' => '2026-01-01'])->assertStatus(422)->assertJsonPath('code', 'year_closed');
        $this->assertNotNull(DB::table('group_transactions')->where('id', $old)->first());
    }

    public function test_the_lists_take_rows_per_page_and_refuse_odd_sizes(): void
    {
        $this->api($this->owner, 'POST', '/contribution-types', ['name' => 'Jamii', 'amount' => 15000, 'frequency' => 'monthly', 'due_day' => 5, 'call_now' => true])->assertCreated();
        $this->api($this->owner, 'GET', '/obligations?per_page=10&page=1')->assertOk()->assertJsonPath('meta.pagination.per_page', 10)->assertJsonPath('meta.pagination.total', 6)->assertJsonCount(6, 'data.obligations');
        $this->api($this->owner, 'GET', '/members?per_page=10')->assertOk()->assertJsonPath('meta.pagination.per_page', 10);
        $this->api($this->owner, 'GET', '/members?per_page=100&status=active')->assertOk()->assertJsonPath('meta.pagination.per_page', 100);
        $this->api($this->owner, 'GET', '/transactions?per_page=25')->assertOk()->assertJsonPath('meta.pagination.per_page', 25);
        $this->api($this->owner, 'GET', '/transactions')->assertOk()->assertJsonPath('meta.pagination.per_page', 50); // older apps send nothing
        $this->api($this->owner, 'GET', '/transactions?per_page=5000')->assertStatus(422);
        // the date filter: what is owed by its due date, loans by the day asked, payments by the day paid
        $this->api($this->owner, 'GET', '/obligations?state=all&from=2026-12-01&to=2026-12-31')->assertOk()->assertJsonPath('meta.pagination.total', 6);
        $this->api($this->owner, 'GET', '/obligations?state=all&from=2026-11-01&to=2026-11-30')->assertOk()->assertJsonPath('meta.pagination.total', 0);
        $this->api($this->owner, 'GET', '/transactions?from=2026-12-01&to=2026-11-01')->assertStatus(422);
        $this->api($this->owner, 'GET', '/loans?per_page=10&from=2026-12-01&to=2026-12-31')->assertOk()->assertJsonPath('meta.pagination.per_page', 10);
    }
}

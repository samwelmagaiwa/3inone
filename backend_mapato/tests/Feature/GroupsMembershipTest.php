<?php

namespace Tests\Feature;

use App\Models\User;
use App\Support\Groups\GroupAccess;
use App\Support\Tenancy\TenantTables;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * Groups (Vikundi), phase 1: the member register, offices and their rights, the joining payments and their verification, member
 * sign-in by phone, and the separation between groups.
 */
class GroupsMembershipTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutMiddleware(ThrottleRequests::class);
    }

    private function api(User $as, string $method, string $uri, array $body = [])
    {
        $token = $as->createToken('test')->plainTextToken;
        $this->app['auth']->forgetGuards();
        $this->flushHeaders();
        GroupAccess::forget();

        return $this->withHeader('Authorization', "Bearer {$token}")->json($method, '/api/groups' . $uri, $body);
    }

    private function owner(string $name = 'MEG Owner'): User
    {
        return $this->givenServices(User::factory()->create(['name' => $name, 'role' => 'admin', 'is_active' => true, 'phone_number' => '0711000' . random_int(100, 999)]), 'groups');
    }

    /** An existing member entered by the owner, holding [office], with a sign-in. Returns [member id, their account]. */
    private function leader(User $owner, string $name, string $phone, ?string $office): array
    {
        // the business admin registers them: active at once (an approver's registration), whatever the fees
        $id = $this->api($owner, 'POST', '/members', ['full_name' => $name, 'phone' => $phone])->assertCreated()->json('data.member.id');
        if ($office !== null) {
            $this->api($owner, 'PUT', "/members/{$id}/office", ['office' => $office])->assertOk();
        }
        $this->api($owner, 'POST', "/members/{$id}/sign-in")->assertCreated();
        $account = User::query()->find(DB::table('group_members')->where('id', $id)->value('user_id'));

        return [$id, $account];
    }

    private function setFees(User $owner, float $joining = 80000, float $shares = 200000): void
    {
        $this->api($owner, 'PUT', '/settings', ['values' => ['joining_fee' => $joining, 'share_amount' => $shares, 'member_prefix' => 'MEG'], 'reason' => 'Group rules'])->assertOk();
    }

    public function test_every_group_table_is_scoped_by_business(): void
    {
        $tables = collect(Schema::getTableListing())
            ->map(fn ($t) => str_contains($t, '.') ? substr($t, strrpos($t, '.') + 1) : $t)
            ->filter(fn ($t) => str_starts_with($t, 'group_'))->values()->all();

        $this->assertEqualsCanonicalizing($tables, TenantTables::GROUPS, 'Every group_* table must be listed in TenantTables::GROUPS.');
        foreach (TenantTables::GROUPS as $table) {
            $this->assertTrue(Schema::hasColumn($table, 'owner_id'), "{$table} has no owner_id");
            $this->assertFalse(Schema::hasColumn($table, 'service'), "{$table} is not split by service");
        }
    }

    public function test_an_application_is_approved_only_after_the_joining_fee_is_verified_by_someone_else(): void
    {
        $owner = $this->owner();
        $this->setFees($owner);
        [, $treasurer] = $this->leader($owner, 'Mweka Hazina', '0712000001', 'mweka_hazina');

        // An application from an ordinary member (the owner's own registration is an approval: see the test below).
        [, $plain] = $this->leader($owner, 'Mjumbe', '0712000009', null);
        $id = $this->api($plain, 'POST', '/members/register', ['full_name' => 'Asha Juma', 'phone' => '0713000001', 'nida' => '19900101-12345-00001-25'])
            ->assertCreated()->assertJsonPath('data.member.status', 'submitted')->assertJsonPath('data.member.member_number', null)->json('data.member.id');
        $this->api($owner, 'GET', "/members/{$id}")->assertJsonPath('data.approval_blockers', ['joining_fee_unpaid']);

        $this->api($owner, 'POST', "/members/{$id}/status", ['action' => 'approve'])->assertStatus(422)->assertJsonPath('code', 'approval_blocked');

        // A non-cash payment needs its reference; the same reference cannot be counted twice.
        $this->api($owner, 'POST', '/transactions', ['member_id' => $id, 'category' => 'joining_fee', 'amount' => 80000, 'method' => 'mpesa'])
            ->assertStatus(422)->assertJsonPath('code', 'reference_required');
        $tx = $this->api($owner, 'POST', '/transactions', ['member_id' => $id, 'category' => 'joining_fee', 'amount' => 80000, 'method' => 'mpesa', 'external_ref' => 'QWE123'])
            ->assertCreated()->assertJsonPath('data.transaction.status', 'pending')->json('data.transaction.id');
        $this->api($owner, 'POST', '/transactions', ['member_id' => $id, 'category' => 'joining_fee', 'amount' => 80000, 'method' => 'mpesa', 'external_ref' => 'QWE123'])
            ->assertStatus(422)->assertJsonPath('code', 'duplicate_reference');

        // Still pending: nothing counts yet.
        $this->api($owner, 'POST', "/members/{$id}/status", ['action' => 'approve'])->assertStatus(422);
        // Whoever recorded it cannot verify it, unless they hold verify_own_payments: a treasurer's own entry waits for someone else.
        $own = $this->api($treasurer, 'POST', '/transactions', ['member_id' => $id, 'category' => 'savings', 'amount' => 1000, 'method' => 'cash'])->assertCreated()->json('data.transaction.id');
        $this->api($treasurer, 'POST', "/transactions/{$own}/verify")->assertStatus(403)->assertJsonPath('code', 'own_submission');

        $this->api($treasurer, 'POST', "/transactions/{$tx}/verify")->assertOk()
            ->assertJsonPath('data.transaction.status', 'verified')->assertJsonPath('data.transaction.receipt_number', 'RC-000001');

        $this->api($owner, 'POST', "/members/{$id}/status", ['action' => 'approve'])->assertOk()
            ->assertJsonPath('data.member.status', 'active')->assertJsonPath('data.member.member_number', 'MEG-0003');
        $this->assertTrue(DB::table('group_audit_log')->where('action', 'member_approve')->exists());
    }

    public function test_the_chair_or_owner_approves_by_registering_and_what_they_owe_stays_owed(): void
    {
        $owner = $this->owner();
        $this->setFees($owner);
        $this->api($owner, 'POST', '/members', ['full_name' => 'Neema Chair Entered', 'phone' => '0713000011'])->assertCreated()
            ->assertJsonPath('data.member.status', 'active')->assertJsonPath('data.member.member_number', 'MEG-0001');

        // a chair (not the owner) the same
        [, $chair] = $this->leader($owner, 'Mwenyekiti', '0712000010', 'mwenyekiti');
        $id = $this->api($chair, 'POST', '/members', ['full_name' => 'Juma By Chair', 'phone' => '0713000012'])->assertCreated()
            ->assertJsonPath('data.member.status', 'active')->json('data.member.id');
        $this->assertSame('registered by an approver', DB::table('group_member_events')->where('member_id', $id)->value('reason'));
        $this->assertSame((string) $chair->id, DB::table('group_members')->where('id', $id)->value('approved_by'));
    }

    public function test_many_applications_are_approved_at_once_and_members_from_before_the_app_skip_the_joining_fee(): void
    {
        $owner = $this->owner();
        $this->setFees($owner);
        [, $plain] = $this->leader($owner, 'Mjumbe', '0712000009', null);
        $a = $this->api($plain, 'POST', '/members/register', ['full_name' => 'Old One', 'phone' => '0713000021'])->json('data.member.id');
        $b = $this->api($plain, 'POST', '/members/register', ['full_name' => 'Old Two', 'phone' => '0713000022'])->json('data.member.id');

        // without saying they were members before: the joining fee is still asked for, and nobody is approved
        $this->api($owner, 'POST', '/members/approve', ['ids' => [$a, $b]])->assertOk()
            ->assertJsonCount(0, 'data.approved')->assertJsonCount(2, 'data.skipped')->assertJsonPath('data.skipped.0.blockers', ['joining_fee_unpaid']);

        // they were members before the app: each comes with the day they joined and the joining fee they paid back then
        $this->api($owner, 'POST', '/members/approve', ['ids' => [$a, $b], 'existing' => true])->assertStatus(422)->assertJsonPath('code', 'old_details_required');
        $paid = ['joined_on' => '2024-03-01', 'joining_paid' => true, 'joining_amount' => 50000, 'joining_paid_on' => '2024-03-01', 'joining_method' => 'cash'];
        $this->api($owner, 'POST', '/members/approve', ['ids' => [$a, $b], 'existing' => true, 'members' => [['id' => $a] + $paid, ['id' => $b] + $paid]])->assertOk()
            ->assertJsonCount(2, 'data.approved')->assertJsonCount(0, 'data.skipped');
        $this->assertSame(['active', 'active'], DB::table('group_members')->whereIn('id', [$a, $b])->orderBy('id')->pluck('status')->all());
        $this->assertSame(2, DB::table('group_members')->whereIn('id', [$a, $b])->whereNotNull('member_number')->count());
        $this->assertSame(2, DB::table('group_member_events')->whereIn('member_id', [$a, $b])->where('to_value', 'active')->where('reason', 'existing member')->count());

        // a second time: already approved, said so; someone who may not approve is refused
        $this->api($owner, 'POST', '/members/approve', ['ids' => [$a]])->assertOk()->assertJsonPath('data.skipped.0.code', 'already_approved');
        $this->api($plain, 'POST', '/members/approve', ['ids' => [$a]])->assertForbidden();
    }

    public function test_only_the_business_admin_approves_an_old_member_with_the_joining_fee_paid_back_then(): void
    {
        $owner = $this->owner();
        $this->setFees($owner);
        [, $chair] = $this->leader($owner, 'Mwenyekiti', '0712000010', 'mwenyekiti');
        [, $plain] = $this->leader($owner, 'Mjumbe', '0712000009', null);
        $ids = [];
        foreach (['0713000031', '0713000032', '0713000033'] as $i => $phone) {
            $ids[] = $this->api($plain, 'POST', '/members/register', ['full_name' => 'Old ' . $i, 'phone' => $phone])->json('data.member.id');
        }
        [$a, $b, $c] = $ids;
        $paid = ['existing' => true, 'joined_on' => '2024-02-10', 'joining_paid' => true, 'joining_amount' => 50000, 'joining_paid_on' => '2024-02-12', 'joining_method' => 'mpesa', 'joining_ref' => 'QX12AB'];

        // a chair may approve members, but an old member only the business admin
        $this->api($chair, 'POST', "/members/{$a}/status", ['action' => 'approve'] + $paid)->assertForbidden()->assertJsonPath('code', 'owner_only');

        // the joined day is needed; paid: amount, day and method, and a reference for mobile money
        $this->api($owner, 'POST', "/members/{$a}/status", ['action' => 'approve', 'existing' => true, 'joining_paid' => false])->assertStatus(422)->assertJsonValidationErrors('joined_on');
        $this->api($owner, 'POST', "/members/{$a}/status", ['action' => 'approve', 'joining_amount' => null] + $paid)->assertStatus(422)->assertJsonPath('code', 'payment_details_required');
        $this->api($owner, 'POST', "/members/{$a}/status", ['action' => 'approve', 'joining_ref' => ''] + $paid)->assertStatus(422)->assertJsonPath('code', 'reference_required');
        $this->api($owner, 'POST', "/members/{$a}/status", ['action' => 'approve', 'joining_paid_on' => now()->addDay()->toDateString()] + $paid)->assertStatus(422)->assertJsonValidationErrors('joining_paid_on');

        // approved: the joined day kept, the old payment recorded as verified joining fee of the past (not cash now)
        $this->api($owner, 'POST', "/members/{$a}/status", ['action' => 'approve', 'member_number' => 'MEG-0100'] + $paid)->assertOk()
            ->assertJsonPath('data.member.status', 'active')->assertJsonPath('data.member.member_number', 'MEG-0100');
        $this->assertSame('2024-02-10', substr((string) DB::table('group_members')->where('id', $a)->value('joined_on'), 0, 10));
        $tx = DB::table('group_transactions')->where('member_id', $a)->first();
        $this->assertSame(['joining_fee', 'verified', 'mpesa', 'QX12AB', 1], [$tx->category, $tx->status, $tx->method, $tx->external_ref, (int) $tx->brought_forward]);
        $this->assertSame('2024-02-12', substr((string) $tx->paid_on, 0, 10));
        $this->assertEquals(0, \App\Support\Groups\GroupLedger::cash());

        // the same reference is never used twice; not paid back then: the joining fee is asked for as for anyone
        $this->api($owner, 'POST', "/members/{$b}/status", ['action' => 'approve'] + $paid)->assertStatus(422)->assertJsonPath('code', 'duplicate_reference');
        $this->api($owner, 'POST', "/members/{$b}/status", ['action' => 'approve', 'existing' => true, 'joined_on' => '2024-02-10', 'joining_paid' => false])
            ->assertStatus(422)->assertJsonPath('code', 'approval_blocked');

        // many at once: each with their own details; the one who did not pay waits, the rest are approved
        $this->api($owner, 'POST', '/members/approve', ['ids' => [$b, $c], 'existing' => true, 'members' => [
            ['id' => $b, 'joined_on' => '2023-05-01', 'joining_paid' => true, 'joining_amount' => 30000, 'joining_paid_on' => '2023-05-01', 'joining_method' => 'cash'],
            ['id' => $c, 'joined_on' => '2023-05-01', 'joining_paid' => false],
        ]])->assertOk()->assertJsonPath('data.approved.0.id', $b)->assertJsonPath('data.skipped.0.id', $c)->assertJsonPath('data.skipped.0.blockers', ['joining_fee_unpaid']);
        $this->assertSame('active', DB::table('group_members')->where('id', $b)->value('status'));
        $this->assertSame('submitted', DB::table('group_members')->where('id', $c)->value('status'));
        $this->assertSame(0, DB::table('group_transactions')->where('member_id', $c)->count());
    }

    public function test_adding_an_old_member_follows_the_same_rule_as_approving_one(): void
    {
        $owner = $this->owner();
        $this->setFees($owner);
        [, $chair] = $this->leader($owner, 'Mwenyekiti', '0712000010', 'mwenyekiti');
        $paid = ['existing' => true, 'joined_on' => '2023-06-01', 'joining_paid' => true, 'joining_amount' => 60000, 'joining_paid_on' => '2023-06-01', 'joining_method' => 'bank_transfer', 'joining_ref' => 'NMB-77'];

        $this->api($chair, 'POST', '/members', ['full_name' => 'Old Chair Try', 'phone' => '0713000041'] + $paid)->assertForbidden()->assertJsonPath('code', 'owner_only');
        $this->api($owner, 'POST', '/members', ['full_name' => 'Old No Day', 'phone' => '0713000041', 'existing' => true, 'joining_paid' => false])->assertStatus(422)->assertJsonValidationErrors('joined_on');
        $this->api($owner, 'POST', '/members', ['full_name' => 'Old No Ref', 'phone' => '0713000041', 'joining_ref' => ''] + $paid)->assertStatus(422)->assertJsonPath('code', 'reference_required');

        // paid back then: active at once, from the day they joined, the old fee recorded (not cash now)
        $a = $this->api($owner, 'POST', '/members', ['full_name' => 'Old Paid', 'phone' => '0713000041'] + $paid)->assertCreated()
            ->assertJsonPath('data.member.status', 'active')->json('data.member.id');
        $this->assertSame('2023-06-01', substr((string) DB::table('group_members')->where('id', $a)->value('joined_on'), 0, 10));
        $this->assertSame(['joining_fee', 'NMB-77', 1], (array) array_values((array) DB::table('group_transactions')->where('member_id', $a)->first(['category', 'external_ref', 'brought_forward'])));
        $this->assertEquals(0, \App\Support\Groups\GroupLedger::cash());

        // not paid: an application waiting for the fee, approved like anyone once it is paid
        $b = $this->api($owner, 'POST', '/members', ['full_name' => 'Old Unpaid', 'phone' => '0713000042', 'existing' => true, 'joined_on' => '2023-06-01', 'joining_paid' => false])
            ->assertCreated()->assertJsonPath('data.member.status', 'submitted')->json('data.member.id');
        $this->api($owner, 'GET', "/members/{$b}")->assertJsonPath('data.approval_blockers', ['joining_fee_unpaid']);
    }

    public function test_the_shares_must_be_paid_before_membership_only_when_the_group_says_so(): void
    {
        $owner = $this->owner();
        $this->setFees($owner, 0, 200000);
        [, $plain] = $this->leader($owner, 'Mjumbe', '0712000009', null);
        $id = $this->api($plain, 'POST', '/members/register', ['full_name' => 'Juma Ali', 'phone' => '0713000002'])->assertCreated()->json('data.member.id');
        $this->api($owner, 'GET', "/members/{$id}")->assertJsonPath('data.approval_blockers', []);

        $this->api($owner, 'PUT', '/settings', ['values' => ['shares_required_for' => 'membership'], 'reason' => 'Shares first'])->assertOk();
        $this->api($owner, 'GET', "/members/{$id}")->assertJsonPath('data.approval_blockers', ['shares_unpaid']);
    }

    public function test_a_verified_payment_is_corrected_by_a_reversal_never_by_an_edit(): void
    {
        $owner = $this->owner();
        $this->setFees($owner);
        [, $treasurer] = $this->leader($owner, 'Mweka Hazina', '0712000001', 'mweka_hazina');
        $id = $this->api($owner, 'POST', '/members', ['full_name' => 'Neema', 'phone' => '0713000003'])->json('data.member.id');
        $tx = $this->api($owner, 'POST', '/transactions', ['member_id' => $id, 'category' => 'shares', 'amount' => 50000, 'method' => 'cash'])->json('data.transaction.id');
        $this->api($treasurer, 'POST', "/transactions/{$tx}/verify")->assertOk();
        $this->api($owner, 'GET', "/members/{$id}")->assertJsonPath('data.balances.shares', 50000);

        $this->api($treasurer, 'POST', "/transactions/{$tx}/reverse", ['reason' => 'Wrong member'])->assertOk()
            ->assertJsonPath('data.transaction.direction', 'out')->assertJsonPath('data.transaction.reverses_id', $tx);
        $this->api($owner, 'GET', "/members/{$id}")->assertJsonPath('data.balances.shares', 0);

        $original = DB::table('group_transactions')->where('id', $tx)->first();
        $this->assertSame('verified', $original->status);
        $this->assertEquals(50000, (float) $original->amount);
        $this->api($treasurer, 'POST', "/transactions/{$tx}/reverse", ['reason' => 'Again'])->assertStatus(409);
        // The assistant treasurer verifies but does not reverse.
        [, $assistant] = $this->leader($owner, 'Msaidizi', '0712000009', 'mweka_hazina_msaidizi');
        $this->api($assistant, 'POST', "/transactions/{$tx}/reverse", ['reason' => 'x'])->assertForbidden();
    }

    public function test_a_treasurer_cannot_verify_their_own_payment(): void
    {
        $owner = $this->owner();
        [$treasurerId, $treasurer] = $this->leader($owner, 'Mweka Hazina', '0712000001', 'mweka_hazina');
        $tx = $this->api($owner, 'POST', '/transactions', ['member_id' => $treasurerId, 'category' => 'shares', 'amount' => 1000, 'method' => 'cash'])->json('data.transaction.id');

        $this->api($treasurer, 'POST', "/transactions/{$tx}/verify")->assertStatus(403)->assertJsonPath('code', 'own_payment');
        $this->api($treasurer, 'POST', "/transactions/{$tx}/reject", ['reason' => 'mine'])->assertStatus(403);
    }

    public function test_a_member_sees_only_their_own_file_and_pays_for_themself(): void
    {
        $owner = $this->owner();
        $this->setFees($owner);
        [$memberId, $member] = $this->leader($owner, 'Mwanachama', '0714000001', null);
        $this->leader($owner, 'Another', '0714000002', null);

        $this->api($member, 'GET', '/members')->assertForbidden();
        $this->api($member, 'GET', '/transactions')->assertForbidden();
        $this->api($member, 'POST', '/members', ['full_name' => 'X', 'phone' => '0715000000'])->assertForbidden();

        $me = $this->api($member, 'GET', '/me')->assertOk()->assertJsonPath('data.member.id', $memberId)->assertJsonPath('data.rights', [])
            ->assertJsonPath('data.is_owner', false)->assertJsonPath('data.settings.joining_fee', 80000);
        $this->assertSame([], $me->json('data.waiting'));

        $this->api($member, 'POST', '/me/payments', ['category' => 'shares', 'amount' => 20000, 'method' => 'mpesa', 'external_ref' => 'ABC999'])
            ->assertCreated()->assertJsonPath('data.transaction.member_id', $memberId)->assertJsonPath('data.transaction.status', 'pending');
        $this->api($member, 'GET', '/me/transactions')->assertOk()->assertJsonCount(1, 'data.transactions');
        $this->api($member, 'GET', '/me')->assertJsonPath('data.pending', 1);
    }

    public function test_offices_give_rights_one_holder_each_and_nobody_changes_their_own(): void
    {
        $owner = $this->owner();
        [$chairId, $chair] = $this->leader($owner, 'Mwenyekiti', '0712000010', 'mwenyekiti');
        [$otherId] = $this->leader($owner, 'Second', '0712000011', null);

        $this->api($owner, 'PUT', "/members/{$otherId}/office", ['office' => 'mwenyekiti'])->assertStatus(409)->assertJsonPath('code', 'office_taken');
        $this->api($chair, 'PUT', "/members/{$chairId}/office", ['office' => null])->assertForbidden()->assertJsonPath('code', 'own_office');

        // The chair approves and manages offices; replacing moves the office.
        $this->api($chair, 'PUT', "/members/{$otherId}/office", ['office' => 'katibu'])->assertOk()->assertJsonPath('data.member.office', 'katibu');
        $this->api($owner, 'PUT', "/members/{$otherId}/office", ['office' => 'mwenyekiti', 'replace' => true])->assertOk();
        $this->assertNull(DB::table('group_members')->where('id', $chairId)->value('office'));
        $this->api($chair, 'GET', '/members')->assertForbidden();
        $this->assertTrue(DB::table('group_member_events')->where('member_id', $chairId)->where('kind', 'office')->where('from_value', 'mwenyekiti')->whereNull('to_value')->where('reason', 'replaced')->exists());
    }

    public function test_a_leaders_own_permissions_are_chosen_on_top_of_the_office(): void
    {
        $owner = $this->owner();
        [$chairId, $chair] = $this->leader($owner, 'Mwenyekiti', '0712000020', 'mwenyekiti');
        [$secId, $sec] = $this->leader($owner, 'Katibu', '0712000021', 'katibu');
        [$plainId] = $this->leader($owner, 'Plain', '0712000022', null);
        [, $vice] = $this->leader($owner, 'Makamu', '0712000023', 'makamu_mwenyekiti');

        // The office gives its rights; the owner adds one (record payouts) and takes one (send texts) for this Katibu only.
        $file = $this->api($owner, 'GET', "/members/{$secId}")->assertOk()->json('data.member');
        $this->assertContains('send_texts', $file['office_rights']);
        $wanted = array_values(array_diff(array_merge($file['office_rights'], ['record_payouts']), ['send_texts']));
        $this->api($owner, 'PUT', "/members/{$secId}/rights", ['rights' => $wanted])->assertOk()
            ->assertJsonPath('data.member.extra_rights', ['record_payouts'])
            ->assertJsonPath('data.member.removed_rights', ['send_texts']);
        $rights = $this->api($sec, 'GET', '/me')->assertOk()->json('data.rights');
        $this->assertContains('record_payouts', $rights);
        $this->assertNotContains('send_texts', $rights);

        // Nobody sets their own (except the owner); only a leader has permissions; a vice chair cannot hand on a right he does not hold
        // (the chair holds every right now, so he can).
        $this->api($sec, 'PUT', "/members/{$secId}/rights", ['rights' => []])->assertForbidden();
        $this->api($chair, 'PUT', "/members/{$chairId}/rights", ['rights' => []])->assertForbidden()->assertJsonPath('code', 'own_rights');
        $this->api($owner, 'PUT', "/members/{$plainId}/rights", ['rights' => ['view_members']])->assertStatus(409)->assertJsonPath('code', 'not_a_leader');
        $this->assertNotContains('record_payouts', $this->api($vice, 'GET', '/me')->json('data.rights'));
        $this->api($vice, 'PUT', "/members/{$secId}/rights", ['rights' => array_merge($wanted, ['record_payouts', 'reverse_payments'])])
            ->assertForbidden()->assertJsonPath('code', 'right_not_held');
        // ...but taking away is allowed, and a new office brings its own defaults back.
        $this->api($chair, 'PUT', "/members/{$secId}/rights", ['rights' => ['view_members']])->assertOk()->assertJsonPath('data.member.rights', ['view_members']);
        $this->api($owner, 'PUT', "/members/{$secId}/office", ['office' => 'katibu_msaidizi'])->assertOk()
            ->assertJsonPath('data.member.extra_rights', [])->assertJsonPath('data.member.removed_rights', []);
        $this->assertTrue(DB::table('group_member_events')->where('member_id', $secId)->where('kind', 'rights')->exists());
    }

    public function test_nida_is_masked_without_the_right_and_a_duplicate_is_refused(): void
    {
        $owner = $this->owner();
        [, $assistant] = $this->leader($owner, 'Katibu Msaidizi', '0712000020', 'katibu_msaidizi');
        $id = $this->api($owner, 'POST', '/members', ['full_name' => 'Rehema', 'phone' => '0713000020', 'nida' => '19900101-12345-00001-25'])->json('data.member.id');

        $this->api($owner, 'GET', "/members/{$id}")->assertJsonPath('data.member.nida', '19900101-12345-00001-25');
        $masked = $this->api($assistant, 'GET', "/members/{$id}")->assertOk()->json('data.member');
        $this->assertTrue($masked['nida_masked']);
        $this->assertStringEndsWith('01-25', $masked['nida']);
        $this->assertStringNotContainsString('19900101', $masked['nida']);
        $this->assertStringNotContainsString('19900101', (string) DB::table('group_members')->where('id', $id)->value('nida'), 'stored encrypted');

        $this->api($assistant, 'POST', '/members', ['full_name' => 'Copy', 'phone' => '0713000021', 'nida' => '1990 0101 12345 00001 25'])
            ->assertStatus(422)->assertJsonPath('code', 'duplicate_nida');
        $this->api($assistant, 'POST', '/members', ['full_name' => 'Copy', 'phone' => '+255713000020'])->assertStatus(422)->assertJsonPath('code', 'duplicate_phone');
        // A member from before the app is entered by the business admin only, not by the rest of the management.
        $this->api($assistant, 'POST', '/members', ['full_name' => 'Old', 'phone' => '0713000022', 'existing' => true, 'joining_paid' => false, 'joined_on' => '2025-01-01'])
            ->assertForbidden()->assertJsonPath('code', 'owner_only');
    }

    public function test_a_member_signs_in_with_their_phone_and_loses_it_when_they_leave(): void
    {
        $owner = $this->owner();
        [$id, $account] = $this->leader($owner, 'Mwanachama', '0714000050', null);
        DB::table('users')->where('id', $account->id)->update(['password' => bcrypt('Secret#2026'), 'must_change_password' => false]);

        $this->postJson('/api/auth/login', ['email' => '+255714000050', 'password' => 'Secret#2026'])->assertOk()->assertJsonPath('data.user.id', (string) $account->id);
        $this->postJson('/api/auth/login', ['email' => '0714000050', 'password' => 'wrong'])->assertStatus(401);
        // A phone opens a group member's account only, never staff or an owner's.
        $staff = User::factory()->create(['role' => 'manager', 'phone_number' => '0716000060', 'password' => bcrypt('Secret#2026'), 'created_by' => $owner->id]);
        $this->postJson('/api/auth/login', ['email' => '0716000060', 'password' => 'Secret#2026'])->assertStatus(401);
        $this->assertNotNull($staff);

        $this->api($owner, 'POST', "/members/{$id}/status", ['action' => 'exit'])->assertStatus(422)->assertJsonPath('code', 'reason_required');
        $this->api($owner, 'POST', "/members/{$id}/status", ['action' => 'exit', 'reason' => 'Moved away'])->assertOk()->assertJsonPath('data.member.status', 'exited');
        $this->assertFalse((bool) User::query()->find($account->id)->is_active);
        $this->assertSame(0, $account->tokens()->count());
    }

    public function test_the_owner_who_is_also_a_member_is_tied_to_their_own_account(): void
    {
        $owner = $this->owner();
        $id = $this->api($owner, 'POST', '/members', ['full_name' => 'MEG Owner', 'phone' => (string) $owner->phone_number, 'existing' => true, 'joining_paid' => false, 'joined_on' => '2025-01-01'])->json('data.member.id');
        $this->api($owner, 'POST', "/members/{$id}/sign-in")->assertOk()->assertJsonPath('data.linked_owner', true);
        $this->api($owner, 'GET', '/me')->assertJsonPath('data.is_owner', true)->assertJsonPath('data.member.id', $id);

        // The owner may make himself the chairperson after the tie (a leader may not change their own office; the owner holds every right anyway).
        $this->api($owner, 'PUT', "/members/{$id}/office", ['office' => 'mwenyekiti'])->assertOk()->assertJsonPath('data.member.office', 'mwenyekiti');
        // ...and he has his own account and the ME switch, as a member does.
        $this->api($owner, 'GET', '/me')->assertJsonPath('data.can_switch_view', true)->assertJsonPath('data.member.office', 'mwenyekiti');
        $token = $owner->createToken('me')->plainTextToken;
        $this->app['auth']->forgetGuards();
        \App\Support\Groups\GroupAccess::forget();
        $this->withHeaders(['Authorization' => "Bearer {$token}", 'X-Group-View' => 'member'])->getJson('/api/groups/me')
            ->assertOk()->assertJsonPath('data.is_owner', false)->assertJsonPath('data.rights', [])->assertJsonPath('data.member.id', $id);
    }

    public function test_one_group_never_sees_another(): void
    {
        $a = $this->owner('Group A');
        $b = $this->owner('Group B');
        $id = $this->api($a, 'POST', '/members', ['full_name' => 'Only In A', 'phone' => '0713000099'])->json('data.member.id');

        $this->api($b, 'GET', '/members')->assertOk()->assertJsonCount(0, 'data.members');
        $this->api($b, 'GET', "/members/{$id}")->assertNotFound();
        $this->api($b, 'POST', "/members/{$id}/status", ['action' => 'reject', 'reason' => 'x'])->assertNotFound();
        // The same phone is free in another group.
        $this->api($b, 'POST', '/members', ['full_name' => 'Same Phone', 'phone' => '0713000099'])->assertCreated();
    }

    public function test_a_business_without_the_service_is_kept_out(): void
    {
        $shop = $this->givenServices(User::factory()->create(['role' => 'admin', 'is_active' => true]), 'inventory');
        $this->api($shop, 'GET', '/me')->assertForbidden()->assertJsonPath('code', 'service_not_assigned');
    }

    public function test_settings_keep_their_history_and_refuse_bad_values(): void
    {
        $owner = $this->owner();
        $this->setFees($owner, 80000);
        $this->api($owner, 'PUT', '/settings', ['values' => ['joining_fee' => 100000], 'reason' => 'AGM decision', 'effective_from' => now()->addMonth()->toDateString()])->assertOk();

        $res = $this->api($owner, 'GET', '/settings')->assertOk();
        $this->assertSame('80000', $res->json('data.settings.joining_fee'), 'a future change does not apply yet');
        $this->assertGreaterThanOrEqual(2, count($res->json('data.history')));
        $this->api($owner, 'PUT', '/settings', ['values' => ['loan_multiplier' => 0], 'reason' => 'bad'])->assertStatus(422);
        $this->api($owner, 'PUT', '/settings', ['values' => ['joining_fee' => 1], 'reason' => ''])->assertStatus(422);
    }
}

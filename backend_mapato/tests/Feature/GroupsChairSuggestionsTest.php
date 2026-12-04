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
 * Groups (Vikundi): the chairperson's suggestions (2026-12). A new contribution (Harusi, an illness) can be called the moment it is added
 * so it shows in the payment form; two live contributions never share a name; each member's debts add their unpaid contributions and
 * their loans, and come down as payments are verified; help (stahiki) goes ahead only for the member or a registered dependant, and
 * approving it can call the event contribution from everyone; the books are closed year by year.
 */
class GroupsChairSuggestionsTest extends TestCase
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

    public function test_a_new_event_contribution_is_called_at_once_and_shows_in_the_payment_form(): void
    {
        // added the old way (no call): nobody owes it, and the list says it was never called
        $this->api($this->people['chair'], 'POST', '/contribution-types', ['name' => 'Sherehe', 'amount' => 10000, 'frequency' => 'event'])
            ->assertCreated()->assertJsonPath('data.created', 0);
        $this->api($this->people['treasurer'], 'GET', '/contribution-types')->assertJsonPath('data.types.0.name', 'Sherehe')->assertJsonPath('data.types.0.calls', 0);
        $this->api($this->people['asha'], 'GET', '/me')->assertJsonPath('data.owing', []);

        // the same name again (any case, spaces) is refused: for a new event the one there is is called again
        $this->api($this->people['chair'], 'POST', '/contribution-types', ['name' => '  sherehe ', 'amount' => 10000, 'frequency' => 'event'])
            ->assertStatus(409)->assertJsonPath('code', 'name_taken');

        // called with it: a due date and, for an event, what it is for
        $harusi = ['name' => 'Harusi', 'amount' => 20000, 'frequency' => 'event', 'call_now' => true];
        $this->api($this->people['chair'], 'POST', '/contribution-types', $harusi)->assertStatus(422)->assertJsonPath('code', 'due_date_required');
        $this->api($this->people['chair'], 'POST', '/contribution-types', $harusi + ['call_due_date' => '2026-12-20'])->assertStatus(422)->assertJsonPath('code', 'label_required');
        $this->api($this->people['chair'], 'POST', '/contribution-types', $harusi + ['call_due_date' => '2027-12-31', 'call_label' => 'Harusi ya Juma'])->assertStatus(422);
        $this->assertSame(1, DB::table('group_contribution_types')->count());
        $id = $this->api($this->people['chair'], 'POST', '/contribution-types', $harusi + ['call_due_date' => '2026-12-20', 'call_label' => 'Harusi ya Juma'])
            ->assertCreated()->assertJsonPath('data.created', 6)->json('data.type.id');

        $owing = $this->api($this->people['asha'], 'GET', '/me')->assertOk()->json('data.owing');
        $this->assertCount(1, $owing);
        $this->assertSame('Harusi', $owing[0]['type_name']);
        $this->assertSame('Harusi ya Juma', $owing[0]['label']);
        $this->assertEquals(20000, $owing[0]['remaining']);
        $this->api($this->people['treasurer'], 'GET', '/obligations?member_id=' . $this->ids['asha'])->assertJsonPath('data.obligations.0.contribution_type_id', $id);
        $this->api($this->people['treasurer'], 'GET', '/contribution-types')->assertJsonPath('data.types.0.name', 'Harusi')->assertJsonPath('data.types.0.calls', 1);

        // a monthly one is owed for this month at once; a one-time one on its due date
        $this->api($this->people['chair'], 'POST', '/contribution-types', ['name' => 'Jamii', 'amount' => 15000, 'frequency' => 'monthly', 'due_day' => 5, 'call_now' => true])
            ->assertCreated()->assertJsonPath('data.created', 6);
        $this->assertSame('2026-12', DB::table('group_obligations')->where('amount_due', 15000)->value('period'));
        $this->api($this->people['chair'], 'POST', '/contribution-types', ['name' => 'Ada ya mwaka', 'amount' => 5000, 'frequency' => 'one_time', 'call_now' => true, 'call_due_date' => '2026-12-31'])
            ->assertCreated()->assertJsonPath('data.created', 6);

        // the amount must be real money, and only the right people add contributions
        $this->api($this->people['chair'], 'POST', '/contribution-types', ['name' => 'Bure', 'amount' => 0, 'frequency' => 'event'])->assertStatus(422);
        $this->api($this->people['chair'], 'POST', '/contribution-types', ['name' => 'X', 'amount' => 100, 'frequency' => 'event'])->assertStatus(422);
        $this->api($this->people['asha'], 'POST', '/contribution-types', ['name' => 'Mine', 'amount' => 100, 'frequency' => 'event'])->assertForbidden();
    }

    public function test_debts_add_contributions_and_loans_and_payments_come_off(): void
    {
        $id = $this->api($this->people['chair'], 'POST', '/contribution-types', ['name' => 'Ugonjwa', 'amount' => 10000, 'frequency' => 'event', 'call_now' => true, 'call_due_date' => '2026-12-15', 'call_label' => 'Ugonjwa wa Justine'])
            ->assertCreated()->json('data.type.id');
        // a loan that was running before the app: 50,000 still owed
        $this->api($this->owner, 'POST', "/members/{$this->ids['juma']}/previous/loan", ['amount' => 60000, 'remaining' => 50000, 'instalment' => 10000, 'next_due' => '2027-01-05'])->assertCreated();

        $this->api($this->people['juma'], 'GET', '/me')->assertJsonPath('data.debts.contributions', 10000)->assertJsonPath('data.debts.loans', 50000)
            ->assertJsonPath('data.debts.total', 60000)->assertJsonPath('data.debts.loans_count', 1);
        $this->api($this->people['treasurer'], 'GET', "/members/{$this->ids['juma']}")->assertJsonPath('data.debts.total', 60000);
        $list = $this->api($this->people['treasurer'], 'GET', '/debts')->assertOk();
        $this->assertSame($this->ids['juma'], $list->json('data.debts.0.member_id')); // most owed first
        $this->assertEquals(110000, $list->json('data.totals.total')); // 6 × 10,000 + 50,000
        $this->assertSame(6, $list->json('data.totals.members'));

        // paying the event and part of the loan takes them off once verified
        $obligation = (int) DB::table('group_obligations')->where('member_id', $this->ids['juma'])->where('contribution_type_id', $id)->value('id');
        $tx = $this->api($this->people['treasurer'], 'POST', '/transactions', ['member_id' => $this->ids['juma'], 'category' => 'contribution', 'obligation_id' => $obligation, 'amount' => 4000, 'method' => 'cash'])
            ->assertCreated()->json('data.transaction.id');
        $this->api($this->people['juma'], 'GET', '/me')->assertJsonPath('data.debts.contributions', 10000); // waiting: not yet off
        $this->api($this->people['assistant'], 'POST', "/transactions/{$tx}/verify")->assertOk();
        $loan = (int) DB::table('group_loans')->where('member_id', $this->ids['juma'])->value('id');
        $this->pay('juma', ['category' => 'loan_repayment', 'loan_id' => $loan, 'amount' => 10000]);
        $this->api($this->people['juma'], 'GET', '/me')->assertJsonPath('data.debts.contributions', 6000)->assertJsonPath('data.debts.loans', 40000)->assertJsonPath('data.debts.total', 46000);
        $this->api($this->people['juma'], 'GET', '/me/statement')->assertJsonPath('data.debts.total', 46000);

        // nobody pays more than is owed, and a member never sees the list of everyone's debts
        $this->api($this->people['treasurer'], 'POST', '/transactions', ['member_id' => $this->ids['juma'], 'category' => 'contribution', 'obligation_id' => $obligation, 'amount' => 6001, 'method' => 'cash'])
            ->assertStatus(422)->assertJsonPath('code', 'more_than_owed');
        $this->api($this->people['asha'], 'GET', '/debts')->assertForbidden();
    }

    public function test_help_goes_ahead_only_for_a_registered_dependant_and_can_call_the_event_contribution(): void
    {
        $type = $this->api($this->owner, 'POST', '/benefit-types', ['name' => 'Ugonjwa', 'amount' => 150000])->assertOk()->json('data.types.0.id');
        $event = $this->api($this->people['chair'], 'POST', '/contribution-types', ['name' => 'Ugonjwa', 'amount' => 10000, 'frequency' => 'event'])->assertCreated()->json('data.type.id');
        $this->api($this->owner, 'POST', "/members/{$this->ids['asha']}/dependants", ['name' => 'Justine Kimaro', 'relationship' => 'spouse'])->assertSuccessful();
        $depId = (int) DB::table('group_dependants')->where('name', 'Justine Kimaro')->value('id');
        $this->api($this->people['asha'], 'GET', '/me')->assertJsonPath('data.dependants.0.id', $depId);

        // someone else's dependant, or nobody chosen, is refused
        $this->api($this->owner, 'POST', "/members/{$this->ids['juma']}/dependants", ['name' => 'Mama Juma', 'relationship' => 'parent'])->assertSuccessful();
        $other = (int) DB::table('group_dependants')->where('name', 'Mama Juma')->value('id');
        $this->api($this->people['asha'], 'POST', '/me/benefits', ['type_id' => $type, 'dependant_id' => $other, 'event_date' => '2026-12-08'])->assertStatus(422)->assertJsonPath('code', 'dependant_not_registered');
        $this->api($this->people['asha'], 'POST', '/me/benefits', ['type_id' => $type, 'relationship' => 'spouse', 'event_date' => '2026-12-08'])->assertStatus(422)->assertJsonPath('code', 'beneficiary_required');
        $this->api($this->people['asha'], 'POST', '/me/benefits', ['type_id' => $type, 'event_date' => '2026-12-08'])->assertStatus(422);

        // chosen from her file: the name and relationship come from it
        $r = $this->api($this->people['asha'], 'POST', '/me/benefits', ['type_id' => $type, 'dependant_id' => $depId, 'event_date' => '2026-12-08'])
            ->assertCreated()->assertJsonPath('data.request.beneficiary', 'Justine Kimaro')->assertJsonPath('data.request.relationship', 'spouse')
            ->assertJsonPath('data.request.registered', true)->json('data.request.id');

        // typed by name and not in the file (an older app): it waits for registration
        $typed = $this->api($this->people['juma'], 'POST', '/me/benefits', ['type_id' => $type, 'beneficiary' => 'Baba Mdogo', 'relationship' => 'other', 'event_date' => '2026-12-08'])
            ->assertCreated()->assertJsonPath('data.request.registered', false)->json('data.request.id');
        $this->api($this->people['chair'], 'POST', "/benefits/{$typed}/decide", ['approve' => true, 'amount' => 50000])->assertStatus(409)->assertJsonPath('code', 'dependant_not_registered');
        $this->api($this->people['chair'], 'POST', "/benefits/{$typed}/decide", ['approve' => false, 'note' => 'Hayupo kwenye faili'])->assertOk(); // turning down is always possible

        // for herself: always registered
        $this->api($this->people['juma'], 'POST', '/me/benefits', ['type_id' => $type, 'relationship' => 'self', 'event_date' => '2026-12-08'])
            ->assertCreated()->assertJsonPath('data.request.beneficiary', 'Juma Ali')->assertJsonPath('data.request.registered', true);

        // approving can call the event contribution from every member, labelled with whom it is for
        $this->api($this->people['chair'], 'POST', "/benefits/{$r}/decide", ['approve' => true, 'amount' => 150000, 'contribution_type_id' => $event])->assertStatus(422);
        $this->api($this->people['chair'], 'POST', "/benefits/{$r}/decide", ['approve' => true, 'amount' => 150000, 'contribution_type_id' => 999, 'due_date' => '2026-12-20'])
            ->assertStatus(422)->assertJsonPath('code', 'event_type_required');
        $this->api($this->people['chair'], 'POST', "/benefits/{$r}/decide", ['approve' => true, 'amount' => 150000, 'contribution_type_id' => $event, 'due_date' => '2026-12-20'])
            ->assertOk()->assertJsonPath('data.called', 6)->assertJsonPath('data.request.dependant_id', $depId);
        $this->assertSame(6, DB::table('group_obligations')->where('contribution_type_id', $event)->where('label', 'like', 'Justine Kimaro%')->count());
    }

    public function test_the_books_are_closed_year_by_year_and_only_the_owner_opens_one_again(): void
    {
        $this->pay('asha', ['category' => 'savings', 'amount' => 20000, 'paid_on' => '2025-06-01']);
        $late = $this->api($this->people['treasurer'], 'POST', '/transactions', ['member_id' => $this->ids['juma'], 'category' => 'savings', 'amount' => 5000, 'method' => 'cash', 'paid_on' => '2025-12-30'])
            ->assertCreated()->json('data.transaction.id');

        $years = $this->api($this->people['treasurer'], 'GET', '/years')->assertOk()->json('data.years');
        $this->assertSame([2026, 2025], array_column($years, 'year'));
        $this->assertSame('pending_in_year', $years[1]['blocked_by']);

        // a year with payments still waiting cannot be closed; the treasurer cannot close; the chair can once they are settled
        $this->api($this->people['chair'], 'POST', '/years/2025/close')->assertStatus(409)->assertJsonPath('code', 'pending_in_year');
        $this->api($this->people['assistant'], 'POST', "/transactions/{$late}/verify")->assertOk();
        $this->api($this->people['treasurer'], 'POST', '/years/2025/close')->assertForbidden();
        $closed = $this->api($this->people['chair'], 'POST', '/years/2025/close', ['note' => 'Mkutano mkuu wa mwaka'])->assertOk();
        $this->assertEquals(25000, $closed->json('data.summary.savings_total'));
        $this->assertEquals(25000, $closed->json('data.summary.cash_end'));
        $this->assertSame('closed', $closed->json('data.years.1.status'));
        $this->api($this->people['chair'], 'POST', '/years/2025/close')->assertStatus(409)->assertJsonPath('code', 'already_closed');
        $this->api($this->people['treasurer'], 'GET', '/years/2025')->assertJsonPath('data.status', 'closed')->assertJsonPath('data.summary.members.0.savings', fn ($v) => $v >= 0);

        // nothing more can be dated in it: payments, calls, totals brought forward
        $this->api($this->people['treasurer'], 'POST', '/transactions', ['member_id' => $this->ids['juma'], 'category' => 'savings', 'amount' => 1000, 'method' => 'cash', 'paid_on' => '2025-12-31'])
            ->assertStatus(422)->assertJsonPath('code', 'year_closed');
        $jamii = $this->api($this->people['chair'], 'POST', '/contribution-types', ['name' => 'Jamii', 'amount' => 15000, 'frequency' => 'monthly', 'due_day' => 5, 'starts_on' => '2025-01-01'])->json('data.type.id');
        $this->api($this->people['chair'], 'POST', "/contribution-types/{$jamii}/raise", ['month' => '2025-12'])->assertStatus(409)->assertJsonPath('code', 'year_closed');
        $this->api($this->people['chair'], 'POST', "/contribution-types/{$jamii}/raise", ['month' => '2026-12'])->assertOk()->assertJsonPath('data.created', 6);
        $this->api($this->owner, 'POST', "/members/{$this->ids['juma']}/previous", ['as_of' => '2025-05-01', 'savings' => 1000])->assertStatus(409)->assertJsonPath('code', 'year_closed');
        // the new year goes on
        $this->pay('juma', ['category' => 'savings', 'amount' => 1000, 'paid_on' => '2026-01-02']);

        // only the latest closed year opens again, only by the business owner, and only with the reason
        $this->api($this->people['chair'], 'POST', '/years/2025/reopen', ['reason' => 'Kosa'])->assertForbidden()->assertJsonPath('code', 'not_owner');
        $this->api($this->owner, 'POST', '/years/2025/reopen')->assertStatus(422);
        $this->api($this->owner, 'POST', '/years/2024/reopen', ['reason' => 'Kosa'])->assertStatus(409)->assertJsonPath('code', 'only_latest');
        $this->api($this->owner, 'POST', '/years/2025/reopen', ['reason' => 'Malipo ya Desemba yalisahaulika'])->assertOk()->assertJsonPath('data.years.1.status', 'open');
        $this->pay('juma', ['category' => 'savings', 'amount' => 1000, 'paid_on' => '2025-12-31']);
        $this->assertSame(1, DB::table('group_audit_log')->where('action', 'year_reopened')->count());
    }

    public function test_a_year_closes_only_from_its_december_and_in_order(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-06-01 08:00:00'));
        $this->api($this->people['chair'], 'POST', '/years/2026/close')->assertStatus(409)->assertJsonPath('code', 'year_not_ended');
        $this->api($this->people['chair'], 'POST', '/years/2027/close')->assertStatus(409)->assertJsonPath('code', 'year_not_ended');
        $this->api($this->people['chair'], 'POST', '/years/2024/close')->assertOk();
        $this->api($this->people['chair'], 'POST', '/years/2026/close')->assertStatus(409); // not ended
        Carbon::setTestNow(Carbon::parse('2027-01-03 08:00:00'));
        $this->api($this->people['chair'], 'POST', '/years/2026/close')->assertStatus(409)->assertJsonPath('code', 'close_earlier_first');
        $this->api($this->people['chair'], 'POST', '/years/2025/close')->assertOk();
        $this->api($this->people['chair'], 'POST', '/years/2026/close')->assertOk();
    }
}

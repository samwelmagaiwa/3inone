<?php

namespace Tests\Feature;

use App\Models\Business;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Late in/out: services marked so on their form are not the business's. The till keeps them out of the sale (the client pays for them out
 * of the same money), they are written per staff member, and what is paid to the staff out of them is never an expense.
 */
class SalonLateInOutTest extends TestCase
{
    use RefreshDatabase;

    private int $seq = 0;

    private function salon(string $name = 'Glow'): User
    {
        $owner = $this->givenServices(User::factory()->create([
            'name' => "{$name} Owner", 'role' => 'admin', 'is_active' => true,
            'phone_number' => '0726' . str_pad((string) ++$this->seq, 6, '0', STR_PAD_LEFT),
        ]), 'salon');
        Business::forOwnerId($owner->id)->update(['name' => $name]);

        return $owner;
    }

    private function stylist(User $owner, string $name = 'Asha'): User
    {
        return $this->givenServices(User::factory()->create(['name' => $name, 'role' => 'hair_stylist', 'is_active' => true, 'created_by' => $owner->id]), 'salon');
    }

    private function api(User $as, string $method, string $uri, array $body = [])
    {
        $token = $as->createToken('test')->plainTextToken;
        $this->app['auth']->forgetGuards();
        $this->flushHeaders();

        return $this->withHeader('Authorization', "Bearer {$token}")->withHeader('X-Service', 'salon')->json($method, $uri, $body);
    }

    private function service(User $as, string $name, int $price, bool $late = false): int
    {
        return $this->api($as, 'POST', '/api/inventory/products', ['name' => $name, 'is_service' => true, 'late_in_out' => $late, 'quantity' => 0, 'min_stock' => 0, 'status' => 'active', 'cost_price' => 0, 'selling_price' => $price, 'duration_minutes' => 30])->assertCreated()->json('data.id');
    }

    private function goods(User $as, string $name = 'Shampoo'): int
    {
        return $this->api($as, 'POST', '/api/inventory/products', ['name' => $name, 'quantity' => 10, 'min_stock' => 0, 'status' => 'active', 'cost_price' => 3000, 'selling_price' => 8000])->assertCreated()->json('data.id');
    }

    /** @param array<int, array{0: int, 1: int, 2?: ?string}> $lines [product, price, staff] */
    private function sell(User $as, array $lines, ?int $paid = null, array $extra = [], string $method = 'cash')
    {
        $total = array_sum(array_map(fn ($l) => $l[1], $lines));
        $paid ??= $total;

        return $this->api($as, 'POST', '/api/inventory/sales', array_merge([
            'payment_status' => $paid >= $total ? 'paid' : ($paid > 0 ? 'partial' : 'debt'),
            'subtotal' => $total, 'discount' => 0, 'tax' => 0, 'total' => $total, 'paid_total' => $paid,
            'items' => array_map(fn ($l) => array_filter(['product_id' => $l[0], 'quantity' => 1, 'unit_price' => $l[1], 'staff_id' => $l[2] ?? null], fn ($v) => $v !== null), $lines),
            'payments' => $paid > 0 ? [['amount' => $paid, 'method' => $method, 'reference' => $method === 'cash' ? null : 'REF' . $paid]] : [],
        ], $extra));
    }

    public function test_a_service_is_marked_late_in_out_on_its_form_and_goods_never_are(): void
    {
        $owner = $this->salon();
        $late = $this->service($owner, 'Nywele ya mkono', 2000, true);
        $plain = $this->service($owner, 'Braids', 10000);
        $this->assertTrue((bool) DB::table('inventory_products')->where('id', $late)->value('late_in_out'));
        $this->assertFalse((bool) DB::table('inventory_products')->where('id', $plain)->value('late_in_out'));

        $this->api($owner, 'PUT', "/api/inventory/products/{$plain}", ['late_in_out' => true])->assertSuccessful();
        $this->assertTrue((bool) DB::table('inventory_products')->where('id', $plain)->value('late_in_out'));
        $this->api($owner, 'PUT', "/api/inventory/products/{$plain}", ['late_in_out' => false])->assertSuccessful();
        $this->assertFalse((bool) DB::table('inventory_products')->where('id', $plain)->value('late_in_out'));

        $shampoo = $this->api($owner, 'POST', '/api/inventory/products', ['name' => 'Oil', 'late_in_out' => true, 'quantity' => 5, 'min_stock' => 0, 'status' => 'active', 'cost_price' => 1000, 'selling_price' => 2000])->assertCreated()->json('data.id');
        $this->assertFalse((bool) DB::table('inventory_products')->where('id', $shampoo)->value('late_in_out'));
        $this->api($owner, 'PUT', "/api/inventory/products/{$shampoo}", ['late_in_out' => true])->assertSuccessful();
        $this->assertFalse((bool) DB::table('inventory_products')->where('id', $shampoo)->value('late_in_out'));
    }

    public function test_the_late_in_out_lines_leave_the_sale_and_go_to_the_staff_member(): void
    {
        $owner = $this->salon();
        $asha = $this->stylist($owner);
        $late = $this->service($owner, 'Kutinda nyusi', 2000, true);
        $braids = $this->service($owner, 'Braids', 10000);
        $oil = $this->goods($owner);

        $this->sell($owner, [[$braids, 10000, $asha->id], [$late, 2000, $asha->id], [$oil, 8000]])->assertCreated();

        $sale = DB::table('inventory_sales')->first();
        $this->assertEquals(18000, $sale->total);
        $this->assertEquals(18000, $sale->paid_total);
        $this->assertSame('paid', $sale->payment_status);
        $this->assertSame(2, DB::table('inventory_sale_items')->count());
        $this->assertEquals(0, DB::table('inventory_sale_items')->where('product_id', $late)->count());
        $this->assertEquals(18000, DB::table('inventory_sale_payments')->sum('amount'));
        $this->assertSame(9, (int) DB::table('inventory_products')->where('id', $oil)->value('quantity'), 'the goods are sold as always');

        $entry = DB::table('inventory_late_entries')->first();
        $this->assertEquals(2000, $entry->amount);
        $this->assertSame((string) $asha->id, $entry->staff_id);
        $this->assertSame('Asha', $entry->staff_name);
        $this->assertSame((int) $sale->id, (int) $entry->sale_id);
        $this->assertStringStartsWith('L-', $entry->number);

        $page = $this->api($owner, 'GET', '/api/inventory/salon/late')->assertOk()->json('data');
        $this->assertEquals(2000, $page['totals']['collected']);
        $this->assertEquals(2000, $page['totals']['balance']);
        $this->assertSame('Kutinda nyusi', $page['services'][0]['name']);
        $row = collect($page['staff'])->firstWhere('staff_id', (string) $asha->id);
        $this->assertEquals(2000, $row['earned']);
        $this->assertEquals(2000, $row['balance']);
        $this->assertSame('Kutinda nyusi', $page['marked'][0]['name']);

        // the business's own figures never see it
        $this->assertEquals(18000, $this->api($owner, 'GET', '/api/inventory/salon/profit-loss')->assertOk()->json('data.revenue'));
    }

    public function test_a_late_in_out_service_is_taken_only_from_1000_to_2000_any_other_price_is_an_ordinary_sale(): void
    {
        $owner = $this->salon();
        $asha = $this->stylist($owner);
        $mkono = $this->service($owner, 'Nywele ya mkono', 2000, true);

        // From 1,000 to 2,000, both ends included: Late in/out.
        foreach ([1000, 1500, 2000] as $price) {
            $this->sell($owner, [[$mkono, $price, $asha->id]])->assertCreated()->assertJsonPath('data.late_only', true);
        }
        $this->assertSame(3, DB::table('inventory_late_entries')->count());
        $this->assertSame(0, DB::table('inventory_sales')->count());

        // The same service at 5,000 (a bigger job under the same name) is the business's: a normal sale, nothing on the Late in/out page.
        $r = $this->sell($owner, [[$mkono, 5000, $asha->id]])->assertCreated();
        $this->assertNull($r->json('data.late_only'));
        $this->assertSame(1, DB::table('inventory_sales')->count());
        $this->assertSame(1, DB::table('inventory_sale_items')->where('product_id', $mkono)->count());
        $this->assertEquals(5000, DB::table('inventory_sales')->value('total'));
        $this->assertSame(3, DB::table('inventory_late_entries')->count(), 'no new Late in/out line');
        $this->assertEquals(4500, $this->api($owner, 'GET', '/api/inventory/salon/late')->json('data.totals.collected'));

        // Just outside the range, either side, is the business's too.
        foreach ([2001, 3000, 999] as $price) {
            $this->sell($owner, [[$mkono, $price, $asha->id]])->assertCreated();
        }
        $this->assertSame(3, DB::table('inventory_late_entries')->count());
        $this->assertSame(4, DB::table('inventory_sales')->count());
    }

    public function test_sale_numbers_start_again_at_01_every_day_in_each_business(): void
    {
        $a = $this->salon('Alpha');
        $b = $this->salon('Beta');
        $braidsA = $this->service($a, 'Braids', 10000);
        $braidsB = $this->service($b, 'Braids', 10000);
        $asha = $this->stylist($a);
        $zawadi = $this->stylist($b, 'Zawadi');

        // 20:59 UTC = 23:59 in Tanzania on 5 December: still that day
        \Illuminate\Support\Carbon::setTestNow('2026-12-05 20:59:00');
        $this->assertSame('S-20261205-01', $this->sell($a, [[$braidsA, 10000, $asha->id]])->assertCreated()->json('data.number'));
        $this->assertSame('S-20261205-02', $this->sell($a, [[$braidsA, 10000, $asha->id]])->assertCreated()->json('data.number'));
        // the other business counts its own clients
        $this->assertSame('S-20261205-01', $this->sell($b, [[$braidsB, 10000, $zawadi->id]])->assertCreated()->json('data.number'));

        // 21:00 UTC = midnight in Tanzania: a new day, numbers start over
        \Illuminate\Support\Carbon::setTestNow('2026-12-05 21:00:00');
        $this->assertSame('S-20261206-01', $this->sell($a, [[$braidsA, 10000, $asha->id]])->assertCreated()->json('data.number'));
        $this->assertSame('S-20261206-02', $this->sell($a, [[$braidsA, 10000, $asha->id]])->assertCreated()->json('data.number'));
        \Illuminate\Support\Carbon::setTestNow();
    }

    public function test_in_one_visit_the_small_job_goes_to_late_in_out_and_the_big_one_stays_in_the_sale(): void
    {
        $owner = $this->salon();
        $asha = $this->stylist($owner);
        $mkono = $this->service($owner, 'Nywele ya mkono', 2000, true);
        $nyusi = $this->service($owner, 'Kuchambua', 2000, true);

        $this->sell($owner, [[$mkono, 20000, $asha->id], [$nyusi, 2000, $asha->id]])->assertCreated();

        $sale = DB::table('inventory_sales')->first();
        $this->assertEquals(20000, $sale->total, 'the big job is the business\'s');
        $this->assertSame(1, DB::table('inventory_sale_items')->count());
        $this->assertSame($mkono, (int) DB::table('inventory_sale_items')->value('product_id'));
        $entry = DB::table('inventory_late_entries')->first();
        $this->assertSame('Kuchambua', $entry->product_name);
        $this->assertEquals(2000, $entry->amount);
        $this->assertSame(1, DB::table('inventory_late_entries')->count());
    }

    public function test_a_visit_of_late_in_out_services_only_makes_no_sale(): void
    {
        $owner = $this->salon();
        $asha = $this->stylist($owner);
        $mkono = $this->service($owner, 'Nywele ya mkono', 2000, true);
        $nyusi = $this->service($owner, 'Kuchambua', 2000, true);

        $r = $this->sell($owner, [[$mkono, 1000, $asha->id], [$nyusi, 2000, $asha->id]])->assertCreated();
        $this->assertTrue($r->json('data.late_only'));
        $this->assertStringStartsWith('L-', $r->json('data.number'));
        $this->assertSame(0, DB::table('inventory_sales')->count());
        $this->assertSame(0, DB::table('inventory_sale_payments')->count());
        $this->assertSame(2, DB::table('inventory_late_entries')->where('number', $r->json('data.number'))->count());
        $this->assertEquals(3000, $this->api($owner, 'GET', '/api/inventory/salon/late')->json('data.totals.collected'));
    }

    public function test_the_till_is_told_what_it_cannot_do(): void
    {
        $owner = $this->salon();
        $asha = $this->stylist($owner);
        $late = $this->service($owner, 'Nywele ya mkono', 2000, true);
        $braids = $this->service($owner, 'Braids', 10000);

        // a Late in/out line names who did it
        $this->sell($owner, [[$late, 2000]])->assertStatus(422);
        // it is paid at once
        $customer = DB::table('inventory_customers')->insertGetId(['name' => 'Neema', 'phone' => '0712000001', 'owner_id' => $owner->id, 'service' => 'salon', 'created_at' => now(), 'updated_at' => now()]);
        $this->sell($owner, [[$braids, 10000, $asha->id], [$late, 2000, $asha->id]], 1000, ['customer_id' => $customer])->assertStatus(422);
        // no discount on a visit of Late in/out only
        $this->sell($owner, [[$late, 2000, $asha->id]], 1500, ['discount' => 500, 'total' => 1500, 'discount_reason' => 'Rafiki'])->assertStatus(422);
        $this->assertSame(0, DB::table('inventory_late_entries')->count());
        $this->assertSame(0, DB::table('inventory_sales')->count());

        // paid the Late in/out part and part of the rest: the sale is partial for what is left
        $this->sell($owner, [[$braids, 10000, $asha->id], [$late, 2000, $asha->id]], 7000, ['customer_id' => $customer])->assertCreated();
        $sale = DB::table('inventory_sales')->first();
        $this->assertEquals(10000, $sale->total);
        $this->assertEquals(5000, $sale->paid_total);
        $this->assertSame('partial', $sale->payment_status);
        $this->assertEquals(2000, DB::table('inventory_late_entries')->sum('amount'));
    }

    public function test_paying_a_staff_member_is_never_an_expense_and_never_more_than_their_balance(): void
    {
        $owner = $this->salon();
        $asha = $this->stylist($owner);
        $late = $this->service($owner, 'Nywele ya mkono', 2000, true);
        $this->sell($owner, [[$late, 2000, $asha->id]])->assertCreated();

        $this->api($owner, 'POST', '/api/inventory/salon/late/payments', ['staff_id' => $asha->id, 'amount' => 2500])->assertStatus(422);
        $this->api($owner, 'POST', '/api/inventory/salon/late/payments', ['staff_id' => $asha->id, 'amount' => 1500, 'method' => 'mpesa'])->assertStatus(422);
        $id = $this->api($owner, 'POST', '/api/inventory/salon/late/payments', ['staff_id' => $asha->id, 'amount' => 1500, 'method' => 'cash'])->assertCreated()->json('data.id');

        $this->assertSame(0, DB::table('inventory_expenses')->count());
        $this->assertSame(0, DB::table('inventory_staff_payouts')->count());
        $page = $this->api($owner, 'GET', '/api/inventory/salon/late')->json('data');
        $this->assertEquals(1500, $page['totals']['paid']);
        $this->assertEquals(500, $page['totals']['balance']);

        $one = $this->api($owner, 'GET', "/api/inventory/salon/late/staff/{$asha->id}")->assertOk()->json('data');
        $this->assertCount(1, $one['entries']);
        $this->assertCount(1, $one['payments']);
        $this->assertEquals(500, $one['balance']);

        // a stylist sees none of it and pays nobody
        $this->api($asha, 'GET', '/api/inventory/salon/late')->assertForbidden();
        $this->api($asha, 'POST', '/api/inventory/salon/late/payments', ['staff_id' => $asha->id, 'amount' => 100])->assertForbidden();

        $this->api($owner, 'DELETE', "/api/inventory/salon/late/payments/{$id}")->assertOk();
        $this->assertEquals(2000, $this->api($owner, 'GET', '/api/inventory/salon/late')->json('data.totals.balance'));
    }

    public function test_any_staff_member_can_be_paid_out_of_the_account_whoever_brought_the_money(): void
    {
        $owner = $this->salon();
        $asha = $this->stylist($owner);
        $neema = $this->stylist($owner, 'Neema');
        $late = $this->service($owner, 'Kutinda nyusi', 2000, true);
        $this->sell($owner, [[$late, 2000, $asha->id]])->assertCreated();
        $this->sell($owner, [[$late, 2000, $asha->id]])->assertCreated();

        // Neema brought nothing in, yet she is paid out of the account; never more than it holds
        $this->api($owner, 'POST', '/api/inventory/salon/late/payments', ['staff_id' => $neema->id, 'amount' => 4500, 'method' => 'cash'])->assertStatus(422);
        $this->api($owner, 'POST', '/api/inventory/salon/late/payments', ['staff_id' => $neema->id, 'amount' => 3000, 'method' => 'cash'])->assertCreated();
        $this->api($owner, 'POST', '/api/inventory/salon/late/payments', ['staff_id' => $asha->id, 'amount' => 1500, 'method' => 'cash'])->assertStatus(422);
        $this->api($owner, 'POST', '/api/inventory/salon/late/payments', ['staff_id' => $asha->id, 'amount' => 1000, 'method' => 'cash'])->assertCreated();

        $page = $this->api($owner, 'GET', '/api/inventory/salon/late')->json('data');
        $this->assertEquals(4000, $page['totals']['paid']);
        $this->assertEquals(0, $page['totals']['balance']);
        $this->assertEquals(3000, collect($page['staff'])->firstWhere('staff_id', (string) $neema->id)['paid']);
        $this->assertEquals(0, $this->api($owner, 'GET', "/api/inventory/salon/late/staff/{$neema->id}")->json('data.pool'));
    }

    public function test_a_cancelled_visit_or_line_no_longer_counts(): void
    {
        $owner = $this->salon();
        $asha = $this->stylist($owner);
        $late = $this->service($owner, 'Nywele ya mkono', 2000, true);
        $braids = $this->service($owner, 'Braids', 10000);

        $this->sell($owner, [[$braids, 10000, $asha->id], [$late, 2000, $asha->id]])->assertCreated();
        $saleId = DB::table('inventory_sales')->value('id');
        $this->api($owner, 'POST', "/api/inventory/sales/{$saleId}/cancel", ['reason' => 'Wrong client'])->assertSuccessful();
        $this->assertEquals(0, $this->api($owner, 'GET', '/api/inventory/salon/late')->json('data.totals.collected'));

        $this->sell($owner, [[$late, 2000, $asha->id]])->assertCreated();
        $entry = DB::table('inventory_late_entries')->whereNull('cancelled_at')->value('id');
        $this->api($owner, 'POST', "/api/inventory/salon/late/entries/{$entry}/cancel", ['reason' => 'Mistake'])->assertOk();
        $this->assertEquals(0, $this->api($owner, 'GET', '/api/inventory/salon/late')->json('data.totals.balance'));
    }

    public function test_another_business_never_sees_them(): void
    {
        $owner = $this->salon();
        $asha = $this->stylist($owner);
        $late = $this->service($owner, 'Nywele ya mkono', 2000, true);
        $this->sell($owner, [[$late, 2000, $asha->id]])->assertCreated();

        $other = $this->salon('Other');
        $this->assertEquals(0, $this->api($other, 'GET', '/api/inventory/salon/late')->json('data.totals.collected'));
        $this->api($other, 'GET', "/api/inventory/salon/late/staff/{$asha->id}")->assertStatus(422);
        $this->api($other, 'POST', '/api/inventory/salon/late/payments', ['staff_id' => $asha->id, 'amount' => 100])->assertStatus(422);
    }

    public function test_the_client_still_gets_the_usual_text_for_the_whole_visit(): void
    {
        config(['app.url' => 'https://3inone.example']);
        $owner = $this->salon('Glow Salon');
        $asha = $this->stylist($owner);
        $late = $this->service($owner, 'Kutinda nyusi', 2000, true);
        $braids = $this->service($owner, 'Braids', 10000);
        $neema = $this->api($owner, 'POST', '/api/inventory/customers', ['name' => 'neema juma', 'phone' => '0711000001'])->assertCreated()->json('data.id');
        $this->sms = new \Tests\Support\FakeSmsGateway();
        $this->app->instance(\App\Services\Sms\SmsGateway::class, $this->sms);

        // with another service: one text for all of it
        $this->sell($owner, [[$braids, 10000, $asha->id], [$late, 2000, $asha->id]], null, ['customer_id' => $neema])->assertCreated();
        $this->assertCount(1, $this->sms->sent);
        $this->assertStringContainsString('Kiasi cha TSh 12,000 kimepokelewa kikamilifu - Glow Salon. Karibu tena!', $this->sms->sent[0]['message']);

        // Late in/out alone: no sale, the same text
        $this->sell($owner, [[$late, 2000, $asha->id]], null, ['customer_id' => $neema])->assertCreated();
        $this->assertCount(2, $this->sms->sent);
        $this->assertSame('0711000001', $this->sms->sent[1]['to']);
        $this->assertStringContainsString('Kiasi cha TSh 2,000 kimepokelewa kikamilifu - Glow Salon.', $this->sms->sent[1]['message']);
        $this->assertStringContainsString('https://3inone.example/f/', $this->sms->sent[1]['message']);

        // goods with a Late in/out service: still one text, the whole visit, with the link (not the goods receipt)
        $oil = $this->goods($owner, 'Mafuta');
        $this->sell($owner, [[$oil, 8000], [$late, 2000, $asha->id]], null, ['customer_id' => $neema])->assertCreated();
        $this->assertCount(3, $this->sms->sent);
        $this->assertStringContainsString('Kiasi cha TSh 10,000 kimepokelewa kikamilifu - Glow Salon. Karibu tena!', $this->sms->sent[2]['message']);
        $this->assertStringContainsString('https://3inone.example/f/', $this->sms->sent[2]['message']);
        $token = substr($this->sms->sent[2]['message'], strrpos($this->sms->sent[2]['message'], '/f/') + 3);
        $this->assertSame($asha->name, DB::table('inventory_feedback_requests')->where('token', $token)->value('staff_name'));

        // goods alone: one text, the receipt (the total, no link)
        $this->sell($owner, [[$oil, 8000]], null, ['customer_id' => $neema])->assertCreated();
        $this->assertCount(4, $this->sms->sent);
        $this->assertStringContainsString('Kiasi cha TSh 8,000 kimepokelewa kikamilifu - Glow Salon. Karibu tena!', $this->sms->sent[3]['message']);
        $this->assertStringNotContainsString('/f/', $this->sms->sent[3]['message']);
    }

    public function test_the_text_says_only_the_amount_received_never_the_services_or_goods(): void
    {
        // the owner's wish (2026-12-04): what was done or bought is not named, only that the amount came in in full
        $m = \App\Support\Salon\SalonFeedback::message('lenata x', "MARY'S BEAUTY EMPIRE", 'https://x/f/T', 80000, ['Kutinda nyusi' => 2000], ['Mafuta' => 78000]);
        $this->assertSame("Asante Lenata kwa kuwa mteja wetu, tunathamini mchango wako! Kiasi cha TSh 80,000 kimepokelewa kikamilifu - MARY'S BEAUTY EMPIRE. Karibu tena!\n\nTupe maoni yako: https://x/f/T", $m);
        $this->assertStringNotContainsString('Mafuta', $m);
        $this->assertStringNotContainsString('nyusi', $m);
        // goods only: no link
        $this->assertSame('Asante Lenata kwa kuwa mteja wetu, tunathamini mchango wako! Kiasi cha TSh 9,000 kimepokelewa kikamilifu - B. Karibu tena!', \App\Support\Salon\SalonFeedback::message('Lenata', 'B', '', 9000, [], ['Oil' => 5000, 'Gel' => 4000]));
    }
}

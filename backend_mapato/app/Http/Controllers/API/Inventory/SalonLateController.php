<?php

namespace App\Http\Controllers\API\Inventory;

use App\Models\User;
use App\Support\PaymentChannels;
use App\Support\Salon\AppointmentPlanner;
use App\Support\Salon\SalonAccess;
use App\Support\Salon\SalonFinance;
use App\Support\Salon\SalonLateShift;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use OpenApi\Attributes as OA;

/**
 * Late in/out: the money of the salon's Late in/out services (kept out of the business's books at the till, see SalonLateShift), per
 * staff member, and what is paid to them out of it. Never an expense of the business. The owner and managers see it; paying, taking a
 * payment back and cancelling a line take the settings right (the owner by default), as on Payroll.
 */
#[OA\Tag(name: 'Inventory / Salon', description: 'Late in/out: services kept apart from the business and paid to staff')]
class SalonLateController extends Controller
{
    private function today(): Carbon
    {
        return Carbon::now(AppointmentPlanner::TIMEZONE)->startOfDay();
    }

    /** Seeing Late in/out: the owner (payroll) and the accountant (the till's daily cash), the same as the menu; not the reports right. */
    private function requireManager(Request $request): void
    {
        $me = $request->user();
        abort_unless(SalonAccess::can($me, 'inv_salon_payroll') || SalonAccess::can($me, 'inv_view_cash'), 403, 'Ni mmiliki au mhasibu tu anayeweza kuona hii. / Only the owner or the accountant can see this.');
        abort_unless(SalonLateShift::active(), 503, 'Late in/out haipo bado kwenye seva hii. / Late in/out is not on this server yet.');
    }

    /** Paying staff, taking a payment back, cancelling a line: the business admin (settings) and the accountant, who keeps the till (the daily cash). */
    private function requirePayer(Request $request): void
    {
        $this->requireManager($request);
        $me = $request->user();
        abort_unless(SalonAccess::canConfigure($me) || SalonAccess::can($me, 'inv_view_cash'), 403, 'Ni mmiliki au mhasibu tu anayeweza kufanya hivi. / Only the owner or the accountant can do this.');
    }

    /** @return array{0: string, 1: string} the days asked for (this month by default) */
    private function period(Request $request): array
    {
        $data = $request->validate(['from' => 'nullable|date_format:Y-m-d', 'to' => 'nullable|date_format:Y-m-d|after_or_equal:from']);
        $today = $this->today();

        return [$data['from'] ?? $today->copy()->startOfMonth()->toDateString(), $data['to'] ?? $today->toDateString()];
    }

    /** The lines in the period (not cancelled), by the day in Tanzania they were rung up. */
    private function lines(string $from, string $to)
    {
        [$start, $end] = \App\Support\ClientTime::days($from, $to);

        return DB::table('inventory_late_entries')->whereNull('cancelled_at')->whereBetween('created_at', [$start, $end]);
    }

    /** What each staff member brought in (ever) less what they were paid (ever). */
    private function balances(): array
    {
        $in = DB::table('inventory_late_entries')->whereNull('cancelled_at')->whereNotNull('staff_id')->groupBy('staff_id')
            ->selectRaw('staff_id, SUM(amount) as t')->pluck('t', 'staff_id');
        $out = DB::table('inventory_late_payments')->groupBy('staff_id')->selectRaw('staff_id, SUM(amount) as t')->pluck('t', 'staff_id');
        $all = [];
        foreach ($in->keys()->merge($out->keys())->unique() as $id) {
            $all[(string) $id] = round((float) ($in[$id] ?? 0) - (float) ($out[$id] ?? 0), 2);
        }

        return $all;
    }

    /** The Late in/out account: everything the services ever brought in less everything ever paid out of it, to anyone. */
    private function pool(): float
    {
        return round((float) DB::table('inventory_late_entries')->whereNull('cancelled_at')->sum('amount') - (float) DB::table('inventory_late_payments')->sum('amount'), 2);
    }

    #[OA\Get(path: '/inventory/salon/late', summary: 'Late in/out: what the services brought in, per service and per staff member, what was paid and what is left', security: [['bearerAuth' => []]], tags: ['Inventory / Salon'], responses: [new OA\Response(response: 200, description: 'Success')])]
    public function index(Request $request): JsonResponse
    {
        $this->requireManager($request);
        [$from, $to] = $this->period($request);

        $byService = $this->lines($from, $to)->groupBy('product_id', 'product_name')
            ->selectRaw('product_id, product_name, COUNT(*) as times, SUM(quantity) as qty, SUM(amount) as amount')
            ->orderByDesc('amount')->get()
            ->map(fn ($r) => ['product_id' => (int) $r->product_id, 'name' => (string) $r->product_name, 'count' => (int) $r->qty, 'amount' => SalonFinance::money($r->amount)])
            ->values();
        $earned = $this->lines($from, $to)->whereNotNull('staff_id')->groupBy('staff_id')
            ->selectRaw('staff_id, COUNT(*) as n, SUM(amount) as t')->get()->keyBy('staff_id');
        $paid = DB::table('inventory_late_payments')->whereBetween('paid_on', [$from, $to])->groupBy('staff_id')
            ->selectRaw('staff_id, SUM(amount) as t')->pluck('t', 'staff_id');
        $balances = $this->balances();

        $staff = User::query()->whereIn('id', $request->user()->accountMemberIds())->orderBy('name')->get(['id', 'name', 'role', 'is_active'])
            ->map(function ($u) use ($earned, $paid, $balances) {
                $id = (string) $u->id;

                return [
                    'staff_id' => $id,
                    'name' => $u->name,
                    'role' => $u->role,
                    'active' => (bool) $u->is_active,
                    'services' => (int) ($earned[$id]->n ?? 0),
                    'earned' => SalonFinance::money($earned[$id]->t ?? 0),
                    'paid' => SalonFinance::money($paid[$id] ?? 0),
                    'balance' => SalonFinance::money($balances[$id] ?? 0),
                ];
            })
            // someone who left and has nothing here is not listed
            ->filter(fn ($r) => $r['active'] || $r['earned'] > 0 || $r['paid'] > 0 || $r['balance'] != 0)
            ->values();

        return response()->json(['data' => [
            'from' => $from,
            'to' => $to,
            'services' => $byService,
            'staff' => $staff,
            // every Late in/out line of the period: when it was received, from which client, for which service, done by whom
            'entries' => $this->lines($from, $to)->orderByDesc('created_at')->orderByDesc('id')->limit(500)->get()
                ->map(fn ($r) => [
                    'id' => (int) $r->id,
                    'at' => \App\Support\ClientTime::local($r->created_at),
                    'client' => $r->customer_name,
                    'service' => $r->product_name,
                    'quantity' => (int) $r->quantity,
                    'staff' => $r->staff_name,
                    'staff_id' => $r->staff_id === null ? null : (string) $r->staff_id,
                    'amount' => SalonFinance::money($r->amount),
                    'method' => $r->method,
                ])->values(),
            'totals' => [
                'collected' => SalonFinance::money($this->lines($from, $to)->sum('amount')),
                'count' => (int) $this->lines($from, $to)->sum('quantity'),
                'paid' => SalonFinance::money(DB::table('inventory_late_payments')->whereBetween('paid_on', [$from, $to])->sum('amount')),
                // the account: any staff member can be paid out of it, whoever brought the money in
                'balance' => SalonFinance::money($this->pool()),
            ],
            // the services marked Late in/out today, so the page can say which they are even before any was done
            'marked' => DB::table('inventory_products')->where('is_service', true)->where('late_in_out', true)->orderBy('name')
                ->get(['id', 'name', 'selling_price'])->map(fn ($p) => ['product_id' => (int) $p->id, 'name' => (string) $p->name, 'price' => SalonFinance::money($p->selling_price)])->values(),
        ]]);
    }

    #[OA\Get(path: '/inventory/salon/late/staff/{staffId}', summary: 'Late in/out: one staff member\'s services and payments', security: [['bearerAuth' => []]], tags: ['Inventory / Salon'], responses: [new OA\Response(response: 200, description: 'Success')])]
    public function staff(Request $request, string $staffId): JsonResponse
    {
        $this->requireManager($request);
        [$from, $to] = $this->period($request);
        $member = $this->memberOrFail($request, $staffId);

        $entries = $this->lines($from, $to)->where('staff_id', $member->id)->orderByDesc('created_at')->orderByDesc('id')->get()
            ->map(fn ($r) => [
                'id' => (int) $r->id,
                'number' => $r->number,
                'at' => \App\Support\ClientTime::local($r->created_at),
                'service' => $r->product_name,
                'quantity' => (int) $r->quantity,
                'amount' => SalonFinance::money($r->amount),
                'client' => $r->customer_name,
                'method' => $r->method,
            ])->values();
        $payments = DB::table('inventory_late_payments')->where('staff_id', $member->id)->whereBetween('paid_on', [$from, $to])
            ->orderByDesc('paid_on')->orderByDesc('id')->get()
            ->map(fn ($r) => [
                'id' => (int) $r->id,
                'paid_on' => Carbon::parse($r->paid_on)->toDateString(),
                'amount' => SalonFinance::money($r->amount),
                'method' => $r->method,
                'reference' => $r->reference,
                'note' => $r->note,
            ])->values();

        return response()->json(['data' => [
            'staff_id' => (string) $member->id,
            'name' => $member->name,
            'earned' => SalonFinance::money($entries->sum('amount')),
            'paid' => SalonFinance::money($payments->sum('amount')),
            'balance' => SalonFinance::money($this->balances()[(string) $member->id] ?? 0),
            // what the whole Late in/out account holds: the most this staff member can be paid now
            'pool' => SalonFinance::money($this->pool()),
            'entries' => $entries,
            'payments' => $payments,
        ]]);
    }

    #[OA\Post(path: '/inventory/salon/late/payments', summary: 'Late in/out: pay any staff member out of the Late in/out account (never a business expense)', security: [['bearerAuth' => []]], tags: ['Inventory / Salon'], responses: [new OA\Response(response: 201, description: 'Created')])]
    public function pay(Request $request): JsonResponse
    {
        $this->requirePayer($request);
        $data = $request->validate([
            'staff_id' => 'required|string|max:64',
            'amount' => 'required|numeric|min:1|max:100000000',
            'paid_on' => 'nullable|date_format:Y-m-d|before_or_equal:' . $this->today()->toDateString(),
            'method' => ['nullable', Rule::in(PaymentChannels::all())],
            'reference' => 'nullable|string|max:60',
            'note' => 'nullable|string|max:160',
        ]);
        $member = $this->memberOrFail($request, $data['staff_id']);
        $method = $data['method'] ?? 'cash';
        $reference = trim((string) ($data['reference'] ?? ''));
        if ($method !== 'cash' && $reference === '') {
            throw ValidationException::withMessages(['reference' => ['Weka namba ya muamala (reference) kwa malipo yasiyo taslimu. / Give the reference of a payment that is not cash.']]);
        }

        $id = DB::transaction(function () use ($data, $member, $method, $reference, $request) {
            // any staff member can be paid, whoever brought the money in, but never more than the whole Late in/out account holds
            // (checked under a lock, so two clicks cannot pay twice)
            DB::table('inventory_late_payments')->lockForUpdate()->get(['id']);
            $left = $this->pool();
            if ((float) $data['amount'] > $left + 0.01) {
                throw ValidationException::withMessages(['amount' => ['Kiasi kinazidi salio la akaunti ya Late in/out (TSh ' . number_format(max(0, $left)) . '). / The amount is more than the Late in/out account holds (TSh ' . number_format(max(0, $left)) . ').']]);
            }

            return DB::table('inventory_late_payments')->insertGetId([
                'staff_id' => (string) $member->id,
                'staff_name' => $member->name,
                'amount' => round((float) $data['amount'], 2),
                'paid_on' => $data['paid_on'] ?? $this->today()->toDateString(),
                'method' => $method,
                'reference' => $reference === '' ? null : $reference,
                'note' => trim((string) ($data['note'] ?? '')) ?: null,
                'created_by' => (string) $request->user()->id,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        });

        if ((string) $member->id !== (string) $request->user()->id) {
            app(\App\Services\Inventory\InventoryNotifier::class)->notifyUser(
                (string) $member->id,
                'salon_late_payment',
                'Malipo ya Late in/out / Late in/out payment',
                number_format((float) $data['amount']) . ' TSh',
                ['late_payment_id' => (int) $id],
            );
        }

        return response()->json(['message' => 'Paid', 'data' => ['id' => (int) $id]], 201);
    }

    #[OA\Delete(path: '/inventory/salon/late/payments/{id}', summary: 'Late in/out: take back a payment recorded by mistake', security: [['bearerAuth' => []]], tags: ['Inventory / Salon'], responses: [new OA\Response(response: 200, description: 'Success')])]
    public function destroyPayment(Request $request, int $id): JsonResponse
    {
        $this->requirePayer($request);
        abort_if(DB::table('inventory_late_payments')->where('id', $id)->doesntExist(), 404, 'Not found');
        DB::table('inventory_late_payments')->where('id', $id)->delete();

        return response()->json(['message' => 'Deleted']);
    }

    #[OA\Post(path: '/inventory/salon/late/entries/{id}/cancel', summary: 'Late in/out: cancel a line rung up by mistake', security: [['bearerAuth' => []]], tags: ['Inventory / Salon'], responses: [new OA\Response(response: 200, description: 'Success')])]
    public function cancel(Request $request, int $id): JsonResponse
    {
        $this->requirePayer($request);
        $data = $request->validate(['reason' => 'required|string|min:3|max:160']);
        $row = DB::table('inventory_late_entries')->where('id', $id)->first();
        abort_if($row === null, 404, 'Not found');
        abort_if($row->cancelled_at !== null, 422, 'Tayari imefutwa. / Already cancelled.');
        DB::table('inventory_late_entries')->where('id', $id)->update([
            'cancelled_at' => now(), 'cancelled_by' => (string) $request->user()->id, 'cancel_reason' => trim($data['reason']), 'updated_at' => now(),
        ]);

        return response()->json(['message' => 'Cancelled']);
    }

    /** Someone in this business (never a stranger's id). */
    private function memberOrFail(Request $request, string $staffId): User
    {
        $member = User::query()->whereIn('id', $request->user()->accountMemberIds())->where('id', $staffId)->first(['id', 'name']);
        if ($member === null) {
            throw ValidationException::withMessages(['staff_id' => ['That person is not in this business.']]);
        }

        return $member;
    }
}

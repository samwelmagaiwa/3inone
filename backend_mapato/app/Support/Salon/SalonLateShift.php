<?php

namespace App\Support\Salon;

use App\Support\Tenancy\TenantContext;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Late in/out. Some salon services (Nywele ya mkono, Kutinda nyusi, Kuchambua ...) are marked on their form as Late in/out: what they
 * bring in is not the business's. It is collected apart and paid to the staff who come in early or leave late.
 *
 * At the till those lines are taken out of the sale before anything is written: the sale holds only the rest (other services, goods), so
 * no sales figure, report, dashboard, profit or nightly SMS of the business counts them, and the money for them comes out of what the
 * client paid. The lines are written to inventory_late_entries, one per line, with who did it. A cart of nothing but Late in/out
 * services makes no sale at all. The client still gets the usual text.
 *
 * What is paid to the staff out of it is inventory_late_payments: never an expense of the business.
 */
final class SalonLateShift
{
    /** The range of prices a Late in/out service is taken at (TSh, both ends included): the small jobs, 1,000 up to 2,000. */
    public const MIN_PRICE = 1000;

    public const MAX_PRICE = 2000;

    public static function isLatePrice(float $price): bool
    {
        return $price >= self::MIN_PRICE - 0.01 && $price <= self::MAX_PRICE + 0.01;
    }

    public static function active(): bool
    {
        return Schema::hasTable('inventory_late_entries') && Schema::hasColumn('inventory_products', 'late_in_out');
    }

    /**
     * Take the Late in/out lines out of a salon sale being rung up, or null when it has none (the sale goes on untouched). The request is
     * left holding only the business's part: its lines, totals, payments and status. Refused (422) when the client did not pay at least
     * the Late in/out part, when such a line has no stylist, or when a discount, voucher or points cannot be put on what is left.
     *
     * @return array{lines: array<int, array<string, mixed>>, amount: float, method: string, only: bool}|null
     */
    public static function split(Request $request): ?array
    {
        if (TenantContext::service() !== 'salon' || !self::active()) {
            return null;
        }
        $items = array_values((array) $request->input('items', []));
        $ids = array_values(array_unique(array_map(fn ($i) => (int) ($i['product_id'] ?? 0), $items)));
        $marked = DB::table('inventory_products')->whereIn('id', $ids)->where('is_service', true)->where('late_in_out', true)
            ->get(['id', 'name', 'selling_price'])->keyBy('id');
        if ($marked->isEmpty()) {
            return null;
        }

        $late = [];
        $rest = [];
        $amount = 0.0;
        foreach ($items as $item) {
            $product = $marked[(int) ($item['product_id'] ?? 0)] ?? null;
            if ($product === null) {
                $rest[] = $item;

                continue;
            }
            $price = round(isset($item['unit_price']) ? (float) $item['unit_price'] : (float) $product->selling_price, 2);
            // Only the small jobs priced from 1,000 to 2,000 are Late in/out. The same service at any other price (a bigger job under the same
            // name) is an ordinary service of the business: it stays in the sale, with its stylist, commission and reports as always.
            if (!self::isLatePrice($price)) {
                $rest[] = $item;

                continue;
            }
            if (empty($item['staff_id'])) {
                self::refuse('Chagua mhudumu aliyefanya kila huduma ya Late in/out. / Choose the staff member who did every Late in/out service.');
            }
            $qty = max(1, (int) ($item['quantity'] ?? 1));
            $line = round($price * $qty, 2);
            $amount += $line;
            $late[] = [
                'product_id' => (int) $product->id,
                'product_name' => (string) $product->name,
                'staff_id' => (string) $item['staff_id'],
                'quantity' => $qty,
                'unit_price' => $price,
                'amount' => $line,
                // the goods this visit used up for it (null: the service's usual goods)
                'materials' => isset($item['materials']) && is_array($item['materials']) ? $item['materials'] : null,
            ];
        }
        if ($late === []) {
            return null; // every marked line was priced outside the Late in/out prices: the sale goes on untouched
        }
        $amount = round($amount, 2);
        $only = $rest === [];

        $discount = (float) $request->input('discount', 0);
        if ($only && ($discount > 0 || $request->filled('voucher_code') || (int) $request->input('redeem_points', 0) > 0)) {
            self::refuse('Huduma za Late in/out haziwekewi punguzo, kuponi wala pointi. / Late in/out services take no discount, voucher or points.');
        }
        $restSubtotal = round((float) $request->input('subtotal', 0) - $amount, 2);
        if (!$only && $discount > 0 && $discount > $restSubtotal + 0.01) {
            self::refuse('Punguzo haliwezi kuzidi huduma na bidhaa nyingine za mauzo haya (Late in/out haipunguzwi). / The discount cannot be more than the other services and goods of this sale (Late in/out is never discounted).');
        }

        // The Late in/out part is paid now, out of what the client paid: cash first, then the other ways in the order given.
        $paid = round((float) $request->input('paid_total', 0), 2);
        if ($paid + 0.01 < $amount) {
            self::refuse('Huduma za Late in/out zinalipwa papo hapo: kiasi kilicholipwa ni kidogo kuliko TSh ' . number_format($amount) . '. / Late in/out services are paid at once: less than TSh ' . number_format($amount) . ' was paid.');
        }
        $payments = array_values((array) $request->input('payments', []));
        $method = 'cash';
        if ($payments !== []) {
            $order = array_keys($payments);
            usort($order, fn ($a, $b) => (($payments[$a]['method'] ?? '') === 'cash' ? 0 : 1) <=> (($payments[$b]['method'] ?? '') === 'cash' ? 0 : 1) ?: $a <=> $b);
            $left = $amount;
            $first = true;
            foreach ($order as $k) {
                if ($left <= 0) {
                    break;
                }
                $take = min($left, (float) ($payments[$k]['amount'] ?? 0));
                if ($take <= 0) {
                    continue;
                }
                if ($first) {
                    $method = (string) ($payments[$k]['method'] ?? 'cash');
                    $first = false;
                }
                $payments[$k]['amount'] = round((float) $payments[$k]['amount'] - $take, 2);
                $left = round($left - $take, 2);
            }
            $payments = array_values(array_filter($payments, fn ($p) => (float) ($p['amount'] ?? 0) >= 0.01));
        }

        if (!$only) {
            $total = max(0.0, round((float) $request->input('total', 0) - $amount, 2));
            $restPaid = max(0.0, round($paid - $amount, 2));
            $status = $restPaid + 0.01 >= $total ? 'paid' : ($restPaid <= 0 ? 'debt' : 'partial');
            $request->merge([
                'items' => $rest,
                'subtotal' => max(0.0, $restSubtotal),
                'total' => $total,
                'paid_total' => min($restPaid, $total),
                'payment_status' => $status,
                'payments' => $payments,
            ]);
        }

        return ['lines' => $late, 'amount' => $amount, 'method' => $method, 'only' => $only];
    }

    /**
     * Write the Late in/out lines of one visit, against its sale when the client also had something else. Returns the visit's reference.
     *
     * @param  array{lines: array<int, array<string, mixed>>, amount: float, method: string, only: bool}  $plan
     */
    public static function record(array $plan, ?int $saleId, Request $request): string
    {
        $user = $request->user();
        $names = \App\Models\User::query()->whereIn('id', array_column($plan['lines'], 'staff_id'))->pluck('name', 'id');
        $customerId = $request->integer('customer_id', 0) ?: null;
        $customer = $customerId === null ? null : DB::table('inventory_customers')->where('id', $customerId)->first(['name', 'phone']);
        $branch = Schema::hasColumn('inventory_sales', 'branch_id') ? SalonBranch::forNew($request) : null;
        $number = null;
        foreach ($plan['lines'] as $line) {
            $id = DB::table('inventory_late_entries')->insertGetId([
                'branch_id' => $branch,
                'sale_id' => $saleId,
                'number' => $number ?? 'PENDING',
                'product_id' => $line['product_id'],
                'product_name' => $line['product_name'],
                'staff_id' => $line['staff_id'],
                'staff_name' => $names[$line['staff_id']] ?? null,
                'quantity' => $line['quantity'],
                'unit_price' => $line['unit_price'],
                'amount' => $line['amount'],
                'customer_id' => $customerId,
                'customer_name' => $customer->name ?? (trim((string) $request->input('customer_name_override', '')) ?: null),
                'customer_phone' => $customer->phone ?? (trim((string) $request->input('customer_phone', '')) ?: null),
                'method' => $plan['method'],
                'created_by' => $user?->id,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            if ($number === null) {
                $number = 'L-' . now()->format('Ymd') . '-' . str_pad((string) $id, 4, '0', STR_PAD_LEFT);
                DB::table('inventory_late_entries')->where('id', $id)->update(['number' => $number]);
            }
            // Goods the service used up still leave the shelf, and with a sale they are the business's goods, as always.
            SalonMaterials::consume(app(\App\Services\Inventory\StockLedger::class), (int) ($saleId ?? 0), 0, (int) $line['product_id'], (int) $line['quantity'], (string) $number, $user?->id, $line['materials'] ?? null);
        }

        return (string) $number;
    }

    /** The visit was nothing but Late in/out services: no sale; the till is answered as for a sale, with what was written. */
    public static function answerAlone(array $plan, Request $request): \Illuminate\Http\JsonResponse
    {
        $number = DB::transaction(fn () => self::record($plan, null, $request));

        if ($request->integer('customer_id', 0) > 0) {
            \App\Jobs\SendBusinessTextJob::later(\App\Jobs\SendBusinessTextJob::SALON_FEEDBACK_LATE, [$number]);
        }

        return response()->json([
            'message' => 'Late in/out recorded',
            'data' => [
                'id' => 0,
                'number' => $number,
                'late_only' => true,
                'customer_id' => $request->integer('customer_id', 0) ?: null,
                'payment_status' => 'paid',
                'subtotal' => $plan['amount'],
                'tax' => 0,
                'total' => $plan['amount'],
                'paid_total' => $plan['amount'],
                'items' => array_map(fn ($l) => [
                    'product_id' => $l['product_id'], 'product_name' => $l['product_name'], 'quantity' => $l['quantity'],
                    'unit_price' => $l['unit_price'], 'total' => $l['amount'], 'is_service' => true, 'staff_id' => $l['staff_id'], 'late_in_out' => true,
                ], $plan['lines']),
            ],
        ], 201);
    }

    /** What a visit's Late in/out lines add to the client's text: the amount and the services (nothing when none or cancelled). */
    public static function forSale(int $saleId): array
    {
        if (!self::active()) {
            return [0.0, []];
        }
        $rows = DB::table('inventory_late_entries')->where('sale_id', $saleId)->whereNull('cancelled_at')->get(['amount', 'product_name']);

        return [(float) $rows->sum('amount'), $rows->pluck('product_name')->filter()->unique()->values()->all()];
    }

    private static function refuse(string $message): never
    {
        throw new HttpResponseException(response()->json(['message' => $message, 'code' => 'late_in_out'], 422));
    }
}

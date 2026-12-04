<?php

namespace App\Support\Inventory;

use App\Support\ClientTime;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;

/**
 * The number of a sale, counted per business and starting again every day (the day of Tanzania, which turns at midnight, not at midnight UTC):
 *   a salon:        01, 02, 03 ...          the last number of the day is how many clients the day had
 *   anything else:  S-20261205-01, -02 ...  (the date stays in it)
 *
 * A salon's number is only the day's count, so the same "01" comes back every day: the number is no longer a key. The sale's id is, and
 * the number only has a plain index (owner + service + number). Two tills closing a sale in the same second may now and then share a
 * number; no money or stock hangs on it.
 */
final class SaleNumber
{
    /** The prefix of today's numbers: "" for a salon, "S-20261205-" for the rest. */
    public static function prefix(): string
    {
        return TenantContext::service() === 'salon' ? '' : 'S-' . now(ClientTime::LOCAL)->format('Ymd') . '-';
    }

    /** The next number of today, for the business the query is scoped to. */
    public static function next(): string
    {
        $prefix = self::prefix();
        $query = DB::table('inventory_sales');
        if ($prefix === '') {
            [$from, $to] = ClientTime::days(now(ClientTime::LOCAL)->toDateString(), now(ClientTime::LOCAL)->toDateString());
            $query->where('created_at', '>=', $from)->where('created_at', '<=', $to);
        } else {
            $query->where('number', 'like', $prefix . '%');
        }
        $highest = 0;
        foreach ($query->pluck('number') as $number) {
            $tail = substr((string) $number, strlen($prefix));
            if ($tail !== '' && ctype_digit($tail) && strlen($tail) <= 6) {
                $highest = max($highest, (int) $tail);
            }
        }

        return $prefix . str_pad((string) ($highest + 1), 2, '0', STR_PAD_LEFT);
    }

    /** Give the sale its number. */
    public static function assign(int $saleId): string
    {
        $number = self::next();
        DB::table('inventory_sales')->where('id', $saleId)->update(['number' => $number]);

        return $number;
    }
}

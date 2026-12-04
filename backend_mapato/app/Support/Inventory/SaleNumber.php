<?php

namespace App\Support\Inventory;

use App\Support\ClientTime;
use Illuminate\Support\Facades\DB;

/**
 * The number of a sale: S-20261205-01, -02, -03 ... It starts again at 01 every day (the day of Tanzania, which turns at midnight, not at
 * midnight UTC), and counts the signed-in business's own sales only, so "how many clients did we have today" is the last number of the day.
 *
 * The number is unique per business (index owner_id + number). Two tills closing a sale in the same second can ask for the same next number;
 * the caller retries with a fresh one when the database refuses the duplicate.
 */
final class SaleNumber
{
    /** The prefix of today's numbers: "S-20261205-". */
    public static function prefix(): string
    {
        return 'S-' . now(ClientTime::LOCAL)->format('Ymd') . '-';
    }

    /** The next free number of today, for the business the query is scoped to. */
    public static function next(): string
    {
        $prefix = self::prefix();
        $highest = 0;
        foreach (DB::table('inventory_sales')->where('number', 'like', $prefix . '%')->pluck('number') as $number) {
            $tail = substr((string) $number, strlen($prefix));
            if ($tail !== '' && ctype_digit($tail)) {
                $highest = max($highest, (int) $tail);
            }
        }

        return $prefix . str_pad((string) ($highest + 1), 2, '0', STR_PAD_LEFT);
    }

    /** Give the sale its number, trying again with the next one when another till took it first. */
    public static function assign(int $saleId): string
    {
        for ($try = 1; ; $try++) {
            $number = self::next();
            try {
                DB::table('inventory_sales')->where('id', $saleId)->update(['number' => $number]);

                return $number;
            } catch (\Illuminate\Database\QueryException $e) {
                if ($try >= 6) {
                    throw $e;
                }
            }
        }
    }
}

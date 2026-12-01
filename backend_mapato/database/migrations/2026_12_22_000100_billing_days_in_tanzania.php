<?php

use App\Models\Business;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Plan end dates used to be the end of the day in UTC (a plan "until 30 Dec" was stored as 30 Dec 23:59:59 UTC, which is 31 Dec 02:59 in
 * Tanzania, so the phone showed 31 Dec while "days left" counted to 30 Dec). They are now the end of the day in Tanzania. This moves every
 * end that was set the old way to the end of the SAME day in Tanzania, and every period start at UTC midnight to midnight in Tanzania, so
 * nobody's chosen day changes. Values set any other way (a demo's "now + 1 year") are left as they are. Running it again changes nothing.
 */
return new class extends Migration {
    public function up(): void
    {
        $tz = Business::billingTimezone();
        $end = fn (string $v): ?string => str_ends_with($v, ' 23:59:59')
            ? Business::endOfBillingDay(substr($v, 0, 10))->format('Y-m-d H:i:s')
            : null;
        $start = fn (string $v): ?string => str_ends_with($v, ' 00:00:00')
            ? Carbon::parse(substr($v, 0, 10), $tz)->startOfDay()->utc()->format('Y-m-d H:i:s')
            : null;

        if (Schema::hasTable('businesses') && Schema::hasColumn('businesses', 'valid_until')) {
            foreach (DB::table('businesses')->whereNotNull('valid_until')->get(['id', 'valid_until']) as $row) {
                $to = $end((string) $row->valid_until);
                if ($to !== null) {
                    DB::table('businesses')->where('id', $row->id)->update(['valid_until' => $to]);
                }
            }
        }

        if (Schema::hasTable('business_payments')) {
            foreach (DB::table('business_payments')->get(['id', 'period_start', 'period_end']) as $row) {
                $change = [];
                if ($row->period_end !== null && ($to = $end((string) $row->period_end)) !== null) {
                    $change['period_end'] = $to;
                }
                if ($row->period_start !== null && ($from = $start((string) $row->period_start)) !== null) {
                    $change['period_start'] = $from;
                }
                if ($change !== []) {
                    DB::table('business_payments')->where('id', $row->id)->update($change);
                }
            }
        }
    }

    public function down(): void
    {
        // The days are the same either way; nothing to undo.
    }
};

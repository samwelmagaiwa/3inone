<?php

use Carbon\Carbon;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * When a business's SMS counter was last started at 0 (a new bundle was paid), so the counter and every figure (today, this week, this
 * month, all) count from that moment: a fresh start. The day-by-day record is never changed; what the start day already held before the
 * start is kept aside (sms_counter_baseline_*) and taken off. A business whose counter was already started again takes that moment from
 * the audit log (the super admin's "started its counter at 0"), and what that day held before it from the texts of the last days.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasColumn('businesses', 'sms_counter_started_at')) {
            Schema::table('businesses', function (Blueprint $table) {
                $table->timestamp('sms_counter_started_at')->nullable();
            });
        }
        if (!Schema::hasColumn('businesses', 'sms_counter_baseline_messages')) {
            Schema::table('businesses', function (Blueprint $table) {
                $table->unsignedInteger('sms_counter_baseline_messages')->default(0);
                $table->unsignedInteger('sms_counter_baseline_parts')->default(0);
            });
        }

        if (!Schema::hasTable('inventory_audit_log')) {
            return;
        }
        $resets = DB::table('inventory_audit_log')->where('action', 'sms_limit_changed')->where('summary', 'like', '%started its counter at 0%')
            ->orderBy('created_at')->get(['summary', 'created_at']);
        foreach (DB::table('businesses')->get(['id', 'name']) as $business) {
            $last = null;
            foreach ($resets as $row) {
                if (str_contains((string) $row->summary, 'SMS limit of "' . $business->name . '" to')) {
                    $last = $row->created_at;
                }
            }
            if ($last !== null) {
                // what that day (Dar es Salaam) held before the start: the texts are kept 3 days, so it can be counted from them
                $dayStart = Carbon::parse($last)->setTimezone('Africa/Dar_es_Salaam')->startOfDay()->setTimezone(config('app.timezone', 'UTC'));
                $before = DB::table('sms_logs')->where('business_id', $business->id)->where('sent_at', '>=', $dayStart)->where('sent_at', '<', $last)
                    ->selectRaw('COUNT(*) as messages, COALESCE(SUM(parts), 0) as parts')->first();
                DB::table('businesses')->where('id', $business->id)->update([
                    'sms_counter_started_at' => $last,
                    'sms_counter_baseline_messages' => (int) ($before->messages ?? 0),
                    'sms_counter_baseline_parts' => (int) ($before->parts ?? 0),
                ]);
            }
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('businesses', 'sms_counter_started_at')) {
            Schema::table('businesses', function (Blueprint $table) {
                $table->dropColumn(['sms_counter_started_at', 'sms_counter_baseline_messages', 'sms_counter_baseline_parts']);
            });
        }
    }
};

<?php

namespace App\Console\Commands;

use App\Support\SmsQuota;
use Illuminate\Console\Command;

/**
 * Every night at midnight in Tanzania: delete the logged texts of the day before, so the list starts again. The counters
 * (businesses.sms_used and sms_daily_counts) are never touched, so "200/5000" and "this week" stay right.
 */
class PruneSmsLog extends Command
{
    protected $signature = 'sms:prune-log';

    protected $description = 'Delete the logged business texts of the days before today (counters are kept)';

    public function handle(): int
    {
        $this->info(SmsQuota::prune() . ' logged text(s) from before today deleted');

        return self::SUCCESS;
    }
}

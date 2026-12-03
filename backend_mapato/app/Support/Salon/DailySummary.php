<?php

namespace App\Support\Salon;

use Illuminate\Support\Facades\DB;

/**
 * The text the owner gets at the end of the day: what came in, what went out, what is left, how many clients. Off until
 * the owner switches it off.
 */
final class DailySummary
{
    private const KEY = 'salon_daily_summary';

    public static function isOn(): bool
    {
        // On from the start: only an owner who switched it off (a stored 0) goes without.
        return DB::table('inventory_settings')->where('key', self::KEY)->value('value') !== '0';
    }

    public static function save(bool $on): void
    {
        DB::table('inventory_settings')->updateOrInsert(['key' => self::KEY], ['value' => $on ? '1' : '0', 'updated_at' => now()]);
    }

    /**
     * "Leo GLOW: huduma mapato TSh 150,000, matumizi TSh 30,000; bidhaa mapato TSh 35,000, matumizi TSh 12,000. Jumla: mapato
     * TSh 185,000, matumizi TSh 42,000, faida TSh 143,000, wateja 9. Tofauti ya faida na jana: +TSh 12,000."
     * Personal spending is never taken off the profit; when there was some, the text says so. Without $split (the services' and
     * the goods' own figures) the text is the short one, as before.
     *
     * @param array<string, mixed> $s the day's {@see SalonFinance::summary()} (spending and profit already without personal spending)
     * @param array{services: array{0: float, 1: float}, goods: array{0: float, 1: float}}|null $split [sales, expenses] of each kind
     */
    public static function message(string $business, array $s, ?float $yesterdayProfit = null, float $personal = 0.0, ?array $split = null): string
    {
        $tsh = fn ($v) => number_format((float) $v, 0, '.', ',');
        $business = trim((string) preg_replace('/\s+/u', ' ', $business)) ?: 'saluni yako';
        $profit = (float) $s['net_profit'];
        $word = $profit >= 0 ? 'faida' : 'hasara';
        $diff = '';
        if ($yesterdayProfit !== null) {
            $d = $profit - $yesterdayProfit;
            $diff = ' Tofauti ya faida na jana: ' . ($d < 0 ? '-' : '+') . 'TSh ' . $tsh(abs($d)) . '.';
        }
        $own = $personal > 0 ? " Matumizi binafsi TSh {$tsh($personal)} hayahesabiwi kwenye faida." : '';

        if ($split !== null) {
            [$sIn, $sOut] = $split['services'];
            [$gIn, $gOut] = $split['goods'];

            return "Leo {$business}: huduma mapato TSh {$tsh($sIn)}, matumizi TSh {$tsh($sOut)}; bidhaa mapato TSh {$tsh($gIn)}, matumizi TSh {$tsh($gOut)}."
                . " Jumla: mapato TSh {$tsh($s['revenue'])}, matumizi TSh {$tsh($s['expenses'])}, {$word} TSh {$tsh(abs($profit))}, wateja {$s['clients']}.{$diff}{$own}";
        }

        return "Leo {$business}: mapato TSh {$tsh($s['revenue'])}, matumizi TSh {$tsh($s['expenses'])}, {$word} TSh {$tsh(abs($profit))}, wateja {$s['clients']}.{$diff}{$own}";
    }
}

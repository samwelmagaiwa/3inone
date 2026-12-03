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

    /** How each way of paying is named in the text; anything else keeps its own name. */
    private const WAYS = [
        'bank_transfer' => 'Benki', 'bank' => 'Benki', 'mobile_money' => 'Pesa ya simu', 'mpesa' => 'M-Pesa', 'mixx' => 'Mixx by Yas',
        'airtel_money' => 'Airtel Money', 'halopesa' => 'HaloPesa', 'card' => 'Kadi', 'cheque' => 'Hundi',
    ];

    /**
     * The owner's evening text. With $split (the services' and the goods' own figures) it is a short report, one line a figure:
     *
     *   GLOW - Ripoti ya 03/12/2026
     *   HUDUMA
     *   Mauzo: TSh 150,000
     *   Matumizi: TSh 30,000
     *   Taslimu TSh 100,000 - matumizi ya taslimu TSh 20,000 = mkononi TSh 80,000
     *   M-Pesa: TSh 50,000
     *   NMB Bank: yote TSh 150,000 - matumizi TSh 30,000 = TSh 120,000
     *   BIDHAA ...
     *   NBC Bank: yote TSh 35,000 - matumizi TSh 0 = TSh 35,000
     *   ...
     *   JUMLA
     *   Mauzo: TSh 185,000 ... Faida ... Wateja: 9
     *   Tofauti ya faida na jana: +TSh 12,000
     *
     * Without $split it is the old one-line text. Personal spending is never taken off the profit; when there was some, the text says so.
     *
     * @param array<string, mixed> $s the day's {@see SalonFinance::summary()} (spending and profit already without personal spending)
     * @param array{services: array<string, mixed>, goods: array<string, mixed>}|null $split each kind's sales, expenses, cash_received,
     *        cash_expenses, cash_in_hand and received ([{method, amount}], from {@see SalonKindDetails::build()})
     */
    public static function message(string $business, array $s, ?float $yesterdayProfit = null, float $personal = 0.0, ?array $split = null, ?string $day = null): string
    {
        $tsh = fn ($v) => number_format((float) $v, 0, '.', ',');
        $money = fn ($v) => ((float) $v < 0 ? '-' : '') . 'TSh ' . $tsh(abs((float) $v));
        $business = trim((string) preg_replace('/\s+/u', ' ', $business)) ?: 'saluni yako';
        $profit = (float) $s['net_profit'];
        $word = $profit >= 0 ? 'faida' : 'hasara';
        $change = null;
        if ($yesterdayProfit !== null) {
            $d = $profit - $yesterdayProfit;
            $change = ($d < 0 ? '-' : '+') . 'TSh ' . $tsh(abs($d));
        }

        if ($split === null) {
            $diff = $change === null ? '' : " Tofauti ya faida na jana: {$change}.";
            $own = $personal > 0 ? " Matumizi binafsi TSh {$tsh($personal)} hayahesabiwi kwenye faida." : '';

            return "Leo {$business}: mapato TSh {$tsh($s['revenue'])}, matumizi TSh {$tsh($s['expenses'])}, {$word} TSh {$tsh(abs($profit))}, wateja {$s['clients']}.{$diff}{$own}";
        }

        $when = $day !== null ? \Carbon\Carbon::parse($day)->format('d/m/Y') : 'leo';
        $lines = ["{$business} - Ripoti ya {$when}"];
        foreach (['services' => 'HUDUMA', 'goods' => 'BIDHAA'] as $kind => $title) {
            $k = $split[$kind];
            $lines[] = '';
            $lines[] = $title;
            $lines[] = 'Mauzo: ' . $money($k['sales']);
            $lines[] = 'Matumizi: ' . $money($k['expenses']);
            $lines[] = 'Taslimu ' . $money($k['cash_received']) . ' - matumizi ya taslimu ' . $money($k['cash_expenses']) . ' = mkononi ' . $money($k['cash_in_hand']);
            foreach ($k['received'] ?? [] as $r) {
                $way = (string) ($r['method'] ?? '');
                if ($way === 'cash' || (float) ($r['amount'] ?? 0) == 0.0) {
                    continue;
                }
                $lines[] = (self::WAYS[$way] ?? ucfirst(str_replace('_', ' ', $way))) . ': ' . $money($r['amount']);
            }
            // what goes to the bank (the services' to NMB, the goods' to NBC): all that was paid, any way (lipa namba, cash, bank),
            // less all the expenses; the same as the bank card on the "All service / goods details" pages
            if (array_key_exists('bank', $k)) {
                $lines[] = ($kind === 'services' ? 'NMB Bank' : 'NBC Bank') . ': yote ' . $money($k['received_total'] ?? 0) . ' - matumizi ' . $money($k['expenses']) . ' = ' . $money($k['bank']);
            }
        }
        $lines[] = '';
        $lines[] = 'JUMLA';
        $lines[] = 'Mauzo: ' . $money($s['revenue']);
        $lines[] = 'Matumizi: ' . $money($s['expenses']);
        $lines[] = ucfirst($word) . ': ' . $money(abs($profit));
        $lines[] = 'Wateja: ' . $s['clients'];
        if ($change !== null) {
            $lines[] = "Tofauti ya faida na jana: {$change}";
        }
        if ($personal > 0) {
            $lines[] = "Matumizi binafsi {$money($personal)} hayahesabiwi kwenye faida.";
        }

        return implode("\n", $lines);
    }
}

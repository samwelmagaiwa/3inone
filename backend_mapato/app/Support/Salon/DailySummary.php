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
        'bank_transfer' => 'Bank', 'bank' => 'Bank', 'mobile_money' => 'Mobile money', 'mpesa' => 'M-Pesa', 'mixx' => 'Mixx',
        'airtel_money' => 'Airtel', 'halopesa' => 'HaloPesa', 'card' => 'Card', 'cheque' => 'Cheque',
    ];

    /**
     * The owner's evening text, in short English (one SMS part is 160 letters, so every word counts; only plain GSM letters, no dashes
     * or symbols that would turn the text into the 70-letter kind). With $split (the services' and the goods' own figures, the same as
     * the cards of the "All service details" / "All goods details" pages):
     *
     *   GLOW
     *   Daily Report - 03/12/2026
     *
     *   SERVICES
     *   Sales: TSh 150,000 | Expenses: 30,000
     *   Cash: 80,000 | M-Pesa: 50,000
     *   NMB Bank: 120,000
     *
     *   PRODUCTS
     *   ...
     *   NBC Bank: 35,000
     *
     *   TOTAL
     *   Sales: TSh 185,000
     *   Expenses: TSh 30,000
     *   Profit: TSh 120,000
     *   Customers: 9
     *   vs yesterday: +TSh 12,000
     *
     * "Cash" is the cash in hand (cash received less cash expenses); each other way is what came in by it. The bank line is what goes to
     * the bank: all that was paid by any way less all the expenses (services to NMB, goods to NBC), as on the bank cards. Without $split it
     * is one short line. Personal spending is never taken off the profit; when there was some, the text says so.
     *
     * @param array<string, mixed> $s the day's {@see SalonFinance::summary()} (spending and profit already without personal spending)
     * @param array{services: array<string, mixed>, goods: array<string, mixed>}|null $split each kind's sales, expenses, cash_in_hand,
     *        bank and received ([{method, amount}], from {@see SalonKindDetails::build()})
     */
    public static function message(string $business, array $s, ?float $yesterdayProfit = null, float $personal = 0.0, ?array $split = null, ?string $day = null): string
    {
        $n = fn ($v) => ((float) $v < 0 ? '-' : '') . number_format(abs((float) $v), 0, '.', ',');
        $money = fn ($v) => ((float) $v < 0 ? '-' : '') . 'TSh ' . number_format(abs((float) $v), 0, '.', ',');
        $business = trim((string) preg_replace('/\s+/u', ' ', $business)) ?: 'Your salon';
        $profit = (float) $s['net_profit'];
        $word = $profit >= 0 ? 'Profit' : 'Loss';
        $change = null;
        if ($yesterdayProfit !== null) {
            $d = $profit - $yesterdayProfit;
            $change = ($d < 0 ? '-' : '+') . 'TSh ' . number_format(abs($d), 0, '.', ',');
        }
        $own = $personal > 0 ? "Personal spending {$money($personal)} not counted." : null;

        if ($split === null) {
            return trim("{$business} today: Sales {$money($s['revenue'])}, Expenses {$money($s['expenses'])}, {$word} {$money(abs($profit))}, Customers {$s['clients']}."
                . ($change === null ? '' : " vs yesterday: {$change}.") . ($own === null ? '' : " {$own}"));
        }

        $when = \Carbon\Carbon::parse($day ?? now()->toDateString())->format('d/m/Y');
        $lines = [$business, "Daily Report - {$when}"];
        foreach (['services' => ['SERVICES', 'NMB Bank'], 'goods' => ['PRODUCTS', 'NBC Bank']] as $kind => [$title, $bank]) {
            $k = $split[$kind];
            $ways = ['Cash: ' . $n($k['cash_in_hand'] ?? 0)];
            foreach ($k['received'] ?? [] as $r) {
                $way = (string) ($r['method'] ?? '');
                if ($way === 'cash' || (float) ($r['amount'] ?? 0) == 0.0) {
                    continue;
                }
                $ways[] = (self::WAYS[$way] ?? ucfirst(str_replace('_', ' ', $way))) . ': ' . $n($r['amount']);
            }
            $lines[] = '';
            $lines[] = $title;
            $lines[] = 'Sales: ' . $money($k['sales']) . ' | Expenses: ' . $n($k['expenses']);
            $lines[] = implode(' | ', $ways);
            if (array_key_exists('bank', $k)) {
                $lines[] = "{$bank}: " . $n($k['bank']);
            }
        }
        $lines[] = '';
        $lines[] = 'TOTAL';
        $lines[] = 'Sales: ' . $money($s['revenue']);
        $lines[] = 'Expenses: ' . $money($s['expenses']);
        $lines[] = "{$word}: " . $money(abs($profit));
        $lines[] = 'Customers: ' . $s['clients'];
        if ($change !== null) {
            $lines[] = "vs yesterday: {$change}";
        }
        if ($own !== null) {
            $lines[] = $own;
        }

        return implode("\n", $lines);
    }
}

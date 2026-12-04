<?php

namespace App\Support\Groups;

use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

/**
 * The group's years. The books are closed one year at a time, in order: closing a year keeps what it ended with (the group's money in and
 * out by kind, the cash it held, and each member's balances and debts) and from then on nothing can be recorded, raised or brought forward
 * on a day inside it. The next year is simply the open one: debts not paid (contributions, loans) are not touched and carry on into it.
 * Only the latest closed year can be opened again, by the business owner, with the reason (kept).
 */
final class GroupYears
{
    public const CLOSED = 'closed';
    public const OPEN = 'open';

    /** The last year whose books are closed (every year before it is closed too), or null. */
    public static function closedThrough(): ?int
    {
        $y = DB::table('group_years')->where('status', self::CLOSED)->max('year');

        return $y === null ? null : (int) $y;
    }

    /** Is [day] (Y-m-d, or Y-m) inside a closed year? */
    public static function isClosed(?string $day): bool
    {
        $closed = self::closedThrough();

        return $closed !== null && (int) substr((string) ($day ?? now()->toDateString()), 0, 4) <= $closed;
    }

    /** Refuse (year_closed) anything dated inside a closed year. */
    public static function guard(?string $day): void
    {
        if (self::isClosed($day)) {
            throw new InvalidArgumentException('year_closed');
        }
    }

    /** The first year the group has anything in (its first payment, or the year it started using the app). */
    public static function firstYear(): int
    {
        $first = DB::table('group_transactions')->min('paid_on');
        $joined = DB::table('group_members')->whereNotNull('joined_on')->min('joined_on');
        $years = array_filter([$first, $joined], fn ($v) => $v !== null);

        return $years === [] ? (int) now()->format('Y') : (int) substr((string) min($years), 0, 4);
    }

    /**
     * Every year from the first to this one, newest first: closed or open, its kept summary when closed, and whether it can be closed now.
     *
     * @return array<int, array<string, mixed>>
     */
    public static function list(): array
    {
        $rows = DB::table('group_years')->get()->keyBy(fn ($r) => (int) $r->year);
        $closed = self::closedThrough();
        $now = (int) now()->format('Y');
        $out = [];
        for ($y = $now; $y >= min(self::firstYear(), $closed ?? $now); $y--) {
            $r = $rows->get($y);
            $isClosed = $closed !== null && $y <= $closed;
            $out[] = [
                'year' => $y,
                'status' => $isClosed ? self::CLOSED : self::OPEN,
                'closed_at' => $r !== null && $isClosed ? (string) $r->closed_at : null,
                'note' => $r?->note,
                'reopened_at' => $r?->reopened_at === null ? null : (string) $r->reopened_at,
                'reopen_reason' => $r?->reopen_reason,
                'summary' => $r !== null && $isClosed && $r->summary !== null ? json_decode((string) $r->summary, true) : null,
                'can_close' => self::whyNot($y) === null,
                'can_reopen' => $closed !== null && $y === $closed,
                'blocked_by' => $isClosed ? null : self::whyNot($y),
            ];
        }

        return $out;
    }

    /** Why [year] cannot be closed now, or null when it can. */
    public static function whyNot(int $year): ?string
    {
        $closed = self::closedThrough();
        $today = now();
        if ($closed !== null && $year <= $closed) {
            return 'already_closed';
        }
        if ($year > (int) $today->format('Y') || ($year === (int) $today->format('Y') && (int) $today->format('n') < 12)) {
            return 'year_not_ended';
        }
        if ($closed !== null && $year !== $closed + 1) {
            return 'close_earlier_first';
        }
        if (DB::table('group_transactions')->where('status', GroupLedger::PENDING)->where('paid_on', '<=', $year . '-12-31')->exists()) {
            return 'pending_in_year';
        }

        return null;
    }

    /**
     * What [year] ended with: the group's money in and out by kind, the cash at its start and end, and each member's balances at its end with
     * what they still owe (contributions due in it or before, and loans).
     *
     * @return array<string, mixed>
     */
    public static function summary(int $year): array
    {
        $start = $year . '-01-01';
        $end = $year . '-12-31';
        $verified = fn () => DB::table('group_transactions')->where('status', GroupLedger::VERIFIED);
        $cashAt = fn (string $op, string $day) => round((float) $verified()->whereNotIn('category', GroupLedger::NON_CASH)->where('brought_forward', false)
            ->where('paid_on', $op, $day)->selectRaw("COALESCE(SUM(CASE WHEN direction = 'in' THEN amount ELSE -amount END), 0) as t")->value('t'), 2);

        $flows = [];
        $in = $out = 0.0;
        foreach ($verified()->where('brought_forward', false)->whereBetween('paid_on', [$start, $end])
            ->selectRaw('category, direction, SUM(amount) as total')->groupBy('category', 'direction')->get() as $f) {
            $flows[] = ['category' => $f->category, 'direction' => $f->direction, 'amount' => round((float) $f->total, 2)];
            if (!in_array($f->category, GroupLedger::NOT_A_FLOW, true)) {
                $f->direction === 'in' ? $in += (float) $f->total : $out += (float) $f->total;
            }
        }

        $balances = [];
        foreach ($verified()->whereNotNull('member_id')->where('paid_on', '<=', $end)
            ->selectRaw("member_id, category, SUM(CASE WHEN direction = 'in' THEN amount ELSE -amount END) as total")->groupBy('member_id', 'category')->get() as $b) {
            $kind = $b->category === 'dividend' ? 'savings' : $b->category;
            $balances[(int) $b->member_id][$kind] = ($balances[(int) $b->member_id][$kind] ?? 0) + (float) $b->total;
        }
        $paidInYear = $verified()->whereNotNull('member_id')->where('category', 'contribution')->whereBetween('paid_on', [$start, $end])
            ->selectRaw("member_id, SUM(CASE WHEN direction = 'in' THEN amount ELSE -amount END) as total")->groupBy('member_id')->pluck('total', 'member_id');

        $members = [];
        $owingTotal = $loansTotal = 0.0;
        foreach (DB::table('group_members')->whereNotIn('status', ['rejected', 'submitted'])->orderBy('member_number')->orderBy('id')->get() as $m) {
            $debts = GroupStatement::debts((int) $m->id, $end);
            $b = $balances[(int) $m->id] ?? [];
            $owingTotal += $debts['contributions'];
            $loansTotal += $debts['loans'];
            $members[] = [
                'id' => (int) $m->id,
                'name' => $m->full_name,
                'number' => $m->member_number,
                'status' => $m->status,
                'savings' => round($b['savings'] ?? 0, 2),
                'shares' => round($b['shares'] ?? 0, 2),
                'joining_fee' => round($b['joining_fee'] ?? 0, 2),
                'contributions_paid' => round((float) ($paidInYear[$m->id] ?? 0), 2),
                'owing_contributions' => $debts['contributions'],
                'owing_loans' => $debts['loans'],
                'owing_total' => $debts['total'],
            ];
        }

        return [
            'year' => $year,
            'cash_start' => $cashAt('<', $start),
            'cash_end' => $cashAt('<=', $end),
            'money_in' => round($in, 2),
            'money_out' => round($out, 2),
            'flows' => $flows,
            'members' => $members,
            'members_count' => count($members),
            'savings_total' => round(array_sum(array_column($members, 'savings')), 2),
            'shares_total' => round(array_sum(array_column($members, 'shares')), 2),
            'owing_contributions' => round($owingTotal, 2),
            'owing_loans' => round($loansTotal, 2),
        ];
    }

    /** Close [year]: keep its summary, and from now nothing can be dated inside it. @return array<string, mixed> the summary kept */
    public static function close(int $year, string $by, ?string $note): array
    {
        $why = self::whyNot($year);
        if ($why !== null) {
            throw new InvalidArgumentException($why);
        }
        $summary = self::summary($year);
        $row = ['status' => self::CLOSED, 'summary' => json_encode($summary), 'note' => $note, 'closed_by' => $by, 'closed_at' => now(), 'updated_at' => now()];
        if (DB::table('group_years')->where('year', $year)->exists()) {
            DB::table('group_years')->where('year', $year)->update($row);
        } else {
            DB::table('group_years')->insert($row + ['year' => $year, 'created_at' => now()]);
        }

        return $summary;
    }

    /** Open the latest closed year again (the business owner, with the reason). */
    public static function reopen(int $year, string $by, string $reason): void
    {
        if (self::closedThrough() !== $year) {
            throw new InvalidArgumentException('only_latest');
        }
        DB::table('group_years')->where('year', $year)->update([
            'status' => self::OPEN, 'reopened_by' => $by, 'reopened_at' => now(), 'reopen_reason' => $reason, 'updated_at' => now(),
        ]);
    }
}

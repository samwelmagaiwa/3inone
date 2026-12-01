<?php

namespace App\Http\Controllers\API\Groups;

use App\Models\Business;
use App\Support\Groups\GroupAccess;
use App\Support\Groups\GroupLedger;
use App\Support\Groups\GroupLoans;
use App\Support\Groups\GroupReceipts;
use App\Support\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;

/**
 * Receipts. A member reads the receipt of their OWN verified payment, a leader who sees the group's finances reads any; the app turns it
 * into a document (with a QR code made from the verification link). Anyone holding the link or code may check that a receipt is genuine.
 */
class GroupReceiptController extends Controller
{
    private function groupName(string $ownerId): string
    {
        return Business::forOwnerId($ownerId)?->name ?? 'Group';
    }

    /** A verified payment's receipt: the payment, the group's name and the link the QR code carries. */
    public function show(Request $request, int $id): JsonResponse
    {
        $row = GroupLedger::listQuery()->where('t.id', $id)->first();
        $me = GroupAccess::member($request->user());
        $mine = $row !== null && $me !== null && $row->member_id !== null && (int) $row->member_id === (int) $me['id'];
        if ($row === null || $row->status !== GroupLedger::VERIFIED || $row->receipt_number === null || (!$mine && !GroupAccess::can($request->user(), 'view_finance'))) {
            return response()->json(['success' => false, 'code' => 'not_found', 'message' => 'Risiti haipo. / Receipt not found.'], 404);
        }

        return response()->json(['success' => true, 'data' => ['receipt' => [
            'transaction' => GroupLedger::payload($row),
            'group' => $this->groupName((string) $row->owner_id),
            'verify_url' => GroupReceipts::url($row),
            'reversed' => $row->reversed_by_id !== null,
            // So the receipt can be sent to the member: the one it is for, or whoever sees the group's finances (checked above).
            'member_phone' => $row->member_id === null ? null : DB::table('group_members')->where('id', $row->member_id)->value('phone'),
            // A loan repayment says where the loan stood once it was paid: what was due in all, paid so far, and the balance left.
            'loan' => $row->loan_id !== null && $row->category === 'loan_repayment' ? $this->loanAfter((int) $row->loan_id, (int) $row->id) : null,
            // What the payment was for, and where the member stood right after it.
            'after' => $this->after($row),
        ]]]);
    }

    /**
     * Right after payment [row]: the member's total of that kind (savings, shares, joining fee, all contributions), and for a contribution
     * what was due on it, paid so far and still left. Counted from the verified rows up to this one, so an old receipt keeps its own day.
     *
     * @return array<string, mixed>|null
     */
    private function after(object $row): ?array
    {
        if ($row->member_id === null || !in_array($row->category, ['savings', 'shares', 'joining_fee', 'contribution'], true)) {
            return null;
        }
        $sum = fn ($q) => round((float) $q->where('status', GroupLedger::VERIFIED)->where('id', '<=', $row->id)
            ->selectRaw("COALESCE(SUM(CASE WHEN direction = 'in' THEN amount ELSE -amount END), 0) as t")->value('t'), 2);
        $out = ['category' => $row->category, 'total_of_kind' => $sum(DB::table('group_transactions')->where('member_id', $row->member_id)->where('category', $row->category))];
        if ($row->category === 'contribution' && ($row->obligation_id ?? null) !== null) {
            $o = DB::table('group_obligations')->where('id', $row->obligation_id)->first(['label', 'amount_due']);
            if ($o !== null) {
                $paid = $sum(DB::table('group_transactions')->where('obligation_id', $row->obligation_id));
                $out['obligation'] = ['label' => $o->label, 'amount_due' => (float) $o->amount_due, 'paid' => $paid, 'left' => max(0, round((float) $o->amount_due - $paid, 2))];
            }
        }

        return $out;
    }

    /**
     * A loan as it stood right after the repayment [upTo] (counting the verified repayments recorded up to it), so an old receipt still
     * shows the balance of its own day.
     *
     * @return array<string, mixed>|null
     */
    private function loanAfter(int $loanId, int $upTo): ?array
    {
        $loan = DB::table('group_loans')->where('id', $loanId)->first();
        if ($loan === null) {
            return null;
        }
        $due = round((float) DB::table('group_loan_schedule')->where('loan_id', $loanId)->sum(DB::raw('principal_due + interest_due')), 2);
        $paid = round((float) DB::table('group_transactions')->where('loan_id', $loanId)->where('category', 'loan_repayment')->where('status', GroupLedger::VERIFIED)
            ->where('id', '<=', $upTo)->selectRaw("COALESCE(SUM(CASE WHEN direction = 'in' THEN amount ELSE -amount END), 0) as t")->value('t'), 2);
        $left = max(0, round($due - $paid, 2));

        return ['id' => $loanId, 'reference' => $loan->reference, 'amount' => (float) ($loan->amount_approved ?? $loan->amount_requested), 'total_due' => $due,
            'paid' => $paid, 'balance' => $left, 'cleared' => $due > 0 && $left <= 0];
    }

    /**
     * The receipt of a loan paid off in full: the loan, every repayment with its receipt number, and the day it was cleared. For the
     * borrower, or whoever may see the group's loans; only once nothing is owed.
     */
    public function loanCleared(Request $request, int $id): JsonResponse
    {
        $loan = GroupLoans::query()->where('l.id', $id)->first();
        $me = GroupAccess::member($request->user());
        $mine = $loan !== null && $me !== null && (int) $loan->member_id === (int) $me['id'];
        if ($loan === null || (!$mine && !GroupAccess::can($request->user(), 'view_loans'))) {
            return response()->json(['success' => false, 'code' => 'not_found', 'message' => 'Mkopo haupo. / Loan not found.'], 404);
        }
        $position = $loan->status === 'active' ? GroupLoans::position($loan) : null;
        if ($position === null || GroupLoans::state($loan, $position) !== 'repaid') {
            return response()->json(['success' => false, 'code' => 'not_cleared', 'message' => 'Mkopo huu bado haujamalizwa kulipwa. / This loan is not paid off yet.'], 409);
        }
        $payments = DB::table('group_transactions')->where('loan_id', $id)->where('category', 'loan_repayment')->where('status', GroupLedger::VERIFIED)
            ->whereNull('reversed_by_id')->whereNull('reverses_id')->orderBy('id')->get(['id', 'receipt_number', 'paid_on', 'verified_at', 'amount', 'method']);

        return response()->json(['success' => true, 'data' => ['receipt' => [
            'group' => $this->groupName((string) $loan->owner_id),
            'loan' => [
                'id' => (int) $loan->id, 'reference' => $loan->reference, 'member_name' => $loan->member_name, 'member_number' => $loan->member_number,
                'amount' => (float) ($loan->amount_approved ?? $loan->amount_requested), 'interest' => $position['total_interest'],
                'total' => round($position['total_principal'] + $position['total_interest'], 2), 'paid' => round($position['principal_paid'] + $position['interest_paid'], 2),
                'disbursed_on' => $loan->disbursed_on === null ? null : (string) $loan->disbursed_on,
                'cleared_on' => substr((string) ($payments->max('verified_at') ?? $payments->max('paid_on') ?? ''), 0, 10),
            ],
            'payments' => $payments->map(fn ($p) => ['receipt_number' => $p->receipt_number, 'paid_on' => substr((string) $p->paid_on, 0, 10), 'amount' => (float) $p->amount, 'method' => $p->method])->values(),
        ]]]);
    }

    /**
     * No sign-in: whether a receipt is genuine. A browser gets a small page, an app gets JSON. Only the group's name, the receipt number,
     * the kind, the amount and the date are shown; never a name. Limited per address.
     */
    public function verify(Request $request, string $token): Response|JsonResponse
    {
        $parts = explode('.', $token);
        $tx = null;
        if (count($parts) === 3 && preg_match('/^[0-9a-f-]{36}$/i', $parts[0]) === 1 && preg_match('/^[A-Z0-9-]{3,20}$/', $parts[1]) === 1) {
            $tx = TenantContext::withoutScope(fn () => DB::table('group_transactions')->where('owner_id', $parts[0])->where('receipt_number', $parts[1])->where('status', GroupLedger::VERIFIED)->first());
        }
        $valid = $tx !== null && GroupReceipts::genuine($tx, $parts[2]);
        $facts = $valid ? [
            'group' => $this->groupName((string) $tx->owner_id), 'receipt_number' => $tx->receipt_number, 'category' => $tx->category, 'direction' => $tx->direction,
            'amount' => (float) $tx->amount, 'date' => substr((string) ($tx->verified_at ?? $tx->paid_on), 0, 10), 'reversed' => $tx->reversed_by_id !== null,
        ] : null;
        if (str_contains((string) $request->header('Accept'), 'text/html')) {
            $e = fn ($v) => htmlspecialchars((string) $v, ENT_QUOTES, 'UTF-8');
            $body = $valid
                ? '<h1 style="color:#1b8a3a">&#10003; Risiti halali / Genuine receipt</h1><p><b>' . $e($facts['group']) . '</b></p><p>' . $e($facts['receipt_number']) . '<br>'
                    . $e($facts['category']) . ' &middot; TSh ' . number_format($facts['amount']) . '<br>' . $e($facts['date']) . ($facts['reversed'] ? '<br><b style="color:#b00020">Imerekebishwa / Reversed</b>' : '') . '</p>'
                : '<h1 style="color:#b00020">&#10007; Risiti hii haikuthibitika / This receipt could not be verified</h1>';

            return response('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Receipt</title></head>'
                . '<body style="font-family:sans-serif;max-width:420px;margin:40px auto;padding:0 16px">' . $body . '</body></html>', $valid ? 200 : 404)->header('Content-Type', 'text/html; charset=UTF-8');
        }

        return response()->json(['success' => $valid, 'data' => $facts], $valid ? 200 : 404);
    }
}

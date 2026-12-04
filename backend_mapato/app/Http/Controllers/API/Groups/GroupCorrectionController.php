<?php

namespace App\Http\Controllers\API\Groups;

use App\Support\Groups\GroupAccess;
use App\Support\Groups\GroupAudit;
use App\Support\Groups\GroupContributions;
use App\Support\Groups\GroupLedger;
use App\Support\Groups\GroupLoans;
use App\Support\Groups\GroupPaymentMethods;
use App\Support\Groups\GroupYears;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use InvalidArgumentException;

/**
 * Putting mistakes right (the business owner, and any leader given "correct_records" in Roles & permissions -- the chair has it with the
 * office): change or delete a payment, delete a contribution, and change or delete what one member was asked to pay. Nobody but the business
 * owner corrects their own money (a payment or a charge that is theirs). Every change and deletion is kept in the activity log with what it was. Nothing dated inside a
 * closed year can be touched, a dividend is put right from its own page and a total brought forward from before the app from its own page.
 */
class GroupCorrectionController extends Controller
{
    private const WORDS = [
        'not_owner' => 'Huna ruhusa ya kurekebisha malipo na michango (Majukumu na ruhusa). / You do not have the right to correct payments and contributions (Roles & permissions).',
        'own_record' => 'Huwezi kubadilisha au kufuta fedha zako mwenyewe; kiongozi mwingine afanye. / You cannot change or delete your own money; another leader does it.',
        'not_found' => 'Haipo. / Not found.',
        'previous_record' => 'Hii ni taarifa ya awali (kabla ya mfumo); irekebishe kwenye ukurasa wa Taarifa za awali. / This is a total from before the app; put it right on the Previous data page.',
        'dividend_payment' => 'Malipo ya gawio yanarekebishwa kwenye ukurasa wa Gawio. / A dividend payment is put right on the Dividends page.',
        'reversed_record' => 'Malipo haya yamerudishwa; futa kwanza urudishaji wake. / This payment was reversed; delete the reversal first.',
        'not_editable' => 'Malipo yaliyokataliwa hayabadilishwi; yafute au rekodi mapya. / A turned-down payment is not changed; delete it or record a new one.',
        'type_has_payments' => 'Mchango huu una malipo. Futa (au rudisha) malipo yake kwanza, kisha uufute. / This contribution has payments. Delete (or reverse) them first, then delete it.',
        'obligation_has_payments' => 'Deni hili la mchango lina malipo. Futa malipo yake kwanza. / This contribution charge has payments. Delete them first.',
        'less_than_paid' => 'Kiasi hakiwezi kuwa chini ya kilicholipwa tayari. / The amount cannot be less than what is already paid.',
        'not_open' => 'Deni hili halipo wazi (udhuru au limefutwa). / This charge is not open (excused or cancelled).',
    ];

    private function fail(string $code, int $status = 409): JsonResponse
    {
        return response()->json(['success' => false, 'code' => $code, 'message' => self::WORDS[$code] ?? GroupTransactionController::word($code)], $status);
    }

    /** May this person correct records at all (the business owner always; a leader with correct_records)? */
    private function owner(Request $request): bool
    {
        return GroupAccess::isOwner($request->user()) || GroupAccess::can($request->user(), 'correct_records');
    }

    /** Is [memberId] the person's own member file (and they are not the business owner)? Their own money is corrected by someone else. */
    private function own(Request $request, $memberId): bool
    {
        if ($memberId === null || GroupAccess::isOwner($request->user())) {
            return false;
        }
        $me = GroupAccess::member($request->user());

        return $me !== null && (int) $me['id'] === (int) $memberId;
    }

    /** What is not to be touched here at all, or null. */
    private static function untouchable(object $tx): ?string
    {
        if (!empty($tx->brought_forward)) {
            return 'previous_record';
        }
        if ($tx->category === 'dividend') {
            return 'dividend_payment';
        }

        return null;
    }

    // ---------------------------------------------------------------- payments

    /** Change a pending or verified payment: its amount, way, reference, day, note (and, money out, who was paid). */
    public function updatePayment(Request $request, int $id): JsonResponse
    {
        if (!$this->owner($request)) {
            return $this->fail('not_owner', 403);
        }
        $data = $request->validate([
            'amount' => 'required|numeric|min:1|max:1000000000',
            'method' => ['required', Rule::in(GroupLedger::METHODS)],
            'external_ref' => 'nullable|string|max:100',
            'paid_on' => 'required|date|before_or_equal:today|after_or_equal:2000-01-01',
            'note' => 'nullable|string|max:255',
            'payee' => 'nullable|string|max:150',
        ]);
        $tx = DB::table('group_transactions')->where('id', $id)->first();
        if ($tx === null) {
            return $this->fail('not_found', 404);
        }
        if ($why = self::untouchable($tx)) {
            return $this->fail($why);
        }
        if ($this->own($request, $tx->member_id)) {
            return $this->fail('own_record', 403);
        }
        if ($tx->reversed_by_id !== null || $tx->reverses_id !== null) {
            return $this->fail('reversed_record');
        }
        if ($tx->status === GroupLedger::REJECTED) {
            return $this->fail('not_editable');
        }
        $method = (string) $data['method'];
        $ref = trim((string) ($data['external_ref'] ?? ''));
        $amount = round((float) $data['amount'], 2);
        $day = substr((string) $data['paid_on'], 0, 10);
        try {
            GroupYears::guard((string) $tx->paid_on);
            GroupYears::guard($day);
            if ($method !== $tx->method && !GroupPaymentMethods::permits($method)) {
                throw new InvalidArgumentException('method_not_authorized');
            }
            if ($tx->direction === 'in' && $method !== 'cash' && $ref === '') {
                throw new InvalidArgumentException('reference_required');
            }
            if ($ref !== '' && GroupLedger::duplicateOf($method, $ref, $id) !== null) {
                throw new InvalidArgumentException('duplicate_reference');
            }
            if ($tx->category === 'expense' && trim((string) ($data['payee'] ?? $tx->payee ?? '')) === '') {
                throw new InvalidArgumentException('payee_required');
            }
            $amountChanged = abs($amount - (float) $tx->amount) > 0.001;
            // money paid out on a decision (a loan, a welfare request, an approved expense) is the amount decided
            if ($amountChanged && (in_array($tx->category, ['loan_disbursement', 'welfare'], true) || ($tx->category === 'expense' && $tx->expense_id !== null))) {
                throw new InvalidArgumentException('amount_not_approved');
            }
            DB::transaction(function () use ($tx, $id, $amount, $amountChanged, $method, $ref, $day, $data) {
                if ($amountChanged) {
                    // checked as if it were sent afresh: this payment is left out of every balance while the new amount is checked
                    DB::table('group_transactions')->where('id', $id)->update(['status' => GroupLedger::REJECTED]);
                    GroupLedger::check([
                        'category' => (string) $tx->category, 'direction' => (string) $tx->direction, 'amount' => $amount,
                        'member_id' => $tx->member_id === null ? null : (int) $tx->member_id,
                        'obligation_id' => $tx->obligation_id === null ? null : (int) $tx->obligation_id,
                        'loan_id' => $tx->loan_id === null ? null : (int) $tx->loan_id,
                        'benefit_id' => $tx->benefit_id === null ? null : (int) $tx->benefit_id,
                        'hire_id' => $tx->hire_id === null ? null : (int) $tx->hire_id,
                        'expense_id' => $tx->expense_id === null ? null : (int) $tx->expense_id,
                    ]);
                }
                DB::table('group_transactions')->where('id', $id)->update([
                    'status' => $tx->status,
                    'amount' => $amount,
                    'method' => $method,
                    'external_ref' => $ref === '' ? null : $ref,
                    'paid_on' => $day,
                    'note' => isset($data['note']) ? trim((string) $data['note']) : null,
                    'payee' => $tx->category === 'expense' ? trim((string) ($data['payee'] ?? $tx->payee)) : $tx->payee,
                    'updated_at' => now(),
                ]);
            });
        } catch (InvalidArgumentException $e) {
            return $this->fail($e->getMessage(), 422);
        }
        GroupAudit::record((string) $request->user()->id, 'payment_edited', mb_substr('Changed ' . $tx->reference . ': ' . number_format((float) $tx->amount) . ' ' . $tx->method . ' ' . $tx->paid_on
            . ' -> ' . number_format($amount) . ' ' . $method . ' ' . $day, 0, 250), 'transaction', $id);

        return response()->json(['success' => true, 'data' => ['transaction' => GroupLedger::payload(GroupLedger::listQuery()->where('t.id', $id)->first())]]);
    }

    /**
     * Delete a payment entered by mistake (pending, turned down or verified), with the reason. A reversed payment goes with its reversal; deleting
     * a reversal alone brings the payment it reversed back. A loan paid out is undone (when nothing was repaid on it).
     */
    public function deletePayment(Request $request, int $id): JsonResponse
    {
        if (!$this->owner($request)) {
            return $this->fail('not_owner', 403);
        }
        $data = $request->validate(['reason' => 'required|string|min:3|max:255']);
        $tx = DB::table('group_transactions')->where('id', $id)->first();
        if ($tx === null) {
            return $this->fail('not_found', 404);
        }
        if ($why = self::untouchable($tx)) {
            return $this->fail($why);
        }
        if ($this->own($request, $tx->member_id)) {
            return $this->fail('own_record', 403);
        }
        $pair = $tx->reversed_by_id !== null ? DB::table('group_transactions')->where('id', $tx->reversed_by_id)->first() : null;
        $original = $tx->reverses_id !== null ? DB::table('group_transactions')->where('id', $tx->reverses_id)->first() : null;
        try {
            GroupYears::guard((string) $tx->paid_on);
            if ($pair !== null) {
                GroupYears::guard((string) $pair->paid_on);
            }
            $liveDisbursement = $tx->category === 'loan_disbursement' && $tx->status === GroupLedger::VERIFIED && $pair === null && $original === null;
            if ($liveDisbursement && GroupLoans::repaid((int) $tx->loan_id) > 0) {
                throw new InvalidArgumentException('loan_has_repayments');
            }
            DB::transaction(function () use ($tx, $pair, $original, $liveDisbursement) {
                DB::table('group_transactions')->whereIn('id', array_filter([(int) $tx->id, $pair?->id]))->delete();
                if ($original !== null) {
                    // the reversal is gone: the payment it reversed counts again
                    DB::table('group_transactions')->where('id', $original->id)->update(['reversed_by_id' => null, 'updated_at' => now()]);
                    if ($original->category === 'loan_disbursement' && $original->status === GroupLedger::VERIFIED) {
                        GroupLoans::activate((int) $original->loan_id, (string) $original->paid_on);
                    }
                }
                if ($liveDisbursement) {
                    GroupLoans::undoDisbursement((int) $tx->loan_id);
                }
            });
        } catch (InvalidArgumentException $e) {
            return $this->fail($e->getMessage());
        }
        GroupAudit::record((string) $request->user()->id, 'payment_deleted', mb_substr('Deleted ' . $tx->reference . ' (' . $tx->status . ', ' . $tx->category . ', ' . number_format((float) $tx->amount)
            . ', ' . $tx->method . ', ' . $tx->paid_on . ($pair !== null ? ', with its reversal ' . $pair->reference : '') . '): ' . trim($data['reason']), 0, 250), 'transaction', $id);

        return response()->json(['success' => true, 'data' => ['deleted' => array_values(array_filter([(int) $tx->id, $pair?->id]))]]);
    }

    // ---------------------------------------------------------------- contributions

    /** Delete a contribution made by mistake, with every charge it raised. Refused while any of its money is recorded (pending or verified). */
    public function deleteType(Request $request, int $id): JsonResponse
    {
        if (!$this->owner($request)) {
            return $this->fail('not_owner', 403);
        }
        $type = DB::table('group_contribution_types')->where('id', $id)->first();
        if ($type === null) {
            return $this->fail('not_found', 404);
        }
        $obligations = DB::table('group_obligations')->where('contribution_type_id', $id)->pluck('id')->all();
        $live = DB::table('group_transactions')->whereIn('status', [GroupLedger::PENDING, GroupLedger::VERIFIED])
            ->where(fn ($q) => $q->whereIn('obligation_id', $obligations === [] ? [0] : $obligations)->orWhere('contribution_type_id', $id))->count();
        if ($live > 0) {
            return response()->json(['success' => false, 'code' => 'type_has_payments', 'message' => self::WORDS['type_has_payments'], 'payments' => $live], 409);
        }
        $closedDue = $obligations === [] ? null : DB::table('group_obligations')->where('contribution_type_id', $id)->min('due_date');
        if ($closedDue !== null && GroupYears::isClosed((string) $closedDue)) {
            return $this->fail('year_closed');
        }
        DB::transaction(function () use ($id, $obligations) {
            if ($obligations !== []) {
                DB::table('group_promises')->whereIn('obligation_id', $obligations)->update(['obligation_id' => null]);
                DB::table('group_transactions')->whereIn('obligation_id', $obligations)->update(['obligation_id' => null]); // turned-down ones only
                DB::table('group_obligations')->whereIn('id', $obligations)->delete();
            }
            DB::table('group_contribution_types')->where('id', $id)->delete();
        });
        GroupAudit::record((string) $request->user()->id, 'contribution_type_deleted', mb_substr('Deleted contribution ' . $type->name . ' (' . number_format((float) $type->amount) . ', ' . $type->frequency
            . ') and its ' . count($obligations) . ' charge(s)', 0, 250), 'contribution_type', $id);

        return response()->json(['success' => true, 'data' => ['charges_deleted' => count($obligations)]]);
    }

    /** Change what one member was asked to pay: the amount (never below what is paid and waiting), the due day, what it is for. */
    public function updateObligation(Request $request, int $id): JsonResponse
    {
        if (!$this->owner($request)) {
            return $this->fail('not_owner', 403);
        }
        $data = $request->validate([
            'amount_due' => 'required|numeric|min:1|max:1000000000',
            'due_date' => 'required|date|after_or_equal:2000-01-01|before_or_equal:' . now()->addYears(2)->toDateString(),
            'label' => 'nullable|string|max:120',
        ]);
        $o = GroupContributions::query()->where('o.id', $id)->first();
        if ($o === null) {
            return $this->fail('not_found', 404);
        }
        if ($this->own($request, $o->member_id)) {
            return $this->fail('own_record', 403);
        }
        if ($o->status !== GroupContributions::OPEN) {
            return $this->fail('not_open');
        }
        if (GroupYears::isClosed((string) $o->due_date) || GroupYears::isClosed((string) $data['due_date'])) {
            return $this->fail('year_closed');
        }
        $waiting = (float) DB::table('group_transactions')->where('obligation_id', $id)->where('status', GroupLedger::PENDING)->sum('amount');
        if ((float) $data['amount_due'] + 0.001 < (float) $o->paid + $waiting) {
            return $this->fail('less_than_paid', 422);
        }
        $label = trim((string) ($data['label'] ?? ''));
        DB::table('group_obligations')->where('id', $id)->update([
            'amount_due' => round((float) $data['amount_due'], 2), 'due_date' => substr((string) $data['due_date'], 0, 10),
            'label' => $label === '' ? $o->label : mb_substr($label, 0, 120), 'updated_at' => now(),
        ]);
        GroupAudit::record((string) $request->user()->id, 'obligation_edited', mb_substr('Changed ' . $o->type_name . ' for ' . $o->member_name . ': ' . number_format((float) $o->amount_due) . ' due ' . $o->due_date
            . ' -> ' . number_format((float) $data['amount_due']) . ' due ' . substr((string) $data['due_date'], 0, 10), 0, 250), 'obligation', $id);

        return response()->json(['success' => true, 'data' => ['obligation' => GroupContributions::payload(GroupContributions::query()->where('o.id', $id)->first())]]);
    }

    /** Delete what one member was asked to pay by mistake. Refused while money is recorded against it. */
    public function deleteObligation(Request $request, int $id): JsonResponse
    {
        if (!$this->owner($request)) {
            return $this->fail('not_owner', 403);
        }
        $o = GroupContributions::query()->where('o.id', $id)->first();
        if ($o === null) {
            return $this->fail('not_found', 404);
        }
        if ($this->own($request, $o->member_id)) {
            return $this->fail('own_record', 403);
        }
        if (DB::table('group_transactions')->where('obligation_id', $id)->whereIn('status', [GroupLedger::PENDING, GroupLedger::VERIFIED])->exists()) {
            return $this->fail('obligation_has_payments');
        }
        if (GroupYears::isClosed((string) $o->due_date)) {
            return $this->fail('year_closed');
        }
        DB::transaction(function () use ($id) {
            DB::table('group_promises')->where('obligation_id', $id)->update(['obligation_id' => null]);
            DB::table('group_transactions')->where('obligation_id', $id)->update(['obligation_id' => null]);
            DB::table('group_obligations')->where('id', $id)->delete();
        });
        GroupAudit::record((string) $request->user()->id, 'obligation_deleted', mb_substr('Deleted ' . $o->type_name . ' (' . ($o->label ?? $o->period) . ') for ' . $o->member_name . ', ' . number_format((float) $o->amount_due), 0, 250), 'obligation', $id);

        return response()->json(['success' => true]);
    }
}

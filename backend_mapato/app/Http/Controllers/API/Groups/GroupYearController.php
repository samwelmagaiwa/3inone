<?php

namespace App\Http\Controllers\API\Groups;

use App\Support\Groups\GroupAccess;
use App\Support\Groups\GroupAudit;
use App\Support\Groups\GroupYears;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use InvalidArgumentException;

/**
 * Closing the year (kufunga mwaka): the chair closes a year's books, keeping what it ended with, and the next year is the open one. Only the
 * business owner can open the latest closed year again, with the reason. Rights are on the routes.
 */
class GroupYearController extends Controller
{
    private const WORDS = [
        'already_closed' => 'Mwaka huu tayari umefungwa. / This year is already closed.',
        'year_not_ended' => 'Mwaka unafungwa kuanzia Desemba yake tu. / A year can be closed only from its December.',
        'close_earlier_first' => 'Funga kwanza mwaka uliotangulia. / Close the year before it first.',
        'pending_in_year' => 'Kuna malipo ya mwaka huu yanayosubiri uthibitisho. Yathibitishe au uyakatae kwanza. / Payments of this year are waiting for verification. Verify or turn them down first.',
        'only_latest' => 'Ni mwaka uliofungwa mwisho tu unaoweza kufunguliwa tena. / Only the latest closed year can be opened again.',
        'not_owner' => 'Ni mmiliki wa biashara tu anayefungua mwaka uliofungwa. / Only the business owner can open a closed year again.',
    ];

    private function fail(string $code, int $status = 409): JsonResponse
    {
        return response()->json(['success' => false, 'code' => $code, 'message' => self::WORDS[$code] ?? $code], $status);
    }

    public function index(Request $request): JsonResponse
    {
        return response()->json(['success' => true, 'data' => [
            'years' => GroupYears::list(),
            'closed_through' => GroupYears::closedThrough(),
            'can_reopen' => GroupAccess::isOwner($request->user()),
        ]]);
    }

    /** What a year looks like (to read before closing it, or a closed year's kept figures). */
    public function show(int $year): JsonResponse
    {
        if ($year < 2000 || $year > (int) now()->format('Y')) {
            return $this->fail('not_found', 404);
        }
        $kept = collect(GroupYears::list())->firstWhere('year', $year);

        return response()->json(['success' => true, 'data' => ['year' => $year, 'status' => $kept['status'] ?? GroupYears::OPEN,
            'summary' => $kept['summary'] ?? GroupYears::summary($year), 'blocked_by' => $kept['blocked_by'] ?? null]]);
    }

    public function close(Request $request, int $year): JsonResponse
    {
        $data = $request->validate(['note' => 'nullable|string|max:255']);
        try {
            $summary = GroupYears::close($year, (string) $request->user()->id, isset($data['note']) ? trim($data['note']) : null);
        } catch (InvalidArgumentException $e) {
            return $this->fail($e->getMessage());
        }
        GroupAudit::record((string) $request->user()->id, 'year_closed', 'Year ' . $year . ' closed: cash ' . number_format($summary['cash_end']), 'year', $year);

        return response()->json(['success' => true, 'data' => ['summary' => $summary, 'years' => GroupYears::list()]]);
    }

    public function reopen(Request $request, int $year): JsonResponse
    {
        if (!GroupAccess::isOwner($request->user())) {
            return $this->fail('not_owner', 403);
        }
        $data = $request->validate(['reason' => 'required|string|min:3|max:255']);
        try {
            GroupYears::reopen($year, (string) $request->user()->id, trim($data['reason']));
        } catch (InvalidArgumentException $e) {
            return $this->fail($e->getMessage());
        }
        GroupAudit::record((string) $request->user()->id, 'year_reopened', 'Year ' . $year . ' opened again: ' . trim($data['reason']), 'year', $year);

        return response()->json(['success' => true, 'data' => ['years' => GroupYears::list()]]);
    }
}

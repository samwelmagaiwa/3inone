<?php

namespace App\Http\Controllers\API;

use App\Helpers\ResponseHelper;
use App\Http\Controllers\Controller;
use App\Models\PlanPrice;
use App\Services\Inventory\AuditTrail;
use App\Support\PlanCatalog;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * What each plan costs, for each service.
 *
 *   Anybody       GET /plans[?service=salon]   the plans, how many services each covers and their prices (the registration form
 *                                              shows it before the person has an account). Without a service: the common list.
 *   Super admin   GET /admin/plan-prices       the same, for the page where the prices are set (+ how every service is priced)
 *                 PUT /admin/plan-prices       set or clear prices of one service, and/or make it use another service's package
 *
 * A plan is a number of services (basic one, standard two, premium all three): that is a rule of the product, not
 * something set here. What is set here is the price of each plan for 1, 3, 6 and 12 months, for each service: Shop, Salon,
 * Groups, Rental and Transport can each have a package of their own, or take another service's ("shared_with"). The
 * "common" list (service "all") is what a service falls back to when nothing is set for it, and what old apps read.
 */
class PlanPriceController extends Controller
{
    public function __construct(private readonly AuditTrail $audit)
    {
    }

    public function publicIndex(Request $request): JsonResponse
    {
        $service = $this->serviceOf($request->query('service'));

        return ResponseHelper::success(PlanCatalog::publicList($service ?? 'all'));
    }

    public function adminIndex(Request $request): JsonResponse
    {
        $service = $this->serviceOf($request->query('service'));
        if ($service === null) {
            return $this->problem('Huduma hiyo haipo. / There is no such service.');
        }

        return ResponseHelper::success($this->payload($service));
    }

    public function adminUpdate(Request $request): JsonResponse
    {
        // something to change is needed: prices, or whom to share with
        $request->validate(['prices' => 'sometimes|array', 'shared_with' => 'sometimes|nullable|string', 'service' => 'sometimes|nullable|string']);
        if (!$request->has('prices') && !$request->has('shared_with')) {
            return $this->problem('Hakuna cha kubadilisha. / There is nothing to change.');
        }
        $service = $this->serviceOf($request->input('service'));
        if ($service === null) {
            return $this->problem('Huduma hiyo haipo. / There is no such service.');
        }

        /** @var array<string, array<int|string, mixed>> $given */
        $given = (array) $request->input('prices', []);
        $periods = PlanCatalog::periods();
        $changes = [];

        foreach ($given as $plan => $byMonths) {
            if (!in_array($plan, PlanCatalog::sellable(), true) || !is_array($byMonths)) {
                return $this->problem("Mpango \"{$plan}\" haupo. / There is no plan \"{$plan}\".");
            }
            foreach ($byMonths as $months => $amount) {
                if (!in_array((int) $months, $periods, true)) {
                    return $this->problem("Muda wa miezi {$months} hauruhusiwi. / A period of {$months} months is not offered.");
                }
                $blank = $amount === null || (is_string($amount) && trim($amount) === '');
                if (!$blank && (!is_numeric($amount) || (float) $amount <= 0 || (float) $amount > 99999999999)) {
                    return $this->problem(
                        'Bei lazima iwe namba kubwa kuliko sifuri, au iachwe wazi. / A price must be a number above zero, or left empty.'
                    );
                }
                $changes[] = [$plan, (int) $months, $blank ? null : round((float) $amount, 2)];
            }
        }

        // Sharing: this service takes another service's package (or goes back to its own / the common list when null).
        $sharing = $request->has('shared_with');
        $source = $sharing ? $request->input('shared_with') : null;
        if ($sharing && $source !== null && $source !== '') {
            if ($service === 'all') {
                return $this->problem('Orodha ya kawaida haiwezi kutumia ya huduma nyingine. / The common list cannot use another service\'s package.');
            }
            if (!in_array($source, PlanCatalog::services(), true) || $source === $service) {
                return $this->problem('Chagua huduma nyingine kwa mpango huu. / Choose another service to share with.');
            }
            // one hop only: a service that shares cannot be shared from, and a shared-from service cannot start sharing
            if (isset(PlanCatalog::sharing()[$source])) {
                return $this->problem("{$source} yenyewe inatumia mpango wa huduma nyingine; chagua huduma yenye mpango wake. / {$source} itself uses another service's package; choose a service with its own.");
            }
            if (in_array($service, PlanCatalog::sharing(), true)) {
                return $this->problem("Huduma nyingine zinatumia mpango wa {$service}, kwa hiyo haiwezi kuanza kutumia wa wengine. / Other services use the {$service} package, so it cannot start using another's.");
            }
        }

        $before = ['prices' => PlanCatalog::prices($service), 'shared_with' => PlanCatalog::sharing()[$service] ?? null];

        DB::transaction(function () use ($changes, $request, $service, $sharing, $source) {
            foreach ($changes as [$plan, $months, $amount]) {
                if ($amount === null) {
                    PlanPrice::query()->where('service', $service)->where('plan', $plan)->where('months', $months)->delete();
                } else {
                    PlanPrice::query()->updateOrCreate(
                        ['service' => $service, 'plan' => $plan, 'months' => $months],
                        ['amount' => $amount, 'updated_by' => $request->user()->id]
                    );
                }
            }
            if ($sharing && $service !== 'all') {
                if ($source === null || $source === '') {
                    DB::table('plan_price_sharing')->where('service', $service)->delete();
                } else {
                    DB::table('plan_price_sharing')->updateOrInsert(['service' => $service], ['source' => $source, 'updated_at' => now(), 'created_at' => now()]);
                }
            }
        });

        $after = ['prices' => PlanCatalog::prices($service), 'shared_with' => PlanCatalog::sharing()[$service] ?? null];
        $moved = [];
        $was = [];
        $now = [];
        foreach ($after['prices'] as $plan => $byMonths) {
            foreach ($byMonths as $months => $amount) {
                if (($before['prices'][$plan][$months] ?? null) !== $amount) {
                    $was["{$service}.{$plan}.{$months}m"] = $before['prices'][$plan][$months] ?? null;
                    $now["{$service}.{$plan}.{$months}m"] = $amount;
                    $moved[] = ucfirst($plan) . " {$months}m " . ($amount === null ? 'cleared' : number_format($amount));
                }
            }
        }
        if ($before['shared_with'] !== $after['shared_with']) {
            $was["{$service}.shared_with"] = $before['shared_with'];
            $now["{$service}.shared_with"] = $after['shared_with'];
            $moved[] = $after['shared_with'] === null ? 'own package again' : "uses {$after['shared_with']}'s package";
        }
        if ($moved !== []) {
            $this->audit->record($request, 'plan_prices', null, 'plan_prices_changed', $was, $now, "{$request->user()->name} changed plan prices of {$service}: " . implode(', ', $moved));
        }

        return ResponseHelper::success($this->payload($service), 'Prices saved');
    }

    /** 'all' (the common list) or one of the services; null for anything else. An empty value means the common list. */
    private function serviceOf(mixed $value): ?string
    {
        $v = is_string($value) ? trim($value) : '';
        if ($v === '' || $v === 'all') {
            return 'all';
        }

        return in_array($v, PlanCatalog::services(), true) ? $v : null;
    }

    /** @return array<string, mixed> */
    private function payload(string $service): array
    {
        $updated = PlanPrice::query()->max('updated_at');

        return PlanCatalog::publicList($service) + [
            'updated_at' => $updated ? \Illuminate\Support\Carbon::parse($updated)->toIso8601String() : null,
            // how every service is priced, for the switcher: its own list, a shared one, or the common list
            'services' => collect(PlanCatalog::services())->map(fn (string $s) => ['service' => $s] + PlanCatalog::resolve($s) + ['own' => PlanCatalog::hasOwn($s)])->values()->all(),
        ];
    }

    private function problem(string $message): JsonResponse
    {
        return ResponseHelper::error($message, 422, ['code' => 'price_invalid']);
    }
}

<?php

namespace App\Support;

use App\Models\PlanPrice;
use Illuminate\Support\Facades\DB;

/**
 * The plans that are sold, how many services each one covers, and what each costs.
 *
 *   basic    one service
 *   standard two services
 *   premium  three services, of the owner's choice (there are five services: Transport, Rental, Inventory, Salon, Groups)
 *
 * `trial` and `free` are not sold and have no limit: they are what a business is on before it pays, or what it was
 * given by hand. The prices are the super admin's to set (the plan_prices table); the number of services a plan
 * covers is a rule of the product (config/billing.php), not something to edit per customer.
 */
class PlanCatalog
{
    /** @return array<int, string> the plans that can be bought, smallest first */
    public static function sellable(): array
    {
        return array_keys(self::limits());
    }

    /** @return array<string, int> plan => services it covers */
    public static function limits(): array
    {
        $limits = (array) config('billing.plan_services', ['basic' => 1, 'standard' => 2, 'premium' => 3]);
        asort($limits);

        return array_map('intval', $limits);
    }

    /** How many services a plan covers, or null when it has no limit (trial, free, anything unsold). */
    public static function servicesIncluded(string $plan): ?int
    {
        return self::limits()[$plan] ?? null;
    }

    /** Is a business with [$serviceCount] services within [$plan]? A plan without a limit covers any number. */
    public static function covers(string $plan, int $serviceCount): bool
    {
        $included = self::servicesIncluded($plan);

        return $included === null || $serviceCount <= $included;
    }

    /** The smallest plan that covers [$serviceCount] services (the biggest one when it is more than any covers). */
    public static function planFor(int $serviceCount): string
    {
        foreach (self::limits() as $plan => $included) {
            if ($serviceCount <= $included) {
                return $plan;
            }
        }

        return (string) array_key_last(self::limits());
    }

    /** @return array<int, int> the lengths of time a plan can be paid for, in months */
    public static function periods(): array
    {
        return array_values(array_map('intval', (array) config('billing.price_periods', [1, 3, 6, 12])));
    }

    public static function currency(): string
    {
        return (string) config('billing.currency', 'TZS');
    }

    /** The services that can have plan packages of their own. 'all' is the common list that every other falls back to. */
    public static function services(): array
    {
        return array_values((array) config('billing.services', ['transport', 'rental', 'inventory', 'salon', 'groups']));
    }

    /** @return array<string, string> service => the service whose package it uses (only the ones that share) */
    public static function sharing(): array
    {
        return DB::table('plan_price_sharing')->pluck('source', 'service')->all();
    }

    /** The service whose own rows are read for [$service]: the one it shares with, else itself. */
    public static function sourceOf(string $service): string
    {
        $source = self::sharing()[$service] ?? null;

        return $source !== null && in_array($source, self::services(), true) ? $source : $service;
    }

    /** Does [$service] have price rows of its own (not counting what it shares)? */
    public static function hasOwn(string $service): bool
    {
        return PlanPrice::query()->where('service', $service)->exists();
    }

    /**
     * Which list a service is priced from: the one it shares, else its own, else the common list.
     * 'inherited' is true when it falls back to the common list because nothing is set for it.
     *
     * @return array{uses: string, shared_with: ?string, inherited: bool}
     */
    public static function resolve(string $service): array
    {
        if ($service === 'all') {
            return ['uses' => 'all', 'shared_with' => null, 'inherited' => false];
        }
        $source = self::sourceOf($service);
        $shared = $source !== $service ? $source : null;
        if (self::hasOwn($source)) {
            return ['uses' => $source, 'shared_with' => $shared, 'inherited' => false];
        }

        return ['uses' => 'all', 'shared_with' => $shared, 'inherited' => true];
    }

    /**
     * @return array<string, array<int, ?float>> plan => [months => price or null when none is set], for [$service]'s package
     */
    public static function prices(string $service = 'all'): array
    {
        $stored = PlanPrice::query()->where('service', self::resolve($service)['uses'])->get()->groupBy('plan');
        $table = [];

        foreach (self::sellable() as $plan) {
            $byMonths = ($stored[$plan] ?? collect())->keyBy('months');
            foreach (self::periods() as $months) {
                $table[$plan][$months] = $byMonths->has($months) ? (float) $byMonths[$months]->amount : null;
            }
        }

        return $table;
    }

    public static function priceFor(string $plan, int $months, string $service = 'all'): ?float
    {
        return self::prices($service)[$plan][$months] ?? null;
    }

    /**
     * What the apps are given: every plan with the services it covers and its prices, and the number of days of
     * free trial a new business gets. Nothing in it is secret: the registration form shows it before sign-in.
     *
     * @return array<string, mixed>
     */
    public static function publicList(string $service = 'all'): array
    {
        $prices = self::prices($service);
        $plans = [];

        foreach (self::limits() as $plan => $included) {
            $plans[] = [
                'plan' => $plan,
                'services_included' => $included,
                'prices' => array_map(
                    fn (int $months) => ['months' => $months, 'amount' => $prices[$plan][$months]],
                    self::periods()
                ),
            ];
        }

        return [
            'service' => $service,
            // which list the prices come from, and whether that is the service's own, a shared one, or the common list
            'uses' => self::resolve($service)['uses'],
            'shared_with' => self::resolve($service)['shared_with'],
            'inherited' => self::resolve($service)['inherited'],
            'currency' => self::currency(),
            'periods' => self::periods(),
            'trial_days' => max((int) config('billing.trial_days', 30), 0),
            'total_services' => count((array) config('billing.services', ['transport', 'rental', 'inventory', 'salon', 'groups'])),
            'plans' => $plans,
            // False until the super admin has priced at least one plan: the form then says prices are coming.
            'configured' => collect($prices)->flatten()->filter(fn ($p) => $p !== null)->isNotEmpty(),
        ];
    }

    /** A message, in both languages, for a plan that does not cover the services chosen. */
    public static function tooSmallMessage(string $plan, int $serviceCount): string
    {
        $included = (int) (self::servicesIncluded($plan) ?? 0);
        $most = (int) (max(self::limits() ?: [0]));

        // More services than the biggest plan covers: there is no bigger plan to point to.
        if ($serviceCount > $most) {
            return "Mpango mkubwa (Premium) unahusu huduma {$most} tu, na umechagua {$serviceCount}. Chagua huduma {$most} au pungufu. / "
                . "The biggest plan (Premium) covers {$most} services at most, and you chose {$serviceCount}. Choose {$most} or fewer.";
        }

        $better = self::planFor($serviceCount);
        $name = ucfirst($plan);
        $betterName = ucfirst($better);

        $sw = $included === 1
            ? "Mpango wa {$name} ni huduma MOJA tu, na umechagua {$serviceCount}. Chagua mpango wa {$betterName} au punguza huduma."
            : "Mpango wa {$name} unahusu huduma {$included} tu, na umechagua {$serviceCount}. Chagua mpango wa {$betterName} au punguza huduma.";
        $en = $included === 1
            ? "The {$name} plan covers ONE service only, and you chose {$serviceCount}. Choose the {$betterName} plan or fewer services."
            : "The {$name} plan covers {$included} services only, and you chose {$serviceCount}. Choose the {$betterName} plan or fewer services.";

        return "{$sw} / {$en}";
    }
}

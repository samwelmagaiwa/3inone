<?php

namespace App\Support;

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

/**
 * The settings of the whole platform that the super admin changes in the app instead of the server's .env file: the phone numbers people
 * pay to, the days of a trial and of grace, and whether a business that has not paid is held back (config/billing.php). A saved value
 * wins over the .env one; with none saved the .env value stands. {@see apply()} puts them into the config on every request.
 */
final class PlatformSettings
{
    private const CACHE = 'platform_settings';

    /** Setting => the config key it overrides. */
    public const CONFIG = [
        'contact_phone' => 'billing.contact_phone',
        'trial_days' => 'billing.trial_days',
        'grace_days' => 'billing.grace_days',
        'enforce' => 'billing.enforce',
    ];

    /**
     * @return array<string, string> the saved values (setting => text). Never throws: with no database or no table yet (composer's package
     *                               discovery on a fresh machine, a migration still to run) it answers "nothing saved", and that answer is not kept.
     */
    public static function stored(): array
    {
        try {
            return Cache::remember(self::CACHE, 60, fn () => DB::table('platform_settings')->pluck('value', 'key')->map(fn ($v) => (string) $v)->all());
        } catch (\Throwable) {
            return [];
        }
    }

    /** Put the saved values into the config (called on every request; one cached read). */
    public static function apply(): void
    {
        foreach (self::stored() as $key => $value) {
            $path = self::CONFIG[$key] ?? null;
            if ($path === null) {
                continue;
            }
            config([$path => match ($key) {
                'trial_days', 'grace_days' => max((int) $value, 0),
                'enforce' => $value === '1',
                default => trim($value),
            }]);
        }
    }

    /**
     * Save settings (only the known ones). A null clears the saved value, so the .env one stands again.
     *
     * @param  array<string, mixed>  $values
     */
    public static function save(array $values): void
    {
        foreach ($values as $key => $value) {
            if (!isset(self::CONFIG[$key])) {
                continue;
            }
            if ($value === null) {
                DB::table('platform_settings')->where('key', $key)->delete();
                continue;
            }
            $text = is_bool($value) ? ($value ? '1' : '0') : trim((string) $value);
            DB::table('platform_settings')->updateOrInsert(['key' => $key], ['value' => $text, 'updated_at' => now(), 'created_at' => now()]);
        }
        try {
            Cache::forget(self::CACHE);
        } catch (\Throwable) {
            // the cache is only a speed-up
        }
        self::apply();
    }

    /**
     * What each setting is now, and where it comes from.
     *
     * @return array<string, array{value: mixed, saved: bool}>
     */
    public static function current(): array
    {
        $stored = self::stored();
        $out = [];
        foreach (self::CONFIG as $key => $path) {
            $out[$key] = ['value' => config($path), 'saved' => array_key_exists($key, $stored)];
        }

        return $out;
    }
}

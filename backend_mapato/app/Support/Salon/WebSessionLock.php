<?php

namespace App\Support\Salon;

use Illuminate\Support\Facades\DB;

/**
 * How long the web app may sit untouched before it signs the person out (a screen left open on a shared computer). The salon's owner sets
 * it in the web app's Salon settings; the default is the ten minutes the web app always used. Kept per business in inventory_settings.
 */
final class WebSessionLock
{
    public const KEY = 'web_idle_minutes';

    public const DEFAULT = 10;

    public const MIN = 2;

    public const MAX = 480;

    public static function minutes(): int
    {
        $stored = DB::table('inventory_settings')->where('key', self::KEY)->value('value');

        return $stored === null ? self::DEFAULT : max(self::MIN, min(self::MAX, (int) $stored));
    }

    public static function save(int $minutes): void
    {
        DB::table('inventory_settings')->updateOrInsert(['key' => self::KEY], ['value' => (string) max(self::MIN, min(self::MAX, $minutes)), 'updated_at' => now()]);
    }
}

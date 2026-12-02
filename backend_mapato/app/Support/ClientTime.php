<?php

namespace App\Support;

use Carbon\Carbon;

/**
 * A date-time that arrived from a client, as a value every database takes.
 *
 * The app sends ISO-8601 text such as "2026-10-13T16:49:20.123456" or "2026-10-13T13:49:20+00:00". Written into a
 * DATETIME column as it is, MySQL 8 accepts it and MariaDB (the production database) answers error 1292 for the
 * time-zone suffix, so the sale was lost. Parsed into a date-time first, it is written in the database's own format
 * whichever engine is underneath, and an instant that carried a time zone is converted to the application's.
 */
final class ClientTime
{
    /** The moment the client named, or now when it named none. */
    public static function parse(mixed $value): Carbon
    {
        if ($value === null || $value === '') {
            return Carbon::now();
        }

        $text = trim((string) $value);
        // A plain day ("2026-12-24": a due date) is that day, never moved by a zone.
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $text) === 1) {
            return Carbon::parse($text, (string) config('app.timezone', 'UTC'))->startOfDay();
        }
        // A time with its zone ("...Z", "...+03:00") is that instant. One without a zone is the phone's own clock, which is in Tanzania:
        // read as UTC it was saved three hours late, so a payment taken at 23:09 counted on the next day.
        $zoned = preg_match('/(Z|[+-]\d{2}:?\d{2})$/i', $text) === 1;

        return ($zoned ? Carbon::parse($text) : Carbon::parse($text, self::LOCAL))->setTimezone((string) config('app.timezone', 'UTC'));
    }

    /** The zone of the clocks of the phones and tills that send times without a zone. */
    public const LOCAL = 'Africa/Dar_es_Salaam';

    /**
     * A stored moment (kept in UTC) as the apps show it: the time in Tanzania, "2026-12-02 11:41:15", written without a zone the way
     * they read it. Null stays null.
     */
    public static function local(mixed $stored): ?string
    {
        if ($stored === null || $stored === '') {
            return null;
        }

        return Carbon::parse((string) $stored, (string) config('app.timezone', 'UTC'))->setTimezone(self::LOCAL)->format('Y-m-d H:i:s');
    }

    /**
     * [$from]..[$to] (`2026-12-01`, days in Tanzania) as the two stored UTC moments that bound them.
     *
     * @return array{0: string, 1: string}
     */
    public static function days(string $from, string $to): array
    {
        $app = (string) config('app.timezone', 'UTC');

        return [
            Carbon::parse($from, self::LOCAL)->startOfDay()->setTimezone($app)->format('Y-m-d H:i:s'),
            Carbon::parse($to, self::LOCAL)->endOfDay()->setTimezone($app)->format('Y-m-d H:i:s'),
        ];
    }
}

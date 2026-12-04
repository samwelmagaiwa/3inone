<?php

namespace App\Support\Salon;

use App\Models\Business;

/**
 * The salon's number at the end of every text that goes to its clients (reminders, thank-you, birthday, the client page link, the
 * owner's own message): "Kwa mawasiliano zaidi: +255 789 774 114". It is the business's own phone on its profile, so each salon's
 * clients see their own salon's number; a salon with no phone on its profile sends the text as before.
 */
final class SalonContact
{
    /** [text] with the salon's contact line under it (unchanged when the business has no phone, or the text already holds it). */
    public static function add(string $text, ?Business $business): string
    {
        $line = self::line($business);
        if ($line === '') {
            return $text;
        }
        $digits = preg_replace('/\D/', '', (string) $business?->phone);
        if (strlen($digits) >= 9 && str_contains(preg_replace('/\D/', '', $text), substr($digits, -9))) {
            return $text; // the owner already wrote the number in their message
        }

        // a text that ends with its link (the feedback link, the client page) keeps the link last
        if (preg_match('~\n\n[^\n]*https?://\S+\s*$~u', $text, $m, PREG_OFFSET_CAPTURE)) {
            $at = $m[0][1];

            return rtrim(substr($text, 0, $at)) . "\n" . $line . substr($text, $at);
        }

        return rtrim($text) . "\n" . $line;
    }

    /** "Kwa mawasiliano zaidi: +255 789 774 114", or '' when the business has no phone. */
    public static function line(?Business $business): string
    {
        $phone = self::pretty((string) ($business?->phone ?? ''));

        return $phone === '' ? '' : "Kwa mawasiliano zaidi: {$phone}";
    }

    /** 0789774114, 255789774114 or +255789774114 -> "+255 789 774 114"; any other number as it was written. */
    public static function pretty(string $phone): string
    {
        $phone = trim($phone);
        $d = (string) preg_replace('/\D/', '', $phone);
        if (strlen($d) === 10 && $d[0] === '0') {
            $d = '255' . substr($d, 1);
        }
        if (strlen($d) === 12 && str_starts_with($d, '255')) {
            return '+255 ' . substr($d, 3, 3) . ' ' . substr($d, 6, 3) . ' ' . substr($d, 9, 3);
        }

        return $phone;
    }
}

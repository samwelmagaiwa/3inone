<?php

namespace App\Support\Salon;

use App\Models\Business;
use App\Models\User;
use App\Services\Inventory\InventoryNotifier;
use App\Services\SmsService;
use App\Support\Tenancy\TenantContext;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * What clients say, and how they are asked. After a visit with a service, a client with a phone number (who has not asked
 * not to be texted) gets one text with a private link to rate the visit and leave a comment or a complaint; the link
 * works once and for {@see self::VALID_DAYS} days. It is on unless the owner switches it off (it is an SMS).
 *
 * The link is opened by someone who is not signed in, so everything here that touches a salon's rows first signs in
 * AS that salon ({@see TenantContext::runAs}) from the token: one salon can never read or write another's feedback.
 */
final class SalonFeedback
{
    private const KEY = 'salon_feedback_sms';

    public const VALID_DAYS = 14;

    /** On by default: a client whose bill is cleared is thanked, unless the owner has switched it off. */
    public static function isOn(): bool
    {
        return DB::table('inventory_settings')->where('key', self::KEY)->value('value') !== '0';
    }

    public static function save(bool $on): void
    {
        DB::table('inventory_settings')->updateOrInsert(['key' => self::KEY], ['value' => $on ? '1' : '0', 'updated_at' => now()]);
    }

    public static function active(): bool
    {
        return TenantContext::service() === 'salon' && Schema::hasTable('inventory_feedback_requests');
    }

    /** The link a client opens (a plain page, no app needed). */
    public static function url(string $token): string
    {
        return rtrim((string) config('app.url'), '/') . '/f/' . $token;
    }

    /**
     * The one text a client gets for a visit (the owner's wording, made one on 2026-12-03): thanks by first name, what was paid
     * and for what, the business, "Karibu tena!", and, when the visit had a service, on its own line the link to say how it went.
     * One thing: "Umelipa TSh 2,000 kwa Kutinda nyusi". More than one: the whole amount, then each service and each good with its
     * OWN amount (services first), so the total is never read as the price of one of them; what does not fit goes into "vingine".
     *
     *   Asante Lenata kwa kuwa mteja wetu, tunathamini mchango wako! Umelipa jumla TSh 80,000: Kutinda nyusi TSh 2,000, Mafuta TSh 78,000 - MARY'S BEAUTY EMPIRE. Karibu tena!
     *
     *   Tupe maoni yako: {link}
     *
     * @param  array<string, float>  $services  name => what was paid for it
     * @param  array<string, float>  $goods     name => what was paid for it
     */
    public static function message(string $clientName, string $business, string $url, float $paid = 0, array $services = [], array $goods = []): string
    {
        $first = ClientSegments::firstName($clientName);
        $business = trim((string) preg_replace('/\s+/u', ' ', $business)) ?: 'saluni yetu';
        $lines = [];
        foreach ([$services, $goods] as $group) {
            foreach ($group as $name => $amount) {
                $name = trim((string) preg_replace('/\s+/u', ' ', (string) $name));
                if ($name !== '') {
                    $lines[$name] = ($lines[$name] ?? 0) + (float) $amount;
                }
            }
        }
        $sw = $first !== '' ? "Asante {$first} kwa kuwa mteja wetu, tunathamini mchango wako!" : 'Asante kwa kuwa mteja wetu, tunathamini mchango wako!';
        if ($paid <= 0) {
            $sw .= " Karibu {$business}.";
        } elseif (count($lines) === 1) {
            $sw .= ' Umelipa ' . self::tsh($paid) . ' kwa ' . array_key_first($lines) . " - {$business}.";
        } elseif ($lines === []) {
            $sw .= ' Umelipa ' . self::tsh($paid) . " - {$business}.";
        } else {
            // a discount on the sale: said, so the pieces add up to what was paid
            $off = array_sum($lines) - $paid;
            $sw .= ' Umelipa jumla ' . self::tsh($paid) . ': ' . self::breakdown($lines) . ($off >= 1 ? ', punguzo ' . self::tsh($off) : '') . " - {$business}.";
        }

        return $url === '' ? "{$sw} Karibu tena!" : "{$sw} Karibu tena!\n\nTupe maoni yako: {$url}";
    }

    private static function tsh(float $amount): string
    {
        return 'TSh ' . number_format($amount, 0, '.', ',');
    }

    /** "Kutinda nyusi TSh 2,000, Mafuta TSh 78,000": as many as fit in about 90 characters, the rest as "vingine TSh ..." (the text stays short). */
    private static function breakdown(array $lines): string
    {
        $out = '';
        $rest = 0.0;
        $left = 0;
        foreach ($lines as $name => $amount) {
            $piece = "{$name} " . self::tsh($amount);
            $next = $out === '' ? $piece : "{$out}, {$piece}";
            if ($left > 0 || ($out !== '' && mb_strlen($next) > 90)) {
                $rest += $amount;
                $left++;
                continue;
            }
            $out = $next;
        }

        return $left > 0 ? "{$out}, vingine " . self::tsh($rest) : $out;
    }

    /** @return array<string, float> what was on the sale, its services (is_service) or its goods: name => what was paid for it */
    private static function amounts(int $saleId, bool $services): array
    {
        $out = [];
        foreach (DB::table('inventory_sale_items as si')->leftJoin('inventory_products as p', 'p.id', '=', 'si.product_id')
            ->where('si.sale_id', $saleId)->where('si.is_service', $services)->orderBy('si.id')->get(['p.name', 'si.total']) as $r) {
            if ((string) $r->name !== '') {
                $out[(string) $r->name] = ($out[(string) $r->name] ?? 0) + (float) $r->total;
            }
        }

        return $out;
    }

    /** @return array<string, float> the Late in/out services of a sale (or of a visit with no sale): name => what was paid for it */
    private static function lateAmounts($rows): array
    {
        $out = [];
        foreach ($rows as $r) {
            $out[(string) $r->product_name] = ($out[(string) $r->product_name] ?? 0) + (float) $r->amount;
        }

        return $out;
    }

    /** The salon's name as the feedback page greets with it: the short name chosen for its texts, without a trailing colon. */
    public static function greetingName(?Business $business): string
    {
        $name = trim((string) preg_replace('/\s+/u', ' ', (string) ($business?->smsName() ?? '')));

        return trim((string) preg_replace('/[\s:;,\-–—]+$/u', '', $name)) ?: 'saluni yetu';
    }

    /** The business whose sale it is, for the sender name and the name inside the text. */
    private static function business(): ?Business
    {
        $viewer = TenantContext::viewer();

        return $viewer === null ? null : Business::forUser($viewer);
    }

    /** A paid sale of goods only: the same text, naming the goods, without the link. Sent once per sale. */
    private static function receiptOnly(int $saleId, string $clientName, string $phone, float $total): void
    {
        if (!\Illuminate\Support\Facades\Cache::add('salon_receipt_sent:' . $saleId, 1, now()->addDays(self::VALID_DAYS))) {
            return;
        }
        $business = self::business();
        try {
            SmsService::sendFor($business, $phone, SalonContact::add(self::message($clientName, (string) ($business?->name ?? ''), '', $total, [], self::amounts($saleId, false)), $business));
        } catch (\Throwable) {
            // a text never breaks the sale
        }
    }

    /**
     * A visit has been paid for: ask the client how it went. Once per sale; never for goods only, a client with no phone
     * or who opted out, or when the owner has switched it off. A text that cannot be sent leaves no link behind.
     */
    public static function afterPaid(int $saleId): void
    {
        if (!self::active() || !self::isOn() || DB::table('inventory_feedback_requests')->where('sale_id', $saleId)->exists()) {
            return;
        }
        $sale = DB::table('inventory_sales')->where('id', $saleId)->first();
        if ($sale === null || $sale->customer_id === null || !empty($sale->cancelled_at)) {
            return;
        }
        $client = DB::table('inventory_customers')->where('id', $sale->customer_id)->first();
        $phone = trim((string) ($client->phone ?? ''));
        if ($client === null || $phone === '' || (bool) ($client->sms_opt_out ?? false)) {
            return;
        }

        // The visit's Late in/out services were taken out of the sale, but the client paid for them too: the text says the whole visit
        // (goods with a Late in/out service is a visit with a service: one text with the link, never the goods receipt).
        [$lateAmount, $lateServices] = SalonLateShift::forSale($saleId);

        // The visit's stylist: whoever did the most expensive service on it (a Late in/out one when that is all there was).
        $line = DB::table('inventory_sale_items')->where('sale_id', $saleId)->where('is_service', true)->orderByDesc('total')->orderBy('id')->first(['staff_id', 'staff_name'])
            ?? ($lateServices === [] ? null : DB::table('inventory_late_entries')->where('sale_id', $saleId)->whereNull('cancelled_at')->orderByDesc('amount')->orderBy('id')->first(['staff_id', 'staff_name']));
        if ($line === null) {
            // Goods only: no stylist to ask about, but the client still gets the receipt (the total paid), once per sale.
            self::receiptOnly($saleId, (string) $client->name, $phone, (float) $sale->total);

            return;
        }

        $token = Str::random(40);
        $business = self::business();
        $id = DB::table('inventory_feedback_requests')->insertGetId([
            'token' => $token,
            'customer_id' => (int) $sale->customer_id,
            'sale_id' => $saleId,
            'staff_id' => $line->staff_id,
            'staff_name' => $line->staff_name,
            'expires_at' => now()->addDays(self::VALID_DAYS),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        try {
            $services = self::amounts($saleId, true);
            foreach (self::lateAmounts(DB::table('inventory_late_entries')->where('sale_id', $saleId)->whereNull('cancelled_at')->orderBy('id')->get(['product_name', 'amount'])) as $n => $a) {
                $services[$n] = ($services[$n] ?? 0) + $a;
            }
            $sent = SmsService::sendFor($business, $phone, SalonContact::add(self::message((string) $client->name, (string) ($business?->name ?? ''), self::url($token), (float) $sale->total + $lateAmount, $services, self::amounts($saleId, false)), $business));
        } catch (\Throwable) {
            $sent = false;
        }
        if (!$sent) {
            DB::table('inventory_feedback_requests')->where('id', $id)->delete();
        }
    }

    /**
     * A visit of Late in/out services only (no sale was made): the client gets the same text as after any visit, once.
     */
    public static function afterLate(string $number): void
    {
        if (!self::active() || !self::isOn() || !SalonLateShift::active()) {
            return;
        }
        $lines = DB::table('inventory_late_entries')->where('number', $number)->whereNull('sale_id')->whereNull('cancelled_at')->orderByDesc('amount')->orderBy('id')->get();
        $first = $lines->first();
        if ($first === null || $first->customer_id === null || !\Illuminate\Support\Facades\Cache::add('salon_late_text:' . $number, 1, now()->addDays(self::VALID_DAYS))) {
            return;
        }
        $client = DB::table('inventory_customers')->where('id', $first->customer_id)->first();
        $phone = trim((string) ($client->phone ?? ''));
        if ($client === null || $phone === '' || (bool) ($client->sms_opt_out ?? false)) {
            return;
        }

        $token = Str::random(40);
        $business = self::business();
        $id = DB::table('inventory_feedback_requests')->insertGetId([
            'token' => $token,
            'customer_id' => (int) $first->customer_id,
            'sale_id' => null,
            'staff_id' => $first->staff_id,
            'staff_name' => $first->staff_name,
            'expires_at' => now()->addDays(self::VALID_DAYS),
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        try {
            $sent = SmsService::sendFor($business, $phone, SalonContact::add(self::message((string) $client->name, (string) ($business?->name ?? ''), self::url($token), (float) $lines->sum('amount'), self::lateAmounts($lines)), $business));
        } catch (\Throwable) {
            $sent = false;
        }
        if (!$sent) {
            DB::table('inventory_feedback_requests')->where('id', $id)->delete();
        }
    }

    /**
     * What the page shows a client who opens their link, or null when the link is not (or no longer) good.
     *
     * @return array{business: string, greeting: string, services: array<int, string>, stylist: ?string, client: ?string}|null
     */
    public static function lookup(string $token): ?array
    {
        $found = self::find($token);
        if ($found === null) {
            return null;
        }
        [$owner, $row] = $found;

        return TenantContext::runAs($owner, fn () => TenantContext::runInService('salon', function () use ($owner, $row) {
            $client = $row->customer_id ? DB::table('inventory_customers')->where('id', $row->customer_id)->value('name') : null;

            // The services the client had on this visit, so the review is about them.
            $services = $row->sale_id === null ? [] : DB::table('inventory_sale_items as si')
                ->leftJoin('inventory_products as p', 'p.id', '=', 'si.product_id')
                ->where('si.sale_id', $row->sale_id)->where('si.is_service', true)
                ->pluck('p.name')->filter()->unique()->values()->all();
            if ($row->sale_id !== null) {
                $services = array_values(array_unique(array_merge($services, SalonLateShift::forSale((int) $row->sale_id)[1])));
            }

            $biz = Business::forOwnerId((string) $owner->id);

            return [
                'business' => (string) ($biz?->name ?? ''),
                'greeting' => self::greetingName($biz),
                'services' => $services,
                'stylist' => $row->staff_name,
                'client' => $client === null ? null : ClientSegments::firstName((string) $client),
            ];
        }));
    }

    /**
     * The client's answer. Saved as the salon's own feedback; a complaint also tells the owner and managers at once. The
     * link is used up.
     *
     * @param  array{rating?: ?int, message?: ?string, complaint?: bool}  $answer
     */
    public static function submit(string $token, array $answer): void
    {
        $found = self::find($token);
        if ($found === null) {
            throw ValidationException::withMessages(['token' => ['Kiungo hiki si sahihi au kimeisha muda.']]);
        }
        [$owner, $row] = $found;
        $rating = isset($answer['rating']) ? (int) $answer['rating'] : null;
        $message = trim((string) ($answer['message'] ?? ''));
        $complaint = (bool) ($answer['complaint'] ?? false);
        if (($rating === null || $rating < 1 || $rating > 5) && $message === '') {
            throw ValidationException::withMessages(['rating' => ['Chagua nyota au andika maoni.']]);
        }

        TenantContext::runAs($owner, fn () => TenantContext::runInService('salon', function () use ($row, $rating, $message, $complaint, $owner) {
            // Claim the link first, so two taps cannot both count.
            $claimed = DB::table('inventory_feedback_requests')->where('id', $row->id)->whereNull('used_at')->update(['used_at' => now(), 'updated_at' => now()]);
            if ($claimed === 0) {
                throw ValidationException::withMessages(['token' => ['Kiungo hiki kimeshatumika.']]);
            }
            $id = DB::table('inventory_feedback')->insertGetId([
                'customer_id' => $row->customer_id,
                'sale_id' => $row->sale_id,
                'staff_id' => $row->staff_id,
                'staff_name' => $row->staff_name,
                'kind' => $complaint ? 'complaint' : 'review',
                'rating' => $rating !== null && $rating >= 1 && $rating <= 5 ? $rating : null,
                'message' => $message === '' ? null : mb_substr($message, 0, 500),
                'status' => 'new',
                'source' => 'link',
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            if ($complaint) {
                self::tellAboutComplaint((int) $id, self::staffWithPhone($row->staff_id, (string) ($row->staff_name ?? '')), $message, null, self::who($row->customer_id));
            }
        }));
    }

    /** A complaint is told to everyone who can act on it, the moment it is made. */
    /** Who is complaining, as the owner should read it: "Neema (0711000001)", or nothing when there is no client on it. */
    public static function who(mixed $customerId): string
    {
        if ($customerId === null) {
            return '';
        }
        $c = DB::table('inventory_customers')->where('id', $customerId)->first(['name', 'phone']);
        if ($c === null) {
            return '';
        }

        return trim($c->name . (trim((string) $c->phone) !== '' ? " ({$c->phone})" : ''));
    }

    /** The stylist's name with the number to ring, "Asha (0712345678)"; just the name when there is no number. */
    public static function staffWithPhone(?string $staffId, string $name = ''): string
    {
        $phone = $staffId === null || $staffId === '' ? '' : trim((string) User::query()->where('id', $staffId)->value('phone_number'));

        return trim($name . ($phone !== '' ? " ({$phone})" : ''));
    }

    /** The client is told sorry once the complaint has been put right. Quiet when there is no number or they opted out. */
    public static function apologise(object $feedback, ?Business $business): void
    {
        if ($feedback->customer_id === null) {
            return;
        }
        $client = DB::table('inventory_customers')->where('id', $feedback->customer_id)->first(['name', 'phone', 'sms_opt_out']);
        $phone = trim((string) ($client->phone ?? ''));
        if ($client === null || $phone === '' || (bool) ($client->sms_opt_out ?? false)) {
            return;
        }
        $first = ClientSegments::firstName((string) $client->name);
        $name = trim((string) ($business?->name ?? '')) ?: 'saluni yetu';
        $sw = ($first !== '' ? "Habari {$first}, " : '') . "tumeshughulikia lalamiko lako. Pole sana kwa usumbufu uliopata, tunakuahidi huduma bora zaidi. - {$name}";
        try {
            SmsService::sendFor($business, $phone, $sw);
        } catch (\Throwable) {
            // The complaint is settled either way.
        }
    }

    public static function tellAboutComplaint(int $id, string $about, string $message, ?string $exclude = null, string $client = ''): void
    {
        $parts = array_filter([$client, $about !== '' ? "huduma ya / served by {$about}" : '']);
        app(InventoryNotifier::class)->notifyByPermission(
            ['inv_view_reports'],
            'salon_complaint',
            'Malalamiko mapya / A new complaint',
            trim(implode(' · ', $parts) . ($parts === [] ? '' : ': ') . Str::limit($message, 80)),
            ['feedback_id' => $id],
            excludeUserId: $exclude,
        );
    }

    /**
     * The salon a token belongs to and its row; null when unknown, used or expired.
     *
     * @return array{0: User, 1: object}|null
     */
    private static function find(string $token): ?array
    {
        if (!Schema::hasTable('inventory_feedback_requests') || strlen($token) < 20) {
            return null;
        }
        // Nobody is signed in: the lookup itself must see every salon's links.
        $row = TenantContext::withoutScope(fn () => DB::table('inventory_feedback_requests')->where('token', $token)->first());
        if ($row === null || $row->used_at !== null || Carbon::parse($row->expires_at)->isPast() || $row->owner_id === null) {
            return null;
        }
        $owner = User::query()->where('id', $row->owner_id)->where('is_active', true)->first();

        return $owner === null ? null : [$owner, $row];
    }
}

<?php

namespace App\Support\Salon;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * The salon's units (vitengo). Every salon starts with the same six, made the first time they are asked for; the owner can add more,
 * rename the ones they added and switch any off except "general" (the salon as a whole, where anything without a unit is counted).
 * The rows are scoped to the business and the service by the database layer, like every inventory table.
 */
final class SalonDepartments
{
    public const GENERAL = 'general';

    /** The built-in units, in the order they are shown. */
    public const DEFAULTS = ['hair', 'nails', 'lashes', 'makeup', 'spa', self::GENERAL, self::SHOP, 'cashier'];

    /** The shop (duka): the goods the salon sells. An expense recorded in it is a cost of the goods, not of the services. */
    public const SHOP = 'shop';

    /** Their names, "sw / en", for anything the server writes itself (an export, a message). */
    public const NAMES = [
        'hair' => 'Nywele / Hair',
        'nails' => 'Kucha / Nails',
        'lashes' => 'Kope / Lashes',
        'makeup' => 'Makeup / Makeup',
        'spa' => 'Spa / Spa',
        'general' => 'Salon (jumla) / Salon (general)',
        'shop' => 'Duka / Shop',
        'cashier' => 'Keshia / Cashier',
    ];

    public static function available(): bool
    {
        return Schema::hasTable('inventory_departments');
    }

    /** Make the built-in units for this salon, once. */
    public static function ensure(): void
    {
        if (!self::available()) {
            return;
        }
        $have = DB::table('inventory_departments')->whereNotNull('code')->pluck('code')->all();
        foreach (self::DEFAULTS as $i => $code) {
            if (!in_array($code, $have, true)) {
                DB::table('inventory_departments')->insert([
                    'code' => $code, 'name' => null, 'sort_order' => ($i + 1) * 10, 'active' => true,
                    'created_at' => now(), 'updated_at' => now(),
                ]);
            }
        }
    }

    /** @return \Illuminate\Support\Collection<int, object> every unit, the switched-off ones too */
    public static function all()
    {
        self::ensure();

        return DB::table('inventory_departments')->orderBy('sort_order')->orderBy('id')->get(['id', 'code', 'name', 'sort_order', 'active']);
    }

    public static function generalId(): ?int
    {
        if (!self::available()) {
            return null;
        }
        self::ensure();
        $id = DB::table('inventory_departments')->where('code', self::GENERAL)->value('id');

        return $id === null ? null : (int) $id;
    }

    /** A unit as the apps read it. */
    public static function present(object $d): array
    {
        return [
            'id' => (int) $d->id,
            'code' => $d->code,
            'name' => $d->name,
            'label' => $d->code !== null ? (self::NAMES[$d->code] ?? $d->code) : (string) $d->name,
            'active' => (bool) $d->active,
            'built_in' => $d->code !== null,
        ];
    }
}

<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * The salon's lash and makeup work become two roles (lash_artist, makeup_artist), and a spa therapist joins them. The old joined
 * role (lash_makeup_artist) stays allowed: the people who have it keep it until the owner changes them. Widening an enum only adds
 * values, so nothing that exists changes. SQLite, which the tests run on, has no such enum.
 */
return new class extends Migration
{
    private const OLD = "'super_admin','admin','manager','operator','viewer','sales_officer','driver','landlord','caretaker','tenant','vendor',"
        . "'receptionist','cashier','hair_stylist','nail_technician','lash_makeup_artist','accountant','stock_manager','group_member'";

    private const NEW = self::OLD . ",'lash_artist','makeup_artist','spa_therapist'";

    public function up(): void
    {
        if (DB::getDriverName() !== 'sqlite') {
            DB::statement('ALTER TABLE users MODIFY COLUMN role ENUM(' . self::NEW . ") NOT NULL DEFAULT 'driver'");
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() !== 'sqlite') {
            // Those people go back to the joined role (lashes and makeup) or, for spa, a plain viewer.
            DB::table('users')->whereIn('role', ['lash_artist', 'makeup_artist'])->update(['role' => 'lash_makeup_artist']);
            DB::table('users')->where('role', 'spa_therapist')->update(['role' => 'viewer']);
            DB::statement('ALTER TABLE users MODIFY COLUMN role ENUM(' . self::OLD . ") NOT NULL DEFAULT 'driver'");
        }
    }
};

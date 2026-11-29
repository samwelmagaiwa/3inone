<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Groups (Vikundi): a leader's own permissions. The office still gives its usual rights; the Mwenyekiti or the business owner may add
 * rights to one leader (extra_rights) or take some of the office's rights from them (removed_rights). Both are JSON lists of right names,
 * empty by default, so every leader keeps exactly the office's rights until someone chooses otherwise. Additive and re-runnable.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('group_members', function (Blueprint $table) {
            if (!Schema::hasColumn('group_members', 'extra_rights')) {
                $table->json('extra_rights')->nullable();
            }
            if (!Schema::hasColumn('group_members', 'removed_rights')) {
                $table->json('removed_rights')->nullable();
            }
        });
    }

    public function down(): void
    {
        foreach (['extra_rights', 'removed_rights'] as $c) {
            if (Schema::hasColumn('group_members', $c)) {
                Schema::table('group_members', fn (Blueprint $table) => $table->dropColumn($c));
            }
        }
    }
};

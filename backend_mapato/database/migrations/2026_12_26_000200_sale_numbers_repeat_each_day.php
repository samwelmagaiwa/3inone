<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * A salon's sale number is the day's count (01, 02, 03 ...) and comes back every day, so it cannot be unique any more: the
     * (owner_id, service, number) unique index becomes a plain one. The sale's id stays the key; nothing is deleted or rewritten.
     */
    public function up(): void
    {
        if (!Schema::hasIndex('inventory_sales', 'inv_sales_owner_number_unique')) {
            return;
        }
        Schema::table('inventory_sales', function (Blueprint $t) {
            $t->dropUnique('inv_sales_owner_number_unique');
            $t->index(['owner_id', 'service', 'number'], 'inv_sales_owner_number_idx');
        });
    }

    public function down(): void
    {
        Schema::table('inventory_sales', function (Blueprint $t) {
            $t->dropIndex('inv_sales_owner_number_idx');
        });
    }
};

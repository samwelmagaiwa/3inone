<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The salon's units (vitengo): hair, nails, lashes, makeup, spa and the salon as a whole, plus any the owner adds. Each expense is
 * recorded against one, and each service or product belongs to one, so the owner sees what each unit brought in, spent and earned.
 * Additive only: nullable columns, a new table. Nothing recorded before changes (no unit = the salon as a whole).
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('inventory_departments')) {
            Schema::create('inventory_departments', function (Blueprint $table) {
                $table->id();
                $table->uuid('owner_id')->nullable()->index();
                $table->string('service', 20)->default('salon')->index();
                // the built-in ones (hair, nails, lashes, makeup, spa, general): named in the app's language; null = one the owner added
                $table->string('code', 20)->nullable();
                $table->string('name', 60)->nullable();
                $table->unsignedSmallInteger('sort_order')->default(0);
                $table->boolean('active')->default(true);
                $table->timestamps();
                $table->unique(['owner_id', 'service', 'code']);
            });
        }
        foreach (['inventory_expenses', 'inventory_products'] as $table) {
            if (!Schema::hasColumn($table, 'department_id')) {
                Schema::table($table, function (Blueprint $t) {
                    $t->unsignedBigInteger('department_id')->nullable()->index();
                });
            }
        }
    }

    public function down(): void
    {
        foreach (['inventory_expenses', 'inventory_products'] as $table) {
            if (Schema::hasColumn($table, 'department_id')) {
                Schema::table($table, function (Blueprint $t) {
                    $t->dropIndex(['department_id']);
                    $t->dropColumn('department_id');
                });
            }
        }
        Schema::dropIfExists('inventory_departments');
    }
};

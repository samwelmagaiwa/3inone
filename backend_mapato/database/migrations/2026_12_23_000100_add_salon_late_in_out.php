<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Late in/out: a few salon services (Nywele ya mkono, Kutinda nyusi, Kuchambua ...) are not the business's money. What they
     * bring in is collected apart and given to the staff who come in early or leave late. A service is marked as one on its
     * form; the till keeps those lines out of the sale (so no sales figure, report or SMS of the business counts them) and
     * writes them here, per staff member; what is paid to the staff out of it is kept here too, never as an expense.
     *
     * Each step checks first (MySQL has no transactional DDL).
     */
    public function up(): void
    {
        if (Schema::hasTable('inventory_products') && !Schema::hasColumn('inventory_products', 'late_in_out')) {
            Schema::table('inventory_products', function (Blueprint $table) {
                $table->boolean('late_in_out')->default(false);
            });
        }

        if (!Schema::hasTable('inventory_late_entries')) {
            Schema::create('inventory_late_entries', function (Blueprint $table) {
                $table->id();
                $table->uuid('owner_id')->nullable()->index();
                $table->string('service', 20)->default('salon')->index();
                $table->unsignedBigInteger('branch_id')->nullable()->index();
                // The visit's normal sale when the client also had other services or goods (null when there was none).
                $table->unsignedBigInteger('sale_id')->nullable()->index();
                // One reference per visit at the till (L-YYYYMMDD-id), shared by its lines.
                $table->string('number', 40)->index();
                $table->unsignedBigInteger('product_id')->index();
                $table->string('product_name', 160)->nullable();
                $table->uuid('staff_id')->nullable()->index();
                $table->string('staff_name', 120)->nullable();
                $table->unsignedInteger('quantity')->default(1);
                $table->decimal('unit_price', 14, 2)->default(0);
                $table->decimal('amount', 14, 2)->default(0);
                $table->unsignedBigInteger('customer_id')->nullable()->index();
                $table->string('customer_name', 120)->nullable();
                $table->string('customer_phone', 30)->nullable();
                $table->string('method', 30)->default('cash');
                $table->uuid('created_by')->nullable();
                $table->timestamp('cancelled_at')->nullable();
                $table->uuid('cancelled_by')->nullable();
                $table->string('cancel_reason', 160)->nullable();
                $table->timestamps();
                $table->index('created_at');
            });
        }

        if (!Schema::hasTable('inventory_late_payments')) {
            Schema::create('inventory_late_payments', function (Blueprint $table) {
                $table->id();
                $table->uuid('owner_id')->nullable()->index();
                $table->string('service', 20)->default('salon')->index();
                $table->uuid('staff_id')->index();
                $table->string('staff_name', 120)->nullable();
                $table->decimal('amount', 14, 2);
                $table->date('paid_on')->index();
                $table->string('method', 30)->default('cash');
                $table->string('reference', 60)->nullable();
                $table->string('note', 160)->nullable();
                $table->uuid('created_by')->nullable();
                $table->timestamps();
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('inventory_late_payments');
        Schema::dropIfExists('inventory_late_entries');
        if (Schema::hasTable('inventory_products') && Schema::hasColumn('inventory_products', 'late_in_out')) {
            Schema::table('inventory_products', function (Blueprint $table) {
                $table->dropColumn('late_in_out');
            });
        }
    }
};

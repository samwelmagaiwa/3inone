<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Each service (Shop, Salon, Groups, Rental, Transport) can have its own plan packages, or use the package of another service.
     *
     * The prices that exist today become the "common" list (service = 'all'): old apps keep reading it, and a service with no
     * list of its own falls back to it. A row now says "this service, this plan, paid for this many months, costs this much".
     * `plan_price_sharing` says which service takes its prices from another one.
     *
     * Re-runnable (MySQL has no transactional DDL).
     */
    public function up(): void
    {
        if (!Schema::hasColumn('plan_prices', 'service')) {
            Schema::table('plan_prices', function (Blueprint $table) {
                $table->string('service', 24)->default('all')->after('id');
            });
        }

        // the old unique (plan, months) becomes (service, plan, months)
        if (collect(Schema::getIndexes('plan_prices'))->contains(fn ($i) => $i['name'] === 'plan_prices_plan_months_unique')) {
            Schema::table('plan_prices', function (Blueprint $table) {
                $table->dropUnique('plan_prices_plan_months_unique');
            });
        }
        if (!collect(Schema::getIndexes('plan_prices'))->contains(fn ($i) => $i['name'] === 'plan_prices_service_plan_months_unique')) {
            Schema::table('plan_prices', function (Blueprint $table) {
                $table->unique(['service', 'plan', 'months'], 'plan_prices_service_plan_months_unique');
            });
        }

        if (!Schema::hasTable('plan_price_sharing')) {
            Schema::create('plan_price_sharing', function (Blueprint $table) {
                $table->string('service', 24)->primary();
                $table->string('source', 24);
                $table->timestamps();
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('plan_price_sharing');
        // the per-service rows cannot live in the old shape: keep only the common list
        \Illuminate\Support\Facades\DB::table('plan_prices')->where('service', '!=', 'all')->delete();
        if (collect(Schema::getIndexes('plan_prices'))->contains(fn ($i) => $i['name'] === 'plan_prices_service_plan_months_unique')) {
            Schema::table('plan_prices', function (Blueprint $table) {
                $table->dropUnique('plan_prices_service_plan_months_unique');
            });
        }
        if (Schema::hasColumn('plan_prices', 'service')) {
            Schema::table('plan_prices', function (Blueprint $table) {
                $table->dropColumn('service');
            });
        }
        if (!collect(Schema::getIndexes('plan_prices'))->contains(fn ($i) => $i['name'] === 'plan_prices_plan_months_unique')) {
            Schema::table('plan_prices', function (Blueprint $table) {
                $table->unique(['plan', 'months'], 'plan_prices_plan_months_unique');
            });
        }
    }
};

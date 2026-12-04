<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Groups (Vikundi), from the chairperson's suggestions:
 *  - group_years: the group's books closed year by year. Closing a year keeps its figures (a summary for the group and each member) and
 *    stops anything new being recorded on a day inside it; the next year is then the open one. Only the latest closed year can be
 *    opened again (by the business owner, with the reason).
 *  - group_benefit_requests.dependant_id: the registered dependant a request for help is for (none = the member themself, or an older
 *    request typed by name).
 * Additive and re-runnable; group_years carries owner_id and is in TenantTables::GROUPS.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('group_years')) {
            Schema::create('group_years', function (Blueprint $table) {
                $table->id();
                $table->uuid('owner_id')->index();
                $table->unsignedSmallInteger('year');
                $table->string('status', 12)->default('closed'); // closed | open (opened again)
                $table->json('summary')->nullable();
                $table->string('note', 255)->nullable();
                $table->uuid('closed_by')->nullable();
                $table->timestamp('closed_at')->nullable();
                $table->uuid('reopened_by')->nullable();
                $table->timestamp('reopened_at')->nullable();
                $table->string('reopen_reason', 255)->nullable();
                $table->timestamps();
                $table->unique(['owner_id', 'year']);
            });
        }
        if (!Schema::hasColumn('group_benefit_requests', 'dependant_id')) {
            Schema::table('group_benefit_requests', function (Blueprint $table) {
                $table->unsignedBigInteger('dependant_id')->nullable();
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('group_years');
        if (Schema::hasColumn('group_benefit_requests', 'dependant_id')) {
            Schema::table('group_benefit_requests', fn (Blueprint $table) => $table->dropColumn('dependant_id'));
        }
    }
};

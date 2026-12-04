<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Sale numbers restart at 01 every day inside each business (S-20261205-01), so two businesses now share the same number on the same
     * day: the unique index moves from number alone to (owner_id, service, number): a business that runs two services counts each one's clients on its own. Nothing is deleted or rewritten; every existing number stays.
     */
    public function up(): void
    {
        $global = $this->globalIndex();
        $perBusiness = $this->hasPerBusinessIndex();
        Schema::table('inventory_sales', function (Blueprint $t) use ($global, $perBusiness) {
            if (!$perBusiness) {
                $t->unique(['owner_id', 'service', 'number'], 'inv_sales_owner_number_unique');
            }
            if ($global !== null) {
                $t->dropUnique($global);
                $t->index('number'); // lookups by number (a scanned receipt) stay fast
            }
        });
    }

    public function down(): void
    {
        Schema::table('inventory_sales', function (Blueprint $t) {
            $t->dropUnique('inv_sales_owner_number_unique');
        });
        // (the single-column index is not put back: with per-day numbers two businesses may now hold the same value)
        Schema::table('inventory_sales', function (Blueprint $t) {
            $t->index('number');
        });
    }

    private function globalIndex(): ?string
    {
        foreach (Schema::getIndexes('inventory_sales') as $index) {
            if ($index['unique'] && $index['columns'] === ['number']) {
                return $index['name'];
            }
        }

        return null;
    }

    private function hasPerBusinessIndex(): bool
    {
        foreach (Schema::getIndexes('inventory_sales') as $index) {
            if ($index['unique'] && $index['columns'] === ['owner_id', 'service', 'number']) {
                return true;
            }
        }

        return false;
    }
};

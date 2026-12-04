<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * The reports right held the dashboard, the salon's service / goods details pages and the monthly report too; each is its own
 * switch now (2026-12-04). Nobody gains or loses anything: whoever was given the reports by hand is given the three as well, and
 * whoever had the reports taken back has the three taken back as well (roles start with all four, see User::$INV_ROLE_DEFAULTS).
 */
return new class extends Migration
{
    private const OLD = 'inv_view_reports';

    private const NEW = ['inv_view_dashboard', 'inv_view_kind_details', 'inv_view_monthly_report'];

    public function up(): void
    {
        DB::table('users')->where(fn ($q) => $q->where('permissions', 'like', '%' . self::OLD . '%')->orWhere('denied_permissions', 'like', '%' . self::OLD . '%'))
            ->orderBy('id')->select(['id', 'permissions', 'denied_permissions'])->chunk(200, function ($users) {
                foreach ($users as $u) {
                    $update = [];
                    foreach (['permissions', 'denied_permissions'] as $col) {
                        $list = json_decode((string) $u->{$col}, true);
                        if (is_array($list) && in_array(self::OLD, $list, true)) {
                            $update[$col] = json_encode(array_values(array_unique(array_merge($list, self::NEW))));
                        }
                    }
                    if ($update) {
                        DB::table('users')->where('id', $u->id)->update($update);
                    }
                }
            });
    }

    public function down(): void
    {
        DB::table('users')->where(fn ($q) => $q->where('permissions', 'like', '%inv_view_dashboard%')->orWhere('denied_permissions', 'like', '%inv_view_dashboard%'))
            ->orderBy('id')->select(['id', 'permissions', 'denied_permissions'])->chunk(200, function ($users) {
                foreach ($users as $u) {
                    $update = [];
                    foreach (['permissions', 'denied_permissions'] as $col) {
                        $list = json_decode((string) $u->{$col}, true);
                        if (is_array($list)) {
                            $update[$col] = json_encode(array_values(array_diff($list, self::NEW)));
                        }
                    }
                    DB::table('users')->where('id', $u->id)->update($update);
                }
            });
    }
};

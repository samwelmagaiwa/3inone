<?php

namespace App\Support\Salon;

use App\Models\User;

/**
 * Who may do what in a salon, in one place. It is decided by the person's PERMISSIONS (the role's own plus whatever the
 * owner added for that person on the access-rights screen), exactly as in the other services, never by the role's name.
 */
final class SalonAccess
{
    /**
     * Sees the business's money and everyone's work (reports, takings, pay, the cashbook, the books). By default the owner
     * and the accountant: whoever holds the "reports" right.
     */
    public static function isManager(User $user): bool
    {
        // someone who keeps the books, not one who does the work: any of the office rights (the reports switch alone used to decide,
        // so taking the reports away from an accountant took every office page with it)
        if ($user->seesAllAccounts()) {
            return true;
        }
        foreach (['inv_view_reports', 'inv_view_dashboard', 'inv_view_kind_details', 'inv_view_monthly_report', 'inv_manage_settings'] as $right) {
            if ($user->hasInventoryPermission($right)) {
                return true;
            }
        }

        return false;
    }

    /** Sets the salon up (branches, loyalty, vouchers, messages, online booking). By default the owner: the "settings" right. */
    public static function canConfigure(User $user): bool
    {
        return $user->seesAllAccounts() || $user->hasInventoryPermission('inv_manage_settings');
    }

    /** Does this person hold this section's own right? (The platform owner always does.) */
    public static function can(User $user, string $right): bool
    {
        return $user->seesAllAccounts() || $user->hasInventoryPermission($right);
    }

    /** May see the profit and what staff are paid: a right of its own, so the owner can show the takings without showing the profit. */
    public static function seesProfit(User $user): bool
    {
        return self::can($user, 'inv_salon_profit');
    }

    /** Sets other people's working days and days off. */
    public static function canSchedule(User $user): bool
    {
        return self::can($user, 'inv_salon_schedule');
    }

    /** Hair stylists, nail technicians, lash and makeup artists: they see only their own diary, results and pay. */
    public static function isStylist(User $user): bool
    {
        return in_array(strtolower((string) $user->role), User::STYLIST_ROLES, true);
    }
}

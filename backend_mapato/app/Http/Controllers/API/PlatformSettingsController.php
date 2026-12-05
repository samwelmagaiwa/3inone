<?php

namespace App\Http\Controllers\API;

use App\Http\Controllers\Controller;
use App\Services\Inventory\AuditTrail;
use App\Support\PlatformSettings;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;

/**
 * The platform's own settings, for the super admin: the phone numbers people pay to (shown in the plan banner and in the reminder texts),
 * the days of a trial and of grace, and whether a business that has not paid is held back. Changing whether unpaid businesses are held back
 * needs the super admin's password. Every change is written to the audit trail.
 */
class PlatformSettingsController extends Controller
{
    public function __construct(private readonly AuditTrail $audit)
    {
    }

    public function show(): JsonResponse
    {
        return response()->json(['data' => $this->payload()]);
    }

    public function update(Request $request): JsonResponse
    {
        $data = $request->validate([
            'contact_phone' => 'sometimes|nullable|string|max:80',
            'trial_days' => 'sometimes|nullable|integer|min:0|max:365',
            'grace_days' => 'sometimes|nullable|integer|min:0|max:90',
            'enforce' => 'sometimes|nullable|boolean',
            'password' => 'nullable|string|max:255',
        ]);

        // Holding back (or letting go of) the businesses that have not paid is the heaviest switch here: the super admin's password first.
        $changesEnforce = array_key_exists('enforce', $data) && $data['enforce'] !== null && (bool) $data['enforce'] !== (bool) config('billing.enforce');
        if ($changesEnforce && !Hash::check((string) ($data['password'] ?? ''), (string) $request->user()->password)) {
            return response()->json([
                'message' => 'Nenosiri si sahihi. / The password is wrong.',
                'errors' => ['password' => ['Nenosiri si sahihi. / The password is wrong.']],
            ], 422);
        }

        $before = array_map(fn ($s) => $s['value'], PlatformSettings::current());
        $changes = array_intersect_key($data, PlatformSettings::CONFIG);
        // an empty phone box clears the saved value
        if (array_key_exists('contact_phone', $changes) && trim((string) $changes['contact_phone']) === '') {
            $changes['contact_phone'] = null;
        }
        PlatformSettings::save($changes);
        $after = array_map(fn ($s) => $s['value'], PlatformSettings::current());

        if ($before !== $after) {
            $this->audit->record($request, 'platform', null, 'settings_changed', $before, $after, "{$request->user()->name} changed the platform settings");
        }

        return response()->json(['message' => 'Saved', 'data' => $this->payload()]);
    }

    /** @return array<string, mixed> */
    private function payload(): array
    {
        $now = PlatformSettings::current();

        return [
            'contact_phone' => (string) $now['contact_phone']['value'],
            'trial_days' => (int) $now['trial_days']['value'],
            'grace_days' => (int) $now['grace_days']['value'],
            'enforce' => (bool) $now['enforce']['value'],
            // which of them were set here (the others still come from the server's own file)
            'saved' => array_keys(array_filter($now, fn ($s) => $s['saved'])),
        ];
    }
}

<?php

namespace App\Http\Controllers\API\Inventory;

use App\Support\Salon\SalonAccess;
use App\Support\Salon\SalonDepartments;
use App\Support\Salon\SalonFinance;
use App\Support\Salon\SalonKindDetails;
use App\Support\Tenancy\TenantContext;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;
use OpenApi\Attributes as OA;

/**
 * The salon's units (vitengo): hair, nails, lashes, makeup, spa, the salon as a whole, and any the owner adds.
 *
 *   GET  /inventory/salon/departments                 the units (anyone who records expenses or services needs the list)
 *   POST /inventory/salon/departments                 add one (the owner: settings right)
 *   PUT  /inventory/salon/departments/{id}            rename one the owner added, switch one off / on ("general" always stays)
 *   POST /inventory/salon/departments/{id}/assign     put many services / products in it at once (products right)
 *   GET  /inventory/salon/departments/report          what each unit brought in, cost and earned (the money right; profit needs its own)
 *   GET  /inventory/salon/kind-details                everything about the services, or the goods, in a period (reports right)
 */
class SalonDepartmentController extends Controller
{
    private function salonOnly(): void
    {
        abort_unless(TenantContext::service() === 'salon' && SalonDepartments::available(), 404, 'Vitengo ni vya salon tu. / Units are for the salon only.');
    }

    #[OA\Get(path: '/inventory/salon/departments', summary: 'The salon\'s units (hair, nails, spa ...)', security: [['bearerAuth' => []]], tags: ['Inventory / Salon'], responses: [new OA\Response(response: 200, description: 'Success')])]
    public function index(Request $request): JsonResponse
    {
        $this->salonOnly();
        $all = $request->boolean('all');

        return response()->json(['data' => SalonDepartments::all()
            ->filter(fn ($d) => $all || (bool) $d->active)
            ->map(fn ($d) => SalonDepartments::present($d))->values()]);
    }

    #[OA\Post(path: '/inventory/salon/departments', summary: 'Add a unit', security: [['bearerAuth' => []]], tags: ['Inventory / Salon'], responses: [new OA\Response(response: 201, description: 'Created')])]
    public function store(Request $request): JsonResponse
    {
        $this->salonOnly();
        $data = $request->validate(['name' => 'required|string|min:2|max:60']);
        $name = trim(preg_replace('/\s+/', ' ', $data['name']));
        abort_if($this->taken($name), 422, 'Kitengo hicho tayari kipo. / That unit already exists.');
        abort_if(DB::table('inventory_departments')->count() >= 40, 422, 'Vitengo vimezidi (40). / Too many units (40).');

        $id = DB::table('inventory_departments')->insertGetId([
            'code' => null, 'name' => $name, 'active' => true,
            'sort_order' => (int) DB::table('inventory_departments')->max('sort_order') + 10,
            'created_at' => now(), 'updated_at' => now(),
        ]);

        return response()->json(['data' => SalonDepartments::present(DB::table('inventory_departments')->find($id))], 201);
    }

    #[OA\Put(path: '/inventory/salon/departments/{id}', summary: 'Rename a unit the owner added, or switch a unit off / on', security: [['bearerAuth' => []]], tags: ['Inventory / Salon'], parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'integer'))], responses: [new OA\Response(response: 200, description: 'Saved')])]
    public function update(Request $request, int $id): JsonResponse
    {
        $this->salonOnly();
        $d = DB::table('inventory_departments')->find($id);
        abort_if($d === null, 404, 'Hakipo. / Not found.');
        $data = $request->validate(['name' => 'sometimes|string|min:2|max:60', 'active' => 'sometimes|boolean']);

        $update = [];
        if (array_key_exists('name', $data)) {
            // the built-in ones are named by the app in each language
            abort_if($d->code !== null, 422, 'Jina la kitengo cha msingi halibadilishwi. / A built-in unit cannot be renamed.');
            $name = trim(preg_replace('/\s+/', ' ', $data['name']));
            abort_if($this->taken($name, $id), 422, 'Kitengo hicho tayari kipo. / That unit already exists.');
            $update['name'] = $name;
        }
        if (array_key_exists('active', $data)) {
            // the salon as a whole is where everything without a unit is counted: it can never go
            abort_if($d->code === SalonDepartments::GENERAL && !$data['active'], 422, 'Salon (jumla) haiwezi kuzimwa. / The salon as a whole cannot be switched off.');
            $update['active'] = (bool) $data['active'];
        }
        if ($update) {
            DB::table('inventory_departments')->where('id', $id)->update($update + ['updated_at' => now()]);
        }

        return response()->json(['data' => SalonDepartments::present(DB::table('inventory_departments')->find($id))]);
    }

    #[OA\Post(path: '/inventory/salon/departments/{id}/assign', summary: 'Put many services / products in a unit at once', security: [['bearerAuth' => []]], tags: ['Inventory / Salon'], parameters: [new OA\Parameter(name: 'id', in: 'path', required: true, schema: new OA\Schema(type: 'integer'))], responses: [new OA\Response(response: 200, description: 'Saved')])]
    public function assign(Request $request, int $id): JsonResponse
    {
        $this->salonOnly();
        $d = DB::table('inventory_departments')->where('id', $id)->where('active', true)->first();
        abort_if($d === null, 404, 'Kitengo hakipo. / Unit not found.');
        $data = $request->validate(['product_ids' => 'required|array|min:1|max:1000', 'product_ids.*' => 'integer']);

        // only this business's own items (the database layer adds the business to the statement)
        $n = DB::table('inventory_products')->whereIn('id', array_unique(array_map('intval', $data['product_ids'])))
            ->update(['department_id' => $id, 'updated_at' => now()]);

        return response()->json(['data' => ['updated' => $n, 'department' => SalonDepartments::present($d)]]);
    }

    #[OA\Get(path: '/inventory/salon/departments/report', summary: 'What each unit brought in, cost and earned (default: this month)', security: [['bearerAuth' => []]], tags: ['Inventory / Salon'], responses: [new OA\Response(response: 200, description: 'Success')])]
    public function report(Request $request): JsonResponse
    {
        $this->salonOnly();
        abort_unless(SalonAccess::isManager($request->user()), 403, 'Ni mmiliki au mhasibu tu anayeweza kuona hii. / Only the owner or the accountant can see this.');
        $data = $request->validate(['from' => 'nullable|date', 'to' => 'nullable|date|after_or_equal:from']);
        $today = Carbon::now('Africa/Dar_es_Salaam')->startOfDay();
        $from = isset($data['from']) ? Carbon::parse($data['from']) : $today->copy()->startOfMonth();
        $to = isset($data['to']) ? Carbon::parse($data['to']) : $today;

        $report = SalonFinance::byDepartment($from, $to, \App\Support\Salon\SalonBranch::selected($request));

        // the profit, the costs and what staff are paid are a right of their own: without it, what came in and what was spent
        return response()->json(['data' => SalonAccess::seesProfit($request->user())
            ? $report + ['profit_hidden' => false]
            : SalonFinance::withoutProfit($report, ['cost', 'profit', 'net_profit']) + ['profit_hidden' => true]]);
    }

    /**
     * GET /inventory/salon/kind-details?kind=services|goods&from&to: everything about the salon's services or its goods in the period
     * (the web's "All service details" and "All goods details" pages). See SalonKindDetails. The cost and profit of goods are the
     * owner's: without the profit right they are left out.
     */
    #[OA\Get(path: '/inventory/salon/kind-details', summary: 'All about the salon services or goods in a period', security: [['bearerAuth' => []]], tags: ['Inventory / Salon'], responses: [new OA\Response(response: 200, description: 'Success')])]
    public function kindDetails(Request $request): JsonResponse
    {
        $this->salonOnly();
        abort_unless(SalonAccess::isManager($request->user()), 403, 'Ni mmiliki au mhasibu tu anayeweza kuona hii. / Only the owner or the accountant can see this.');
        $data = $request->validate([
            'kind' => 'required|in:' . implode(',', SalonKindDetails::KINDS),
            'from' => 'nullable|date_format:Y-m-d',
            'to' => 'nullable|date_format:Y-m-d|after_or_equal:from',
        ]);
        $today = Carbon::now('Africa/Dar_es_Salaam')->startOfDay();
        $from = isset($data['from']) ? Carbon::parse($data['from']) : $today->copy()->startOfMonth();
        $to = isset($data['to']) ? Carbon::parse($data['to']) : $today;
        abort_if($from->diffInDays($to) > 400, 422, 'Chagua muda usiozidi mwaka mmoja. / Pick at most a year.');

        $report = SalonKindDetails::build($data['kind'], $from, $to, \App\Support\Salon\SalonBranch::selected($request));

        return response()->json(['data' => SalonAccess::seesProfit($request->user())
            ? $report + ['profit_hidden' => false]
            : SalonFinance::withoutProfit($report, SalonKindDetails::OWNER_KEYS)]);
    }

    private function taken(string $name, ?int $except = null): bool
    {
        $lower = mb_strtolower($name);
        foreach (SalonDepartments::all() as $d) {
            if ($except !== null && (int) $d->id === $except) {
                continue;
            }
            $names = $d->code !== null ? array_map('trim', explode('/', SalonDepartments::NAMES[$d->code] ?? '')) : [(string) $d->name];
            foreach ($names as $n) {
                if (mb_strtolower($n) === $lower) {
                    return true;
                }
            }
        }

        return false;
    }
}

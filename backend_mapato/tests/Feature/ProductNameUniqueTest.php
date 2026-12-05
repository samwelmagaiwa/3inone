<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** One name, one item: letter case and stray spaces do not make a different product. */
class ProductNameUniqueTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();
        $this->owner = $this->givenServices(User::factory()->create(['role' => 'admin', 'is_active' => true]), 'inventory');
    }

    private function api(string $method, string $uri, array $body = [])
    {
        $token = $this->owner->createToken('test')->plainTextToken;
        $this->app['auth']->forgetGuards();

        return $this->withHeader('Authorization', "Bearer {$token}")->json($method, $uri, $body);
    }

    private function body(string $name): array
    {
        return ['name' => $name, 'cost_price' => 500, 'selling_price' => 800, 'quantity' => 4, 'min_stock' => 1, 'status' => 'active'];
    }

    public function test_the_same_name_in_other_letters_or_with_spaces_is_refused(): void
    {
        $this->api('POST', '/api/inventory/products', $this->body('Tressa afro gel 225g'))->assertCreated();

        $this->api('POST', '/api/inventory/products', $this->body('TRESSA AFRO GEL 225G'))->assertStatus(422)->assertJsonValidationErrors('name');
        $this->api('POST', '/api/inventory/products', $this->body('  tressa afro  gel 225g '))->assertStatus(422);
        $this->api('POST', '/api/inventory/products', $this->body('Tressa afro gel 60g'))->assertCreated();
    }

    public function test_renaming_to_a_taken_name_is_refused_but_saving_its_own_name_is_fine(): void
    {
        $a = $this->api('POST', '/api/inventory/products', $this->body('Gel A'))->assertCreated()->json('data.id');
        $b = $this->api('POST', '/api/inventory/products', $this->body('Gel B'))->assertCreated()->json('data.id');

        $this->api('PUT', "/api/inventory/products/{$b}", ['name' => 'GEL a'])->assertStatus(422)->assertJsonValidationErrors('name');
        $this->api('PUT', "/api/inventory/products/{$a}", ['name' => 'GEL A'])->assertOk();
    }
}

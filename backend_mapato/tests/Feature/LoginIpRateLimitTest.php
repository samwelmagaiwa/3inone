<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\RateLimiter;
use Tests\TestCase;

/** Guessing passwords for many different e-mails from ONE address is stopped, not only many guesses for one e-mail. */
class LoginIpRateLimitTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        RateLimiter::clear('login');
    }

    public function test_one_address_trying_many_emails_is_stopped(): void
    {
        $last = 0;
        for ($i = 1; $i <= 45; $i++) {
            $last = $this->postJson('/api/auth/login', ['email' => "person{$i}@example.test", 'password' => 'wrong-pass'])->status();
            if ($last === 429) {
                break;
            }
        }

        $this->assertSame(429, $last, 'after 40 tries from one address the next is refused');
        $this->assertLessThanOrEqual(41, $i);
    }

    public function test_one_email_is_still_limited_on_its_own(): void
    {
        $status = 0;
        for ($i = 1; $i <= 12; $i++) {
            $status = $this->postJson('/api/auth/login', ['email' => 'same@example.test', 'password' => 'wrong-pass'])->status();
        }

        $this->assertSame(429, $status);
    }
}

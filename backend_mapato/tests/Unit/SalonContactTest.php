<?php

namespace Tests\Unit;

use App\Models\Business;
use App\Support\Salon\SalonContact;
use PHPUnit\Framework\TestCase;

/** The salon's number under every text to its clients: "Kwa mawasiliano zaidi: +255 789 774 114" (2026-12-04, Mary's Beauty Empire). */
class SalonContactTest extends TestCase
{
    private function business(?string $phone): Business
    {
        return (new Business())->forceFill(['phone' => $phone]);
    }

    public function test_the_number_is_written_the_way_people_read_it(): void
    {
        $this->assertSame('+255 789 774 114', SalonContact::pretty('0789774114'));
        $this->assertSame('+255 789 774 114', SalonContact::pretty('+255789774114'));
        $this->assertSame('+255 789 774 114', SalonContact::pretty('255 789 774 114'));
        $this->assertSame('+1 555 0100', SalonContact::pretty('+1 555 0100'));
    }

    public function test_the_line_goes_under_the_text_and_above_a_closing_link(): void
    {
        $b = $this->business('0789774114');
        $this->assertSame("Habari Neema, karibu!\nKwa mawasiliano zaidi: +255 789 774 114", SalonContact::add('Habari Neema, karibu!', $b));
        $this->assertSame(
            "Asante Neema! Karibu tena!\nKwa mawasiliano zaidi: +255 789 774 114\n\nTupe maoni yako: https://x.test/f/abc",
            SalonContact::add("Asante Neema! Karibu tena!\n\nTupe maoni yako: https://x.test/f/abc", $b)
        );
    }

    public function test_no_number_on_the_profile_or_already_in_the_text_changes_nothing(): void
    {
        $this->assertSame('Habari!', SalonContact::add('Habari!', $this->business(null)));
        $this->assertSame('Habari!', SalonContact::add('Habari!', null));
        $this->assertSame('Tupigie 0789 774 114', SalonContact::add('Tupigie 0789 774 114', $this->business('0789774114')));
    }
}

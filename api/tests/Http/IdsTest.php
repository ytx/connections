<?php
declare(strict_types=1);

namespace Tests\Http;

use App\Http\HttpError;
use App\Http\Ids;
use PHPUnit\Framework\TestCase;

final class IdsTest extends TestCase
{
    public function testPositiveAcceptsPositiveIntegers(): void
    {
        $this->assertSame(1, Ids::positive(1));
        $this->assertSame(42, Ids::positive(42));
        $this->assertSame(PHP_INT_MAX, Ids::positive(PHP_INT_MAX));
    }

    public function testPositiveAcceptsDigitStrings(): void
    {
        $this->assertSame(1, Ids::positive('1'));
        $this->assertSame(1234567890, Ids::positive('1234567890'));
        $this->assertSame(PHP_INT_MAX, Ids::positive((string) PHP_INT_MAX));
    }

    public function testPositiveRejectsLeadingZero(): void
    {
        $this->assertNull(Ids::positive('01'));
        $this->assertNull(Ids::positive('00'));
    }

    public function testPositiveRejectsDecimalText(): void
    {
        $this->assertNull(Ids::positive('1.0'));
        $this->assertNull(Ids::positive('1e1'));
        $this->assertNull(Ids::positive('0x1'));
    }

    public function testPositiveRejectsSpaces(): void
    {
        $this->assertNull(Ids::positive(' 1'));
        $this->assertNull(Ids::positive('1 '));
        $this->assertNull(Ids::positive("1\n"));
    }

    public function testPositiveRejectsNegativeAndZero(): void
    {
        $this->assertNull(Ids::positive(-1));
        $this->assertNull(Ids::positive('-1'));
        $this->assertNull(Ids::positive(0));
        $this->assertNull(Ids::positive('0'));
        $this->assertNull(Ids::positive('+1'));
    }

    public function testPositiveRejectsDigitsBeyondIntMax(): void
    {
        $this->assertNull(Ids::positive('9223372036854775808'));   // PHP_INT_MAX + 1
        $this->assertNull(Ids::positive('12345678901234567890'));
        $this->assertNull(Ids::positive(str_repeat('9', 40)));
    }

    public function testPositiveRejectsOtherTypes(): void
    {
        $this->assertNull(Ids::positive(null));
        $this->assertNull(Ids::positive(''));
        $this->assertNull(Ids::positive('abc'));
        $this->assertNull(Ids::positive(1.0));
        $this->assertNull(Ids::positive(true));
        $this->assertNull(Ids::positive(['1']));
    }

    public function testPathReturnsId(): void
    {
        $this->assertSame(7, Ids::path('7'));
    }

    public function testPathThrows404(): void
    {
        foreach (['', '0', '01', 'abc', '-1', '1.0', ' 1', '9223372036854775808'] as $raw) {
            try {
                Ids::path($raw);
                $this->fail("例外が出ない: '$raw'");
            } catch (HttpError $e) {
                $this->assertSame(404, $e->status);
                $this->assertSame('NOT_FOUND', $e->errorCode);
            }
        }
    }
}

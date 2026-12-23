<?php
declare(strict_types=1);

namespace Tests\Net;

use App\Net\HttpFetch;
use PHPUnit\Framework\TestCase;

final class HttpFetchTest extends TestCase
{
    public function testMaxAgeIsParsed(): void
    {
        $this->assertSame(19283, HttpFetch::maxAge(["HTTP/2 200\r\n", "Cache-Control: public, max-age=19283, must-revalidate\r\n"]));
        $this->assertSame(5, HttpFetch::maxAge(['cache-control: MAX-AGE=5']));
        $this->assertSame(7, HttpFetch::maxAge(['Cache-Control: max-age=7']));
    }

    public function testFirstCacheControlWins(): void
    {
        $this->assertSame(10, HttpFetch::maxAge(['Cache-Control: max-age=10', 'Cache-Control: max-age=20']));
        $this->assertNull(HttpFetch::maxAge(['Cache-Control: no-store', 'Cache-Control: max-age=20']));
    }

    public function testNoOrBadMaxAge(): void
    {
        $this->assertNull(HttpFetch::maxAge([]));
        $this->assertNull(HttpFetch::maxAge(['Cache-Control: public']));
        $this->assertNull(HttpFetch::maxAge(['Cache-Control: max-age=-5']));
        $this->assertNull(HttpFetch::maxAge(['Cache-Control: max-age=abc']));
        $this->assertNull(HttpFetch::maxAge(['Cache-Control: s-max-age=30']));
        $this->assertNull(HttpFetch::maxAge(['X-Cache-Control: max-age=30']));
    }
}

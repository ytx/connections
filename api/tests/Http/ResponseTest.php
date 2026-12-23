<?php
declare(strict_types=1);

namespace Tests\Http;

use App\Http\Response;
use PHPUnit\Framework\TestCase;

final class ResponseTest extends TestCase
{
    public function testEncodeNormal(): void
    {
        [$status, $json] = Response::json(['a' => 'あ'], 201)->encode();
        $this->assertSame(201, $status);
        $this->assertSame('{"a":"あ"}', $json);
    }

    public function testEncodeSubstitutesInvalidUtf8AndKeepsStatus(): void
    {
        [$status, $json] = Response::json(['a' => "x\xFFy"])->encode();
        $this->assertSame(200, $status);
        $this->assertSame(['a' => "x\u{FFFD}y"], json_decode($json, true));
    }

    public function testEncodeKeepsShortFloatsEvenWithSerializePrecision17(): void
    {
        $prev = ini_set('serialize_precision', '17');
        try {
            [, $json] = Response::json([12.3, 0.1])->encode();
            $after = ini_get('serialize_precision');
        } finally {
            ini_set('serialize_precision', $prev === false ? '-1' : $prev);
        }
        $this->assertSame('[12.3,0.1]', $json);
        $this->assertSame('17', $after, 'encode の後は、もとの設定に戻す');
    }

    public function testEncodeFailureBecomes500(): void
    {
        $prev = ini_set('error_log', '/dev/null');
        try {
            [$status, $json] = Response::json(['a' => NAN])->encode();
        } finally {
            ini_set('error_log', $prev === false ? '' : $prev);
        }
        $this->assertSame(500, $status);
        $this->assertSame('INTERNAL', json_decode($json, true)['error']['code']);
    }

    public function testWithCookieSecure(): void
    {
        $res = Response::json(['a' => 1])->withCookie('s', 'v', 60, true);
        $this->assertSame(['s=v; Max-Age=60; Path=/; HttpOnly; SameSite=Lax; Secure'], $res->cookies);
        $this->assertSame(['a' => 1], $res->body);
    }

    public function testWithCookieNotSecureOmitsSecure(): void
    {
        $res = Response::json([])->withCookie('s', 'v', 60, false);
        $this->assertSame('s=v; Max-Age=60; Path=/; HttpOnly; SameSite=Lax', $res->cookies[0]);
    }

    public function testWithCookieDoesNotChangeOriginal(): void
    {
        $orig = Response::json([]);
        $orig->withCookie('s', 'v', 60, true);
        $this->assertSame([], $orig->cookies);
    }

    public function testWithCookieMaxAgeZeroDeletes(): void
    {
        $res = Response::json([])->withCookie('s', '', 0, true);
        $this->assertStringContainsString('Max-Age=0;', $res->cookies[0]);
    }

    public function testMultipleCookiesAccumulate(): void
    {
        $res = Response::json([])->withCookie('a', '1', 1, true)->withCookie('b', '2', 1, true);
        $this->assertCount(2, $res->cookies);
    }

    public function testWithCookieRejectsBadValue(): void
    {
        foreach (['a;b', 'a b', "a\r\nSet-Cookie: x=y", "a\x00b", 'a,b'] as $bad) {
            try {
                Response::json([])->withCookie('s', $bad, 1, true);
                $this->fail('例外が出るはず: ' . json_encode($bad));
            } catch (\InvalidArgumentException) {
                $this->addToAssertionCount(1);
            }
        }
    }
}

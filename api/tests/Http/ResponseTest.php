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
}

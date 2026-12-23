<?php
declare(strict_types=1);

namespace Tests\Places;

use Tests\Definitions\ApiCase;

/** 場所（と、後の Task の実物、結線）の API の通しのテストの土台 */
abstract class PlaceCase extends ApiCase
{
    /** @param array<string,string> $cookies @return array<string,mixed> 作った場所（Place） */
    protected function place(array $cookies, string $name = '自宅'): array
    {
        $res = $this->call('POST', '/places', ['name' => $name], $cookies);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        return $res->body['place'];
    }
}

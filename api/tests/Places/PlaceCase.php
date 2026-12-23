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

    /**
     * 実物を置く（201 を確かめる）
     *
     * @param array<string,string> $cookies
     * @param array<string,mixed> $over 本文の値
     * @return array<string,mixed> 置いた実物（Item）
     */
    protected function item(array $cookies, int $placeId, int $definitionId, array $over = []): array
    {
        $body = array_replace(['definition_id' => $definitionId, 'name' => null, 'x' => 0, 'y' => 0, 'cable_length_cm' => null], $over);
        $res = $this->call('POST', "/places/$placeId/items", $body, $cookies);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        return $res->body['item'];
    }

    /** @param array<string,string> $cookies @return array<string,mixed> 場所の内容（Graph） */
    protected function graph(array $cookies, int $placeId): array
    {
        $res = $this->call('GET', "/places/$placeId/graph", null, $cookies);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        return $res->body;
    }
}

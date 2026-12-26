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

    /** ログインのときにできた、その人の最初の場所（「自宅」）の id。無ければ 0 */
    protected function firstPlaceOf(int $ownerId): int
    {
        $st = $this->pdo->prepare('SELECT MIN(id) FROM places WHERE owner_id = ?');
        $st->execute([$ownerId]);
        return (int) $st->fetchColumn();
    }

    /** 場所の最初の結線図（場所を作るとできる「全体」）の id。図が無ければ 0 */
    protected function wholeOf(int $placeId): int
    {
        $st = $this->pdo->prepare('SELECT MIN(id) FROM diagrams WHERE place_id = ?');
        $st->execute([$placeId]);
        return (int) $st->fetchColumn();
    }

    /**
     * 実物を置く（201 を確かめる）。載せる図（diagram_id）を省くと、場所の最初の図（「全体」）。x、y は、その図の上の位置
     *
     * @param array<string,string> $cookies
     * @param array<string,mixed> $over 本文の値
     * @return array<string,mixed> 置いた実物（Item）
     */
    protected function item(array $cookies, int $placeId, int $definitionId, array $over = []): array
    {
        $body = array_replace(['definition_id' => $definitionId, 'name' => null, 'x' => 0, 'y' => 0, 'cable_length_cm' => null], $over);
        if (!array_key_exists('diagram_id', $body)) {
            $body['diagram_id'] = $this->wholeOf($placeId);
        }
        $res = $this->call('POST', "/places/$placeId/items", $body, $cookies);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        return $res->body['item'];
    }

    /**
     * どの結線図にも載っていない実物を作る（item で置いてから、図の行を消す。図に載せる・外すのテストの準備に使う）
     *
     * @param array<string,string> $cookies
     * @param array<string,mixed> $over 本文の値
     * @return array<string,mixed> 置いた実物（Item）
     */
    protected function bareItem(array $cookies, int $placeId, int $definitionId, array $over = []): array
    {
        $item = $this->item($cookies, $placeId, $definitionId, $over);
        $this->pdo->prepare('DELETE FROM diagram_items WHERE item_id = ?')->execute([$item['id']]);
        return $item;
    }

    /**
     * 部屋を作る（201 を確かめる）。既定は 名前「書斎」、400 × 300
     *
     * @param array<string,string> $cookies
     * @param array<string,mixed> $over 本文の値
     * @return array<string,mixed> 作った部屋（Room）
     */
    protected function room(array $cookies, int $placeId, array $over = []): array
    {
        $body = array_replace(['name' => '書斎', 'width_cm' => 400, 'depth_cm' => 300], $over);
        $res = $this->call('POST', "/places/$placeId/rooms", $body, $cookies);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        return $res->body['room'];
    }

    /**
     * 家具を置く（201 を確かめる）。既定は 名前「机」、位置 (50, 50)、120 × 60
     *
     * @param array<string,string> $cookies
     * @param array<string,mixed> $over 本文の値
     * @return array<string,mixed> 置いた家具（Furniture）
     */
    protected function furniture(array $cookies, int $roomId, array $over = []): array
    {
        $body = array_replace(['name' => '机', 'x_cm' => 50, 'y_cm' => 50, 'width_cm' => 120, 'depth_cm' => 60], $over);
        $res = $this->call('POST', "/rooms/$roomId/furniture", $body, $cookies);
        $this->assertSame(201, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        return $res->body['furniture'];
    }

    /**
     * 結線図の行を、DB に直接入れる（持ち主は確かめない）。時刻は、注入した時計から
     *
     * @return int 作った結線図の id
     */
    protected function diagram(int $placeId, string $name = '図'): int
    {
        $now = ($this->clock->closure())()->setTimezone(new \DateTimeZone('UTC'))->format('Y-m-d H:i:s');
        $this->pdo->prepare('INSERT INTO diagrams (place_id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
            ->execute([$placeId, $name, $now, $now]);
        return (int) $this->pdo->lastInsertId();
    }

    /** 実物を結線図に載せる行を、DB に直接入れる（持ち主も、同じ場所かも確かめない） */
    protected function onDiagram(int $diagramId, int $itemId, int $x = 0, int $y = 0): void
    {
        $this->pdo->prepare('INSERT INTO diagram_items (diagram_id, item_id, x, y) VALUES (?, ?, ?, ?)')
            ->execute([$diagramId, $itemId, $x, $y]);
    }

    /**
     * 実物を部屋に置く（200 を確かめる）。既定は 位置 (100, 100)、向き 0、高さ null
     *
     * @param array<string,string> $cookies
     * @param array<string,mixed> $over 本文の値
     * @return array<string,mixed> 置いた実物（Item）
     */
    protected function placeItem(array $cookies, int $itemId, int $roomId, array $over = []): array
    {
        $body = array_replace(['room_id' => $roomId, 'x_cm' => 100, 'y_cm' => 100, 'rotation' => 0, 'height_cm' => null], $over);
        $res = $this->call('PUT', "/items/$itemId/placement", $body, $cookies);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        return $res->body['item'];
    }

    /**
     * 定義を登録し、その id と、ポートの行の id（並びの順）を返す
     *
     * @param array<string,string> $cookies
     * @param list<array{0:string,1:string}> $ports 形とオス・メスの組
     * @return array{id:int, ports:list<int>}
     */
    protected function definitionWith(array $cookies, string $kind, array $ports, string $name = '機器'): array
    {
        $body = [];
        foreach ($ports as $i => [$shape, $gender]) {
            $body[] = ['label' => 'P' . ($i + 1), 'shape' => $shape, 'gender' => $gender, 'standard' => ''];
        }
        $def = $this->create($cookies, ['kind' => $kind, 'name' => $name, 'width_cm' => null, 'depth_cm' => null, 'ports' => $body]);
        return ['id' => $def['id'], 'ports' => $this->portRowIds($def['id'])];
    }

    /** 定義のポートの行の id（並びの順） @return list<int> */
    protected function portRowIds(int $definitionId): array
    {
        $st = $this->pdo->prepare('SELECT id FROM definition_ports WHERE definition_id = ? ORDER BY position, id');
        $st->execute([$definitionId]);
        return array_map('intval', $st->fetchAll(\PDO::FETCH_COLUMN));
    }

    /**
     * 結線を作るリクエストを送る（応答は確かめない）。
     * via で定義からケーブルを作るときは、diagram_id（省くと、場所の最初の図）を一緒に送る。そのほかは、$diagramId を渡したときだけ送る
     *
     * @param array<string,string> $cookies
     * @param array{0:int,1:int} $a 実物の id とポートの行の id
     * @param array{0:int,1:int} $b
     * @param array<string,mixed>|null $via
     */
    protected function connect(array $cookies, int $placeId, array $a, array $b, ?array $via = null, ?int $diagramId = null): \App\Http\Response
    {
        $body = [
            'a' => ['item_id' => $a[0], 'port_id' => $a[1]],
            'b' => ['item_id' => $b[0], 'port_id' => $b[1]],
            'via' => $via,
        ];
        if ($diagramId !== null || isset($via['definition_id'])) {
            $body['diagram_id'] = $diagramId ?? $this->wholeOf($placeId);
        }
        return $this->call('POST', "/places/$placeId/connections", $body, $cookies);
    }

    /** @param array<string,string> $cookies @return array<string,mixed> 場所の内容（Graph） */
    protected function graph(array $cookies, int $placeId): array
    {
        $res = $this->call('GET', "/places/$placeId/graph", null, $cookies);
        $this->assertSame(200, $res->status, json_encode($res->body, JSON_UNESCAPED_UNICODE) ?: '');
        return $res->body;
    }
}

<?php
declare(strict_types=1);

namespace Tests\Definitions;

use App\Definitions\DefinitionInput;
use App\Definitions\Definitions;
use App\Definitions\GenericCatalog;
use App\Http\HttpError;
use PHPUnit\Framework\TestCase;

/** 汎用の定義の一覧のファイル（DB を使わない） */
final class GenericFileTest extends TestCase
{
    private const FILE = __DIR__ . '/../../src/Definitions/generic_definitions.php';

    /** 指示書の一覧の名前（種類ごと） */
    private const NAMES = [
        'cable' => [
            'HDMI ケーブル', 'DisplayPort ケーブル', 'USB-C ケーブル', 'USB-A – USB-C ケーブル', 'USB-A – USB-B ケーブル',
            'USB-A – Micro-B ケーブル', 'USB-A – Lightning ケーブル', 'USB-C – Lightning ケーブル', 'USB-C – HDMI ケーブル',
            'USB-C – DisplayPort ケーブル', 'LAN ケーブル', '電源コード（3 ピン。AC オス – C13 メス）', '電源コード（メガネ型）',
            '電源コード（ミッキー型）', '延長コード（AC オス – AC メス）', 'USB-A 延長ケーブル（オス – メス）', '3.5mm 音声ケーブル',
            '光デジタルケーブル', 'アンテナケーブル',
        ],
        'adapter' => [
            'USB-C – HDMI 変換', 'USB-C – DisplayPort 変換', 'USB-C – USB-A 変換', 'USB-A – LAN 変換', '電源タップ（4 口）',
            '電源タップ（6 口）', 'USB ハブ（4 ポート）', 'USB-C ハブ（HDMI、USB-A 2、USB-C 給電）', 'スイッチングハブ（5 ポート）',
            'スイッチングハブ（8 ポート）', 'USB 充電器（USB-C 1 口）', 'AC アダプタ（DC ジャック）',
        ],
        'device' => ['デスクトップ PC', 'ノート PC', 'モニター', 'テレビ', 'Wi-Fi ルーター', 'ゲーム機', 'NAS', 'プリンター', 'レコーダー'],
    ];

    /** @return list<array<string,mixed>> ファイルの中身のまま */
    private static function raw(): array
    {
        $raw = require self::FILE;
        self::assertIsArray($raw);
        self::assertTrue(array_is_list($raw));
        return $raw;
    }

    public function testEveryEntryPassesDefinitionInput(): void
    {
        foreach (self::raw() as $i => $entry) {
            $body = $entry;
            unset($body['key']);
            try {
                $input = DefinitionInput::parse($body);
            } catch (HttpError $e) {
                $this->fail("$i 件目が通らない: " . json_encode($e->fields, JSON_UNESCAPED_UNICODE));
            }
            // 整えた後も、書いた値のまま（前後の空白などを書いていない）
            $this->assertSame($entry['name'], $input['name']);
            $this->assertSame('', $input['maker']);
            $this->assertSame('', $input['model']);
            foreach (['width_cm', 'depth_cm', 'height_cm', 'cable_length_cm'] as $f) {
                $this->assertNull($input[$f], "$i 件目の $f");
            }
        }
    }

    public function testKeysAreWellFormedAndUnique(): void
    {
        $keys = array_column(self::raw(), 'key');
        $this->assertCount(count(self::raw()), $keys);
        foreach ($keys as $key) {
            $this->assertIsString($key);
            $this->assertMatchesRegularExpression('/^[a-z0-9-]{1,40}$/D', $key);
        }
        $this->assertSame($keys, array_values(array_unique($keys)));
    }

    public function testEveryPortHasFixedUniquePortKey(): void
    {
        foreach (self::raw() as $entry) {
            $this->assertNotSame([], $entry['ports'], $entry['key']);
            $keys = [];
            foreach ($entry['ports'] as $port) {
                $this->assertArrayHasKey('port_key', $port, $entry['key']);
                $this->assertMatchesRegularExpression('/^[0-9a-f]{16}$/D', $port['port_key']);
                $keys[] = $port['port_key'];
            }
            $this->assertSame($keys, array_values(array_unique($keys)), $entry['key']);
        }
    }

    public function testCablesHaveExactlyTwoPortsWithoutDirection(): void
    {
        foreach (self::raw() as $entry) {
            if ($entry['kind'] !== 'cable') {
                continue;
            }
            $this->assertCount(2, $entry['ports'], $entry['key']);
            foreach ($entry['ports'] as $port) {
                $this->assertSame('none', $port['direction'], $entry['key']);
            }
        }
    }

    public function testAllListedNamesExistWithTheirKind(): void
    {
        $byKind = [];
        foreach (self::raw() as $entry) {
            $byKind[$entry['kind']][] = $entry['name'];
        }
        foreach (self::NAMES as $kind => $names) {
            foreach ($names as $name) {
                $this->assertContains($name, $byKind[$kind] ?? [], "$kind: $name");
            }
        }
        $names = array_column(self::raw(), 'name');
        $this->assertSame($names, array_values(array_unique($names)));
    }

    public function testNoTwoCablesShareTheSamePairOfEnds(): void
    {
        $seen = [];
        foreach (self::raw() as $entry) {
            if ($entry['kind'] !== 'cable') {
                continue;
            }
            // 端の順は問わない（どちらの向きにも使えるので）
            $ends = array_map(static fn (array $p): string => $p['shape'] . '/' . $p['gender'], $entry['ports']);
            sort($ends);
            $pair = implode(' + ', $ends);
            $this->assertArrayNotHasKey($pair, $seen, $entry['key'] . ' と ' . ($seen[$pair] ?? '') . ' の端子の組が同じ');
            $seen[$pair] = $entry['key'];
        }
        $this->assertCount(count(self::NAMES['cable']), $seen);
    }

    public function testListStaysWellUnderTheOwnerLimit(): void
    {
        $this->assertLessThanOrEqual(200, count(self::raw()));
        $this->assertLessThan(Definitions::MAX_PER_OWNER, 200);
    }

    public function testEntriesReadsTheFile(): void
    {
        $entries = GenericCatalog::entries();
        $this->assertSame(array_column(self::raw(), 'key'), array_column($entries, 'key'));
        foreach ($entries as $i => $e) {
            $this->assertSame(['key', 'input'], array_keys($e));
            $this->assertSame(self::raw()[$i]['name'], $e['input']['name']);
            $this->assertSame(array_column(self::raw()[$i]['ports'], 'port_key'), array_column($e['input']['ports'], 'port_key'));
        }
    }

    public function testEntriesRejectsBrokenLists(): void
    {
        $good = self::raw()[0];
        $bad = [
            'not a list' => ['a' => $good],
            'bad key' => [['key' => 'Bad_Key'] + $good],
            'duplicate key' => [$good, $good],
            'invalid input' => [array_replace($good, ['kind' => 'nope'])],
            'missing port_key' => [array_replace($good, ['ports' => [['label' => '', 'shape' => 'hdmi', 'gender' => 'male', 'standard' => '']]])],
        ];
        foreach ($bad as $label => $list) {
            try {
                GenericCatalog::parseList($list);
                $this->fail("$label を受け付けた");
            } catch (\UnexpectedValueException) {
                $this->addToAssertionCount(1);
            }
        }
    }
}

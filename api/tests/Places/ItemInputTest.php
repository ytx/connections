<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Http\HttpError;
use App\Places\ItemInput;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class ItemInputTest extends TestCase
{
    public function testCoordLimits(): void
    {
        $this->assertSame(100000, ItemInput::MAX_COORD);
        $this->assertSame(100000, ItemInput::coord(100000));
        $this->assertSame(-100000, ItemInput::coord(-100000));
        $this->assertSame(0, ItemInput::coord(0));
        $this->assertSame(-5, ItemInput::coord(-5));
    }

    /** @return array<string, array{mixed}> */
    public static function badCoords(): array
    {
        return [
            '100001' => [100001],
            '-100001' => [-100001],
            '小数' => [1.5],
            '整数の形の小数' => [1000.0],   // JSON の 1e3 は float になる
            '文字列' => ['10'],
            'null' => [null],
            '真偽' => [true],
            '配列' => [[1]],
            '大きな整数' => [PHP_INT_MAX],
        ];
    }

    #[DataProvider('badCoords')]
    public function testCoordRejects(mixed $raw): void
    {
        try {
            ItemInput::coord($raw);
            $this->fail('誤りにならない');
        } catch (\InvalidArgumentException $e) {
            $this->assertSame('位置は -100000 から 100000 の整数で送ってください', $e->getMessage());
        }
    }

    public function testJsonFloatsAreFloats(): void
    {
        // 本文の 1e3 と 10.0 は、PHP では float になる（整数としては受けない）
        $decoded = json_decode('{"a":1e3,"b":10.0,"c":10}', true, 512, JSON_THROW_ON_ERROR);
        $this->assertIsFloat($decoded['a']);
        $this->assertIsFloat($decoded['b']);
        $this->assertSame(10, ItemInput::coord($decoded['c']));
    }

    public function testCreate(): void
    {
        $this->assertSame(
            ['definition_id' => 7, 'name' => '居間のテレビ', 'x' => 10, 'y' => -20, 'diagram_id' => 3],
            ItemInput::create(['diagram_id' => 3, 'definition_id' => 7, 'name' => ' 居間のテレビ ', 'x' => 10, 'y' => -20, 'cable_length_cm' => 100]),
        );
        $this->assertSame(
            ['definition_id' => 7, 'name' => null, 'x' => 0, 'y' => 0, 'diagram_id' => 1],
            ItemInput::create(['diagram_id' => 1, 'definition_id' => 7, 'name' => null, 'x' => 0, 'y' => 0]),
        );
    }

    public function testCreateCollectsErrors(): void
    {
        try {
            ItemInput::create(['definition_id' => '7', 'name' => "a\n", 'x' => 1.5, 'note' => '']);
            $this->fail('誤りにならない');
        } catch (HttpError $e) {
            $this->assertSame(422, $e->status);
            $this->assertSame('VALIDATION', $e->errorCode);
            $this->assertSame([
                'definition_id' => '自分の定義を選んでください',
                'name' => '名前に使えない文字が入っています',
                'x' => '位置は -100000 から 100000 の整数で送ってください',
                'y' => '位置は -100000 から 100000 の整数で送ってください',
                'diagram_id' => 'この場所の結線図を選んでください',
                'body' => '知らない項目があります',
            ], $e->fields);
        }
    }

    /** @return array<string, array{mixed}> */
    public static function badDiagramIds(): array
    {
        return ['null' => [null], '文字' => ['3'], 'ゼロ' => [0], '負' => [-1], '小数' => [1.5], '配列' => [[1]]];
    }

    #[DataProvider('badDiagramIds')]
    public function testCreateRequiresDiagram(mixed $diagramId): void
    {
        try {
            ItemInput::create(['diagram_id' => $diagramId, 'definition_id' => 7, 'x' => 0, 'y' => 0]);
            $this->fail('誤りにならない');
        } catch (HttpError $e) {
            $this->assertSame(['diagram_id' => 'この場所の結線図を選んでください'], $e->fields);
        }
    }

    public function testNameLimit(): void
    {
        $this->assertSame(str_repeat('あ', 100), ItemInput::create(['diagram_id' => 1, 'definition_id' => 1, 'name' => str_repeat('あ', 100), 'x' => 0, 'y' => 0])['name']);
        try {
            ItemInput::create(['diagram_id' => 1, 'definition_id' => 1, 'name' => str_repeat('あ', 101), 'x' => 0, 'y' => 0]);
            $this->fail('誤りにならない');
        } catch (HttpError $e) {
            $this->assertSame(['name' => '名前は 100 文字以内で入れてください'], $e->fields);
        }
    }

    public function testCableLength(): void
    {
        $this->assertSame(180.0, ItemInput::cableLength(180, 'cable'));
        $this->assertSame(0.1, ItemInput::cableLength(0.14, 'cable'));
        $this->assertSame(9999.9, ItemInput::cableLength(9999.94, 'cable'));
        $this->assertNull(ItemInput::cableLength(null, 'cable'));
        // ケーブルでなければ、何が送られても null（定義のフォームと同じ）
        $this->assertNull(ItemInput::cableLength(180, 'device'));
        $this->assertNull(ItemInput::cableLength('abc', 'adapter'));
        foreach ([[0, '0.1 から 9999.9 の間で入れてください'], [10000, '0.1 から 9999.9 の間で入れてください'], ['180', '数字で入れてください']] as [$raw, $msg]) {
            try {
                ItemInput::cableLength($raw, 'cable');
                $this->fail('誤りにならない');
            } catch (\InvalidArgumentException $e) {
                $this->assertSame($msg, $e->getMessage());
            }
        }
    }
}

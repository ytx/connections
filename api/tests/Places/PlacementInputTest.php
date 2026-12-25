<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Http\HttpError;
use App\Places\PlacementInput;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class PlacementInputTest extends TestCase
{
    /** @return array<string, array{0:mixed}> */
    public static function badRotations(): array
    {
        return [
            '45' => [45],
            '文字列の "90"' => ['90'],
            '360' => [360],
            '-90' => [-90],
            'JSON の小数 90.0' => [90.0],
            'null' => [null],
            'true' => [true],
        ];
    }

    #[DataProvider('badRotations')]
    public function testBadRotation(mixed $raw): void
    {
        try {
            PlacementInput::rotation($raw);
            $this->fail('誤りにならない');
        } catch (\InvalidArgumentException $e) {
            $this->assertSame(PlacementInput::ROTATION_MESSAGE, $e->getMessage());
        }
    }

    public function testGoodRotations(): void
    {
        foreach ([0, 90, 180, 270] as $r) {
            $this->assertSame($r, PlacementInput::rotation($r));
        }
    }

    /** @return array<string, array{0:mixed}> */
    public static function badHeights(): array
    {
        return [
            '-1' => [-1],
            '500.1' => [500.1],
            '501' => [501],
            '12.34（小数が 2 桁）' => [12.34],
            '文字列' => ['72.5'],
            'true' => [true],
            '無限大' => [INF],
            '非数' => [NAN],
        ];
    }

    #[DataProvider('badHeights')]
    public function testBadHeight(mixed $raw): void
    {
        try {
            PlacementInput::height($raw);
            $this->fail('誤りにならない');
        } catch (\InvalidArgumentException $e) {
            $this->assertSame(PlacementInput::HEIGHT_MESSAGE, $e->getMessage());
        }
    }

    public function testGoodHeights(): void
    {
        $this->assertSame(0.0, PlacementInput::height(0));
        $this->assertSame(500.0, PlacementInput::height(500));
        $this->assertSame(72.5, PlacementInput::height(72.5));
        $this->assertSame(0.1, PlacementInput::height(0.1));
        $this->assertSame(12.3, PlacementInput::height(12.3));
        $this->assertNull(PlacementInput::height(null));
    }

    public function testPlacementToRemove(): void
    {
        $this->assertNull(PlacementInput::placement(['room_id' => null]));
    }

    public function testPlacementToPlace(): void
    {
        $this->assertSame(
            ['room_id' => 3, 'x_cm' => 0, 'y_cm' => 5000, 'rotation' => 270, 'height_cm' => 72.5],
            PlacementInput::placement(['room_id' => 3, 'x_cm' => 0, 'y_cm' => 5000, 'rotation' => 270, 'height_cm' => 72.5]),
        );
    }

    /** @return array<string, array{0:array<string,mixed>, 1:list<string>}> 本文と、誤りの欄 */
    public static function badPlacements(): array
    {
        $ok = ['room_id' => 3, 'x_cm' => 10, 'y_cm' => 20, 'rotation' => 0, 'height_cm' => null];
        return [
            '空の本文' => [[], ['room_id', 'x_cm', 'y_cm', 'rotation', 'height_cm']],
            '外すのに、ほかのキーがある' => [['room_id' => null, 'x_cm' => 10], ['body']],
            '高さが無い' => [array_diff_key($ok, ['height_cm' => 0]), ['height_cm']],
            '向きが無い' => [array_diff_key($ok, ['rotation' => 0]), ['rotation']],
            'x が無い' => [array_diff_key($ok, ['x_cm' => 0]), ['x_cm']],
            '余計なキー' => [$ok + ['z' => 1], ['body']],
            '部屋の id が文字列' => [['room_id' => '3'] + $ok, ['room_id']],
            '部屋の id が 0' => [['room_id' => 0] + $ok, ['room_id']],
            'x が小数' => [['x_cm' => 10.5] + $ok, ['x_cm']],
            'y が負' => [['y_cm' => -1] + $ok, ['y_cm']],
            'x が 5001' => [['x_cm' => 5001] + $ok, ['x_cm']],
            '向きが 45' => [['rotation' => 45] + $ok, ['rotation']],
            '高さが 12.34' => [['height_cm' => 12.34] + $ok, ['height_cm']],
        ];
    }

    /** @param array<string,mixed> $body @param list<string> $fields */
    #[DataProvider('badPlacements')]
    public function testBadPlacement(array $body, array $fields): void
    {
        try {
            PlacementInput::placement($body);
            $this->fail('誤りにならない');
        } catch (HttpError $e) {
            $this->assertSame(422, $e->status);
            $this->assertSame($fields, array_keys($e->fields));
        }
    }

    public function testLayout(): void
    {
        $this->assertSame(
            ['furniture' => [['id' => 1, 'x_cm' => 0, 'y_cm' => 5]], 'items' => [['id' => 1, 'x_cm' => 7, 'y_cm' => 8], ['id' => 2, 'x_cm' => 0, 'y_cm' => 0]]],
            PlacementInput::layout([
                'furniture' => [['id' => 1, 'x_cm' => 0, 'y_cm' => 5]],
                'items' => [['id' => 1, 'x_cm' => 7, 'y_cm' => 8], ['id' => 2, 'x_cm' => 0, 'y_cm' => 0]],
            ]),
        );
        $this->assertSame(['furniture' => [], 'items' => []], PlacementInput::layout(['furniture' => [], 'items' => []]));
    }

    public function testLayoutWithSizesAndRotations(): void
    {
        // 家具を回すときの、任意のキー。付けた行だけに入る
        $this->assertSame(
            [
                'furniture' => [['id' => 1, 'x_cm' => 0, 'y_cm' => 5, 'width_cm' => 5, 'depth_cm' => 5000], ['id' => 2, 'x_cm' => 1, 'y_cm' => 1]],
                'items' => [['id' => 1, 'x_cm' => 7, 'y_cm' => 8, 'rotation' => 270], ['id' => 2, 'x_cm' => 0, 'y_cm' => 0]],
            ],
            PlacementInput::layout([
                'furniture' => [['id' => 1, 'x_cm' => 0, 'y_cm' => 5, 'width_cm' => 5, 'depth_cm' => 5000], ['id' => 2, 'x_cm' => 1, 'y_cm' => 1]],
                'items' => [['id' => 1, 'x_cm' => 7, 'y_cm' => 8, 'rotation' => 270], ['id' => 2, 'x_cm' => 0, 'y_cm' => 0]],
            ]),
        );
    }

    /** @return array<string, array{0:array<string,mixed>, 1:list<string>}> */
    public static function badLayouts(): array
    {
        $f = ['id' => 1, 'x_cm' => 0, 'y_cm' => 0];
        return [
            '家具のキーが無い' => [['items' => []], ['furniture']],
            '実物のキーが無い' => [['furniture' => []], ['items']],
            '配列でない' => [['furniture' => [], 'items' => 1], ['items']],
            '並びでない' => [['furniture' => ['a' => $f], 'items' => []], ['furniture']],
            '同じ家具が 2 回' => [['furniture' => [$f, $f], 'items' => []], ['furniture']],
            '同じ実物が 2 回' => [['furniture' => [], 'items' => [$f, ['x_cm' => 5] + $f]], ['items']],
            '小数の位置' => [['furniture' => [], 'items' => [['x_cm' => 1.5] + $f]], ['items']],
            '負の位置' => [['furniture' => [['y_cm' => -1] + $f], 'items' => []], ['furniture']],
            'id が無い' => [['furniture' => [], 'items' => [['x_cm' => 1, 'y_cm' => 1]]], ['items']],
            '行に余計なキー' => [['furniture' => [$f + ['w' => 1]], 'items' => []], ['furniture']],
            '行が並び' => [['furniture' => [[1, 0, 0]], 'items' => []], ['furniture']],
            '一番上に余計なキー' => [['furniture' => [], 'items' => [], 'rooms' => []], ['body']],
            '家具の幅だけ' => [['furniture' => [$f + ['width_cm' => 60]], 'items' => []], ['furniture']],
            '家具の奥行きだけ' => [['furniture' => [$f + ['depth_cm' => 60]], 'items' => []], ['furniture']],
            '家具の幅が下限より小さい' => [['furniture' => [$f + ['width_cm' => 4, 'depth_cm' => 60]], 'items' => []], ['furniture']],
            '家具の奥行きが上限より大きい' => [['furniture' => [$f + ['width_cm' => 60, 'depth_cm' => 5001]], 'items' => []], ['furniture']],
            '家具の幅が小数' => [['furniture' => [$f + ['width_cm' => 60.0, 'depth_cm' => 60]], 'items' => []], ['furniture']],
            '家具の行に向き' => [['furniture' => [$f + ['rotation' => 90]], 'items' => []], ['furniture']],
            '実物の向きが 45' => [['furniture' => [], 'items' => [$f + ['rotation' => 45]]], ['items']],
            '実物の向きが小数' => [['furniture' => [], 'items' => [$f + ['rotation' => 90.0]]], ['items']],
            '実物の向きが文字' => [['furniture' => [], 'items' => [$f + ['rotation' => '90']]], ['items']],
            '実物の行に大きさ' => [['furniture' => [], 'items' => [$f + ['width_cm' => 60, 'depth_cm' => 60]]], ['items']],
        ];
    }

    /** @param array<string,mixed> $body @param list<string> $fields */
    #[DataProvider('badLayouts')]
    public function testBadLayout(array $body, array $fields): void
    {
        try {
            PlacementInput::layout($body);
            $this->fail('誤りにならない');
        } catch (HttpError $e) {
            $this->assertSame(422, $e->status);
            $this->assertSame($fields, array_keys($e->fields));
        }
    }

    public function testLayoutLimit(): void
    {
        $rows = static fn (int $from, int $n): array => array_map(static fn (int $i): array => ['id' => $i, 'x_cm' => 0, 'y_cm' => 0], range($from, $from + $n - 1));
        // 家具と実物を合わせて 400 個まで
        $out = PlacementInput::layout(['furniture' => $rows(1, 100), 'items' => $rows(1, 300)]);
        $this->assertCount(300, $out['items']);
        try {
            PlacementInput::layout(['furniture' => $rows(1, 101), 'items' => $rows(1, 300)]);
            $this->fail('誤りにならない');
        } catch (HttpError $e) {
            $this->assertSame(['items' => '一度に動かせるのは、家具と実物を合わせて 400 個までです'], $e->fields);
        }
    }
}

<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Places\RoomInput;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class RoomInputTest extends TestCase
{
    public function testLimits(): void
    {
        $this->assertSame(50, RoomInput::MIN_ROOM);
        $this->assertSame(5000, RoomInput::MAX_ROOM);
    }

    public function testEndsPass(): void
    {
        $this->assertSame(50, RoomInput::size(50, RoomInput::MIN_ROOM, RoomInput::MAX_ROOM));
        $this->assertSame(5000, RoomInput::size(5000, RoomInput::MIN_ROOM, RoomInput::MAX_ROOM));
        $this->assertSame(5, RoomInput::size(5, 5, 400));
    }

    /** @return array<string, array{0:mixed}> */
    public static function wrong(): array
    {
        return [
            '49' => [49],
            '5001' => [5001],
            '小数' => [12.5],
            '整数の形の小数' => [100.0],
            '文字列' => ['100'],
            'null' => [null],
            '配列' => [[100]],
            '真偽' => [true],
        ];
    }

    #[DataProvider('wrong')]
    public function testWrong(mixed $raw): void
    {
        try {
            RoomInput::size($raw, RoomInput::MIN_ROOM, RoomInput::MAX_ROOM);
            $this->fail('誤りにならない');
        } catch (\InvalidArgumentException $e) {
            $this->assertSame('50 から 5000 の整数（cm）で入れてください', $e->getMessage());
        }
    }
}

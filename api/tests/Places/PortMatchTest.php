<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Places\PortMatch;
use PHPUnit\Framework\TestCase;

final class PortMatchTest extends TestCase
{
    /** @return array{id:int, shape:string, gender:string} */
    private static function port(int $id, string $shape, string $gender): array
    {
        return ['id' => $id, 'shape' => $shape, 'gender' => $gender];
    }

    public function testMatchingPair(): void
    {
        $this->assertNull(PortMatch::warning(self::port(1, 'hdmi', 'female'), self::port(2, 'hdmi', 'male')));
        $this->assertNull(PortMatch::warning(self::port(1, 'hdmi', 'male'), self::port(2, 'hdmi', 'female')));
    }

    public function testSameGender(): void
    {
        $this->assertSame('gender', PortMatch::warning(self::port(1, 'hdmi', 'female'), self::port(2, 'hdmi', 'female')));
        $this->assertSame('gender', PortMatch::warning(self::port(1, 'usb-c', 'male'), self::port(2, 'usb-c', 'male')));
    }

    public function testDifferentShape(): void
    {
        // オスとメスが合っていても、形が違えば shape
        $this->assertSame('shape', PortMatch::warning(self::port(1, 'hdmi', 'female'), self::port(2, 'usb-c', 'male')));
        $this->assertSame('shape', PortMatch::warning(self::port(1, 'hdmi', 'female'), self::port(2, 'usb-c', 'female')));
    }

    public function testCableEndsPicksTheMatchingOrientation(): void
    {
        $a = self::port(1, 'hdmi', 'female');
        $b = self::port(2, 'displayport', 'female');
        $cable = [self::port(10, 'displayport', 'male'), self::port(11, 'hdmi', 'male')];
        // 2 個目（HDMI オス）を A に
        $this->assertSame([11, 10], PortMatch::cableEnds($a, $b, $cable));
        // 逆にしても、合う向きを選ぶ
        $this->assertSame([10, 11], PortMatch::cableEnds($b, $a, $cable));
    }

    public function testCableEndsFewerWarningsWins(): void
    {
        // 並びの順だと 2 つ（形と形）、逆だと 1 つ（オス・メス）
        $a = self::port(1, 'usb-c', 'male');
        $b = self::port(2, 'usb-a', 'female');
        $cable = [self::port(10, 'usb-a', 'male'), self::port(11, 'usb-c', 'male')];
        $this->assertSame([11, 10], PortMatch::cableEnds($a, $b, $cable));
    }

    public function testCableEndsTieKeepsOrder(): void
    {
        $a = self::port(1, 'hdmi', 'female');
        $b = self::port(2, 'hdmi', 'female');
        $cable = [self::port(10, 'hdmi', 'male'), self::port(11, 'hdmi', 'male')];
        $this->assertSame([10, 11], PortMatch::cableEnds($a, $b, $cable));
        // どちらの向きも同じ数の警告（2 つずつ）でも、並びの順
        $c = self::port(3, 'rj45', 'male');
        $this->assertSame([10, 11], PortMatch::cableEnds($c, $c, [self::port(10, 'usb-a', 'male'), self::port(11, 'usb-c', 'male')]));
    }
}

<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Definitions\GenericCatalog;
use App\Places\CableChoice;
use PHPUnit\Framework\TestCase;

/** 線を引いたときに、はさむ汎用のケーブルの選び方（DB なし。一覧のファイルの実際のケーブルを使う） */
final class CableChoiceTest extends TestCase
{
    /** @var list<array{id:int, generic_key:string, ports:array{0:array{shape:string, gender:string}, 1:array{shape:string, gender:string}}}> */
    private array $cables;

    protected function setUp(): void
    {
        // Definitions::genericCables() と同じ形。id は一覧の並びの番号（1 から）、generic_key の順
        $cables = [];
        foreach (GenericCatalog::entries() as $i => $e) {
            $ports = $e['input']['ports'];
            if ($e['input']['kind'] !== 'cable' || count($ports) !== 2) {
                continue;
            }
            $cables[] = [
                'id' => $i + 1,
                'generic_key' => $e['key'],
                'ports' => [
                    ['shape' => $ports[0]['shape'], 'gender' => $ports[0]['gender']],
                    ['shape' => $ports[1]['shape'], 'gender' => $ports[1]['gender']],
                ],
            ];
        }
        usort($cables, static fn (array $x, array $y): int => strcmp($x['generic_key'], $y['generic_key']));
        $this->cables = $cables;
    }

    /** @return array{shape:string, gender:string} */
    private static function p(string $shape, string $gender): array
    {
        return ['shape' => $shape, 'gender' => $gender];
    }

    private function idOf(string $key): int
    {
        foreach ($this->cables as $c) {
            if ($c['generic_key'] === $key) {
                return $c['id'];
            }
        }
        $this->fail("一覧に $key がありません");
    }

    /** @param array{shape:string, gender:string} $a @param array{shape:string, gender:string} $b @return array<int,mixed> */
    private function pick(array $a, array $b, bool $sameItem = false): array
    {
        return CableChoice::pick($a, $b, $sameItem, $this->cables);
    }

    public function testHdmiFemalesGetAnHdmiCable(): void
    {
        $this->assertSame(['cable', $this->idOf('cable-hdmi')], $this->pick(self::p('hdmi', 'female'), self::p('hdmi', 'female')));
    }

    public function testUsbCAndUsbAInEitherOrder(): void
    {
        $expected = ['cable', $this->idOf('cable-usb-a-usb-c')];
        $this->assertSame($expected, $this->pick(self::p('usb-c', 'female'), self::p('usb-a', 'female')));
        $this->assertSame($expected, $this->pick(self::p('usb-a', 'female'), self::p('usb-c', 'female')));
    }

    public function testPowerStripToPc(): void
    {
        $this->assertSame(['cable', $this->idOf('cable-power-c13')], $this->pick(self::p('ac', 'female'), self::p('iec-c13-c14', 'male')));
    }

    public function testRj45FemalesGetALanCable(): void
    {
        $this->assertSame(['cable', $this->idOf('cable-lan')], $this->pick(self::p('rj45', 'female'), self::p('rj45', 'female')));
    }

    public function testMatchingPortsOfDifferentItemsAreDirect(): void
    {
        // アダプタから出た HDMI の線（オス）を、テレビの HDMI（メス）に
        $this->assertSame(['direct'], $this->pick(self::p('hdmi', 'male'), self::p('hdmi', 'female')));
        $this->assertSame(['direct'], $this->pick(self::p('hdmi', 'female'), self::p('hdmi', 'male')));
    }

    public function testSameItemHdmiFemalesGetAnHdmiCable(): void
    {
        $this->assertSame(['cable', $this->idOf('cable-hdmi')], $this->pick(self::p('hdmi', 'female'), self::p('hdmi', 'female'), true));
    }

    public function testNoMatchingCable(): void
    {
        $this->assertSame(['direct'], $this->pick(self::p('vga', 'female'), self::p('hdmi', 'female')));
        $this->assertSame(['none'], $this->pick(self::p('vga', 'female'), self::p('hdmi', 'female'), true));
    }

    public function testSameItemMaleAndFemaleLooksForACable(): void
    {
        // 同じ実物どうしは直接つながないので、オスとメスが合っても、ケーブルを探す
        $this->assertSame(['cable', $this->idOf('cable-usb-a-extension')], $this->pick(self::p('usb-a', 'male'), self::p('usb-a', 'female'), true));
        $this->assertSame(['none'], $this->pick(self::p('vga', 'male'), self::p('vga', 'female'), true));
    }

    public function testFirstMatchInGenericKeyOrder(): void
    {
        // 同じ端の組のケーブルが 2 つあれば、generic_key の順で先のもの
        $twin = ['id' => 999, 'generic_key' => 'cable-aaa-hdmi', 'ports' => [self::p('hdmi', 'male'), self::p('hdmi', 'male')]];
        $this->assertSame(['cable', 999], CableChoice::pick(self::p('hdmi', 'female'), self::p('hdmi', 'female'), false, [$twin, ...$this->cables]));
    }

    public function testEmptyListIsDirect(): void
    {
        $this->assertSame(['direct'], CableChoice::pick(self::p('hdmi', 'female'), self::p('hdmi', 'female'), false, []));
        $this->assertSame(['none'], CableChoice::pick(self::p('hdmi', 'female'), self::p('hdmi', 'female'), true, []));
    }
}

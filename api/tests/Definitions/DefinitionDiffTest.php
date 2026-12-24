<?php
declare(strict_types=1);

namespace Tests\Definitions;

use App\Definitions\DefinitionDiff;
use App\Http\HttpError;
use PHPUnit\Framework\TestCase;

/** 差分と適用。配列だけで試す（DB に触れない） */
final class DefinitionDiffTest extends TestCase
{
    private const NONE = ['fields' => [], 'add_ports' => [], 'update_ports' => [], 'remove_ports' => []];

    /** @param array<string,mixed> $over @return array<string,mixed> Row の形 */
    private static function row(array $over = []): array
    {
        return array_replace([
            'id' => 1, 'owner_id' => 1, 'kind' => 'device', 'maker' => 'Anker', 'model' => 'A8381', 'name' => 'USB ハブ',
            'purchase_url' => null, 'manual_url' => null, 'memo' => '',
            'width_cm' => 12.5, 'depth_cm' => null, 'height_cm' => null, 'cable_length_cm' => null,
            'version' => 1, 'source_definition_id' => null, 'source_version' => null, 'import_count' => 0, 'hidden' => false,
            'updated_at' => '2026-01-01T00:00:00Z',
            'ports' => [self::port('a'), self::port('b')],
        ], $over);
    }

    /** @param array<string,string> $over @return array{port_key:string, label:string, shape:string, gender:string, standard:string, direction:string} */
    private static function port(string $c, array $over = []): array
    {
        return array_replace([
            'port_key' => str_repeat($c, 16), 'label' => "ポート $c", 'shape' => 'usb-c', 'gender' => 'female', 'standard' => '', 'direction' => 'none',
        ], $over);
    }

    /** @param array<string,mixed> $selection @return array<string,string> 誤りの欄 */
    private static function applyFails(array $mine, array $other, array $selection): array
    {
        try {
            DefinitionDiff::apply($mine, $other, $selection);
        } catch (HttpError $e) {
            self::assertSame(422, $e->status);
            self::assertSame('VALIDATION', $e->errorCode);
            return $e->fields;
        }
        self::fail('422 にならない');
    }

    public function testIdenticalIsEmpty(): void
    {
        $diff = DefinitionDiff::between(self::row(), self::row(['id' => 2, 'owner_id' => 2, 'version' => 7]));
        $this->assertSame(['fields', 'ports', 'matched', 'empty'], array_keys($diff));
        $this->assertSame([], $diff['fields']);
        $this->assertSame(['added' => [], 'changed' => [], 'missing' => []], $diff['ports']);
        $this->assertSame(2, $diff['matched']);
        $this->assertTrue($diff['empty']);
    }

    public function testFieldDifferences(): void
    {
        $mine = self::row(['width_cm' => null, 'memo' => '自分のメモ']);
        $other = self::row(['name' => '新しい名前', 'width_cm' => 12.5, 'purchase_url' => 'https://example.com/a', 'memo' => '相手のメモ']);
        $diff = DefinitionDiff::between($mine, $other);
        $this->assertSame([
            ['field' => 'name', 'mine' => 'USB ハブ', 'other' => '新しい名前'],
            ['field' => 'purchase_url', 'mine' => null, 'other' => 'https://example.com/a'],
            ['field' => 'memo', 'mine' => '自分のメモ', 'other' => '相手のメモ'],
            ['field' => 'width_cm', 'mine' => null, 'other' => 12.5],
        ], $diff['fields']);
        $this->assertFalse($diff['empty']);
    }

    public function testDecimalNoise(): void
    {
        $diff = DefinitionDiff::between(self::row(['width_cm' => 12.5]), self::row(['width_cm' => 12.50000001]));
        $this->assertSame([], $diff['fields']);
        $this->assertTrue($diff['empty']);
    }

    public function testPortAddedChangedMissing(): void
    {
        $mine = self::row(['ports' => [self::port('a'), self::port('b')]]);
        $other = self::row(['ports' => [self::port('a', ['standard' => 'USB 3.2']), self::port('c')]]);
        $diff = DefinitionDiff::between($mine, $other);
        $this->assertSame([self::port('c')], $diff['ports']['added']);
        $this->assertSame([[
            'port_key' => str_repeat('a', 16), 'mine' => self::port('a'), 'other' => self::port('a', ['standard' => 'USB 3.2']),
        ]], $diff['ports']['changed']);
        $this->assertSame([['port' => self::port('b'), 'in_use' => false]], $diff['ports']['missing']);
        $this->assertSame(1, $diff['matched']);
        $this->assertFalse($diff['empty']);
    }

    public function testMissingInUseFollowsGivenKeys(): void
    {
        $mine = self::row(['ports' => [self::port('a'), self::port('b'), self::port('c')]]);
        $other = self::row(['ports' => [self::port('a')]]);
        // 使っているキーは、呼ぶ側が渡す。missing に無いキー（a）や、知らないキーは、何も変えない
        $diff = DefinitionDiff::between($mine, $other, [str_repeat('c', 16), str_repeat('a', 16), 'zzzz']);
        $this->assertSame(
            [['port' => self::port('b'), 'in_use' => false], ['port' => self::port('c'), 'in_use' => true]],
            $diff['ports']['missing'],
        );
        $this->assertSame([], $diff['ports']['changed']);
    }

    public function testPortOrderAloneIsNotADifference(): void
    {
        $diff = DefinitionDiff::between(
            self::row(['ports' => [self::port('a'), self::port('b')]]),
            self::row(['ports' => [self::port('b'), self::port('a')]]),
        );
        $this->assertTrue($diff['empty']);
        $this->assertSame(2, $diff['matched']);
    }

    public function testNoMatchingKeys(): void
    {
        $diff = DefinitionDiff::between(
            self::row(['ports' => [self::port('a'), self::port('b')]]),
            self::row(['ports' => [self::port('d'), self::port('c')]]),
        );
        $this->assertSame(0, $diff['matched']);
        $this->assertSame([self::port('d'), self::port('c')], $diff['ports']['added']);
        $this->assertSame([], $diff['ports']['changed']);
        $this->assertSame(
            [['port' => self::port('a'), 'in_use' => false], ['port' => self::port('b'), 'in_use' => false]],
            $diff['ports']['missing'],
        );
    }

    public function testApplySelectedOnly(): void
    {
        $mine = self::row(['memo' => '自分のメモ']);
        $other = self::row(['name' => '相手の名前', 'memo' => '相手のメモ', 'ports' => [self::port('c')]]);
        $input = DefinitionDiff::apply($mine, $other, ['fields' => ['name']] + self::NONE);
        $this->assertSame('相手の名前', $input['name']);
        $this->assertSame('自分のメモ', $input['memo']);
        $this->assertSame($mine['ports'], $input['ports']);
    }

    public function testApplyPorts(): void
    {
        $mine = self::row(['ports' => [self::port('a'), self::port('b'), self::port('e')]]);
        $other = self::row(['ports' => [
            self::port('d'), self::port('b', ['label' => '新しい名前', 'gender' => 'male']), self::port('c'), self::port('a'),
        ]]);
        $input = DefinitionDiff::apply($mine, $other, [
            'fields' => [], 'add_ports' => [str_repeat('c', 16)], 'update_ports' => [str_repeat('b', 16)], 'remove_ports' => [str_repeat('e', 16)],
        ]);
        $this->assertSame([
            self::port('a'),
            self::port('b', ['label' => '新しい名前', 'gender' => 'male']),
            self::port('c'),
        ], $input['ports']);
    }

    public function testDirectionOnlyDifferenceIsChangedAndApplied(): void
    {
        $mine = self::row(['ports' => [self::port('a'), self::port('b')]]);
        $other = self::row(['ports' => [self::port('a', ['direction' => 'out']), self::port('b')]]);
        $diff = DefinitionDiff::between($mine, $other);
        $this->assertSame([
            ['port_key' => str_repeat('a', 16), 'mine' => self::port('a'), 'other' => self::port('a', ['direction' => 'out'])],
        ], $diff['ports']['changed']);
        $this->assertFalse($diff['empty']);
        $input = DefinitionDiff::apply($mine, $other, ['update_ports' => [str_repeat('a', 16)]] + self::NONE);
        $this->assertSame(['out', 'none'], array_column($input['ports'], 'direction'));
    }

    public function testApplyNothingReturnsMine(): void
    {
        $mine = self::row(['memo' => '自分']);
        $other = self::row(['name' => '相手', 'ports' => [self::port('c')]]);
        $input = DefinitionDiff::apply($mine, $other, self::NONE);
        foreach (['kind', 'maker', 'model', 'name', 'purchase_url', 'manual_url', 'memo', 'width_cm', 'depth_cm', 'height_cm', 'cable_length_cm', 'ports'] as $f) {
            $this->assertSame($mine[$f], $input[$f], $f);
        }
    }

    public function testApplyRejectsUnknownSelection(): void
    {
        $mine = self::row(['ports' => [self::port('a'), self::port('b')]]);
        $other = self::row(['name' => '相手', 'ports' => [self::port('a', ['label' => '変えた']), self::port('c')]]);
        $this->assertSame(['fields'], array_keys(self::applyFails($mine, $other, ['fields' => ['memo']] + self::NONE)));
        $this->assertSame(['fields'], array_keys(self::applyFails($mine, $other, ['fields' => 'name'] + self::NONE)));
        $this->assertSame(['add_ports'], array_keys(self::applyFails($mine, $other, ['add_ports' => [str_repeat('a', 16)]] + self::NONE)));
        $this->assertSame(['update_ports'], array_keys(self::applyFails($mine, $other, ['update_ports' => [str_repeat('c', 16)]] + self::NONE)));
        $this->assertSame(['remove_ports'], array_keys(self::applyFails($mine, $other, ['remove_ports' => [str_repeat('f', 16)]] + self::NONE)));
        $this->assertSame(['remove_ports'], array_keys(self::applyFails($mine, $other, ['remove_ports' => [1]] + self::NONE)));
    }

    public function testApplyOver100PortsIs422(): void
    {
        $key = static fn (int $i): string => sprintf('%016x', $i);
        $p = static fn (int $i): array => ['port_key' => $key($i), 'label' => "P$i", 'shape' => 'usb-c', 'gender' => 'female', 'standard' => '', 'direction' => 'none'];
        $mine = self::row(['ports' => array_map($p, range(1, 60))]);
        $other = self::row(['ports' => array_map($p, range(101, 150))]);
        $fields = self::applyFails($mine, $other, ['add_ports' => array_map($key, range(101, 150))] + self::NONE);
        $this->assertArrayHasKey('ports', $fields);
    }

    public function testApplyKindChangeDropsCableLength(): void
    {
        $mine = self::row(['kind' => 'cable', 'cable_length_cm' => 150.0]);
        $other = self::row(['kind' => 'device', 'cable_length_cm' => null]);
        $input = DefinitionDiff::apply($mine, $other, ['fields' => ['kind']] + self::NONE);
        $this->assertSame('device', $input['kind']);
        $this->assertNull($input['cable_length_cm']);
    }
}

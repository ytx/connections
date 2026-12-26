<?php
declare(strict_types=1);

namespace Tests\Definitions;

use App\Definitions\DefinitionInput;
use App\Http\HttpError;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class DefinitionInputTest extends TestCase
{
    /** @param array<string,mixed> $body @return array<string,string> */
    private function fieldsOf(array $body): array
    {
        try {
            DefinitionInput::parse($body);
        } catch (HttpError $e) {
            $this->assertSame(422, $e->status);
            $this->assertSame('VALIDATION', $e->errorCode);
            $this->assertSame('入力を確かめてください', $e->getMessage());
            return $e->fields;
        }
        $this->fail('422 が投げられませんでした');
    }

    public function testMinimalInput(): void
    {
        $r = DefinitionInput::parse(['kind' => 'device', 'name' => ' Dock ']);
        $this->assertSame([
            'kind' => 'device', 'maker' => '', 'model' => '', 'name' => 'Dock',
            'purchase_url' => null, 'manual_url' => null, 'memo' => '',
            'width_cm' => null, 'depth_cm' => null, 'height_cm' => null, 'cable_length_cm' => null,
            'ports' => [],
        ], $r);
    }

    public function testFullInput(): void
    {
        $body = [
            'kind' => 'cable', 'maker' => 'Acme', 'model' => 'C-1', 'name' => 'ケーブル',
            'purchase_url' => 'https://example.com/buy', 'manual_url' => 'http://example.com/m.pdf',
            'memo' => "一行目\n二行目", 'width_cm' => 1.5, 'depth_cm' => 2, 'height_cm' => 3.0, 'cable_length_cm' => 180,
            'ports' => [
                ['port_key' => '0123456789abcdef', 'label' => 'A', 'shape' => 'usb-c', 'gender' => 'male', 'standard' => 'USB 3.2'],
                ['label' => 'B', 'shape' => 'hdmi', 'gender' => 'female', 'direction' => 'out'],
            ],
            'unknown' => 'x',
        ];
        $r = DefinitionInput::parse($body);
        $this->assertSame([
            'kind' => 'cable', 'maker' => 'Acme', 'model' => 'C-1', 'name' => 'ケーブル',
            'purchase_url' => 'https://example.com/buy', 'manual_url' => 'http://example.com/m.pdf',
            'memo' => "一行目\n二行目", 'width_cm' => 1.5, 'depth_cm' => 2.0, 'height_cm' => 3.0, 'cable_length_cm' => 180.0,
            'ports' => [
                ['port_key' => '0123456789abcdef', 'label' => 'A', 'shape' => 'usb-c', 'gender' => 'male', 'standard' => 'USB 3.2', 'direction' => 'none'],
                ['port_key' => null, 'label' => 'B', 'shape' => 'hdmi', 'gender' => 'female', 'standard' => '', 'direction' => 'out'],
            ],
        ], $r);
    }

    public function testEmojiAndJapanese(): void
    {
        $r = DefinitionInput::parse(['kind' => 'device', 'name' => 'USB-C ハブ 🔌', 'memo' => "a\r\nb\rc\td"]);
        $this->assertSame('USB-C ハブ 🔌', $r['name']);
        $this->assertSame("a\nb\nc\td", $r['memo']);
        $r = DefinitionInput::parse(['kind' => 'device', 'name' => 'x', 'memo' => "ハブ\n🔌"]);
        $this->assertSame("ハブ\n🔌", $r['memo']);
    }

    public function testCableLengthIsDroppedUnlessCable(): void
    {
        $this->assertNull(DefinitionInput::parse(['kind' => 'device', 'name' => 'x', 'cable_length_cm' => 180])['cable_length_cm']);
        $this->assertSame(180.0, DefinitionInput::parse(['kind' => 'cable', 'name' => 'x', 'cable_length_cm' => 180])['cable_length_cm']);
        // 捨てる欄は、誤りにしない
        $this->assertNull(DefinitionInput::parse(['kind' => 'adapter', 'name' => 'x', 'cable_length_cm' => 'abc'])['cable_length_cm']);
    }

    public function testNumbersAreRoundedToOneDecimal(): void
    {
        $r = DefinitionInput::parse(['kind' => 'device', 'name' => 'x', 'width_cm' => 12.34, 'depth_cm' => 12, 'height_cm' => 0.05]);
        $this->assertSame(12.3, $r['width_cm']);
        $this->assertSame(12.0, $r['depth_cm']);
        $this->assertSame(0.1, $r['height_cm']);
    }

    public function testCollectsAllErrors(): void
    {
        $f = $this->fieldsOf([
            'kind' => 'tv', 'name' => '',
            'ports' => [
                ['label' => 'a', 'shape' => 'usb-c', 'gender' => 'male'],
                ['label' => 'b', 'shape' => 'usb-c', 'gender' => 'male'],
                ['label' => 'c', 'shape' => 'unknown', 'gender' => 'male'],
            ],
        ]);
        $keys = array_keys($f);
        sort($keys);
        $this->assertSame(['kind', 'name', 'ports.2.shape'], $keys);
        foreach ($f as $msg) {
            $this->assertIsString($msg);
            $this->assertNotSame('', $msg);
        }
    }

    /** @return array<string,array{0:array<string,mixed>,1:string}> */
    public static function badInputs(): array
    {
        $ok = ['kind' => 'device', 'name' => 'x'];
        $port = ['label' => 'a', 'shape' => 'usb-c', 'gender' => 'male'];
        return [
            '名前が 201 文字' => [['name' => str_repeat('a', 201)] + $ok, 'name'],
            '名前が空白だけ' => [['name' => " \u{3000} "] + $ok, 'name'],
            '名前が配列' => [['name' => ['a']] + $ok, 'name'],
            '名前が無い' => [['kind' => 'device'], 'name'],
            '型番も名前も空' => [['kind' => 'device', 'model' => '', 'name' => ''], 'name'],
            '型番も名前も空白だけ' => [['kind' => 'device', 'model' => " \u{3000} ", 'name' => ' '], 'name'],
            '型番はあるが名前が 201 文字' => [['kind' => 'device', 'model' => 'ABC-1', 'name' => str_repeat('a', 201)], 'name'],
            'kind が無い' => [['name' => 'x'], 'kind'],
            'maker が 101 文字' => [$ok + ['maker' => str_repeat('a', 101)], 'maker'],
            'model が 101 文字' => [$ok + ['model' => str_repeat('a', 101)], 'model'],
            'URL が javascript' => [$ok + ['purchase_url' => 'javascript:alert(1)'], 'purchase_url'],
            'URL が ftp' => [$ok + ['manual_url' => 'ftp://example.com/'], 'manual_url'],
            'URL にホスト名なし' => [$ok + ['purchase_url' => 'https://'], 'purchase_url'],
            'URL に空白' => [$ok + ['purchase_url' => 'https://example.com/a b'], 'purchase_url'],
            'URL に改行' => [$ok + ['purchase_url' => "https://example.com/a\nb"], 'purchase_url'],
            'URL が 2049 文字' => [$ok + ['manual_url' => 'https://example.com/' . str_repeat('a', 2029)], 'manual_url'],
            'URL が文字列でない' => [$ok + ['manual_url' => 5], 'manual_url'],
            'URL が日本語を含んで 2049 文字' => [$ok + ['manual_url' => 'https://example.com/' . str_repeat('あ', 2029)], 'manual_url'],
            'URL に C1 制御文字' => [$ok + ['purchase_url' => "https://example.com/a\u{85}b"], 'purchase_url'],
            'URL に DEL' => [$ok + ['purchase_url' => "https://example.com/a\x7Fb"], 'purchase_url'],
            'メモが 2001 文字' => [$ok + ['memo' => str_repeat('a', 2001)], 'memo'],
            'メモに NUL' => [$ok + ['memo' => "a\x00b"], 'memo'],
            '名前に BEL' => [['name' => "a\x07"] + $ok, 'name'],
            '名前に改行' => [['name' => "a\nb"] + $ok, 'name'],
            'width が文字列' => [$ok + ['width_cm' => '12'], 'width_cm'],
            'width が 0' => [$ok + ['width_cm' => 0], 'width_cm'],
            'width が 10000' => [$ok + ['width_cm' => 10000], 'width_cm'],
            'depth が 9999.95' => [$ok + ['depth_cm' => 9999.95], 'depth_cm'],
            'width が true' => [$ok + ['width_cm' => true], 'width_cm'],
            'height が負' => [$ok + ['height_cm' => -1], 'height_cm'],
            'cable が 0（cable）' => [['kind' => 'cable'] + $ok + ['cable_length_cm' => 0], 'cable_length_cm'],
            'ports がオブジェクト' => [$ok + ['ports' => ['a' => $port]], 'ports'],
            'ports が文字列' => [$ok + ['ports' => 'x'], 'ports'],
            'ポートが 101 個' => [$ok + ['ports' => array_fill(0, 101, $port)], 'ports'],
            'ポートが文字列' => [$ok + ['ports' => ['x']], 'ports.0'],
            'label が 61 文字' => [$ok + ['ports' => [$port, ['label' => str_repeat('a', 61)] + $port]], 'ports.1.label'],
            'shape が無い' => [$ok + ['ports' => [['label' => 'a', 'gender' => 'male']]], 'ports.0.shape'],
            'gender が none' => [$ok + ['ports' => [['gender' => 'none'] + $port]], 'ports.0.gender'],
            'direction が IN' => [$ok + ['ports' => [['direction' => 'IN'] + $port]], 'ports.0.direction'],
            'direction が both' => [$ok + ['ports' => [['direction' => 'both'] + $port]], 'ports.0.direction'],
            'direction が null' => [$ok + ['ports' => [['direction' => null] + $port]], 'ports.0.direction'],
            'direction が配列' => [$ok + ['ports' => [['direction' => ['in']] + $port]], 'ports.0.direction'],
            'standard が 61 文字' => [$ok + ['ports' => [['standard' => str_repeat('a', 61)] + $port]], 'ports.0.standard'],
            'port_key が XYZ' => [$ok + ['ports' => [['port_key' => 'XYZ'] + $port]], 'ports.0.port_key'],
            'port_key が大文字' => [$ok + ['ports' => [['port_key' => '0123456789ABCDEF'] + $port]], 'ports.0.port_key'],
            'port_key が空' => [$ok + ['ports' => [['port_key' => ''] + $port]], 'ports.0.port_key'],
            'port_key が数値' => [$ok + ['ports' => [['port_key' => 1234567890123456] + $port]], 'ports.0.port_key'],
            'port_key が重複' => [$ok + ['ports' => [['port_key' => '0123456789abcdef'] + $port, ['port_key' => '0123456789abcdef'] + $port]], 'ports.1.port_key'],
            '正しくない UTF-8' => [['name' => "a\xff"] + $ok, 'name'],
            'メモが正しくない UTF-8' => [$ok + ['memo' => "\xff"], 'memo'],
        ];
    }

    /** @param array<string,mixed> $body */
    #[DataProvider('badInputs')]
    public function testRejects(array $body, string $key): void
    {
        $f = $this->fieldsOf($body);
        $this->assertArrayHasKey($key, $f);
        $this->assertNotSame('', $f[$key]);
    }

    public function testExactLimitsPass(): void
    {
        $port = ['label' => str_repeat('あ', 60), 'shape' => 'other', 'gender' => 'female', 'standard' => str_repeat('a', 60)];
        $r = DefinitionInput::parse([
            'kind' => 'cable', 'name' => str_repeat('a', 200), 'maker' => str_repeat('a', 100), 'model' => str_repeat('a', 100),
            'memo' => str_repeat('a', 2000), 'width_cm' => 0.1, 'depth_cm' => 9999.9, 'height_cm' => 0.14, 'cable_length_cm' => 9999.94,
            'purchase_url' => 'https://example.com/' . str_repeat('a', 2028),
            'ports' => array_fill(0, 100, $port),
        ]);
        $this->assertSame(200, mb_strlen($r['name']));
        $this->assertSame(2000, mb_strlen($r['memo']));
        $this->assertCount(100, $r['ports']);
        $this->assertSame(0.1, $r['width_cm']);
        $this->assertSame(9999.9, $r['depth_cm']);
        $this->assertSame(2048, strlen((string) $r['purchase_url']));
        $r = DefinitionInput::parse(['kind' => 'device', 'name' => str_repeat('🔌', 200)]);
        $this->assertSame(200, mb_strlen($r['name']));
    }

    public function testUrlLengthCountsCharacters(): void
    {
        // 日本語は 1 文字 3 バイト。バイトでは 2048 を超えるが、文字数では 2048
        $url = 'https://example.com/' . str_repeat('あ', 2028);
        $r = DefinitionInput::parse(['kind' => 'device', 'name' => 'x', 'purchase_url' => $url]);
        $this->assertSame($url, $r['purchase_url']);
        $f = $this->fieldsOf(['kind' => 'device', 'name' => 'x', 'purchase_url' => $url . 'あ']);
        $this->assertSame('URL は 2048 文字以内で入れてください', $f['purchase_url']);
    }

    public function testUrlControlCharacterMessage(): void
    {
        $f = $this->fieldsOf(['kind' => 'device', 'name' => 'x', 'purchase_url' => "https://example.com/\u{9F}", 'manual_url' => "https://example.com/\x01"]);
        $this->assertSame('URL に使えない文字が入っています', $f['purchase_url']);
        $this->assertSame('URL に使えない文字が入っています', $f['manual_url']);
    }

    public function testPortMessages(): void
    {
        $port = ['label' => 'a', 'shape' => 'usb-c', 'gender' => 'male'];
        $f = $this->fieldsOf(['kind' => 'device', 'name' => 'x', 'ports' => [
            ['label' => 'ok'] + $port,
            ['label' => str_repeat('a', 61)] + $port,
            ['label' => 5] + $port,
            ['label' => "a\x07"] + $port,
            ['standard' => str_repeat('a', 61)] + $port,
            ['standard' => 5] + $port,
            ['standard' => "a\x07"] + $port,
        ]]);
        $this->assertSame([
            'ports.1.label' => 'ポートの名前は 60 文字以内で入れてください',
            'ports.2.label' => 'ポートの名前は文字で入れてください',
            'ports.3.label' => 'ポートの名前に使えない文字が入っています',
            'ports.4.standard' => '規格は 60 文字以内で入れてください',
            'ports.5.standard' => '規格は文字で入れてください',
            'ports.6.standard' => '規格に使えない文字が入っています',
        ], $f);
    }

    public function testNameMayBeEmptyWhenModelIsGiven(): void
    {
        $r = DefinitionInput::parse(['kind' => 'device', 'model' => ' ABC-1 ', 'name' => '']);
        $this->assertSame('', $r['name']);
        $this->assertSame('ABC-1', $r['model']);
        // 名前の欄が無くても、null でも、空として通る
        $this->assertSame('', DefinitionInput::parse(['kind' => 'device', 'model' => 'ABC-1'])['name']);
        $this->assertSame('', DefinitionInput::parse(['kind' => 'device', 'model' => 'ABC-1', 'name' => null])['name']);
        // 型番が空でも、名前があれば通る（これまでどおり）
        $this->assertSame('Dock', DefinitionInput::parse(['kind' => 'device', 'model' => '', 'name' => 'Dock'])['name']);
    }

    public function testModelOrNameIsRequired(): void
    {
        $message = '型番か製品名の、どちらかを入れてください';
        $this->assertSame(['name' => $message], $this->fieldsOf(['kind' => 'device', 'model' => '', 'name' => '']));
        $this->assertSame(['name' => $message], $this->fieldsOf(['kind' => 'device', 'model' => " \u{3000} ", 'name' => " \u{3000} "]));
        $this->assertSame(['name' => $message], $this->fieldsOf(['kind' => 'device']));
        // 名前の長さの誤りは、これまでの文
        $this->assertSame(['name' => '名前は 200 文字以内で入れてください'], $this->fieldsOf(['kind' => 'device', 'model' => 'ABC-1', 'name' => str_repeat('a', 201)]));
        // 型番の誤りがあるときは、型番の誤りだけを出す（両方が空とは言わない）
        $this->assertSame(['model' => '型番は 100 文字以内で入れてください'], $this->fieldsOf(['kind' => 'device', 'model' => str_repeat('a', 101), 'name' => '']));
    }

    public function testPortLabelMayBeEmpty(): void
    {
        $port = ['shape' => 'hdmi', 'gender' => 'female', 'direction' => 'in'];
        $r = DefinitionInput::parse(['kind' => 'device', 'name' => 'x', 'ports' => [
            ['label' => ''] + $port, ['label' => " \u{3000} "] + $port, $port, ['label' => null] + $port,
        ]]);
        $this->assertSame(['', '', '', ''], array_column($r['ports'], 'label'));
        $f = $this->fieldsOf(['kind' => 'device', 'name' => 'x', 'ports' => [['label' => str_repeat('a', 61)] + $port]]);
        $this->assertSame(['ports.0.label' => 'ポートの名前は 60 文字以内で入れてください'], $f);
    }

    public function testDirection(): void
    {
        $port = ['label' => 'a', 'shape' => 'hdmi', 'gender' => 'female'];
        $r = DefinitionInput::parse(['kind' => 'device', 'name' => 'x', 'ports' => [
            $port, ['direction' => 'none'] + $port, ['direction' => 'in'] + $port, ['direction' => 'out'] + $port,
        ]]);
        $this->assertSame(['none', 'none', 'in', 'out'], array_column($r['ports'], 'direction'));
        $this->assertSame(['none', 'in', 'out'], DefinitionInput::DIRECTIONS);
    }

    public function testDirectionErrorsAreCollectedWithOthers(): void
    {
        $port = ['label' => 'a', 'shape' => 'hdmi', 'gender' => 'female'];
        $f = $this->fieldsOf(['kind' => 'device', 'name' => '', 'ports' => [
            ['direction' => 'IN'] + $port,
            ['direction' => 'out', 'shape' => 'unknown'] + $port,
            ['direction' => null, 'label' => ''] + $port,
            ['direction' => ['in']] + $port,
            ['direction' => 'both'] + $port,
        ]]);
        $this->assertSame([
            'name' => '型番か製品名の、どちらかを入れてください',
            'ports.0.direction' => '向きを選んでください',
            'ports.1.shape' => '形を選んでください',
            'ports.2.direction' => '向きを選んでください',
            'ports.3.direction' => '向きを選んでください',
            'ports.4.direction' => '向きを選んでください',
        ], $f);
    }

    public function testEmptyUrlIsNull(): void
    {
        $r = DefinitionInput::parse(['kind' => 'device', 'name' => 'x', 'purchase_url' => '', 'manual_url' => null]);
        $this->assertNull($r['purchase_url']);
        $this->assertNull($r['manual_url']);
    }
}

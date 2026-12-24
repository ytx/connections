<?php
declare(strict_types=1);

namespace Tests\Places;

use App\Places\NameInput;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class NameInputTest extends TestCase
{
    public function testTrimsSpaces(): void
    {
        $this->assertSame('自宅', NameInput::parse(" \u{3000}自宅 ", 60, true));
    }

    public function testCountsCharactersNotBytes(): void
    {
        $this->assertSame(str_repeat('あ', 60), NameInput::parse(str_repeat('あ', 60), 60, true));
        $this->expectException(\InvalidArgumentException::class);
        $this->expectExceptionMessage('名前は 60 文字以内で入れてください');
        NameInput::parse(str_repeat('あ', 61), 60, true);
    }

    public function testEmojiIsAllowed(): void
    {
        $this->assertSame('居間📺', NameInput::parse('居間📺', 60, true));
    }

    public function testEmptyIsNullWhenOptional(): void
    {
        $this->assertNull(NameInput::parse('  ', 100, false));
        $this->assertNull(NameInput::parse('', 100, false));
        $this->assertNull(NameInput::parse(null, 100, false));
    }

    /** @return array<string,array{0:mixed,1:string}> */
    public static function bad(): array
    {
        return [
            '空' => ['', '名前を入れてください'],
            '空白だけ' => [" \u{3000} ", '名前を入れてください'],
            'null' => [null, '名前を入れてください'],
            '改行' => ["自宅\n2 階", '名前に使えない文字が入っています'],
            '末尾の改行' => ["自宅\n", '名前に使えない文字が入っています'],
            'タブ' => ["自\t宅", '名前に使えない文字が入っています'],
            'DEL' => ["自宅\x7f", '名前に使えない文字が入っています'],
            'C1（NEL）' => ["自宅\u{85}", '名前に使えない文字が入っています'],
            '正しくない UTF-8' => ["\xff\xfe", '名前に使えない文字が入っています'],
            '配列' => [['自宅'], '名前は文字で入れてください'],
            '数値' => [12, '名前は文字で入れてください'],
            '真偽' => [true, '名前は文字で入れてください'],
        ];
    }

    #[DataProvider('bad')]
    public function testRejects(mixed $raw, string $message): void
    {
        $this->expectException(\InvalidArgumentException::class);
        $this->expectExceptionMessage($message);
        NameInput::parse($raw, 60, true);
    }

    public function testControlCharactersAreRejectedEvenWhenOptional(): void
    {
        $this->expectException(\InvalidArgumentException::class);
        NameInput::parse("\x00", 100, false);
    }
}

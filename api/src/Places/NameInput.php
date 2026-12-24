<?php
declare(strict_types=1);

namespace App\Places;

/** 場所や実物の名前の読み方。HTTP のことは知らない（誤りは、呼ぶ側が 422 に直す） */
final class NameInput
{
    /**
     * 前後の空白（全角の空白を含む）を除いた名前。空は、$required なら誤り、そうでなければ null。
     *
     * @throws \InvalidArgumentException 文字列でない、制御文字（C0、C1、改行、タブ）がある、正しい UTF-8 でない、長すぎる。
     *         文は、欄に出す日本語
     */
    public static function parse(mixed $raw, int $max, bool $required): ?string
    {
        if ($raw === null) {
            $raw = '';
        }
        if (!is_string($raw)) {
            throw new \InvalidArgumentException('名前は文字で入れてください');
        }
        if (!mb_check_encoding($raw, 'UTF-8') || preg_match('/[\x00-\x1F\x7F]|[\x{80}-\x{9F}]/u', $raw) !== 0) {
            throw new \InvalidArgumentException('名前に使えない文字が入っています');
        }
        $name = preg_replace('/^[\s\x{3000}]+|[\s\x{3000}]+$/u', '', $raw) ?? '';
        if ($name === '') {
            if ($required) {
                throw new \InvalidArgumentException('名前を入れてください');
            }
            return null;
        }
        if (mb_strlen($name) > $max) {
            throw new \InvalidArgumentException("名前は {$max} 文字以内で入れてください");
        }
        return $name;
    }
}

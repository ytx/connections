<?php
declare(strict_types=1);

namespace App\Places;

/**
 * 結線の本文が、場所の中身と合わない（DB を見て分かる誤り）。
 * 場所の行をロックした後で確かめるので、Connections が投げ、コントローラが 422 にする
 */
final class InvalidConnection extends \DomainException
{
    /** @param array<string,string> $fields 欄の名前（a、b、via、item）→ 日本語の文 */
    public function __construct(public readonly array $fields)
    {
        parent::__construct('結線の内容が正しくありません');
    }
}

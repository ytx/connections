<?php
declare(strict_types=1);

namespace App\Definitions;

/** 消そうとしたポートが、結線で使われている。labels は、そのポートの表示名（定義の並びの順。名前の無いポートは空文字） */
final class PortInUse extends \RuntimeException
{
    /** @param list<string> $labels */
    public function __construct(public readonly array $labels)
    {
        parent::__construct('結線で使っているポートは消せません');
    }
}

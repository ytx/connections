<?php
declare(strict_types=1);

namespace App\Definitions;

/** 写しを作ろうとした元の定義が、無い、隠されている、または公開中でない */
final class SourceUnavailable extends \RuntimeException
{
}

<?php
declare(strict_types=1);

namespace App\Definitions;

/** 写しを作ろうとした元の定義が、無い、または隠されている */
final class SourceUnavailable extends \RuntimeException
{
}

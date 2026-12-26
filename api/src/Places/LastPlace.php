<?php
declare(strict_types=1);

namespace App\Places;

/** 消そうとした場所が、持ち主の最後の 1 つ（場所は、いつも 1 つ以上ある。区切り 9 から） */
final class LastPlace extends \RuntimeException
{
}

<?php
declare(strict_types=1);

namespace App\Definitions;

/** 持ち主の定義が、すでに上限（Definitions::MAX_PER_OWNER）の数ある */
final class TooManyDefinitions extends \RuntimeException
{
}

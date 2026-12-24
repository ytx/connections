<?php
declare(strict_types=1);

namespace App\Definitions;

/** 消そうとした定義に、実物がある */
final class DefinitionInUse extends \RuntimeException
{
}

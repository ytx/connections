<?php
declare(strict_types=1);

namespace App\Definitions;

/** 保存しようとした定義の版番号が、いまの版番号と違う */
final class VersionConflict extends \RuntimeException
{
}

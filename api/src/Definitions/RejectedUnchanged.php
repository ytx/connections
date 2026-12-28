<?php
declare(strict_types=1);

namespace App\Definitions;

/** 公開を申し込んだ定義が、公開しない、と決まった後、中身を直していない */
final class RejectedUnchanged extends \RuntimeException
{
}

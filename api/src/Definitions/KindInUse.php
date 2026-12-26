<?php
declare(strict_types=1);

namespace App\Definitions;

/** 実物がある定義の種類を、ケーブルへ、またはケーブルから変えようとした（機器とアダプタの間は変えられる） */
final class KindInUse extends \RuntimeException
{
}

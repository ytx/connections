<?php
declare(strict_types=1);

namespace App;

/** SQL は成功したが、migrations への記録に失敗した。手で行を足すまで、次の実行は同じファイルをもう一度流してしまう */
final class MigrationRecordError extends MigrationError
{
}

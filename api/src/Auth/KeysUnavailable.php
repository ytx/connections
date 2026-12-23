<?php
declare(strict_types=1);

namespace App\Auth;

/** Google の公開鍵が手に入らない（取得にも失敗し、使えるキャッシュも無い） */
final class KeysUnavailable extends \RuntimeException
{
}

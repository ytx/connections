<?php
declare(strict_types=1);

namespace App\Auth;

/** ID トークンが検証を通らなかった。メッセージにトークンやメールアドレスを入れない */
final class InvalidIdToken extends \RuntimeException
{
}

<?php
declare(strict_types=1);

namespace App\Review;

/** 管理者が一覧で見た後に、持ち主が中身を直した（見た中身のハッシュと、いまの中身のハッシュが違う） */
final class ContentChanged extends \RuntimeException
{
}

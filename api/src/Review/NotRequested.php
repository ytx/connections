<?php
declare(strict_types=1);

namespace App\Review;

/** 公開を申し込まれていない（持ち主が、申し込んでいない・やめた）定義を、管理者が決めようとした */
final class NotRequested extends \RuntimeException
{
}

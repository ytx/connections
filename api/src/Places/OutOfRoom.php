<?php
declare(strict_types=1);

namespace App\Places;

/**
 * 部屋の中のもの（家具、実物）が、部屋の外にはみ出す。コントローラが 422 にし、$field の欄に文を出す。
 * 部屋を縮めるとき（家具・実物）、家具を広げる・動かすとき、実物を置くときに使う（区切り 6 の Task 4、5）
 */
final class OutOfRoom extends \RuntimeException
{
    public const MESSAGE = '中のものが、はみ出します';

    /** @param string $field 誤りを出す欄の名前（width_cm、depth_cm など） */
    public function __construct(
        public readonly string $field,
        string $message = self::MESSAGE,
    ) {
        parent::__construct($message);
    }
}

<?php
declare(strict_types=1);

namespace App\Places;

/**
 * 配置の要求が、DB の内容と合わない（部屋がその場所のものでない、ケーブルを置こうとした、
 * 位置の保存に、その部屋の家具・その部屋に置かれた実物でない id がある、結線図に載せる実物・載せる先の図が、その場所のものでない、
 * 図の位置の保存に、その図に載っていない実物の id がある）。コントローラが 422 にし、$field の欄に文を出す。
 * 部屋の外にはみ出すときは、OutOfRoom を使う
 */
final class InvalidPlacement extends \RuntimeException
{
    /** @param string $field 誤りを出す欄の名前（room_id、furniture、items、diagram_id） */
    public function __construct(
        public readonly string $field,
        string $message,
    ) {
        parent::__construct($message);
    }
}

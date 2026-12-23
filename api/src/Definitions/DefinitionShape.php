<?php
declare(strict_types=1);

namespace App\Definitions;

/** 定義の内容の形のうち、読み書き（Definitions）と差分（DefinitionDiff）が共に使う定数 */
final class DefinitionShape
{
    /** 大きさと長さの欄（cm、小数 1 桁まで。DB からは文字列で返る） */
    public const SIZES = ['width_cm', 'depth_cm', 'height_cm', 'cable_length_cm'];

    /** ポートの属性のうち、内容として比べるもの（port_key と並びは含めない） */
    public const PORT_ATTRS = ['label', 'shape', 'gender', 'standard', 'direction'];
}

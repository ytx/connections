<?php
declare(strict_types=1);

namespace App\Places;

/**
 * 2 つのポートが合うか（形とオス・メス）の判定。DB には触れない純粋な関数。
 * 判定はサーバのこの 1 か所だけで行う。結果は保存せず、応答を作るたびに、いまのポートの形とオス・メスから計算する。
 * 向き（入力、出力）は見ない（向きの警告は、画面の側で行う）。
 */
final class PortMatch
{
    /**
     * 形が違えば 'shape'。形が同じで、オスとメスの組でなければ 'gender'。合えば null
     *
     * @param array{shape:string, gender:string} $portA
     * @param array{shape:string, gender:string} $portB
     */
    public static function warning(array $portA, array $portB): ?string
    {
        if ($portA['shape'] !== $portB['shape']) {
            return 'shape';
        }
        $genders = [$portA['gender'], $portB['gender']];
        sort($genders);
        return $genders === ['female', 'male'] ? null : 'gender';
    }

    /**
     * 2 ポートのケーブルを A と B の間にはさむとき、A の側にさすケーブルのポートの行の id と、B の側にさす行の id。
     * 警告の数が少ない向きを選ぶ。同じなら、並びの順（1 個目を A に）
     *
     * @param array{shape:string, gender:string} $portA
     * @param array{shape:string, gender:string} $portB
     * @param array{0:array{id:int, shape:string, gender:string}, 1:array{id:int, shape:string, gender:string}} $cablePorts 並びの順
     * @return array{0:int, 1:int}
     */
    public static function cableEnds(array $portA, array $portB, array $cablePorts): array
    {
        [$first, $second] = $cablePorts;
        $inOrder = self::count($portA, $first) + self::count($second, $portB);
        $reversed = self::count($portA, $second) + self::count($first, $portB);
        return $reversed < $inOrder ? [$second['id'], $first['id']] : [$first['id'], $second['id']];
    }

    /** @param array{shape:string, gender:string} $x @param array{shape:string, gender:string} $y */
    private static function count(array $x, array $y): int
    {
        return self::warning($x, $y) === null ? 0 : 1;
    }
}

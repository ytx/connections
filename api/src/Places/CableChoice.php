<?php
declare(strict_types=1);

namespace App\Places;

/**
 * 線を引いたときに、2 つの端子の間にはさむ汎用のケーブルの選び方。DB には触れない純粋な関数。
 * 選び方はサーバのこの 1 か所だけ。形とオス・メスの判定は PortMatch に任せる。
 *
 * 1. 両端が別の実物で、そのまま合う（形が同じ、オスとメスの組）なら、直接。
 * 2. そうでなければ、汎用のケーブルを並びの順（generic_key の順）に見て、片方の端子が A に合い、もう片方が B に合う最初のもの。
 * 3. 無ければ、直接（警告つき）。両端が同じ実物なら、直接はつなげないので、無し。
 */
final class CableChoice
{
    /**
     * @param array{shape:string, gender:string} $portA
     * @param array{shape:string, gender:string} $portB
     * @param bool $sameItem 両端が同じ実物か
     * @param list<array{id:int, generic_key:string, ports:array{0:array{shape:string, gender:string}, 1:array{shape:string, gender:string}}}> $cables
     *   Definitions::genericCables() の形（generic_key の順）
     * @return array{0:'direct'}|array{0:'cable', 1:int}|array{0:'none'} はさむときは、汎用のケーブルの定義の id
     */
    public static function pick(array $portA, array $portB, bool $sameItem, array $cables): array
    {
        if (!$sameItem && PortMatch::warning($portA, $portB) === null) {
            return ['direct'];
        }
        foreach ($cables as $cable) {
            [$first, $second] = $cable['ports'];
            if (self::fits($portA, $first) && self::fits($second, $portB) || self::fits($portA, $second) && self::fits($first, $portB)) {
                return ['cable', $cable['id']];
            }
        }
        return $sameItem ? ['none'] : ['direct'];
    }

    /** @param array{shape:string, gender:string} $x @param array{shape:string, gender:string} $y */
    private static function fits(array $x, array $y): bool
    {
        return PortMatch::warning($x, $y) === null;
    }
}

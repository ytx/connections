<?php
declare(strict_types=1);

namespace App\Places;

use App\Definitions\Definitions;
use App\Definitions\SourceUnavailable;
use App\Definitions\TooManyDefinitions;

/**
 * 線を引いたとき（本文の via が auto）に、はさむケーブルを決め、自分の定義に写しを用意する。
 * 選び方は CableChoice。読み（端子、汎用のケーブル）と写しの用意は、場所のトランザクションの外で、先に行う
 * （場所の行 → 利用者の行、の順のロックを作らないため）。後の結線が失敗すると、写しだけが残るが、害は無い。
 * 読んだ後に端子が変わっていても、結線に警告が付くだけ（結線の検査は Connections::connect が、場所の行のロックの後に行う）。
 */
final class AutoCable
{
    public const NO_CABLE_MESSAGE = '合う汎用のケーブルがありません。線を引かずに、自分のケーブルを置いてからつないでください';

    public function __construct(
        private readonly \PDO $pdo,
        private readonly Definitions $definitions,
    ) {
    }

    /**
     * 場所の持ち主の確かめは、呼ぶ側が済ませている。
     *
     * @param array{item_id:int, port_id:int} $a
     * @param array{item_id:int, port_id:int} $b
     * @return array{definition_id:int}|null はさむケーブルの定義（自分の写し）。null は直接（端子が読めないときも。誤りは connect が出す）
     * @throws InvalidConnection 両端が同じ実物で、合う汎用のケーブルが無い
     * @throws TooManyDefinitions 写しを作るときに、定義の数が上限
     */
    public function via(int $placeId, int $ownerId, array $a, array $b): ?array
    {
        $portA = $this->port($placeId, $a);
        $portB = $this->port($placeId, $b);
        if ($portA === null || $portB === null) {
            return null;
        }
        $sameItem = $a['item_id'] === $b['item_id'];
        $cables = $this->definitions->genericCables();
        while (true) {
            $choice = CableChoice::pick($portA, $portB, $sameItem, $cables);
            if ($choice[0] === 'direct') {
                return null;
            }
            if ($choice[0] === 'none') {
                throw new InvalidConnection(['b' => self::NO_CABLE_MESSAGE]);
            }
            try {
                return ['definition_id' => $this->definitions->copyOfGeneric($ownerId, $choice[1])];
            } catch (SourceUnavailable) {
                // 読んだ後に、その汎用の定義が隠された。それを除いて、選び直す
                $cables = array_values(array_filter($cables, static fn (array $c): bool => $c['id'] !== $choice[1]));
            }
        }
    }

    /**
     * この場所の実物の、その定義のポートの形とオス・メス。ロックなしで読む。無ければ null
     *
     * @param array{item_id:int, port_id:int} $end
     * @return array{shape:string, gender:string}|null
     */
    private function port(int $placeId, array $end): ?array
    {
        $st = $this->pdo->prepare(
            'SELECT p.shape, p.gender FROM items i JOIN definition_ports p ON p.definition_id = i.definition_id
             WHERE i.place_id = ? AND i.id = ? AND p.id = ?'
        );
        $st->execute([$placeId, $end['item_id'], $end['port_id']]);
        $r = $st->fetch(\PDO::FETCH_ASSOC);
        return is_array($r) ? ['shape' => (string) $r['shape'], 'gender' => (string) $r['gender']] : null;
    }
}

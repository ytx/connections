<?php
declare(strict_types=1);

namespace App\Places;

/**
 * 結線図の線のずれ（diagram_lines の読み書き）。図ごと・結線ごとに、線の縦の線分を横にずらす量（図の座標）を持つ。HTTP のことは知らない。
 * 行が無い結線は、ずれ 0。図が消える・結線が消えると、行も消える（外部キーの ON DELETE CASCADE）。
 *
 * ロックの順は DiagramItems と同じ：トランザクションの前に Diagrams::placeIdOf で場所の id を読み、
 * トランザクションの最初の文で Places::ownedBy($placeId, $ownerId, true) で場所の行を押さえ、
 * その後で、図がまだその場所のものかを Diagrams::inLockedPlace で読み直す（読んだ後に消えていれば、見つからない扱い）。
 * 結線がその場所のものかは、ロックの後に、件数で確かめる。1 つでも誤りなら、何も書き換えない。
 *
 * @phpstan-type DiagramLineRow array{diagram_id:int, connection_id:int, dx:int}
 */
final class DiagramLines
{
    public const NOT_IN_PLACE_MESSAGE = 'この場所に無い結線があります。読み込み直してください';

    /**
     * @param Places $places 場所の持ち主の確かめと、場所の行のロックに使う（同じ PDO のもの）
     * @param Diagrams $diagrams 図の場所の id の読みと、ロックの後の読み直しに使う（同じ PDO のもの）
     */
    public function __construct(
        private readonly \PDO $pdo,
        private readonly Places $places,
        private readonly Diagrams $diagrams,
    ) {
    }

    /**
     * 線のずれをまとめて保存する。dx が 0 の行は、その行を消す（無ければ何もしない）。そのほかは、入れる・書き換える
     *
     * @param list<array{connection_id:int, dx:int}> $lines connection_id は重ならないこと（DiagramLineInput::lines が確かめる）
     * @throws \OutOfBoundsException その人の図が無い
     * @throws InvalidPlacement その図の場所の結線でない id がある（lines の欄）
     */
    public function save(int $diagramId, int $ownerId, array $lines): void
    {
        $placeId = $this->diagrams->placeIdOf($diagramId) ?? throw new \OutOfBoundsException('図がありません');
        $this->pdo->beginTransaction();
        try {
            if ($this->places->ownedBy($placeId, $ownerId, true) === null || !$this->diagrams->inLockedPlace($diagramId, $placeId)) {
                throw new \OutOfBoundsException('図がありません');
            }
            $ids = array_column($lines, 'connection_id');
            $st = $this->pdo->prepare('SELECT COUNT(*) FROM connections WHERE place_id = ? AND id IN (' . self::marks(count($ids)) . ')');
            $st->execute([$placeId, ...$ids]);
            if ((int) $st->fetchColumn() !== count($ids)) {
                throw new InvalidPlacement('lines', self::NOT_IN_PLACE_MESSAGE);
            }
            $zero = [];
            $params = [];
            foreach ($lines as $l) {
                if ($l['dx'] === 0) {
                    $zero[] = $l['connection_id'];
                } else {
                    array_push($params, $diagramId, $l['connection_id'], $l['dx']);
                }
            }
            if ($zero !== []) {
                $this->pdo->prepare('DELETE FROM diagram_lines WHERE diagram_id = ? AND connection_id IN (' . self::marks(count($zero)) . ')')
                    ->execute([$diagramId, ...$zero]);
            }
            if ($params !== []) {
                $this->pdo->prepare(
                    'INSERT INTO diagram_lines (diagram_id, connection_id, dx) VALUES '
                    . implode(', ', array_fill(0, intdiv(count($params), 3), '(?, ?, ?)'))
                    . ' AS n ON DUPLICATE KEY UPDATE dx = n.dx'
                )->execute($params);
            }
            $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /** 場所の全部の図の、線のずれ。diagram_id、connection_id の順 @return list<DiagramLineRow> */
    public function forPlace(int $placeId): array
    {
        $st = $this->pdo->prepare(
            'SELECT dl.diagram_id, dl.connection_id, dl.dx FROM diagram_lines dl
             JOIN diagrams d ON d.id = dl.diagram_id WHERE d.place_id = ? ORDER BY dl.diagram_id, dl.connection_id'
        );
        $st->execute([$placeId]);
        return array_map(static fn (array $r): array => [
            'diagram_id' => (int) $r['diagram_id'],
            'connection_id' => (int) $r['connection_id'],
            'dx' => (int) $r['dx'],
        ], $st->fetchAll(\PDO::FETCH_ASSOC));
    }

    private static function marks(int $n): string
    {
        return implode(', ', array_fill(0, $n, '?'));
    }
}

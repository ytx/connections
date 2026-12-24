<?php
declare(strict_types=1);

namespace App\Places;

/**
 * 場所 1 つぶんの内容（場所、実物が指す定義とポート、実物、結線）を読む。HTTP のことは知らない。
 * 問い合わせの数は、実物や結線の数に比例しない（場所、実物、定義、ポート、結線を 1 回ずつ）。
 *
 * @phpstan-import-type Item from Items
 * @phpstan-import-type Connection from Connections
 * @phpstan-type GraphPort array{id:int, port_key:string, label:string, shape:string, gender:string, standard:string, direction:string}
 * @phpstan-type GraphDefinition array{id:int, kind:string, maker:string, model:string, name:string, cable_length_cm:?float, ports:list<GraphPort>}
 * @phpstan-type GraphData array{place:array{id:int, name:string}, definitions:list<GraphDefinition>, items:list<Item>, connections:list<Connection>}
 */
final class Graph
{
    public function __construct(
        private readonly \PDO $pdo,
        private readonly Places $places,
        private readonly Items $items,
        private readonly Connections $connections,
    ) {
    }

    /**
     * その人の場所の内容。ほかの人の場所、無い場所は null。
     * すべてを 1 つのトランザクションの中で読む（同じ時点の内容にする）
     *
     * @return GraphData|null
     */
    public function load(int $placeId, int $ownerId): ?array
    {
        $this->pdo->beginTransaction();
        try {
            $place = $this->places->ownedBy($placeId, $ownerId);
            $result = $place === null ? null : [
                'place' => ['id' => $place['id'], 'name' => $place['name']],
                ...$this->contents($place['id']),
            ];
            $this->pdo->commit();
            return $result;
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * 定義の行（Definitions::find の Row）を、応答の GraphDefinition にする
     *
     * @param array{id:int, kind:string, maker:string, model:string, name:string, cable_length_cm:?float, ports:list<array<string,mixed>>} $row
     * @return GraphDefinition
     */
    public static function definition(array $row): array
    {
        return [
            'id' => $row['id'],
            'kind' => $row['kind'],
            'maker' => $row['maker'],
            'model' => $row['model'],
            'name' => $row['name'],
            'cable_length_cm' => $row['cable_length_cm'],
            'ports' => array_map(static fn (array $p): array => [
                'id' => (int) $p['id'],
                'port_key' => (string) $p['port_key'],
                'label' => (string) $p['label'],
                'shape' => (string) $p['shape'],
                'gender' => (string) $p['gender'],
                'standard' => (string) $p['standard'],
                'direction' => (string) $p['direction'],
            ], $row['ports']),
        ];
    }

    /** @return array{definitions:list<GraphDefinition>, items:list<Item>, connections:list<Connection>} */
    private function contents(int $placeId): array
    {
        $items = $this->items->inPlace($placeId);
        $ids = array_values(array_unique(array_column($items, 'definition_id')));
        $definitions = [];
        if ($ids !== []) {
            sort($ids);
            $in = implode(', ', array_fill(0, count($ids), '?'));
            $st = $this->pdo->prepare("SELECT id, kind, maker, model, name, cable_length_cm FROM definitions WHERE id IN ($in) ORDER BY id");
            $st->execute($ids);
            $rows = $st->fetchAll(\PDO::FETCH_ASSOC);

            $st = $this->pdo->prepare(
                "SELECT id, definition_id, port_key, label, shape, gender, standard, direction FROM definition_ports
                 WHERE definition_id IN ($in) ORDER BY definition_id, position, id"
            );
            $st->execute($ids);
            $ports = [];
            foreach ($st->fetchAll(\PDO::FETCH_ASSOC) as $p) {
                $ports[(int) $p['definition_id']][] = $p;
            }

            foreach ($rows as $r) {
                $id = (int) $r['id'];
                $definitions[] = self::definition([
                    'id' => $id,
                    'kind' => (string) $r['kind'],
                    'maker' => (string) $r['maker'],
                    'model' => (string) $r['model'],
                    'name' => (string) $r['name'],
                    'cable_length_cm' => $r['cable_length_cm'] === null ? null : (float) $r['cable_length_cm'],   // DECIMAL は文字列で返る
                    'ports' => $ports[$id] ?? [],
                ]);
            }
        }
        return ['definitions' => $definitions, 'items' => $items, 'connections' => $this->connections->inPlace($placeId)];
    }
}

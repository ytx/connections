<?php
declare(strict_types=1);

namespace App\Places;

/**
 * 場所 1 つぶんの内容（場所、実物が指す定義とポート、実物、結線、部屋、家具、結線図と、図に載っている行、線のずれ）を読む。HTTP のことは知らない。
 * 問い合わせの数は、実物や結線の数に比例しない（場所、実物、定義、ポート、結線、部屋、家具、結線図、図に載っている行、線のずれを 1 回ずつ）。
 *
 * @phpstan-import-type Item from Items
 * @phpstan-import-type Connection from Connections
 * @phpstan-import-type FurnitureRow from Furniture
 * @phpstan-import-type DiagramRow from Diagrams
 * @phpstan-import-type DiagramItemRow from Diagrams
 * @phpstan-import-type DiagramLineRow from DiagramLines
 * @phpstan-type GraphPort array{id:int, port_key:string, label:string, shape:string, gender:string, standard:string, direction:string}
 * @phpstan-type GraphDefinition array{id:int, kind:string, maker:string, model:string, name:string, cable_length_cm:?float, width_cm:?float, depth_cm:?float, height_cm:?float, ports:list<GraphPort>}
 * @phpstan-type GraphRoom array{id:int, name:string, width_cm:int, depth_cm:int}
 * @phpstan-type GraphFurniture array{id:int, room_id:int, name:string, x_cm:int, y_cm:int, width_cm:int, depth_cm:int}
 * @phpstan-type GraphData array{place:array{id:int, name:string}, definitions:list<GraphDefinition>, items:list<Item>, connections:list<Connection>, rooms:list<GraphRoom>, furniture:list<GraphFurniture>, diagrams:list<DiagramRow>, diagram_items:list<DiagramItemRow>, diagram_lines:list<DiagramLineRow>}
 */
final class Graph
{
    public function __construct(
        private readonly \PDO $pdo,
        private readonly Places $places,
        private readonly Items $items,
        private readonly Connections $connections,
        private readonly Rooms $rooms,
        private readonly Furniture $furniture,
        private readonly Diagrams $diagrams,
        private readonly DiagramLines $diagramLines,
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
     * 公開リンクの合言葉の場所の内容（load と同じ形）。無い・無効にされた合言葉は null。
     * 持ち主を見ない。すべてを 1 つのトランザクションの中で読む（ロックはしない）
     *
     * @return GraphData|null
     */
    public function loadShared(string $token): ?array
    {
        $this->pdo->beginTransaction();
        try {
            $place = $this->places->findShared($token);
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
     * @param array{id:int, kind:string, maker:string, model:string, name:string, cable_length_cm:?float, width_cm:?float, depth_cm:?float, height_cm:?float, ports:list<array<string,mixed>>} $row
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
            'width_cm' => $row['width_cm'],
            'depth_cm' => $row['depth_cm'],
            'height_cm' => $row['height_cm'],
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

    /**
     * 部屋の行（Rooms の Room）を、応答の GraphRoom にする（場所の id を除く）。部屋の API の応答も、これを使う
     *
     * @param array{id:int, place_id:int, name:string, width_cm:int, depth_cm:int} $r
     * @return GraphRoom
     */
    public static function room(array $r): array
    {
        return ['id' => $r['id'], 'name' => $r['name'], 'width_cm' => $r['width_cm'], 'depth_cm' => $r['depth_cm']];
    }

    /**
     * 家具の行（Furniture の FurnitureRow）を、応答の GraphFurniture にする（場所の id を除く）。家具の API の応答も、これを使う
     *
     * @param FurnitureRow $r
     * @return GraphFurniture
     */
    public static function furniture(array $r): array
    {
        return [
            'id' => $r['id'],
            'room_id' => $r['room_id'],
            'name' => $r['name'],
            'x_cm' => $r['x_cm'],
            'y_cm' => $r['y_cm'],
            'width_cm' => $r['width_cm'],
            'depth_cm' => $r['depth_cm'],
        ];
    }

    /** @return array{definitions:list<GraphDefinition>, items:list<Item>, connections:list<Connection>, rooms:list<GraphRoom>, furniture:list<GraphFurniture>, diagrams:list<DiagramRow>, diagram_items:list<DiagramItemRow>, diagram_lines:list<DiagramLineRow>} */
    private function contents(int $placeId): array
    {
        $items = $this->items->inPlace($placeId);
        $ids = array_values(array_unique(array_column($items, 'definition_id')));
        $definitions = [];
        if ($ids !== []) {
            sort($ids);
            $in = implode(', ', array_fill(0, count($ids), '?'));
            $st = $this->pdo->prepare("SELECT id, kind, maker, model, name, cable_length_cm, width_cm, depth_cm, height_cm FROM definitions WHERE id IN ($in) ORDER BY id");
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
                    // DECIMAL は文字列で返る
                    'cable_length_cm' => self::decimal($r['cable_length_cm']),
                    'width_cm' => self::decimal($r['width_cm']),
                    'depth_cm' => self::decimal($r['depth_cm']),
                    'height_cm' => self::decimal($r['height_cm']),
                    'ports' => $ports[$id] ?? [],
                ]);
            }
        }
        return [
            'definitions' => $definitions,
            'items' => $items,
            'connections' => $this->connections->inPlace($placeId),
            'rooms' => array_map(self::room(...), $this->rooms->inPlace($placeId)),
            'furniture' => array_map(self::furniture(...), $this->furniture->inPlace($placeId)),
            'diagrams' => $this->diagrams->inPlace($placeId),
            'diagram_items' => $this->diagrams->itemsInPlace($placeId),
            'diagram_lines' => $this->diagramLines->forPlace($placeId),
        ];
    }

    private static function decimal(mixed $v): ?float
    {
        return $v === null ? null : (float) $v;
    }
}

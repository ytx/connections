<?php
declare(strict_types=1);

namespace App\Definitions;

use App\Auth\AccountController;
use App\Http\HttpError;
use App\Http\Ids;
use App\Http\Request;
use App\Http\Response;

/**
 * 定義の API（登録、表示、直す、消す、探す）。
 * ほかの人の定義についての応答には、持ち主を示すもの（owner_id など）と系統（source、copies）を入れない。
 * 汎用の定義（GenericCatalog）は、generic の印だけを出す。
 * 公開の状態（publish）は、持ち主への応答（自分の定義の一覧、1 件、保存）にだけ入れる。探すの結果と、ほかの人の定義には入れない。
 * ほかの人の定義は、公開中のものだけが見える（ほかは、あることも教えない 404）。
 *
 * @phpstan-import-type Row from Definitions
 * @phpstan-import-type ListRow from Definitions
 * @phpstan-import-type RowPort from Definitions
 */
final class DefinitionController
{
    public const MAX_QUERY_LENGTH = 100;
    public const MAX_QUERY_WORDS = 5;
    public const MAX_PAGE = 100;

    public function __construct(
        private readonly Definitions $definitions,
        private readonly AccountController $auth,
    ) {
    }

    public function list(Request $request): Response
    {
        $viewerId = $this->viewer($request);
        return Response::json(['definitions' => $this->summaries($this->definitions->listByOwner($viewerId), $viewerId, true)]);
    }

    public function create(Request $request): Response
    {
        $viewerId = $this->viewer($request);
        $input = DefinitionInput::parse($request->json());
        // 登録では、送られた port_key を使わない（サーバが新しく振る）
        $input['ports'] = array_map(static fn (array $p): array => ['port_key' => null] + $p, $input['ports']);
        try {
            $id = $this->definitions->create($viewerId, $input);
        } catch (TooManyDefinitions) {
            throw self::tooMany();
        }
        $row = $this->definitions->find($id) ?? throw self::notFound();
        return Response::json(['definition' => $this->detail($row, $viewerId)], 201);
    }

    public function show(Request $request, string $id): Response
    {
        $viewerId = $this->viewer($request);
        return Response::json(['definition' => $this->detail($this->visible(Ids::path($id), $viewerId), $viewerId)]);
    }

    public function update(Request $request, string $id): Response
    {
        $viewerId = $this->viewer($request);
        $row = $this->owned(Ids::path($id), $viewerId);
        $body = $request->json();

        $errors = [];
        $input = null;
        try {
            $input = DefinitionInput::parse($body);
        } catch (HttpError $e) {
            $errors = $e->fields;
        }
        $version = $body['version'] ?? null;
        if (!is_int($version) || $version < 1) {
            $errors['version'] = '版番号が正しくありません';
        }
        if ($input !== null) {
            // 画面から直すときは、その定義にあるポートの識別子だけを受け付ける
            $known = array_flip(array_column($row['ports'], 'port_key'));
            foreach ($input['ports'] as $i => $port) {
                if ($port['port_key'] !== null && !isset($known[$port['port_key']])) {
                    $errors["ports.$i.port_key"] = 'ポートの識別子が正しくありません';
                }
            }
        }
        // $input === null と !is_int($version) は、$errors が空なら起きない。下で使う型を絞るために書く
        if ($errors !== [] || $input === null || !is_int($version)) {
            throw new HttpError(422, 'VALIDATION', '入力を確かめてください', $errors);
        }

        try {
            $updated = $this->definitions->replace($row['id'], $version, $input);
        } catch (VersionConflict) {
            throw self::versionConflict();
        } catch (KindInUse) {
            throw self::kindInUse();
        } catch (PortInUse $e) {
            throw self::portInUse($e);
        } catch (\OutOfBoundsException) {
            throw self::notFound();
        }
        return Response::json(['definition' => $this->detail($updated, $viewerId)]);
    }

    public function delete(Request $request, string $id): Response
    {
        $viewerId = $this->viewer($request);
        // 持ち主の確かめは、削除のトランザクションの前に済ませる（その中では、定義の行のロックを最初の文にする）
        $row = $this->owned(Ids::path($id), $viewerId);
        try {
            $this->definitions->delete($row['id']);
        } catch (DefinitionInUse) {
            throw new HttpError(409, 'DEFINITION_IN_USE', 'この定義の実物があるので、消せません');
        }
        return Response::json(['ok' => true]);
    }

    /** 「みんなに公開する」。200 で、定義を返す */
    public function publish(Request $request, string $id): Response
    {
        $viewerId = $this->viewer($request);
        // 持ち主の確かめは、トランザクションの前に済ませる（その中では、定義の行のロックを最初の文にする）
        $row = $this->owned(Ids::path($id), $viewerId);
        try {
            $this->definitions->requestPublish($row['id']);
        } catch (RejectedUnchanged) {
            throw new HttpError(409, 'REJECTED_UNCHANGED', '内容を直してから、もう一度、公開を申し込めます');
        } catch (SameAsSource) {
            throw new HttpError(409, 'SAME_AS_SOURCE', '取り込み元と同じ内容です。変えてから、公開できます');
        } catch (\OutOfBoundsException) {
            throw self::notFound();
        }
        $updated = $this->definitions->find($row['id']) ?? throw self::notFound();
        return Response::json(['definition' => $this->detail($updated, $viewerId)]);
    }

    /** 「公開をやめる」。200 で、定義を返す */
    public function unpublish(Request $request, string $id): Response
    {
        $viewerId = $this->viewer($request);
        $row = $this->owned(Ids::path($id), $viewerId);
        try {
            $this->definitions->withdrawPublish($row['id']);
        } catch (\OutOfBoundsException) {
            throw self::notFound();
        }
        $updated = $this->definitions->find($row['id']) ?? throw self::notFound();
        return Response::json(['definition' => $this->detail($updated, $viewerId)]);
    }

    public function catalog(Request $request): Response
    {
        $viewerId = $this->viewer($request);
        $errors = [];

        $q = $request->query['q'] ?? '';
        $words = [];
        if (!is_string($q) || !mb_check_encoding($q, 'UTF-8')) {
            $errors['q'] = '検索の言葉が正しくありません';
        } elseif (mb_strlen($q) > self::MAX_QUERY_LENGTH) {
            $errors['q'] = '検索の言葉は ' . self::MAX_QUERY_LENGTH . ' 文字以内で入れてください';
        } else {
            $split = preg_split('/[\s\x{3000}]+/u', $q, -1, PREG_SPLIT_NO_EMPTY) ?: [];
            $words = array_slice($split, 0, self::MAX_QUERY_WORDS);
        }

        $kind = $request->query['kind'] ?? '';
        if ($kind === '') {
            $kind = null;
        } elseif (!is_string($kind) || !in_array($kind, DefinitionInput::KINDS, true)) {
            $errors['kind'] = '種類を選んでください';
            $kind = null;
        }

        $rawPage = $request->query['page'] ?? '1';
        $page = 1;
        if (!is_string($rawPage) || preg_match('/\A[1-9][0-9]{0,2}\z/', $rawPage) !== 1 || (int) $rawPage > self::MAX_PAGE) {
            $errors['page'] = 'ページは 1 から ' . self::MAX_PAGE . ' の数字で指定してください';
        } else {
            $page = (int) $rawPage;
        }

        if ($errors !== []) {
            throw new HttpError(422, 'VALIDATION', '入力を確かめてください', $errors);
        }
        $found = $this->definitions->search($words, $kind, $page);
        return Response::json([
            'definitions' => $this->summaries($found['rows'], $viewerId, false),
            'page' => $page,
            // 次のページ（MAX_PAGE + 1）は 422 になるので、最後のページでは続きを示さない
            'has_more' => $found['has_more'] && $page < self::MAX_PAGE,
        ]);
    }

    /**
     * 応答の Detail を作る
     *
     * @param Row $row
     * @return array<string,mixed>
     */
    public function detail(array $row, int $viewerId): array
    {
        $mine = $row['owner_id'] === $viewerId;
        $latest = $mine && $row['source_definition_id'] !== null
            ? $this->definitions->latestVersions([$row['source_definition_id']])
            : [];
        $copyIds = $mine ? [] : $this->definitions->copyIdsOf($viewerId, [$row['id']]);
        $detail = self::summary($row, $mine, $latest, $copyIds) + [
            'purchase_url' => $row['purchase_url'],
            'manual_url' => $row['manual_url'],
            'memo' => $row['memo'],
            'width_cm' => $row['width_cm'],
            'depth_cm' => $row['depth_cm'],
            'height_cm' => $row['height_cm'],
            'cable_length_cm' => $row['cable_length_cm'],
            'ports' => self::publicPorts($row['ports']),
            'copies' => $mine ? $this->definitions->copiesOf($row['id']) : [],
            // 自分の定義の実物の数。ほかの人の定義では null（ほかの人が実物を持っているかは、だれにも見せない）
            'item_count' => $mine ? $this->definitions->itemCount($row['id']) : null,
        ];
        return $mine ? $detail + ['publish' => self::publishOf($row)] : $detail;
    }

    /**
     * 見てよい定義。無い、または、持ち主でなく、隠されているか公開中でない → 404
     * （公開中でない、ほかの人の定義は、あることも教えない。差分と更新の取り込みでは、取り込み元が無いのと同じ扱い）
     *
     * @return Row
     */
    public function visible(int $id, int $viewerId): array
    {
        $row = $this->definitions->find($id);
        if ($row === null
            || ($row['owner_id'] !== $viewerId && ($row['hidden'] || $row['publish_state'] !== Definitions::PUBLISHED))) {
            throw self::notFound();
        }
        return $row;
    }

    /**
     * 直してよい定義。visible に加えて、汎用の定義 → 404、持ち主でない（公開中のもの）→ 403
     * （汎用の定義は、だれも直せない。直す相手として、無いものと同じに扱う）
     *
     * @return Row
     */
    public function owned(int $id, int $viewerId): array
    {
        $row = $this->visible($id, $viewerId);
        if ($row['generic']) {
            throw self::notFound();
        }
        if ($row['owner_id'] !== $viewerId) {
            throw new HttpError(403, 'FORBIDDEN', 'この定義は直せません');
        }
        return $row;
    }

    /**
     * @param list<ListRow> $rows
     * @param bool $withPublish 自分の定義に、公開の状態を入れるか（自分の定義の一覧だけ。探すの結果には入れない）
     * @return list<array<string,mixed>>
     */
    private function summaries(array $rows, int $viewerId, bool $withPublish): array
    {
        $sourceIds = [];
        $othersIds = [];
        foreach ($rows as $r) {
            if ($r['owner_id'] === $viewerId) {
                if ($r['source_definition_id'] !== null) {
                    $sourceIds[] = $r['source_definition_id'];
                }
            } else {
                $othersIds[] = $r['id'];
            }
        }
        $latest = $this->definitions->latestVersions($sourceIds);
        $copyIds = $this->definitions->copyIdsOf($viewerId, $othersIds);
        return array_map(function (array $r) use ($viewerId, $latest, $copyIds, $withPublish): array {
            $mine = $r['owner_id'] === $viewerId;
            $s = self::summary($r, $mine, $latest, $copyIds);
            // port_count は、応答の型の並びのとおり、name と version の間に置く
            $s = array_slice($s, 0, 5, true) + ['port_count' => $r['port_count']] + array_slice($s, 5, null, true);
            return $withPublish && $mine ? $s + ['publish' => self::publishOf($r)] : $s;
        }, $rows);
    }

    /**
     * 持ち主に見せる、公開の状態と、公開しない理由
     *
     * @param Row|ListRow $r
     * @return array{state:string, reason:?string}
     */
    private static function publishOf(array $r): array
    {
        return ['state' => $r['publish_state'], 'reason' => $r['publish_reason']];
    }

    /**
     * Summary から port_count を除いたもの
     *
     * @param Row|ListRow $r
     * @param array<int,array{version:int, generic:bool}> $latest 取り込み元の id → いまの版番号と、汎用の定義か
     * @param array<int,list<int>> $copyIds 取り込み元の id → 見る人の写しの id
     * @return array<string,mixed>
     */
    private static function summary(array $r, bool $mine, array $latest, array $copyIds): array
    {
        $source = null;
        $sid = $r['source_definition_id'];
        if ($mine && $sid !== null && isset($latest[$sid])) {
            $remembered = (int) $r['source_version'];
            $source = [
                'id' => $sid,
                'version' => $remembered,
                'latest_version' => $latest[$sid]['version'],
                'has_update' => $latest[$sid]['version'] > $remembered,
                // 取り込み元が、アプリが用意する汎用の定義か（持ち主を示すものは増やさない）
                'generic' => $latest[$sid]['generic'],
            ];
        }
        return [
            'id' => $r['id'],
            'kind' => $r['kind'],
            'maker' => $r['maker'],
            'model' => $r['model'],
            'name' => $r['name'],
            'version' => $r['version'],
            'updated_at' => $r['updated_at'],
            'import_count' => $r['import_count'],
            'mine' => $mine,
            // アプリが用意する汎用の定義か。持ち主を示すものは、これだけ（持ち主の id や名前は出さない）
            'generic' => $r['generic'],
            'hidden' => $mine && $r['hidden'],
            'source' => $source,
            'my_copy_ids' => $mine ? [] : ($copyIds[$r['id']] ?? []),
        ];
    }

    /**
     * 応答に出すポート。行の id を除く（ポートは port_key で指す。行の id は、場所の内容の API だけが出す）
     *
     * @param list<RowPort> $ports
     * @return list<array{port_key:string, label:string, shape:string, gender:string, standard:string, direction:string}>
     */
    public static function publicPorts(array $ports): array
    {
        return array_map(static function (array $p): array {
            unset($p['id']);
            return $p;
        }, $ports);
    }

    private function viewer(Request $request): int
    {
        return $this->auth->requireUser($request)['id'];
    }

    /** @param string $code 実物を置く途中で写しを作るとき（実物の上限の TOO_MANY と見分ける）は DEFINITIONS_FULL */
    public static function tooMany(string $code = 'TOO_MANY'): HttpError
    {
        return new HttpError(409, $code, '定義は ' . Definitions::MAX_PER_OWNER . ' 個までです');
    }

    public static function versionConflict(): HttpError
    {
        return new HttpError(409, 'VERSION_CONFLICT', 'ほかの画面で変更されています。読み込み直してください');
    }

    /** 実物がある定義の種類を、ケーブルへ、またはケーブルから変えようとした */
    public static function kindInUse(): HttpError
    {
        return new HttpError(409, 'KIND_IN_USE', 'この定義の実物があるので、ケーブルと、ほかの種類の間では変えられません');
    }

    /**
     * 消そうとしたポートが使われている。message に、そのポートの表示名を入れる
     * （自分の定義のポートの名前なので、応答に入れてよい。ログには書かない）。
     * 名前の無いポートは「名前のないポート N 個」とまとめる（名前を作る処理は、画面だけが持つ）
     */
    public static function portInUse(PortInUse $e): HttpError
    {
        $named = array_values(array_filter($e->labels, static fn (string $l): bool => $l !== ''));
        $unnamed = count($e->labels) - count($named);
        if ($unnamed > 0) {
            $named[] = "名前のないポート {$unnamed} 個";
        }
        return new HttpError(409, 'PORT_IN_USE', '結線で使っているポートは消せません（' . implode('、', $named) . '）');
    }

    public static function notFound(): HttpError
    {
        return new HttpError(404, 'NOT_FOUND', '見つかりません');
    }
}

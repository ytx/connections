<?php
declare(strict_types=1);

namespace App\Definitions;

use App\Http\HttpError;

/**
 * アプリが用意する汎用の定義。一覧は generic_definitions.php（リポジトリの 1 つのファイル）に持ち、
 * デプロイの migrate の中で、毎回 DB に合わせる（sync）。
 *
 * - 持ち主は users の system_key = 'generic' の行（0019 が入れ、0022 が印を付ける。「はじめる」では作られず、鍵も持てない）。
 * - 汎用の定義だけが definitions.generic_key を持つ。写しには写さない。
 * - 汎用の定義は、いつも公開中（作るときに published にする。中身を直しても、確認待ちに戻らない。Definitions::resetPublishOnChange）。
 * - 作る・直すは、ふつうの定義と同じ Definitions の処理を通す（版番号と updated_at の決まり、ポートキーでの突き合わせ）。
 * - ファイルから消えたものは、消さずに隠す。戻せば、隠すのをやめる。何度流しても同じ結果になる。
 *
 * @phpstan-import-type Input from DefinitionInput
 * @phpstan-type Entry array{key:string, input:Input}
 */
final class GenericCatalog
{
    /** 汎用の定義の持ち主の users.system_key */
    public const OWNER_SYSTEM_KEY = 'generic';
    private const FILE = __DIR__ . '/generic_definitions.php';

    /**
     * @param ?\Closure(): list<Entry> $entries 一覧（テストで差し替える）。null ならファイルの一覧
     */
    public function __construct(
        private readonly \PDO $pdo,
        private readonly Definitions $definitions,
        private readonly ?\Closure $entries = null,
    ) {
    }

    /**
     * ファイルの一覧を読み、1 件ずつ DefinitionInput::parse を通したもの
     *
     * @return list<Entry>
     * @throws \UnexpectedValueException 一覧の形が正しくない
     */
    public static function entries(): array
    {
        return self::parseList(require self::FILE);
    }

    /**
     * @return list<Entry>
     * @throws \UnexpectedValueException
     */
    public static function parseList(mixed $raw): array
    {
        if (!is_array($raw) || !array_is_list($raw)) {
            throw new \UnexpectedValueException('汎用の定義の一覧が、配列の並びではありません');
        }
        $out = [];
        $seen = [];
        foreach ($raw as $i => $entry) {
            $key = is_array($entry) ? ($entry['key'] ?? null) : null;
            if (!is_string($key) || preg_match('/^[a-z0-9-]{1,40}$/D', $key) !== 1) {
                throw new \UnexpectedValueException("汎用の定義の {$i} 件目の key が正しくありません");
            }
            if (isset($seen[$key])) {
                throw new \UnexpectedValueException("汎用の定義の key が重なっています: {$key}");
            }
            $seen[$key] = true;
            unset($entry['key']);
            try {
                $input = DefinitionInput::parse($entry);
            } catch (HttpError $e) {
                throw new \UnexpectedValueException("汎用の定義 {$key} が正しくありません: " . implode(', ', array_keys($e->fields)));
            }
            foreach ($input['ports'] as $j => $port) {
                if ($port['port_key'] === null) {
                    throw new \UnexpectedValueException("汎用の定義 {$key} の {$j} 番目のポートに port_key がありません");
                }
            }
            $out[] = ['key' => $key, 'input' => $input];
        }
        return $out;
    }

    /**
     * DB を一覧に合わせる。持ち主の行が無ければ、何も書かずに例外
     *
     * @return array{created:int, updated:int, hidden:int}
     * @throws \RuntimeException 持ち主の行が無い
     * @throws \UnexpectedValueException 一覧の形が正しくない
     */
    public function sync(): array
    {
        $ownerId = $this->definitions->genericOwnerId();
        $entries = $this->entries !== null ? ($this->entries)() : self::entries();

        $existing = [];
        foreach ($this->pdo->query('SELECT id, generic_key, version, hidden_at FROM definitions WHERE generic_key IS NOT NULL') as $r) {
            $existing[(string) $r['generic_key']] = [
                'id' => (int) $r['id'],
                'version' => (int) $r['version'],
                'hidden' => $r['hidden_at'] !== null,
            ];
        }

        $counts = ['created' => 0, 'updated' => 0, 'hidden' => 0];
        $listed = [];
        foreach ($entries as $entry) {
            $key = $entry['key'];
            $listed[$key] = true;
            $row = $existing[$key] ?? null;
            if ($row === null) {
                $this->definitions->createGeneric($ownerId, $key, $entry['input']);
                $counts['created']++;
                continue;
            }
            // 内容が同じなら、replace は版番号も updated_at も変えない
            $after = $this->definitions->replace($row['id'], $row['version'], $entry['input']);
            $changed = $after['version'] !== $row['version'];
            if ($row['hidden']) {
                $this->definitions->setGenericHidden($row['id'], false);
                $changed = true;
            }
            if ($changed) {
                $counts['updated']++;
            }
        }
        foreach ($existing as $key => $row) {
            if (!isset($listed[$key]) && !$row['hidden']) {
                $this->definitions->setGenericHidden($row['id'], true);
                $counts['hidden']++;
            }
        }
        return $counts;
    }
}

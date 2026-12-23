<?php
declare(strict_types=1);

namespace App\Definitions;

use App\Http\HttpError;

/**
 * 2 つの定義の差分と、選んだ差分の適用。DB には触れない。
 * 差分は「相手のいまの内容」と「自分のいまの内容」を比べる。ポートは port_key で突き合わせる。
 *
 * @phpstan-import-type Row from Definitions
 * @phpstan-import-type RowPort from Definitions
 * @phpstan-import-type Input from DefinitionInput
 * @phpstan-type Diff array{fields:list<array{field:string, mine:mixed, other:mixed}>, ports:array{added:list<RowPort>, changed:list<array{port_key:string, mine:RowPort, other:RowPort}>, missing:list<array{port:RowPort, in_use:bool}>}, matched:int, empty:bool}
 * @phpstan-type Selection array{fields:list<string>, add_ports:list<string>, update_ports:list<string>, remove_ports:list<string>}
 */
final class DefinitionDiff
{
    public const SELECTION_KEYS = ['fields', 'add_ports', 'update_ports', 'remove_ports'];

    /**
     * @param Row $mine
     * @param Row $other
     * @param list<string> $usedPortKeys 自分のポートのうち、結線で使っているもののキー（呼ぶ側が調べて渡す）
     * @return Diff
     */
    public static function between(array $mine, array $other, array $usedPortKeys = []): array
    {
        $used = array_flip($usedPortKeys);
        $fields = [];
        foreach (DefinitionInput::FIELDS as $f) {
            if (!self::sameValue($f, $mine[$f], $other[$f])) {
                $fields[] = ['field' => $f, 'mine' => $mine[$f], 'other' => $other[$f]];
            }
        }

        $mineByKey = array_column($mine['ports'], null, 'port_key');
        $otherByKey = array_column($other['ports'], null, 'port_key');
        $added = [];
        $changed = [];
        $matched = 0;
        foreach ($other['ports'] as $p) {
            $key = $p['port_key'];
            if (!isset($mineByKey[$key])) {
                $added[] = $p;
                continue;
            }
            $matched++;
            if (!self::samePort($mineByKey[$key], $p)) {
                $changed[] = ['port_key' => $key, 'mine' => $mineByKey[$key], 'other' => $p];
            }
        }
        $missing = [];
        foreach ($mine['ports'] as $p) {
            if (!isset($otherByKey[$p['port_key']])) {
                $missing[] = ['port' => $p, 'in_use' => isset($used[$p['port_key']])];
            }
        }

        return [
            'fields' => $fields,
            'ports' => ['added' => $added, 'changed' => $changed, 'missing' => $missing],
            'matched' => $matched,
            'empty' => $fields === [] && $added === [] && $changed === [] && $missing === [],
        ];
    }

    /**
     * 選んだ差分を自分の内容に当てた入力。差分は、ここで計算し直す。
     * 使っているポートは、ここでは調べない（in_use は false として計算する）。取り込みで実際に消すときの判断は、
     * Definitions::writeContent が、ロックの後に行う（409 PORT_IN_USE）。
     *
     * @param Row $mine
     * @param Row $other
     * @param array<string,mixed> $selection Selection の形（検査する）
     * @return Input
     * @throws HttpError 422（選んだものが差分に無い、型が違う、結果が入力の決まりに合わない）
     */
    public static function apply(array $mine, array $other, array $selection): array
    {
        $diff = self::between($mine, $other);
        $sel = self::selection($selection, $diff);

        $body = self::bodyOf($mine);
        foreach (array_keys($sel['fields']) as $f) {
            $body[$f] = $other[$f];
        }
        $otherByKey = array_column($other['ports'], null, 'port_key');
        $ports = [];
        foreach ($mine['ports'] as $p) {
            $key = $p['port_key'];
            if (isset($sel['remove_ports'][$key])) {
                continue;
            }
            if (isset($sel['update_ports'][$key])) {
                foreach (DefinitionShape::PORT_ATTRS as $a) {
                    $p[$a] = $otherByKey[$key][$a];
                }
            }
            $ports[] = $p;
        }
        foreach ($diff['ports']['added'] as $p) {
            if (isset($sel['add_ports'][$p['port_key']])) {
                $ports[] = $p;
            }
        }
        $body['ports'] = $ports;
        return DefinitionInput::parse($body);
    }

    /**
     * 定義の内容を、そのまま入力にしたもの（写しを作るときに使う）
     *
     * @param Row $row
     * @return Input
     */
    public static function inputOf(array $row): array
    {
        return DefinitionInput::parse(self::bodyOf($row));
    }

    /**
     * 選んだものを検査し、キーの集合にする
     *
     * @param array<string,mixed> $selection
     * @param Diff $diff
     * @return array{fields:array<string,true>, add_ports:array<string,true>, update_ports:array<string,true>, remove_ports:array<string,true>}
     */
    private static function selection(array $selection, array $diff): array
    {
        $allowed = [
            'fields' => array_column($diff['fields'], 'field'),
            'add_ports' => array_column($diff['ports']['added'], 'port_key'),
            'update_ports' => array_column($diff['ports']['changed'], 'port_key'),
            'remove_ports' => array_map(
                static fn (array $m): string => $m['port']['port_key'],
                array_values(array_filter($diff['ports']['missing'], static fn (array $m): bool => !$m['in_use'])),
            ),
        ];
        $messages = [
            'fields' => '選んだ欄が、差分にありません',
            'add_ports' => '足すポートが、差分にありません',
            'update_ports' => '変えるポートが、差分にありません',
            'remove_ports' => '除くポートが、差分にないか、使っているので除けません',
        ];
        $out = [];
        $errors = [];
        foreach (self::SELECTION_KEYS as $k) {
            $v = $selection[$k] ?? [];
            $known = array_flip($allowed[$k]);
            $set = [];
            if (!is_array($v) || !array_is_list($v)) {
                $errors[$k] = '一覧で送ってください';
            } else {
                foreach ($v as $item) {
                    if (!is_string($item) || !isset($known[$item])) {
                        $errors[$k] = $messages[$k];
                        break;
                    }
                    $set[$item] = true;
                }
            }
            $out[$k] = $set;
        }
        if ($errors !== []) {
            throw new HttpError(422, 'VALIDATION', '差分を見直してください', $errors);
        }
        return $out;
    }

    /** @param Row $row @return array<string,mixed> DefinitionInput::parse に渡す本文 */
    private static function bodyOf(array $row): array
    {
        $body = [];
        foreach (DefinitionInput::FIELDS as $f) {
            $body[$f] = $row[$f];
        }
        $body['ports'] = $row['ports'];
        return $body;
    }

    private static function sameValue(string $field, mixed $a, mixed $b): bool
    {
        if (in_array($field, DefinitionShape::SIZES, true) && $a !== null && $b !== null) {
            // 大きさは、小数 1 桁までの値として比べる
            return (int) round((float) $a * 10) === (int) round((float) $b * 10);
        }
        return $a === $b;
    }

    /** @param RowPort $a @param RowPort $b */
    private static function samePort(array $a, array $b): bool
    {
        foreach (DefinitionShape::PORT_ATTRS as $attr) {
            if ($a[$attr] !== $b[$attr]) {
                return false;
            }
        }
        return true;
    }
}

<?php
declare(strict_types=1);

namespace App\Definitions;

use App\Http\HttpError;

/**
 * 定義の入力（JSON を配列にしたもの）の検査と整形。DB には触れない。
 * 誤りは、すべて集めてから 422 で投げる。文は画面も同じものを使う。
 *
 * @phpstan-type Port array{port_key:?string, label:string, shape:string, gender:string, standard:string, direction:string}
 * @phpstan-type Input array{kind:string, maker:string, model:string, name:string, purchase_url:?string, manual_url:?string, memo:string, width_cm:?float, depth_cm:?float, height_cm:?float, cable_length_cm:?float, ports:list<Port>}
 */
final class DefinitionInput
{
    public const KINDS = ['device', 'cable', 'adapter'];
    public const GENDERS = ['male', 'female'];
    /** ポートの向き。指定なし（USB や LAN、ケーブルの端子など）、入力、出力 */
    public const DIRECTIONS = ['none', 'in', 'out'];
    public const FIELDS = ['kind', 'maker', 'model', 'name', 'purchase_url', 'manual_url', 'memo', 'width_cm', 'depth_cm', 'height_cm', 'cable_length_cm'];
    public const MAX_PORTS = 100;
    /** 文字の欄の長さの上限（文字）。Claude の下書き（App\Draft\DraftMaker）も、同じ上限で切る */
    public const NAME_MAX = 200;
    public const MAKER_MAX = 100;
    public const MODEL_MAX = 100;
    public const LABEL_MAX = 60;
    public const STANDARD_MAX = 60;

    /** @param array<string,mixed> $body @return Input */
    public static function parse(array $body): array
    {
        $e = [];

        $kind = $body['kind'] ?? null;
        if (!is_string($kind) || !in_array($kind, self::KINDS, true)) {
            $e['kind'] = '種類を選んでください';
            $kind = '';
        }

        // 製品名は任意。型番と製品名の、どちらかは要る（どちらの欄にも誤りが無いときだけ見る）
        $name = self::text($body, 'name', 0, self::NAME_MAX, $e, '');
        $maker = self::text($body, 'maker', 0, self::MAKER_MAX, $e, '');
        $model = self::text($body, 'model', 0, self::MODEL_MAX, $e, '');
        if ($name === '' && $model === '' && !isset($e['name']) && !isset($e['model'])) {
            $e['name'] = '型番か製品名の、どちらかを入れてください';
        }

        $urls = [];
        foreach (['purchase_url', 'manual_url'] as $f) {
            $urls[$f] = self::url($body[$f] ?? null, $f, $e);
        }

        $memo = '';
        $m = $body['memo'] ?? '';
        if (!is_string($m)) {
            $e['memo'] = 'メモは文字で入れてください';
        } elseif (!self::cleanText($m, true)) {
            $e['memo'] = 'メモに使えない文字が入っています';
        } else {
            $m = str_replace(["\r\n", "\r"], "\n", $m);
            if (mb_strlen($m) > 2000) {
                $e['memo'] = 'メモは 2000 文字以内で入れてください';
            } else {
                $memo = $m;
            }
        }

        $sizes = [];
        foreach (DefinitionShape::SIZES as $f) {
            if ($f === 'cable_length_cm' && $kind !== 'cable') {
                $sizes[$f] = null; // ケーブル以外では使わない。誤りにしない
                continue;
            }
            $sizes[$f] = self::size($body[$f] ?? null, $f, $e);
        }

        $ports = self::ports($body['ports'] ?? [], $e);

        if ($e !== []) {
            throw new HttpError(422, 'VALIDATION', '入力を確かめてください', $e);
        }
        return [
            'kind' => $kind, 'maker' => $maker, 'model' => $model, 'name' => $name,
            'purchase_url' => $urls['purchase_url'], 'manual_url' => $urls['manual_url'], 'memo' => $memo,
            'width_cm' => $sizes['width_cm'], 'depth_cm' => $sizes['depth_cm'],
            'height_cm' => $sizes['height_cm'], 'cable_length_cm' => $sizes['cable_length_cm'],
            'ports' => $ports,
        ];
    }

    /** 正しい UTF-8 で、制御文字（許すなら改行とタブ以外）を含まない */
    private static function cleanText(string $s, bool $allowNewlineTab): bool
    {
        if (!mb_check_encoding($s, 'UTF-8')) {
            return false;
        }
        $re = $allowNewlineTab ? '/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]|[\x{80}-\x{9F}]/u' : '/[\x00-\x1F\x7F]|[\x{80}-\x{9F}]/u';
        return preg_match($re, $s) === 0;
    }

    /**
     * 前後の空白を除いた文字列。誤りなら $e に入れて '' を返す。
     * @param array<string,mixed> $src @param array<string,string> $e
     */
    private static function text(array $src, string $key, int $min, int $max, array &$e, string $emptyMsg, ?string $errKey = null): string
    {
        $errKey ??= $key;
        $label = ['name' => '名前', 'maker' => 'メーカー', 'model' => '型番', 'label' => 'ポートの名前', 'standard' => '規格'][$key] ?? $key;
        $v = $src[$key] ?? '';
        if ($v === null) {
            $v = '';
        }
        if (!is_string($v)) {
            $e[$errKey] = "{$label}は文字で入れてください";
            return '';
        }
        if (!self::cleanText($v, false)) {
            $e[$errKey] = "{$label}に使えない文字が入っています";
            return '';
        }
        $v = preg_replace('/^[\s\x{3000}]+|[\s\x{3000}]+$/u', '', $v) ?? '';
        if (mb_strlen($v) < $min) {
            $e[$errKey] = $emptyMsg;
            return '';
        }
        if (mb_strlen($v) > $max) {
            $e[$errKey] = "{$label}は {$max} 文字以内で入れてください";
            return '';
        }
        return $v;
    }

    /** @param array<string,string> $e */
    private static function url(mixed $v, string $key, array &$e): ?string
    {
        if ($v === null || $v === '') {
            return null;
        }
        $msg = 'http:// か https:// で始まる URL を入れてください';
        if (!is_string($v) || !mb_check_encoding($v, 'UTF-8')) {
            $e[$key] = $msg;
            return null;
        }
        if (!self::cleanText($v, false)) {
            $e[$key] = 'URL に使えない文字が入っています';
            return null;
        }
        if (mb_strlen($v) > 2048) {
            $e[$key] = 'URL は 2048 文字以内で入れてください';
            return null;
        }
        if (preg_match('/\s/u', $v) === 1 || preg_match('#^https?://#i', $v) !== 1) {
            $e[$key] = $msg;
            return null;
        }
        $host = parse_url($v, PHP_URL_HOST);
        if (!is_string($host) || $host === '') {
            $e[$key] = $msg;
            return null;
        }
        return $v;
    }

    /**
     * 大きさ（cm）。0.1〜9999.9 の数で、小数 1 桁に丸める。null はそのまま。
     * 実物のケーブルの長さ（App\Places\ItemInput）も、これを使う。
     *
     * @throws \InvalidArgumentException 数でない、範囲の外。文は、欄に出す日本語
     */
    public static function sizeValue(mixed $v): ?float
    {
        if ($v === null) {
            return null;
        }
        if (!is_int($v) && !is_float($v)) {
            throw new \InvalidArgumentException('数字で入れてください');
        }
        $r = is_float($v) && !is_finite($v) ? 0.0 : round((float) $v, 1);
        if ($r < 0.1 || $r > 9999.9) {
            throw new \InvalidArgumentException('0.1 から 9999.9 の間で入れてください');
        }
        return $r;
    }

    /** @param array<string,string> $e */
    private static function size(mixed $v, string $key, array &$e): ?float
    {
        try {
            return self::sizeValue($v);
        } catch (\InvalidArgumentException $ex) {
            $e[$key] = $ex->getMessage();
            return null;
        }
    }

    /** @param array<string,string> $e @return list<Port> */
    private static function ports(mixed $v, array &$e): array
    {
        if ($v === null) {
            return [];
        }
        if (!is_array($v) || !array_is_list($v)) {
            $e['ports'] = 'ポートは一覧で送ってください';
            return [];
        }
        if (count($v) > self::MAX_PORTS) {
            $e['ports'] = 'ポートは ' . self::MAX_PORTS . ' 個までです';
            return [];
        }
        $out = [];
        $seen = [];
        foreach ($v as $i => $p) {
            if (!is_array($p) || array_is_list($p) && $p !== []) {
                $e["ports.$i"] = 'ポートの形が正しくありません';
                continue;
            }
            $key = $p['port_key'] ?? null;
            if ($key !== null) {
                if (!is_string($key) || preg_match('/^[0-9a-f]{16}$/D', $key) !== 1) {
                    $e["ports.$i.port_key"] = 'ポートの識別子が正しくありません';
                    $key = null;
                } elseif (isset($seen[$key])) {
                    $e["ports.$i.port_key"] = 'ポートの識別子が重なっています';
                    $key = null;
                } else {
                    $seen[$key] = true;
                }
            }
            // 表示名は任意。空なら、画面が形と向きから名前を作って出す（作った名前は保存しない）
            $label = self::text($p, 'label', 0, self::LABEL_MAX, $e, '', "ports.$i.label");
            $standard = self::text($p, 'standard', 0, self::STANDARD_MAX, $e, '', "ports.$i.standard");
            $shape = $p['shape'] ?? null;
            if (!is_string($shape) || !in_array($shape, PortShapes::CODES, true)) {
                $e["ports.$i.shape"] = '形を選んでください';
                $shape = '';
            }
            $gender = $p['gender'] ?? null;
            if (!is_string($gender) || !in_array($gender, self::GENDERS, true)) {
                $e["ports.$i.gender"] = 'オスかメスを選んでください';
                $gender = '';
            }
            // 向きは、無ければ指定なし（向きを足す前の形の本文も通す）
            $direction = array_key_exists('direction', $p) ? $p['direction'] : 'none';
            if (!is_string($direction) || !in_array($direction, self::DIRECTIONS, true)) {
                $e["ports.$i.direction"] = '向きを選んでください';
                $direction = '';
            }
            $out[] = ['port_key' => $key, 'label' => $label, 'shape' => $shape, 'gender' => $gender, 'standard' => $standard, 'direction' => $direction];
        }
        return $out;
    }
}

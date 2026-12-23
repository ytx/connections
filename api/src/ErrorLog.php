<?php
declare(strict_types=1);

namespace App;

/** PHP のエラーを書き出す、公開されないログファイルの置き場所を決める */
final class ErrorLog
{
    /**
     * `<private>/var/php-error-<合言葉の sha256 の先頭 16 文字>.log`。ファイル名に推測できない文字列を入れる。
     * 合言葉が空なら（推測できるので）決めない。var/ が無ければ作り（0700）、書けないときも null
     */
    public static function path(string $privateDir, string $deployToken): ?string
    {
        if ($deployToken === '') {
            return null;
        }
        $var = $privateDir . '/var';
        if (!is_dir($var) && !@mkdir($var, 0700) && !is_dir($var)) {
            return null;
        }
        if (!is_writable($var)) {
            return null;
        }
        return $var . '/php-error-' . substr(hash('sha256', $deployToken), 0, 16) . '.log';
    }
}

<?php
declare(strict_types=1);

namespace App;

final class Config
{
    public static function load(string $path): self
    {
        $values = require $path;
        if (!is_array($values)) {
            throw new \UnexpectedValueException('設定ファイルが配列を返していません');
        }
        return new self($values);
    }

    public function __construct(private readonly array $values)
    {
    }

    public function get(string $key): string|int|bool
    {
        $node = $this->values;
        foreach (explode('.', $key) as $part) {
            if (!is_array($node) || !array_key_exists($part, $node)) {
                throw new \OutOfBoundsException("設定がありません: $key");
            }
            $node = $node[$part];
        }
        if (!is_string($node) && !is_int($node) && !is_bool($node)) {
            throw new \OutOfBoundsException("設定が値ではありません: $key");
        }
        return $node;
    }
}

<?php
declare(strict_types=1);

namespace App\Http;

final class HttpError extends \RuntimeException
{
    /** @param array<string,string> $fields 入力の誤りの、欄の名前 → 日本語の文（422 VALIDATION で使う） */
    public function __construct(
        public readonly int $status,
        public readonly string $errorCode,
        string $message,
        public readonly array $fields = [],
    ) {
        parent::__construct($message);
    }
}

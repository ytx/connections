<?php
declare(strict_types=1);

namespace App\Claude;

/**
 * Claude の Messages API を 1 回呼び、決まった形の JSON の答えを受け取る（設計書 5.16「Claude の API の事実」、5.17）。
 * 公開の確認（App\Review\ClaudeReviewer）と、定義の下書き（App\Draft\DraftMaker）が、共に使う。
 * 呼び直さない。type が message で、stop_reason が end_turn で、text のブロックがちょうど 1 つで、それが JSON のオブジェクトのときだけ ok。
 *
 * kind（結果の種類）：
 * - ok：答えを読めた（json に入る）
 * - refusal：安全のしくみが断った（stop_reason が refusal）
 * - cut：end_turn と refusal 以外の stop_reason（max_tokens で途中で切れた、など）
 * - bad_response：type が message でない、text のブロックが 1 つでない、text が JSON のオブジェクトでない
 * - http_error：誤りの本文（error.type）、2xx でない、応答の本文を読めない（JSON でない、64 KB を超える）
 * - timeout：呼べなかった（時間切れ、つながらない、curl が 64 KB を超えて読むのをやめた。通信の関数が投げた例外）
 *
 * ログに書くのは、状態コード、error.type、stop_reason、応答のヘッダの request-id、例外のクラスの名前だけ。
 * API キー、system と利用者の文、応答の本文、error.message は、書かない
 */
final class ClaudeClient
{
    public const URL = 'https://api.anthropic.com/v1/messages';
    public const API_VERSION = '2026-10-21';
    /** つなぐまでと、全体の制限時間（秒） */
    public const CONNECT_TIMEOUT_SEC = 5;
    public const TIMEOUT_SEC = 25;
    /** 受け取る応答の本文の上限（バイト）。超えたら、読まずに失敗にする */
    public const MAX_RESPONSE_BYTES = 65_536;

    /** @var \Closure(string, array<string,string>, string, int): array{status:int, body:string, request_id?:?string} */
    private readonly \Closure $transport;

    /**
     * @param ?callable(string, array<string,string>, string, int): array{status:int, body:string, request_id?:?string} $transport
     *   URL、ヘッダ、本文、制限時間（秒）を受け取り、状態コードと本文（と、あれば応答の request-id）を返す。
     *   つながらない・時間切れは例外。テストで差し替える。null なら curlPost()
     * @param string $logTag ログの行の頭に付ける名前（どの機能が呼んだか）
     */
    public function __construct(
        private readonly string $apiKey,
        private readonly string $model,
        ?callable $transport = null,
        private readonly string $logTag = 'claude',
    ) {
        $this->transport = $transport === null ? self::curlPost() : \Closure::fromCallable($transport);
    }

    /**
     * @param string $system 役目と規則（利用者の文を入れない）
     * @param string $user 利用者の番の文（1 つだけ）
     * @param array<string,mixed> $schema output_config.format の JSON のスキーマ
     * @return array{ok:bool, json:?array<mixed>, kind:string, input_tokens:?int, output_tokens:?int, request_id:string}
     *   request_id は、ログに書ける形の応答の request-id（無い・形が違えば「?」）
     */
    public function ask(string $system, string $user, array $schema, int $maxTokens): array
    {
        try {
            $body = self::encode([
                'model' => $this->model,
                'max_tokens' => $maxTokens,
                'system' => $system,
                'messages' => [['role' => 'user', 'content' => $user]],
                'output_config' => ['effort' => 'low', 'format' => ['type' => 'json_schema', 'schema' => $schema]],
            ]);
            $res = ($this->transport)(self::URL, [
                'x-api-key' => $this->apiKey,
                'anthropic-version' => self::API_VERSION,
                'content-type' => 'application/json',
            ], $body, self::TIMEOUT_SEC);
        } catch (\Throwable $e) {
            // 例外の文は書かない（接続先や値が入りうる）
            $this->log(sprintf('呼べませんでした: %s', $e::class));
            return self::result('timeout', '?');
        }
        return $this->read($res);
    }

    /**
     * JSON にする（日本語と「/」は、そのまま）。小数は短い形（サーバの serialize_precision は 17）
     *
     * @param array<string,mixed> $value
     */
    private static function encode(array $value): string
    {
        $prev = ini_set('serialize_precision', '-1');
        try {
            return json_encode(
                $value,
                JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION | JSON_INVALID_UTF8_SUBSTITUTE | JSON_THROW_ON_ERROR,
            );
        } finally {
            if ($prev !== false) {
                ini_set('serialize_precision', $prev);
            }
        }
    }

    /**
     * @param array{status:int, body:string, request_id?:?string} $res
     * @return array{ok:bool, json:?array<mixed>, kind:string, input_tokens:?int, output_tokens:?int, request_id:string}
     */
    private function read(array $res): array
    {
        $status = (int) $res['status'];
        $requestId = self::token($res['request_id'] ?? null);
        $raw = (string) $res['body'];
        $data = strlen($raw) > self::MAX_RESPONSE_BYTES ? null : json_decode($raw, true);
        if (!is_array($data)) {
            $this->log(sprintf('応答を読めません: status=%d request_id=%s', $status, $requestId));
            return self::result('http_error', $requestId);
        }
        // 状態コードではなく error.type を見る（200 でも、誤りの本文なら失敗）
        if (($data['type'] ?? null) === 'error' || $status < 200 || $status >= 300) {
            $type = self::token(is_array($data['error'] ?? null) ? ($data['error']['type'] ?? null) : null);
            $this->log(sprintf('誤りの応答: status=%d type=%s request_id=%s', $status, $type, $requestId));
            return self::result('http_error', $requestId);
        }
        $usage = is_array($data['usage'] ?? null) ? $data['usage'] : [];
        $in = is_int($usage['input_tokens'] ?? null) ? $usage['input_tokens'] : null;
        $out = is_int($usage['output_tokens'] ?? null) ? $usage['output_tokens'] : null;

        if (($data['type'] ?? null) !== 'message') {
            $this->log(sprintf('応答の type が message でない request_id=%s', $requestId));
            return self::result('bad_response', $requestId, $in, $out);
        }
        $stop = $data['stop_reason'] ?? null;
        if ($stop !== 'end_turn') {
            // refusal（安全のしくみが断った）、max_tokens（途中で切れた）など
            $this->log(sprintf('stop_reason=%s request_id=%s', self::token($stop), $requestId));
            return self::result($stop === 'refusal' ? 'refusal' : 'cut', $requestId, $in, $out);
        }
        // 位置ではなく type で選ぶ（thinking のブロックが先に来ることがある）。text のブロックは、ちょうど 1 つ
        $texts = array_values(array_filter(
            is_array($data['content'] ?? null) ? $data['content'] : [],
            static fn (mixed $block): bool => is_array($block) && ($block['type'] ?? null) === 'text',
        ));
        $text = count($texts) === 1 && is_string($texts[0]['text'] ?? null) ? $texts[0]['text'] : null;
        $json = $text === null ? null : json_decode($text, true);
        if (!is_array($json)) {
            $this->log(sprintf('答えの形が違います request_id=%s', $requestId));
            return self::result('bad_response', $requestId, $in, $out);
        }
        return ['ok' => true, 'json' => $json, 'kind' => 'ok', 'input_tokens' => $in, 'output_tokens' => $out, 'request_id' => $requestId];
    }

    /** @return array{ok:false, json:null, kind:string, input_tokens:?int, output_tokens:?int, request_id:string} */
    private static function result(string $kind, string $requestId, ?int $in = null, ?int $out = null): array
    {
        return ['ok' => false, 'json' => null, 'kind' => $kind, 'input_tokens' => $in, 'output_tokens' => $out, 'request_id' => $requestId];
    }

    /** ログに書く短い識別子。形が違えば「?」（改行などを、ログに入れない） */
    public static function token(mixed $v): string
    {
        return is_string($v) && preg_match('/\A[A-Za-z0-9_.\-]{1,64}\z/', $v) === 1 ? $v : '?';
    }

    private function log(string $message): void
    {
        error_log($this->logTag . ': ' . $message);
    }

    /**
     * 既定の POST（curl）。https だけ、リダイレクトを追わない、証明書の検証は既定のまま（有効）、
     * つなぐまで 5 秒、全体は $timeoutSec 秒。本文が 64 KB を超えたら、読むのをやめて例外。
     * curl が無い環境では、いつも例外（timeout になり、ログにはクラスの名前だけが残る）
     *
     * @return \Closure(string, array<string,string>, string, int): array{status:int, body:string, request_id:?string}
     */
    public static function curlPost(): \Closure
    {
        if (!extension_loaded('curl')) {
            return static fn (string $url, array $headers, string $body, int $timeoutSec): array
                => throw new \RuntimeException('curl がありません');
        }
        return static function (string $url, array $headers, string $body, int $timeoutSec): array {
            $ch = curl_init();
            if ($ch === false) {
                throw new \RuntimeException('curl を初期化できません');
            }
            $lines = ['Expect:']; // 大きな本文で「100-continue」を待たない
            foreach ($headers as $name => $value) {
                $lines[] = $name . ': ' . $value;
            }
            $resBody = '';
            $tooBig = false;
            $requestId = null;
            curl_setopt_array($ch, [
                CURLOPT_URL => $url,
                CURLOPT_POST => true,
                CURLOPT_POSTFIELDS => $body,
                CURLOPT_HTTPHEADER => $lines,
                CURLOPT_CONNECTTIMEOUT => self::CONNECT_TIMEOUT_SEC,
                CURLOPT_TIMEOUT => $timeoutSec,
                CURLOPT_FOLLOWLOCATION => false,
                CURLOPT_HEADERFUNCTION => static function ($ch, string $line) use (&$requestId): int {
                    if (preg_match('/\Arequest-id:\s*(\S+)/i', $line, $m) === 1) {
                        $requestId = $m[1];
                    }
                    return strlen($line);
                },
                CURLOPT_WRITEFUNCTION => static function ($ch, string $chunk) use (&$resBody, &$tooBig): int {
                    if (strlen($resBody) + strlen($chunk) > self::MAX_RESPONSE_BYTES) {
                        $tooBig = true;
                        return 0; // 0 を返すと、転送が止まる
                    }
                    $resBody .= $chunk;
                    return strlen($chunk);
                },
            ]);
            if (defined('CURLOPT_PROTOCOLS_STR')) {
                curl_setopt($ch, CURLOPT_PROTOCOLS_STR, 'https');
            } else {
                curl_setopt($ch, CURLOPT_PROTOCOLS, CURLPROTO_HTTPS);
            }
            $ok = curl_exec($ch);
            if ($tooBig) {
                throw new \RuntimeException('本文が大きすぎます');
            }
            if ($ok === false) {
                // 例外のコードは curl の誤りの番号（文には、接続先が入りうるので curl_error を使わない）
                throw new \RuntimeException('curl failed', curl_errno($ch));
            }
            return ['status' => (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE), 'body' => $resBody, 'request_id' => $requestId];
        };
    }
}

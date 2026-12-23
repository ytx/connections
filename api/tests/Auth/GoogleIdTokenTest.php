<?php
declare(strict_types=1);

namespace Tests\Auth;

use App\Auth\GoogleIdToken;
use App\Auth\GoogleKeys;
use App\Auth\InvalidIdToken;
use App\Auth\KeysUnavailable;
use Firebase\JWT\JWT;
use PHPUnit\Framework\TestCase;
use Tests\PrivateDir;

final class GoogleIdTokenTest extends TestCase
{
    private const CLIENT = 'test-client.apps.googleusercontent.com';

    private static TestKeys $keys;
    private static TestKeys $other;

    private string $dir;
    private FakeClock $clock;
    private int $fetches;
    /** @var list<array<string,mixed>> 取得のたびに返す JWKS（足りなくなったら最後のもの） */
    private array $jwksQueue;
    private bool $fetchFails = false;
    private ?string $oldErrorLog = null;

    public static function setUpBeforeClass(): void
    {
        self::$keys = new TestKeys('kid-main');
        self::$other = new TestKeys('kid-main'); // 同じ kid の別の鍵
    }

    protected function setUp(): void
    {
        $this->dir = sys_get_temp_dir() . '/gtoken-test-' . bin2hex(random_bytes(6));
        mkdir($this->dir);
        $this->clock = new FakeClock();
        $this->fetches = 0;
        $this->jwksQueue = [self::$keys->jwks()];
    }

    protected function tearDown(): void
    {
        if ($this->oldErrorLog !== null) {
            ini_set('error_log', $this->oldErrorLog);
        }
        PrivateDir::remove($this->dir);
    }

    private function verifier(): GoogleIdToken
    {
        // PHPUnit は test の前に error_log を差し替えるので、本体の中で向け直す（ログを画面に出さない）
        $this->oldErrorLog ??= (string) ini_set('error_log', $this->dir . '/php.log');
        $fetch = function (): array {
            $i = $this->fetches++;
            if ($this->fetchFails) {
                throw new \RuntimeException('down');
            }
            $jwks = $this->jwksQueue[min($i, count($this->jwksQueue) - 1)];
            return ['status' => 200, 'body' => json_encode($jwks), 'max_age' => 3600];
        };
        $keys = new GoogleKeys($fetch, $this->dir . '/keys.json', $this->clock->closure());
        return new GoogleIdToken($keys, self::CLIENT, $this->clock->closure());
    }

    /** @param array<string,mixed> $over @return array<string,mixed> */
    private function claims(array $over = []): array
    {
        $now = $this->clock->closure()()->getTimestamp();
        return array_merge([
            'iss' => 'accounts.google.com',
            'aud' => self::CLIENT,
            'sub' => '1234567890',
            'email' => 'user@example.com',
            'email_verified' => true,
            'name' => '山田 太郎',
            'picture' => 'https://example.com/p.png',
            'iat' => $now - 10,
            'exp' => $now + 3600,
        ], $over);
    }

    /** @param string $reason 例外の文に入るはずの語（意図した理由で断られたことの確認） */
    private function assertInvalid(string $jwt, string $reason = ''): void
    {
        try {
            $this->verifier()->verify($jwt);
            $this->fail('InvalidIdToken が出るはず');
        } catch (InvalidIdToken $e) {
            if ($jwt !== '') {
                $this->assertStringNotContainsString($jwt, $e->getMessage());
            }
            $this->assertStringNotContainsString('user@example.com', $e->getMessage());
            $this->assertStringContainsString($reason, $e->getMessage());
        }
    }

    /** @param array<string,mixed> $over */
    private function assertClaimsInvalid(array $over, array $unset = [], string $reason = ''): void
    {
        $claims = $this->claims($over);
        foreach ($unset as $k) {
            unset($claims[$k]);
        }
        $this->assertInvalid(self::$keys->sign($claims), $reason);
    }

    public function testValidToken(): void
    {
        $r = $this->verifier()->verify(self::$keys->sign($this->claims()));
        $this->assertSame(['sub' => '1234567890', 'email' => 'user@example.com', 'name' => '山田 太郎', 'picture' => 'https://example.com/p.png'], $r);
    }

    public function testStaticJwtStateIsRestored(): void
    {
        JWT::$timestamp = 12345;
        JWT::$leeway = 7;
        try {
            $this->verifier()->verify(self::$keys->sign($this->claims()));
            $this->assertSame(12345, JWT::$timestamp);
            $this->assertSame(7, JWT::$leeway);
            try {
                $this->verifier()->verify(self::$keys->sign($this->claims(['aud' => 'x'])));
            } catch (InvalidIdToken) {
            }
            $this->assertSame(12345, JWT::$timestamp);
            $this->assertSame(7, JWT::$leeway);
        } finally {
            JWT::$timestamp = null;
            JWT::$leeway = 0;
        }
    }

    public function testIssuerWithScheme(): void
    {
        $r = $this->verifier()->verify(self::$keys->sign($this->claims(['iss' => 'https://accounts.google.com'])));
        $this->assertSame('1234567890', $r['sub']);
    }

    public function testWrongAudience(): void
    {
        $this->assertClaimsInvalid(['aud' => 'other-client.apps.googleusercontent.com'], [], '宛先');
    }

    public function testAudienceArray(): void
    {
        $this->assertClaimsInvalid(['aud' => [self::CLIENT]], [], '宛先');
    }

    public function testWrongIssuer(): void
    {
        $this->assertClaimsInvalid(['iss' => 'https://evil.example.com'], [], '発行元');
        $this->assertClaimsInvalid([], ['iss']);
    }

    public function testExpired(): void
    {
        $now = $this->clock->closure()()->getTimestamp();
        $this->assertClaimsInvalid(['exp' => $now - 31], [], '署名または期限');
    }

    public function testMissingExpIsInvalid(): void
    {
        $this->assertClaimsInvalid([], ['exp']);
    }

    public function testExpiredWithinLeewayPasses(): void
    {
        $now = $this->clock->closure()()->getTimestamp();
        $r = $this->verifier()->verify(self::$keys->sign($this->claims(['exp' => $now - 20])));
        $this->assertSame('1234567890', $r['sub']);
    }

    public function testNotYetValid(): void
    {
        $now = $this->clock->closure()()->getTimestamp();
        $this->assertClaimsInvalid(['iat' => $now + 31, 'nbf' => $now + 31], [], '署名または期限');
    }

    public function testAlgNone(): void
    {
        $jwt = TestKeys::raw(['alg' => 'none', 'typ' => 'JWT', 'kid' => 'kid-main'], $this->claims());
        $this->assertInvalid($jwt, '形'); // 署名が空
        $this->assertInvalid(TestKeys::raw(['alg' => 'none', 'typ' => 'JWT', 'kid' => 'kid-main'], $this->claims(), 'x'), 'アルゴリズム');
        $this->assertInvalid(TestKeys::raw(['alg' => 'None', 'typ' => 'JWT', 'kid' => 'kid-main'], $this->claims(), 'x'), 'アルゴリズム');
    }

    public function testHs256WithPublicKeyAsSecret(): void
    {
        $header = ['alg' => 'HS256', 'typ' => 'JWT', 'kid' => 'kid-main'];
        $input = TestKeys::b64((string) json_encode($header)) . '.' . TestKeys::b64((string) json_encode($this->claims()));
        $sig = hash_hmac('sha256', $input, self::$keys->publicPem(), true);
        $this->assertInvalid($input . '.' . TestKeys::b64($sig), 'アルゴリズム');
    }

    public function testTamperedPayload(): void
    {
        [$h, $p, $s] = explode('.', self::$keys->sign($this->claims()));
        $payload = (string) base64_decode(strtr($p, '-_', '+/'));
        $this->assertStringContainsString('user@example.com', $payload);
        $payload = str_replace('user@example.com', 'admin@example.com', $payload);
        $tampered = $h . '.' . TestKeys::b64($payload) . '.' . $s;
        $this->assertInvalid($tampered, '署名または期限');
    }

    public function testSignedByOtherKey(): void
    {
        $this->assertInvalid(self::$other->sign($this->claims()), '署名または期限');
    }

    public function testEmailNotVerified(): void
    {
        $this->assertClaimsInvalid(['email_verified' => false]);
        $this->assertClaimsInvalid(['email_verified' => 'false']);
        $this->assertClaimsInvalid([], ['email_verified']);
        $this->assertClaimsInvalid(['email_verified' => 1]);
    }

    public function testEmailVerifiedAsStringTrue(): void
    {
        $r = $this->verifier()->verify(self::$keys->sign($this->claims(['email_verified' => 'true'])));
        $this->assertSame('user@example.com', $r['email']);
    }

    public function testMissingSub(): void
    {
        $this->assertClaimsInvalid([], ['sub']);
        $this->assertClaimsInvalid(['sub' => '']);
        $this->assertClaimsInvalid(['sub' => 12345]);
    }

    public function testMissingEmail(): void
    {
        $this->assertClaimsInvalid([], ['email']);
        $this->assertClaimsInvalid(['email' => '']);
    }

    public function testSubTooLong(): void
    {
        $this->assertClaimsInvalid(['sub' => str_repeat('1', 256)]);
        $r = $this->verifier()->verify(self::$keys->sign($this->claims(['sub' => str_repeat('1', 255)])));
        $this->assertSame(255, strlen($r['sub']));
    }

    public function testEmailTooLong(): void
    {
        $this->assertClaimsInvalid(['email' => str_repeat('a', 309) . '@example.com']); // 321 バイト
        $email = str_repeat('a', 308) . '@example.com'; // 320 バイト
        $r = $this->verifier()->verify(self::$keys->sign($this->claims(['email' => $email])));
        $this->assertSame($email, $r['email']);
    }

    public function testLongNameIsTruncated(): void
    {
        $r = $this->verifier()->verify(self::$keys->sign($this->claims(['name' => str_repeat('あ', 300)])));
        $this->assertSame(255, mb_strlen($r['name']));
        $this->assertSame(str_repeat('あ', 255), $r['name']);
    }

    public function testLongPictureIsDropped(): void
    {
        $r = $this->verifier()->verify(self::$keys->sign($this->claims(['picture' => 'https://example.com/' . str_repeat('a', 2029)]))); // 2049 バイト
        $this->assertNull($r['picture']);
        $ok = 'https://example.com/' . str_repeat('a', 2028); // 2048 バイト
        $r = $this->verifier()->verify(self::$keys->sign($this->claims(['picture' => $ok])));
        $this->assertSame($ok, $r['picture']);
    }

    public function testNotAJwt(): void
    {
        foreach (['abc', '', 'a.b', 'a.b.c.d', '..'] as $jwt) {
            $this->assertInvalid($jwt, '形');
        }
    }

    public function testTooLong(): void
    {
        $jwt = self::$keys->sign($this->claims(['name' => str_repeat('x', 5000)]));
        $this->assertGreaterThan(4096, strlen($jwt));
        $this->assertInvalid($jwt);
        $this->assertInvalid(str_repeat('a', 5000));
    }

    public function testGarbageDoesNotFetchKeys(): void
    {
        $v = $this->verifier();
        $bad = [
            'abc', '', 'a.b', str_repeat('a', 5000),
            'e30.e30.c2ln', // ヘッダが {} で alg が無い
            '!!!.e30.c2ln', // ヘッダが base64url でない
            TestKeys::b64('[1,2]') . '.e30.c2ln', // ヘッダが配列
            TestKeys::b64('"str"') . '.e30.c2ln',
            TestKeys::raw(['alg' => 'none', 'kid' => 'kid-main'], $this->claims()),
            TestKeys::raw(['alg' => 'HS256', 'kid' => 'kid-main'], $this->claims(), 'x'),
            TestKeys::raw(['alg' => 'rs256', 'kid' => 'kid-main'], $this->claims(), 'x'),
            TestKeys::raw(['alg' => ['RS256'], 'kid' => 'kid-main'], $this->claims(), 'x'),
            TestKeys::raw(['alg' => 'RS256'], $this->claims(), 'x'), // kid 無し
            TestKeys::raw(['alg' => 'RS256', 'kid' => ''], $this->claims(), 'x'),
            TestKeys::raw(['alg' => 'RS256', 'kid' => 5], $this->claims(), 'x'),
            TestKeys::raw(['alg' => 'RS256', 'kid' => ['a']], $this->claims(), 'x'),
        ];
        foreach ($bad as $jwt) {
            try {
                $v->verify($jwt);
                $this->fail('InvalidIdToken が出るはず');
            } catch (InvalidIdToken) {
            }
        }
        $this->assertSame(0, $this->fetches);
    }

    public function testJunkInSignatureSegmentIsRejected(): void
    {
        $jwt = self::$keys->sign($this->claims());
        [$h, $p, $s] = explode('.', $jwt);
        $cases = [
            $h . '.' . $p . '.' . substr($s, 0, 10) . '!!' . substr($s, 10),
            $h . '.' . $p . '.' . substr($s, 0, 10) . "\n" . substr($s, 10),
            $h . '.' . $p . '.' . substr($s, 0, 10) . ' ' . substr($s, 10),
            $h . '.' . $p . '.' . $s . '==',
        ];
        $v = $this->verifier();
        foreach ($cases as $bad) {
            try {
                $v->verify($bad);
                $this->fail('InvalidIdToken が出るはず');
            } catch (InvalidIdToken) {
            }
        }
        $this->assertSame(0, $this->fetches);
    }

    public function testPaddingInPayloadSegmentIsRejected(): void
    {
        [$h, $p, $s] = explode('.', self::$keys->sign($this->claims()));
        $v = $this->verifier();
        try {
            $v->verify($h . '.' . $p . '==.' . $s);
            $this->fail('InvalidIdToken が出るはず');
        } catch (InvalidIdToken) {
        }
        $this->assertSame(0, $this->fetches);
    }

    public function testBadSignatureAndExpiredAreNotLogged(): void
    {
        $v = $this->verifier();
        $log = $this->dir . '/php.log';
        error_log('canary');
        $now = $this->clock->closure()()->getTimestamp();
        foreach ([self::$other->sign($this->claims()), self::$keys->sign($this->claims(['exp' => $now - 100]))] as $jwt) {
            try {
                $v->verify($jwt);
                $this->fail('InvalidIdToken が出るはず');
            } catch (InvalidIdToken) {
            }
        }
        $lines = array_values(array_filter(explode("\n", (string) file_get_contents($log))));
        $this->assertCount(1, $lines);
        $this->assertStringContainsString('canary', $lines[0]);
    }

    public function testUnexpectedFailureIsStillLogged(): void
    {
        $v = $this->verifier();
        $log = $this->dir . '/php.log';
        // 鍵の n が壊れている（想定外の失敗）
        $jwks = self::$keys->jwks();
        $jwks['keys'][0]['n'] = '!!';
        $this->jwksQueue = [$jwks];
        try {
            $v->verify(self::$keys->sign($this->claims()));
            $this->fail('InvalidIdToken が出るはず');
        } catch (InvalidIdToken) {
        }
        $out = (string) file_get_contents($log);
        $this->assertStringContainsString('GoogleIdToken: 検証に失敗', $out);
        $this->assertStringNotContainsString('user@example.com', $out);
    }

    public function testUnknownKidRefreshesOnce(): void
    {
        $newKeys = new TestKeys('kid-new');
        $this->jwksQueue = [self::$keys->jwks(), $newKeys->jwks()];
        $v = $this->verifier();
        $v->verify(self::$keys->sign($this->claims())); // 取得 1 回目
        $this->assertSame(1, $this->fetches);
        $this->clock->advance(61);
        $r = $v->verify($newKeys->sign($this->claims()));
        $this->assertSame('1234567890', $r['sub']);
        $this->assertSame(2, $this->fetches);
    }

    public function testUnknownKidAfterRefreshIsInvalid(): void
    {
        $unknown = new TestKeys('kid-unknown');
        $v = $this->verifier();
        $v->verify(self::$keys->sign($this->claims()));
        $this->clock->advance(61);
        try {
            $v->verify($unknown->sign($this->claims()));
            $this->fail('InvalidIdToken が出るはず');
        } catch (InvalidIdToken) {
        }
        $this->assertSame(2, $this->fetches); // 取り直しは 1 回だけ
    }

    public function testUnknownKidWithinRateLimitDoesNotFetchAgain(): void
    {
        $unknown = new TestKeys('kid-unknown');
        $v = $this->verifier();
        $v->verify(self::$keys->sign($this->claims()));
        for ($i = 0; $i < 3; $i++) {
            try {
                $v->verify($unknown->sign($this->claims()));
            } catch (InvalidIdToken) {
            }
        }
        $this->assertSame(1, $this->fetches);
    }

    public function testNameFallsBackToEmailLocalPart(): void
    {
        $r = $this->verifier()->verify(self::$keys->sign($this->claims(['name' => null, 'email' => 'taro.yamada@example.com'])));
        $this->assertSame('taro.yamada', $r['name']);
        $r = $this->verifier()->verify(self::$keys->sign($this->claims(['name' => '', 'email' => 'hanako@example.com'])));
        $this->assertSame('hanako', $r['name']);
    }

    public function testNonHttpsPictureIsDropped(): void
    {
        foreach (['javascript:alert(1)', 'http://example.com/p.png', 123, null] as $pic) {
            $r = $this->verifier()->verify(self::$keys->sign($this->claims(['picture' => $pic])));
            $this->assertNull($r['picture']);
        }
        $claims = $this->claims();
        unset($claims['picture']);
        $this->assertNull($this->verifier()->verify(self::$keys->sign($claims))['picture']);
    }

    public function testKeysUnavailablePropagates(): void
    {
        $this->fetchFails = true;
        $this->expectException(KeysUnavailable::class);
        $this->verifier()->verify(self::$keys->sign($this->claims()));
    }

    public function testRandomKidWithFailingFetchFetchesAtMostOncePerVerify(): void
    {
        $v = $this->verifier();
        $v->verify(self::$keys->sign($this->claims())); // 取得 1 回
        $this->clock->advance(4000); // キャッシュは期限切れ
        $this->fetchFails = true;
        for ($i = 0; $i < 5; $i++) {
            $other = new TestKeys('random-kid-' . $i);
            try {
                $v->verify($other->sign($this->claims()));
                $this->fail('例外が出るはず');
            } catch (InvalidIdToken | KeysUnavailable) {
            }
        }
        $this->assertSame(2, $this->fetches); // 最初の成功 + 失敗 1 回だけ
    }

    public function testEmptyClientIdRejectsEverything(): void
    {
        $keys = new GoogleKeys(function (): array {
            $this->fetches++;
            return ['status' => 200, 'body' => json_encode(self::$keys->jwks()), 'max_age' => 3600];
        }, $this->dir . '/keys.json', $this->clock->closure());
        $v = new GoogleIdToken($keys, '', $this->clock->closure());
        $this->expectException(InvalidIdToken::class);
        try {
            $v->verify(self::$keys->sign($this->claims(['aud' => ''])));
        } finally {
            $this->assertSame(0, $this->fetches);
        }
    }
}

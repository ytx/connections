<?php
declare(strict_types=1);

namespace Tests;

use App\ErrorLog;
use PHPUnit\Framework\TestCase;

final class ErrorLogTest extends TestCase
{
    private string $privateDir;

    protected function setUp(): void
    {
        $this->privateDir = PrivateDir::create();
    }

    protected function tearDown(): void
    {
        PrivateDir::remove($this->privateDir);
    }

    public function testPathUsesHashPrefixOfToken(): void
    {
        $path = ErrorLog::path($this->privateDir, 'tok-1');
        $this->assertSame($this->privateDir . '/var/php-error-' . substr(hash('sha256', 'tok-1'), 0, 16) . '.log', $path);
        $this->assertStringNotContainsString('tok-1', (string) $path);
    }

    public function testCreatesVarWith0700WhenMissing(): void
    {
        PrivateDir::remove($this->privateDir . '/var');
        $path = ErrorLog::path($this->privateDir, 'tok-1');
        $this->assertNotNull($path);
        $this->assertDirectoryExists($this->privateDir . '/var');
        $this->assertSame('700', sprintf('%o', fileperms($this->privateDir . '/var') & 0777));
    }

    public function testNullWhenTokenEmpty(): void
    {
        $this->assertNull(ErrorLog::path($this->privateDir, ''));
    }

    public function testNullWhenVarCannotBeCreated(): void
    {
        $this->assertNull(ErrorLog::path($this->privateDir . '/no/such/dir', 'tok-1'));
    }

    public function testNullWhenVarNotWritable(): void
    {
        if (function_exists('posix_geteuid') && posix_geteuid() === 0) {
            $this->markTestSkipped('root は書き込み禁止を無視する');
        }
        chmod($this->privateDir . '/var', 0500);
        try {
            $this->assertNull(ErrorLog::path($this->privateDir, 'tok-1'));
        } finally {
            chmod($this->privateDir . '/var', 0700);
        }
    }
}

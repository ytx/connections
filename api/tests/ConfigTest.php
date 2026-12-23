<?php
declare(strict_types=1);

namespace Tests;

use App\Config;
use PHPUnit\Framework\TestCase;

final class ConfigTest extends TestCase
{
    public function testGetNested(): void
    {
        $c = new Config(['release' => 'r1', 'db' => ['host' => 'h', 'port' => 3306]]);
        $this->assertSame('h', $c->get('db.host'));
        $this->assertSame(3306, $c->get('db.port'));
        $this->assertSame('r1', $c->get('release'));
    }

    public function testMissingKeyThrows(): void
    {
        $this->expectException(\OutOfBoundsException::class);
        (new Config(['db' => ['host' => 'h']]))->get('db.nope');
    }
}

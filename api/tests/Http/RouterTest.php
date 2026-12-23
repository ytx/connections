<?php
declare(strict_types=1);

namespace Tests\Http;

use App\Http\HttpError;
use App\Http\Request;
use App\Http\Response;
use App\Http\Router;
use PHPUnit\Framework\TestCase;

final class RouterTest extends TestCase
{
    private function router(): Router
    {
        $router = new Router();
        $router->add('GET', '/items/{id}', fn (Request $r, array $p): Response => Response::json($p));
        return $router;
    }

    public function testMatchesParams(): void
    {
        $res = $this->router()->dispatch(new Request('GET', '/items/12', [], [], ''));
        $this->assertSame(['id' => '12'], $res->body);
    }

    public function testTrailingNewlineIs404(): void
    {
        $router = $this->router();
        $router->add('GET', '/health', fn (Request $r, array $p): Response => Response::json(['ok' => true]));
        try {
            $router->dispatch(new Request('GET', "/health\n", [], [], ''));
            $this->fail('末尾の改行つきのパスが一致してしまった');
        } catch (HttpError $e) {
            $this->assertSame(404, $e->status);
        }
    }

    public function testUnknownPathIs404(): void
    {
        try {
            $this->router()->dispatch(new Request('GET', '/nope', [], [], ''));
            $this->fail('HttpError が出るはず');
        } catch (HttpError $e) {
            $this->assertSame(404, $e->status);
            $this->assertSame('NOT_FOUND', $e->errorCode);
        }
    }

    public function testWrongMethodIs405(): void
    {
        try {
            $this->router()->dispatch(new Request('POST', '/items/12', [], [], ''));
            $this->fail('HttpError が出るはず');
        } catch (HttpError $e) {
            $this->assertSame(405, $e->status);
            $this->assertSame('METHOD_NOT_ALLOWED', $e->errorCode);
        }
    }
}

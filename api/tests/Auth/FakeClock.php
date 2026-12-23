<?php
declare(strict_types=1);

namespace Tests\Auth;

/** テストが進められる時計 */
final class FakeClock
{
    private \DateTimeImmutable $now;

    public function __construct(string $start = '2026-01-01 00:00:00')
    {
        $this->now = new \DateTimeImmutable($start);
    }

    public function advance(int $seconds): void
    {
        $this->now = $this->now->modify(sprintf('%+d seconds', $seconds));
    }

    public function closure(): \Closure
    {
        return fn (): \DateTimeImmutable => $this->now;
    }
}

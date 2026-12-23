<?php
declare(strict_types=1);

namespace App\Places;

/** つなごうとしたポートに、すでに結線がある（1 つのポートに、結線は 1 つ） */
final class PortTaken extends \RuntimeException
{
}

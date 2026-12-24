<?php
declare(strict_types=1);

namespace App\Places;

/** 部屋の家具が、すでに上限（Furniture::MAX_PER_ROOM）の数ある */
final class TooManyFurniture extends \RuntimeException
{
}

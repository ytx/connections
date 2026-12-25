<?php
declare(strict_types=1);

namespace App\Places;

/** 場所の部屋が、すでに上限（Rooms::MAX_PER_PLACE）の数ある */
final class TooManyRooms extends \RuntimeException
{
}

<?php
declare(strict_types=1);

namespace App\Places;

/** 場所の実物が、すでに上限（Items::MAX_PER_PLACE）の数ある */
final class TooManyItems extends \RuntimeException
{
}

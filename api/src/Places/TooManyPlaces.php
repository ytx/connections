<?php
declare(strict_types=1);

namespace App\Places;

/** 持ち主の場所が、すでに上限（Places::MAX_PER_OWNER）の数ある */
final class TooManyPlaces extends \RuntimeException
{
}

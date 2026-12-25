<?php
declare(strict_types=1);

namespace App\Places;

/** 場所の結線図が、すでに上限（Diagrams::MAX_PER_PLACE）の数ある */
final class TooManyDiagrams extends \RuntimeException
{
}

<?php
declare(strict_types=1);

namespace App\Definitions;

/** ポートの形（コネクタの種類）の一覧 */
final class PortShapes
{
    /** @var list<string> */
    public const CODES = [
        'usb-a', 'usb-b', 'usb-c', 'usb-micro-b', 'usb-mini-b', 'lightning',
        'hdmi', 'hdmi-mini', 'hdmi-micro', 'displayport', 'mini-displayport', 'dvi', 'vga',
        'rj45', 'rj11', 'sfp',
        'ac', 'iec-c13-c14', 'iec-c5-c6', 'iec-c7-c8', 'dc-barrel',
        'audio-3.5mm', 'audio-6.35mm', 'rca', 'optical', 'xlr', 'coax-f', 'speaker',
        'other',
    ];
}

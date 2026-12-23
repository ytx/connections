// ポートの形（コネクタの種類）の一覧。コードは、サーバの api/src/Definitions/PortShapes.php の
// CODES と同じ並びにする（portShapes.test.ts が 2 つを比べる）
export const PORT_SHAPES: readonly { code: string; label: string }[] = [
  { code: 'usb-a', label: 'USB-A' },
  { code: 'usb-b', label: 'USB-B' },
  { code: 'usb-c', label: 'USB-C' },
  { code: 'usb-micro-b', label: 'USB Micro-B' },
  { code: 'usb-mini-b', label: 'USB Mini-B' },
  { code: 'lightning', label: 'Lightning' },
  { code: 'hdmi', label: 'HDMI' },
  { code: 'hdmi-mini', label: 'Mini HDMI' },
  { code: 'hdmi-micro', label: 'Micro HDMI' },
  { code: 'displayport', label: 'DisplayPort' },
  { code: 'mini-displayport', label: 'Mini DisplayPort' },
  { code: 'dvi', label: 'DVI' },
  { code: 'vga', label: 'VGA' },
  { code: 'rj45', label: 'LAN（RJ45）' },
  { code: 'rj11', label: '電話線（RJ11）' },
  { code: 'sfp', label: 'SFP' },
  { code: 'ac', label: 'AC（コンセント）' },
  { code: 'iec-c13-c14', label: 'AC 3 ピン（C13/C14）' },
  { code: 'iec-c5-c6', label: 'AC ミッキー型（C5/C6）' },
  { code: 'iec-c7-c8', label: 'AC メガネ型（C7/C8）' },
  { code: 'dc-barrel', label: 'DC ジャック' },
  { code: 'audio-3.5mm', label: '3.5mm ステレオ' },
  { code: 'audio-6.35mm', label: '6.35mm 標準' },
  { code: 'rca', label: 'RCA' },
  { code: 'optical', label: '光デジタル' },
  { code: 'xlr', label: 'XLR' },
  { code: 'coax-f', label: 'アンテナ（F 型）' },
  { code: 'speaker', label: 'スピーカー端子' },
  { code: 'other', label: 'その他' },
]

const LABELS = new Map(PORT_SHAPES.map((s) => [s.code, s.label]))

// 形の表示名。知らないコードは、コードのまま
export function shapeLabel(code: string): string {
  return LABELS.get(code) ?? code
}

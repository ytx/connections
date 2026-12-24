import type { AriaLabelConfig } from '@xyflow/react'

// 図の案内の文（キーボードと読み上げ）。React Flow の既定の英語の文を、日本語にする
export const ariaLabelConfig: Partial<AriaLabelConfig> = {
  'node.a11yDescription.default': 'Enter かスペースで箱を選ぶと、矢印キーで動かせます。Esc で選ぶのをやめます。',
  'node.a11yDescription.keyboardDisabled': 'Enter かスペースで箱を選びます。Esc で選ぶのをやめます。',
  'node.a11yDescription.ariaLiveMessage': ({ x, y }) => `箱を動かしました。位置は x ${x}、y ${y}`,
  'edge.a11yDescription.default': 'Enter かスペースで線を選びます。Esc で選ぶのをやめます。',
  'controls.ariaLabel': '図の操作',
  'controls.zoomIn.ariaLabel': '拡大',
  'controls.zoomOut.ariaLabel': '縮小',
  'controls.fitView.ariaLabel': '全体を収める',
  'controls.interactive.ariaLabel': '操作の切り替え',
  'minimap.ariaLabel': '縮小図',
  'handle.ariaLabel': '端子',
}

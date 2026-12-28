// このアプリで使うアイコン。意味の名前で書き出す（設計書 5.14）。
// 画面は lucide-react を直接 import せず、ここから取る（アイコンの選び直しを、このファイルだけで済ませる）。
// 名前を指定して読み込む（import * や、名前から引く形は使わない。使うものだけが、ビルドに入る）
export {
  Plus as IconAdd,
  Pencil as IconEdit,
  Trash2 as IconDelete,
  X as IconClose,
  Tv as IconDevice,
  Cable as IconCable,
  Plug as IconAdapter,
  Funnel as IconFilter,
  Network as IconDiagram,
  Map as IconPlan,
  // 「詳細」のタブ
  Info as IconDetail,
  List as IconList,
  PanelLeftClose as IconCollapse,
  PanelLeftOpen as IconExpand,
  Search as IconSearch,
  Download as IconImport,
  RotateCw as IconRotate,
  Settings as IconSettings,
  // 帯の右の端のメニュー（☰）
  Menu as IconMenu,
  // メニューの「管理」
  ShieldCheck as IconReview,
  // メニューの「定義」
  Library as IconDefinitions,
  BookOpen as IconManual,
  ScrollText as IconNotes,
  Languages as IconLanguage,
  // 配色のボタン（いまの配色を出す）
  Sun as IconLight,
  Moon as IconDark,
  Check as IconCheck,
  ArrowUp as IconUp,
  ArrowDown as IconDown,
  Armchair as IconFurniture,
  // 結線を外す
  Unlink as IconUnlink,
  // 公開中の定義の印（「定義」のモーダルの、自分の定義の行）
  Globe as IconPublished,
} from 'lucide-react'

export type { LucideIcon as IconType } from 'lucide-react'

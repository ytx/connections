import { z } from 'zod/mini'

// 場所の一覧が使う型。Graph など図の側のスキーマを含む types.ts を、場所の一覧が読み込まないように分ける

export const Place = z.object({
  id: z.int(),
  name: z.string(),
  // その場所の実物の数
  item_count: z.int(),
  updated_at: z.string(),
})
export type Place = z.infer<typeof Place>

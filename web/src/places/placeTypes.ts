import { z } from 'zod/mini'

// 場所の一覧が使う型。Graph など図の側のスキーマを含む types.ts を、場所の一覧が読み込まないように分ける

export const Place = z.object({
  id: z.int(),
  name: z.string(),
  // その場所の実物の数
  item_count: z.int(),
  updated_at: z.string(),
  // 公開リンクの合言葉（区切り 13）。無ければ null。持ち主にしか返らない
  share_token: z.nullable(z.string()),
})
export type Place = z.infer<typeof Place>

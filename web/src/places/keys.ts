// 場所の問い合わせのキー。どれも ['places'] で始まる（まとめて古い扱いにできる）。
// 定義の API（definitions/api.ts）も使うので、ほかのファイルを import しない小さなファイルに置く
// （places/api.ts は definitions/api.ts の parse を使うため、そこに置くと循環の import になる）
export const placeKeys = {
  all: ['places'] as const,
  list: () => ['places', 'list'] as const,
  graph: (id: number) => ['places', id, 'graph'] as const,
}

// 場所の内容（graph）のキーか（どの場所のものでも）
export const isGraphKey = (key: readonly unknown[]) => key[0] === placeKeys.all[0] && key[2] === 'graph'

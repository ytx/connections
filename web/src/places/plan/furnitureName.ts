// 配置図の家具の名前の置き場所（ただの関数。FurnitureNode と、線のラベルが名前を避ける PlanEdge が使う）

// 名前の大きさの見込み（px）。字の数から多めに見込む（線のラベルが名前を避けるときにも使う）
export const NAME_HEIGHT = 22
export const nameWidth = (text: string) => text.length * 14 + 10

// 家具の名前の置き場所。ふつうは家具の左上の角の内側（実物は家具の中ほどに置かれることが多いので、角のほうが隠れにくい）。
// 家具が狭くて名前が入らないときは、家具の外、上の辺の上に出す（狭い家具では、上の実物が家具のほとんどを覆うため）
export const furnitureNameOutside = (name: string, widthPx: number) => nameWidth(name) > widthPx - 4

// 名前が占める所（図の座標、px）。家具の左上が (x, y)、幅が w
export function furnitureNameRect(name: string, x: number, y: number, w: number) {
  return furnitureNameOutside(name, w)
    ? { x, y: y - NAME_HEIGHT - 2, width: nameWidth(name), height: NAME_HEIGHT }
    : { x: x + 2, y: y + 2, width: nameWidth(name), height: NAME_HEIGHT }
}

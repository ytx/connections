import type { Room } from '../types'

// 配置図の入口（部屋を指さないと、最初の部屋へ移る）と、部屋の配置図のパス
export const planPath = (placeId: number, roomId?: number) =>
  roomId === undefined ? `/places/${placeId}/plan` : `/places/${placeId}/plan/${roomId}`

// 部屋の見出しの文（「書斎」「400 × 300 cm」を、全角の空白でつなぐ）
export const roomTitle = (room: Room) => `${room.name}\u3000${room.width_cm} × ${room.depth_cm} cm`

import type { SupplyIconName } from '../types/game'

/**
 * 物资 id → 写实道具图文件名映射。
 * 图片存放于 public/assets/items/，未就绪时 ItemVisual 自动回退到内联 SVG。
 */
const ITEM_IMAGE_MAP: Record<string, string> = {
  // 基础整备物资
  ration: 'ration',
  coat: 'coat',
  chili: 'chili',
  rifle: 'rifle',
  shoes: 'sandals',
  bandage: 'bandage',
  radio: 'radio',
  clapper: 'clapper',
  // 局内搜刮专属（含传世文物）
  teapot: 'butter_tea',
  felt: 'wool_felt',
  beef: 'jerky',
  map: 'shortcut_map',
  hook: 'gold_fishhook',
  page: 'zunyi_page',
  book: 'cipher_book',
  compass: 'compass',
}

/** 缴获版 → 基础图复用 */
const LOOT_ALIAS_IMAGE: Record<string, string> = {
  'loot-ration': 'ration',
  'loot-coat': 'coat',
  'loot-chili': 'chili',
  'loot-bandage': 'bandage',
  'loot-shoes': 'sandals',
}

/** 根据物资 id 得到写实图 URL；无对应图返回 null */
export function itemImageUrl(itemId: string): string | null {
  const key = ITEM_IMAGE_MAP[itemId] ?? LOOT_ALIAS_IMAGE[itemId]
  return key ? `${import.meta.env.BASE_URL}assets/items/${key}.webp` : null
}

/** 品质 → 容器样式类 */
export function rarityTileClass(rarity: 'gray' | 'blue' | 'gold' | 'red'): string {
  return {
    gray: 'rarity-common',
    blue: 'rarity-rare',
    gold: 'rarity-gold',
    red: 'rarity-red',
  }[rarity]
}

export type { SupplyIconName }

import { LOOT_ALIAS, SHOP_MAP, SUPPLY_MAP, ZONE_MAP, ZONES } from '../data/supplies'
import { SYNERGY_RECIPES } from '../data/synergies'
import type {
  BackpackPayload,
  PlacedItem,
  SimStats,
  SupplyItem,
  SynergyResult,
  ZoneId,
} from '../types/game'

export type PlacementReason = 'ok' | 'bounds' | 'overlap' | 'zone-restricted'

const ZONE_GRID = (zone: ZoneId) => ZONE_MAP[zone]

/** 顺时针旋转 90° */
export function rotateShape(shape: number[][]): number[][] {
  const rows = shape.length
  const cols = shape[0]?.length ?? 0
  const rotated: number[][] = Array.from({ length: cols }, () => Array<number>(rows).fill(0))
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      rotated[c][rows - 1 - r] = shape[r][c]
    }
  }
  return rotated
}

/** 形状中为 1 的单元相对锚点的偏移 */
export function shapeCells(shape: number[][]): Array<[number, number]> {
  const cells: Array<[number, number]> = []
  shape.forEach((row, r) => row.forEach((value, c) => value && cells.push([r, c])))
  return cells
}

export function shapeCellCount(shape: number[][]): number {
  return shapeCells(shape).length
}

/** 分仓是否接纳该物资（类别限制 + 格数限制，如内兜只放 1×1 / 1×2） */
export function zoneAcceptsItem(zone: ZoneId, item: SupplyItem): boolean {
  const config = ZONE_GRID(zone)
  if (config.allowedCategories && !config.allowedCategories.includes(item.category)) return false
  if (config.maxCells && shapeCellCount(item.shape) > config.maxCells) return false
  return true
}

/** 构建指定分区的占用矩阵 */
export function buildOccupancy(
  placed: PlacedItem[],
  zone: ZoneId,
): Array<Array<string | null>> {
  const config = ZONE_GRID(zone)
  const grid: Array<Array<string | null>> = Array.from({ length: config.rows }, () =>
    Array<string | null>(config.cols).fill(null),
  )
  for (const instance of placed) {
    if (instance.zone !== zone) continue
    for (const [dr, dc] of shapeCells(instance.shape)) {
      const r = instance.row + dr
      const c = instance.col + dc
      if (r >= 0 && r < config.rows && c >= 0 && c < config.cols) grid[r][c] = instance.instanceId
    }
  }
  return grid
}

/** 一次性构建三个分区的占用矩阵 */
export function buildAllOccupancy(
  placed: PlacedItem[],
): Record<ZoneId, Array<Array<string | null>>> {
  return Object.fromEntries(ZONES.map((z) => [z.id, buildOccupancy(placed, z.id)])) as Record<
    ZoneId,
    Array<Array<string | null>>
  >
}

/** 越界 / 重叠检测；ignoreInstanceId 用于原位旋转时忽略自身 */
export function getPlacementReason(
  grid: Array<Array<string | null>>,
  zone: ZoneId,
  row: number,
  col: number,
  shape: number[][],
  ignoreInstanceId?: string,
): PlacementReason {
  const config = ZONE_GRID(zone)
  for (const [dr, dc] of shapeCells(shape)) {
    const r = row + dr
    const c = col + dc
    if (r < 0 || r >= config.rows || c < 0 || c >= config.cols) return 'bounds'
    if (grid[r][c] && grid[r][c] !== ignoreInstanceId) return 'overlap'
  }
  return 'ok'
}

export function canPlace(
  grid: Array<Array<string | null>>,
  zone: ZoneId,
  row: number,
  col: number,
  shape: number[][],
  ignoreInstanceId?: string,
): boolean {
  return getPlacementReason(grid, zone, row, col, shape, ignoreInstanceId) === 'ok'
}

export function placedWeight(placed: PlacedItem[]): number {
  return placed.reduce((sum, instance) => sum + (SUPPLY_MAP[instance.itemId]?.weight ?? 0), 0)
}

/** 分仓占格统计 */
export function zoneUsage(placed: PlacedItem[]): Record<ZoneId, number> {
  const usage: Record<ZoneId, number> = { main: 0, pocket: 0, sling: 0 }
  for (const instance of placed) usage[instance.zone] += shapeCells(instance.shape).length
  return usage
}

export function totalCapacity(): number {
  return ZONES.reduce((sum, zone) => sum + zone.rows * zone.cols, 0)
}

export function countByItem(placed: PlacedItem[]): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const instance of placed) counts[instance.itemId] = (counts[instance.itemId] ?? 0) + 1
  return counts
}

/** 同名物资边际递减：第 1 件 100%、第 2 件 60%、第 3 件 30%（向下取整） */
const DIMINISH_COEFFS = [1, 0.6, 0.3]

export function calcDiminishingEffect(base: number, nth: number): number {
  if (base === 0) return 0
  const index = Math.min(Math.max(nth, 1), DIMINISH_COEFFS.length) - 1
  return Math.floor(base * DIMINISH_COEFFS[index])
}

/** 计算某物资第 nth 件的每日减耗（负号代表惩罚，同样按系数缩放后向下取整） */
export function diminishingRelief(item: SupplyItem, nth: number): SimStats {
  const scale = (value: number | undefined) => (value ? calcDiminishingEffect(Math.abs(value), nth) * Math.sign(value) : 0)
  return {
    stamina: scale(item.relief.stamina),
    warmth: scale(item.relief.warmth),
    morale: scale(item.relief.morale),
  }
}

/** 两实例是否存在正交相邻（曼哈顿距离 = 1），且必须在同一分仓 */
export function areAdjacent(a: PlacedItem, b: PlacedItem): boolean {
  if (a.zone !== b.zone) return false
  const cellsA = shapeCells(a.shape).map(([dr, dc]) => [a.row + dr, a.col + dc] as const)
  const cellsB = shapeCells(b.shape).map(([dr, dc]) => [b.row + dr, b.col + dc] as const)
  for (const [r1, c1] of cellsA) {
    for (const [r2, c2] of cellsB) {
      if (Math.abs(r1 - r2) + Math.abs(c1 - c2) === 1) return true
    }
  }
  return false
}

/** 邻接协同检测：外挂槽不参与；每条配方按叠加上限截断 */
export function detectSynergies(placed: PlacedItem[]): SynergyResult[] {
  const eligible = placed.filter((instance) => instance.zone !== 'sling')
  const results: SynergyResult[] = []

  for (const recipe of SYNERGY_RECIPES) {
    type Pair = { a: PlacedItem; b: PlacedItem }
    const pairs: Pair[] = []

    const aMatches = (id: string) => recipe.a.includes(id) || recipe.a.includes(LOOT_ALIAS[id] ?? '')
    for (const pa of eligible) {
      if (!aMatches(pa.itemId)) continue
      for (const pb of eligible) {
        if (pa.instanceId === pb.instanceId) continue
        if (pa.zone !== pb.zone) continue
        const itemB = SUPPLY_MAP[pb.itemId]
        if (!itemB) continue
        const bId = LOOT_ALIAS[pb.itemId] ?? pb.itemId
        const bMatches = recipe.bRelic ? Boolean(itemB.isRelic) : recipe.b.includes(bId) || recipe.b.includes(pb.itemId)
        if (!bMatches) continue
        if (areAdjacent(pa, pb)) pairs.push({ a: pa, b: pb })
      }
    }

    if (pairs.length === 0) continue
    const groups = Math.min(pairs.length, recipe.maxGroups)
    const chosen = pairs.slice(0, groups)
    const instanceIds = Array.from(
      new Set(chosen.flatMap((pair) => [pair.a.instanceId, pair.b.instanceId])),
    )
    const cells = chosen.flatMap((pair) => [
      ...shapeCells(pair.a.shape).map(([dr, dc]) => ({
        zone: pair.a.zone,
        row: pair.a.row + dr,
        col: pair.a.col + dc,
      })),
      ...shapeCells(pair.b.shape).map(([dr, dc]) => ({
        zone: pair.b.zone,
        row: pair.b.row + dr,
        col: pair.b.col + dc,
      })),
    ])

    results.push({
      id: recipe.id,
      code: recipe.code,
      name: recipe.name,
      groups,
      instanceIds,
      cells,
    })
  }

  return results
}

/** 前置规则预处理：把确定性数据随清单一起交给 AI */
export function buildBackpackPayload(
  placed: PlacedItem[],
  catalog: SupplyItem[] = Object.values(SHOP_MAP),
  weightLimit = 20,
  synergies: SynergyResult[] = detectSynergies(placed),
): BackpackPayload {
  const counts = countByItem(placed)
  const items = catalog
    .filter((item) => (counts[item.id] ?? 0) > 0)
    .map((item) => ({
      id: item.id,
      name: item.name,
      category: item.category,
      count: counts[item.id],
      weight: Number((item.weight * counts[item.id]).toFixed(1)),
    }))

  const totalWeight = Number(placedWeight(placed).toFixed(1))
  const gridUsed = placed.reduce((sum, instance) => sum + shapeCells(instance.shape).length, 0)
  const capacity = totalCapacity()

  const categories = new Set(items.map((item) => item.category))
  const missing: string[] = []
  if (!categories.has('food')) missing.push('干粮')
  if (!categories.has('warmth')) missing.push('御寒装备')
  if (!categories.has('gear')) missing.push('草鞋')
  if (!categories.has('medical')) missing.push('医疗物资')
  if (!categories.has('mission')) missing.push('半部电台（最高任务）')

  return {
    items,
    grid_used: gridUsed,
    grid_ratio: Number((gridUsed / capacity).toFixed(2)),
    total_weight: totalWeight,
    weight_limit: weightLimit,
    overweight: totalWeight > weightLimit,
    missing_critical_categories: missing,
    synergies: synergies.map((s) => `${s.name}×${s.groups}`),
    zone_summary: zoneUsage(placed),
  }
}

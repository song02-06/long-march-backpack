export type SupplyCategory =
  | 'food'
  | 'warmth'
  | 'weapon'
  | 'medical'
  | 'mission'
  | 'morale'
  | 'gear'
  | 'relic'

export type Rarity = 'gray' | 'blue' | 'gold' | 'red'

export type SupplyIconName =
  | 'ration'
  | 'coat'
  | 'chili'
  | 'rifle'
  | 'shoes'
  | 'bandage'
  | 'radio'
  | 'clapper'
  | 'teapot'
  | 'map'
  | 'hook'
  | 'book'
  | 'compass'
  | 'page'

export type ZoneId = 'main' | 'pocket' | 'sling'

export interface ZoneConfig {
  id: ZoneId
  name: string
  shortName: string
  rows: number
  cols: number
  desc: string
  /** 允许的物资类别；不填表示不限 */
  allowedCategories?: SupplyCategory[]
  /** 允许的最大占格数（用于内兜只放 1×1 / 1×2） */
  maxCells?: number
}

export interface SimStats {
  stamina: number
  warmth: number
  morale: number
}

/** 关卡定义 */
export interface Stage {
  id: number
  name: string
  subtitle: string
  weightLimit: number
  goal: string
  situation: string
  requireItems: string[]
  minStats: Partial<SimStats>
}

/** 物资基础定义 */
export interface SupplyItem {
  id: string
  name: string
  shortName: string
  weight: number
  category: SupplyCategory
  shape: number[][]
  maxCount: number
  historicalNote: string
  color: string
  accent: string
  icon: SupplyIconName
  rarity: Rarity
  /** 单日基础减耗（第 1 件）。正=减少消耗，负=增加消耗（电台的体力拖累） */
  relief: Partial<SimStats>
  /** 缺失时每日额外消耗（正数=增加消耗） */
  missingPenalty?: Partial<SimStats>
  /** 仅局内战地搜刮可得，战前货架不出现 */
  isLoot?: boolean
  /** 传世文物：撤离藏品，可触发「绝密护航」 */
  isRelic?: boolean
  /** 特殊机制一句话说明 */
  special?: string
}

/** 背包内已放置实例 */
export interface PlacedItem {
  instanceId: string
  itemId: string
  row: number
  col: number
  shape: number[][]
  zone: ZoneId
}

/** 手中正在搬运的物资 */
export interface HeldItem {
  itemId: string
  shape: number[][]
  /** 从背包某格拆下时记录来源，便于放回 */
  origin?: { instanceId: string; zone: ZoneId; row: number; col: number }
}

/** 邻接协同配方 */
export interface SynergyRecipe {
  id: string
  code: string
  name: string
  /** 组合 A 可匹配的 itemId 列表 */
  a: string[]
  /** 组合 B 可匹配的 itemId 列表 */
  b: string[]
  /** B 位置接受任意传世文物 */
  bRelic?: boolean
  maxGroups: number
  desc: string
  strategy: string
  /** 每组每日额外减耗（正=减少消耗） */
  relief?: Partial<SimStats>
  /** 仅 Day 3 生效的额外减耗 */
  day3Relief?: Partial<SimStats>
  /** 特殊标签：cancelRadioStamina / day1Save / sBonus / immuneSlope */
  tags?: string[]
}

/** 实际点亮的协同 */
export interface SynergyResult {
  id: string
  code: string
  name: string
  groups: number
  instanceIds: string[]
  cells: Array<{ zone: ZoneId; row: number; col: number }>
}

/** Day 1 突发抉择 */
export interface MidEventChoice {
  id: string
  label: string
  desc: string
  type: 'consume' | 'check' | 'bypass'
  requireItemId?: string
  consumeItemIds?: string[]
  effect: Partial<SimStats>
  grantDarkCode?: boolean
  resultText: string
}

export interface MidEvent {
  id: string
  title: string
  text: string
  choices: MidEventChoice[]
}

/** Day 2 战地检索箱 */
export interface LootBoxState {
  opened: boolean
  items: string[]
  revealed: number
}

/** 单日确定性结算明细 */
export interface DaySim {
  day: number
  location: string
  /** 裸装基础消耗（正数） */
  base: SimStats
  /** 物资减耗（正数=少扣） */
  relief: SimStats
  /** 缺失物资追加消耗（正数=多扣） */
  penalty: SimStats
  /** 协同额外减耗（正数=少扣） */
  synergy: SimStats
  /** 净变化（负数=扣血，正=回血） */
  changes: SimStats
  triggered: string[]
}

/** 交给大模型的确定性执行轨迹 */
export interface RunTrace {
  stage: { id: number; name: string; goal: string }
  startStats: SimStats
  initialItems: Array<{ id: string; name: string; count: number; zone: ZoneId }>
  finalItems: Array<{ id: string; name: string; count: number; zone: ZoneId }>
  synergies: string[]
  day1: { title: string; choice: string; consumed: string[]; effect: SimStats } | null
  day2: { looted: string[]; discarded: string[] } | null
  days: DaySim[]
  finalStats: SimStats
  survived: boolean
  passed: boolean
  rank: 'S' | 'A' | 'B' | 'C'
  rankReason: string
  relics: string[]
  historicalFact: string
}

export interface ReportDay {
  day: number
  location: string
  event_text: string
  triggered_items: string[]
  missing_penalty_items: string[]
  stat_changes: SimStats
}

/** 大模型输出战报协议（数值全部由本地 RunTrace 回填） */
export interface SimulationReport {
  summary_title: string
  days: ReportDay[]
  start_stats: SimStats
  final_stats: SimStats
  survived: boolean
  rank: 'S' | 'A' | 'B' | 'C'
  rank_reason: string
  historical_fact: string
  source: 'ai' | 'local'
  synergies?: string[]
  relics?: string[]
}

/** 提交给推演引擎的确定性载荷 */
export interface BackpackPayload {
  items: Array<{
    id: string
    name: string
    category: SupplyCategory
    count: number
    weight: number
  }>
  grid_used: number
  grid_ratio: number
  total_weight: number
  weight_limit: number
  overweight: boolean
  missing_critical_categories: string[]
  synergies?: string[]
  zone_summary?: Record<ZoneId, number>
}

export interface LlmStatus {
  configured: boolean
  model: string
}

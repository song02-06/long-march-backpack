import { AnimatePresence, motion } from 'framer-motion'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import BackpackGrid from './components/BackpackGrid'
import EndingPage from './components/EndingPage'
import OpeningCinematic from './components/OpeningCinematic'
import ReportModal from './components/ReportModal'
import ScavengeModal from './components/ScavengeModal'
import SnowCanvas from './components/SnowCanvas'
import SupplyShelf from './components/SupplyShelf'
import TutorialOverlay from './components/TutorialOverlay'
import { MID_EVENTS } from './data/events'
import { STAGES, dynamicWeightLimit, evaluateStage, type StageResult } from './data/stages'
import { ALL_SUPPLIES, LOOT_POOL, SUPPLIES, SUPPLY_MAP } from './data/supplies'
import {
  INITIAL_STATS,
  DIFFICULTIES,
  baseDrainsFor,
  generateReport,
  simulateRun,
  type DifficultyKey,
} from './services/aiDirector'
import type {
  HeldItem,
  MidEvent,
  MidEventChoice,
  PlacedItem,
  RunTrace,
  SimStats,
  SimulationReport,
  SupplyItem,
  ZoneId,
} from './types/game'
import {
  buildAllOccupancy,
  countByItem,
  detectSynergies,
  getPlacementReason,
  placedWeight,
  rotateShape,
  zoneUsage,
  zoneAcceptsItem,
} from './utils/gridEngine'
import { soundEngine } from './utils/soundEngine'

interface ToastState {
  id: number
  text: string
  variant: 'warn' | 'info'
}

type Phase = 'intro' | 'prep' | 'day1' | 'day2' | 'generating' | 'report' | 'ending'

/** 新手引导完成标记（只记完成态，不影响任何既有存档字段） */
const TUTORIAL_DONE_KEY = 'long_march_tutorial_v1'

function isEndingPreview(): boolean {
  return typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('ending') === '1'
}

function isTutorialDone(): boolean {
  try {
    return localStorage.getItem(TUTORIAL_DONE_KEY) === 'done'
  } catch {
    return false
  }
}

interface StageRankRecord {
  stageId: number
  stageName: string
  rank: string
  passed: boolean
}

interface Day1Record {
  title: string
  choice: string
  consumed: string[]
  effect: SimStats
}

function readDifficulty(): DifficultyKey {
  try {
    const value = localStorage.getItem('longmarch-difficulty') as DifficultyKey | null
    return value && DIFFICULTIES[value] ? value : 'standard'
  } catch {
    return 'standard'
  }
}

/** 任务关键道具：电台（第4/5关）、步枪（第5关）为硬性通关条件，永久不磨损、通关必定归还，避免卡关 */
const KEEP_SAFE_IDS = new Set(['radio', 'rifle'])

/** 初始远征库存：基础物资满额，搜刮物资从 0 开始（只能靠 Day2 搜刮获得） */
function makeInitialStock(): Record<string, number> {
  const result: Record<string, number> = {}
  for (const item of SUPPLIES) result[item.id] = item.maxCount
  for (const item of LOOT_POOL) result[item.id] = 0
  return result
}

function readStock(): Record<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem('longmarch-stock') ?? 'null') as Record<string, unknown> | null
    if (!raw || typeof raw !== 'object') return makeInitialStock()
    const result: Record<string, number> = {}
    for (const item of ALL_SUPPLIES) {
      const value = Number(raw[item.id])
      // 搜刮物资缺 key 时默认 0（未获得），基础物资默认满额
      let count = Number.isFinite(value) ? Math.max(0, Math.min(item.maxCount, Math.floor(value))) : item.isLoot ? 0 : item.maxCount
      // 任务关键道具保底 1 件：兼容旧存档（电台曾被磨损到 0 导致第4/5关无解）
      if (KEEP_SAFE_IDS.has(item.id)) count = Math.max(1, count)
      result[item.id] = count
    }
    return result
  } catch {
    return makeInitialStock()
  }
}

/** 物资来源是否为货架（用于计算货架占用，搜刮物不占库存名额） */
function isShelfInstance(instance: PlacedItem): boolean {
  return instance.instanceId.startsWith('supply-')
}

/**
 * 通关结算：
 * - 货架物资（supply- 前缀）：装箱时未扣库存，这里先扣 1；完好的回库、磨损的不回，净损失=磨损件数。
 *   电台 / 步枪等任务关键道具（KEEP_SAFE_IDS）例外：必定原样归还，永不磨损，确保第4/5关可解。
 * - 搜刮所得（loot- 前缀 / 特殊战利品）：按自身 id 原样全额入库，作为下一关补给，封顶 maxCount。
 *   不再走 LOOT_ALIAS 折算、也不参与磨损——搜刮是为了补充跨关消耗，全额入库才能形成补给循环。
 * 用 instanceId 的确定性哈希决定货架物资磨损，保证同一局重算结果一致。
 * 返回 { stock, worn, gained }：worn 为货架磨损丢失名，gained 为本次搜刮入库名。
 */
function settleStockOnPass(
  stock: Record<string, number>,
  finalPlaced: PlacedItem[],
): { stock: Record<string, number>; worn: string[]; gained: string[] } {
  const next = { ...stock }
  const worn: string[] = []
  const gained: string[] = []
  for (const instance of finalPlaced) {
    const target = SUPPLY_MAP[instance.itemId]
    if (!target) continue
    if (isShelfInstance(instance)) {
      // 任务关键道具：扣 1 后必定原样归还，永不磨损（保证第4/5关硬性目标可解）
      if (KEEP_SAFE_IDS.has(instance.itemId)) {
        next[instance.itemId] = Math.max(0, (next[instance.itemId] ?? 0) - 1)
        next[instance.itemId] = Math.min(target.maxCount, (next[instance.itemId] ?? 0) + 1)
        continue
      }
      // 其他货架物资带出即消耗：先扣 1
      next[instance.itemId] = Math.max(0, (next[instance.itemId] ?? 0) - 1)
      // 确定性 50% 磨损：按 instanceId 字符和奇偶
      const hash = Array.from(instance.instanceId).reduce((sum, ch) => sum + ch.charCodeAt(0), 0)
      if (hash % 2 === 0) {
        worn.push(target.shortName) // 磨损：本件不再回库
      } else {
        next[instance.itemId] = Math.min(target.maxCount, (next[instance.itemId] ?? 0) + 1)
      }
    } else {
      // 搜刮所得：按自身 id 原样入库（含特殊战利品），封顶 maxCount
      if ((next[instance.itemId] ?? 0) < target.maxCount) {
        next[instance.itemId] = (next[instance.itemId] ?? 0) + 1
        gained.push(target.shortName)
      }
    }
  }
  return { stock: next, worn, gained }
}

function readUnlocked(): number {
  try {
    const value = Number(localStorage.getItem('longmarch-unlocked') ?? '1')
    return Math.min(STAGES.length, Math.max(1, Number.isFinite(value) ? value : 1))
  } catch {
    return 1
  }
}

function readCurrentStage(): number {
  try {
    const value = Number(localStorage.getItem('longmarch-stage') ?? '1')
    const stage = Number.isFinite(value) ? value : 1
    return Math.min(readUnlocked(), Math.max(1, stage)) - 1
  } catch {
    return 0
  }
}

function clampStats(value: unknown): SimStats | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const stats = {
    stamina: Number(raw.stamina),
    warmth: Number(raw.warmth),
    morale: Number(raw.morale),
  }
  if (!Object.values(stats).every((entry) => Number.isFinite(entry))) return null
  return {
    stamina: Math.max(0, Math.min(100, Math.round(stats.stamina))),
    warmth: Math.max(0, Math.min(100, Math.round(stats.warmth))),
    morale: Math.max(0, Math.min(100, Math.round(stats.morale))),
  }
}

function readStageStats(): Record<number, SimStats> {
  try {
    const raw = JSON.parse(localStorage.getItem('longmarch-stage-stats') ?? '{}') as Record<string, unknown>
    const result: Record<number, SimStats> = {}
    for (const [key, value] of Object.entries(raw)) {
      const id = Number(key)
      const stats = clampStats(value)
      if (Number.isFinite(id) && stats) result[id] = stats
    }
    return result
  } catch {
    return {}
  }
}

/** 五关战绩（评级）持久化，供终章会师页展示 */
function readStageRanks(): StageRankRecord[] {
  try {
    const raw = JSON.parse(localStorage.getItem('longmarch-stage-ranks') ?? '[]') as unknown
    if (!Array.isArray(raw)) return []
    return raw.filter((r): r is StageRankRecord =>
      Boolean(r && typeof r === 'object' && Number.isFinite((r as StageRankRecord).stageId)),
    )
  } catch {
    return []
  }
}

/** 终章：取已记录关卡的最后一份状态作为兜底 */
function finalFallbackStats(stageStats: Record<number, SimStats>): SimStats {
  const ids = Object.keys(stageStats).map(Number).sort((a, b) => b - a)
  return ids.length ? stageStats[ids[0]] : INITIAL_STATS
}

/** 终章：按五关评级分布算总评（S=4 A=3 B=2 C=1，取平均向下映射） */
function computeOverallRank(ranks: StageRankRecord[]): string {
  const passed = ranks.filter((r) => r.passed)
  if (!passed.length) return 'C'
  const score: Record<string, number> = { S: 4, A: 3, B: 2, C: 1 }
  const avg = passed.reduce((sum, r) => sum + (score[r.rank] ?? 2), 0) / passed.length
  if (avg >= 3.7) return 'S'
  if (avg >= 2.7) return 'A'
  if (avg >= 1.7) return 'B'
  return 'C'
}

/** 终章陈列：本局累计带出的传世文物 id */
function readRelicCollection(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem('longmarch-relics') ?? '[]') as unknown
    return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

/** 按暗语抽取 3~5 件搜刮物资：常见行军物资占多数，暗语保证必出珍贵 / 传世 */
function drawLoot(darkCode: boolean): string[] {
  const commons = LOOT_POOL.filter((item) => item.id.startsWith('loot-'))
  const specials = LOOT_POOL.filter((item) => !item.id.startsWith('loot-'))
  const high = specials.filter((item) => item.rarity === 'gold' || item.rarity === 'red')
  const picks: string[] = []
  if (darkCode && high.length) picks.push(high[Math.floor(Math.random() * high.length)].id)
  const count = 3 + Math.floor(Math.random() * 3)
  const commonIds = new Set(commons.map((c) => c.id))
  const commonCount = 2 + Math.floor(Math.random() * 2)
  let guard = 0
  while (picks.length < count && guard < 60) {
    const alreadyCommon = picks.filter((id) => commonIds.has(id)).length
    const pool = alreadyCommon < commonCount && Math.random() < 0.7 ? commons : LOOT_POOL
    const candidate = pool[Math.floor(Math.random() * pool.length)]
    if (candidate && !picks.includes(candidate.id)) picks.push(candidate.id)
    guard += 1
  }
  return picks
}

export default function App() {
  const [phase, setPhase] = useState<Phase>(isEndingPreview() ? 'ending' : 'intro')
  const [placed, setPlaced] = useState<PlacedItem[]>([])
  const [held, setHeld] = useState<HeldItem | null>(null)
  const [hover, setHover] = useState<{ zone: ZoneId; row: number; col: number } | null>(null)
  const [report, setReport] = useState<SimulationReport | null>(null)
  const [trace, setTrace] = useState<RunTrace | null>(null)
  const [soundOn, setSoundOn] = useState(true)
  const [musicOn, setMusicOn] = useState(true)
  const [musicVolume, setMusicVolume] = useState(0.5)
  const [toast, setToast] = useState<ToastState | null>(null)
  const [stageIndex, setStageIndex] = useState(readCurrentStage)
  const [maxUnlocked, setMaxUnlocked] = useState(readUnlocked)
  const [difficulty, setDifficultyState] = useState<DifficultyKey>(readDifficulty)
  const [stageResult, setStageResult] = useState<StageResult | null>(null)
  const [stock, setStock] = useState<Record<string, number>>(readStock)
  const [wearNotice, setWearNotice] = useState<string | null>(null)
  const [stageStats, setStageStats] = useState<Record<number, SimStats>>(readStageStats)
  const [stageRanks, setStageRanks] = useState<StageRankRecord[]>(readStageRanks)
  const [relicCollection, setRelicCollection] = useState<string[]>(readRelicCollection)

  const [day1Event, setDay1Event] = useState<MidEvent>(MID_EVENTS[0])
  const [day1Record, setDay1Record] = useState<Day1Record | null>(null)
  const [day1InitialPlaced, setDay1InitialPlaced] = useState<PlacedItem[]>([])
  const [lootIds, setLootIds] = useState<string[]>([])
  const [darkCode, setDarkCode] = useState(false)
  const [shelfDropActive, setShelfDropActive] = useState(false)
  const [tutorialOpen, setTutorialOpen] = useState(false)
  const [tutorialSession, setTutorialSession] = useState(0)
  /** 开场动画完全退场后才允许自动弹出引导，避免两层浮层重叠 */
  const [introExited, setIntroExited] = useState(isEndingPreview)

  const instanceSeq = useRef(0)

  const stage = STAGES[stageIndex]
  const runStats = stageStats[stage.id] ?? INITIAL_STATS
  const effectiveWeightLimit = dynamicWeightLimit(stage.weightLimit, runStats.stamina)
  const counts = useMemo(() => countByItem(placed), [placed])
  const occupancy = useMemo(() => buildAllOccupancy(placed), [placed])
  const totalWeight = useMemo(() => placedWeight(placed), [placed])
  const usage = useMemo(() => zoneUsage(placed), [placed])
  const synergies = useMemo(() => detectSynergies(placed), [placed])
  /** 实时推演：按当前背包 + 难度算出三日后的数值与评级，装箱时即时可见 */
  const forecast = useMemo(
    () =>
      simulateRun({
        stage,
        startStats: runStats,
        weightLimit: effectiveWeightLimit,
        finalPlaced: placed,
        difficulty,
      }),
    [stage, runStats, effectiveWeightLimit, placed, difficulty],
  )
  const remaining = useMemo(() => {
    // 货架来源的实例（含从库存拿出的搜刮物）按自身 id 占用对应库存名额
    const shelfCounts: Record<string, number> = {}
    for (const instance of placed) {
      if (!isShelfInstance(instance)) continue
      shelfCounts[instance.itemId] = (shelfCounts[instance.itemId] ?? 0) + 1
    }
    return Object.fromEntries(
      ALL_SUPPLIES.map((item) => [item.id, Math.max(0, Math.min(item.maxCount, stock[item.id] ?? 0) - (shelfCounts[item.id] ?? 0))]),
    )
  }, [placed, stock])

  const showToast = useCallback((text: string, variant: ToastState['variant'] = 'warn') => {
    setToast({ id: Date.now() + Math.random(), text, variant })
  }, [])

  /** 开场「开始整备」：进入整备页并启动背景音乐 */
  const beginFromIntro = useCallback(() => {
    setPhase('prep')
    soundEngine.playMarch()
  }, [])

  /** 开场「跳过」：直接进入整备页并启动背景音乐 */
  const skipIntro = useCallback(() => {
    setPhase('prep')
    soundEngine.playMarch()
  }, [])

  /** 重看开场演出 */
  const replayIntro = useCallback(() => {
    setIntroExited(false)
    setPhase('intro')
  }, [])

  /** 手动重看玩法引导（Header 的 ? 按钮），每次打开都从第 1 步开始 */
  const openTutorial = useCallback(() => {
    setTutorialSession((value) => value + 1)
    setTutorialOpen(true)
  }, [])

  /** 跳过或走完引导：立即写入完成标记，此后不再自动弹出 */
  const closeTutorial = useCallback(() => {
    setTutorialOpen(false)
    try {
      localStorage.setItem(TUTORIAL_DONE_KEY, 'done')
    } catch {
      /* 隐私模式下忽略 */
    }
  }, [])

  // 首次进入第 1 关整备阶段且无完成标记时自动弹出；终章预览与开场动画期间不弹
  useEffect(() => {
    if (phase !== 'prep' || !introExited || stageIndex !== 0 || isEndingPreview() || isTutorialDone()) return
    openTutorial()
  }, [phase, introExited, stageIndex, openTutorial])

  // 每次重新打开 / 切回本页都强制回到开场首页（终章预览除外）。
  // 覆盖两种「打开网址」时的浏览器复用场景：
  //   1) pageshow.persisted —— 从往返缓存(bfcache)恢复、浏览器前进/后退
  //   2) visibilitychange —— 标签页从后台切回（预览面板复用标签即属此类）
  // 仅重置阶段，不清空游戏数据；用户点「开始整备」即可回到整备页继续。
  useEffect(() => {
    const forceIntro = () => {
      if (isEndingPreview()) return
      // 战报生成中（有异步请求）不打断，待其落到 report 后下次切回再回开场
      setPhase((current) => (current === 'generating' ? current : 'intro'))
      setIntroExited(false)
    }
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) forceIntro()
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') forceIntro()
    }
    window.addEventListener('pageshow', onPageShow)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('pageshow', onPageShow)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  const changeDifficulty = (key: DifficultyKey) => {
    setDifficultyState(key)
    try {
      localStorage.setItem('longmarch-difficulty', key)
    } catch {
      /* 隐私模式下忽略 */
    }
    showToast(`难度已切换为「${DIFFICULTIES[key].label}」`, 'info')
  }

  useEffect(() => {
    try {
      localStorage.setItem('longmarch-stage', String(stageIndex + 1))
      localStorage.setItem('longmarch-unlocked', String(maxUnlocked))
      localStorage.setItem('longmarch-stage-stats', JSON.stringify(stageStats))
      localStorage.setItem('longmarch-stage-ranks', JSON.stringify(stageRanks))
      localStorage.setItem('longmarch-relics', JSON.stringify(relicCollection))
      localStorage.setItem('longmarch-stock', JSON.stringify(stock))
    } catch {
      /* 隐私模式下忽略 */
    }
  }, [stageIndex, maxUnlocked, stageStats, stageRanks, relicCollection, stock])

  useEffect(() => {
    soundEngine.setMuted(!soundOn)
  }, [soundOn])

  // 初始化音乐开关与音量（从 localStorage 读取），并同步到引擎
  useEffect(() => {
    soundEngine.initFromStorage()
    setMusicOn(soundEngine.getMusicOn())
    setMusicVolume(soundEngine.getMusicVolume())
  }, [])

  useEffect(() => {
    soundEngine.setMusicOn(musicOn)
  }, [musicOn])

  useEffect(() => {
    soundEngine.setMusicVolume(musicVolume)
  }, [musicVolume])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 2600)
    return () => clearTimeout(timer)
  }, [toast])

  const rotateHeld = useCallback(() => {
    if (!held) return
    setHeld({ ...held, shape: rotateShape(held.shape) })
    soundEngine.play('rotate')
  }, [held])

  /** 丢弃手持物资（放回物资库）：来自背包的实例从 placed 移除，数量随之释放 */
  const discardHeld = useCallback(() => {
    if (!held) return
    if (held.origin) {
      const id = held.origin.instanceId
      setPlaced((prev) => prev.filter((p) => p.instanceId !== id))
      const name = SUPPLY_MAP[held.itemId]?.shortName ?? '物资'
      showToast(`${name}已放回物资库`, 'info')
    }
    setHeld(null)
    setHover(null)
    soundEngine.play('place')
  }, [held, showToast])

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && held) {
        // Esc = 取消拾取，物品留在背包
        setHeld(null)
        setHover(null)
        return
      }
      if (phase !== 'prep' || held === null) return
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault()
        discardHeld()
      } else if ((event.key === 'r' || event.key === 'R') && held) {
        event.preventDefault()
        rotateHeld()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [held, phase, rotateHeld, discardHeld])

  /** 拾起物资库物品：若手上是从背包拆下的，先把旧实例从背包丢弃 */
  const releaseHeldOrigin = () => {
    if (held?.origin) {
      const id = held.origin.instanceId
      setPlaced((prev) => prev.filter((p) => p.instanceId !== id))
    }
  }

  useEffect(() => {
    // 原生拖拽结束兜底：落在背包网格或物资库之外时取消手持（物品保留原位）
    const handler = () => {
      setShelfDropActive(false)
      // 延迟一拍，让 drop 处理器先完成；若手持仍在说明落点无效
      window.setTimeout(() => {
        setHeld((current) => (current ? null : current))
        setHover(null)
      }, 0)
    }
    window.addEventListener('dragend', handler)
    return () => window.removeEventListener('dragend', handler)
  }, [])

  const pickSupply = (item: SupplyItem) => {
    if (phase !== 'prep') return
    if ((remaining[item.id] ?? 0) <= 0 && held?.itemId !== item.id) {
      showToast(`${item.shortName}已经带足了`, 'warn')
      soundEngine.play('conflict')
      return
    }
    releaseHeldOrigin()
    setHeld({ itemId: item.id, shape: item.shape.map((row) => [...row]) })
    setHover(null)
    soundEngine.play('pick')
  }

  const handleShelfDragStart = (item: SupplyItem) => {
    if (phase !== 'prep' || (remaining[item.id] ?? 0) <= 0) return
    releaseHeldOrigin()
    setHeld({ itemId: item.id, shape: item.shape.map((line) => [...line]) })
    setHover(null)
  }

  const handleShelfDragEnd = () => {
    setHeld(null)
    setHover(null)
  }

  const handleCellClick = (zone: ZoneId, row: number, col: number) => {
    if (phase !== 'prep') return
    if (!held) {
      const occupantId = occupancy[zone][row][col]
      if (!occupantId) return
      const instance = placed.find((entry) => entry.instanceId === occupantId)
      if (!instance) return
      // 拾起时保留 placed 中的实例（淡化显示），放下时再替换——避免原生拖拽时 DOM 卸载中断
      setHeld({
        itemId: instance.itemId,
        shape: instance.shape.map((line) => [...line]),
        origin: { instanceId: instance.instanceId, zone: instance.zone, row: instance.row, col: instance.col },
      })
      soundEngine.play('pick')
      return
    }

    const item = SUPPLY_MAP[held.itemId]
    if (!item) return
    if (!zoneAcceptsItem(zone, item)) {
      showToast(
        zone === 'pocket' ? '内兜只放得下 1×1 / 1×2 小件' : '外挂槽只能挂步枪与草鞋等武器 / 行军装备',
        'warn',
      )
      soundEngine.play('conflict')
      return
    }
    if (!held.origin && (counts[item.id] ?? 0) >= item.maxCount) {
      showToast(`${item.shortName}最多只能带 ${item.maxCount} 件`, 'warn')
      soundEngine.play('conflict')
      return
    }
    const existingWeight = held.origin ? item.weight : 0
    if (totalWeight - existingWeight + item.weight > effectiveWeightLimit) {
      showToast(`体力 ${runStats.stamina}，当前负重上限仅 ${effectiveWeightLimit} 斤`, 'warn')
      soundEngine.play('conflict')
      return
    }
    const reason = getPlacementReason(occupancy[zone], zone, row, col, held.shape, held.origin?.instanceId)
    if (reason !== 'ok') {
      showToast(reason === 'bounds' ? '物资超出该分仓边界' : '这里已经放不下了', 'warn')
      soundEngine.play('conflict')
      return
    }

    if (held.origin) {
      setPlaced((prev) => [
        ...prev.filter((entry) => entry.instanceId !== held.origin!.instanceId),
        {
          instanceId: held.origin!.instanceId,
          itemId: held.itemId,
          row,
          col,
          shape: held.shape,
          zone,
        },
      ])
    } else {
      instanceSeq.current += 1
      setPlaced((prev) => [
        ...prev,
        {
          instanceId: `supply-${instanceSeq.current}`,
          itemId: held.itemId,
          row,
          col,
          shape: held.shape,
          zone,
        },
      ])
    }
    setHeld(null)
    setHover(null)
    soundEngine.play('place')
  }

  const handleContextMenu = (_zone: ZoneId, _row: number, _col: number) => {
    if (phase === 'prep' && held) rotateHeld()
  }

  /** 从背包里直接拖起一件已放置物资：保留原实例、进入手持态，拖动中按 R 可旋转 */
  const handlePlacedDragStart = (instance: PlacedItem) => {
    if (phase !== 'prep') return
    setHeld({
      itemId: instance.itemId,
      shape: instance.shape.map((line) => [...line]),
      origin: { instanceId: instance.instanceId, zone: instance.zone, row: instance.row, col: instance.col },
    })
    setHover({ zone: instance.zone, row: instance.row, col: instance.col })
    soundEngine.play('pick')
  }

  /** 出发 → Day 1 抉择 */
  const depart = () => {
    if (phase !== 'prep') return
    setDay1InitialPlaced(placed.map((p) => ({ ...p, shape: p.shape.map((r) => [...r]) })))
    const event = MID_EVENTS[Math.floor(Math.random() * MID_EVENTS.length)]
    setDay1Event(event)
    setDay1Record(null)
    setLootIds([])
    setDarkCode(false)
    setWearNotice(null)
    setHeld(null)
    setHover(null)
    setPhase('day1')
    soundEngine.play('pick')
    soundEngine.playMarch()
  }

  /** Day 1 抉择确认：按选项真实移除物资、记录数值变化、抽取搜刮箱 */
  const resolveDay1 = (choice: MidEventChoice, consumed: string[]) => {
    let nextPlaced = placed
    const consumedIds: string[] = []
    for (const id of consumed) {
      const instance = nextPlaced.find((p) => p.itemId === id)
      if (instance) {
        nextPlaced = nextPlaced.filter((p) => p.instanceId !== instance.instanceId)
        consumedIds.push(id)
      }
    }
    setPlaced(nextPlaced)
    const normalizedEffect: SimStats = {
      stamina: choice.effect.stamina ?? 0,
      warmth: choice.effect.warmth ?? 0,
      morale: choice.effect.morale ?? 0,
    }
    setDay1Record({ title: day1Event.title, choice: choice.label, consumed: consumedIds, effect: normalizedEffect })
    const useDarkCode = Boolean(choice.grantDarkCode)
    setDarkCode(useDarkCode)
    setLootIds(drawLoot(useDarkCode))
    setPhase('day2')
    soundEngine.play('place')
  }

  /** Day 2 搜刮确认：先算完整轨迹，再交给 AI 照实润色 */
  const confirmDay2 = (nextPlaced: PlacedItem[], looted: string[], discarded: string[]) => {
    setPlaced(nextPlaced)
    setPhase('generating')
    const computed = simulateRun({
      stage,
      startStats: runStats,
      weightLimit: effectiveWeightLimit,
      finalPlaced: nextPlaced,
      initialPlaced: day1InitialPlaced.length ? day1InitialPlaced : nextPlaced,
      day1Effect: day1Record?.effect ?? null,
      day1Consumed: day1Record?.consumed,
      day1Title: day1Record?.title,
      day1Choice: day1Record?.choice,
      day2Loot: looted,
      day2Discarded: discarded,
      darkCode,
      difficulty,
    })
    setTrace(computed)
    void generateReport(computed).then((result) => {
      const evaluation = evaluateStage(stage, result.final_stats, result.survived, nextPlaced.map((p) => p.itemId))
      setStageResult(evaluation)
      if (evaluation.passed) {
        setMaxUnlocked((current) => Math.max(current, Math.min(STAGES.length, stage.id + 1)))
        setStageStats((current) => ({ ...current, [stage.id + 1]: result.final_stats }))
        // 记录本关评级（供终章成绩单展示）；同关重打覆盖旧记录
        setStageRanks((current) => [
          ...current.filter((r) => r.stageId !== stage.id),
          { stageId: stage.id, stageName: stage.name, rank: computed.rank, passed: true },
        ].sort((a, b) => a.stageId - b.stageId))
        // 累积本局带出的传世文物（去重）
        if (computed.relics.length) {
          setRelicCollection((current) => Array.from(new Set([...current, ...computed.relics])))
        }
        // 远征库存结算：货架物资半数磨损，搜刮所得原样入库
        const settled = settleStockOnPass(stock, nextPlaced)
        setStock(settled.stock)
        const gainedText = settled.gained.length ? `搜刮入库 ${settled.gained.length} 件：${settled.gained.join('、')}` : ''
        const wornText = settled.worn.length ? `磨损丢失 ${settled.worn.length} 件：${settled.worn.join('、')}` : ''
        setWearNotice([gainedText, wornText].filter(Boolean).join(' · ') || '本关物资全部完好归库')
      } else {
        setWearNotice('未通关，本关物资如数归还，可重新整备')
      }
      setReport(result)
      setPhase('report')
    })
  }

  const resetForStage = () => {
    setPhase('prep')
    setReport(null)
    setTrace(null)
    setPlaced([])
    setHeld(null)
    setHover(null)
    setStageResult(null)
    setDay1Record(null)
    setLootIds([])
    setDarkCode(false)
  }

  const goToStage = (index: number) => {
    if (index + 1 > maxUnlocked || index < 0 || index >= STAGES.length) return
    setStageIndex(index)
    resetForStage()
  }

  const goNextStage = () => {
    if (stageIndex < STAGES.length - 1) goToStage(stageIndex + 1)
    else setPhase('ending') // 第五关通关后进入会师终章
  }

  const resetRun = () => {
    setStageStats({})
    setStageRanks([])
    setRelicCollection([])
    setStock(makeInitialStock())
    setWearNotice(null)
    setStageIndex(0)
    setMaxUnlocked(1)
    resetForStage()
    try {
      localStorage.removeItem('longmarch-stage-stats')
      localStorage.removeItem('longmarch-stage-ranks')
      localStorage.removeItem('longmarch-relics')
      localStorage.removeItem('longmarch-stock')
      localStorage.setItem('longmarch-unlocked', '1')
      localStorage.setItem('longmarch-stage', '1')
    } catch {
      /* 隐私模式下忽略 */
    }
  }

  const weightPercent = Math.min(100, (totalWeight / effectiveWeightLimit) * 100)
  const radioCarried = (counts.radio ?? 0) > 0
  const RANK_COLOR: Record<string, string> = {
    S: '#f59e0b',
    A: '#00e5a0',
    B: '#3b82f6',
    C: '#ef4444',
  }
  const statMeta = [
    { key: 'stamina' as const, label: '体力', color: '#00e5a0' },
    { key: 'warmth' as const, label: '体温', color: '#f59e0b' },
    { key: 'morale' as const, label: '士气', color: '#a78bfa' },
  ]

  // 终章会师页数据：由五关战绩与全局状态汇总
  const previewEnding = isEndingPreview()
  const demoRanks: StageRankRecord[] = STAGES.map((s, i) => ({
    stageId: s.id, stageName: s.name,
    rank: (['A', 'S', 'A', 'B', 'S'][i] ?? 'A'), passed: true,
  }))
  const endingFinalStats: SimStats = previewEnding
    ? { stamina: 72, warmth: 64, morale: 81 }
    : stageStats[STAGES.length] ?? report?.final_stats ?? finalFallbackStats(stageStats)
  const endingRanks: StageRankRecord[] = previewEnding && !stageRanks.length ? demoRanks : STAGES.map((s) =>
    stageRanks.find((r) => r.stageId === s.id) ?? {
      stageId: s.id,
      stageName: s.name,
      rank: '—',
      passed: false,
    },
  )
  const endingRelics = previewEnding && !relicCollection.length ? ['hook', 'book', 'compass'] : relicCollection
  const endingOverallRank = computeOverallRank(endingRanks)

  return (
    <div className="relative min-h-screen">
      <SnowCanvas />

      {/* 开场演出 */}
      <AnimatePresence onExitComplete={() => setIntroExited(true)}>
        {phase === 'intro' && (
          <OpeningCinematic key="intro" onBegin={beginFromIntro} onSkip={skipIntro} />
        )}
      </AnimatePresence>

      <div className="relative z-20 mx-auto max-w-[1360px] px-4 pb-8 sm:px-6">
        {/* 雪山标题带 */}
        <header className="relative mt-3 overflow-hidden rounded-[4px] bg-[#101820] px-5 py-4 text-[#f4efe6] shadow-[0_10px_24px_rgba(29,22,15,0.3)] sm:px-7 sm:py-5">
          <svg className="pointer-events-none absolute inset-0 h-full w-full opacity-70" viewBox="0 0 1200 220" preserveAspectRatio="none" aria-hidden>
            <path d="M0 190 L150 90 L245 150 L380 30 L510 145 L620 85 L760 170 L900 60 L1030 155 L1140 95 L1200 150 L1200 220 L0 220Z" fill="#45565a" />
            <path d="M0 200 L180 130 L300 175 L445 80 L575 170 L700 110 L830 185 L965 105 L1100 175 L1200 130 L1200 220 L0 220Z" fill="#243033" />
            <path d="M340 56 L380 30 L425 68 L400 62 L380 78 L360 60Z" fill="#d9e0dc" opacity="0.75" />
            <path d="M875 82 L900 60 L935 92 L910 84 L895 96Z" fill="#d9e0dc" opacity="0.6" />
          </svg>
          <div className="relative flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="ink-title text-2xl font-black sm:text-3xl">轻装突围：翻越夹金山</h1>
              <p className="mt-0.5 text-xs text-[#cbd4ce]">1935.6 · 硗碛 → 夹金山垭口 → 懋功</p>
            </div>
            <div className="flex items-center gap-4">
              <div className="stamp-font flex h-11 w-11 rotate-[-12deg] items-center justify-center rounded-full border-2 border-double border-[#f87171] text-center text-[11px] leading-tight text-[#e9b8a4]">
                轻装<br />突围
              </div>
              <div className="flex items-center gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setSoundOn((v) => !v)}
                  title={soundOn ? '音效开' : '音效关'}
                  aria-label={soundOn ? '关闭音效' : '开启音效'}
                  className="flex h-6 w-6 items-center justify-center rounded-sm border border-white/25 text-[#e8e1d2] transition hover:border-[#f87171]"
                >
                  {soundOn ? '🔊' : '🔇'}
                </button>
                <button
                  type="button"
                  onClick={() => setMusicOn((v) => !v)}
                  title={musicOn ? '音乐开' : '音乐关'}
                  aria-label={musicOn ? '关闭音乐' : '开启音乐'}
                  className="flex h-6 w-6 items-center justify-center rounded-sm border border-white/25 text-[#e8e1d2] transition hover:border-[#f87171]"
                >
                  {musicOn ? '♪' : '∅'}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={musicVolume}
                  onChange={(event) => setMusicVolume(Number(event.target.value))}
                  disabled={!musicOn}
                  title="音乐音量"
                  aria-label="音乐音量"
                  className="h-6 w-12 cursor-pointer accent-[#00e5a0]"
                />
                <button type="button" onClick={replayIntro} title="重看开场" className="rounded-sm border border-white/25 px-1.5 py-0.5 text-[#e8e1d2] transition hover:border-[#f87171]">
                  开场
                </button>
                <button type="button" onClick={() => setPhase('ending')} title="回看会师终章" className="rounded-sm border border-[#f59e0b]/50 px-1.5 py-0.5 text-[#fcd34d] transition hover:bg-[#f59e0b]/15">
                  终章
                </button>
                <button
                  type="button"
                  onClick={openTutorial}
                  title="玩法引导"
                  aria-label="玩法引导"
                  className="flex h-6 w-6 items-center justify-center rounded-sm border border-[#00e5a0]/50 text-sm font-bold text-[#00e5a0] transition hover:bg-[#00e5a0]/15"
                >
                  ?
                </button>
              </div>
            </div>
          </div>
        </header>

        {/* 闯关进度 */}
        <section className="paper-panel mt-3 p-3 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[11px] tracking-[0.3em] text-[#f87171]">第 {stage.id} / {STAGES.length} 关 · {stage.name}</p>
              <p data-tour="launch-bar" className="mt-0.5 text-xs text-[#a9b4bf]">
                目标 {stage.goal}　|　负重 {stage.weightLimit} 斤 · 上限{' '}
                <b className="text-[#f87171]">{effectiveWeightLimit} 斤</b>
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
                {([
                  ['体力', runStats.stamina, '#4a5d4e'],
                  ['体温', runStats.warmth, '#b4683a'],
                  ['士气', runStats.morale, '#8b5566'],
                ] as const).map(([label, value, color]) => (
                  <span key={label} className="rounded-sm border px-1.5 py-0.5 font-mono" style={{ borderColor: `${color}66`, color }}>
                    {label} {value}
                  </span>
                ))}
                <span className="text-[#8b949e]">负重上限 = 基础 × {Math.round((0.8 + 0.2 * (runStats.stamina / 100)) * 100)}%</span>
              </div>
            </div>
            <div className="flex flex-col items-end gap-1.5">
              <div className="flex items-center gap-3">
                <span className="text-[11px] text-[#8b949e]">解锁 {maxUnlocked} / {STAGES.length}</span>
                <button type="button" onClick={() => { if (window.confirm('确定重置全部闯关进度与队伍状态吗？')) resetRun() }} className="text-[11px] text-[#8b949e] underline decoration-dotted transition hover:text-[#f87171]">
                  重置远征
                </button>
              </div>
              <div className="flex gap-1.5">
                {STAGES.map((entry, index) => {
                  const unlocked = entry.id <= maxUnlocked
                  const active = index === stageIndex
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      disabled={!unlocked}
                      title={unlocked ? `${entry.name} · ${entry.goal}` : '尚未解锁'}
                      onClick={() => goToStage(index)}
                      className={`flex h-7 w-7 items-center justify-center rounded-[3px] border text-xs font-bold transition ${
                        active
                          ? 'border-[#ef4444] bg-[#c62828] text-white'
                          : unlocked
                            ? 'border-[#00e5a0]/50 bg-[#0d2a22] text-[#00e5a0] hover:bg-[#d7e2d5]'
                            : 'cursor-not-allowed border-[#334155] bg-[#1b232d] text-[#788593]'
                      }`}
                    >
                      {unlocked ? entry.id : '×'}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        </section>

        <main className="mt-3 grid grid-cols-1 items-start gap-4 md:grid-cols-[1fr_1fr]">
          {/* 左：三区分仓背包与状态（单列时排在物资库之后） */}
          <section className="paper-panel order-2 p-3 sm:p-4 md:order-1">
            <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#334155]/30 pb-3">
              <div>
                <h2 className="text-lg font-bold tracking-[0.12em] text-[#e6edf3]">行军背囊 · 三区分仓</h2>
              </div>
              {held && (
                <motion.span initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="rounded-sm border border-[#ef4444]/45 bg-[#2a1416] px-2.5 py-1 text-xs text-[#f87171]">
                  手持：{SUPPLY_MAP[held.itemId]?.name} · R 旋转
                </motion.span>
              )}
            </div>

            {/* 背包容量：置于背包最上方，装箱时一眼可见还能装多少 */}
            {wearNotice && phase === 'prep' && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                className="mt-3 flex items-start justify-between gap-2 rounded-[3px] border border-[#f59e0b]/45 bg-[#2a200e] px-3 py-1.5 text-[11px] text-[#fbbf24]"
              >
                <span>远征结算 · {wearNotice}</span>
                <button type="button" onClick={() => setWearNotice(null)} className="shrink-0 text-[#f59e0b] hover:text-[#f87171]">×</button>
              </motion.div>
            )}
            <div data-tour="launch-bar" className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 rounded-[3px] border border-[#334155]/25 bg-[#0f141b]/70 px-3 py-2 text-[11px]">
              <span className="font-mono text-[#e6edf3]">
                负重 <b>{totalWeight.toFixed(1)}/{effectiveWeightLimit}</b> 斤
              </span>
              <span className="font-mono text-[#e6edf3]">
                主包 <b>{usage.main}/16</b>
              </span>
              <span className="font-mono text-[#8b949e]">内兜 {usage.pocket}/2 · 外挂 {usage.sling}/3</span>
              <span className="ml-auto h-2 w-24 overflow-hidden rounded-full bg-[#1b232d]">
                <span className="block h-full rounded-full" style={{ width: `${weightPercent}%`, backgroundColor: weightPercent > 85 ? '#b83b2a' : '#4a5d4e' }} />
              </span>
            </div>

            {/* 队伍状态 + 实时推演：固定在背包最上方，装箱即时可见 */}
            <div className="mt-2 rounded-[3px] border border-[#334155]/25 bg-[#0f141b]/70 p-2.5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold tracking-[0.12em] text-[#a9b4bf]">队伍状态 · 实时推演</span>
                <div className="flex items-center gap-1">
                  <span className="mr-1 text-[10px] text-[#8b949e]">难度</span>
                  {(Object.keys(DIFFICULTIES) as DifficultyKey[]).map((key) => (
                    <button
                      key={key}
                      type="button"
                      title={DIFFICULTIES[key].desc}
                      onClick={() => changeDifficulty(key)}
                      className={`rounded-sm border px-2 py-0.5 text-[11px] transition ${
                        difficulty === key
                          ? 'border-[#ef4444] bg-[#c62828] text-white'
                          : 'border-[#334155]/35 bg-[#12171e] text-[#a9b4bf] hover:border-[#00e5a0]'
                      }`}
                    >
                      {DIFFICULTIES[key].label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-3">
                {statMeta.map(({ key, label, color }) => {
                  const now = runStats[key]
                  const projected = forecast.finalStats[key]
                  const target = stage.minStats[key]
                  const meets = target === undefined || projected >= target
                  return (
                    <div key={key} className="rounded-[3px] border border-[#334155]/20 bg-[#12171e] px-2.5 py-2">
                      <div className="flex items-baseline justify-between">
                        <span className="text-xs font-bold text-[#e6edf3]" style={{ color }}>{label}</span>
                        <span className="font-mono text-[11px] text-[#8b949e]">
                          {now} <span className="text-[#64707e]">→</span>{' '}
                          <b className={meets ? 'text-[#00e5a0]' : 'text-[#f87171]'}>{projected}</b>
                        </span>
                      </div>
                      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[#1b232d]">
                        <div
                          className="stat-bar-fill h-full rounded-full"
                          style={{ width: `${projected}%`, backgroundColor: meets ? color : '#b83b2a' }}
                        />
                      </div>
                      <p className="mt-1 text-[10px] text-[#8b949e]">
                        {target === undefined ? '无硬性目标' : `目标 ≥${target}`}
                      </p>
                    </div>
                  )
                })}
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#334155]/20 pt-2 text-[11px]">
                <div className="flex items-center gap-2">
                  <span
                    className="stamp-font rounded-sm px-1.5 py-0.5 text-sm font-black leading-none"
                    style={{ color: RANK_COLOR[forecast.rank], border: `1px solid ${RANK_COLOR[forecast.rank]}66` }}
                  >
                    {forecast.rank}
                  </span>
                  <span className={forecast.passed ? 'text-[#00e5a0]' : 'text-[#f87171]'}>
                    {forecast.passed ? '预计通关' : '预计未达标'}
                  </span>
                </div>
                <span className="text-[10px] text-[#788593]">
                  三日消耗 {baseDrainsFor(difficulty).reduce((s, d) => s + d.stamina, 0)}/{baseDrainsFor(difficulty).reduce((s, d) => s + d.warmth, 0)}/{baseDrainsFor(difficulty).reduce((s, d) => s + d.morale, 0)}
                </span>
              </div>
            </div>

            <div className="mt-3">
              <BackpackGrid
                placed={placed}
                held={held}
                hover={hover}
                onHover={setHover}
                onCellClick={handleCellClick}
                onCellContextMenu={handleContextMenu}
                onCellDrop={handleCellClick}
                onPlacedDragStart={handlePlacedDragStart}
                synergies={synergies}
                disabled={phase !== 'prep'}
              />
            </div>

            <div className="mt-4">
              <div className="flex items-baseline justify-between text-xs">
                <span className="font-bold text-[#e6edf3]">最高任务 · 电台护送</span>
                <span className={radioCarried ? 'text-[#00e5a0]' : 'text-[#f87171]'}>
                  {radioCarried ? '电台已护送' : '电台未携带'}
                </span>
              </div>
              <div className="mt-1.5 h-2.5 rounded-full bg-[#1b232d] p-[2px]">
                <div className="h-full rounded-full" style={{ width: radioCarried ? '100%' : '6%', backgroundColor: radioCarried ? '#b8862f' : '#b83b2a' }} />
              </div>
            </div>
          </section>

          {/* 右：物资库（单列时排在背包之前，便于从上往下拖入） */}
          <aside className="order-1 space-y-5 md:order-2">
            <SupplyShelf
              remaining={remaining}
              stock={stock}
              weightLimit={effectiveWeightLimit}
              heldItemId={held?.itemId ?? null}
              heldFromBackpack={Boolean(held?.origin)}
              dropActive={shelfDropActive}
              onPick={pickSupply}
              onDragStartItem={handleShelfDragStart}
              onDragEndItem={handleShelfDragEnd}
              onDropDiscard={() => {
                discardHeld()
                setShelfDropActive(false)
              }}
              onDragOverDiscard={() => setShelfDropActive(true)}
              onDragLeaveDiscard={() => setShelfDropActive(false)}
            />

            {/* 出发模块：独立于物资库，位于其下方 */}
            <section data-tour="launch-bar" className="paper-panel p-4">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-[11px] font-bold tracking-[0.14em] text-[#a9b4bf]">启程 · 翻越垭口</span>
                <span className="text-[11px] text-[#8b949e]">
                  负重 {totalWeight.toFixed(1)}/{effectiveWeightLimit} 斤
                </span>
              </div>
              <button
                type="button"
                onClick={depart}
                disabled={phase !== 'prep'}
                className="ribbon-cut w-full bg-[#c62828] px-6 py-3.5 text-base font-black tracking-[0.2em] text-[#fff6e8] shadow-[0_8px_20px_rgba(139,43,28,0.35)] transition hover:bg-[#a51f1f] active:translate-y-0.5 disabled:opacity-50"
              >
                {phase === 'generating' ? '战地导演推演中…' : '出发 · 翻越夹金山'}
              </button>
            </section>
          </aside>
        </main>

        <footer className="mt-5 border-t border-[#334155]/30 pt-3 text-[11px] leading-relaxed text-[#8b949e]">
          <p>
            史实依据：1935 年 6 月中央红军翻越夹金山前，以姜汤、辣椒御寒；电台是指挥联络命脉，红军曾拼死护送。
            本作品以策略收纳模拟历史抉择，数值为玩法设计，非史料统计；战报史料取自本地核验白名单。
          </p>
        </footer>
      </div>

      {/* Day 1 抉择 / Day 2 搜刮 */}
      <AnimatePresence>
        {(phase === 'day1' || phase === 'day2') && (
          <ScavengeModal
            key={phase}
            phase={phase}
            event={day1Event}
            placed={placed}
            synergies={synergies}
            lootIds={lootIds}
            weightLimit={effectiveWeightLimit}
            startStats={runStats}
            onResolveDay1={resolveDay1}
            onConfirmDay2={confirmDay2}
          />
        )}
      </AnimatePresence>

      {/* 推演中遮罩 */}
      <AnimatePresence>
        {phase === 'generating' && (
          <motion.div className="fixed inset-0 z-40 flex items-center justify-center bg-[#141b1d]/75 backdrop-blur-[2px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="text-center text-[#f4efe6]">
              <div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-2 border-[#fbbf24]/30 border-t-[#d9b98a]" />
              <p className="tracking-[0.2em]">战地导演推演中…</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 战报 */}
      <AnimatePresence>
        {phase === 'report' && report && (
          <ReportModal
            key="report"
            report={report}
            stage={stage}
            stageResult={stageResult ?? { passed: false, reason: '关卡目标判定中…' }}
            hasNext={stageIndex < STAGES.length - 1}
            nextStageName={STAGES[stageIndex + 1]?.name}
            onNext={goNextStage}
            onFinish={() => setPhase('ending')}
            onClose={() => setPhase('prep')}
            onRestart={resetForStage}
            trace={trace}
          />
        )}
      </AnimatePresence>

      {/* 会师终章（通关第五关后） */}
      <AnimatePresence>
        {phase === 'ending' && (
          <EndingPage
            ranks={endingRanks}
            finalStats={endingFinalStats}
            overallRank={endingOverallRank}
            relics={endingRelics}
            difficultyLabel={DIFFICULTIES[difficulty].label}
            onReview={() => setPhase('report')}
            onRestart={() => { resetRun() }}
          />
        )}
      </AnimatePresence>

      {/* 战术聚光灯新手引导（可跳过，关闭后不留常驻教学文字） */}
      <AnimatePresence mode="wait">
        {tutorialOpen && (
          <TutorialOverlay key={tutorialSession} onClose={closeTutorial} />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8 }}
            className={`fixed bottom-8 left-1/2 z-[60] -translate-x-1/2 rounded-[3px] px-4 py-2.5 text-sm shadow-xl ${
              toast.variant === 'warn'
                ? 'border border-[#ef4444]/50 bg-[#1b232d] text-[#f7e4d8]'
                : 'border border-[#00e5a0]/50 bg-[#1b232d] text-[#e7eee3]'
            }`}
          >
            {toast.text}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

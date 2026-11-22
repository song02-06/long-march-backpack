import { matchHistoricalFact } from '../data/historicalFacts'
import { evaluateStage } from '../data/stages'
import { type Stage } from '../types/game'
import { LOOT_ALIAS, SHOP_MAP, SUPPLY_MAP } from '../data/supplies'
import { SYNERGY_MAP } from '../data/synergies'
import type {
  DaySim,
  LlmStatus,
  PlacedItem,
  ReportDay,
  RunTrace,
  SimStats,
  SimulationReport,
  SynergyResult,
} from '../types/game'
import {
  buildBackpackPayload,
  countByItem,
  detectSynergies,
  diminishingRelief,
} from '../utils/gridEngine'

export const INITIAL_STATS: SimStats = { stamina: 100, warmth: 100, morale: 100 }
const REQUEST_TIMEOUT = 12_000
const API_PATH = '/api/llm/chat/completions'

/** 三日裸装基础消耗：标准档 × 难度系数（已下调放缓数值流失，第二天垭口仍最难） */
const STANDARD_DRAINS: SimStats[] = [
  { stamina: 10, warmth: 10, morale: 7 },
  { stamina: 12, warmth: 16, morale: 9 },
  { stamina: 9, warmth: 9, morale: 6 },
]

export type DifficultyKey = 'recruit' | 'standard' | 'veteran'

export const DIFFICULTIES: Record<DifficultyKey, { label: string; desc: string; factor: number }> = {
  recruit: { label: '新兵', desc: '消耗 -25%，适合先摸清玩法', factor: 0.75 },
  standard: { label: '标准', desc: '方案原定数值', factor: 1 },
  veteran: { label: '老兵', desc: '消耗 +60%，逼你精算每一格', factor: 1.6 },
}

/** 把标准三日消耗按难度系数缩放（至少 1），四舍五入 */
export function baseDrainsFor(difficulty: DifficultyKey): SimStats[] {
  const factor = DIFFICULTIES[difficulty]?.factor ?? 1
  return STANDARD_DRAINS.map((drain) => ({
    stamina: Math.max(1, Math.round(drain.stamina * factor)),
    warmth: Math.max(1, Math.round(drain.warmth * factor)),
    morale: Math.max(1, Math.round(drain.morale * factor)),
  }))
}

/** 当前使用的难度档位（默认标准） */
let currentDifficulty: DifficultyKey = 'standard'
export function setDifficulty(key: DifficultyKey): void {
  currentDifficulty = DIFFICULTIES[key] ? key : 'standard'
}
export function getDifficulty(): DifficultyKey {
  return currentDifficulty
}
const LOCATIONS = [
  '硗碛 · 进山（海拔 2500 米）',
  '夹金山垭口（海拔 4100 米）',
  '下山 · 向懋功突围',
]

const ZERO: SimStats = { stamina: 0, warmth: 0, morale: 0 }
const addStats = (a: SimStats, b: SimStats): SimStats => ({
  stamina: a.stamina + b.stamina,
  warmth: a.warmth + b.warmth,
  morale: a.morale + b.morale,
})
/** scaleStats 接受 Partial，缺失字段按 0 处理，返回完整 SimStats */
const scaleStats = (s: Partial<SimStats>, k: number): SimStats => ({
  stamina: (s.stamina ?? 0) * k,
  warmth: (s.warmth ?? 0) * k,
  morale: (s.morale ?? 0) * k,
})

let cachedStatus: LlmStatus | null = null

/** 探测本地代理是否已注入密钥 */
export async function getLlmStatus(): Promise<LlmStatus> {
  if (cachedStatus) return cachedStatus
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 2500)
    const response = await fetch('/api/llm/status', { signal: controller.signal })
    clearTimeout(timer)
    if (!response.ok) throw new Error('status unavailable')
    const data = (await response.json()) as Partial<LlmStatus>
    cachedStatus = { configured: Boolean(data.configured), model: data.model || 'deepseek-chat' }
  } catch {
    cachedStatus = { configured: false, model: 'local-rules' }
  }
  return cachedStatus
}

async function callLlm(
  messages: Array<{ role: string; content: string }>,
  model: string,
  jsonMode: boolean,
) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT)
  try {
    const response = await fetch(API_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.82,
        ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
      }),
    })
    if (!response.ok) throw new Error(`LLM HTTP ${response.status}`)
    const data = await response.json()
    const content = data?.choices?.[0]?.message?.content
    if (typeof content !== 'string' || !content.trim()) throw new Error('empty LLM response')
    return content
  } finally {
    clearTimeout(timer)
  }
}

function cleanJson(text: string): unknown {
  let cleaned = text
    .replace(/^\s*```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/, '')
    .trim()
  const first = cleaned.indexOf('{')
  const last = cleaned.lastIndexOf('}')
  if (first >= 0 && last > first) cleaned = cleaned.slice(first, last + 1)
  return JSON.parse(cleaned)
}

const asString = (value: unknown, fallback: string) =>
  typeof value === 'string' && value.trim() ? value.trim() : fallback
const asStringArray = (value: unknown) =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string').slice(0, 6) : []

/* ------------------------------ 确定性数值引擎 ------------------------------ */

interface RunInput {
  stage: Stage
  startStats: SimStats
  weightLimit: number
  finalPlaced: PlacedItem[]
  day1Effect?: SimStats | null
  day1Consumed?: string[]
  day1Title?: string
  day1Choice?: string
  day2Loot?: string[]
  day2Discarded?: string[]
  darkCode?: boolean
  /** Day 1 抉择前的背包，用于计算「火线急救组」免消耗；缺省同 finalPlaced */
  initialPlaced?: PlacedItem[]
  /** 难度档位；缺省用当前全局设定 */
  difficulty?: DifficultyKey
}

/** 携带物资的每日减耗，按同名边际递减逐件累加 */
function reliefFromPlaced(placed: PlacedItem[]): SimStats {
  const counts = countByItem(placed)
  let result: SimStats = { ...ZERO }
  for (const [itemId, count] of Object.entries(counts)) {
    const item = SUPPLY_MAP[itemId]
    if (!item) continue
    for (let nth = 1; nth <= count; nth += 1) result = addStats(result, diminishingRelief(item, nth))
  }
  return result
}

/** 把物资计数按缴获版→基础版归一，用于缺失惩罚/史料判定 */
function canonicalCounts(placed: PlacedItem[]): Record<string, number> {
  const result: Record<string, number> = {}
  for (const instance of placed) {
    const id = LOOT_ALIAS[instance.itemId] ?? instance.itemId
    result[id] = (result[id] ?? 0) + 1
  }
  return result
}

/** 关键物资缺失惩罚（搜刮物资可替代同类基础物资） */
function penaltyFromPlaced(placed: PlacedItem[]): SimStats {
  const counts = canonicalCounts(placed)
  const has = (id: string) => (counts[id] ?? 0) > 0
  const result: SimStats = { ...ZERO }
  // beef / felt 是独立的高价值搜刮物，单独保留其等价判定
  const rawHas = (id: string) => placed.some((p) => p.itemId === id)
  if (!has('ration') && !rawHas('beef')) result.stamina += 5
  if (!has('coat') && !rawHas('felt')) result.warmth += 6
  if (!has('shoes')) result.stamina += 3
  if (!has('bandage')) {
    result.stamina += 2
    result.morale += 2
  }
  if (placed.reduce((sum, p) => sum + p.itemId.length, 0) === 0) {
    result.stamina += 6
    result.warmth += 6
    result.morale += 6
  }
  return result
}

/** 协同每日额外减耗；Day 3 追加 day3Relief */
function synergyRelief(synergies: SynergyResult[], day: number): SimStats {
  let result: SimStats = { ...ZERO }
  for (const synergy of synergies) {
    const recipe = SYNERGY_MAP[synergy.id]
    if (!recipe) continue
    if (recipe.relief) result = addStats(result, scaleStats(recipe.relief, synergy.groups))
    if (day === 3 && recipe.day3Relief) {
      result = addStats(result, scaleStats(recipe.day3Relief, synergy.groups))
    }
  }
  return result
}

/** 评级：与关卡表现强绑定（方案第四节） */
function computeRank(
  stage: Stage,
  survived: boolean,
  passed: boolean,
  finalStats: SimStats,
  synergies: SynergyResult[],
  relics: string[],
  carriedIds: string[],
): { rank: RunTrace['rank']; reason: string } {
  if (!survived) {
    return { rank: 'C', reason: '任一数值归零，队伍在风雪中失去战斗力，未能完成翻越。' }
  }
  if (!passed) {
    return { rank: 'C', reason: '虽有队员生还，但未达成本关硬性目标，只能撤退待命。' }
  }

  const average = (finalStats.stamina + finalStats.warmth + finalStats.morale) / 3
  const hasSynergy = synergies.length > 0
  const hasRelic = relics.length > 0
  const hasRadio = carriedIds.includes('radio')
  const isFinalStage = stage.id >= 4

  const sBonus = synergies.some((s) => SYNERGY_MAP[s.id]?.tags?.includes('sBonus'))
  const highTaskS = hasRadio && (hasRelic || (isFinalStage && sBonus))

  if (average >= 68 && (hasRelic || highTaskS)) {
    return {
      rank: 'S',
      reason: `三项均值 ${Math.round(average)}，达成关卡目标，且带出核心藏品 / 触发绝密护航——奇兵突围。`,
    }
  }
  if (average >= 55 && hasSynergy) {
    return {
      rank: 'A',
      reason: `三项均值 ${Math.round(average)}，达成目标并激活 ${synergies.length} 组邻接协同，建制完整。`,
    }
  }
  return {
    rank: 'B',
    reason: `达成关卡目标，三项均值 ${Math.round(average)}${hasSynergy ? '' : '，未激活任何邻接协同'}，艰难突围。`,
  }
}

/** 把确定性执行轨迹一次性算到底：数值权威，AI 只能照抄润色 */
export function simulateRun(input: RunInput): RunTrace {
  const finalPlaced = input.finalPlaced
  const carriedIds = finalPlaced.map((p) => p.itemId)
  const synergies = detectSynergies(finalPlaced)
  const hasDay1Save = synergies.some((s) => SYNERGY_MAP[s.id]?.tags?.includes('day1Save'))
  const hasMap = carriedIds.includes('map')
  const hasTeapot = carriedIds.includes('teapot')

  // 火线急救组：Day 1 消耗品免于移除，仍计入后续减耗
  const effectivePlaced = hasDay1Save && input.initialPlaced ? input.initialPlaced : finalPlaced
  const counts = countByItem(carriedIds.length ? effectivePlaced : finalPlaced)
  const relics = Object.keys(counts).filter((id) => SUPPLY_MAP[id]?.isRelic)

  let current: SimStats = { ...input.startStats }
  const day1Effect = input.day1Effect ?? ZERO
  const baseDrains = baseDrainsFor(input.difficulty ?? currentDifficulty)
  const days: DaySim[] = baseDrains.map((base, index) => {
    const day = index + 1
    const baseDrain = hasMap && day === 3 ? scaleStats(base, 0.5) : base
    const relief = reliefFromPlaced(effectivePlaced)
    const penalty = penaltyFromPlaced(effectivePlaced)
    const synergy = synergyRelief(synergies, day)

    const netDrain: SimStats = {
      stamina: Math.max(0, baseDrain.stamina + penalty.stamina - relief.stamina - synergy.stamina),
      warmth: Math.max(0, baseDrain.warmth + penalty.warmth - relief.warmth - synergy.warmth),
      morale: Math.max(0, baseDrain.morale + penalty.morale - relief.morale - synergy.morale),
    }

    const eventEffect: SimStats = day === 1 ? day1Effect : ZERO
    const teapotEffect: SimStats =
      hasTeapot && day === 3 ? { stamina: 15, warmth: 15, morale: 0 } : ZERO
    const changes: SimStats = {
      stamina: -Math.round(netDrain.stamina) + eventEffect.stamina + teapotEffect.stamina,
      warmth: -Math.round(netDrain.warmth) + eventEffect.warmth + teapotEffect.warmth,
      morale: -Math.round(netDrain.morale) + eventEffect.morale + teapotEffect.morale,
    }

    current = {
      stamina: Math.max(0, Math.min(100, current.stamina + changes.stamina)),
      warmth: Math.max(0, Math.min(100, current.warmth + changes.warmth)),
      morale: Math.max(0, Math.min(100, current.morale + changes.morale)),
    }

    const triggered: string[] = [
      ...synergies.map((s) => `${s.name}×${s.groups}`),
      ...(hasMap && day === 3 ? ['捷径图 · 消耗减半'] : []),
      ...(hasTeapot && day === 3 ? ['酥油茶壶 · 体力/体温回满'] : []),
      ...(day === 1 && input.day1Choice ? [input.day1Choice] : []),
    ]

    return { day, location: LOCATIONS[index], base: baseDrain, relief, penalty, synergy, changes, triggered }
  })

  const finalStats = current
  const survived = finalStats.stamina > 0 && finalStats.warmth > 0 && finalStats.morale > 0
  const evaluation = evaluateStage(input.stage, finalStats, survived, carriedIds)
  const { rank, reason } = computeRank(
    input.stage,
    survived,
    evaluation.passed,
    finalStats,
    synergies,
    relics,
    carriedIds,
  )

  const summarize = (placed: PlacedItem[]) =>
    Object.entries(countByItem(placed)).map(([id, count]) => ({
      id,
      name: SUPPLY_MAP[id]?.shortName ?? id,
      count,
      zone: (placed.find((p) => p.itemId === id)?.zone ?? 'main') as RunTrace['finalItems'][number]['zone'],
    }))

  const historicalIds = canonicalCounts(finalPlaced)
  const finalCarriedForFact = [
    ...relics,
    ...Object.keys(historicalIds).filter((id) => ['radio', 'chili', 'coat', 'shoes'].includes(id)),
  ]

  return {
    stage: { id: input.stage.id, name: input.stage.name, goal: input.stage.goal },
    startStats: { ...input.startStats },
    initialItems: summarize(input.initialPlaced ?? finalPlaced),
    finalItems: summarize(finalPlaced),
    synergies: synergies.map((s) => `${s.name}×${s.groups}`),
    day1: input.day1Title
      ? {
          title: input.day1Title,
          choice: input.day1Choice ?? '',
          consumed: input.day1Consumed ?? [],
          effect: { ...day1Effect },
        }
      : null,
    day2:
      input.day2Loot || input.day2Discarded
        ? { looted: input.day2Loot ?? [], discarded: input.day2Discarded ?? [] }
        : null,
    days,
    finalStats,
    survived,
    passed: evaluation.passed,
    rank,
    rankReason: reason,
    relics,
    historicalFact: matchHistoricalFact(finalCarriedForFact).text,
  }
}

/* ------------------------------ 本地叙事兜底 ------------------------------ */

const CARRIED_HOOKS: Array<Record<string, string>> = [
  {
    ration: '干粮袋被反复摸了又摸，谁也舍不得多吃一口。',
    coat: '几件棉大衣让给了体弱的战友，裹紧了就不肯松开。',
    chili: '出发前每人嚼了辣椒，额头竟渗出汗来。',
    rifle: '尖兵背着汉阳造走在最前，警惕山间的动静。',
    shoes: '两双草鞋轮换着穿，脚底才没有早早磨烂。',
    bandage: '卫生员把草药和绷带塞在最顺手的位置。',
    radio: '电台裹了又裹，摇摇晃晃却始终没有离身。',
    clapper: '快板响了几句，笑声盖过了叹气。',
  },
  {
    chili: '又嚼一把辣椒，浑身发热，才敢在风口停下脚步。',
    coat: '棉大衣裹住发抖的肩膀，挡住一次比一次急的寒风。',
    radio: '报务员用身体挡住风雪，天线一寸寸竖了起来。',
    rifle: '敌机掠过时，枪口悄悄抬起，队伍贴着山壁隐入雪雾。',
    shoes: '草鞋踩在冰壳上打滑，却终究没有掉队。',
    bandage: '卫生员用绷带扎住冻裂的脚跟，扶起又一个倒下的人。',
    ration: '在垭口分食干粮，嚼得格外慢，仿佛这样能多撑一会儿。',
  },
  {
    radio: '电波终于重新接通，会师的消息传向远方。',
    ration: '最后一点干粮分给了掉队的战友，队伍重新连成一线。',
    coat: '下了山，棉大衣又被让给了伤员。',
    chili: '剩下的辣椒留在口袋里，像是留着一口气。',
    rifle: '枪声在远处响过一阵，队伍借着山雾安全通过。',
    shoes: '草鞋磨穿了底，脚却踩上了坚实的土路。',
    bandage: '绷带换了一次又一次，轻伤员坚持走到了会师点。',
  },
]

const DAY_BASE_TEXT = [
  '晨雾未散，队伍从硗碛启程。碎石路结着薄冰，每一步都要踩实。',
  '海拔攀升到四千一百米，空气稀薄，风像刀子一样刮过垭口。有人喘得说不出话，却没人停下。',
  '越过山脊，队伍沿着雪坡下山。远处传来会师的消息，脚步不由得轻了些。',
]

function buildDaysFromTrace(trace: RunTrace): ReportDay[] {
  const finalIds = trace.finalItems.map((item) => item.id)
  return trace.days.map((day, index) => {
    const hooks = finalIds
      .map((id) => CARRIED_HOOKS[index][id])
      .filter(Boolean)
      .slice(0, index === 1 ? 2 : 1)
    const synergyText = day.triggered.slice(0, 2).join('；')
    return {
      day: day.day,
      location: day.location,
      event_text: [DAY_BASE_TEXT[index], ...hooks, synergyText ? `阵地上，${synergyText}。` : '']
        .filter(Boolean)
        .join(''),
      triggered_items: finalIds.slice(0, 3).map((id) => SUPPLY_MAP[id]?.name ?? id),
      missing_penalty_items:
        day.penalty.stamina + day.penalty.warmth + day.penalty.morale > 0 ? ['补给缺口'] : [],
      stat_changes: { ...day.changes },
    }
  })
}

const TITLES: Record<RunTrace['rank'], string> = {
  S: '雪山低头，电波不断',
  A: '踏破雪线，红旗向前',
  B: '跌撞过关，队伍犹在',
  C: '风雪无情，折戟山道',
}

function buildLocalReport(trace: RunTrace): SimulationReport {
  return {
    summary_title: TITLES[trace.rank],
    days: buildDaysFromTrace(trace),
    start_stats: { ...trace.startStats },
    final_stats: { ...trace.finalStats },
    survived: trace.survived,
    rank: trace.rank,
    rank_reason: trace.rankReason,
    historical_fact: trace.historicalFact,
    source: 'local',
    synergies: trace.synergies,
    relics: trace.relics,
  }
}

/** 以 RunTrace 为绝对数值权威，AI 只提供叙事文本 */
function normalizeReport(raw: unknown, trace: RunTrace): SimulationReport {
  if (!raw || typeof raw !== 'object') throw new Error('invalid report')
  const data = raw as Record<string, unknown>
  const rawDays = Array.isArray(data.days) ? data.days : []
  const localDays = buildDaysFromTrace(trace)

  const days = localDays.map((local, index) => {
    const r = (rawDays[index] ?? {}) as Record<string, unknown>
    return {
      ...local,
      event_text: asString(r.event_text, local.event_text),
      triggered_items: asStringArray(r.triggered_items).length
        ? asStringArray(r.triggered_items)
        : local.triggered_items,
    }
  })

  return {
    summary_title: asString(data.summary_title, TITLES[trace.rank]),
    days,
    start_stats: { ...trace.startStats },
    final_stats: { ...trace.finalStats },
    survived: trace.survived,
    rank: trace.rank,
    rank_reason: trace.rankReason,
    // 史料只来自本地白名单，AI 返回的 historical_fact 一律丢弃
    historical_fact: trace.historicalFact,
    source: 'ai',
    synergies: trace.synergies,
    relics: trace.relics,
  }
}

/* ------------------------------ 对外接口 ------------------------------ */

/** 出发前的参谋预警（失败时用本地隐晦提醒） */
export async function getAdvisorAdvice(
  placed: PlacedItem[],
  stage?: Stage,
  startStats: SimStats = INITIAL_STATS,
  weightLimit?: number,
): Promise<{ text: string; source: 'ai' | 'local' }> {
  const payload = buildBackpackPayload(placed, undefined, weightLimit ?? stage?.weightLimit ?? 20)
  const synergies = detectSynergies(placed)
  const has = (id: string) => canonicalCounts(placed)[id] > 0
  let fallback = '风雪将至，脚步稳些，莫要逞强。'
  if (stage?.requireItems.includes('radio') && !has('radio')) fallback = '此关电台必须带上山，联络断了，便无会师。'
  else if (stage?.requireItems.includes('rifle') && !has('rifle')) fallback = '山道上有敌军侦察，不带枪，队伍走不到会师点。'
  else if (placed.length === 0) fallback = '空手上山，风雪不会留情。先想想带什么。'
  else if (!has('ration') && !has('beef')) fallback = '雪路上没有炊烟，干粮就是命。'
  else if (synergies.length === 0) fallback = '物资各归各位，未必能互相照应。试着让它们挨近些。'
  else if (synergies.length >= 2) fallback = '背囊里的物件懂得彼此照应，这是行家的做法。'

  const status = await getLlmStatus()
  if (!status.configured) return { text: fallback, source: 'local' }
  try {
    const content = await callLlm(
      [
        {
          role: 'system',
          content:
            '你是夹金山脚下一位藏族老向导，说话克制、隐晦、有经验。只输出一句中文提醒，不超过 30 个字，不使用引号、表情或现代网络用语，不复述数据。',
        },
        {
          role: 'user',
          content: `背包情况：${JSON.stringify({
            stage: stage ? { name: stage.name, goal: stage.goal } : null,
            start_stats: startStats,
            items: payload.items.map((item) => `${item.name}×${item.count}`),
            synergies: payload.synergies,
            total_weight: payload.total_weight,
            weight_limit: payload.weight_limit,
          })}。请给一句行军提醒。`,
        },
      ],
      status.model,
      false,
    )
    const text = content.trim().replace(/^["“]|["”]$/g, '').slice(0, 60)
    return { text, source: 'ai' }
  } catch {
    return { text: fallback, source: 'local' }
  }
}

/**
 * 3 天战报：先由 simulateRun 算出完整 RunTrace，再把这份真实战况交给 AI 润色。
 * AI 失败 / 超时 / 字段异常自动降级本地叙事；数值、评级、史料始终以 RunTrace 为准。
 */
export async function generateReport(trace: RunTrace): Promise<SimulationReport> {
  const localFallback = buildLocalReport(trace)
  const status = await getLlmStatus()
  if (!status.configured) return localFallback

  try {
    const content = await callLlm(
      [
        {
          role: 'system',
          content: `你是 1935 年红军长征的战地记录员，文风严谨、克制、富有感染力，严禁轻浮的现代网络用语。
你的任务不是推演数值，而是把下面这份「已经由前端确定性算好的真实战况」润色成一份《红军前线战地总结电报》。
铁律：
1. 数值、生死、评级、史料已全部确定，禁止输出或改写任何 stat_changes / final_stats / rank / historical_fact 字段。
2. 只能输出如下 JSON：{"summary_title":"8-14字标题","days":[{"day":1,"event_text":"80-140字叙事"},{"day":2,"event_text":"..."},{"day":3,"event_text":"..."}]}
3. 每天的叙事必须点名当天轨迹中的真实事件、携带物品与协同，严禁杜撰玩家没带的东西或未发生的抉择。
4. 若轨迹显示某日带回传世文物或忍痛丢弃旧物，必须如实写进当天叙事，不回避代价。
5. 三天地点依次为硗碛进山、垭口风雪、下山会师；不得出现"上一关"等表述。`,
        },
        {
          role: 'user',
          content: `这是本局确定性执行轨迹 JSON，请照实润色：\n${JSON.stringify(trace)}`,
        },
      ],
      status.model,
      true,
    )
    return normalizeReport(cleanJson(content), trace)
  } catch {
    return localFallback
  }
}

/** 仅供参谋预警展示可用物资名 */
export { SHOP_MAP }

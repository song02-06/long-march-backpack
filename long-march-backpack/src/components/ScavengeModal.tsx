import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ZONES, SUPPLY_MAP, RARITY_LABEL } from '../data/supplies'
import { SYNERGY_MAP } from '../data/synergies'
import type {
  MidEvent,
  MidEventChoice,
  PlacedItem,
  SimStats,
  SynergyResult,
} from '../types/game'
import {
  buildOccupancy,
  detectSynergies,
  getPlacementReason,
  placedWeight,
  rotateShape,
  zoneAcceptsItem,
} from '../utils/gridEngine'
import { soundEngine } from '../utils/soundEngine'

/** 物资每日作用的可读描述（士气/体力/体温减耗） */
function reliefText(item: (typeof SUPPLY_MAP)[string] | undefined): string {
  if (!item) return ''
  const parts: string[] = []
  if (item.relief.stamina) parts.push(`体力消耗 -${item.relief.stamina}/日`)
  if (item.relief.warmth) parts.push(`体温消耗 -${item.relief.warmth}/日`)
  if (item.relief.morale) parts.push(`士气消耗 -${item.relief.morale}/日`)
  return parts.length ? parts.join(' · ') : '无属性增益'
}
import ItemVisual from './ItemVisual'

interface Props {
  phase: 'day1' | 'day2'
  event: MidEvent
  placed: PlacedItem[]
  synergies: SynergyResult[]
  lootIds: string[]
  weightLimit: number
  startStats: SimStats
  onResolveDay1: (choice: MidEventChoice, consumed: string[]) => void
  onConfirmDay2: (nextPlaced: PlacedItem[], looted: string[], discarded: string[]) => void
}

const RARITY_ORDER: Record<string, number> = { gray: 0, blue: 1, gold: 2, red: 3 }
const STAT_LABEL: Record<keyof SimStats, string> = {
  stamina: '体力',
  warmth: '体温',
  morale: '士气',
}

/** 自动为搜刮物寻找第一个合法落位：逐仓、逐旋转、逐格尝试 */
function autoPlace(placed: PlacedItem[], itemId: string, weightLimit: number, seq: number): PlacedItem[] | null {
  const item = SUPPLY_MAP[itemId]
  if (!item) return null
  if (placedWeight(placed) + item.weight > weightLimit + 0.001) return null

  for (const zone of ZONES) {
    if (!zoneAcceptsItem(zone.id, item)) continue
    const grid = buildOccupancy(placed, zone.id)
    let shape = item.shape
    for (let rotation = 0; rotation < 4; rotation += 1) {
      for (let row = 0; row < zone.rows; row += 1) {
        for (let col = 0; col < zone.cols; col += 1) {
          if (getPlacementReason(grid, zone.id, row, col, shape) === 'ok') {
            return [
              ...placed,
              {
                instanceId: `loot-${seq}-${itemId}`,
                itemId,
                row,
                col,
                shape: shape.map((r) => [...r]),
                zone: zone.id,
              },
            ]
          }
        }
      }
      shape = rotateShape(shape)
    }
  }
  return null
}

function EffectPreview({ effect }: { effect: Partial<SimStats> }) {
  const entries = (Object.entries(effect) as Array<[keyof SimStats, number]>).filter(([, v]) => v !== 0)
  if (entries.length === 0) return <span className="text-[11px] text-[#8b949e]">无数值变化</span>
  return (
    <span className="flex flex-wrap gap-1.5">
      {entries.map(([key, value]) => (
        <span
          key={key}
          className={`rounded-sm px-1.5 py-0.5 font-mono text-[11px] ${
            value > 0 ? 'bg-[#0d2a22] text-[#34d399]' : 'bg-[#2a1416] text-[#f87171]'
          }`}
        >
          {STAT_LABEL[key]} {value > 0 ? '+' : ''}{value}
        </span>
      ))}
    </span>
  )
}

export default function ScavengeModal({
  phase,
  event,
  placed,
  synergies,
  lootIds,
  weightLimit,
  startStats,
  onResolveDay1,
  onConfirmDay2,
}: Props) {
  // Day 1 状态
  const [selected, setSelected] = useState<MidEventChoice | null>(null)
  // Day 2 状态
  const [revealed, setRevealed] = useState(0)
  const [scanning, setScanning] = useState(false)
  const [bag, setBag] = useState<PlacedItem[]>(placed)
  const [discarded, setDiscarded] = useState<string[]>([])
  const [notice, setNotice] = useState('')
  const seqRef = useRef(0)

  const hasItem = (id: string) => placed.some((p) => p.itemId === id)
  const choiceAvailable = (choice: MidEventChoice) => {
    if (choice.type === 'bypass') return true
    if (choice.type === 'check') return Boolean(choice.requireItemId && hasItem(choice.requireItemId))
    return Boolean(choice.consumeItemIds?.some((id) => hasItem(id)))
  }

  // 检索箱：按品质由低到高排列，补空位至 9
  const slots = useMemo<Array<{ id: string; item: (typeof SUPPLY_MAP)[string] | undefined }>>(() => {
    const items: Array<{ id: string; item: (typeof SUPPLY_MAP)[string] | undefined }> = [...lootIds]
      .sort((a, b) => (RARITY_ORDER[SUPPLY_MAP[a]?.rarity ?? 'gray'] ?? 0) - (RARITY_ORDER[SUPPLY_MAP[b]?.rarity ?? 'gray'] ?? 0))
      .map((id) => ({ id, item: SUPPLY_MAP[id] }))
      .filter((slot) => Boolean(slot.item))
    while (items.length < 9) items.push({ id: '', item: undefined })
    return items.slice(0, 9)
  }, [lootIds])

  useEffect(() => {
    if (!scanning || revealed >= slots.length) return
    const current = slots[revealed]
    const rarity = current.item?.rarity ?? 'gray'
    const delay = rarity === 'red' ? 1400 : rarity === 'gold' ? 900 : 460
    const timer = setTimeout(() => {
      setRevealed((n) => n + 1)
      if (current.item) soundEngine.play(rarity === 'red' ? 'reveal' : rarity === 'gold' ? 'scan' : 'scan')
    }, delay)
    return () => clearTimeout(timer)
  }, [scanning, revealed, slots])

  const bagSynergies = useMemo(() => detectSynergies(bag), [bag])
  const bagWeight = placedWeight(bag)

  const takeLoot = (itemId: string) => {
    if (bag.some((p) => p.itemId === itemId)) return
    seqRef.current += 1
    const next = autoPlace(bag, itemId, weightLimit, seqRef.current)
    if (!next) {
      setNotice('背囊已满或超重——先点左侧物资丢进雪地弃置区，腾出空间。')
      soundEngine.play('conflict')
      return
    }
    setBag(next)
    setNotice(`已装入【${SUPPLY_MAP[itemId]?.shortName}】，邻接协同已实时重算。`)
    soundEngine.play('place')
  }

  const discardItem = (instanceId: string) => {
    const instance = bag.find((p) => p.instanceId === instanceId)
    if (!instance) return
    setBag((prev) => prev.filter((p) => p.instanceId !== instanceId))
    setDiscarded((prev) => [...prev, instance.itemId])
    setNotice(`已弃置【${SUPPLY_MAP[instance.itemId]?.shortName}】。`)
    soundEngine.play('discard')
  }

  const looted = bag
    .filter((p) => p.itemId.startsWith('loot-') || lootIds.includes(p.itemId))
    .map((p) => p.itemId)
    .filter((id, i, arr) => arr.indexOf(id) === i)

  return (
    <motion.div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#141b1d]/80 p-3 backdrop-blur-[3px]"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      <motion.div
        className="scroll-thin relative flex max-h-[95vh] w-full max-w-5xl flex-col overflow-hidden rounded-[4px] border border-[#334155]/60 bg-[#12171e] shadow-[0_28px_80px_rgba(0,0,0,0.6)]"
        initial={{ y: 24, scale: 0.98, opacity: 0 }}
        animate={{ y: 0, scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 210, damping: 24 }}
      >
        {/* 抬头 */}
        <div className="shrink-0 border-b border-[#334155]/35 bg-gradient-to-r from-[#101820] to-[#162330] px-6 py-4 text-[#f4efe6]">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-[10px] tracking-[0.36em] text-[#d9b98a]">
                {phase === 'day1' ? 'DAY 1 · 进山突发抉择' : 'DAY 2 · 垭口战地搜刮'}
              </p>
              <h2 className="ink-title mt-1 text-xl font-black tracking-[0.08em]">
                {phase === 'day1' ? event.title : '海拔 4100 米 · 补给节点'}
              </h2>
            </div>
            <div className="flex items-center gap-3 font-mono text-xs text-[#d6e0d8]">
              <span>体力 {startStats.stamina}</span>
              <span>体温 {startStats.warmth}</span>
              <span>士气 {startStats.morale}</span>
            </div>
          </div>
        </div>

        {/* 主体 */}
        <div className="scroll-thin flex-1 overflow-y-auto px-6 py-5">
          {phase === 'day1' ? (
            <div className="mx-auto max-w-3xl">
              <p className="text-[15px] leading-[2] text-[#e6edf3]">{event.text}</p>

              <div className="mt-4 space-y-3">
                {event.choices.map((choice) => {
                  const available = choiceAvailable(choice)
                  const isSelected = selected?.id === choice.id
                  return (
                    <button
                      key={choice.id}
                      type="button"
                      disabled={!available}
                      onClick={() => {
                        setSelected(choice)
                        soundEngine.play('pick')
                      }}
                      className={`w-full rounded-[3px] border px-4 py-3 text-left transition ${
                        !available
                          ? 'cursor-not-allowed border-[#334155] bg-[#1b232d] opacity-70'
                          : isSelected
                            ? 'border-[#ef4444] bg-[#2a1416] shadow-[0_0_0_2px_rgba(184,59,42,0.12)]'
                            : 'border-[#334155]/35 bg-[#12171e] hover:border-[#00e5a0] hover:shadow-md'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="flex items-center gap-2">
                          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#1b232d] text-xs font-bold text-white">
                            {choice.id.toUpperCase()}
                          </span>
                          <b className={`text-sm ${available ? 'text-[#e6edf3]' : 'text-[#788593]'}`}>
                            {choice.label}
                          </b>
                        </span>
                        <EffectPreview effect={choice.effect} />
                      </div>
                      <p className="mt-2 pl-8 text-xs leading-relaxed text-[#b6c0cb]">{choice.desc}</p>
                      {!available && (
                        <p className="mt-1 pl-8 text-[11px] text-[#f87171]">
                          {choice.type === 'check' ? '未携带所需装备，无法选择。' : '背包中没有可用的施救物资。'}
                        </p>
                      )}
                      {choice.grantDarkCode && available && (
                        <p className="mt-1 pl-8 text-[11px] text-[#f59e0b]">✦ 将获得先遣队暗语：Day 2 搜刮箱必出珍贵 / 传世物资</p>
                      )}
                    </button>
                  )
                })}
              </div>

              <AnimatePresence>
                {selected && (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="mt-4 rounded-[3px] border-l-[3px] border-[#00e5a0] bg-[#0d2a22]/70 px-4 py-3"
                  >
                    <p className="text-sm leading-relaxed text-[#e6edf3]">{selected.resultText}</p>
                    <button
                      type="button"
                      onClick={() => {
                        const consumed = selected.type === 'consume'
                          ? (selected.consumeItemIds ?? []).filter((id) => hasItem(id)).slice(0, 1)
                          : []
                        onResolveDay1(selected, consumed)
                      }}
                      className="mt-3 w-full rounded-[3px] bg-[#c62828] px-4 py-2.5 text-sm font-bold tracking-[0.1em] text-[#fff6e8] transition hover:bg-[#a51f1f]"
                    >
                      确认处置 · 继续行军 →
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ) : (
            <div className="grid gap-5 lg:grid-cols-[1.05fr_0.95fr]">
              {/* 左：当前背囊 */}
              <div>
                <div className="mb-2 flex items-baseline justify-between">
                  <h3 className="text-sm font-bold tracking-[0.1em] text-[#e6edf3]">当前背囊 · 点击物资弃置</h3>
                  <span className="font-mono text-[11px] text-[#8b949e]">
                    {bagWeight.toFixed(1)} / {weightLimit} 斤
                  </span>
                </div>
                <div className="space-y-3">
                  {ZONES.map((zone) => {
                    const zoneItems = bag.filter((p) => p.zone === zone.id)
                    return (
                      <div key={zone.id} className="rounded-[3px] border border-[#334155]/30 bg-[#0f141b]/60 p-2.5">
                        <p className="mb-2 text-[11px] font-bold text-[#a9b4bf]">
                          {zone.name} <span className="font-normal text-[#8b949e]">({zone.rows}×{zone.cols})</span>
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {zoneItems.length === 0 ? (
                            <span className="text-[11px] text-[#788593]">空</span>
                          ) : (
                            zoneItems.map((instance) => {
                              const item = SUPPLY_MAP[instance.itemId]
                              const lit = bagSynergies.some((s) => s.instanceIds.includes(instance.instanceId))
                              return (
                                <button
                                  key={instance.instanceId}
                                  type="button"
                                  onClick={() => discardItem(instance.instanceId)}
                                  title="点击弃置到雪地"
                                  className={`flex items-center gap-1.5 rounded-[3px] border px-2 py-1 text-[11px] transition hover:border-[#ef4444] hover:bg-[#2a1416] ${
                                    lit ? 'border-[#00e5a0] bg-[#0d2a22] text-[#34d399]' : 'border-[#334155]/35 bg-[#12171e] text-[#e6edf3]'
                                  }`}
                                >
                                  <ItemVisual itemId={instance.itemId} icon={item?.icon ?? 'ration'} className="h-5 w-5" />
                                  {item?.shortName ?? instance.itemId}
                                </button>
                              )
                            })
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {bagSynergies.length === 0 ? (
                    <span className="text-[11px] text-[#8b949e]">当前无激活协同</span>
                  ) : (
                    bagSynergies.map((s) => (
                      <span key={s.id} className="rounded-sm border border-[#00e5a0]/45 bg-[#0d2a22] px-2 py-0.5 text-[11px] text-[#34d399]">
                        {s.name}×{s.groups}
                      </span>
                    ))
                  )}
                </div>

                {/* 雪地弃置区 */}
                <div className="mt-3 rounded-[3px] border border-dashed border-[#ef4444]/45 bg-[#2a200e] px-3 py-2.5">
                  <p className="text-[11px] font-bold text-[#f87171]">雪地弃置区</p>
                  <div className="mt-1.5 flex min-h-[24px] flex-wrap gap-1.5">
                    {discarded.length === 0 ? (
                      <span className="text-[11px] text-[#788593]">暂无弃置物资</span>
                    ) : (
                      discarded.map((id, i) => (
                        <span key={`${id}-${i}`} className="rounded-sm bg-[#1b232d] px-1.5 py-0.5 text-[11px] text-[#b6c0cb]">
                          {SUPPLY_MAP[id]?.shortName ?? id}
                        </span>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* 右：3×3 战地检索箱 */}
              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold tracking-[0.1em] text-[#e6edf3]">战地检索箱 · 3×3</h3>
                  <button
                    type="button"
                    disabled={scanning || revealed >= slots.length}
                    onClick={() => {
                      setScanning(true)
                      soundEngine.play('scan')
                    }}
                    className="rounded-[3px] border border-[#00e5a0] bg-[#0d2a22] px-3 py-1.5 text-xs font-bold text-[#00e5a0] transition hover:bg-[#d7e2d5] disabled:opacity-50"
                  >
                    {revealed >= slots.length ? '检索完成' : scanning ? `解码中 ${revealed}/9` : '开始检索'}
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-[3px] border border-[#334155]/35 bg-[#1b232d] p-2.5">
                  {slots.map((slot, index) => {
                    const isRevealed = index < revealed
                    const item = slot.item
                    const isRed = item?.rarity === 'red'
                    const isGold = item?.rarity === 'gold'
                    const alreadyTaken = item ? bag.some((p) => p.itemId === item.id) : false
                    return (
                      <motion.button
                        key={`slot-${index}-${slot.id}`}
                        type="button"
                        title={item ? `${item.name}\n${reliefText(item)}\n${item.special ?? ''}\n${item.historicalNote}` : undefined}
                        disabled={!isRevealed || !item || alreadyTaken}
                        onClick={() => item && takeLoot(item.id)}
                        initial={false}
                        animate={{
                          rotateY: isRevealed ? 0 : 12,
                          opacity: item ? 1 : 0.45,
                        }}
                        transition={{ duration: 0.45 }}
                        className={`relative flex aspect-square flex-col items-center justify-center gap-1 rounded-[2px] border p-1 text-center transition ${
                          !isRevealed
                            ? 'loot-mask border-[#b45309] text-[#94a3b8]'
                            : alreadyTaken
                              ? 'border-[#00e5a0]/40 bg-[#0e6b50]/30 text-[#6ee7b7]'
                              : isRed
                                ? 'loot-red border-[#ef4444] text-[#fff1ec]'
                                : isGold
                                  ? 'loot-gold border-[#fbbf24] text-[#fff8e4]'
                                  : 'border-[#475569]/50 bg-[#12171e] text-[#f4efe6] hover:border-[#34d399]'
                        } ${isRevealed && !alreadyTaken ? 'cursor-pointer' : 'cursor-default'}`}
                      >
                        {!isRevealed ? (
                          <>
                            <span className="loot-crosshair text-lg leading-none">⊕</span>
                            <span className="text-[9px] tracking-widest">未解码</span>
                          </>
                        ) : item ? (
                          <>
                            <ItemVisual itemId={item.id} icon={item.icon} className="h-9 w-9" />
                            <span className="w-full truncate text-[10px] font-bold">{item.shortName}</span>
                            <span className="text-[9px] opacity-80">
                              {RARITY_LABEL[item.rarity]} · {item.weight}斤
                            </span>
                            {item.relief.morale ? (
                              <span className="rounded-sm bg-[#c62828]/85 px-1 py-[1px] text-[9px] font-bold leading-none text-[#fff1ec]">
                                士气 +{item.relief.morale}
                              </span>
                            ) : null}
                            {alreadyTaken ? (
                              <span className="text-[9px] text-[#6ee7b7]">已装入</span>
                            ) : (
                              <span className="text-[9px] text-[#f0d9a8]">点击装入</span>
                            )}
                          </>
                        ) : (
                          <span className="text-[10px] text-[#788593]">空</span>
                        )}
                      </motion.button>
                    )
                  })}
                </div>

                <p className="mt-2 text-[11px] leading-relaxed text-[#8b949e]">
                  珍贵 0.9s · 传世 1.4s · 基础精良 0.4~0.6s
                </p>

                <AnimatePresence>
                  {notice && (
                    <motion.p
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="mt-2 rounded-[3px] border border-[#f59e0b]/40 bg-[#2a200e] px-3 py-2 text-xs text-[#fbbf24]"
                    >
                      {notice}
                    </motion.p>
                  )}
                </AnimatePresence>

                <button
                  type="button"
                  onClick={() => onConfirmDay2(bag, looted, discarded)}
                  className="ribbon-cut mt-4 w-full bg-[#c62828] px-4 py-3 text-sm font-black tracking-[0.14em] text-[#fff6e8] transition hover:bg-[#a51f1f]"
                >
                  收拢行囊 · 突围下山 →
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 底部状态条 */}
        <div className="shrink-0 border-t border-[#334155]/35 bg-[#0f141b] px-6 py-2.5 text-[11px] text-[#8b949e]">
          {phase === 'day1'
            ? '消耗破局可获暗语，提升 Day 2 搜刮品质'
            : `协同 ${bagSynergies.length} 组 · 负重 ${bagWeight.toFixed(1)} / ${weightLimit} 斤 · 弃置 ${discarded.length} 件`}
          {phase === 'day2' && synergies.length > 0 && (
            <span className="ml-2">· 战前协同 {synergies.map((s) => SYNERGY_MAP[s.id]?.code ?? s.name).join('、')}</span>
          )}
        </div>
      </motion.div>
    </motion.div>
  )
}

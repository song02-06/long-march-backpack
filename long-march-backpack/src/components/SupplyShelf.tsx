import { LOOT_POOL, RARITY_LABEL, SUPPLIES } from '../data/supplies'
import type { SupplyItem } from '../types/game'
import { shapeCells } from '../utils/gridEngine'
import ItemVisual from './ItemVisual'

interface Props {
  remaining: Record<string, number>
  stock: Record<string, number>
  weightLimit: number
  heldItemId: string | null
  heldFromBackpack: boolean
  dropActive: boolean
  onPick: (item: SupplyItem) => void
  onDragStartItem: (item: SupplyItem) => void
  onDragEndItem: () => void
  /** 把背包物资拖回物资库 = 丢弃 */
  onDropDiscard: () => void
  onDragOverDiscard: () => void
  onDragLeaveDiscard: () => void
}

const CATEGORY_LABEL: Record<SupplyItem['category'], string> = {
  food: '食物',
  warmth: '御寒',
  weapon: '武装',
  medical: '医疗',
  mission: '核心任务',
  morale: '士气',
  gear: '行军',
  relic: '撤离藏品',
}

/** 物资每日作用的可读描述 */
function reliefText(item: SupplyItem): string {
  const parts: string[] = []
  if (item.relief.stamina) parts.push(`体力 -${item.relief.stamina}/日`)
  if (item.relief.warmth) parts.push(`体温 -${item.relief.warmth}/日`)
  if (item.relief.morale) parts.push(`士气 -${item.relief.morale}/日`)
  return parts.length ? parts.join(' · ') : '无属性增益'
}

function ShapePreview({ item }: { item: SupplyItem }) {
  const rows = item.shape.length
  const cols = item.shape[0].length
  return (
    <div
      className="grid gap-[2px]"
      style={{
        gridTemplateRows: `repeat(${rows}, 7px)`,
        gridTemplateColumns: `repeat(${cols}, 7px)`,
      }}
      aria-hidden
    >
      {item.shape.flatMap((row, r) =>
        row.map((value, c) => (
          <span
            key={`${r}-${c}`}
            className={value ? 'rounded-[1px]' : ''}
            style={{
              gridRow: r + 1,
              gridColumn: c + 1,
              background: value ? item.color : 'transparent',
            }}
          />
        )),
      )}
    </div>
  )
}

export default function SupplyShelf({
  remaining,
  stock,
  weightLimit,
  heldItemId,
  heldFromBackpack,
  dropActive,
  onPick,
  onDragStartItem,
  onDragEndItem,
  onDropDiscard,
  onDragOverDiscard,
  onDragLeaveDiscard,
}: Props) {
  // 基础物资常驻货架；搜刮物资只有已入库（库存 > 0）时才出现，避免一上来堆满未获得的格子
  const lootInStock = LOOT_POOL.filter((item) => (stock[item.id] ?? 0) > 0)
  const shelfItems: SupplyItem[] = [...SUPPLIES, ...lootInStock]

  return (
    <section
      data-tour="supply-shelf"
      className={`paper-panel p-5 transition-colors ${dropActive ? 'shelf-drop-active' : ''}`}
      onDragOver={(event) => {
        if (!heldFromBackpack) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        onDragOverDiscard()
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) onDragLeaveDiscard()
      }}
      onDrop={(event) => {
        if (!heldFromBackpack) return
        event.preventDefault()
        onDropDiscard()
      }}
    >
      <div className="mb-4 flex items-baseline justify-between border-b border-[#334155]/30 pb-3">
        <div>
          <h2 className="text-lg font-bold tracking-[0.12em] text-[#e6edf3]">远征物资库</h2>
          <p className="mt-1 text-xs text-[#8b949e]">跨关持久 · 上限 {weightLimit} 斤</p>
        </div>
        <span className={`text-xs ${heldFromBackpack ? 'font-bold text-[#f87171]' : 'text-[#8b949e]'}`}>
          {heldFromBackpack ? '松手放回' : '拖入背包'}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {shelfItems.map((item) => {
          const left = remaining[item.id] ?? 0
          const isHeld = heldItemId === item.id
          const disabled = left <= 0 && !isHeld
          return (
            <button
              key={item.id}
              type="button"
              disabled={disabled}
              draggable={!disabled}
              onDragStart={(event) => {
                if (disabled) {
                  event.preventDefault()
                  return
                }
                event.dataTransfer.effectAllowed = 'copy'
                event.dataTransfer.setData('text/plain', item.id)
                onDragStartItem(item)
              }}
              onDragEnd={onDragEndItem}
              onClick={() => onPick(item)}
              className={`group relative flex min-h-[78px] items-center gap-3 rounded-[3px] border px-3 py-2.5 text-left transition-all ${
                disabled
                  ? 'cursor-not-allowed border-[#334155] bg-[#1b232d] grayscale'
                  : isHeld
                    ? 'cursor-grabbing border-[#ef4444] bg-[#2a1416] shadow-[0_0_0_2px_rgba(184,59,42,0.12)]'
                    : 'cursor-grab border-[#334155]/25 bg-[#12171e] hover:-translate-y-0.5 hover:border-[#00e5a0] hover:shadow-md'
              }`}
            >
              <span
                className={`item-tile flex h-11 w-11 shrink-0 items-center justify-center rounded-[3px] border border-white/10 ${
                  { gray: 'rarity-common', blue: 'rarity-rare', gold: 'rarity-gold', red: 'rarity-red' }[item.rarity]
                }`}
                style={{ filter: disabled ? 'grayscale(1)' : undefined, opacity: disabled ? 0.5 : 1 }}
              >
                <ItemVisual itemId={item.id} icon={item.icon} className="h-full w-full" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className={`truncate text-sm font-bold ${disabled ? 'text-[#788593]' : 'text-[#e6edf3]'}`}>
                    {item.name}
                  </span>
                  {disabled ? (
                    <span className="shrink-0 rounded-sm bg-[#2a333e] px-1 py-[1px] text-[10px] text-white">已带足</span>
                  ) : (
                    item.category === 'mission' && (
                      <span className="shrink-0 rounded-sm bg-[#c62828] px-1 py-[1px] text-[10px] text-white">必争</span>
                    )
                  )}
                  {item.isLoot && (
                    <span className="shrink-0 rounded-sm bg-[#b8730c] px-1 py-[1px] text-[10px] text-white">缴获</span>
                  )}
                  <span className={`shrink-0 rounded-sm px-1 py-[1px] text-[10px] ${
                    item.rarity === 'red' ? 'bg-[#c62828] text-white' : item.rarity === 'blue' ? 'bg-[#0e6b50] text-white' : 'bg-[#1b232d] text-[#a9b4bf]'
                  }`}>
                    {RARITY_LABEL[item.rarity]}
                  </span>
                </span>
                <span className={`mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] ${disabled ? 'text-[#788593]' : 'text-[#8b949e]'}`}>
                  <span>{CATEGORY_LABEL[item.category]}</span>
                  <span>·</span>
                  <span>{item.weight} 斤</span>
                  <span>·</span>
                  <ShapePreview item={item} />
                </span>
                <span className={`mt-0.5 block text-[11px] ${disabled ? 'text-[#788593]' : 'text-[#8b949e]'}`}>
                  {shapeCells(item.shape).length} 格 · {disabled ? '已带足' : `可拿 ${left} · 库存 ${stock[item.id] ?? 0}/${item.maxCount}`}
                </span>
              </span>

              <span className="pointer-events-none absolute bottom-[calc(100%+8px)] left-2 z-30 hidden w-64 rounded-[3px] border border-[#334155]/40 bg-[#0a0e13] px-3 py-2 text-xs leading-relaxed text-[#f4efe6] shadow-xl group-hover:block">
                <b className="text-[#e8c9a0]">作用 · </b>{reliefText(item)}
                {item.special && <span className="mt-1 block text-[#d9c49a]">{item.special}</span>}
                <b className="mt-1 block text-[#e8c9a0]">史实 · </b>
                {item.historicalNote}
              </span>
            </button>
          )
        })}
      </div>

      <p className="mt-4 border-t border-[#334155]/25 pt-3 text-[11px] leading-relaxed text-[#8b949e]">
        <b className="text-[#fbbf24]">电台 / 步枪</b> 任务关键 · 永不磨损 · 每关可带
      </p>
    </section>
  )
}

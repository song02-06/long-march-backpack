import { useEffect, useRef, useState } from 'react'
import { SUPPLY_MAP, ZONE_MAP, ZONES } from '../data/supplies'
import type { HeldItem, PlacedItem, SupplyItem, SynergyResult, ZoneId } from '../types/game'
import {
  buildOccupancy,
  getPlacementReason,
  shapeCellCount,
  shapeCells,
  zoneAcceptsItem,
} from '../utils/gridEngine'
import ItemVisual from './ItemVisual'

interface Props {
  placed: PlacedItem[]
  held: HeldItem | null
  hover: { zone: ZoneId; row: number; col: number } | null
  onHover: (pos: { zone: ZoneId; row: number; col: number } | null) => void
  onCellClick: (zone: ZoneId, row: number, col: number) => void
  onCellContextMenu: (zone: ZoneId, row: number, col: number) => void
  onCellDrop: (zone: ZoneId, row: number, col: number) => void
  /** 直接从背包里拖起一件已放置物资 */
  onPlacedDragStart: (instance: PlacedItem) => void
  synergies: SynergyResult[]
  disabled?: boolean
}

/** 某个坐标归属于哪个实例 */
function cellOwner(placed: PlacedItem[], zone: ZoneId, row: number, col: number): string | null {
  for (const instance of placed) {
    if (instance.zone !== zone) continue
    for (const [dr, dc] of shapeCells(instance.shape)) {
      if (instance.row + dr === row && instance.col + dc === col) return instance.instanceId
    }
  }
  return null
}

const ZONE_MAX_WIDTH: Record<ZoneId, number> = { main: 400, pocket: 170, sling: 170 }

export default function BackpackGrid({
  placed,
  held,
  hover,
  onHover,
  onCellClick,
  onCellContextMenu,
  onCellDrop,
  onPlacedDragStart,
  synergies,
  disabled = false,
}: Props) {
  const heldItem = held ? SUPPLY_MAP[held.itemId] : null
  const draggingInstanceId = held?.origin?.instanceId ?? null
  const synergyCells = new Set(
    synergies.flatMap((s) =>
      s.cells.filter((c) => c.zone).map((c) => `${c.zone}:${c.row}:${c.col}`),
    ),
  )

  /**
   * 指针拖拽：mousedown 拾起 → mousemove 定位格子 → mouseup 放下。
   * 全程不进入原生 DnD，keydown 正常派发，拖动中按 R 可即时旋转幽灵。
   */
  const [pointerDragging, setPointerDragging] = useState(false)
  /** 检视卡：点击已放置物品的 ⓘ 弹出的暗黑装备检视卡（含史料，触屏也能看） */
  const [inspecting, setInspecting] = useState<SupplyItem | null>(null)
  const hoverRef = useRef(hover)
  hoverRef.current = hover
  const onHoverRef = useRef(onHover)
  onHoverRef.current = onHover
  const onCellDropRef = useRef(onCellDrop)
  onCellDropRef.current = onCellDrop
  const gridRefs = useRef<Partial<Record<ZoneId, HTMLDivElement | null>>>({})
  const pointerStart = useRef<{ x: number; y: number } | null>(null)

  /** 原生拖放（物资库→背包）的坐标定位 */
  const cellFromPointer = (event: React.DragEvent<HTMLDivElement>, zone: ZoneId) => {
    const config = ZONE_MAP[zone]
    const rect = event.currentTarget.getBoundingClientRect()
    const col = Math.max(0, Math.min(config.cols - 1, Math.floor(((event.clientX - rect.left) / rect.width) * config.cols)))
    const row = Math.max(0, Math.min(config.rows - 1, Math.floor(((event.clientY - rect.top) / rect.height) * config.rows)))
    return { zone, row, col }
  }

  const startPointerDrag = (instance: PlacedItem, event: React.PointerEvent) => {
    if (disabled) return
    event.preventDefault()
    pointerStart.current = { x: event.clientX, y: event.clientY }
    onPlacedDragStart(instance)
    setPointerDragging(true)
  }

  useEffect(() => {
    if (!pointerDragging) return
    const cellFromPoint = (x: number, y: number) => {
      for (const zone of ZONES) {
        const el = gridRefs.current[zone.id]
        if (!el) continue
        const rect = el.getBoundingClientRect()
        if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) continue
        const col = Math.max(0, Math.min(zone.cols - 1, Math.floor(((x - rect.left) / rect.width) * zone.cols)))
        const row = Math.max(0, Math.min(zone.rows - 1, Math.floor(((y - rect.top) / rect.height) * zone.rows)))
        return { zone: zone.id, row, col }
      }
      return null
    }
    const move = (event: PointerEvent) => {
      onHoverRef.current(cellFromPoint(event.clientX, event.clientY))
    }
    const up = (event: PointerEvent) => {
      const start = pointerStart.current
      const moved = start ? Math.hypot(event.clientX - start.x, event.clientY - start.y) : 0
      pointerStart.current = null
      setPointerDragging(false)
      if (moved < 6) {
        // 视为点击拾起：保持手持态，幽灵跟随鼠标，用户按 R 旋转后点击目标格放下
        return
      }
      const pos = cellFromPoint(event.clientX, event.clientY)
      if (pos) onCellDropRef.current(pos.zone, pos.row, pos.col)
      else onHoverRef.current(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
  }, [pointerDragging])

  const renderZone = (zone: (typeof ZONES)[number]) => {
    const grid = buildOccupancy(placed, zone.id)
    const zonePlaced = placed.filter((p) => p.zone === zone.id)
    const used = zonePlaced.reduce((sum, p) => sum + shapeCellCount(p.shape), 0)
    const capacity = zone.rows * zone.cols
    // 主包占左侧主体；内兜 / 外挂窄格并排到右侧竖列
    const isMain = zone.id === 'main'
        const ghostReason =
          held && hover?.zone === zone.id
            ? getPlacementReason(grid, zone.id, hover.row, hover.col, held.shape, held.origin?.instanceId)
            : null
        const accepted = heldItem ? zoneAcceptsItem(zone.id, heldItem) : true

        // 邻接协同连线：只连接属于不同实例的相邻格
        const lines: Array<{ x1: number; y1: number; x2: number; y2: number }> = []
        const seen = new Set<string>()
        for (const synergy of synergies) {
          const cells = synergy.cells.filter((c) => c.zone === zone.id)
          for (let i = 0; i < cells.length; i += 1) {
            for (let j = i + 1; j < cells.length; j += 1) {
              const a = cells[i]
              const b = cells[j]
              if (Math.abs(a.row - b.row) + Math.abs(a.col - b.col) !== 1) continue
              if (cellOwner(placed, zone.id, a.row, a.col) === cellOwner(placed, zone.id, b.row, b.col))
                continue
              const key = [a, b]
                .map((c) => `${c.row}:${c.col}`)
                .sort()
                .join('|')
              if (seen.has(key)) continue
              seen.add(key)
              lines.push({ x1: a.col + 0.5, y1: a.row + 0.5, x2: b.col + 0.5, y2: b.row + 0.5 })
            }
          }
        }

        return (
          <div className={isMain ? 'flex-1' : 'w-full'}>
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <h3 className="text-sm font-bold tracking-[0.1em] text-[#e6edf3]">{zone.shortName}</h3>
                <span className="font-mono text-[11px] text-[#8b949e]">
                  {zone.rows}×{zone.cols} · {used}/{capacity}
                </span>
              </div>
              <span className="text-[10px] text-[#8b949e]">{zone.id === 'main' ? '协同区' : zone.id === 'pocket' ? '防潮' : '装备'}</span>
            </div>

            <div
              className="relative mx-auto w-full"
              style={{ maxWidth: ZONE_MAX_WIDTH[zone.id] }}
            >
              <div
                ref={(el) => { gridRefs.current[zone.id] = el }}
                className={`canvas-texture relative grid gap-1 rounded-[3px] p-2 ${
                  zone.id === 'main' ? '' : 'canvas-texture-slim'
                }`}
                style={{
                  gridTemplateColumns: `repeat(${zone.cols}, minmax(0, 1fr))`,
                  gridTemplateRows: `repeat(${zone.rows}, minmax(0, 1fr))`,
                  aspectRatio: `${zone.cols} / ${zone.rows}`,
                }}
                onDragOver={(event) => {
                  event.preventDefault()
                  event.dataTransfer.dropEffect = held?.origin ? 'move' : 'copy'
                  if (!disabled) onHover(cellFromPointer(event, zone.id))
                }}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node)) onHover(null)
                }}
                onDrop={(event) => {
                  event.preventDefault()
                  if (!disabled) {
                    const pos = cellFromPointer(event, zone.id)
                    onHover(pos)
                    onCellDrop(pos.zone, pos.row, pos.col)
                  }
                }}
              >
                {/* 底层交互网格 */}
                {Array.from({ length: zone.rows * zone.cols }, (_, index) => {
                  const row = Math.floor(index / zone.cols)
                  const col = index % zone.cols
                  const isHovered = hover?.zone === zone.id && hover.row === row && hover.col === col
                  return (
                    <button
                      key={`cell-${zone.id}-${row}-${col}`}
                      type="button"
                      disabled={disabled}
                      aria-label={`${zone.shortName} 第 ${row + 1} 行第 ${col + 1} 列`}
                      className={`grid-cell rounded-[2px] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00e5a0] ${
                        !accepted ? 'grid-cell-restricted' : ''
                      } ${isHovered ? 'grid-cell-hovered' : ''}`}
                      onMouseEnter={() => !disabled && onHover({ zone: zone.id, row, col })}
                      onMouseLeave={() => onHover(null)}
                      onClick={() => !disabled && onCellClick(zone.id, row, col)}
                      onContextMenu={(event) => {
                        event.preventDefault()
                        if (!disabled) onCellContextMenu(zone.id, row, col)
                      }}
                    />
                  )
                })}

                {/* 已放置物资：可直接拖起；拖动中按 R 旋转 */}
                <div
                  className="pointer-events-none absolute inset-2 grid gap-1"
                  style={{
                    gridTemplateColumns: `repeat(${zone.cols}, minmax(0, 1fr))`,
                    gridTemplateRows: `repeat(${zone.rows}, minmax(0, 1fr))`,
                  }}
                >
                  {zonePlaced.map((instance) => {
                    const item = SUPPLY_MAP[instance.itemId]
                    const rows = instance.shape.length
                    const cols = instance.shape[0].length
                    const isDragging = draggingInstanceId === instance.instanceId
                    return (
                      <div
                        key={instance.instanceId}
                        className="grid gap-1"
                        style={{
                          gridRow: `${instance.row + 1} / span ${rows}`,
                          gridColumn: `${instance.col + 1} / span ${cols}`,
                          gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
                          gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                        }}
                      >
                        {shapeCells(instance.shape).map(([dr, dc], cellIndex) => {
                        const synActive = synergyCells.has(`${zone.id}:${instance.row + dr}:${instance.col + dc}`)
                        return (
                          <div
                            key={`${dr}-${dc}`}
                            onPointerDown={(event) => {
                              // 手持物资时，点击应穿透到底层格子执行「放下」，而不是再次拾起这件
                              if (held) return
                              startPointerDrag(instance, event)
                            }}
                            onMouseEnter={() => !pointerDragging && !disabled && onHover({ zone: zone.id, row: instance.row + dr, col: instance.col + dc })}
                            className={`${held ? 'pointer-events-none' : 'pointer-events-auto'} cursor-grab select-none active:cursor-grabbing ${synActive ? 'synergy-cell' : ''} ${isDragging ? 'placed-item-dragging' : ''}`}
                            style={{ gridRow: dr + 1, gridColumn: dc + 1 }}
                            title={`${item?.name}`}
                          >
                            <ItemVisual
                              itemId={instance.itemId}
                              icon={item?.icon ?? 'ration'}
                              className="h-full w-full"
                              tile
                              rarity={item?.rarity ?? 'gray'}
                              synergy={synActive}
                              weight={cellIndex === 0 ? item?.weight : undefined}
                              shortName={cellIndex === 0 ? item?.shortName : undefined}
                              onInspect={item && cellIndex === 0 ? () => setInspecting(item) : undefined}
                            />
                          </div>
                        )
                      })}
                      </div>
                    )
                  })}

                  {/* 幽灵预览 */}
                  {held && hover?.zone === zone.id && ghostReason && (
                    <div
                      className="grid gap-1"
                      style={{
                        gridRow: `${hover.row + 1} / span ${held.shape.length}`,
                        gridColumn: `${hover.col + 1} / span ${held.shape[0].length}`,
                        gridTemplateRows: `repeat(${held.shape.length}, minmax(0, 1fr))`,
                        gridTemplateColumns: `repeat(${held.shape[0].length}, minmax(0, 1fr))`,
                      }}
                    >
                      {shapeCells(held.shape).map(([dr, dc]) => {
                        const r = hover.row + dr
                        const c = hover.col + dc
                        if (r < 0 || r >= zone.rows || c < 0 || c >= zone.cols) return null
                        const invalid = !accepted || ghostReason !== 'ok'
                        return (
                          <div
                            key={`ghost-${dr}-${dc}`}
                            className={`flex items-center justify-center rounded-[3px] ${
                              invalid ? 'ghost-invalid' : 'ghost-valid'
                            }`}
                            style={{ gridRow: dr + 1, gridColumn: dc + 1 }}
                          >
                            <ItemVisual
                              itemId={held.itemId}
                              icon={SUPPLY_MAP[held.itemId]?.icon ?? 'ration'}
                              className="h-[70%] w-[70%]"
                            />
                          </div>
                        )
                      })}
                    </div>
                  )}

                  {/* 协同连线 SVG */}
                  {lines.length > 0 && (
                    <svg
                      className="synergy-lines pointer-events-none absolute inset-0 h-full w-full"
                      viewBox={`0 0 ${zone.cols} ${zone.rows}`}
                      preserveAspectRatio="none"
                      aria-hidden
                    >
                      {lines.map((line, i) => (
                        <line
                          key={`line-${i}`}
                          x1={line.x1}
                          y1={line.y1}
                          x2={line.x2}
                          y2={line.y2}
                          stroke="#5fe0b0"
                          strokeWidth={0.09}
                          strokeLinecap="round"
                        />
                      ))}
                    </svg>
                  )}
                </div>
              </div>
            </div>
          </div>
        )
  }

  const mainZone = ZONES.find((z) => z.id === 'main')!
  const sideZones = ZONES.filter((z) => z.id !== 'main')

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start" data-tour="backpack-zones">
        {/* 左：主包 */}
        <div className="flex-1">{renderZone(mainZone)}</div>

        {/* 右：内兜 + 外挂竖列 */}
        <div className="flex w-full flex-col gap-4 lg:w-[170px] lg:shrink-0">
          {sideZones.map((zone) => (
            <div key={zone.id}>{renderZone(zone)}</div>
          ))}
        </div>
      </div>

      {/* 已激活协同条 */}
      <div data-tour="synergy-area" className="rounded-[3px] border border-[#00e5a0]/30 bg-[#0d2a22]/60 px-3 py-2.5">
        <div className="mb-2 flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-[#00c98d] shadow-[0_0_6px_#5fe0b0]" />
          <span className="text-xs font-bold text-[#e6edf3]">邻接协同</span>
        </div>
        {synergies.length === 0 ? (
          <p className="text-[11px] text-[#8b949e]">未激活</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {synergies.map((synergy) => (
              <span
                key={synergy.id}
                className="rounded-sm border border-[#00e5a0]/45 bg-[#0d2a22] px-2 py-1 text-[11px] text-[#34d399]"
                title={synergy.cells.map((c) => `${ZONE_MAP[c.zone].shortName}(${c.row + 1},${c.col + 1})`).join(' · ')}
              >
                {synergy.name} × {synergy.groups}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* 暗黑装备检视卡：触屏点击 ⓘ 也能看史料 */}
      {inspecting && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setInspecting(null)}
        >
          <div
            className="hud-panel w-full max-w-sm p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-4">
              <div
                className={`item-tile flex h-20 w-20 shrink-0 items-center justify-center ${
                  { gray: 'rarity-common', blue: 'rarity-rare', gold: 'rarity-gold', red: 'rarity-red' }[inspecting.rarity]
                }`}
              >
                <ItemVisual itemId={inspecting.id} icon={inspecting.icon} className="h-full w-full" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[10px] tracking-[0.25em] text-[#00e5a0]">装备检视 · ITEM INTEL</p>
                <h3 className="mt-1 text-lg font-black text-[#e6edf3]">{inspecting.name}</h3>
                <p className="font-telemetry mt-1 text-[11px] text-[#8b949e]">
                  {inspecting.weight}KG · {inspecting.shape.length}×{inspecting.shape[0].length} 格 · {inspecting.special ?? '常规补给'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspecting(null)}
                className="shrink-0 text-xl leading-none text-[#8b949e] hover:text-[#e6edf3]"
                aria-label="关闭检视卡"
              >×</button>
            </div>
            <div className="mt-4 border-t border-white/10 pt-3">
              <p className="text-[11px] font-bold tracking-[0.15em] text-[#f59e0b]">史料档案</p>
              <p className="mt-1.5 text-sm leading-relaxed text-[#c9d2dc]">{inspecting.historicalNote}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

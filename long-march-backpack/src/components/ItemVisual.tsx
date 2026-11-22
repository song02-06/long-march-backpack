import { useState } from 'react'
import { itemImageUrl } from '../data/itemImages'
import type { Rarity, SupplyIconName } from '../types/game'
import SupplyIcon from './SupplyIcon'

interface Props {
  itemId: string
  icon: SupplyIconName
  /** 容器附加类名（尺寸由外层控制，图片填满容器） */
  className?: string
  /** 是否渲染品质底容器与角标（用于背包格/检索格），货架小图可关掉 */
  tile?: boolean
  rarity?: Rarity
  weight?: number
  shortName?: string
  synergy?: boolean
  /** 点击放大镜/检视回调（渲染右上角检视按钮） */
  onInspect?: () => void
}

/**
 * 通用道具渲染容器：写实透明 WebP 优先，加载失败自动回退内联 SVG。
 * 代码逻辑与图片制作完全解耦——图片未就绪也不会卡开发。
 */
export default function ItemVisual({
  itemId,
  icon,
  className = '',
  tile = false,
  rarity = 'gray',
  weight,
  shortName,
  synergy = false,
  onInspect,
}: Props) {
  const [failed, setFailed] = useState(false)
  const url = itemImageUrl(itemId)
  const showImage = Boolean(url) && !failed

  const image = showImage ? (
    <img
      src={url!}
      alt={shortName ?? itemId}
      draggable={false}
      onError={() => setFailed(true)}
      className="pointer-events-none h-full w-full object-contain p-1 drop-shadow-[0_6px_8px_rgba(0,0,0,0.75)]"
    />
  ) : (
    <SupplyIcon name={icon} className="pointer-events-none h-[62%] w-[62%] text-slate-200" />
  )

  if (!tile) {
    return <div className={`flex items-center justify-center ${className}`}>{image}</div>
  }

  const rarityClass = {
    gray: 'rarity-common',
    blue: 'rarity-rare',
    gold: 'rarity-gold',
    red: 'rarity-red',
  }[rarity]

  return (
    <div className={`item-tile flex items-center justify-center ${rarityClass} ${synergy ? 'synergy-active' : ''} ${className}`}>
      {image}
      {weight !== undefined && (
        <span className="font-telemetry pointer-events-none absolute left-1 top-0.5 text-[9px] leading-none text-slate-200/85">
          {weight}KG
        </span>
      )}
      {synergy && (
        <span className="pointer-events-none absolute right-1 top-0.5 text-[9px] leading-none text-emerald-300" title="邻接协同已激活">
          ◆SYN
        </span>
      )}
      {shortName && (
        <span className="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-black/45 px-1 text-center text-[10px] font-semibold leading-[15px] text-slate-100">
          {shortName}
        </span>
      )}
      {onInspect && (
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); onInspect() }}
          className="absolute right-0.5 top-0.5 z-10 flex h-4 w-4 items-center justify-center rounded-sm bg-black/55 text-[10px] leading-none text-slate-100 hover:bg-emerald-500/70"
          title="查看装备史实"
          aria-label="查看装备史实"
        >
          ⓘ
        </button>
      )}
    </div>
  )
}

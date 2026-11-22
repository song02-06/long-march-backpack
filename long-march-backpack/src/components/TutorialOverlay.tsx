import { AnimatePresence, motion } from 'framer-motion'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

interface TutorialStep {
  anchor: string
  title: string
  body: string
}

/** 引导文案只存在于浮层内，主界面不常驻任何教学提示 */
const STEPS: TutorialStep[] = [
  {
    anchor: 'supply-shelf',
    title: '01 / 物资整备',
    body: '拖拽物资装入背囊，按 R 键或点击按钮顺时针旋转；点击道具 ⓘ 可查看历史史料。',
  },
  {
    anchor: 'backpack-zones',
    title: '02 / 三区分工',
    body: '主包 4×4 触发相邻协同；内兜 1×2 防潮且保底文物；外挂 1×3 专放武器装备。',
  },
  {
    anchor: 'synergy-area',
    title: '03 / 邻接协同',
    body: '特定物资在主包内上下左右紧邻可激活协同（如棉大衣+电台可抵消体力拖累）。',
  },
  {
    anchor: 'launch-bar',
    title: '04 / 控重出发',
    body: '严守动态负重上限，达成当前关卡硬性目标后点击出发，推演三日翻山行军。',
  },
]

interface Box {
  left: number
  top: number
  width: number
  height: number
}

interface Point {
  left: number
  top: number
}

const VIEW_PAD = 12
const CARD_GAP = 14
const SPOT_PAD = 6
const MASK_COLOR = 'rgba(5, 8, 12, 0.78)'

export default function TutorialOverlay({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState(0)
  const stepRef = useRef(step)
  stepRef.current = step

  const [box, setBox] = useState<Box | null>(null)
  const [viewport, setViewport] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }))
  const [cardSize, setCardSize] = useState({ w: 360, h: 220 })
  const cardRef = useRef<HTMLDivElement>(null)

  const finish = useCallback(() => onClose(), [onClose])

  /** 用 getBoundingClientRect 取锚点矩形；同一锚点多处命中时取可见部分的并集 */
  const measure = useCallback(() => {
    const vw = window.innerWidth
    const vh = window.innerHeight
    setViewport((prev) => (prev.w === vw && prev.h === vh ? prev : { w: vw, h: vh }))

    const anchor = STEPS[stepRef.current].anchor
    const nodes = Array.from(document.querySelectorAll<HTMLElement>(`[data-tour="${anchor}"]`))
    const visible = nodes
      .map((node) => node.getBoundingClientRect())
      .filter((rect) =>
        rect.width > 0 && rect.height > 0 &&
        rect.right > 0 && rect.left < vw &&
        rect.bottom > 0 && rect.top < vh,
      )

    if (!visible.length) {
      setBox(null)
      return
    }

    const left = Math.max(0, Math.min(...visible.map((rect) => rect.left)))
    const top = Math.max(0, Math.min(...visible.map((rect) => rect.top)))
    const right = Math.min(vw, Math.max(...visible.map((rect) => rect.right)))
    const bottom = Math.min(vh, Math.max(...visible.map((rect) => rect.bottom)))

    if (right <= left || bottom <= top) {
      setBox(null)
      return
    }
    setBox({ left, top, width: right - left, height: bottom - top })
  }, [])

  useEffect(() => {
    measure()
    const frame = window.requestAnimationFrame(measure)
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [measure, step])

  // offsetWidth / offsetHeight 不受 framer-motion 的 scale 变换影响；内容换步时用 ResizeObserver 同步高度
  useEffect(() => {
    const el = cardRef.current
    if (!el) return
    const sync = () => {
      const w = el.offsetWidth
      const h = el.offsetHeight
      if (w > 0 && h > 0) setCardSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }))
    }
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  /** Esc 跳过 / Enter·→ 下一步 / ← 上一步；捕获阶段拦截，避免触发背包旋转等既有快捷键 */
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      event.stopImmediatePropagation()
      if (event.key === 'Escape') {
        event.preventDefault()
        finish()
      } else if (event.key === 'Enter' || event.key === 'ArrowRight') {
        event.preventDefault()
        if (stepRef.current === STEPS.length - 1) finish()
        else setStep(stepRef.current + 1)
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault()
        setStep(Math.max(0, stepRef.current - 1))
      }
    }
    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [finish])

  /** 卡片优先落在目标下方，其次右侧、上方、左侧；全程夹在视口内 */
  const cardPos: Point = useMemo(() => {
    const w = Math.min(cardSize.w, viewport.w - VIEW_PAD * 2)
    const h = cardSize.h
    const clampX = (x: number) => Math.max(VIEW_PAD, Math.min(x, viewport.w - w - VIEW_PAD))
    const clampY = (y: number) => Math.max(VIEW_PAD, Math.min(y, viewport.h - h - VIEW_PAD))

    if (!box) {
      return { left: Math.max(VIEW_PAD, (viewport.w - w) / 2), top: Math.max(VIEW_PAD, (viewport.h - h) / 2) }
    }
    const below = box.top + box.height + CARD_GAP
    if (below + h <= viewport.h - VIEW_PAD) return { left: clampX(box.left), top: below }
    const right = box.left + box.width + CARD_GAP
    if (right + w <= viewport.w - VIEW_PAD) return { left: right, top: clampY(box.top) }
    const above = box.top - h - CARD_GAP
    if (above >= VIEW_PAD) return { left: clampX(box.left), top: above }
    const leftSide = box.left - w - CARD_GAP
    if (leftSide >= VIEW_PAD) return { left: leftSide, top: clampY(box.top) }
    return { left: clampX(box.left), top: clampY(below) }
  }, [box, cardSize, viewport])

  const goNext = () => {
    if (step === STEPS.length - 1) finish()
    else setStep((current) => Math.min(STEPS.length - 1, current + 1))
  }
  const goPrev = () => setStep((current) => Math.max(0, current - 1))

  const current = STEPS[step]
  const isLast = step === STEPS.length - 1

  return (
    <div className="fixed inset-0 z-[80]" role="dialog" aria-modal="true" aria-label="战术聚光灯引导">
      {/* 半透明暗色遮罩：目标区域挖空，四周保留遮罩并挡住底层拖拽 / 点击 */}
      {box ? (
        <>
          <div className="absolute left-0 top-0" style={{ width: viewport.w, height: Math.max(0, box.top), backgroundColor: MASK_COLOR }} />
          <div
            className="absolute left-0"
            style={{ top: box.top + box.height, width: viewport.w, height: Math.max(0, viewport.h - box.top - box.height), backgroundColor: MASK_COLOR }}
          />
          <div
            className="absolute"
            style={{ top: box.top, width: Math.max(0, box.left), height: box.height, backgroundColor: MASK_COLOR }}
          />
          <div
            className="absolute"
            style={{
              left: box.left + box.width,
              top: box.top,
              width: Math.max(0, viewport.w - box.left - box.width),
              height: box.height,
              backgroundColor: MASK_COLOR,
            }}
          />
        </>
      ) : (
        <div className="absolute inset-0" style={{ backgroundColor: MASK_COLOR }} />
      )}

      {/* 挖空区四角准星 + 轻微呼吸光效 */}
      {box && (
        <motion.div
          aria-hidden
          className="pointer-events-none absolute"
          style={{
            left: box.left - SPOT_PAD,
            top: box.top - SPOT_PAD,
            width: box.width + SPOT_PAD * 2,
            height: box.height + SPOT_PAD * 2,
            border: '1px solid rgba(0, 229, 160, 0.28)',
            borderRadius: 4,
            boxShadow: '0 0 22px rgba(0, 229, 160, 0.16), inset 0 0 18px rgba(0, 229, 160, 0.06)',
          }}
          animate={{ opacity: [0.72, 1, 0.72] }}
          transition={{ duration: 0.24, repeat: Infinity, repeatType: 'reverse', ease: 'easeInOut' }}
        >
          <span className="absolute left-0 top-0 h-[14px] w-[14px] border-l-2 border-t-2 border-[#00e5a0] shadow-[-1px_-1px_6px_rgba(0,229,160,0.6)]" />
          <span className="absolute right-0 top-0 h-[14px] w-[14px] border-r-2 border-t-2 border-[#00e5a0] shadow-[1px_-1px_6px_rgba(0,229,160,0.6)]" />
          <span className="absolute bottom-0 left-0 h-[14px] w-[14px] border-b-2 border-l-2 border-[#00e5a0] shadow-[-1px_1px_6px_rgba(0,229,160,0.6)]" />
          <span className="absolute bottom-0 right-0 h-[14px] w-[14px] border-b-2 border-r-2 border-[#00e5a0] shadow-[1px_1px_6px_rgba(0,229,160,0.6)]" />
        </motion.div>
      )}

      {/* 提示卡片：位置随步骤 / 视口变化即时重算，资源缺失时自动居中降级 */}
      <div
        ref={cardRef}
        className="pointer-events-auto fixed z-[82] w-[min(360px,calc(100vw-24px))]"
        style={{ left: cardPos.left, top: cardPos.top }}
      >
        <AnimatePresence mode="wait">
          <motion.div
            key={step}
            initial={{ opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="hud-panel rounded-[3px] p-4"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-2.5">
              <div className="flex items-center gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-[#00e5a0] shadow-[0_0_8px_#00e5a0]" />
                <span className="font-telemetry text-[10px] tracking-[0.2em] text-[#00e5a0]">
                  TACTICAL BRIEF · {step + 1} / {STEPS.length}
                </span>
              </div>
              <button
                type="button"
                onClick={finish}
                className="rounded-[2px] border border-white/20 px-2 py-0.5 text-[11px] text-[#a9b4bf] transition hover:border-[#f87171] hover:text-[#f87171]"
              >
                跳过
              </button>
            </div>

            <h3 className="mt-3 text-[15px] font-black tracking-[0.06em] text-[#e6edf3]">{current.title}</h3>
            <p className="mt-2 text-[12px] leading-relaxed text-[#bfc9d2]">{current.body}</p>
            {!box && (
              <p className="font-telemetry mt-2 text-[10px] text-[#8b949e]">战术锚点未就绪 · 已切换居中模式</p>
            )}

            <div className="mt-4 flex items-center justify-between gap-2 border-t border-white/10 pt-3">
              {step > 0 ? (
                <button
                  type="button"
                  onClick={goPrev}
                  className="rounded-[2px] border border-[#334155] px-2.5 py-1 text-[11px] text-[#a9b4bf] transition hover:border-[#00e5a0] hover:text-[#00e5a0]"
                >
                  上一步
                </button>
              ) : (
                <span className="w-[52px]" aria-hidden />
              )}
              <div className="flex items-center gap-2">
                <span className="font-telemetry hidden text-[10px] text-[#64707e] sm:inline">↵/→ 下一步 · ESC 跳过</span>
                <button
                  type="button"
                  onClick={goNext}
                  className="btn-tactical-primary rounded-[2px] px-3 py-1 text-[11px] tracking-[0.08em]"
                >
                  {isLast ? '开始整备' : '下一步'}
                </button>
              </div>
            </div>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  )
}

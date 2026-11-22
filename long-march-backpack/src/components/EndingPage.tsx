import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useRef, useState } from 'react'
import type { SimStats } from '../types/game'
import { soundEngine } from '../utils/soundEngine'

interface Props {
  /** 五关评级（按关卡顺序） */
  ranks: Array<{ stageId: number; stageName: string; rank: string; passed: boolean }>
  /** 最终三项数值 */
  finalStats: SimStats
  /** 全局最终评级 */
  overallRank: string
  /** 带出的传世文物名称 */
  relics: string[]
  /** 难度名 */
  difficultyLabel: string
  onRestart: () => void
  onReview: () => void
}

const RELIC_QUOTES: Record<string, string> = {
  hook: '老班长用一枚鱼钩，把生的希望留给小战士。',
  page: '一纸油印残页，见证生死攸关的转折。',
  book: '密码本在手，电波便有了灵魂。',
  compass: '一只旧罗盘，始终指着会师的方向。',
}

const RELIC_NAMES: Record<string, string> = {
  hook: '金色的鱼钩',
  page: '遵义会议油印残页',
  book: '红军密电密码本',
  compass: '磨损的红军指南针',
}

const RANK_TEXT: Record<string, string> = {
  S: '奇兵突围',
  A: '建制完整',
  B: '艰难突围',
  C: '撤退失联',
}

const RANK_COLOR: Record<string, string> = {
  S: '#f59e0b',
  A: '#00e5a0',
  B: '#3b82f6',
  C: '#ef4444',
}

/** 逐字浮现的文字：每个字符依次淡入，可整体淡出 */
function RevealText({
  text,
  className,
  charDelay = 0.08,
  onDone,
}: {
  text: string
  className?: string
  charDelay?: number
  onDone?: () => void
}) {
  const chars = Array.from(text)
  return (
    <span className={className} aria-label={text}>
      {chars.map((ch, i) => (
        <motion.span
          key={i}
          className="inline-block"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, delay: i * charDelay, ease: 'easeOut' }}
          onAnimationComplete={i === chars.length - 1 ? onDone : undefined}
        >
          {ch === ' ' ? '\u00A0' : ch}
        </motion.span>
      ))}
    </span>
  )
}

/** 过场阶段：0 文物 1 战绩 2 评分 3 完整成绩单 */
type Phase = 0 | 1 | 2 | 3

const PHASE_HOLD: Record<Phase, number> = { 0: 2600, 1: 2400, 2: 2600, 3: 0 }

export default function EndingPage({
  ranks,
  finalStats,
  overallRank,
  relics,
  difficultyLabel,
  onRestart,
  onReview,
}: Props) {
  const passedCount = ranks.filter((r) => r.passed).length
  // 失败结局：总评为 C（撤退失联）或一关未过，采用肃穆黑白背景
  const isFailed = overallRank === 'C'
  const [phase, setPhase] = useState<Phase>(0)
  const [skipped, setSkipped] = useState(false)
  const didBeginBgm = useRef(false)

  // 进入终章：切换终章 BGM
  useEffect(() => {
    if (!didBeginBgm.current) {
      didBeginBgm.current = true
      soundEngine.unlock()
      soundEngine.playEnding()
    }
  }, [])

  const advance = () => setPhase((p) => (p < 3 ? ((p + 1) as Phase) : p))
  const skipToEnd = () => {
    setSkipped(true)
    setPhase(3)
  }

  // 每阶段停留后自动推进（无障碍兜底：减少动效偏好直接到终局）
  useEffect(() => {
    if (skipped || phase === 3) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      skipToEnd()
      return
    }
    const t = window.setTimeout(advance, PHASE_HOLD[phase])
    return () => window.clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, skipped])

  return (
    <motion.div
      className="fixed inset-0 z-[80] overflow-y-auto bg-[#070a0e] scroll-thin"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.45 }}
    >
      {/* 固定背景（保持静态，不随过场变化）：失败结局用肃穆黑白雪山，成功用雪山会师 */}
      <div className="pointer-events-none fixed inset-0 z-0">
        <img
          src={`${import.meta.env.BASE_URL}assets/${isFailed ? 'ending_fail.webp' : 'ending.webp'}`}
          alt=""
          aria-hidden
          className="h-full w-full object-cover object-center"
        />
        <div className={`absolute inset-0 ${isFailed ? 'bg-[#070a0e]/80' : 'bg-[#070a0e]/72'}`} />
        <div className="absolute inset-0 bg-gradient-to-b from-[#070a0e]/40 via-transparent to-[#070a0e]" />
      </div>

      {/* 跳过动画 */}
      {phase < 3 && !skipped && (
        <button
          type="button"
          onClick={skipToEnd}
          className="fixed right-5 top-5 z-30 rounded-[3px] border border-white/25 px-3 py-1.5 text-xs tracking-[0.2em] text-[#c9d2dc] transition hover:border-[#f87171] hover:text-[#f87171]"
        >
          跳过动画
        </button>
      )}

      {/* ===== 过场：居中逐段浮现，背景保持不变 ===== */}
      <AnimatePresence mode="wait">
        {phase < 3 && (
          <motion.div
            key={phase}
            className="relative z-10 flex min-h-screen flex-col items-center justify-center px-6 text-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.5 } }}
            transition={{ duration: 0.3 }}
          >
            {phase === 0 && (
              <RelicPhase relics={relics} onDone={advance} />
            )}
            {phase === 1 && (
              <RecordsPhase ranks={ranks} onDone={advance} />
            )}
            {phase === 2 && (
              <ScorePhase overallRank={overallRank} onDone={advance} />
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* ===== 完整成绩单（常驻终局） ===== */}
      {phase === 3 && (
        <div className="relative z-10 mx-auto max-w-4xl px-4 pb-20 pt-16 sm:px-6">
          {/* 综合评分 */}
          <motion.div
            className="hud-panel mx-auto flex max-w-md flex-col items-center px-6 py-8"
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
          >
            <p className="text-[10px] tracking-[0.35em] text-[#8b949e]">远征总评 · EXPEDITION RANK</p>
            <div className="mt-4 flex items-center gap-6">
              <motion.div
                className="font-telemetry medal-shine text-8xl font-black leading-none"
                initial={{ scale: 2.2, opacity: 0, rotate: -18 }}
                animate={{ scale: 1, opacity: 1, rotate: 0 }}
                transition={{ type: 'spring', stiffness: 130, damping: 12 }}
              >
                {overallRank}
              </motion.div>
              <div className="text-left">
                <p className="text-2xl font-black tracking-[0.12em]" style={{ color: RANK_COLOR[overallRank] }}>
                  {RANK_TEXT[overallRank] ?? '突围'}
                </p>
                <p className="mt-1 text-xs text-[#8b949e]">难度 · {difficultyLabel}</p>
              </div>
            </div>
            <p className="mt-5 w-full border-t border-white/10 pt-3 text-center text-xs text-[#c9d2dc]">
              五关通过 <b className="font-telemetry text-[#00e5a0]">{passedCount}/5</b> · 最终状态
              体力 <b className="font-telemetry text-[#e6edf3]">{finalStats.stamina}</b> ·
              体温 <b className="font-telemetry text-[#e6edf3]">{finalStats.warmth}</b> ·
              士气 <b className="font-telemetry text-[#e6edf3]">{finalStats.morale}</b>
            </p>
          </motion.div>

          {/* 五关战绩 */}
          <motion.section
            className="hud-panel mt-6 p-5 sm:p-6"
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.12 }}
          >
            <div className="mb-4 flex items-center gap-2">
              <span className="h-3 w-[3px] bg-[#00e5a0]" />
              <h2 className="text-sm font-bold tracking-[0.14em] text-[#e6edf3]">行军轨迹 · 五关战绩</h2>
            </div>
            <div className="grid grid-cols-5 gap-2 sm:gap-3">
              {ranks.map((r) => (
                <div
                  key={r.stageId}
                  className={`flex flex-col items-center rounded-[3px] border px-1 py-3 ${
                    r.passed ? 'border-[#00e5a0]/25 bg-[#0d2a22]/40' : 'border-[#ef4444]/25 bg-[#2a1416]/40'
                  }`}
                >
                  <span className="font-telemetry text-[10px] text-[#8b949e]">0{r.stageId}</span>
                  <span
                    className="font-telemetry my-1 text-2xl font-black leading-none"
                    style={{ color: r.passed ? RANK_COLOR[r.rank] : '#ef4444' }}
                  >
                    {r.passed ? r.rank : '×'}
                  </span>
                  <span className="text-center text-[9px] leading-tight text-[#8b949e] sm:text-[10px]">{r.stageName}</span>
                </div>
              ))}
            </div>
          </motion.section>

          {/* 带出的文物 */}
          {relics.length > 0 && (
            <motion.section
              className="hud-panel mt-6 p-5 sm:p-6"
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, delay: 0.2 }}
            >
              <div className="mb-4 flex items-center gap-2">
                <span className="h-3 w-[3px] bg-[#f59e0b]" />
                <h2 className="text-sm font-bold tracking-[0.14em] text-[#e6edf3]">护送陈列 · 带出的长征文物</h2>
              </div>
              <div className="space-y-3">
                {relics.map((id) => (
                  <div
                    key={id}
                    className="flex items-start gap-3 rounded-[3px] border border-[#f59e0b]/20 bg-[#2a200e]/30 px-4 py-3"
                  >
                    <span className="mt-0.5 text-[#f59e0b]">✦</span>
                    <div>
                      <p className="text-sm font-bold text-[#fde68a]">{RELIC_NAMES[id] ?? id}</p>
                      <p className="mt-1 text-xs leading-relaxed text-[#c9d2dc]">
                        {RELIC_QUOTES[id] ?? '它穿越风雪，被完整地护送到了会师的土地上。'}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </motion.section>
          )}

          {/* 结语 */}
          <motion.div
            className="mt-8 text-center"
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.3 }}
          >
            <p className="font-telemetry text-xs tracking-[0.3em] text-[#00e5a0]">END OF TRANSMISSION · 全剧终</p>
            <p className="mx-auto mt-3 max-w-xl text-sm leading-[2] text-[#8b949e]">
              翻过夹金山，只是长征的开始。此后还有草地、雪山、无数险关。
              但这一刻，队伍完整地站在了会师的旗帜下——
              <span className="text-[#e6edf3]">这已是胜利。</span>
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={onReview}
                className="rounded-[3px] border border-[#334155] px-6 py-3 text-sm font-bold tracking-[0.1em] text-[#c9d2dc] transition hover:border-[#00e5a0] hover:text-[#00e5a0]"
              >
                回顾战报
              </button>
              <button
                type="button"
                onClick={onRestart}
                className="btn-tactical-primary px-8 py-3 text-sm tracking-[0.14em]"
              >
                再次远征
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </motion.div>
  )
}

/** 阶段 0：长征文物逐字浮现 */
function RelicPhase({ relics, onDone }: { relics: string[]; onDone: () => void }) {
  const names = relics.map((id) => RELIC_NAMES[id] ?? id)
  const total = names.join('').length
  const charDelay = total > 18 ? 0.06 : 0.1
  return (
    <div className="flex flex-col items-center gap-8">
      <RevealText text="护送归来 · 长征文物" className="text-[11px] tracking-[0.35em] text-[#f59e0b]" charDelay={0.09} />
      <div className="flex flex-col items-center gap-5">
        {names.map((name, idx) => (
          <RevealText
            key={idx}
            text={name}
            className="ink-title text-2xl font-black tracking-[0.12em] text-[#fde68a] sm:text-3xl"
            charDelay={charDelay}
            onDone={idx === names.length - 1 ? onDone : undefined}
          />
        ))}
      </div>
      {names.length === 0 && (
        <p className="text-lg text-[#8b949e]">这一路，未及带出文物。</p>
      )}
    </div>
  )
}

/** 阶段 1：五关战绩逐字浮现 */
function RecordsPhase({ ranks, onDone }: { ranks: Props['ranks']; onDone: () => void }) {
  const passedCount = ranks.filter((r) => r.passed).length
  return (
    <div className="flex flex-col items-center gap-8">
      <RevealText text="五关战绩 · 行军轨迹" className="text-[11px] tracking-[0.35em] text-[#00e5a0]" charDelay={0.09} />
      <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-4">
        {ranks.map((r, idx) => (
          <motion.div
            key={r.stageId}
            className="flex flex-col items-center"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, delay: 0.4 + idx * 0.25 }}
            onAnimationComplete={idx === ranks.length - 1 ? onDone : undefined}
          >
            <span
              className="font-telemetry text-4xl font-black leading-none sm:text-5xl"
              style={{ color: r.passed ? RANK_COLOR[r.rank] : '#ef4444' }}
            >
              {r.passed ? r.rank : '×'}
            </span>
            <span className="mt-2 text-[10px] text-[#8b949e]">{r.stageName}</span>
          </motion.div>
        ))}
      </div>
      <p className="font-telemetry text-sm text-[#c9d2dc]">
        通过 <b className="text-[#00e5a0]">{passedCount}</b> / {ranks.length} 关
      </p>
    </div>
  )
}

/** 阶段 2：综合评分逐字浮现（常驻，其后淡出进入完整成绩单） */
function ScorePhase({ overallRank, onDone }: { overallRank: string; onDone: () => void }) {
  const rankText = RANK_TEXT[overallRank] ?? '突围'
  return (
    <div className="flex flex-col items-center gap-8">
      <RevealText text="远征总评" className="text-[11px] tracking-[0.4em] text-[#8b949e]" charDelay={0.1} />
      <motion.div
        className="flex flex-col items-center gap-4"
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.4, delay: 0.4 }}
      >
        <motion.span
          className="font-telemetry medal-shine text-8xl font-black leading-none sm:text-9xl"
          style={{ color: RANK_COLOR[overallRank] }}
          initial={{ scale: 2.4, opacity: 0, rotate: -16 }}
          animate={{ scale: 1, opacity: 1, rotate: 0 }}
          transition={{ type: 'spring', stiffness: 130, damping: 12, delay: 0.4 }}
          onAnimationComplete={onDone}
        >
          {overallRank}
        </motion.span>
        <RevealText
          text={rankText}
          className="text-2xl font-black tracking-[0.2em] sm:text-3xl"
          charDelay={0.12}
        />
      </motion.div>
    </div>
  )
}

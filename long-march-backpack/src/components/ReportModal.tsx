import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useRef, useState } from 'react'
import type { StageResult } from '../data/stages'
import type { RunTrace, SimStats, SimulationReport, Stage } from '../types/game'
import { soundEngine } from '../utils/soundEngine'

interface Props {
  report: SimulationReport
  stage: Stage
  stageResult: StageResult
  nextStageName?: string
  hasNext: boolean
  onNext: () => void
  onFinish: () => void
  onClose: () => void
  onRestart: () => void
  trace?: RunTrace | null
}

const STAT_META: Array<{ key: keyof SimStats; label: string; color: string }> = [
  { key: 'stamina', label: '体力', color: '#4a5d4e' },
  { key: 'warmth', label: '体温', color: '#b4683a' },
  { key: 'morale', label: '士气', color: '#8b5566' },
]

const RANK_COLOR: Record<SimulationReport['rank'], string> = {
  S: '#a9791f',
  A: '#b83b2a',
  B: '#4a5d4e',
  C: '#4b4741',
}

export default function ReportModal({
  report,
  stage,
  stageResult,
  nextStageName,
  hasNext,
  onNext,
  onFinish,
  onClose,
  onRestart,
  trace,
}: Props) {
  const [dayIndex, setDayIndex] = useState(0)
  const [charIndex, setCharIndex] = useState(0)
  const [stats, setStats] = useState<SimStats>({ ...report.start_stats })
  const [stamped, setStamped] = useState(false)
  const stampPlayed = useRef(false)

  useEffect(() => {
    if (dayIndex >= report.days.length) {
      setStats(report.final_stats)
      if (!stampPlayed.current) {
        stampPlayed.current = true
        const timer = setTimeout(() => {
          setStamped(true)
          soundEngine.play('stamp')
        }, 320)
        return () => clearTimeout(timer)
      }
      return
    }

    const text = report.days[dayIndex].event_text
    if (charIndex >= text.length) {
      const timer = setTimeout(() => {
        const cumulative = report.days.slice(0, dayIndex + 1).reduce<SimStats>(
          (acc, day) => ({
            stamina: acc.stamina + day.stat_changes.stamina,
            warmth: acc.warmth + day.stat_changes.warmth,
            morale: acc.morale + day.stat_changes.morale,
          }),
          { ...report.start_stats },
        )
        setStats({
          stamina: Math.max(0, Math.min(100, cumulative.stamina)),
          warmth: Math.max(0, Math.min(100, cumulative.warmth)),
          morale: Math.max(0, Math.min(100, cumulative.morale)),
        })
        setDayIndex((index) => index + 1)
        setCharIndex(0)
      }, 1200)
      return () => clearTimeout(timer)
    }

    const timer = setTimeout(() => setCharIndex((index) => Math.min(text.length, index + 2)), 24)
    return () => clearTimeout(timer)
  }, [dayIndex, charIndex, report])

  const skip = () => {
    setDayIndex(report.days.length)
    setCharIndex(0)
    setStats(report.final_stats)
    if (!stampPlayed.current) {
      stampPlayed.current = true
      setStamped(true)
      soundEngine.play('stamp')
    }
  }

  const visibleDays = report.days.slice(0, Math.min(dayIndex + 1, report.days.length))

  return (
    <motion.div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1b1610]/70 p-3 backdrop-blur-[2px]"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      <motion.div
        className="scroll-thin relative flex max-h-[94vh] w-full max-w-3xl flex-col overflow-hidden rounded-[4px] border border-[#334155]/60 bg-[#12171e] shadow-[0_24px_70px_rgba(0,0,0,0.5)]"
        initial={{ y: 28, scale: 0.97, opacity: 0 }}
        animate={{ y: 0, scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 220, damping: 24 }}
      >
        {/* 抬头 */}
        <div className="relative shrink-0 border-b border-[#334155]/35 bg-[#0f141b] px-6 py-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-[11px] tracking-[0.32em] text-[#f87171]">
                行 军 战 报 · 第 {stage.id} 关 {stage.name}
              </p>
              <h2 className="mt-1 text-2xl font-black tracking-[0.12em] text-[#e6edf3]">
                {report.summary_title}
              </h2>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {!stamped && (
                <button
                  type="button"
                  onClick={skip}
                  className="rounded-[3px] border border-[#334155]/40 px-2.5 py-1 text-xs text-[#8b949e] transition hover:border-[#ef4444] hover:text-[#f87171]"
                >
                  跳过演出
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="关闭战报"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[#334155]/40 text-lg leading-none text-[#8b949e] transition hover:border-[#ef4444] hover:text-[#f87171]"
              >
                ×
              </button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-4">
            {STAT_META.map(({ key, label, color }) => (
              <div key={key}>
                <div className="mb-1 flex items-baseline justify-between text-xs">
                  <span className="font-bold text-[#e6edf3]">{label}</span>
                  <span className="font-mono text-sm font-bold" style={{ color }}>
                    {stats[key]}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-[#1b232d]">
                  <div
                    className="stat-bar-fill h-full rounded-full"
                    style={{ width: `${stats[key]}%`, backgroundColor: color }}
                  />
                </div>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[10px] text-[#8b949e]">
            继承：体力 {report.start_stats.stamina} · 体温 {report.start_stats.warmth} · 士气{' '}
            {report.start_stats.morale}
          </p>
        </div>

        {/* 逐日战报 */}
        <div className="scroll-thin flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {visibleDays.map((day, index) => {
            const typing = index === dayIndex && dayIndex < report.days.length
            const text = typing ? day.event_text.slice(0, charIndex) : day.event_text
            return (
              <motion.article
                key={day.day}
                initial={{ opacity: 0, x: -12 }}
                animate={{ opacity: 1, x: 0 }}
                className="relative pl-10"
              >
                <div className="absolute left-0 top-0 flex h-8 w-8 items-center justify-center rounded-full border border-[#ef4444]/50 bg-[#c62828] text-sm font-bold text-white">
                  {day.day}
                </div>
                <p className="text-[11px] tracking-[0.16em] text-[#d4a24a]">{day.location}</p>
                <p className={`mt-2 text-[15px] leading-[1.95] text-[#e6edf3] ${typing ? 'typewriter-caret' : ''}`}>
                  {text}
                </p>
                <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
                  {day.triggered_items.slice(0, 3).map((item) => (
                    <span key={item} className="rounded-sm border border-[#00e5a0]/40 bg-[#0d2a22] px-2 py-0.5 text-[#00e5a0]">
                      + {item}
                    </span>
                  ))}
                  {day.missing_penalty_items.slice(0, 3).map((item) => (
                    <span key={item} className="rounded-sm border border-[#ef4444]/30 bg-[#2a1416] px-2 py-0.5 text-[#f87171]">
                      − {item}
                    </span>
                  ))}
                </div>
              </motion.article>
            )
          })}

          <AnimatePresence>
            {stamped && (
              <motion.div
                key="stamp"
                className="relative flex justify-end pt-2"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
              >
                <motion.div
                  initial={{ scale: 3.2, rotate: -34, opacity: 0 }}
                  animate={{ scale: 1, rotate: -13, opacity: 1 }}
                  transition={{ type: 'spring', stiffness: 170, damping: 11, mass: 1.1 }}
                  className="stamp-font flex h-28 w-28 flex-col items-center justify-center rounded-full border-[5px] border-double"
                  style={{ color: RANK_COLOR[report.rank], borderColor: RANK_COLOR[report.rank] }}
                >
                  <span className="text-[11px] tracking-[0.3em]">评定</span>
                  <span className="text-5xl font-black leading-none">{report.rank}</span>
                  <span className="text-[11px] tracking-[0.3em]">级</span>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {stamped && (
            <motion.p
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.25 }}
              className="border-t border-[#334155]/25 pt-4 text-sm leading-relaxed text-[#a9b4bf]"
            >
              <b className="text-[#e6edf3]">评级依据 · </b>
              {report.rank_reason}
            </motion.p>
          )}

          {stamped && trace && (trace.synergies.length > 0 || trace.relics.length > 0 || trace.passed !== undefined) && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.32 }}
              className="rounded-[3px] border border-[#00e5a0]/35 bg-[#0d2a22]/60 px-4 py-3"
            >
              <p className="text-xs font-bold text-[#e6edf3]">战术执行回放</p>
              {trace.synergies.length > 0 && (
                <p className="mt-1.5 text-[12px] text-[#c9d2dc]">
                  <span className="text-[#34d399]">邻接协同 · </span>{trace.synergies.join('、')}
                </p>
              )}
              {trace.relics.length > 0 && (
                <p className="mt-1 text-[12px] text-[#c9d2dc]">
                  <span className="text-[#f59e0b]">带出藏品 · </span>
                  {trace.relics.map((id) => ({ hook: '金色的鱼钩', page: '遵义会议油印残页', book: '红军密电密码本', compass: '磨损的红军指南针' }[id] ?? id)).join('、')}
                </p>
              )}
              {trace.day2 && (trace.day2.looted.length > 0 || trace.day2.discarded.length > 0) && (
                <p className="mt-1 text-[12px] text-[#8b949e]">
                  战地搜刮 {trace.day2.looted.length} 件 · 雪地弃置 {trace.day2.discarded.length} 件
                </p>
              )}
            </motion.div>
          )}

          {stamped && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.4 }}
              className={`rounded-[4px] border px-4 py-3 ${
                stageResult.passed
                  ? 'border-[#00e5a0]/50 bg-[#0d2a22]'
                  : 'border-[#ef4444]/40 bg-[#2a1416]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className={`text-sm font-bold ${stageResult.passed ? 'text-[#00e5a0]' : 'text-[#f87171]'}`}>
                    {stageResult.passed ? `第 ${stage.id} 关 · 过关` : `第 ${stage.id} 关 · 未通关`}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[#a9b4bf]">{stageResult.reason}</p>
                </div>
                {stageResult.passed && hasNext && (
                  <button
                    type="button"
                    onClick={onNext}
                    className="shrink-0 rounded-[3px] bg-[#0e6b50] px-3 py-2 text-sm font-bold text-white transition hover:bg-[#0b5540]"
                  >
                    进入下一关：{nextStageName}
                  </button>
                )}
              </div>
              {stageResult.passed && !hasNext && (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs font-bold text-[#f59e0b]">五关全部通过 · 夹金山已被踩在脚下</p>
                  <button
                    type="button"
                    onClick={onFinish}
                    className="btn-tactical-primary shrink-0 px-5 py-2 text-sm tracking-[0.12em]"
                  >
                    见证会师终章 →
                  </button>
                </div>
              )}
            </motion.div>
          )}
        </div>

        {/* 底部固定史料 */}
        <div className="shrink-0 border-t border-[#334155]/35 bg-[#0f141b] px-6 py-3">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 shrink-0 rounded-sm bg-[#0e6b50] px-1.5 py-0.5 text-[10px] text-white">史实</span>
            <p className="text-xs leading-relaxed text-[#a9b4bf]">{report.historical_fact}</p>
          </div>
          <div className="mt-3 flex items-center justify-between gap-3">
            <span className="text-[10px] text-[#8b949e]">
              推演来源：{report.source === 'ai' ? 'AI 战地导演' : '本地规则引擎（离线兜底）'}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-[3px] border border-[#334155]/45 px-3 py-1.5 text-sm text-[#a9b4bf] transition hover:border-[#475569] hover:text-[#e6edf3]"
              >
                关闭战报
              </button>
              <button
                type="button"
                onClick={onRestart}
                className="rounded-[3px] bg-[#c62828] px-3 py-1.5 text-sm font-bold text-white transition hover:bg-[#a51f1f]"
              >
                重新整备
              </button>
            </div>
          </div>
        </div>
      </motion.div>
    </motion.div>
  )
}

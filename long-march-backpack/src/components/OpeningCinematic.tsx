import { motion } from 'framer-motion'
import { useEffect, useRef, useState } from 'react'
import SnowCanvas from './SnowCanvas'
import { soundEngine } from '../utils/soundEngine'

interface Props {
  onBegin: () => void
  onSkip: () => void
}

/** 战术坐标逐字显现 */
function useTypewriter(text: string, speed = 55, delay = 0) {
  const [value, setValue] = useState('')
  useEffect(() => {
    let i = 0
    let timer: number | undefined
    const start = window.setTimeout(() => {
      timer = window.setInterval(() => {
        i += 1
        setValue(text.slice(0, i))
        if (i >= text.length) window.clearInterval(timer)
      }, speed)
    }, delay)
    return () => {
      window.clearTimeout(start)
      window.clearInterval(timer)
    }
  }, [text, speed, delay])
  return value
}

const COORDINATES = '1935.06 · 四川宝兴 · 夹金山南麓 · 海拔 4114M'
const TAGLINES = ['前方，是长征路上的第一座大雪山。', '轻装，才能翻过去。']

export default function OpeningCinematic({ onBegin, onSkip }: Props) {
  const coordText = useTypewriter(COORDINATES, 55, 300)
  const [step, setStep] = useState(0) // 0 坐标 1 引语 2 标题 3 按钮
  const beginRef = useRef(onBegin)
  beginRef.current = onBegin
  const skipRef = useRef(onSkip)
  skipRef.current = onSkip

  // 阶段推进（总时长约 4~5s），使用短 interval，避免过长 framer delay 卡死
  useEffect(() => {
    const timers: number[] = []
    timers.push(window.setTimeout(() => setStep(1), 1300))
    timers.push(window.setTimeout(() => setStep(2), 2600))
    timers.push(window.setTimeout(() => setStep(3), 3600))
    return () => timers.forEach((t) => window.clearTimeout(t))
  }, [])

  // 兜底：最迟 6.5s 确保按钮 / 内容强制可见
  useEffect(() => {
    const t = window.setTimeout(() => setStep(3), 6500)
    return () => window.clearTimeout(t)
  }, [])

  const begin = () => {
    soundEngine.unlock()
    beginRef.current()
  }
  const skip = () => {
    soundEngine.unlock()
    skipRef.current()
  }

  return (
    <motion.div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-[#070a0e]"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      <SnowCanvas />
      {/* 史诗雪山主视觉：缓慢推近（Ken Burns），让开场首屏有电影感 */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <motion.div
          className="absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: `url(${import.meta.env.BASE_URL}assets/opening.webp)` }}
          initial={{ scale: 1, opacity: 0 }}
          animate={{ scale: 1.12, opacity: 1 }}
          transition={{ scale: { duration: 22, ease: 'linear' }, opacity: { duration: 1.8 } }}
        />
      </div>
      {/* 暗色遮罩：轻度压暗让雪山主体透出，仅上下边缘略加重以托住坐标与按钮 */}
      <div className="pointer-events-none absolute inset-0 bg-[#070a0e]/20" />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#070a0e]/45 via-transparent to-[#070a0e]/55" />
      {/* 战术网格与暗色渐变底 */}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,rgba(30,58,95,0.32),transparent_60%)]" />
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.02)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.02)_1px,transparent_1px)] bg-[size:36px_36px]" />

      {/* 四角战术准星 */}
      <div className="pointer-events-none absolute left-6 top-6 h-8 w-8 border-l-2 border-t-2 border-[#00e5a0]/60" />
      <div className="pointer-events-none absolute right-6 top-6 h-8 w-8 border-r-2 border-t-2 border-[#00e5a0]/60" />
      <div className="pointer-events-none absolute bottom-6 left-6 h-8 w-8 border-b-2 border-l-2 border-[#00e5a0]/60" />
      <div className="pointer-events-none absolute bottom-6 right-6 h-8 w-8 border-b-2 border-r-2 border-[#00e5a0]/60" />

      {/* 跳过 */}
      <button
        type="button"
        onClick={skip}
        className="absolute right-5 top-5 z-20 rounded-[3px] border border-white/25 px-3 py-1.5 text-xs tracking-[0.2em] text-[#c9d2dc] transition hover:border-[#f87171] hover:text-[#f87171]"
      >
        跳过
      </button>

      <div className="relative z-10 flex max-w-2xl flex-col items-center px-6 text-center">
        {/* 1. 战术坐标逐字显现 */}
        <motion.p
          className="font-telemetry text-[11px] tracking-[0.28em] text-[#d9b98a] sm:text-xs"
          initial={{ opacity: 0 }}
          animate={{ opacity: step >= 0 ? 1 : 0 }}
          transition={{ duration: 0.4 }}
        >
          {coordText}
          <span className="typewriter-caret" />
        </motion.p>

        {/* 2. 引语淡入（纯 CSS 动画驱动，不依赖 JS 定时器，低帧率也稳） */}
        <p className="intro-reveal-1 mt-8 text-sm leading-relaxed text-[#c9d2dc] sm:text-base">
          {TAGLINES[0]}
          <br className="hidden sm:block" />
          {TAGLINES[1]}
        </p>

        {/* 3. 主标题 + 准星红线扫光 */}
        <div className="intro-reveal-2 relative mt-10">
          <h1 className="ink-title text-4xl font-black tracking-[0.1em] text-[#f4f6f8] drop-shadow-[0_4px_20px_rgba(0,0,0,0.9)] sm:text-6xl">
            轻装突围
          </h1>
          <h1 className="ink-title mt-1 text-2xl font-black tracking-[0.24em] text-[#e9b8a4] sm:text-4xl">
            翻越夹金山
          </h1>
          <span className="title-sweep absolute inset-0" />
        </div>

        {/* 4. 主按钮：开始整备（兼音频解锁） */}
        <div className="intro-reveal-3 mt-14">
          <button
            type="button"
            onClick={begin}
            className="ribbon-cut bg-[#c62828] px-10 py-4 text-lg font-black tracking-[0.2em] text-[#fff6e8] shadow-[0_8px_24px_rgba(139,43,28,0.4)] transition hover:bg-[#a51f1f] active:translate-y-0.5"
          >
            开始整备
          </button>
        </div>
      </div>
    </motion.div>
  )
}

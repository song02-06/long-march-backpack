type SoundName = 'pick' | 'rotate' | 'place' | 'conflict' | 'stamp' | 'scan' | 'reveal' | 'discard'

const STORAGE_MUSIC_ON = 'longmarch-music-on'
const STORAGE_MUSIC_VOLUME = 'longmarch-music-volume'

/**
 * 背景轻音乐双模式引擎：
 * 1. 优先加载本地 MP3（public/assets/audio/bgm-march.mp3 / bgm-ending.mp3），淡入、无缝循环、淡出。
 * 2. 加载失败 / 文件缺失（onerror）时，自动降级为 Web Audio 合成的中国五声调式（宫商角徵羽）舒缓垫音，
 *    柔和电钢琴 / 弦乐质感，低音量不刺耳——绝不使用风雪白噪音。
 * 短促交互音效（点击 / 拖拽 / 落位 / 协同 / 盖章等）保持不变，统一走 Web Audio 合成。
 */
class SoundEngine {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private sfxGain: GainNode | null = null
  private muted = false

  // —— 背景音乐状态 ——
  private musicOn = true
  private musicVolume = 0.5
  private musicGain: GainNode | null = null
  private musicElement: HTMLAudioElement | null = null
  private usingFallback = false
  private activeTrack: 'march' | 'ending' = 'march'
  /** 自动播放被拦截时挂起的一次性手势重试（避免误降级成合成音） */
  private gestureCleanup: (() => void) | null = null

  // —— Web Audio 五声调式兜底 ——
  private fallbackStarted = false
  private fallbackTimer: number | null = null

  private ensure(): AudioContext | null {
    if (typeof window === 'undefined') return null
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ??
        (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Ctor) return null
      this.ctx = new Ctor()
      this.master = this.ctx.createGain()
      this.master.gain.value = this.muted ? 0 : 1
      this.master.connect(this.ctx.destination)

      this.sfxGain = this.ctx.createGain()
      this.sfxGain.gain.value = 0.85
      this.sfxGain.connect(this.master)

      this.musicGain = this.ctx.createGain()
      this.musicGain.gain.value = this.musicOn && !this.muted ? this.musicVolume : 0
      this.musicGain.connect(this.master)
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume()
    return this.ctx
  }

  /** 浏览器音频解锁手势：创建 / 恢复 AudioContext，并启动当前背景音乐 */
  unlock() {
    const ctx = this.ensure()
    if (!ctx) return
    this.startMusic()
  }

  // ---------- 短促交互音效 ----------
  private tone(ctx: AudioContext, freq: number, duration: number, gain: number, type: OscillatorType, delay = 0) {
    const osc = ctx.createOscillator()
    const envelope = ctx.createGain()
    const start = ctx.currentTime + delay
    osc.type = type
    osc.frequency.setValueAtTime(freq, start)
    envelope.gain.setValueAtTime(0.0001, start)
    envelope.gain.exponentialRampToValueAtTime(Math.max(gain, 0.0002), start + 0.012)
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration)
    osc.connect(envelope)
    envelope.connect(this.sfxGain!)
    osc.start(start)
    osc.stop(start + duration + 0.02)
  }

  private noise(ctx: AudioContext, duration: number, gain: number, cutoff: number) {
    const length = Math.floor(ctx.sampleRate * duration)
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1

    const source = ctx.createBufferSource()
    source.buffer = buffer
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = cutoff
    const envelope = ctx.createGain()
    envelope.gain.setValueAtTime(gain, ctx.currentTime)
    envelope.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration)
    source.connect(filter)
    filter.connect(envelope)
    envelope.connect(this.sfxGain!)
    source.start()
  }

  play(name: SoundName) {
    const ctx = this.ensure()
    if (!ctx || this.muted) return
    switch (name) {
      case 'pick':
        this.tone(ctx, 520, 0.12, 0.06, 'triangle')
        break
      case 'rotate':
        this.tone(ctx, 380, 0.08, 0.045, 'square')
        this.tone(ctx, 560, 0.09, 0.03, 'triangle', 0.05)
        break
      case 'place':
        this.noise(ctx, 0.18, 0.12, 900)
        this.tone(ctx, 130, 0.22, 0.1, 'sine')
        break
      case 'conflict':
        this.tone(ctx, 150, 0.2, 0.075, 'sawtooth')
        break
      case 'stamp':
        this.noise(ctx, 0.3, 0.24, 420)
        this.tone(ctx, 82, 0.42, 0.16, 'sine')
        this.tone(ctx, 58, 0.5, 0.1, 'triangle', 0.02)
        break
      case 'scan':
        this.tone(ctx, 880, 0.08, 0.05, 'sine')
        this.tone(ctx, 1320, 0.06, 0.025, 'triangle', 0.03)
        break
      case 'reveal':
        this.tone(ctx, 60, 0.22, 0.16, 'sine')
        this.tone(ctx, 48, 0.26, 0.13, 'sine', 0.26)
        this.tone(ctx, 96, 0.5, 0.06, 'sawtooth')
        this.noise(ctx, 0.4, 0.08, 260)
        break
      case 'discard':
        this.noise(ctx, 0.22, 0.09, 1100)
        this.tone(ctx, 200, 0.14, 0.04, 'triangle')
        break
    }
  }

  // ---------- 背景音乐 ----------
  /** 主 BGM：常规行军 / 整备轻音乐 */
  playMarch() {
    this.activeTrack = 'march'
    this.switchTrack('march')
  }

  /** 终章 BGM：会师轻音乐，文件缺失时继续主 BGM */
  playEnding() {
    this.activeTrack = 'ending'
    this.switchTrack('ending')
  }

  /**
   * 统一切歌：无论当前是否处于合成音降级状态，都重新尝试播放目标 mp3。
   * 这样走到终章时一定能切到 ending 曲，而不会卡在之前的兜底垫音上。
   */
  private switchTrack(kind: 'march' | 'ending') {
    const ctx = this.ensure()
    if (!ctx) return
    // 若此前降级过，先停掉合成音循环并复位标记，给 mp3 一次新的机会
    if (this.usingFallback) this.stopFallback()
    this.loadTrack(kind)
  }

  private trackUrl(kind: 'march' | 'ending'): string {
    const file = kind === 'march' ? 'bgm-march.mp3' : 'bgm-ending.mp3'
    return `${import.meta.env.BASE_URL}assets/audio/${file}`
  }

  /** 切换曲目：淡出当前源 → 尝试加载新曲，失败则降级 / 回到主 BGM */
  private loadTrack(kind: 'march' | 'ending') {
    const ctx = this.ensure()
    if (!ctx) return
    this.clearGestureRetry()
    this.stopLocalSource(true)

    const audio = new Audio()
    audio.src = this.trackUrl(kind)
    audio.loop = true
    audio.preload = 'auto'
    audio.volume = 0

    const fallback = () => {
      if (this.musicElement === audio) this.musicElement = null
      // 终章曲缺失 → 回退主 BGM；主 BGM 缺失 → Web Audio 兜底
      if (kind === 'ending') {
        this.loadTrack('march')
      } else {
        this.startFallback()
      }
    }

    audio.onerror = fallback
    audio.oncanplaythrough = () => {
      if (this.musicElement !== audio) return
      // 用户手势 / 已启用状态下才真正出声
      if (this.musicOn && !this.muted) {
        audio.volume = this.musicVolume
        void audio.play().catch(() => this.waitForGestureToPlay(audio))
      }
    }

    this.musicElement = audio
    audio.load()
  }

  /**
   * 自动播放被浏览器拦截时（如 ?ending=1 直接打开、无点击手势），
   * 不降级成合成音，而是等用户首次点击 / 触摸 / 按键后重试播放这首真正的 mp3。
   */
  private waitForGestureToPlay(audio: HTMLAudioElement) {
    // 清理上一次挂起的手势监听，避免多次叠加
    this.clearGestureRetry()
    const events = ['pointerdown', 'click', 'touchstart', 'keydown'] as const
    const tryPlay = () => {
      this.clearGestureRetry()
      // 仅当这首音频仍是当前曲目时才有意义
      if (this.musicElement !== audio) return
      void audio.play().catch(() => this.startFallback())
    }
    events.forEach((evt) => window.addEventListener(evt, tryPlay, { once: true, passive: true }))
    this.gestureCleanup = () => {
      events.forEach((evt) => window.removeEventListener(evt, tryPlay))
    }
  }

  private clearGestureRetry() {
    if (this.gestureCleanup) {
      this.gestureCleanup()
      this.gestureCleanup = null
    }
  }

  private stopLocalSource(fade: boolean) {
    const el = this.musicElement
    if (!el) return
    this.musicElement = null
    if (!fade) {
      el.pause()
      el.src = ''
      return
    }
    // 淡出后停止
    const startVolume = el.volume
    const steps = 12
    let step = 0
    const timer = window.setInterval(() => {
      step += 1
      el.volume = Math.max(0, startVolume * (1 - step / steps))
      if (step >= steps) {
        window.clearInterval(timer)
        el.pause()
        el.src = ''
      }
    }, 30)
  }

  // ---------- Web Audio 五声调式兜底 ----------
  private startFallback() {
    const ctx = this.ensure()
    if (!ctx || !this.musicGain || this.fallbackStarted) return
    this.fallbackStarted = true
    this.usingFallback = true

    // 宫商角徵羽（C 宫五声）：C4 D4 E4 G4 A4，循环琶音 + 低音垫底
    const pentatonic = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25]
    const bass = [130.81, 146.83, 164.81, 196.0, 220.0]

    const scheduleLoop = () => {
      if (!this.ctx || !this.musicGain || !this.fallbackStarted) return
      const now = this.ctx.currentTime
      // 每 2.4s 一组：低音长音 + 三个柔和琶音，慢起音模拟电钢琴
      const bassFreq = bass[Math.floor(Math.random() * bass.length)]
      this.fallbackPad(now, bassFreq, 2.4, 0.05)
      for (let i = 0; i < 3; i += 1) {
        const note = pentatonic[Math.floor(Math.random() * pentatonic.length)]
        this.fallbackPad(now + 0.3 + i * 0.7, note, 1.6, 0.04)
      }
    }

    scheduleLoop()
    this.fallbackTimer = window.setInterval(scheduleLoop, 2400)
  }

  /** 停止合成音兜底：清除循环定时器、复位状态，为播放真正的 mp3 让路 */
  private stopFallback() {
    if (this.fallbackTimer !== null) {
      window.clearInterval(this.fallbackTimer)
      this.fallbackTimer = null
    }
    this.fallbackStarted = false
    this.usingFallback = false
  }

  private fallbackPad(start: number, freq: number, duration: number, gain: number) {
    const ctx = this.ctx
    if (!ctx || !this.musicGain) return
    const osc = ctx.createOscillator()
    osc.type = 'sine'
    osc.frequency.value = freq
    // 叠一个八度上的柔和泛音，模拟弦乐垫音
    const osc2 = ctx.createOscillator()
    osc2.type = 'triangle'
    osc2.frequency.value = freq * 2
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, start)
    g.gain.exponentialRampToValueAtTime(Math.max(gain, 0.0002), start + 0.8)
    g.gain.exponentialRampToValueAtTime(0.0001, start + duration)
    const g2 = ctx.createGain()
    g2.gain.setValueAtTime(0.0001, start)
    g2.gain.exponentialRampToValueAtTime(Math.max(gain * 0.4, 0.0001), start + 1.0)
    g2.gain.exponentialRampToValueAtTime(0.0001, start + duration)
    osc.connect(g)
    osc2.connect(g2)
    g.connect(this.musicGain)
    g2.connect(this.musicGain)
    osc.start(start)
    osc.stop(start + duration + 0.05)
    osc2.start(start)
    osc2.stop(start + duration + 0.05)
  }

  // ---------- 对外控制 ----------
  startMusic() {
    const ctx = this.ensure()
    if (!ctx) return
    if (this.usingFallback) {
      if (!this.fallbackStarted) this.startFallback()
    } else if (!this.musicElement) {
      this.loadTrack(this.activeTrack)
    }
    this.applyMusicGain()
  }

  private applyMusicGain() {
    const ctx = this.ctx
    if (!ctx || !this.musicGain) return
    const target = this.musicOn && !this.muted ? this.musicVolume : 0
    this.musicGain.gain.setTargetAtTime(target, ctx.currentTime, 0.8)
    // 本地 <audio> 元素音量同步
    if (this.musicElement) {
      this.musicElement.volume = target
      if (target > 0 && this.musicElement.paused && this.musicElement.readyState >= 2) {
        void this.musicElement.play().catch(() => this.startFallback())
      }
    }
  }

  setMuted(muted: boolean) {
    this.muted = muted
    const ctx = this.ensure()
    if (!ctx || !this.master) return
    this.master.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.08)
    this.applyMusicGain()
  }

  setMusicOn(on: boolean) {
    this.musicOn = on
    this.applyMusicGain()
    try {
      localStorage.setItem(STORAGE_MUSIC_ON, on ? '1' : '0')
    } catch {
      /* 隐私模式下忽略 */
    }
  }

  setMusicVolume(volume: number) {
    this.musicVolume = Math.max(0, Math.min(1, volume))
    this.applyMusicGain()
    try {
      localStorage.setItem(STORAGE_MUSIC_VOLUME, String(this.musicVolume))
    } catch {
      /* 隐私模式下忽略 */
    }
  }

  getMusicOn(): boolean {
    return this.musicOn
  }

  getMusicVolume(): number {
    return this.musicVolume
  }

  /** 初始化：从 localStorage 读取音乐开关与音量 */
  initFromStorage() {
    try {
      const on = localStorage.getItem(STORAGE_MUSIC_ON)
      if (on !== null) this.musicOn = on === '1'
      const vol = Number(localStorage.getItem(STORAGE_MUSIC_VOLUME))
      if (Number.isFinite(vol)) this.musicVolume = Math.max(0, Math.min(1, vol))
    } catch {
      /* 隐私模式下忽略 */
    }
    this.applyMusicGain()
  }
}

export const soundEngine = new SoundEngine()

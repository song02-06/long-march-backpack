import { useEffect, useRef } from 'react'

interface Flake {
  x: number
  y: number
  r: number
  speed: number
  drift: number
  phase: number
  alpha: number
}

/** 夹金山风雪粒子背景层 */
export default function SnowCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let width = 0
    let height = 0
    let flakes: Flake[] = []
    let frame = 0

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      width = window.innerWidth
      height = window.innerHeight
      canvas.width = Math.floor(width * dpr)
      canvas.height = Math.floor(height * dpr)
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const count = Math.min(150, Math.floor((width * height) / 11000))
      flakes = Array.from({ length: count }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        r: 0.8 + Math.random() * 2.1,
        speed: 0.35 + Math.random() * 0.9,
        drift: 0.2 + Math.random() * 0.7,
        phase: Math.random() * Math.PI * 2,
        alpha: 0.18 + Math.random() * 0.45,
      }))
    }

    const draw = (time: number) => {
      ctx.clearRect(0, 0, width, height)
      for (const flake of flakes) {
        flake.y += flake.speed
        flake.x += Math.sin(time / 1600 + flake.phase) * flake.drift * 0.5
        if (flake.y > height + 4) {
          flake.y = -4
          flake.x = Math.random() * width
        }
        if (flake.x > width + 4) flake.x = -4
        if (flake.x < -4) flake.x = width + 4
        ctx.beginPath()
        ctx.arc(flake.x, flake.y, flake.r, 0, Math.PI * 2)
        ctx.fillStyle = `rgba(255,255,255,${flake.alpha})`
        ctx.shadowColor = 'rgba(120,130,140,0.35)'
        ctx.shadowBlur = 3
        ctx.fill()
      }
      frame = requestAnimationFrame(draw)
    }

    resize()
    frame = requestAnimationFrame(draw)
    window.addEventListener('resize', resize)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', resize)
    }
  }, [])

  return <canvas ref={canvasRef} className="pointer-events-none fixed inset-0 z-10" aria-hidden />
}

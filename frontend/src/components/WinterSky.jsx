import React, { useEffect, useRef } from 'react'
import mountainsUrl from '../assets/mountains.svg'
import { fx, useFx } from '../lib/atmosphere.js'

// Page backdrop: icy sky, layered snowy mountains in mist along the bottom, and a canvas snowfall.
// Purely decorative: fixed behind the content, hidden from screen readers, never takes clicks.
// The snow runs in its own requestAnimationFrame loop outside React, so frames cause no re-renders.

// Flake sprites, drawn once. A white body over a faint cool shadow just below it: on the pale sky
// pure white would vanish and a darker rim reads as a ring, while a soft shadow underneath reads as
// a lit flake. Each flake is two or three overlapping lobes, so no two variants are perfect circles.
// `blur` widens every falloff for the nearer, out-of-focus flakes.
function makeSprite(blur, rnd) {
  const size = 64
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')
  const r = size / 2
  const blob = (x, y, rad, inner, outer) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, rad)
    gr.addColorStop(0, inner)
    gr.addColorStop(Math.max(0.05, 0.45 - blur * 0.35), inner)
    gr.addColorStop(1, outer)
    g.fillStyle = gr
    g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill()
  }
  blob(r, r + r * 0.12, r * (0.6 + blur * 0.25), `rgba(60,90,140,${0.5 - blur * 0.2})`, 'rgba(64,94,142,0)')
  const lobes = 2 + Math.floor(rnd() * 2)
  for (let i = 0; i < lobes; i++) {
    const a = rnd() * Math.PI * 2, off = r * (0.04 + rnd() * 0.1)
    blob(r + Math.cos(a) * off, r + Math.sin(a) * off, r * (0.42 + blur * 0.32) * (0.8 + rnd() * 0.25),
      'rgba(255,255,255,0.95)', 'rgba(255,255,255,0)')
  }
  return c
}

function Snowfall() {
  const ref = useRef(null)

  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas.getContext('2d')
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    // three variants per depth tier (sharp distant, medium, blurred foreground)
    const sprites = [0, 0.45, 1.1].map((b) => [0, 1, 2].map(() => makeSprite(b, Math.random)))
    let w = 0, h = 0, raf = 0, last = 0, wind = 0
    const flakes = []
    // Intensity follows the selected trip's forecast snowfall (lib/atmosphere.js); the tier follows the
    // device and user rules. Read from the store without re-rendering React.
    let snow = fx.get().conditions.snow, tier = fx.get().tier
    const cap = () => (w < 760 ? 95 : 280) * (tier === 'low' ? 0.35 : 1)

    const rand = (a, b) => a + Math.random() * (b - a)
    const spawn = (p, anywhere) => {
      // Three tiers: many small, some medium, a few large blurred ones that read as close to the viewer.
      const roll = Math.random()
      const tier = roll < 0.66 ? 0 : roll < 0.93 ? 1 : 2
      p.r = tier === 0 ? rand(1, 1.8) : tier === 1 ? rand(1.9, 3) : rand(3.4, 5.2)
      p.x = Math.random() * w
      p.y = anywhere ? Math.random() * h : -p.r * 4 - Math.random() * h * 0.25 // staggered entry, no rows
      p.r *= 0.85 + snow * 0.4
      p.vy = (16 + p.r * 11) * rand(0.7, 1.3) * (0.5 + snow * 0.8) // px per second: nearer falls faster; heavier snow falls faster
      p.amp = rand(5, 16) * (tier === 2 ? 1.6 : 1) // horizontal sway, px per second
      p.freq = rand(0.12, 0.4)
      p.phase = Math.random() * Math.PI * 2
      p.depth = tier === 0 ? 0.5 : tier === 1 ? 0.8 : 1.2 // how strongly the shared wind moves it
      p.alpha = (tier === 0 ? 1 : tier === 1 ? 0.85 : 0.6) * rand(0.8, 1)
      p.sprite = sprites[tier][Math.floor(Math.random() * 3)]
      return p
    }

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      w = canvas.clientWidth || window.innerWidth // clientWidth excludes the scrollbar
      h = canvas.clientHeight || window.innerHeight
      const cw = Math.round(w * dpr), ch = Math.round(h * dpr)
      if (cw === canvas.width && ch === canvas.height) return // e.g. phone address bar, no real change
      canvas.width = cw
      canvas.height = ch
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      // About one flake per 4.5k px², capped so phones stay light.
      setCount()
      for (const p of flakes) if (p.x > w) p.x = Math.random() * w
    }
    const setCount = () => {
      const want = Math.round(Math.min(cap(), (w * h) / 4500) * Math.max(0.1, snow))
      while (flakes.length < want) flakes.push(spawn({}, true))
      flakes.length = want
    }

    const frame = (now) => {
      // Clamp the step so a backgrounded tab does not make every flake jump when it returns.
      const dt = Math.min((now - last) / 1000, 0.05)
      last = now
      const t = now / 1000
      // Shared breeze from two slow, unrelated sines: gusts come and go without a visible repeat.
      wind = 6 + Math.sin(t * 0.07) * 7 + Math.sin(t * 0.023 + 1.3) * 5
      ctx.clearRect(0, 0, w, h)
      for (const p of flakes) {
        p.y += p.vy * dt
        p.x += (Math.sin(t * p.freq * Math.PI * 2 + p.phase) * p.amp + wind * p.depth) * dt
        if (p.y - p.r * 4 > h) spawn(p, false)
        else if (p.x > w + 20) p.x = -20
        else if (p.x < -20) p.x = w + 20
        const d = p.r * 5
        ctx.globalAlpha = p.alpha
        ctx.drawImage(p.sprite, p.x - d / 2, p.y - d / 2, d, d)
      }
      raf = requestAnimationFrame(frame)
    }

    const start = () => {
      cancelAnimationFrame(raf)
      ctx.clearRect(0, 0, w, h)
      // off: toggle, reduced motion or SOS; paused: tab hidden. Either way no frames are drawn.
      if (motion.matches || tier === 'off' || tier === 'paused') return
      last = performance.now()
      raf = requestAnimationFrame(frame)
    }

    resize()
    start()
    window.addEventListener('resize', resize)
    motion.addEventListener('change', start)
    const unsub = fx.subscribe(() => {
      const s2 = fx.get()
      if (s2.conditions.snow === snow && s2.tier === tier) return
      const was = tier
      snow = s2.conditions.snow; tier = s2.tier
      setCount()
      if (was !== tier) start()
    })
    return () => {
      unsub()
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
      motion.removeEventListener('change', start)
    }
  }, [])

  return <canvas ref={ref} className="ws-snow" />
}

export default function WinterSky() {
  const { conditions: c, tier } = useFx()
  const on = tier !== 'off'
  return (
    <div className={`winter-sky ${on && c.frost ? 'fx-frost' : ''}`} aria-hidden="true">
      {/* Mountains: a static, seeded SVG (src/assets/mountains.svg). Three ridges, far ones lighter and blurred. */}
      <img className="ws-mountains" src={mountainsUrl} alt="" decoding="async" />
      {/* Fog haze sits in the backdrop, under every panel, so it never covers data. Opacity from the hour's fog. */}
      <div className="ws-fog" style={{ opacity: on ? c.haze * 0.85 : 0 }} />
      <div className="ws-frost-edge" />
      <Snowfall />
    </div>
  )
}

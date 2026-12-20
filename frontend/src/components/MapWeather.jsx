import React, { useEffect, useRef } from 'react'
import { useFx } from '../lib/atmosphere.js'
import { useT } from '../i18n.js'

// Weather drawn over the map itself, from the selected hour's own data (lib/atmosphere.js):
//   snow  -> flakes, from a few drifting ones (normal winter) to a dense, wind-driven fall (heavy snow)
//   haze  -> fog banks drifting across the map
//   frost -> a frosted vignette at the map's edges when the road or air is at or below 0 °C
//   ice   -> a cold glare sweeping across the map when ice is likely on the route
// It sits above the map but ignores the pointer, and switches off with the Effects toggle, reduced motion and SOS.
export function moodOf(c) {
  if (c.ice) return 'ice'
  if (c.snow >= 0.45) return 'snow'
  if (c.haze >= 0.45) return 'fog'
  if (c.frost) return 'frost'
  return 'calm'
}

function Flakes({ snow, wind }) {
  const ref = useRef(null)
  const cfg = useRef({ snow, wind })
  cfg.current = { snow, wind }
  useEffect(() => {
    const cv = ref.current
    const ctx = cv.getContext('2d')
    let w = 0, h = 0, raf = 0, last = 0
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const fit = () => { w = cv.clientWidth; h = cv.clientHeight; cv.width = w * dpr; cv.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0) }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(cv)
    const P = []
    const make = (top) => {
      const near = Math.random()
      return { x: Math.random() * w, y: top ? -10 : Math.random() * h, r: 0.8 + near * 2.6, v: 30 + near * 70, a: 0.45 + near * 0.5, ph: Math.random() * 6.28 }
    }
    const tick = (ts) => {
      const dt = Math.min(0.05, (ts - (last || ts)) / 1000); last = ts
      const { snow: s, wind: wd } = cfg.current
      const want = Math.round((w * h) / 9000 * (0.15 + s * 1.6))
      while (P.length < want) P.push(make(P.length > 0))
      if (P.length > want) P.length = want
      ctx.clearRect(0, 0, w, h)
      ctx.fillStyle = '#fff'
      const drift = wd * (20 + s * 120)
      for (const p of P) {
        p.y += p.v * (0.6 + s) * dt
        p.ph += dt
        p.x += (drift * (p.r / 3) + Math.sin(p.ph) * 8) * dt
        if (p.y > h + 6) Object.assign(p, make(true))
        if (p.x > w + 6) p.x = -6; else if (p.x < -6) p.x = w + 6
        ctx.globalAlpha = p.a
        if (s > 0.6 && p.r > 2.2) {          // heavy snow: near flakes streak with the wind
          ctx.strokeStyle = '#fff'; ctx.lineWidth = p.r * 0.8; ctx.lineCap = 'round'
          ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - drift * 0.05, p.y - p.v * 0.06); ctx.stroke()
        } else { ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill() }
      }
      raf = document.hidden ? 0 : requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    const vis = () => { if (!document.hidden && !raf) { last = 0; raf = requestAnimationFrame(tick) } }
    document.addEventListener('visibilitychange', vis)
    return () => { cancelAnimationFrame(raf); ro.disconnect(); document.removeEventListener('visibilitychange', vis) }
  }, [])
  return <canvas ref={ref} className="mw-flakes" />
}

export default function MapWeather({ wind = 0.4 }) {
  const { conditions: c, tier } = useFx()
  const { t } = useT()
  if (tier === 'off') return null
  const mood = moodOf(c)
  const snow = tier === 'low' ? c.snow * 0.4 : c.snow
  return (
    <div className={`map-weather mood-${mood}`} aria-hidden="true">
      {c.haze > 0.05 && <div className="mw-fog" style={{ opacity: Math.min(0.9, c.haze) }}><i /><i /><i /></div>}
      {c.frost && <div className="mw-frost" />}
      {c.ice && <div className="mw-glare" />}
      {tier !== 'paused' && <Flakes snow={snow} wind={wind} />}
      <span className="mw-chip">{t(`mood_${mood}`)}</span>
    </div>
  )
}

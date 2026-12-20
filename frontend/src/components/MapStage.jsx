import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api.js'
import { fmtTime } from '../lib/time.js'
import { COLOR } from '../lib/colors.js'
import { nearestHour } from '../lib/plan.js'
import * as I from './icons.jsx'
import './map.css'
import { hasWebGL } from '../lib/webgl.js'
import MapWeather from './MapWeather.jsx'
import { PRESENT, hashParams, hourIndex } from '../lib/demo.js'

// The map area of the plan screen: the 3D winter map (or the 2D map without WebGL), the zone legend,
// the journey playback and the side-by-side comparison of two departures.
const WinterMap = lazy(() => import('./WinterMap.jsx'))
const RouteMap = lazy(() => import('./RouteMap.jsx'))

const PLAY_SECONDS = 20          // the whole trip plays in about 20 seconds

// If the 3D map throws (driver bug, lost WebGL context, bad tile), show the flat map instead of a blank card.
class Fallback extends React.Component {
  constructor(p) { super(p); this.state = { failed: false } }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(e) { console.warn('3D map failed, showing 2D', e) }
  render() { return this.state.failed ? this.props.fallback : this.props.children }
}

// Fetch the stretch-by-stretch timeline for one departure (cached per departure).
function usePlayback(tripId, q, depart, leg = 'out') {
  const [data, setData] = useState(null)
  const cache = useRef({})
  useEffect(() => {
    if (!depart) return
    const key = `${depart}|${leg}|${q}`
    if (cache.current[key]) { setData(cache.current[key]); return }
    let live = true
    const sep = q ? '&' : '?'
    api(`/trips/${tripId}/playback${q}${sep}depart=${encodeURIComponent(depart)}${leg === 'return' ? '&leg=return' : ''}`)
      .then((d) => { cache.current[key] = d; if (live) setData(d) })
      .catch(() => live && setData(null))
    return () => { live = false }
  }, [tripId, q, depart, leg])
  return data
}

function Legend({ t, type }) {
  // Only the zones this kind of trip can produce: fog band on fog trips, the ice set on mountain roads,
  // the closure marker on snow trips.
  const danger = ['danger', <I.Alert size={13} />, <i className="sw" style={{ background: COLOR.avoid, height: 8 }} />]
  const fog = ['fog', <I.Fog size={13} />, <i className="sw fogband" />]
  const ice = [['slow', <I.Clock size={13} />, <i className="sw dash" style={{ '--c': '#b45309' }} />],
    ['skid', <I.Ice size={13} />, <i className="sw dot" style={{ '--c': '#7dd3fc' }} />],
    ['deep_corner', null, <i className="sw chev" />],
    ['coldest', null, <i className="sw coldpin">-4°</i>],
    ['ice_ramp', null, <i className="sw iceramp" />]]
  const closure = ['closure', <I.Snow size={13} />, <i className="sw" style={{ background: '#e2e8f0', height: 8, boxShadow: 'inset 0 0 0 2px #1d4ed8' }} />]
  const items = type === 'mountain_drive' ? [danger, ...ice] : type === 'maternal_move' ? [danger, closure] : [danger, fog]
  return (
    <div className="wm-legend">
      <ul>{items.map(([k, ico, sw]) => <li key={k}>{sw}{ico}<span>{t(`z_${k}`)}</span></li>)}</ul>
      <button type="button" className="tip-btn has-tip" data-tip={t('z_judgement')} aria-label={t('z_judgement')}><I.Info size={13} /></button>
    </div>
  )
}

function Player({ data, progress, setProgress, playing, setPlaying, t, mini }) {
  const st = data?.stretches || []
  const i = Math.min(st.length - 1, Math.floor((progress ?? 0) * st.length))
  const cur = st[i]
  const lastCap = useMemo(() => {
    for (let k = i; k >= Math.max(0, i - 3); k--) if (st[k]?.caption) return st[k].caption
    return null
  }, [i, st])
  if (!st.length) return null
  return (
    <div className={`player ${mini ? 'mini' : ''}`}>
      {mini ? <span /> : <button className="btn sm primary" onClick={() => { if (progress >= 1) setProgress(0); setPlaying(!playing) }} aria-pressed={playing}>
        {playing ? <><span className="pause-ico" aria-hidden="true" /> {t('pb_pause')}</> : <><I.Play size={14} /> {t('pb_play')}</>}
      </button>}
      <span className="pb-clock num" aria-live="off">{cur ? fmtTime(cur.arrive) : ''}</span>
      {mini ? <span /> : <input type="range" className="pb-scrub" min={0} max={1000} value={Math.round((progress ?? 0) * 1000)}
        onChange={(e) => { setPlaying(false); setProgress(Number(e.target.value) / 1000) }} aria-label={t('pb_scrub')}
        aria-valuetext={cur ? `km ${cur.km}, ${fmtTime(cur.arrive)}` : ''} />}
      <span className="pb-km num">{cur ? `km ${cur.km.toFixed(1)}` : ''}</span>
      <p className={`pb-cap ${lastCap ? 'on' : ''}`} aria-live="polite">{lastCap || t('pb_hint')}</p>
    </div>
  )
}

export default function MapStage({ plan, hour, reports, q, setIdx, t }) {
  const gl = useMemo(() => hasWebGL(), [])
  const mountain = plan.trip.type === 'mountain_drive'
  const [flat, setFlat] = useState(!mountain)
  const [progress, setProgress] = useState(null)
  const [playing, setPlaying] = useState(false)
  // Deep links: ?compare=07:00,12:30 opens the side-by-side view, ?play=1 starts the drive (lib/demo.js).
  const hp = useMemo(() => hashParams(), [])
  const [compare, setCompare] = useState(() => (hp.get('compare') || '').includes(','))
  // Default comparison: the in-window departure whose score differs most from the selected one.
  const contrast = useMemo(() => {
    const cur = hour?.score ?? 0
    const others = plan.hours.filter((h) => h.t !== hour?.t)
    const inside = others.filter((h) => h.in_window !== false)
    const pool = inside.length ? inside : others
    return pool.reduce((a, h) => (Math.abs(h.score - cur) > Math.abs(a.score - cur) ? h : a), pool[0])?.t
  }, [plan, hour?.t])
  const [otherT, setOtherT] = useState(() => {
    const k = hourIndex(plan.hours, (hp.get('compare') || '').split(',')[1])
    return k >= 0 ? plan.hours[k].t : null
  })
  const other = otherT && otherT !== hour?.t ? otherT : contrast
  const data = usePlayback(plan.trip.id, q, gl ? hour?.t : null)
  const data2 = usePlayback(plan.trip.id, q, gl && compare ? other : null)

  // one shared clock for the playback (and both maps when comparing)
  useEffect(() => {
    if (!playing) return
    let raf = 0, last = performance.now()
    const tick = (now) => {
      const dt = Math.min(0.25, (now - last) / 1000); last = now
      setProgress((p) => {
        const n = Math.min(1, (p ?? 0) + dt / PLAY_SECONDS)
        if (n >= 1) setPlaying(false)
        return n
      })
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing])
  useEffect(() => { setProgress(null); setPlaying(false) }, [hour?.t])
  const autoPlay = hp.get('play') === '1'
  useEffect(() => {
    if (!autoPlay || !data?.stretches?.length || (compare && !data2?.stretches?.length)) return undefined
    const id = setTimeout(() => { setProgress(0); setPlaying(true) }, Number(hp.get('delay') || 2500))
    return () => clearTimeout(id)
  }, [autoPlay, data, data2, compare])

  if (!gl) {
    return (
      <div className="map-card">
        <Suspense fallback={<div className="plan-map map-wait" aria-hidden="true" />}><RouteMap plan={plan} hour={hour} reports={reports} /></Suspense>
        <p className="hint wm-note">{t('wm_no_webgl')}</p>
      </div>
    )
  }
  const label = (h) => `${t('pb_leave')} ${fmtTime(h)}`
  return (
    <div className={`map-stage ${compare ? 'comparing' : ''}`}>
      <div className="wm-bar">
        <div className="seg" role="group" aria-label={t('wm_view')}>
          <button className={flat ? 'on' : ''} onClick={() => setFlat(true)}>2D</button>
          <button className={!flat ? 'on' : ''} onClick={() => setFlat(false)}>3D</button>
        </div>
        <button className={`btn sm ${compare ? 'soft' : 'ghost'}`} onClick={() => { setCompare(!compare); setProgress(compare ? null : 0) }} aria-pressed={compare}>
          <I.Route size={14} /> {t(compare ? 'pb_compare_off' : 'pb_compare')}
        </button>
        {compare && (
          <label className="pb-other">{t('pb_vs')}
            <select className="select sm" value={other} onChange={(e) => setOtherT(e.target.value)}>
              {plan.hours.filter((h) => h.t !== hour?.t).map((h) => <option key={h.t} value={h.t}>{fmtTime(h.t)}{h.in_window === false ? ` (${t('outside_window')})` : ''}</option>)}
            </select>
          </label>
        )}
      </div>
      <div className="wm-panes">
        <div className="map-card">
          {(compare || PRESENT) && <span className="pane-tag">{label(hour?.t)}</span>}
          <Fallback fallback={<Suspense fallback={null}><RouteMap plan={plan} hour={hour} reports={reports} /></Suspense>}>
            <Suspense fallback={<div className="plan-map map-wait" aria-hidden="true" />}>
              <WinterMap plan={plan} hour={hour} playback={data} progress={progress} reports={reports} flat={flat} label={t('wm_label')} />
            </Suspense>
          </Fallback>
          <MapWeather wind={((hour?.wx?.wind_ms ?? 3) * 3.6) / 30} />
        </div>
        {compare && (
          <div className="map-card">
            <span className="pane-tag">{label(other)}</span>
            <Fallback fallback={null}>
              <Suspense fallback={<div className="plan-map map-wait" aria-hidden="true" />}>
                <WinterMap plan={plan} hour={plan.hours[nearestHour(plan.hours, other)]} playback={data2} progress={progress} flat={flat} label={t('wm_label')} />
              </Suspense>
            </Fallback>
          </div>
        )}
      </div>
      <Legend t={t} type={plan.trip.type} />
      <Player data={data} progress={progress} setProgress={setProgress} playing={playing} setPlaying={setPlaying} t={t} />
      {compare && data2 && <Player data={data2} progress={progress} setProgress={setProgress} playing={playing} setPlaying={setPlaying} t={t} mini />}
    </div>
  )
}

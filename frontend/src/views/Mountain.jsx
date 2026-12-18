import React, { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import { api } from '../api.js'
import DecisionCard from '../components/DecisionCard.jsx'
import { ViewHead, ErrorBox, Loading, Empty } from '../components/ui.jsx'
import * as I from '../components/icons.jsx'

// "none" is grey, not green: no ice signal from the model is not the same as an ice-free road.
const COLOR = { high: '#c62828', caution: '#e08a00', none: '#94a3b8' }
const LEVEL = { high: 'high caution', caution: 'caution', none: 'no ice signal' }
const REPLAY = '2026-01-24'
const today = () => new Date().toLocaleDateString('en-CA')   // YYYY-MM-DD in local time
const hhmm = (iso) => iso.slice(11, 16)

function DepartureChart({ options, best, depart, onPick }) {
  const max = Math.max(...options.map((o) => o.high + o.caution), 1)
  return (
    <div>
      <div className="chart" role="group" aria-label="Ice caution by departure time">
        {options.map((o) => {
          const t = hhmm(o.depart)
          return (
            <button key={o.depart} className={t === depart ? 'sel' : ''} onClick={() => onPick(t)}
              title={`${t}: ${o.high} high caution, ${o.caution} caution`} aria-label={`Leave at ${t}: ${o.high} high caution, ${o.caution} caution`}>
              <div className="h" style={{ height: `${(100 * o.high) / max}%` }} />
              <div className="c" style={{ height: `${(100 * o.caution) / max}%` }} />
              {t === best && <span className="best">★</span>}
            </button>
          )
        })}
      </div>
      <div className="axis">{options.map((o, i) => <span key={o.depart}>{i % 2 === 0 ? hhmm(o.depart).replace(':00', '') : ''}</span>)}</div>
    </div>
  )
}

export default function Mountain() {
  const [roads, setRoads] = useState([])
  const [road, setRoad] = useState('dhalli-theog')
  const [date, setDate] = useState(today())
  const [reverse, setReverse] = useState(false)
  const [plan, setPlan] = useState(null)
  const [depart, setDepart] = useState(null)
  const [journey, setJourney] = useState(null)
  const [busy, setBusy] = useState(null)
  const [err, setErr] = useState(null)
  const mapEl = useRef(null)
  const map = useRef(null)
  const layer = useRef(null)

  useEffect(() => { api('/roads').then(setRoads).catch((e) => setErr(e.message)) }, [])
  useEffect(() => {
    map.current = L.map(mapEl.current, { scrollWheelZoom: false }).setView([31.11, 77.27], 12)
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap contributors' }).addTo(map.current)
    return () => { map.current.remove(); map.current = null }
  }, [])

  const query = (d, rev) => `date=${d}&reverse=${rev ? 1 : 0}`
  const loadPlan = async (d = date, rev = reverse) => {
    setBusy('plan'); setErr(null)
    try {
      const p = await api(`/roads/${road}/plan?${query(d, rev)}`)
      setPlan(p); setDepart(hhmm(p.plan.best.depart)); setJourney(p.journey)
    } catch (e) { setErr(e.message) }
    setBusy(null)
  }
  const replay = () => { setDate(REPLAY); loadPlan(REPLAY, reverse) }
  // Fetch the journey for one departure. Called on click or when the slider is released, not on every step.
  const choose = async (t) => {
    setDepart(t)
    if (!plan) return
    setBusy('journey')
    try { setJourney(await api(`/roads/${road}/journey?${query(date, reverse)}&depart=${t}`)) } catch (e) { setErr(e.message) }
    setBusy(null)
  }

  useEffect(() => {
    if (!journey || !map.current) return
    layer.current?.remove()
    const s = journey.segments
    layer.current = L.layerGroup(s.slice(1).map((p, i) =>
      L.polyline([[s[i].lat, s[i].lon], [p.lat, p.lon]], { color: COLOR[s[i].level], weight: s[i].level === 'none' ? 5 : 8, opacity: .95 })
        .bindTooltip(`km ${s[i].km} · ${hhmm(s[i].arrive)} · ${s[i].sunlit ? 'sun' : 'shade'}<br>surface ~${s[i].surface_c}°C (${s[i].surface_range_c.join(' to ')}) · ${LEVEL[s[i].level]}`)
    )).addTo(map.current)
    map.current.invalidateSize()
    map.current.fitBounds(s.map((p) => [p.lat, p.lon]), { padding: [24, 24] })
  }, [journey])

  const options = plan?.plan.options || []
  const best = plan && hhmm(plan.plan.best.depart)
  const idx = Math.max(0, options.findIndex((o) => hhmm(o.depart) === depart))
  const roadInfo = roads.find((r) => r.id === road)

  return (
    <>
      <ViewHead
        title="When should I leave to cross the fewest cold, shaded stretches?"
        lead="Terrain shade for every 50 m of road at the minute you reach it, combined with forecast temperature, cloud, wind and recent rain or snow. Pick a past date to replay a real snowy day."
        chips={<>
          {roadInfo && <span className="chip"><b>{roadInfo.length_km} km</b> road</span>}
          <span className="chip">Surface temperature <b>±2 °C</b></span>
          <span className="chip">Not validated against pavement sensors</span>
        </>}
      />

      <div className="layout">
        <div className="stack">
          <div className="panel toolbar">
            <label className="field">Road
              <select className="select" value={road} onChange={(e) => { setRoad(e.target.value); setPlan(null) }}>
                {roads.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </label>
            <label className="field">Date
              <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            <div className="field">Direction
              <div className="segmented">
                <button className={!reverse ? 'on' : ''} onClick={() => setReverse(false)}>Outbound</button>
                <button className={reverse ? 'on' : ''} onClick={() => setReverse(true)}>Return</button>
              </div>
            </div>
            <button className="btn primary" disabled={!!busy} onClick={() => loadPlan()}><I.Clock /> Plan the day</button>
            <button className="btn" disabled={!!busy} onClick={replay}><I.Play size={16} /> Replay 24 Jan 2026 · after 29 cm snow</button>
          </div>

          <ErrorBox error={err} />

          <div className="panel" style={{ padding: 0, overflow: 'hidden', position: 'relative' }}>
            <div ref={mapEl} className="map" style={{ border: 0, borderRadius: 0 }} />
            <div className="legend" style={{ padding: '10px 14px' }}>
              <span><i style={{ background: COLOR.high }} />high caution</span>
              <span><i style={{ background: COLOR.caution }} />caution</span>
              <span><i style={{ background: COLOR.none }} />no ice signal (not the same as no ice)</span>
            </div>
          </div>

          {busy === 'plan' && <div className="panel"><Loading>Checking every departure from 7 am, with sun, shade and forecast weather for each stretch…</Loading></div>}

          {plan && journey && (
            <div className="panel stack">
              <div className="row">
                <div>
                  <div className="hint">Departure</div>
                  <div className="depart-readout">{depart}{busy === 'journey' && <span className="spin" style={{ marginLeft: 10, display: 'inline-block' }} />}</div>
                </div>
                <span className="spacer" />
                {depart !== best && <button className="btn" onClick={() => choose(best)}>★ Go to proposed time ({best})</button>}
              </div>
              <div className="stats">
                <div className="stat high"><div className="k">High caution</div><div className="v">{journey.counts.high}</div></div>
                <div className="stat caution"><div className="k">Caution</div><div className="v">{journey.counts.caution}</div></div>
                <div className="stat"><div className="k">In shade</div><div className="v">{Math.round(journey.shaded_share * 100)}%</div></div>
                <div className="stat"><div className="k">Arrive</div><div className="v">{hhmm(journey.arrive)}</div></div>
              </div>
              <p className="hint">Counts are 200 m stretches. Recent weather: {journey.water.precip_48h_mm} mm rain and {journey.water.snowfall_48h_cm} cm snow in 48 h.</p>

              <div>
                <p className="sub-h">Ice caution by departure time</p>
                <DepartureChart options={options} best={best} depart={depart} onPick={choose} />
                <input className="range" type="range" min={0} max={options.length - 1} value={idx} aria-label="Departure time"
                  onChange={(e) => setDepart(hhmm(options[+e.target.value].depart))}
                  onPointerUp={(e) => choose(hhmm(options[+e.target.value].depart))}
                  onKeyUp={(e) => choose(hhmm(options[+e.target.value].depart))} />
                <div className="legend"><span><i style={{ background: COLOR.high }} />high caution</span><span><i style={{ background: COLOR.caution }} />caution</span><span>★ proposed</span></div>
              </div>
            </div>
          )}
        </div>

        <aside className="aside">
          {plan
            ? <DecisionCard key={plan.card.id} card={plan.card} audience="drivers" />
            : <Empty icon={<I.Ice size={28} />} title="No plan yet">Choose a road and date, then plan the day. Or replay 24 January 2026, the morning after 29 cm of snow near Shimla.</Empty>}
        </aside>
      </div>
    </>
  )
}

import React, { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import { api, cardsChanged } from '../api.js'
import DecisionCard from '../components/DecisionCard.jsx'
import { PageHead, Card, ErrorBox, Working, Empty } from '../components/ui.jsx'
import { todayIST } from '../lib/time.js'
import * as I from '../components/icons.jsx'

// "none" is grey, not green: no ice signal from the model is not the same as an ice-free road.
const COLOR = { high: '#d32f2f', caution: '#f08c00', none: '#94a3b8' }
const LEVEL = { high: 'high caution', caution: 'caution', none: 'no ice signal' }
const REPLAY = '2026-01-24'
const hhmm = (iso) => iso.slice(11, 16)

function DepartureChart({ options, best, depart, onPick }) {
  const [hover, setHover] = useState(null)
  const ref = useRef(null)
  const max = Math.max(...options.map((o) => o.high + o.caution), 1)
  const tipFor = (o, i) => {
    const w = ref.current?.clientWidth || 0
    return { o, x: ((i + 0.5) / options.length) * w }
  }
  return (
    <div className="timeline" ref={ref} onMouseLeave={() => setHover(null)}>
      {hover && (
        <div className="tip" style={{ left: hover.x, top: 14 }}>
          Leave <b>{hhmm(hover.o.depart)}</b> · <b>{hover.o.high}</b> high · <b>{hover.o.caution}</b> caution · {Math.round(hover.o.shaded_share * 100)}% shade
        </div>
      )}
      <div className="chart" role="group" aria-label="Ice caution by departure time">
        {options.map((o, i) => {
          const t = hhmm(o.depart)
          return (
            <button key={o.depart} className={t === depart ? 'sel' : ''} onClick={() => onPick(t)} onMouseEnter={() => setHover(tipFor(o, i))}
              onFocus={() => setHover(tipFor(o, i))} aria-label={`Leave at ${t}: ${o.high} high caution, ${o.caution} caution`}>
              <div className="h" style={{ height: `${(100 * o.high) / max}%` }} />
              <div className="c" style={{ height: `${(100 * o.caution) / max}%` }} />
              {t === best && <span className="best">best</span>}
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
  const [date, setDate] = useState(todayIST())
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
    map.current = L.map(mapEl.current, { scrollWheelZoom: false, zoomControl: true }).setView([31.11, 77.27], 12)
    // Standard OpenStreetMap tiles, greyed in CSS (.map .leaflet-tile-pane) so the caution colours
    // on the road are what you see first. No API key or vendor account needed.
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap contributors', maxZoom: 19,
    }).addTo(map.current)
    return () => { map.current.remove(); map.current = null }
  }, [])

  const query = (d, rev) => `date=${d}&reverse=${rev ? 1 : 0}`
  const loadPlan = async (d = date, rev = reverse) => {
    setBusy('plan'); setErr(null)
    try {
      const p = await api(`/roads/${road}/plan?${query(d, rev)}`)
      setPlan(p); setDepart(hhmm(p.plan.best.depart)); setJourney(p.journey); cardsChanged()
    } catch (e) { setErr(e.message) }
    setBusy(null)
  }
  const replay = () => { setDate(REPLAY); loadPlan(REPLAY, reverse) }
  // Fetch the journey for one departure: on click, or when the slider is released, not on every step.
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
    const pts = s.map((p) => [p.lat, p.lon])
    const casing = L.polyline(pts, { color: '#fff', weight: 11, opacity: 1 })
    const segs = s.slice(1).map((p, i) =>
      L.polyline([[s[i].lat, s[i].lon], [p.lat, p.lon]], { color: COLOR[s[i].level], weight: s[i].level === 'none' ? 5 : 7, opacity: 1, lineCap: 'round' })
        .bindTooltip(`<b>km ${s[i].km}</b> · ${hhmm(s[i].arrive)} · ${s[i].sunlit ? 'sun' : 'shade'}<br>surface ~${s[i].surface_c} °C (${s[i].surface_range_c.join(' to ')}) · ${LEVEL[s[i].level]}`, { sticky: true }))
    const end = (p, label) => L.circleMarker(p, { radius: 7, color: '#fff', weight: 3, fillColor: '#0b1220', fillOpacity: 1 }).bindTooltip(label)
    layer.current = L.layerGroup([casing, ...segs, end(pts[0], 'Start'), end(pts[pts.length - 1], 'End')]).addTo(map.current)
    map.current.invalidateSize()
    map.current.fitBounds(pts, { padding: [36, 36] })
  }, [journey])

  const options = plan?.plan.options || []
  const best = plan && hhmm(plan.plan.best.depart)
  const idx = Math.max(0, options.findIndex((o) => hhmm(o.depart) === depart))
  const roadInfo = roads.find((r) => r.id === road)

  return (
    <>
      <PageHead
        eyebrow="Ice · Mountain road" icon={<I.Ice size={14} />}
        title="When should I leave?"
        lead="For every 50 m of road, terrain shade at the minute you get there, combined with forecast temperature, cloud, wind and recent rain or snow. The proposal is the departure that crosses the fewest cold, shaded stretches."
        chips={<>
          {roadInfo && <span className="chip"><I.Route size={13} /> {roadInfo.name} · <b>{roadInfo.length_km} km</b></span>}
          <span className="chip">Road surface temperature <b>±2 °C</b></span>
          <span className="chip">Not yet validated against pavement sensors</span>
        </>}
        actions={<button className="btn" disabled={!!busy} onClick={replay}><I.Play size={14} /> Replay 24 Jan 2026</button>}
      />

      <div className="layout">
        <div className="stack">
          <Card>
            <div className="row" style={{ alignItems: 'flex-end', gap: 12 }}>
              <label className="field" style={{ flex: '1 1 200px' }}>Road
                <select className="select" value={road} onChange={(e) => { setRoad(e.target.value); setPlan(null); setJourney(null) }}>
                  {roads.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
              </label>
              <label className="field" style={{ flex: '0 1 170px' }}>Date
                <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </label>
              <div className="field">Direction
                <div className="segmented">
                  <button className={!reverse ? 'on' : ''} onClick={() => setReverse(false)}>Outbound</button>
                  <button className={reverse ? 'on' : ''} onClick={() => setReverse(true)}>Return</button>
                </div>
              </div>
              <button className="btn primary" disabled={!!busy} onClick={() => loadPlan()}>
                {busy === 'plan' ? <span className="spin" /> : <I.Clock size={16} />} Plan the day
              </button>
            </div>
            {date === REPLAY && <p className="hint" style={{ marginTop: 10 }}>Replaying 24 January 2026 with archived weather: 29 cm of snow fell near Shimla in the 48 hours before.</p>}
          </Card>

          <ErrorBox error={err} />

          <div className="map-wrap">
            <div ref={mapEl} className="map" />
            {journey && (
              <div className="map-chip">
                <div className="k">Leaving at {depart}</div>
                <div className="v"><span style={{ color: COLOR.high }}>{journey.counts.high}</span> <span style={{ fontSize: 13, color: 'var(--ink-4)', fontWeight: 600 }}>high caution</span></div>
              </div>
            )}
            <div className="map-legend legend">
              <span><i style={{ background: COLOR.high }} />High caution</span>
              <span><i style={{ background: COLOR.caution }} />Caution</span>
              <span><i style={{ background: COLOR.none }} />No ice signal (not the same as no ice)</span>
            </div>
          </div>

          {busy === 'plan' && <Working title="Checking every departure through the day">Sun and shade for each stretch at the minute you reach it, with the forecast weather.</Working>}

          {plan && journey && (
            <Card icon={<I.Clock size={17} />} title="Departure time" sub="Pick a bar or drag the slider; the map follows"
              right={depart !== best && <button className="btn sm soft" onClick={() => choose(best)}>Go to best ({best})</button>}>
              <div className="stack" style={{ gap: 18 }}>
                <div className="depart">
                  <span className="t">{depart}</span>
                  <span className="hint">arrive {hhmm(journey.arrive)}</span>
                  {busy === 'journey' && <span className="spin" style={{ color: 'var(--brand)' }} />}
                  {depart === best && <span className="badge brand">Proposed</span>}
                </div>
                <div className="stats">
                  <div className="stat high"><div className="k">High caution</div><div className="v">{journey.counts.high}</div></div>
                  <div className="stat caution"><div className="k">Caution</div><div className="v">{journey.counts.caution}</div></div>
                  <div className="stat"><div className="k">Road in shade</div><div className="v">{Math.round(journey.shaded_share * 100)}%</div></div>
                  <div className="stat"><div className="k">Snow, last 48 h</div><div className="v">{journey.water.snowfall_48h_cm} cm</div></div>
                </div>
                <div>
                  <DepartureChart options={options} best={best} depart={depart} onPick={choose} />
                  <input className="range" type="range" min={0} max={options.length - 1} value={idx} aria-label="Departure time"
                    onChange={(e) => setDepart(hhmm(options[+e.target.value].depart))}
                    onPointerUp={(e) => choose(hhmm(options[+e.target.value].depart))}
                    onKeyUp={(e) => choose(hhmm(options[+e.target.value].depart))} />
                  <div className="legend" style={{ marginTop: 6 }}>
                    <span><i style={{ background: COLOR.high }} />High caution</span><span><i style={{ background: COLOR.caution }} />Caution</span>
                    <span>Counts are 200 m stretches</span>
                  </div>
                </div>
              </div>
            </Card>
          )}
        </div>

        <aside className="aside">
          {plan
            ? <DecisionCard key={plan.card.id} card={plan.card} audience="drivers" />
            : <Empty icon={<I.Ice size={26} />} title="No departure planned"
                action={<button className="btn primary" disabled={!!busy} onClick={replay}><I.Play size={14} /> Replay 24 Jan 2026</button>}>
                Choose a road and date, then plan the day. Or replay the morning after 29 cm of snow near Shimla.
              </Empty>}
        </aside>
      </div>
    </>
  )
}

import React, { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import { api } from '../api.js'
import DecisionCard from '../components/DecisionCard.jsx'

const COLOR = { high: '#c62828', caution: '#ef8f00', none: '#2e7d32' }
const today = () => new Date().toISOString().slice(0, 10)

export default function Mountain() {
  const [roads, setRoads] = useState([])
  const [road, setRoad] = useState('dhalli-theog')
  const [date, setDate] = useState(today())
  const [reverse, setReverse] = useState(false)
  const [plan, setPlan] = useState(null)
  const [depart, setDepart] = useState('10:00')
  const [journey, setJourney] = useState(null)
  const [err, setErr] = useState(null)
  const mapEl = useRef(null)
  const map = useRef(null)
  const layer = useRef(null)

  useEffect(() => { api('/roads').then(setRoads).catch((e) => setErr(e.message)) }, [])
  useEffect(() => {
    if (!map.current && mapEl.current) {
      map.current = L.map(mapEl.current).setView([31.11, 77.27], 12)
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap' }).addTo(map.current)
    }
  }, [])

  const q = (extra = '') => `date=${date}&reverse=${reverse ? 1 : 0}${extra}`
  const loadPlan = async () => {
    setErr(null); setPlan(null)
    try {
      const p = await api(`/roads/${road}/plan?${q()}`)
      setPlan(p); setDepart(p.plan.best.depart.slice(11, 16)); setJourney(p.journey)
    } catch (e) { setErr(e.message) }
  }
  useEffect(() => {
    if (!plan) return
    api(`/roads/${road}/journey?${q(`&depart=${depart}`)}`).then(setJourney).catch((e) => setErr(e.message))
  }, [depart])
  useEffect(() => {
    if (!journey || !map.current) return
    layer.current?.remove()
    const segs = journey.segments
    layer.current = L.layerGroup(segs.slice(1).map((s, i) =>
      L.polyline([[segs[i].lat, segs[i].lon], [s.lat, s.lon]], { color: COLOR[segs[i].level], weight: 7 })
        .bindTooltip(`km ${segs[i].km}: surface ~${segs[i].surface_c}°C (${segs[i].surface_range_c.join(' to ')}), ${segs[i].sunlit ? 'sun' : 'shade'}, ${segs[i].level}`)
    )).addTo(map.current)
    map.current.fitBounds(segs.map((s) => [s.lat, s.lon]), { padding: [20, 20] })
  }, [journey])

  const options = plan?.plan.options || []
  return (
    <section>
      <div className="intro">
        <h2>When should I leave so I cross the fewest cold, shaded stretches?</h2>
        <p>Terrain shade for every 50 m of road, at the minute you reach it, combined with forecast temperature, cloud, wind and recent rain or snow. Pick a past date to replay a real snowy day.</p>
      </div>
      <div className="row">
        <select value={road} onChange={(e) => setRoad(e.target.value)}>
          {roads.map((r) => <option key={r.id} value={r.id}>{r.name} ({r.length_km} km)</option>)}
        </select>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <label><input type="checkbox" checked={reverse} onChange={(e) => setReverse(e.target.checked)} /> Return direction</label>
        <button className="primary" onClick={loadPlan}>Plan the day</button>
        <button onClick={() => setDate('2026-01-24')}>Replay 24 Jan 2026 (after 29 cm snow)</button>
      </div>
      {err && <p className="err">{err}</p>}
      <div className="grid2">
        <div>
          <div ref={mapEl} className="map" />
          {plan && (
            <>
              <div className="slider">
                <label>Departure {depart}</label>
                <input type="range" min={0} max={options.length - 1}
                  value={Math.max(0, options.findIndex((o) => o.depart.slice(11, 16) === depart))}
                  onChange={(e) => setDepart(options[+e.target.value].depart.slice(11, 16))} />
              </div>
              <div className="bars">
                {options.map((o) => (
                  <div key={o.depart} className={`bar ${o.depart.slice(11, 16) === depart ? 'sel' : ''}`}
                    title={`${o.depart.slice(11, 16)}: ${o.high} high, ${o.caution} caution`}
                    onClick={() => setDepart(o.depart.slice(11, 16))}>
                    <div style={{ height: `${Math.min(100, o.high)}%`, background: COLOR.high }} />
                    <div style={{ height: `${Math.min(100, o.caution)}%`, background: COLOR.caution }} />
                    <span>{o.depart.slice(11, 13)}</span>
                  </div>
                ))}
              </div>
              <p className="muted">Bars: 200 m stretches with high ice caution (red) and caution (amber) for each departure time.</p>
            </>
          )}
          {journey && <p className="muted">{journey.counts.high} high, {journey.counts.caution} caution, {Math.round(journey.shaded_share * 100)}% in shade. {journey.limits}</p>}
        </div>
        <div>{plan && <DecisionCard key={plan.card.id} card={plan.card} audience="drivers" />}</div>
      </div>
    </section>
  )
}

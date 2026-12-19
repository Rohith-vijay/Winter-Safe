import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import { api, cardsChanged } from '../api.js'
import { useT } from '../i18n.js'
import DecisionCard from '../components/DecisionCard.jsx'
import { ErrorBox, Working } from '../components/ui.jsx'
import { LEVEL, SEG, TRIP_ICON, nearestHour, reasonView, sameHour, shareLinks } from '../lib/plan.js'
import { fmtDay, fmtTime } from '../lib/time.js'
import { DEMO } from '../lib/demo.js'
import * as I from '../components/icons.jsx'

// Risk colours, ordered light to dark so the order survives colour blindness and greyscale print
// (validated: worst colour-blind separation dE 18). Line weight is the second cue on the map.
const COLOR = { avoid: '#9b1236', caution: '#e08a00', go: '#aab6c6' }
const WEIGHT = { avoid: 8, caution: 6, go: 4 }
const AUDIENCE = { school_bus: 'parents', mountain_drive: 'family', maternal_move: 'family' }

/** A number with its reason and source, readable on hover, focus and by screen readers. */
export function Num({ children, tip, text, className = '' }) {
  if (!tip) return <span className={`num ${className}`}>{children}</span>
  const said = text ?? (typeof children === 'string' ? children : '')
  // A real button: focusable, announced with its explanation, and the tooltip shows on hover or focus.
  return <button type="button" className={`num has-tip tip-btn ${className}`} data-tip={tip} aria-label={`${said}. ${tip}`}>{children}</button>
}

function LevelBadge({ level, t, big }) {
  const L2 = LEVEL[level]
  return <span className={`lv ${L2.cls} ${big ? 'lv-big' : ''}`}><L2.Icon size={big ? 16 : 13} />{t(L2.key)}</span>
}

// ------------------------------------------------------------------ map

function RouteMap({ plan, hour, reports }) {
  const el = useRef(null)
  const map = useRef(null)
  const layer = useRef({ segs: [], pins: null })

  useEffect(() => {
    const m = L.map(el.current, { scrollWheelZoom: false, zoomSnap: 0.25, attributionControl: true })
    // OpenStreetMap tiles, shown in greyscale (CSS) so only the risk colours carry meaning.
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(m)
    map.current = m
    return () => m.remove()
  }, [])

  // Draw the road once per plan: a white casing, then one line per 200 m stretch (ice) or one for the route.
  useEffect(() => {
    const m = map.current
    if (!m || !plan) return
    layer.current.group?.remove()
    const g = L.layerGroup().addTo(m)
    const pts = plan.route.map((r) => [r[0], r[1]])
    // Soft dark halo, then a white casing: keeps the light amber and grey readable on the grey base map.
    L.polyline(pts, { color: '#0f172a', weight: 15, opacity: 0.16, interactive: false }).addTo(g)
    L.polyline(pts, { color: '#ffffff', weight: 12, opacity: 1, interactive: false }).addTo(g)
    const segs = []
    if (plan.trip.type === 'mountain_drive') {
      for (let i = 0; i < pts.length - 1; i++) segs.push(L.polyline([pts[i], pts[i + 1]], { weight: 6, lineCap: 'round', className: 'seg' }).addTo(g))
    } else {
      segs.push(L.polyline(pts, { weight: 6, lineCap: 'round', className: 'seg', dashArray: plan.trip.type === 'school_bus' ? null : '1 10' }).addTo(g))
    }
    const end = (p, label) => L.circleMarker(p, { radius: 7, color: '#ffffff', weight: 3, fillColor: '#1d3fae', fillOpacity: 1 })
      .bindTooltip(label, { direction: 'top', offset: [0, -6] }).addTo(g)
    end(pts[0], 'Start')
    end(pts[pts.length - 1], plan.trip.destination || 'End')
    const pass = plan.brief?.stretches?.find((s) => s.level === 'closure')
    if (pass) {
      L.marker([pass.lat, pass.lon], { icon: L.divIcon({ className: 'pass-pin', html: '<span>▲</span>', iconSize: [26, 26] }) })
        .bindTooltip(pass.label, { direction: 'top' }).addTo(g)
    }
    layer.current = { ...layer.current, group: g, segs }
    m.fitBounds(L.latLngBounds(pts), { padding: [36, 36], paddingBottomRight: [36, 64] })
  }, [plan])

  // Recolour for the selected hour (CSS transition on the SVG stroke gives the 200 ms change).
  useEffect(() => {
    const { segs } = layer.current
    if (!hour || !segs.length) return
    const paint = (s, lv) => s.setStyle({ color: COLOR[lv], weight: WEIGHT[lv] })
    if (hour.segments) segs.forEach((s, i) => paint(s, SEG[hour.segments[i]] || 'go'))
    else segs.forEach((s) => paint(s, hour.level))
  }, [hour, plan])

  // Live hazard pins: dashed ring while unconfirmed, solid when confirmed.
  useEffect(() => {
    const m = map.current
    if (!m) return
    layer.current.pins?.remove()
    const g = L.layerGroup().addTo(m)
    for (const r of reports || []) {
      const ok = r.state === 'confirmed'
      L.circleMarker([r.lat, r.lon], {
        radius: 10, weight: 3, color: ok ? '#9b1236' : '#9a5200', dashArray: ok ? null : '3 4', fillColor: ok ? '#9b1236' : '#e08a00', fillOpacity: ok ? 0.9 : 0.75,
      }).bindTooltip(`${r.kind} · ${r.age_min} min ago · ${ok ? 'confirmed' : 'unconfirmed'}`, { direction: 'top' }).addTo(g)
    }
    layer.current.pins = g
  }, [reports])

  return <div ref={el} className="plan-map" role="img" aria-label="Map of the trip road coloured by risk at the selected hour" />
}

// ------------------------------------------------------------------ 24-hour strip

function Strip({ plan, idx, setIdx, t }) {
  const hours = plan.hours
  const step = plan.step_hours
  const wins = plan.windows
  const label = (h) => (step === 3 ? `${fmtDay(h.t)} ${fmtTime(h.t)}` : fmtTime(h.t))
  const startIdx = (w) => hours.findIndex((h) => sameHour(h.t, w.start))
  const endIdx = (w) => { const k = hours.findIndex((h) => new Date(h.t) >= new Date(w.end)); return k < 0 ? hours.length : k }

  const snap = () => {   // pointer release near a window snaps to its best hour; keyboard never snaps
    for (const w of wins) {
      const b = nearestHour(hours, w.best)
      if (Math.abs(b - idx) <= 1 && b !== idx) { setIdx(b); return }
    }
  }
  return (
    <div className="strip-wrap">
      <div className="strip-head">
        <span className="sub-h">{t('strip_label')}</span>
        <span className="strip-legend">
          {['avoid', 'caution', 'go'].map((l) => <LevelBadge key={l} level={l} t={t} />)}
        </span>
      </div>
      <div className="strip" style={{ '--n': hours.length }}>
        <div className="strip-wins" aria-hidden="true">
          {wins.slice(0, 3).map((w, k) => (
            <span key={w.start} className={`win-bar ${k === 0 ? 'top' : ''}`}
              style={{ gridColumn: `${startIdx(w) + 1} / ${endIdx(w) + 1}` }}>{k === 0 ? t('best') : ''}</span>
          ))}
        </div>
        <div className="cells" aria-hidden="true">
          {hours.map((h, i) => {
            const Ico = LEVEL[h.level].Icon
            return (
              <button key={h.t} tabIndex={-1} className={`cell ${LEVEL[h.level].cls} ${i === idx ? 'sel' : ''}`} onClick={() => setIdx(i)}>
                <span className="bar">{h.level !== 'go' && <Ico size={11} />}</span>
              </button>
            )
          })}
        </div>
        <input className="strip-range" type="range" min={0} max={hours.length - 1} step={1} value={idx}
          onChange={(e) => setIdx(Number(e.target.value))} onPointerUp={snap}
          aria-label={t('at_hour')} aria-valuetext={`${label(hours[idx])}, ${t(LEVEL[hours[idx].level].key)}`} />
        <div className="ticks" aria-hidden="true">
          {hours.map((h, i) => {
            // Multi-day plans: one tick per day (date only); same-day plans: every 3 hours.
            const every = step === 3 ? 8 : 3
            return <span key={h.t}>{i % every === 0 ? (step === 3 ? fmtDay(h.t) : fmtTime(h.t)) : ''}</span>
          })}
        </div>
      </div>
      <p className="hint">{t('strip_hint')}</p>
    </div>
  )
}

function HourDetail({ plan, hour, t }) {
  const step = plan.step_hours
  const reasons = hour.reasons.map((r) => reasonView(r, t))
  const main = reasons.find((r) => r.big)
  return (
    <div className={`hour-detail ${LEVEL[hour.level].cls}`} aria-live="polite">
      <div className="hd-time">
        <span className="hd-label">{t('at_hour')}</span>
        <span className="hd-big num">{fmtTime(hour.t)}</span>
        <span className="hd-sub">{step === 3 ? fmtDay(hour.t) + ' · ' : ''}{t('arrive', { time: fmtTime(hour.arrive) })}</span>
      </div>
      <div className="hd-main">
        <LevelBadge level={hour.level} t={t} big />
        {main && (
          <span className="hd-metric">
            <Num tip={main.tip} text={`${main.big} ${main.bigLabel}`}><b>{main.big}</b></Num>
            <small>{main.bigLabel}</small>
          </span>
        )}
      </div>
      <ul className="chips" aria-label="Reasons">
        {reasons.map((r, i) => (
          <li key={i} className={`rchip ${LEVEL[r.level].cls}`}>
            <r.Icon size={15} /><span>{r.text}</span>
            <button type="button" className="chip-tip has-tip tip-btn" data-tip={r.tip} aria-label={r.tip}><I.Info size={13} /></button>
          </li>
        ))}
      </ul>
    </div>
  )
}

// ------------------------------------------------------------------ side panel

function Windows({ plan, idx, setIdx, t }) {
  if (!plan.windows.length) return <p className="muted">{t('no_windows')}</p>
  const go = (w) => setIdx(nearestHour(plan.hours, w.best))
  return (
    <ol className="wins">
      {plan.windows.slice(0, 3).map((w, k) => {
        const sel = idx === nearestHour(plan.hours, w.best)
        const r = w.reasons.map((x) => reasonView(x, t))
        return (
          <li key={w.start} className={`win ${sel ? 'sel' : ''}`}>
            <button onClick={() => go(w)} aria-pressed={sel}>
              <span className="win-rank num">{k + 1}</span>
              <span className="win-main">
                <span className="win-time num">{fmtTime(w.best)}</span>
                <span className="win-range">{plan.step_hours === 3 ? `${fmtDay(w.start)} ` : ''}{fmtTime(w.start)}–{fmtTime(w.end)}</span>
                <span className={`win-fit ${w.fits ? 'ok' : ''}`}>{w.fits ? <I.Check size={13} /> : <I.Alert size={13} />}{t(w.fits ? 'fits' : 'not_fits')}</span>
                <span className="win-why">{r[0]?.text}</span>
              </span>
              <LevelBadge level={w.level} t={t} />
            </button>
          </li>
        )
      })}
    </ol>
  )
}

function Brief({ plan, t, setIdx }) {
  const b = plan.brief
  const jump = (iso) => setIdx(nearestHour(plan.hours, iso))
  return (
    <div className="brief">
      {b.stretches?.length > 0 && (
        <div>
          <div className="sub-h">{t('watch')}</div>
          <ul className="stretches">
            {b.stretches.slice(0, 6).map((s, i) => (
              <li key={i}>
                <span className={`st-ico ${s.level === 'high' ? 'lv-avoid' : 'lv-caution'}`}>{s.level === 'closure' ? <I.Snow size={14} /> : s.level === 'fog' ? <I.Fog size={14} /> : <I.Ice size={14} />}</span>
                <span>
                  <b>{s.whole_route ? `${t('whole_route')} · ${s.to_km} km` : s.label || t('km', { a: s.from_km.toFixed(1), b: s.to_km.toFixed(1) })}</b>
                  <span className="muted"> · {s.closure_day ? `${s.closure_day.early ? fmtDay(s.closure_day.early) : '—'} – ${s.closure_day.expected ? fmtDay(s.closure_day.expected) : '—'}` :
                    s.clears_for_departures_from ? t('watch_until', { time: fmtTime(s.clears_for_departures_from) }) : t('watch_all_day')}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <dl className="facts-grid">
        {b.plan_b && <><dt>{t('plan_b')}</dt><dd><button className="link num" onClick={() => jump(b.plan_b)}>{plan.step_hours === 3 ? fmtDay(b.plan_b) + ' ' : ''}{fmtTime(b.plan_b)}</button></dd></>}
        {b.return?.leave_by && <><dt>{t('back_by')}</dt><dd><Num tip={t('tip_ice')}>{fmtTime(b.return.leave_by)}</Num>
          {b.return.ice_returns && <span className="muted"> · {t('ice_returns', { time: fmtTime(b.return.ice_returns.t) })}</span>}</dd></>}
        {b.move_by && <><dt>{t('move_by')}</dt><dd><Num tip={t('tip_closure')}>{fmtDay(b.move_by)}</Num></dd></>}
        {b.deadline && <><dt>{t('deadline')}</dt><dd className="num">{fmtDay(b.deadline)}</dd></>}
      </dl>
      {plan.trip.type === 'school_bus' && <a className="link-row" href="#photo"><I.Camera size={16} /> {t('photo_link')}</a>}
    </div>
  )
}

function Share({ text, sent, t }) {
  const l = shareLinks(text)
  return (
    <div className="share">
      <div className="sub-h">{t('after_approve')}</div>
      <div className="share-row">
        <a className="btn" href={l.sms}><I.Chat size={16} /> {t('sms')}</a>
        <a className="btn" href={l.whatsapp} target="_blank" rel="noreferrer"><I.Message size={16} /> {t('whatsapp')}</a>
      </div>
      {sent && <p className="hint"><I.Mail size={14} /> {t('email_sent')}</p>}
    </div>
  )
}

function LiveReports({ plan, reports, onReport, onConfirm, busy, t }) {
  const kind = plan.trip.type === 'mountain_drive' ? 'skid' : plan.trip.type === 'maternal_move' ? 'closure' : 'fog'
  const label = { fog: 'report_here', skid: 'report_ice', closure: 'report_closure' }[kind]
  return (
    <div className="live-rep">
      <div className="live-head">
        <span className="sub-h"><I.Flag size={14} /> {t('live_layer')}</span>
        <button className="btn sm" disabled={busy} onClick={() => onReport(kind)}>{busy ? <span className="spin" /> : <I.Pin size={15} />} {t(label)}</button>
      </div>
      {reports.length > 0 && (
        <ul className="pins">
          {reports.map((r) => (
            <li key={r.id}>
              <span className={`pin-dot ${r.state}`} />
              <span><b>{r.kind}</b> · {t('min_ago', { n: r.age_min })} · {r.where ? `km ${r.where.km.toFixed(1)}` : ''}</span>
              {r.state === 'confirmed' ? <span className="tag ok">{t('confirmed')}</span>
                : <button className="btn xs" onClick={() => onConfirm(r.id)}>{t('confirm')}</button>}
            </li>
          ))}
        </ul>
      )}
      <p className="hint">{t('report_note')}</p>
    </div>
  )
}

function Journey({ trip, t }) {
  const [j, setJ] = useState(null)
  const load = useCallback(() => api(`/trips/${trip.id}/journey`).then(setJ).catch(() => {}), [trip.id])
  useEffect(() => { load() }, [load])
  useEffect(() => {
    if (j?.status !== 'started') return undefined
    const id = setInterval(load, 10000)
    return () => clearInterval(id)
  }, [j?.status, load])
  const start = async () => {
    const pos = await new Promise((res) => {
      if (!navigator.geolocation) return res(null)
      navigator.geolocation.getCurrentPosition((p) => res(p.coords), () => res(null), { timeout: 4000 })
    })
    setJ(await api(`/trips/${trip.id}/start`, { method: 'POST', body: { ...(pos ? { lat: pos.latitude, lon: pos.longitude } : {}), ...(DEMO ? { check_in_minutes: 1 } : {}) } }))
  }
  const arrived = async () => setJ(await api(`/trips/${trip.id}/arrived`, { method: 'POST', body: {} }))
  return (
    <div className="journey">
      {j?.status === 'started' ? (
        <>
          <p className="hint"><I.Clock size={14} /> {t('overdue_set', { time: fmtTime(j.check_at) })}</p>
          <button className="btn primary block" onClick={arrived}><I.Check size={16} /> {t('arrived')}</button>
        </>
      ) : (
        <>
          {j?.status === 'overdue' && <div className="alert error"><I.Alert size={16} /><div>{t('overdue_fired')}</div></div>}
          <button className="btn block" onClick={start}><I.Play size={16} /> {t('start_trip')}</button>
        </>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ screen

export default function Plan({ tripId, initialPhase }) {
  const { t } = useT()
  const [phase, setPhase] = useState(initialPhase || 'evening')
  const [live, setLive] = useState(false)
  const [plan, setPlan] = useState(null)
  const [err, setErr] = useState(null)
  const [idx, setIdx] = useState(0)
  const [reports, setReports] = useState([])
  const [hold, setHold] = useState(null)
  const [approved, setApproved] = useState(null)
  const [busy, setBusy] = useState(false)

  const q = live ? '' : `?demo=1${phase === 'recheck' ? '&phase=recheck' : ''}`
  const load = useCallback(async () => {
    setErr(null)
    try {
      const p = await api(`/trips/${tripId}/plan${q}`)
      setPlan(p)
      setIdx(nearestHour(p.hours, p.windows[0]?.best))
      setApproved(p.card.status === 'approved' ? p.card : null)
      cardsChanged()
    } catch (e) { setErr(e.message) }
  }, [tripId, q])
  useEffect(() => { setPlan(null); setHold(null); load() }, [load])

  const at = plan?.mode === 'live' ? null : plan?.at
  const loadReports = useCallback(async () => {
    if (!plan) return
    const qs = `trip_id=${tripId}${at ? `&at=${encodeURIComponent(at)}&demo=1` : ''}`
    setReports(await api(`/reports?${qs}`).catch(() => []))
  }, [plan, tripId, at])
  useEffect(() => { loadReports() }, [loadReports])

  const report = async (kind) => {
    setBusy(true)
    try {
      // On the phone this is where you are; in the replay, a point on the route.
      const mid = plan.route[Math.floor(plan.route.length / 2)]
      const pt = plan.trip.type === 'maternal_move' ? [plan.brief.stretches[0].lat, plan.brief.stretches[0].lon] : [mid[0] + 0.0003, mid[1] + 0.0003]
      const r = await api('/reports', { method: 'POST', body: { lat: pt[0], lon: pt[1], kind, trip_id: tripId, ...(at ? { at, demo: true } : {}) } })
      const mine = r.affected.find((a) => a.trip_id === tripId)
      if (mine) {
        const cards = await api('/cards?limit=40')
        setHold(cards.find((c) => c.id === mine.card_id) || null)
        setApproved(null)
        cardsChanged()
      }
      await loadReports()
    } catch (e) { setErr(e.message) }
    setBusy(false)
  }
  const confirm = async (id) => {
    const r = await api(`/reports/${id}/confirm`, { method: 'POST', body: { by: localStorage.getItem('ws.approver') || 'person in charge', ...(at ? { at, demo: true } : {}) } }).catch(() => null)
    const mine = r?.affected.find((a) => a.trip_id === tripId)
    if (mine) {
      const cards = await api('/cards?limit=40')
      setHold(cards.find((c) => c.id === mine.card_id) || hold)
    }
    loadReports()
  }

  const hour = plan?.hours[idx]
  // Tell the SOS sheet where and when we are, so in a replay it uses a point on this road at the selected hour.
  useEffect(() => {
    if (!plan) return
    const mid = plan.route[Math.floor(plan.route.length / 2)]
    window.dispatchEvent(new CustomEvent('ws:plan', { detail: { trip: tripId, replay: plan.mode !== 'live', point: [mid[0], mid[1]], sosAt: hour?.t } }))
  }, [plan, hour, tripId])
  const TripIcon = TRIP_ICON[plan?.trip.type] || I.Route
  const card = hold || plan?.card
  const c = plan?.constraint || {}
  const constraint = c.arrive_by ? t('constraint_arrive', { v: c.arrive_by }) : c.back_by ? t('constraint_back', { v: c.back_by })
    : c.deadline ? t('constraint_deadline', { v: fmtDay(c.deadline) }) : c.deadline_days != null ? t('constraint_deadline', { v: fmtDay(plan.brief.deadline) }) : null

  if (err && !plan) return <div className="wrap"><ErrorBox error={err} onRetry={load} /></div>
  if (!plan) return <div className="wrap"><Working title={t('loading_plan')}>{t('loading_plan_sub')}</Working></div>

  return (
    <div className="plan">
      <div className="plan-head wrap">
        <div className="ph-title">
          <span className="ph-ico"><TripIcon size={22} /></span>
          <div>
            <h1>{plan.trip.name}</h1>
            <div className="ph-meta">
              <span>{plan.trip.person}</span>
              {constraint && <span className="tag"><I.Flag size={13} /> {constraint}</span>}
              {plan.mode !== 'live'
                ? <span className="tag replay" title={t('replay_hint', { when: `${fmtDay(plan.at)} ${fmtTime(plan.at)}` })}><I.Play size={12} /> {t('replay_badge')} · {fmtDay(plan.at)} {fmtTime(plan.at)}</span>
                : <span className="tag live"><span className="pulse" /> {t('live_badge')}{plan.wx_fetched_at ? ` · ${t('wx_from', { t: fmtTime(plan.wx_fetched_at * 1000) })}` : ''}</span>}
              {plan.seen_in_training && <span className="tag training"><I.Info size={12} /> {t('in_training')}</span>}
            </div>
            {plan.seen_in_training && <p className="hint training-note">{t('in_training_hint')}</p>}
          </div>
        </div>
        <div className="ph-ctl">
          {plan.trip.type === 'school_bus' && !live && (
            <div className="seg" role="group" aria-label="Plan time">
              <button className={phase === 'evening' ? 'on' : ''} onClick={() => setPhase('evening')}>{t('evening')}</button>
              <button className={phase === 'recheck' ? 'on' : ''} onClick={() => setPhase('recheck')}>{t('recheck')}</button>
            </div>
          )}
          {!DEMO && (
            <div className="seg" role="group" aria-label="Replay or live">
              <button className={!live ? 'on' : ''} onClick={() => setLive(false)}>{t('replay_badge')}</button>
              <button className={live ? 'on' : ''} onClick={() => setLive(true)}>{t('live_badge')}</button>
            </div>
          )}
        </div>
      </div>

      {plan.changed && (
        <div className="wrap"><div className="changed" role="status">
          <I.Refresh size={18} />
          <div><b>{t('changed_title', { time: fmtTime(plan.changed.now.at) })}</b>
            <span>{t('changed_body', { before: plan.changed.before.headline, now: plan.changed.now.headline })}</span></div>
        </div></div>
      )}
      {hold && <div className="wrap"><div className="changed hold" role="status"><I.Flag size={18} /><div><b>{t('hold_from_report')}</b><span>{hold.headline}</span></div></div></div>}
      {err && <div className="wrap"><ErrorBox error={err} /></div>}

      <div className="plan-grid wrap">
        <section className="plan-main" aria-label="Map and hours">
          <div className="map-card">
            <RouteMap plan={plan} hour={hour} reports={reports} />
            <div className="map-legend" aria-hidden="true">
              <span><i style={{ background: COLOR.avoid, height: WEIGHT.avoid - 1 }} />{t('level_avoid')}</span>
              <span><i style={{ background: COLOR.caution, height: WEIGHT.caution - 1 }} />{t('level_caution')}</span>
              <span><i style={{ background: COLOR.go, height: WEIGHT.go - 1 }} />{t('level_go')}</span>
            </div>
          </div>
          <Strip plan={plan} idx={idx} setIdx={setIdx} t={t} />
          {hour && <HourDetail plan={plan} hour={hour} t={t} />}
        </section>

        <aside className="plan-side sheet" aria-label="Plan">
          <div className="sheet-grip" aria-hidden="true" />
          <section className="panel">
            <h2 className="panel-h">{t('windows')}</h2>
            <Windows plan={plan} idx={idx} setIdx={setIdx} t={t} />
          </section>
          <section className="panel">
            <h2 className="panel-h">{t('brief')}</h2>
            <Brief plan={plan} t={t} setIdx={setIdx} />
          </section>
          <section className="panel">
            <h2 className="panel-h">{t('card_title')}</h2>
            <p className="hint"><I.UserCheck size={14} /> {t('contacts')}: {plan.trip.contacts.map((x) => x.label).join(' · ')}</p>
            <DecisionCard key={card.id} card={card} audience={AUDIENCE[plan.trip.type]} onApproved={setApproved} />
            {approved?.sent_message && <Share text={approved.sent_message.message} sent={approved.sent} t={t} />}
          </section>
          <section className="panel">
            <LiveReports plan={plan} reports={reports} onReport={report} onConfirm={confirm} busy={busy} t={t} />
            <Journey trip={plan.trip} t={t} />
          </section>
        </aside>
      </div>
    </div>
  )
}

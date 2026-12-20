import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, cardsChanged } from '../api.js'
import { useT } from '../i18n.js'
import DecisionCard from '../components/DecisionCard.jsx'
import { ErrorBox, Working } from '../components/ui.jsx'
import { LEVEL, lvOf, SEG, TRIP_ICON, nearestHour, reasonView, sameHour, shareLinks } from '../lib/plan.js'
import { fmtDay, fmtTime } from '../lib/time.js'
import { DEMO, PRESENT, hashParams, hourIndex } from '../lib/demo.js'
import * as I from '../components/icons.jsx'

// Risk colours, ordered light to dark so the order survives colour blindness and greyscale print
// (validated: worst colour-blind separation dE 18). Line weight is the second cue on the map.
import { COLOR, WEIGHT } from '../lib/colors.js'
// Leaflet (about 150 KB) loads in its own chunk after the strip and windows are on screen.
import MapStage from '../components/MapStage.jsx'
import { Fleet, WaysToGo } from '../components/WaysToGo.jsx'
import Advisor from '../components/Advisor.jsx'
import { conditionsFor, fx } from '../lib/atmosphere.js'
const AUDIENCE = { school_bus: 'parents', fog_drive: 'family', mountain_drive: 'family', maternal_move: 'family' }

/** A number with its reason and source, readable on hover, focus and by screen readers. */
export function Num({ children, tip, text, className = '' }) {
  if (!tip) return <span className={`num ${className}`}>{children}</span>
  const said = text ?? (typeof children === 'string' ? children : '')
  // A real button: focusable, announced with its explanation, and the tooltip shows on hover or focus.
  return <button type="button" className={`num has-tip tip-btn ${className}`} data-tip={tip} aria-label={`${said}. ${tip}`}>{children}</button>
}

// "21 Jan 08:00 – 23 Jan 05:00" when a window crosses days; "08:00–11:00" on one day.
function winRange(a, b, multi) {
  const sameDay = fmtDay(a) === fmtDay(b)
  if (!multi && sameDay) return `${fmtTime(a)}–${fmtTime(b)}`
  return sameDay ? `${fmtDay(a)} ${fmtTime(a)}–${fmtTime(b)}` : `${fmtDay(a)} ${fmtTime(a)} – ${fmtDay(b)} ${fmtTime(b)}`
}
// "23 Jan" when both ends are the same day, otherwise "23 Jan – 25 Jan".
function dayRange(a, b) {
  if (!a && !b) return '—'
  if (!a || !b || fmtDay(a) === fmtDay(b)) return fmtDay(a || b)
  return `${fmtDay(a)} – ${fmtDay(b)}`
}

// "Strong signal until 10:00, weaker signal until 12:00": one wording on the card, the options and the brief.
function signalText(o, t) {
  let s = t('sig_strong', { time: fmtTime(o.strong_until) })
  if (o.weak_until) s += t(o.outlook_ends ? 'sig_weak_stop' : 'sig_weak', { time: fmtTime(o.weak_until) })
  return s
}

function LevelBadge({ level, t, big }) {
  const L2 = LEVEL[level]
  return <span className={`lv ${L2.cls} ${big ? 'lv-big' : ''}`}><L2.Icon size={big ? 16 : 13} />{t(L2.key)}</span>
}

// ------------------------------------------------------------------ map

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
          {['avoid', 'caution', 'go', ...(hours.some((h) => lvOf(h) === 'not_covered') ? ['not_covered'] : [])].map((l) => <LevelBadge key={l} level={l} t={t} />)}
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
            const Ico = LEVEL[lvOf(h)].Icon
            return (
              <button key={h.t} tabIndex={-1} className={`cell ${LEVEL[lvOf(h)].cls} ${i === idx ? 'sel' : ''} ${h.in_window === false ? 'out' : ''}`} onClick={() => setIdx(i)}>
                <span className="bar">{lvOf(h) !== 'go' && <Ico size={11} />}</span>
              </button>
            )
          })}
        </div>
        <input className="strip-range" type="range" min={0} max={hours.length - 1} step={1} value={idx}
          onChange={(e) => setIdx(Number(e.target.value))} onPointerUp={snap}
          aria-label={t('at_hour')} aria-valuetext={`${label(hours[idx])}, ${t(LEVEL[lvOf(hours[idx])].key)}${hours[idx].in_window === false ? `, ${t('outside_window')}` : ''}`} />
        <div className="ticks" aria-hidden="true">
          {hours.map((h, i) => {
            // Multi-day plans: one tick per day (date only); same-day plans: every 3 hours.
            const every = step === 3 ? 8 : 3
            return <span key={h.t}>{i % every === 0 ? (step === 3 ? fmtDay(h.t) : fmtTime(h.t)) : ''}</span>
          })}
        </div>
      </div>
      <p className="hint">{t('strip_hint')}{hours.some((h) => h.in_window === false) ? ` ${t('strip_out_hint')}` : ''}</p>
    </div>
  )
}

function HourDetail({ plan, hour, t }) {
  const step = plan.step_hours
  const reasons = hour.reasons.map((r) => reasonView(r, t))
  const main = reasons.find((r) => r.big)
  return (
    <div className={`hour-detail ${LEVEL[lvOf(hour)].cls}`} aria-live="polite">
      <div className="hd-time">
        <span className="hd-label">{t('at_hour')}</span>
        <span className="hd-big num">{fmtTime(hour.t)}</span>
        <span className="hd-sub">{step === 3 ? fmtDay(hour.t) + ' · ' : ''}{t('arrive', { time: fmtTime(hour.arrive) })}</span>
      </div>
      {hour.in_window === false && <div className="hd-out"><I.Clock size={14} /> {t('outside_window')}</div>}
      <div className="hd-main">
        <LevelBadge level={lvOf(hour)} t={t} big />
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

function NoLowRisk({ plan, setIdx, t }) {
  const m = plan.brief?.must_go
  const opt = (o) => {
    switch (o.code) {
      case 'shift_window': return <>{t('opt_shift2', { signal: o.strong_until ? signalText(o, t) : '', time: `${plan.step_hours === 3 ? fmtDay(o.t) + ' ' : ''}${fmtTime(o.t)}`, arrive: fmtTime(o.arrive) })}{' '}
        <button className="link" onClick={() => setIdx(nearestHour(plan.hours, o.t))}>{t('opt_see')}</button></>
      case 'slow_named': return t('opt_slow_named', { list: o.stretches.filter((x) => x.from_km != null).map((x) => `km ${x.from_km.toFixed(1)}–${x.to_km.toFixed(1)}`).join(', ') })
      case 'alt_road': return t('opt_alt', { road: o.road })
      default: return t(`opt_${o.code}`)
    }
  }
  return (
    <div className="no-low-risk alert-card" role="alert">
      <div className="nlr-top">
        <span className="nlr-ico" aria-hidden="true"><I.Alert size={22} /></span>
        <div>
          <p className="nlr-h">{plan.infeasible ? t('infeasible') : t('no_low_risk')}</p>
          {plan.options?.length > 0 && <p className="nlr-lead">{t('opts_lead')}</p>}
        </div>
      </div>
      {m && <p className="nlr-must"><I.Siren size={16} /> {t('must_go', { time: fmtTime(m.t), arrive: fmtTime(m.arrive) })}</p>}
      {plan.options?.length > 0 && (
        <ol className="nlr-opts">{plan.options.map((o, i) => <li key={i}><span className="nlr-n num" aria-hidden="true">{i + 1}</span><span>{opt(o)}</span></li>)}</ol>
      )}
    </div>
  )
}

function Windows({ plan, idx, setIdx, t }) {
  if (plan.no_low_risk || plan.infeasible) return <NoLowRisk plan={plan} setIdx={setIdx} t={t} />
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
                <span className="win-range">{winRange(w.start, w.end, plan.step_hours === 3)}</span>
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
                  <span className="muted"> · {s.closure_day ? dayRange(s.closure_day.early, s.closure_day.expected) :
                    s.strong_until ? signalText(s, t) :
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
  const { t, lang } = useT()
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
      // A deep link can pick the hour: ?hour=07:00, or the first time of ?compare=07:00,12:30.
      const hp = hashParams()
      const asked = hourIndex(p.hours, hp.get('hour') || (hp.get('compare') || '').split(',')[0])
      setIdx(asked >= 0 ? asked : nearestHour(p.hours, p.windows[0]?.best || p.brief?.must_go?.t || p.hours.find((h) => h.in_window)?.t))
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
  // The backdrop effects follow the selected hour's own forecast (snowfall, fog, frost).
  useEffect(() => { fx.setConditions(hour ? conditionsFor(hour, plan.trip.type) : null) }, [hour, plan])
  useEffect(() => () => fx.setConditions(null), [])
  // Demo steps point at one part of the plan (#plan/<id>?at=fleet|play|ways): scroll to it once it has rendered.
  useEffect(() => {
    const hp = hashParams()
    const at = hp.get('focus') || hp.get('at')
    const sel = { fleet: '.panel.fleet', play: '.player', ways: '.panel.ways', map: '.map-stage', strip: '.strip-wrap',
      ask: '.advisor', card: '.panel.decide', report: '.panel.reports', windows: '.panel.windows', brief: '.panel.brief' }[at]
    if (!plan || !sel) return undefined
    let n = 0
    const id = setInterval(() => {
      const el = document.querySelector(sel)
      if (el || ++n > 20) { clearInterval(id); el?.scrollIntoView({ block: at === 'map' ? 'start' : 'center', behavior: PRESENT ? 'instant' : 'smooth' }) }
    }, 250)
    return () => clearInterval(id)
  }, [plan])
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
    <div className={`plan ${hashParams().get('focus') ? `focus-${hashParams().get('focus')}` : ''}`}>
      <div className="plan-head wrap">
        <div className="ph-title">
          <span className="ph-ico" style={{ viewTransitionName: `trip-${plan.trip.id}` }}><TripIcon size={22} /></span>
          <div>
            <h1>{plan.trip.name}</h1>
            <div className="ph-meta">
              <span>{plan.trip.person}</span>
              {constraint && <span className="tag"><I.Flag size={13} /> {constraint}</span>}
              {plan.mode !== 'live'
                ? <span className="tag replay" title={t('replay_hint', { when: `${fmtDay(plan.at)} ${fmtTime(plan.at)}` })}><I.Play size={12} /> {t('replay_badge')} · {fmtDay(plan.at)} {fmtTime(plan.at)}</span>
                : <span className="tag live"><span className="pulse" /> {t('live_badge')}{plan.wx_fetched_at ? ` · ${t('wx_from', { t: fmtTime(plan.wx_fetched_at * 1000) })}` : ''}</span>}
              {plan.seen_in_training && <span className="tag training"><I.Info size={12} /> {t('in_training')}</span>}
              {plan.trip.illustrative && <span className="tag illus" title={plan.trip.route_note}><I.Route size={12} /> {t('illustrative_tag')}</span>}
            </div>
            {plan.seen_in_training && <p className="hint training-note">{t('in_training_hint')}</p>}
            {plan.trip.history && (
              <p className="hint history-note"><I.Alert size={14} /> {t('history_label')}: {plan.trip.history.text}{' '}
                <a href={plan.trip.history.url} target="_blank" rel="noreferrer">{plan.trip.history.source}</a></p>
            )}
          </div>
        </div>
        <div className="ph-ctl">
          {['school_bus', 'fog_drive'].includes(plan.trip.type) && !live && (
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

      <div className="wrap"><Advisor plan={plan} q={q} t={t} lang={lang} onPick={setIdx} /></div>

      <div className="plan-grid wrap">
        <section className="plan-main" aria-label="Map and hours">
          <MapStage plan={plan} hour={hour} reports={reports} q={q} setIdx={setIdx} t={t} />
          <Strip plan={plan} idx={idx} setIdx={setIdx} t={t} />
          {hour && <HourDetail plan={plan} hour={hour} t={t} />}
        </section>

        <aside className="plan-side sheet" aria-label="Plan">
          <div className="sheet-grip" aria-hidden="true" />
          <section className="panel windows">
            <h2 className="panel-h">{t('windows')}</h2>
            <Windows plan={plan} idx={idx} setIdx={setIdx} t={t} />
          </section>
          {plan.trip.along?.length > 1 && (
            <section className="panel along">
              <h2 className="panel-h">{t('along_title')}</h2>
              <ol className="along-list">
                {plan.trip.along.map((p) => <li key={p.name + p.km}><span className="num">km {p.km}</span> {p.name}</li>)}
              </ol>
              <p className="hint">{t('along_src')}</p>
            </section>
          )}
          <Fleet plan={plan} q={q} t={t} />
          <WaysToGo plan={plan} hour={hour} q={q} t={t} />
          <section className="panel brief">
            <h2 className="panel-h">{t('brief')}</h2>
            <Brief plan={plan} t={t} setIdx={setIdx} />
          </section>
          <section className="panel decide">
            <h2 className="panel-h">{t('card_title')}</h2>
            <p className="hint"><I.UserCheck size={14} /> {t('contacts')}: {plan.trip.contacts.map((x) => x.label).join(' · ')}</p>
            <DecisionCard key={card.id} card={card} audience={AUDIENCE[plan.trip.type]} onApproved={setApproved} />
            {approved?.sent_message && <Share text={approved.sent_message.message} sent={approved.sent} t={t} />}
          </section>
          <section className="panel reports">
            <LiveReports plan={plan} reports={reports} onReport={report} onConfirm={confirm} busy={busy} t={t} />
            <Journey trip={plan.trip} t={t} />
          </section>
        </aside>
      </div>
    </div>
  )
}

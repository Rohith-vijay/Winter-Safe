import React, { useEffect, useRef, useState } from 'react'
import { api } from '../api.js'
import { fmtTime } from '../lib/time.js'
import * as I from './icons.jsx'

// 'Ask Winter Safe': the traveller describes their situation; the engine picks the departure and way to go with
// the lowest Winter Risk Index in their window. AI (when on) only reads the words and words the answer, and the
// server checks every number it writes. See backend/winter_safe/advisor.py.
const ICON = { car: I.Route, bus: I.Bus, two_wheeler: I.Route, train: I.Route }
const band = (n) => (n >= 60 ? 'avoid' : n >= 30 ? 'caution' : 'go')

export default function Advisor({ plan, q, t, lang, onPick }) {
  // Demo step 8 (#plan/...?ask=1) opens with the school-bus sentence filled in and asked.
  const demoAsk = new URLSearchParams(window.location.hash.split('?')[1] || '').get('ask') === '1'
  const [text, setText] = useState(demoAsk ? t('adv_demo') : '')
  const [busy, setBusy] = useState(false)
  // On phones the panel starts as one line, so the strip and map stay on the first screen.
  const [open, setOpen] = useState(() => demoAsk || !window.matchMedia?.('(max-width: 640px)').matches)
  const [res, setRes] = useState(null)
  const [err, setErr] = useState(null)
  const chips = t(`adv_chips_${plan.trip.type}`).split('|')

  const ask = async (words) => {
    const w = (words ?? text).trim()
    if (!w) return
    setBusy(true); setErr(null)
    try {
      setRes(await api(`/trips/${plan.trip.id}/advise${q}`, { method: 'POST', body: { text: w, lang } }))
    } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  const box = useRef(null)
  useEffect(() => {
    if (!demoAsk) return
    box.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    ask(t('adv_demo'))
  }, [demoAsk])  // eslint-disable-line react-hooks/exhaustive-deps
  const add = (c) => { const v = text ? `${text.replace(/[,\s]+$/, '')}, ${c}` : c; setText(v) }
  const s = res?.situation
  const best = res?.best
  const pick = (iso) => {
    const i = plan.hours.findIndex((h) => h.t === iso)
    if (i >= 0) onPick(i)
  }

  return (
    !open ? (
      <button type="button" className="adv-collapsed" onClick={() => setOpen(true)} aria-expanded="false">
        <span className="adv-orb" aria-hidden="true"><I.Sparkle size={16} /></span> {t('adv_open')} <I.Chevron size={16} />
      </button>
    ) :
    <section className="advisor" aria-labelledby="adv-h" ref={box}>
      <div className="adv-head">
        <span className="adv-orb" aria-hidden="true"><I.Sparkle size={18} /></span>
        <div>
          <h2 id="adv-h">{t('adv_title')}</h2>
          <p>{t('adv_lead')}</p>
        </div>
      </div>
      <form className="adv-ask" onSubmit={(e) => { e.preventDefault(); ask() }}>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={500}
          placeholder={t(`adv_ph_${plan.trip.type}`)} aria-label={t('adv_title')}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask() } }} />
        <button className="btn primary" disabled={busy || !text.trim()}>{busy ? <span className="adv-spin" aria-hidden="true" /> : <I.Arrow size={16} />} {t('adv_go')}</button>
      </form>
      <div className="adv-chips">
        {chips.map((c) => <button key={c} type="button" onClick={() => add(c)}>+ {c}</button>)}
      </div>
      {err && <p className="adv-err" role="alert">{err}</p>}

      {res && (
        <div className="adv-out" aria-live="polite">
          <div className="adv-understood">
            <span className="muted">{t('adv_understood')}</span>
            {s.mode && <span className="pill">{t(`mode_${s.mode}`)}</span>}
            {s.with.map((w) => <span key={w} className="pill">{t(`with_${w}`)}</span>)}
            {s.leave_after && <span className="pill">{t('adv_after', { t: s.leave_after })}</span>}
            {s.arrive_by && <span className="pill">{t('adv_by', { t: s.arrive_by })}</span>}
            {!s.mode && !s.with.length && !s.leave_after && !s.arrive_by && <span className="pill dim">{t('adv_nothing')}</span>}
          </div>

          {best ? (
            <div className="adv-best">
              <div className={`adv-ring ${band(best.index)}`} style={{ '--p': best.index }} aria-label={t('ways_index_aria', { n: best.index })}>
                <b className="num">{best.index}</b><small>{t('adv_index')}</small>
              </div>
              <div className="adv-best-main">
                <span className="kicker">{t('adv_best')}</span>
                <h3><span className="num">{fmtTime(best.depart)}</span> · {best.label}</h3>
                <p>{res.message.text}</p>
                <div className="row">
                  <button className="btn sm" type="button" onClick={() => pick(best.hour)}><I.Route size={14} /> {t('adv_show')}</button>
                  <span className={`adv-src ${res.message.source}`}>{res.message.source === 'bedrock' ? t('adv_src_ai') : t('adv_src_tpl')}</span>
                </div>
              </div>
            </div>
          ) : <p className="adv-empty">{res.facts[0]}</p>}

          {res.options?.length > 1 && (
            <ol className="adv-opts">
              {res.options.map((o) => {
                const Ico = ICON[o.mode] || I.Route
                return (
                  <li key={o.mode + o.depart}>
                    <button type="button" onClick={() => pick(o.hour)}>
                      <Ico size={16} />
                      <span className="adv-o-l">{o.label}</span>
                      <span className="num muted">{fmtTime(o.depart)}</span>
                      <span className={`adv-bar ${band(o.index)}`}><i style={{ width: `${o.index}%` }} /></span>
                      <b className="num">{o.index}</b>
                    </button>
                  </li>
                )
              })}
            </ol>
          )}
          {res.care?.length > 0 && <ul className="adv-care">{res.care.map((c) => <li key={c}><I.Info size={14} /> {c}</li>)}</ul>}
          {res.about && <p className="hint">{res.about}</p>}
        </div>
      )}
    </section>
  )
}

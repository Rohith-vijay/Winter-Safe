import React, { useEffect, useRef, useState } from 'react'
import { fx } from '../lib/atmosphere.js'
import { api } from '../api.js'
import { useT } from '../i18n.js'
import { shareLinks } from '../lib/plan.js'
import * as I from '../components/icons.jsx'

const KINDS = [['fog', I.Fog], ['skid', I.Ice], ['labour', I.Mother], ['breakdown', I.Alert], ['other', I.Siren]]

// Same wording as the server's /sos message, so "Tell my people" still works with no network.
function localMessage(kind, pos, lang, dial) {
  const en = { fog: 'Stopped in dense fog', skid: 'Vehicle skidded', labour: 'Labour has started', breakdown: 'Vehicle broke down', other: 'Emergency' }
  const hi = { fog: 'घने कोहरे में रुके हैं', skid: 'गाड़ी फिसल गई है', labour: 'प्रसव पीड़ा शुरू हो गई है', breakdown: 'गाड़ी खराब हो गई है', other: 'आपात स्थिति' }
  const time = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' })
  const where = pos ? `${pos[0].toFixed(5)}, ${pos[1].toFixed(5)} https://maps.google.com/?q=${pos[0].toFixed(5)},${pos[1].toFixed(5)}` : ''
  return lang === 'hi'
    ? `Winter Safe SOS: ${hi[kind]}। स्थान ${where} (${time})। अभी ${dial} पर कॉल कर रहे हैं।`
    : `Winter Safe SOS: ${en[kind]}. Location ${where} at ${time}. Calling ${dial} now.`
}

/** The floating red button on every screen, and the full-screen sheet it opens. */
export default function Sos({ tripId }) {
  const { t, lang } = useT()
  const [open, setOpen] = useState(false)
  useEffect(() => { fx.setSos(open); return () => fx.setSos(false) }, [open])   // no effects on the SOS screen
  const [kind, setKind] = useState(null)
  const [pos, setPos] = useState(null)
  const [locState, setLocState] = useState('idle')
  const [res, setRes] = useState(null)
  const ctx = useRef({})
  const closeBtn = useRef(null)

  // The plan screen says which replay time and road point we are on, so the demo is repeatable.
  useEffect(() => {
    const on = (e) => { ctx.current = e.detail || {} }
    window.addEventListener('ws:plan', on)
    return () => window.removeEventListener('ws:plan', on)
  }, [])

  useEffect(() => {
    if (!open) return undefined
    closeBtn.current?.focus()
    const esc = (e) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', esc)
    document.body.classList.add('locked')
    const c = ctx.current
    if (c.replay && c.point && c.trip === tripId) { setPos(c.point); setLocState('ok') }
    else if (navigator.geolocation) {
      setLocState('wait')
      navigator.geolocation.getCurrentPosition((p) => { setPos([p.coords.latitude, p.coords.longitude]); setLocState('ok') },
        () => { setLocState(c.point && c.trip === tripId ? 'ok' : 'off'); if (c.point && c.trip === tripId) setPos(c.point) }, { timeout: 6000, maximumAge: 60000 })
    } else setLocState('off')
    return () => { window.removeEventListener('keydown', esc); document.body.classList.remove('locked') }
  }, [open, tripId])

  useEffect(() => {
    if (!open || !kind || !pos) return
    setRes(null)
    const c = ctx.current
    api('/sos', { method: 'POST', body: { lat: pos[0], lon: pos[1], kind, ...(tripId ? { trip_id: tripId } : {}), ...(c.replay && c.trip === tripId && c.sosAt ? { at: c.sosAt, demo: true } : {}) } })
      .then(setRes).catch(() => setRes({ offline: true }))
  }, [open, kind, pos, tripId])

  const dial = kind === 'labour' ? '108' : '112'
  const msg = res?.message?.[lang] || (kind ? localMessage(kind, pos, lang, dial) : '')
  const links = shareLinks(msg)
  const steps = kind ? t(`do_${kind}`) : null

  return (
    <>
      <button className="sos-fab" onClick={() => { setOpen(true); setKind(null); setRes(null) }} aria-haspopup="dialog">
        <I.Siren size={20} /><span>{t('sos')}</span>
      </button>
      {open && (
        <div className="sos-sheet" role="dialog" aria-modal="true" aria-labelledby="sos-h">
          <div className="sos-inner">
            <div className="sos-top">
              <h2 id="sos-h"><I.Siren size={22} /> {t('sos_title')}</h2>
              <button ref={closeBtn} className="icon-btn" onClick={() => setOpen(false)} aria-label={t('close')}><I.Close size={20} /></button>
            </div>
            <p className="sos-first">{t('sos_call_first')}</p>
            <div className="calls">
              {(kind === 'labour' ? ['108', '112'] : ['112', '108']).map((n, i) => (
                <a key={n} className={`call ${i === 0 ? 'primary' : ''}`} href={`tel:${n}`}>
                  <I.Phone size={i === 0 ? 26 : 20} />
                  <span><b className="num">{t('call', { n })}</b><small>{t(n === '112' ? 'call_112' : 'call_108')}</small></span>
                </a>
              ))}
            </div>
            {typeof navigator !== 'undefined' && navigator.onLine === false && <p className="hint"><I.Info size={14} /> {t('offline')}</p>}

            <h3 className="sos-h3">{t('what_happened')}</h3>
            <div className="kinds" role="group" aria-label={t('what_happened')}>
              {KINDS.map(([k, Ico]) => (
                <button key={k} className={kind === k ? 'on' : ''} aria-pressed={kind === k} onClick={() => setKind(k)}><Ico size={18} />{t(`k_${k}`)}</button>
              ))}
            </div>

            {kind && (
              <div className="sos-body">
                <section className="sos-card do-now">
                  <h3>{t('do_now')}</h3>
                  <ol>{steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
                  <p className="hint">{t('sos_no_med')}</p>
                </section>

                <section className="sos-card">
                  <h3>{t('tell_people')}</h3>
                  <p className="sos-msg" lang={lang}>{msg}</p>
                  <div className="share-row">
                    <a className="btn" href={links.sms}><I.Chat size={16} /> {t('sms')}</a>
                    <a className="btn" href={links.whatsapp} target="_blank" rel="noreferrer"><I.Message size={16} /> {t('whatsapp')}</a>
                  </div>
                  <p className="hint">{locState === 'wait' ? t('locating') : locState === 'off' ? t('location_off') : t('tell_hint')}</p>
                </section>

                {res?.reachable_hospitals?.length > 0 && (
                  <section className="sos-card">
                    <h3>{t('hospitals')}</h3>
                    <ul className="hosp">
                      {res.reachable_hospitals.map((h) => (
                        <li key={h.name + h.lat} className={h.reachable ? '' : 'cut'}>
                          <span className="h-ico">{h.reachable ? <I.Hospital size={18} /> : <I.Ban size={18} />}</span>
                          <span className="h-main">
                            <b>{h.name}</b>
                            <span className="num">{t('straight', { km: h.straight_km })}</span>
                            <span className={`h-state ${h.reachable ? '' : 'bad'}`}>{t(h.reachable ? 'reachable' : 'not_reachable')} · {h.road_state}</span>
                          </span>
                          <a className="btn xs" href={`https://maps.google.com/?q=${h.lat},${h.lon}`} target="_blank" rel="noreferrer" aria-label={`${h.name}: map`}><I.Route size={14} /></a>
                        </li>
                      ))}
                    </ul>
                    <p className="hint">{res.source}</p>
                  </section>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}

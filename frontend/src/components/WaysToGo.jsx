import React, { useEffect, useState } from 'react'
import { api } from '../api.js'
import { fmtTime } from '../lib/time.js'
import * as I from './icons.jsx'

// Transport options for the selected departure, each with the Winter Risk Index (higher = more exposure).
// The index and its mode factors come from the server; this only shows them.
const ICON = { car: I.Route, bus: I.Bus, two_wheeler: I.Route, train: I.Route }

export function WaysToGo({ plan, hour, q, t }) {
  const [d, setD] = useState(null)
  useEffect(() => {
    if (!hour) return undefined
    let live = true
    const sep = q ? '&' : '?'
    api(`/trips/${plan.trip.id}/ways${q}${sep}t=${encodeURIComponent(hour.t)}`).then((x) => live && setD(x)).catch(() => live && setD(null))
    return () => { live = false }
  }, [plan.trip.id, hour?.t, q])
  if (!d?.options?.length) return null
  return (
    <section className="panel ways">
      <h2 className="panel-h">{t('ways_title')} <span className="muted ways-at">{t('ways_at', { time: fmtTime(d.at) })}</span></h2>
      <ol className="ways-list">
        {d.options.map((o, i) => {
          const Ico = ICON[o.mode] || I.Route
          const band = o.index == null ? 'nc' : o.index >= 60 ? 'avoid' : o.index >= 30 ? 'caution' : 'go'
          return (
            <li key={i} className="way">
              <span className="way-ico" aria-hidden="true"><Ico size={18} /></span>
              <div className="way-body">
                <div className="way-top">
                  <b>{o.label}</b>
                  {o.mode === 'train' && <span className="muted num"> {fmtTime(o.depart)}–{o.arrive_hm}</span>}
                  {o.times_verified === false && <span className="tag sm unverified">{t('ways_unverified')}</span>}
                </div>
                <p className="way-why">{o.reason}.</p>
                {o.note && <p className="hint">{o.note}{o.source ? ` ${t('ways_source')}: ${o.source}.` : ''}</p>}
              </div>
              {o.index == null
                ? <div className="wri nc"><span className="wri-nc">{t('level_not_covered')}</span></div>
                : <div className={`wri ${band}`} aria-label={t('ways_index_aria', { n: o.index })}>
                  <span className="wri-n num">{o.index}</span>
                  <span className="wri-bar" aria-hidden="true"><i style={{ width: `${o.index}%` }} /></span>
                </div>}
            </li>
          )
        })}
      </ol>
      {d.not_shown && <p className="hint">{d.not_shown}</p>}
      <p className="hint"><I.Info size={13} /> {t('ways_about')}</p>
    </section>
  )
}

export function Fleet({ plan, q, t, setTrip }) {
  const [d, setD] = useState(null)
  const site = plan.trip.site
  useEffect(() => {
    if (plan.trip.type !== 'school_bus' || !site) return
    const sep = q ? '&' : '?'
    api(`/fleet${q}${sep}site=${site}`).then(setD).catch(() => setD(null))
  }, [plan.trip.id, q, site])
  if (!d?.trips?.length || d.trips.length < 2) return null
  return (
    <section className="panel fleet">
      <h2 className="panel-h">{t('fleet_title', { n: d.trips.length })}</h2>
      <ul className="fleet-list">
        {d.trips.map((x) => (
          <li key={x.id} className={x.id === plan.trip.id ? 'on' : ''}>
            <a href={`#plan/${x.id}${q}`} aria-current={x.id === plan.trip.id ? 'page' : undefined}>
              <I.Bus size={16} />
              <span><b>{x.name}</b><span className="muted">{x.headline}</span></span>
              <span className={`tag sm act-${x.action}`}>{t(`act_${x.action}`)}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}

import React, { useState } from 'react'
import { tone, verb } from '../components/DecisionCard.jsx'
import { PageHead, Card, Empty, SkeletonCard } from '../components/ui.jsx'
import { cardsChanged } from '../api.js'
import { fmtDate, fmtTime } from '../lib/time.js'
import * as I from '../components/icons.jsx'
import { useT } from '../i18n.js'

const HAZARD = { school_bus: ['hz_fog', I.Fog], fog_drive: ['hz_fog', I.Fog], mountain_drive: ['hz_ice', I.Ice], maternal_move: ['hz_snow', I.Snow] }
const FILTERS = [['all', 'f_all'], ['school_bus', 'hz_fog'], ['mountain_drive', 'hz_ice'], ['maternal_move', 'hz_snow'], ['approved', 'f_approved']]

// The record of care taken: every proposal, the facts it rested on, who approved it and what was sent.
export default function Decisions({ cards }) {
  const { t } = useT()
  const [filter, setFilter] = useState('all')
  const [open, setOpen] = useState(null)
  const rows = (cards || []).filter((c) => filter === 'all' || c.profile === filter || (filter === 'school_bus' && c.profile === 'fog_drive') || (filter === 'approved' && c.status === 'approved'))
  const days = []
  for (const c of rows) {
    const d = fmtDate(c.created)
    if (!days.length || days[days.length - 1][0] !== d) days.push([d, []])
    days[days.length - 1][1].push(c)
  }

  return (
    <>
      <PageHead
        eyebrow={t('log_eyebrow')} icon={<I.Log size={14} />}
        title={t('log_title')}
        lead={t('log_lead')}
        chips={cards && <>
          <span className="chip">{t('log_n', { n: cards.length })}</span>
          <span className="chip">{t('log_n_ok', { n: cards.filter((c) => c.status === 'approved').length })}</span>
        </>}
        actions={<button className="btn" onClick={cardsChanged}><I.Refresh size={15} /> {t('refresh')}</button>}
      />

      <div className="row" style={{ marginBottom: 14 }}>
        <div className="segmented" role="group" aria-label={t('filter')}>
          {FILTERS.map(([k, v]) => <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{t(v)}</button>)}
        </div>
      </div>

      {cards === null && <SkeletonCard lines={6} />}
      {cards && rows.length === 0 && (
        <Empty icon={<I.Log size={26} />} title={t('log_empty')}>{t('log_empty_d')}</Empty>
      )}
      {rows.length > 0 && (
        <Card pad={false}>
          {days.map(([day, items]) => (
            <div key={day}>
              <div className="log-day">{day}</div>
              {items.map((c) => {
                const [hk, Icon] = HAZARD[c.profile] || [null, I.Info]
                const name = hk ? t(hk) : c.profile
                const isOpen = open === c.id
                return (
                  <div key={c.id} className="log-item" onClick={() => setOpen(isOpen ? null : c.id)} aria-expanded={isOpen}>
                    <span className="t">{fmtTime(c.created)}</span>
                    <span className="hz" title={name}><Icon /></span>
                    <div style={{ minWidth: 0 }}>
                      <div className="row" style={{ gap: 8 }}><span className={`badge ${tone(c.action)}`}>{verb(c.action, t)}</span><span className="hl">{c.headline}</span></div>
                      <div className="by">{c.status === 'approved'
                        ? <>{t('log_by', { who: c.approved_by, time: fmtTime(c.approved_at) })}{c.sent ? t('log_sent') : t('log_unsent')}</>
                        : t('log_waiting')} · {name}</div>
                    </div>
                    <span className="status">{c.status === 'approved'
                      ? <span className="badge go"><I.Check size={12} /> {t('st_approved')}</span>
                      : <span className="badge info">{t('st_proposed')}</span>}</span>
                    {isOpen && (
                      <div className="log-detail" onClick={(e) => e.stopPropagation()}>
                        <ul className="facts">{c.facts.map((f, i) => <li key={i}>{f}</li>)}</ul>
                        <div className="cannot"><I.EyeOff size={16} /><div><b>{t('log_cannot')}</b>{c.limits}</div></div>
                        {c.sent_message && <div className="phone"><div className="bubble">{c.sent_message.message}</div></div>}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          ))}
        </Card>
      )}
    </>
  )
}

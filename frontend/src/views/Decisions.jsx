import React, { useState } from 'react'
import { tone, verb } from '../components/DecisionCard.jsx'
import { PageHead, Card, Empty, SkeletonCard } from '../components/ui.jsx'
import { cardsChanged } from '../api.js'
import { fmtDate, fmtTime } from '../lib/time.js'
import * as I from '../components/icons.jsx'

const HAZARD = { school_bus: ['Fog', I.Fog], mountain_drive: ['Ice', I.Ice], maternal_move: ['Snow', I.Snow] }
const FILTERS = [['all', 'All'], ['school_bus', 'Fog'], ['mountain_drive', 'Ice'], ['maternal_move', 'Snow'], ['approved', 'Approved']]

// The record of care taken: every proposal, the facts it rested on, who approved it and what was sent.
export default function Decisions({ cards }) {
  const [filter, setFilter] = useState('all')
  const [open, setOpen] = useState(null)
  const rows = (cards || []).filter((c) => filter === 'all' || c.profile === filter || (filter === 'approved' && c.status === 'approved'))
  const days = []
  for (const c of rows) {
    const d = fmtDate(c.created)
    if (!days.length || days[days.length - 1][0] !== d) days.push([d, []])
    days[days.length - 1][1].push(c)
  }

  return (
    <>
      <PageHead
        eyebrow="Records" icon={<I.Log size={14} />}
        title="Decision log"
        lead="Every proposal, the facts behind it, who approved it and what was sent. Useful to schools and health offices, and for checking later how good the proposals were."
        chips={cards && <>
          <span className="chip"><b>{cards.length}</b> proposals</span>
          <span className="chip"><b>{cards.filter((c) => c.status === 'approved').length}</b> approved</span>
        </>}
        actions={<button className="btn" onClick={cardsChanged}><I.Refresh size={15} /> Refresh</button>}
      />

      <div className="row" style={{ marginBottom: 14 }}>
        <div className="segmented" role="group" aria-label="Filter">
          {FILTERS.map(([k, v]) => <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{v}</button>)}
        </div>
      </div>

      {cards === null && <SkeletonCard lines={6} />}
      {cards && rows.length === 0 && (
        <Empty icon={<I.Log size={26} />} title="Nothing logged yet">Proposals appear here as soon as they are made, approved or not.</Empty>
      )}
      {rows.length > 0 && (
        <Card pad={false}>
          {days.map(([day, items]) => (
            <div key={day}>
              <div className="log-day">{day}</div>
              {items.map((c) => {
                const [name, Icon] = HAZARD[c.profile] || [c.profile, I.Info]
                const isOpen = open === c.id
                return (
                  <div key={c.id} className="log-item" onClick={() => setOpen(isOpen ? null : c.id)} aria-expanded={isOpen}>
                    <span className="t">{fmtTime(c.created)}</span>
                    <span className="hz" title={name}><Icon /></span>
                    <div style={{ minWidth: 0 }}>
                      <div className="row" style={{ gap: 8 }}><span className={`badge ${tone(c.action)}`}>{verb(c.action)}</span><span className="hl">{c.headline}</span></div>
                      <div className="by">{c.status === 'approved'
                        ? <>Approved by <b>{c.approved_by}</b> at {fmtTime(c.approved_at)}{c.sent ? ' · sent' : ' · not delivered (no delivery set up)'}</>
                        : 'Awaiting approval'} · {name}</div>
                    </div>
                    <span className="status">{c.status === 'approved'
                      ? <span className="badge go"><I.Check size={12} /> Approved</span>
                      : <span className="badge info">Proposed</span>}</span>
                    {isOpen && (
                      <div className="log-detail" onClick={(e) => e.stopPropagation()}>
                        <ul className="facts">{c.facts.map((f, i) => <li key={i}>{f}</li>)}</ul>
                        <div className="cannot"><I.EyeOff size={16} /><div><b>What it could not see</b>{c.limits}</div></div>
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

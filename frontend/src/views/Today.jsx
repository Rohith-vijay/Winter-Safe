import React from 'react'
import { tone, verb } from '../components/DecisionCard.jsx'
import { Card, Skeleton } from '../components/ui.jsx'
import { go } from '../lib/nav.js'
import { fmtDay, fmtTime, schoolDeadlines, todayIST, until } from '../lib/time.js'
import * as I from '../components/icons.jsx'

// The three decisions, each with its decider and deadline: the core idea of the product.
const DECISIONS = [
  { id: 'school', profile: 'school_bus', Icon: I.Fog, title: 'School buses in fog', who: 'Transport in-charge', when: 'Decide by 6 am',
    empty: 'No outlook yet tonight. Run the 8 pm fog outlook or take the 6 am photo.' },
  { id: 'mountain', profile: 'mountain_drive', Icon: I.Ice, title: 'Mountain road ice', who: 'Driver or hotel', when: 'Decide before leaving',
    empty: 'No departure planned yet. Plan the day to find the hour with the fewest cold, shaded stretches.' },
  { id: 'snow', profile: 'maternal_move', Icon: I.Snow, title: 'Snowbound villages', who: 'Block Medical Officer', when: 'Decide before the road closes',
    empty: 'Open the case list to check who must move before snow closes the road.' },
]

const HOW = [
  ['Measure', 'One phone photo of marker boards at the school gate, at 6 am.'],
  ['Forecast', 'Fog model on airport history, terrain shade for every 50 m of road, snowfall at the pass.'],
  ['Decide', 'A card proposes go, wait, hold or move, with the facts, confidence and blind spots.'],
  ['Act', 'A named person approves; the message goes out in the reader\'s language and is logged.'],
]

const greeting = (now) => {
  const h = Number(new Date(now).toLocaleString('en-IN', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kolkata' }))
  return h < 5 ? 'Working late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

export default function Today({ cards, latest, now }) {
  const loading = cards === null
  const waiting = DECISIONS.filter((d) => latest[d.profile] && latest[d.profile].status !== 'approved').length
  const today = todayIST(now)
  const approvedToday = (cards || []).filter((c) => c.status === 'approved' && c.approved_at?.startsWith(today)).length
  const next = schoolDeadlines(now)[0]
  const recent = (cards || []).slice(0, 5)

  return (
    <>
      <section className="hero">
        <div className="eyebrow"><I.Today size={14} /> {new Date(now).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' })}</div>
        <h1>{greeting(now)}. {waiting ? `${waiting} decision${waiting > 1 ? 's' : ''} waiting for you.` : 'Nothing is waiting for approval.'}</h1>
        <p>Winter Safe turns fog, ice and snow into a concrete proposal before each deadline. You review it, approve it, and the right people hear it in their own language.</p>
        <div className="hero-stats">
          <div className="hero-stat"><div className="v">{loading ? '–' : waiting}</div><div className="k">waiting for approval</div></div>
          <div className="hero-stat"><div className="v">{loading ? '–' : approvedToday}</div><div className="k">approved today</div></div>
          <div className="hero-stat"><div className="v">{until(next.at, now)}</div><div className="k">until the {next.label}</div></div>
        </div>
      </section>

      <div className="tiles">
        {DECISIONS.map((d) => {
          const c = latest[d.profile]
          return (
            <button key={d.id} className="tile" onClick={() => go(d.id)}>
              <div className="tile-top">
                <span className="tile-ico"><d.Icon size={21} /></span>
                <div><h3>{d.title}</h3><div className="who">{d.who} · {d.when}</div></div>
              </div>
              {loading ? <div style={{ display: 'grid', gap: 8 }}><Skeleton w="35%" h={20} /><Skeleton /><Skeleton w="70%" /></div>
                : c ? (
                  <div style={{ display: 'grid', gap: 8 }}>
                    <span className={`badge ${tone(c.action)}`} style={{ justifySelf: 'start' }}>{verb(c.action)}</span>
                    <div className="headline">{c.headline}</div>
                  </div>
                ) : <div className="none">{d.empty}</div>}
              <div className="tile-foot">
                {c ? (c.status === 'approved'
                  ? <><I.Check size={15} style={{ color: 'var(--go)' }} /> Approved {c.approved_by ? `by ${c.approved_by}` : ''}</>
                  : <><span className="dot" style={{ background: 'var(--wait)' }} /> Awaiting approval · {fmtTime(c.created)}</>)
                  : <span>No proposal yet</span>}
                <span className="go-link">Open <I.Arrow size={15} /></span>
              </div>
            </button>
          )
        })}
      </div>

      <div className="section-title"><h2>How Winter Safe decides</h2></div>
      <Card pad={false}>
        <div className="how">
          {HOW.map(([t, d], i) => <div key={t}><div className="n">{i + 1}</div><h4>{t}</h4><p>{d}</p></div>)}
        </div>
      </Card>

      <div className="section-title">
        <h2>Recent activity</h2>
        <button className="btn sm ghost" onClick={() => go('decisions')}>Decision log <I.Arrow size={14} /></button>
      </div>
      <Card pad={false}>
        {loading ? <div className="card-body" style={{ display: 'grid', gap: 12 }}><Skeleton /><Skeleton /><Skeleton w="80%" /></div>
          : recent.length === 0 ? <div className="card-body hint">No proposals yet. They appear here as soon as one is made.</div>
          : recent.map((c) => (
            <div key={c.id} className="log-item" onClick={() => go('decisions')}>
              <span className="t">{fmtDay(c.created)}<br />{fmtTime(c.created)}</span>
              <span className="hz">{c.profile === 'school_bus' ? <I.Fog /> : c.profile === 'mountain_drive' ? <I.Ice /> : <I.Snow />}</span>
              <div style={{ minWidth: 0 }}>
                <div className="hl">{c.headline}</div>
                <div className="by">{c.status === 'approved' ? `Approved by ${c.approved_by}` : 'Awaiting approval'}</div>
              </div>
              <span className={`badge ${tone(c.action)} status`}>{verb(c.action)}</span>
            </div>
          ))}
      </Card>
    </>
  )
}

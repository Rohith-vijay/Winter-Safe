import React, { useEffect, useState } from 'react'
import { api, cardsChanged } from '../api.js'
import DecisionCard from '../components/DecisionCard.jsx'
import { PageHead, Card, ErrorBox, Note, SkeletonCard, useToast } from '../components/ui.jsx'
import { daysFromToday, fmtDay } from '../lib/time.js'
import * as I from '../components/icons.jsx'

const STATUSES = { listed: 'Listed', contacted: 'Contacted', transport_booked: 'Transport booked', moving: 'Moving', arrived: 'Arrived' }
const URGENCY = {
  now: ['stop', 'Move in 2 days'], this_week: ['wait', 'This week'], planned: ['info', 'Planned'],
  watch: ['info', 'Watch'], done: ['go', 'Arrived'],
}

// "Move by" as a person reads it. A date already past on an open case is shown as overdue, never hidden.
function MoveBy({ date, open }) {
  if (!date) return <span className="hint">–</span>
  const d = daysFromToday(date)
  const rel = d < 0 ? `overdue by ${-d} day${d === -1 ? '' : 's'}` : d === 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d} days`
  return <span className="when">{fmtDay(date + 'T12:00:00+05:30')}<small className={d < 0 && open ? 'overdue' : ''}>{rel}</small></span>
}

// Forecast snow at a pass against its closure threshold. The threshold is a placeholder until
// district officials confirm it, and the screen says so next to the number.
function Pass({ o }) {
  const pct = Math.min(100, (100 * o.forecast_snow_cm) / o.closure_cm)
  const day = o.closure_day.early
  return (
    <div className="pass">
      <div className="row between">
        <b style={{ fontSize: 14 }}>{o.name}</b>
        {day ? <span className="badge stop">Closure possible from {fmtDay(day + 'T12:00:00+05:30')}</span>
          : <span className="badge info">No closure in the {o.horizon_days}-day forecast</span>}
      </div>
      <div className="pass-bar"><div className={`fill ${pct >= 100 ? 'over' : ''}`} style={{ width: `${pct}%` }} /><span className="mark" title="Closure threshold" /></div>
      <div className="row between hint">
        <span><b className="num" style={{ color: 'var(--ink)' }}>{o.forecast_snow_cm} cm</b> forecast</span>
        <span>closes at {o.closure_cm} cm{o.threshold_confirmed ? '' : ' · placeholder, not yet confirmed locally'}</span>
      </div>
    </div>
  )
}

export default function Snow() {
  const toast = useToast()
  const [plan, setPlan] = useState(null)
  const [err, setErr] = useState(null)
  const [saving, setSaving] = useState(null)
  const load = () => { setErr(null); return api('/snow/plan').then((p) => { setPlan(p); cardsChanged() }).catch((e) => setErr(e.message)) }
  useEffect(() => { load() }, [])
  const update = async (id, status) => {
    setSaving(id); setErr(null)
    try {
      await api(`/snow/cases/${id}`, { method: 'PATCH', body: { status } }); await load()
      toast({ title: `${id}: ${STATUSES[status]}`, body: status === 'arrived' ? 'Case closed. Arrival confirmed.' : 'Case stays open until arrival is confirmed.' })
    } catch (e) { setErr(e.message) }
    setSaving(null)
  }

  const cases = plan?.cases || []
  const count = (u) => cases.filter((c) => c.urgency === u).length
  const overdue = cases.filter((c) => c.open && c.move_by && daysFromToday(c.move_by) < 0).length
  const outlooks = plan ? Object.values(plan.card.data?.outlooks || {}) : []

  return (
    <>
      <PageHead
        eyebrow="Snow · Snowbound villages" icon={<I.Snow size={14} />}
        title="Who must leave before snow closes the road?"
        lead="Each expected delivery is matched against the snowfall forecast at the pass that closes her road. A case stays open until the health worker confirms she has arrived."
        actions={<button className="btn" onClick={load}><I.Refresh size={15} /> Refresh forecast</button>}
      />

      <div className="layout">
        <div className="stack">
          <Note kind="synthetic" icon={<I.Alert size={17} />}><b>All records here are synthetic.</b> Villages are marked "(demo)". Closure thresholds are placeholders until confirmed with district officials.</Note>
          <ErrorBox error={err} onRetry={!plan ? load : undefined} />

          {!plan && !err && <><SkeletonCard lines={3} /><SkeletonCard lines={5} /></>}

          {plan && (
            <>
              <div className="stats">
                <div className="stat high"><div className="k">Move in 2 days</div><div className="v">{count('now')}</div></div>
                <div className="stat caution"><div className="k">Move this week</div><div className="v">{count('this_week')}</div></div>
                <div className="stat"><div className="k">Open cases</div><div className="v">{cases.filter((c) => c.open).length}</div></div>
                <div className={`stat ${overdue ? 'high' : ''}`}><div className="k">Past move-by date</div><div className="v">{overdue}</div></div>
              </div>

              <Card icon={<I.Snow size={17} />} title="Passes" sub="Forecast snowfall against the closure threshold">
                {outlooks.map((o) => <Pass key={o.road} o={o} />)}
              </Card>

              <Card icon={<I.UserCheck size={17} />} title="Expected deliveries" sub="Most urgent first · change status as the case moves" pad={false}>
                <div className="table-wrap">
                  <table className="cards-sm">
                    <thead><tr><th>Case</th><th>Urgency</th><th>Move by</th><th>Why</th><th>Status</th></tr></thead>
                    <tbody>{cases.map((c) => {
                      const [t, label] = URGENCY[c.urgency] || ['info', c.urgency]
                      return (
                        <tr key={c.case}>
                          <td data-label="Case">
                            <div className="case-id">
                              <span className={`case-av ${c.high_risk ? 'risk' : ''}`}>{c.case}</span>
                              <div><b>{c.village}</b>{c.high_risk && <div className="hint" style={{ color: 'var(--stop)' }}>High risk (doctor)</div>}</div>
                            </div>
                          </td>
                          <td data-label="Urgency"><span className={`badge ${t}`}>{label}</span></td>
                          <td data-label="Move by"><MoveBy date={c.move_by} open={c.open} /></td>
                          <td data-label="Why" style={{ color: 'var(--ink-3)', maxWidth: 240 }}>{c.why}</td>
                          <td data-label="Status">
                            <select className="select" value={c.status} disabled={saving === c.case} aria-label={`Status of ${c.case}`}
                              onChange={(e) => update(c.case, e.target.value)} style={{ minWidth: 160 }}>
                              {Object.entries(STATUSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                            </select>
                          </td>
                        </tr>
                      )
                    })}</tbody>
                  </table>
                </div>
              </Card>
            </>
          )}
        </div>

        <aside className="aside">
          {plan && <DecisionCard key={plan.card.id} card={plan.card} audience="ASHA workers and families" />}
        </aside>
      </div>
    </>
  )
}

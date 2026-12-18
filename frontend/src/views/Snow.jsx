import React, { useEffect, useState } from 'react'
import { api } from '../api.js'
import DecisionCard from '../components/DecisionCard.jsx'
import { ViewHead, ErrorBox, Loading, Note } from '../components/ui.jsx'
import * as I from '../components/icons.jsx'

const STATUSES = { listed: 'Listed', contacted: 'Contacted', transport_booked: 'Transport booked', moving: 'Moving', arrived: 'Arrived' }
const URGENCY = {
  now: ['stop', 'Move in 2 days'], this_week: ['wait', 'This week'], planned: ['info', 'Planned'],
  watch: ['info', 'Watch'], done: ['go', 'Arrived'],
}
const fmt = (d) => d && new Date(d + 'T00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })

// Forecast snow at each pass against the closure threshold. The threshold is a placeholder
// until district officials confirm it, and the UI says so next to the number.
function PassOutlook({ o }) {
  const pct = Math.min(100, (100 * o.forecast_snow_cm) / o.closure_cm)
  const day = o.closure_day.early
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <b style={{ fontSize: 14 }}>{o.name}</b>
        <span className="hint">{day ? `closure possible from ${fmt(day)}` : `no closure in the next ${o.horizon_days} days of forecast`}</span>
      </div>
      <div className="meter" style={{ height: 10, background: 'var(--soft-2)', borderRadius: 999, overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', background: pct >= 100 ? 'var(--stop)' : '#6b8fb5' }} />
      </div>
      <div className="hint">{o.forecast_snow_cm} cm forecast of {o.closure_cm} cm closure threshold{o.threshold_confirmed ? '' : ' (placeholder, not yet confirmed locally)'}</div>
    </div>
  )
}

export default function Snow() {
  const [plan, setPlan] = useState(null)
  const [err, setErr] = useState(null)
  const [saving, setSaving] = useState(null)
  const load = () => api('/snow/plan').then(setPlan).catch((e) => setErr(e.message))
  useEffect(() => { load() }, [])
  const update = async (id, status) => {
    setSaving(id); setErr(null)
    try { await api(`/snow/cases/${id}`, { method: 'PATCH', body: { status } }); await load() } catch (e) { setErr(e.message) }
    setSaving(null)
  }

  const cases = plan?.cases || []
  const count = (u) => cases.filter((c) => c.urgency === u).length
  const outlooks = plan ? Object.values(plan.card.data?.outlooks || {}) : []

  return (
    <>
      <ViewHead
        title="Who must leave before snow closes the road?"
        lead="Each expected delivery is matched against the snowfall forecast at the pass that closes her road. A case stays open until the health worker confirms she has arrived."
        chips={plan && <>
          <span className="chip"><b>{count('now')}</b> move in 2 days</span>
          <span className="chip"><b>{count('this_week')}</b> this week</span>
          <span className="chip"><b>{cases.filter((c) => c.open).length}</b> open cases</span>
        </>}
      />

      <div className="layout">
        <div className="stack">
          <Note kind="synthetic"><b>All records here are synthetic.</b> Villages are marked "(demo)". Closure thresholds are placeholders until confirmed with district officials.</Note>
          <ErrorBox error={err} onRetry={!plan ? load : undefined} />
          {!plan && !err && <div className="panel"><Loading>Loading cases and the snowfall forecast at each pass…</Loading></div>}

          {plan && (
            <>
              <div className="panel stack">
                <h2 className="panel-title"><I.Snow /> Passes</h2>
                {outlooks.map((o) => <PassOutlook key={o.road} o={o} />)}
              </div>

              <div className="table-wrap">
                <table className="cards-sm">
                  <thead><tr><th>Case</th><th>Village</th><th>Urgency</th><th>Move by</th><th>Why</th><th>Status</th></tr></thead>
                  <tbody>{cases.map((c) => {
                    const [t, label] = URGENCY[c.urgency] || ['info', c.urgency]
                    return (
                      <tr key={c.case}>
                        <td data-label="Case"><div><b>{c.case}</b>{c.high_risk && <span className="badge stop" style={{ marginLeft: 6 }} title="High risk, as marked by a doctor">high risk</span>}</div></td>
                        <td data-label="Village">{c.village}</td>
                        <td data-label="Urgency"><span className={`badge ${t}`}>{label}</span></td>
                        <td data-label="Move by" className="when">{fmt(c.move_by) || '–'}</td>
                        <td data-label="Why" style={{ color: 'var(--ink-2)' }}>{c.why}</td>
                        <td data-label="Status">
                          <select className="select" value={c.status} disabled={saving === c.case} aria-label={`Status of ${c.case}`}
                            onChange={(e) => update(c.case, e.target.value)}>
                            {Object.entries(STATUSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                          </select>
                        </td>
                      </tr>
                    )
                  })}</tbody>
                </table>
              </div>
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

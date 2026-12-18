import React, { useEffect, useState } from 'react'
import { api } from '../api.js'
import DecisionCard from '../components/DecisionCard.jsx'

const STATUSES = ['listed', 'contacted', 'transport_booked', 'moving', 'arrived']

export default function Snow() {
  const [plan, setPlan] = useState(null)
  const [err, setErr] = useState(null)
  const load = () => api('/snow/plan').then(setPlan).catch((e) => setErr(e.message))
  useEffect(() => { load() }, [])
  const update = async (id, status) => { await api(`/snow/cases/${id}`, { method: 'PATCH', body: { status } }); load() }
  return (
    <section>
      <div className="intro">
        <h2>Who must leave before the snow closes the road?</h2>
        <p>Each expected delivery is matched against the snowfall forecast at the pass that closes her road. A case stays open until the health worker confirms she has arrived. <b>All records here are synthetic.</b></p>
      </div>
      {err && <p className="err">{err}</p>}
      {plan && (
        <div className="grid2">
          <div>
            <table>
              <thead><tr><th>Case</th><th>Village</th><th>Urgency</th><th>Move by</th><th>Why</th><th>Status</th></tr></thead>
              <tbody>{plan.cases.map((c) => (
                <tr key={c.case} className={'u-' + c.urgency}>
                  <td>{c.case}{c.high_risk ? ' ★' : ''}</td><td>{c.village}</td><td>{c.urgency.replace('_', ' ')}</td>
                  <td>{c.move_by || '-'}</td><td>{c.why}</td>
                  <td><select value={c.status} onChange={(e) => update(c.case, e.target.value)}>
                    {STATUSES.map((s) => <option key={s}>{s}</option>)}</select></td>
                </tr>))}</tbody>
            </table>
            <p className="muted">★ high risk as marked by a doctor. Closure thresholds are placeholders until confirmed with district officials.</p>
          </div>
          <div><DecisionCard key={plan.card.id} card={plan.card} audience="ASHA workers and families" /></div>
        </div>
      )}
    </section>
  )
}

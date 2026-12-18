import React, { useState } from 'react'
import { api } from '../api.js'

const LANGS = { en: 'English', hi: 'Hindi', te: 'Telugu', ur: 'Urdu', pa: 'Punjabi' }
const TONE = { release: 'go', depart_at: 'go', normal: 'go', recheck: 'wait', check_at_6: 'wait', warn: 'wait',
  hold: 'stop', hold_long: 'stop', drive_with_care: 'stop', move_now: 'stop', plan_moves: 'wait', watch: 'go' }

export default function DecisionCard({ card, audience = 'parents' }) {
  const [lang, setLang] = useState('en')
  const [msg, setMsg] = useState(null)
  const [state, setState] = useState(card.status)
  const [busy, setBusy] = useState(false)
  if (!card) return null
  const run = async (kind) => {
    setBusy(true)
    try {
      const r = await api(`/cards/${card.id}/${kind}`, { method: 'POST', body: { audience, lang, approved_by: 'demo user' } })
      if (kind === 'approve') { setState(r.status); setMsg(r.sent_message) } else setMsg(r)
    } catch (e) { setMsg({ message: 'Error: ' + e.message }) }
    setBusy(false)
  }
  return (
    <div className={`card ${TONE[card.action] || 'wait'}`}>
      <div className="card-head">
        <span className="pill">{card.action.replace('_', ' ')}</span>
        <span className="muted">confidence: {card.confidence}</span>
      </div>
      <h3>{card.headline}</h3>
      <ul>{card.facts.map((f, i) => <li key={i}>{f}</li>)}</ul>
      <p className="limits">What this cannot see: {card.limits}</p>
      <div className="row">
        <select value={lang} onChange={(e) => setLang(e.target.value)}>
          {Object.entries(LANGS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <button disabled={busy} onClick={() => run('explain')}>Draft message</button>
        <button className="primary" disabled={busy || state === 'approved'} onClick={() => run('approve')}>
          {state === 'approved' ? 'Approved' : 'Approve and send'}
        </button>
      </div>
      {msg && (
        <div className="msg">
          <div>{msg.message}</div>
          <div className="muted">{msg.source === 'bedrock' ? `Worded by AI (${msg.model}), checked for invented numbers and reassurance` : 'Fixed template'}</div>
        </div>
      )}
    </div>
  )
}

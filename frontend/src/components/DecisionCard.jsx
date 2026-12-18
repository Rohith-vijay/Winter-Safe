import React, { useState } from 'react'
import { api } from '../api.js'
import * as I from './icons.jsx'

const LANGS = { en: 'English', hi: 'हिन्दी Hindi', te: 'తెలుగు Telugu', ur: 'اردو Urdu', pa: 'ਪੰਜਾਬੀ Punjabi' }

// Every backend action maps to a tone (colour) and a short verb shown in capitals.
// Tones: go = proceed, wait = check again / prepare, stop = hold or act now, info = nothing to do yet.
export const ACTIONS = {
  release: ['go', 'Go'],
  normal: ['go', 'Normal start'],
  depart_at: ['go', 'Leave at'],
  watch: ['info', 'Watch'],
  check_at_6: ['wait', 'Check at 6 am'],
  recheck: ['wait', 'Recheck'],
  warn: ['wait', 'Fog likely'],
  plan_moves: ['wait', 'Plan moves'],
  hold: ['stop', 'Hold'],
  hold_long: ['stop', 'Hold long'],
  drive_with_care: ['stop', 'Ice likely'],
  move_now: ['stop', 'Move now'],
}
export const tone = (action) => (ACTIONS[action] || ['info'])[0]
export const verb = (action) => (ACTIONS[action] || [null, action.replace(/_/g, ' ')])[1]

const CONF = { low: 1, medium: 2, high: 3 }

function Confidence({ level }) {
  const n = CONF[level] || 0
  return (
    <span className="conf" title={`Confidence: ${level}`}>
      <span className="conf-dots">{[1, 2, 3].map((i) => <i key={i} className={i <= n ? 'on' : ''} />)}</span>
      {level} confidence
    </span>
  )
}

const savedName = () => localStorage.getItem('ws.approver') || ''

export default function DecisionCard({ card, audience = 'parents', children }) {
  const [lang, setLang] = useState('en')
  const [draft, setDraft] = useState(null)       // the message the approver has read
  const [name, setName] = useState(savedName)
  const [state, setState] = useState(card.status)
  const [sent, setSent] = useState(null)
  const [busy, setBusy] = useState(null)
  const [err, setErr] = useState(null)
  const t = tone(card.action)

  const call = async (kind) => {
    setBusy(kind); setErr(null)
    try {
      const r = await api(`/cards/${card.id}/${kind}`, {
        method: 'POST', body: { audience, lang, approved_by: name.trim() },
      })
      if (kind === 'approve') { setState(r.status); setSent(r) } else setDraft(r)
    } catch (e) { setErr(e.message) }
    setBusy(null)
  }
  const changeLang = (v) => { setLang(v); setDraft(null) }   // a new language needs a new draft to read
  const changeName = (v) => { setName(v); localStorage.setItem('ws.approver', v) }
  const approved = state === 'approved'

  return (
    <article className={`dcard ${t}`} aria-label="Decision card">
      <div className="dcard-band">
        <div className="dcard-top">
          <span className="verb">{verb(card.action)}</span>
          <Confidence level={card.confidence} />
        </div>
        <h2>{card.headline}</h2>
      </div>

      <div className="dcard-body">
        <ul className="facts">{card.facts.map((f, i) => <li key={i}>{f}</li>)}</ul>

        {children}

        <div className="cannot">
          <I.EyeOff size={16} />
          <div><b>What this cannot see</b>{card.limits}</div>
        </div>

        <div className="approve">
          {approved ? (
            <>
              <div className="sent"><I.Check />
                <div>Approved by <b>{sent?.approved_by || card.approved_by}</b>{(sent?.sent || card.sent) ? ' and sent to the alert list.' : '. Recorded in the decision log (no delivery set up on this server).'}</div>
              </div>
              {(sent?.sent_message || card.sent_message) && (
                <div className="message">{(sent?.sent_message || card.sent_message).message}</div>
              )}
            </>
          ) : (
            <>
              <p className="sub-h">Message to {audience}</p>
              <div className="grid">
                <label className="field">Language
                  <select className="select" value={lang} onChange={(e) => changeLang(e.target.value)}>
                    {Object.entries(LANGS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
                <label className="field">Approved by
                  <input className="input" value={name} placeholder="Your name and role"
                    onChange={(e) => changeName(e.target.value)} />
                </label>
              </div>
              {!draft && (
                <button className="btn" disabled={!!busy} onClick={() => call('explain')}>
                  {busy === 'explain' ? <span className="spin" /> : null} Draft the message
                </button>
              )}
              {draft && (
                <div className="message" lang={lang}>
                  {draft.message}
                  <small>{draft.source === 'bedrock'
                    ? `Worded by AI (${draft.model}); checked for numbers not on this card and for reassuring words.`
                    : 'Fixed template (AI wording is off).'}</small>
                </div>
              )}
              {err && <div className="alert error"><I.Alert /><div>{err}</div></div>}
              <button className="btn primary big" disabled={!draft || !name.trim() || !!busy} onClick={() => call('approve')}>
                {busy === 'approve' ? <span className="spin" /> : <I.Send />} Approve and send
              </button>
              {(!draft || !name.trim()) && (
                <p className="hint">
                  {!draft ? 'Draft and read the message first.' : 'Enter your name; it goes in the decision log.'}
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </article>
  )
}

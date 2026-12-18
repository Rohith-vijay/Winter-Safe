import React, { useState } from 'react'
import { api, cardsChanged } from '../api.js'
import { useToast } from './ui.jsx'
import { fmtTime } from '../lib/time.js'
import * as I from './icons.jsx'

const LANGS = [['en', 'English'], ['hi', 'हिन्दी'], ['te', 'తెలుగు'], ['ur', 'اردو'], ['pa', 'ਪੰਜਾਬੀ']]

// Every backend action maps to a tone (colour) and a short verb.
// go = proceed · wait = check again or prepare · stop = hold or act now · info = nothing to do yet.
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
const ICON = { go: I.Check, wait: I.Clock, stop: I.Alert, info: I.Info }

function Confidence({ level }) {
  const n = { low: 1, medium: 2, high: 3 }[level] || 0
  return (
    <span className="conf" title="How much the data supports this proposal">
      <span className="conf-bars">{[1, 2, 3].map((i) => <i key={i} className={i <= n ? 'on' : ''} />)}</span>
      {n ? `${level[0].toUpperCase()}${level.slice(1)} confidence` : 'No forecast confidence'}
    </span>
  )
}

const savedName = () => localStorage.getItem('ws.approver') || ''

/**
 * The decision card: the proposal, the facts behind it, how sure it is and what it cannot see,
 * then the approval flow: review → draft the message → approve and send.
 */
export default function DecisionCard({ card, audience = 'parents', children, onApproved }) {
  const toast = useToast()
  const [lang, setLang] = useState('en')
  const [draft, setDraft] = useState(null)       // the message the approver has read
  const [name, setName] = useState(savedName)
  const [done, setDone] = useState(card.status === 'approved' ? card : null)
  const [busy, setBusy] = useState(null)
  const [err, setErr] = useState(null)
  const t = tone(card.action)
  const Icon = ICON[t]

  const call = async (kind) => {
    setBusy(kind); setErr(null)
    try {
      const r = await api(`/cards/${card.id}/${kind}`, { method: 'POST', body: { audience, lang, approved_by: name.trim() } })
      if (kind === 'approve') {
        setDone(r); cardsChanged(); onApproved?.(r)
        toast({ title: 'Approved and recorded', body: r.sent ? `Sent to ${audience}.` : 'Logged. Delivery is not set up on this server.' })
      } else setDraft(r)
    } catch (e) { setErr(e.message) }
    setBusy(null)
  }
  const pickLang = (v) => { if (v !== lang) { setLang(v); setDraft(null) } }   // a new language needs a new draft to read
  const changeName = (v) => { setName(v); localStorage.setItem('ws.approver', v) }
  const stage = done ? 3 : draft ? 2 : 1

  return (
    <article className={`dcard ${t}`} aria-label="Decision card">
      <div className="dcard-band">
        <div className="dcard-top">
          <span className="verb"><Icon size={14} /> {verb(card.action)}</span>
          <Confidence level={card.confidence} />
        </div>
        <div className="proposal-label">Proposal · {fmtTime(card.created)}</div>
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
          <div className="flow" aria-label="Approval progress">
            <div className={stage > 1 ? 'done' : 'now'}>Review</div>
            <div className={stage > 2 ? 'done' : stage === 2 ? 'now' : ''}>Draft message</div>
            <div className={stage === 3 ? 'done' : ''}>Approve</div>
          </div>

          {done ? (
            <>
              <div className="sent-state">
                <span className="ok"><I.Check size={15} /></span>
                <div><b>Approved by {done.approved_by}</b>{done.approved_at ? ` at ${fmtTime(done.approved_at)}` : ''}.<br />
                  {done.sent ? `Sent to ${audience}.` : 'Recorded in the decision log. Delivery is not set up on this server.'}</div>
              </div>
              {done.sent_message && <MessagePreview msg={done.sent_message} audience={audience} />}
            </>
          ) : (
            <>
              <div>
                <div className="sub-h" style={{ marginBottom: 8 }}>Message to {audience}</div>
                <div className="langs" role="group" aria-label="Message language">
                  {LANGS.map(([k, v]) => <button key={k} className={lang === k ? 'on' : ''} onClick={() => pickLang(k)} lang={k}>{v}</button>)}
                </div>
              </div>

              {draft ? <MessagePreview msg={draft} audience={audience} lang={lang} />
                : <button className="btn soft" disabled={!!busy} onClick={() => call('explain')}>
                    {busy === 'explain' ? <span className="spin" /> : <I.Sparkle size={16} />} Draft the message
                  </button>}

              <label className="field">Approved by
                <input className="input" value={name} placeholder="Your name and role, e.g. R. Kumar, transport in-charge"
                  onChange={(e) => changeName(e.target.value)} autoComplete="name" />
              </label>

              {err && <div className="alert error"><I.Alert size={16} /><div>{err}</div></div>}
              <button className="btn primary lg block" disabled={!draft || !name.trim() || !!busy} onClick={() => call('approve')}>
                {busy === 'approve' ? <span className="spin" /> : <I.Send size={17} />} Approve and send
              </button>
              {(!draft || !name.trim()) && (
                <p className="hint" style={{ textAlign: 'center', marginTop: -6 }}>
                  {!draft ? 'Draft and read the message first.' : 'Add your name; it is recorded with the decision.'}
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </article>
  )
}

function MessagePreview({ msg, audience, lang }) {
  return (
    <div className="phone">
      <div className="phone-head"><span className="av"><I.Logo size={12} /></span> Winter Safe → {audience}</div>
      <div className="bubble" lang={lang}>{msg.message}</div>
      <div className="bubble-meta">
        {msg.source === 'bedrock'
          ? <><I.Sparkle size={13} /> Worded by AI ({msg.model}); checked for numbers not on this card and for reassuring words.</>
          : <><I.Message size={13} /> Fixed English template{msg.ai_rejected ? ' (the AI draft failed the checks)' : ' (AI wording is off)'}{lang && lang !== 'en' ? ', so this message is in English, not the language picked.' : '.'}</>}
      </div>
    </div>
  )
}

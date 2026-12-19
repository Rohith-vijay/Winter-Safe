import React, { useState } from 'react'
import { api, cardsChanged } from '../api.js'
import { useToast } from './ui.jsx'
import { fmtTime } from '../lib/time.js'
import * as I from './icons.jsx'
import { useT } from '../i18n.js'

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
// t is optional so callers without the language context still get the English verb.
export const verb = (action, t) => {
  const en = (ACTIONS[action] || [null, action.replace(/_/g, ' ')])[1]
  if (!t) return en
  const v = t(`act_${action}`)
  return v === `act_${action}` ? en : v
}
// Audience labels come from the code as English keys; show them in the picked UI language.
const audLabel = (aud, t) => ({ parents: t('aud_parents'), family: t('aud_family'), 'parents and bus drivers': t('aud_parents_drivers') }[aud] || aud)
const ICON = { go: I.Check, wait: I.Clock, stop: I.Alert, info: I.Info }

function Confidence({ level }) {
  const { t } = useT()
  const n = { low: 1, medium: 2, high: 3 }[level] || 0
  return (
    <span className="conf" title={t('conf_tip')}>
      <span className="conf-bars">{[1, 2, 3].map((i) => <i key={i} className={i <= n ? 'on' : ''} />)}</span>
      {n ? t(`conf_${level}`) : t('conf_none')}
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
  const { t } = useT()
  const tn = tone(card.action)
  const Icon = ICON[tn]
  const who = audLabel(audience, t)

  const call = async (kind) => {
    setBusy(kind); setErr(null)
    try {
      const r = await api(`/cards/${card.id}/${kind}`, { method: 'POST', body: { audience, lang, approved_by: name.trim() } })
      if (kind === 'approve') {
        setDone(r); cardsChanged(); onApproved?.(r)
        toast({ title: t('dc_ok_title'), body: r.sent ? t('dc_sent_to', { who }) : t('dc_logged') })
      } else setDraft(r)
    } catch (e) { setErr(e.message) }
    setBusy(null)
  }
  const pickLang = (v) => { if (v !== lang) { setLang(v); setDraft(null) } }   // a new language needs a new draft to read
  const changeName = (v) => { setName(v); localStorage.setItem('ws.approver', v) }
  const stage = done ? 3 : draft ? 2 : 1

  return (
    <article className={`dcard ${tn}`} aria-label={t('dc_label')}>
      <div className="dcard-band">
        <div className="dcard-top">
          <span className="verb"><Icon size={14} /> {verb(card.action, t)}</span>
          <Confidence level={card.confidence} />
        </div>
        <div className="proposal-label">{t('dc_proposal', { time: fmtTime(card.created) })}</div>
        <h2>{card.headline}</h2>
      </div>

      <div className="dcard-body">
        <ul className="facts">{card.facts.map((f, i) => <li key={i}>{f}</li>)}</ul>
        {children}
        <div className="cannot">
          <I.EyeOff size={16} />
          <div><b>{t('dc_cannot')}</b>{card.limits}</div>
        </div>

        <div className="approve">
          <div className="flow" aria-label={t('dc_progress')}>
            <div className={stage > 1 ? 'done' : 'now'}>{t('dc_review')}</div>
            <div className={stage > 2 ? 'done' : stage === 2 ? 'now' : ''}>{t('dc_draft_step')}</div>
            <div className={stage === 3 ? 'done' : ''}>{t('dc_approve_step')}</div>
          </div>

          {done ? (
            <>
              <div className="sent-state">
                <span className="ok"><I.Check size={15} /></span>
                <div><b>{t('dc_by', { who: done.approved_by })}</b>{done.approved_at ? t('dc_at', { time: fmtTime(done.approved_at) }) : ''}.<br />
                  {done.sent ? t('dc_sent_to', { who }) : t('dc_recorded')}</div>
              </div>
              {done.sent_message && <MessagePreview msg={done.sent_message} audience={who} />}
            </>
          ) : (
            <>
              <div>
                <div className="sub-h" style={{ marginBottom: 8 }}>{t('dc_msg_to', { who })}</div>
                <div className="langs" role="group" aria-label={t('dc_msg_lang')}>
                  {LANGS.map(([k, v]) => <button key={k} className={lang === k ? 'on' : ''} onClick={() => pickLang(k)} lang={k}>{v}</button>)}
                </div>
              </div>

              {draft ? <MessagePreview msg={draft} audience={who} lang={lang} />
                : <button className="btn soft" disabled={!!busy} onClick={() => call('explain')}>
                    {busy === 'explain' ? <span className="spin" /> : <I.Sparkle size={16} />} {t('dc_draft')}
                  </button>}

              <label className="field">{t('dc_name')}
                <input className="input" value={name} placeholder={t('dc_name_ph')}
                  onChange={(e) => changeName(e.target.value)} autoComplete="name" />
              </label>

              {err && <div className="alert error"><I.Alert size={16} /><div>{err}</div></div>}
              <button className="btn primary lg block" disabled={!draft || !name.trim() || !!busy} onClick={() => call('approve')}>
                {busy === 'approve' ? <span className="spin" /> : <I.Send size={17} />} {t('dc_send')}
              </button>
              {(!draft || !name.trim()) && (
                <p className="hint" style={{ textAlign: 'center', marginTop: -6 }}>
                  {!draft ? t('dc_need_draft') : t('dc_need_name')}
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
  const { t } = useT()
  const why = msg.ai_rejected ? t('dc_tpl_rejected') : msg.ai_capped ? t('dc_tpl_capped') : t('dc_tpl_off')
  return (
    <div className="phone">
      <div className="phone-head"><span className="av"><I.Logo size={12} /></span> Winter Safe → {audience}</div>
      <div className="bubble" lang={lang}>{msg.message}</div>
      <div className="bubble-meta">
        {msg.source === 'bedrock'
          ? <><I.Sparkle size={13} /> {t('dc_ai', { model: msg.model })}</>
          : <><I.Message size={13} /> {t('dc_tpl')}{why}{lang && lang !== 'en' ? t('dc_tpl_lang') : '.'}</>}
      </div>
    </div>
  )
}

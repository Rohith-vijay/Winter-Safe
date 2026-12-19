import React, { useEffect, useState } from 'react'
import { api, cardsChanged, fileToDataUrl } from '../api.js'
import DecisionCard from '../components/DecisionCard.jsx'
import BoardPicker from '../components/BoardPicker.jsx'
import { PageHead, Card, ErrorBox, Working, Empty, Note, Skeleton } from '../components/ui.jsx'
import * as I from '../components/icons.jsx'
import { useT } from '../i18n.js'

// A styled <label> wraps a hidden file input: one big tap target on a phone, and
// capture="environment" opens the rear camera directly.
function PhotoButton({ children, onFile, disabled, capture, primary }) {
  return (
    <label className={`btn lg block ${primary ? 'primary' : ''} ${disabled ? 'disabled' : ''}`}>
      <input type="file" accept="image/*" capture={capture ? 'environment' : undefined} className="file-input"
        disabled={disabled} onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; f && onFile(f) }} />
      {capture ? <I.Camera /> : <I.Image />} {children}
    </label>
  )
}

function Step({ n, when, title, desc, state, children }) {
  return (
    <section className={`step ${state || ''}`}>
      <div className="step-rail"><span className="step-num">{state === 'done' ? <I.Check size={16} /> : n}</span><span className="step-line" /></div>
      <div className="step-body">
        <div className="step-when"><I.Clock size={13} /> {when}</div>
        <h3>{title}</h3>
        {desc && <p className="desc">{desc}</p>}
        {children}
      </div>
    </section>
  )
}

// Ring gauge: the model's probability against the alert line fixed before the back-test (30%).
function Gauge({ p, alertAt = 0.3, limit }) {
  const { t } = useT()
  const R = 46, C = 2 * Math.PI * R
  const warn = p >= alertAt
  const a = alertAt * 2 * Math.PI - Math.PI / 2
  return (
    <div className="gauge">
      <svg width="116" height="116" viewBox="0 0 116 116" role="img" aria-label={t('g_aria', { limit, p: Math.round(p * 100) })}>
        <circle cx="58" cy="58" r={R} fill="none" stroke="var(--subtle-2)" strokeWidth="11" />
        <circle cx="58" cy="58" r={R} fill="none" stroke={warn ? '#e08a00' : 'var(--brand)'} strokeWidth="11" strokeLinecap="round"
          strokeDasharray={`${C * p} ${C}`} transform="rotate(-90 58 58)" style={{ transition: 'stroke-dasharray .8s' }} />
        <line x1={58 + 37 * Math.cos(a)} y1={58 + 37 * Math.sin(a)} x2={58 + 55 * Math.cos(a)} y2={58 + 55 * Math.sin(a)} stroke="var(--ink)" strokeWidth="2.5" strokeLinecap="round" />
        <text x="58" y="62" textAnchor="middle" fontSize="24" fontWeight="750" fill="var(--ink)" fontFamily="inherit">{Math.round(p * 100)}%</text>
        <text x="58" y="80" textAnchor="middle" fontSize="10.5" fill="var(--ink-4)" fontFamily="inherit">{t('g_chance')}</text>
      </svg>
      <div>
        <div className="g-v">{warn ? t('g_likely') : t('g_unlikely')}</div>
        <div className="g-k">{t('g_key', { limit, a: Math.round(alertAt * 100) })}</div>
      </div>
    </div>
  )
}

// The morning reading, board by board: which boards the camera could still pick out of the fog.
function Reading({ reading, limit }) {
  const { t } = useT()
  const max = Math.max(...reading.boards.map((b) => b.contrast), 0.01)
  const [lo, hi] = reading.range_m
  return (
    <div className="card card-pad" style={{ marginTop: 14, boxShadow: 'none', background: 'var(--subtle)' }}>
      <div className="sub-h">{t('rd_title')}</div>
      <div className="reading-head" style={{ marginTop: 6 }}>
        <span className="big num">{reading.visibility_m != null ? `${reading.visibility_m} m` : `< ${reading.below_m} m`}</span>
        <span className="chip">{t('rd_range')} <b className="num">{lo}–{hi} m</b></span>
        <span className={`badge ${lo >= limit ? 'go' : 'stop'}`}>{t(lo >= limit ? 'rd_above' : 'rd_below', { limit })}</span>
      </div>
      <p className="hint" style={{ marginTop: 6 }}>{reading.method}. {t('rd_lean')}</p>
      <div className="boards">
        {reading.boards.map((b) => (
          <div key={b.distance_m} className={`board-row ${b.visible ? '' : 'hidden'}`}>
            <span className="num">{b.distance_m} m</span>
            <div className="meter" title={t('rd_contrast', { c: b.contrast })}><div style={{ width: `${(100 * b.contrast) / max}%` }} /></div>
            <span className={`seen ${b.visible ? 'yes' : 'no'}`}>{b.visible ? t('rd_seen') : t('rd_not_seen')}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

// From history: when fog was below the limit at 7 am, how often had it lifted by +30 ... +180 minutes?
function Clearing({ clearing }) {
  const { t } = useT()
  return (
    <div>
      <div className="sub-h">{t('cl_title')}</div>
      <p className="hint">{t('cl_hint', { n: clearing.mornings, limit: clearing.limit_m })}</p>
      <div className="clearing">
        {Object.entries(clearing.cleared_by_min).map(([min, p]) => (
          <div className="col" key={min}>
            <span className="pct">{Math.round(p * 100)}%</span>
            <div className="bar"><div style={{ height: `${p * 100}%` }} /></div>
            <span>+{min}m</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function School() {
  const { t } = useT()
  const [sites, setSites] = useState(null)
  const [siteId, setSiteId] = useState(() => localStorage.getItem('ws.site') || 'lko-demo-school')
  const [outlook, setOutlook] = useState(null)   // evening card
  const [card, setCard] = useState(null)         // card shown for approval (evening or morning)
  const [calImg, setCalImg] = useState(null)
  const [reading, setReading] = useState(null)
  const [busy, setBusy] = useState(null)
  const [err, setErr] = useState(null)

  const load = () => { setErr(null); return api('/sites').then(setSites).catch((e) => setErr(e.message)) }
  useEffect(() => { load() }, [])
  const site = sites?.find((s) => s.id === siteId)

  const pick = (id) => { setSiteId(id); localStorage.setItem('ws.site', id); setCard(null); setOutlook(null); setReading(null); setCalImg(null); setErr(null) }
  const run = async (what, fn) => { setBusy(what); setErr(null); try { await fn() } catch (e) { setErr(e.message) } setBusy(null) }
  const getOutlook = () => run('outlook', async () => { const c = await api(`/sites/${siteId}/outlook`); setOutlook(c); setCard(c); cardsChanged() })
  const saveBoards = (boards) => run('calibrate', async () => {
    await api(`/sites/${siteId}/calibrate`, { method: 'POST', body: { image_b64: calImg.dataUrl, boards } })
    setCalImg(null); await load()
  })
  const morning = (file) => run('reading', async () => {
    const img = await fileToDataUrl(file)
    const c = await api(`/sites/${siteId}/reading`, { method: 'POST', body: { image_b64: img.dataUrl } })
    setReading(c.data.reading); setCard(c); cardsChanged()
  })
  const o = outlook?.data?.outlook

  return (
    <>
      <div className="exp-banner"><Note kind="synthetic" icon={<I.Beaker size={17} />}>{t('exp_banner')}</Note></div>
      <PageHead
        eyebrow={t('ph_eyebrow')} icon={<I.Fog size={14} />}
        title={t('ph_title')}
        lead={t('ph_lead')}
        chips={site ? <>
          <span className="chip"><I.Pin size={13} /> {site.name}</span>
          <span className="chip">{t('ph_limit')} <b>{site.limit_m} m</b></span>
          <span className="chip">{site.station ? <>{t('ph_from')} <b>{site.station}</b></> : t('ph_photo_only')}</span>
          <span className={`chip ${site.calibrated ? '' : 'warn'}`}>{site.calibrated ? <><I.Check size={13} /> {t('ph_boards_ok')}</> : t('ph_boards_no')}</span>
        </> : sites === null && !err ? <Skeleton w={320} h={26} r={999} /> : null}
        actions={
          <label className="field" style={{ minWidth: 260 }}>{t('ph_site')}
            <select className="select" value={siteId} onChange={(e) => pick(e.target.value)} disabled={!sites}>
              {(sites || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        }
      />

      <div className="layout">
        <div className="stack">
          <ErrorBox error={err} onRetry={!sites ? load : undefined} />

          <Card>
            <div className="steps">
              <Step n={1} when={t('ph_s1_when')} title={t('ph_s1_title')} state={outlook ? 'done' : 'active'}
                desc={t('ph_s1_desc')}>
                {site && !site.station
                  ? <Note>{t('ph_no_model')}</Note>
                  : busy === 'outlook'
                    ? <Working title={t('ph_reading_obs')}>{t('ph_reading_obs_d')}</Working>
                    : o ? <Gauge p={o.probability} limit={o.limit_m} alertAt={o.track_record?.alert_at ?? 0.3} />
                    : <button className="btn primary" disabled={!site || !!busy} onClick={getOutlook}><I.Fog size={16} /> {t('ph_get')}</button>}
                {o && busy !== 'outlook' && <button className="btn sm ghost" style={{ marginTop: 10 }} onClick={getOutlook}><I.Refresh size={14} /> {t('ph_again')}</button>}
              </Step>

              <Step n={2} when={t('ph_s2_when')} title={t('ph_s2_title')} state={site?.calibrated && !calImg ? 'done' : calImg ? 'active' : ''}
                desc={t('ph_s2_desc')}>
                {calImg
                  ? <BoardPicker image={calImg} busy={busy === 'calibrate'} onDone={saveBoards} onCancel={() => setCalImg(null)} />
                  : <div style={{ maxWidth: 360 }}>
                      <PhotoButton disabled={!site || !!busy} onFile={(f) => fileToDataUrl(f).then(setCalImg).catch((e) => setErr(e.message))}>
                        {site?.calibrated ? t('ph_cal_redo') : t('ph_cal_choose')}
                      </PhotoButton>
                    </div>}
              </Step>

              <Step n={3} when={t('ph_s3_when')} title={t('ph_s3_title')} state={!site?.calibrated ? 'locked' : reading ? 'done' : 'active'}
                desc={site?.calibrated ? t('ph_s3_desc') : t('ph_s3_locked')}>
                <div style={{ maxWidth: 360 }}>
                  {busy === 'reading'
                    ? <Working title={t('ph_measuring')}>{t('ph_measuring_d')}</Working>
                    : <PhotoButton primary capture disabled={!site?.calibrated || !!busy} onFile={morning}>{reading ? t('ph_again_photo') : t('ph_dawn')}</PhotoButton>}
                </div>
                {reading && site && <Reading reading={reading} limit={site.limit_m} />}
              </Step>
            </div>
          </Card>
        </div>

        <aside className="aside">
          {card
            ? <DecisionCard key={card.id} card={card} audience="parents and bus drivers">
                {card.data?.clearing && <Clearing clearing={card.data.clearing} />}
              </DecisionCard>
            : <Empty icon={<I.Fog size={26} />} title={t('ph_none')}>{t('ph_none_d')}</Empty>}
        </aside>
      </div>
    </>
  )
}

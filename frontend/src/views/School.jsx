import React, { useEffect, useState } from 'react'
import { api, fileToDataUrl } from '../api.js'
import DecisionCard from '../components/DecisionCard.jsx'
import BoardPicker from '../components/BoardPicker.jsx'
import { ViewHead, ErrorBox, Loading, Empty, Note } from '../components/ui.jsx'
import * as I from '../components/icons.jsx'

// A styled <label> wraps a hidden file input: one big tap target on a phone, and
// capture="environment" opens the rear camera directly.
function PhotoButton({ children, onFile, disabled, capture, primary }) {
  return (
    <label className={`btn big ${primary ? 'primary' : ''} ${disabled ? 'disabled' : ''}`}>
      <input type="file" accept="image/*" capture={capture ? 'environment' : undefined} className="file-input"
        disabled={disabled} onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; f && onFile(f) }} />
      {capture ? <I.Camera /> : <I.Image />} {children}
    </label>
  )
}

function Step({ n, when, title, lead, state, children }) {
  return (
    <section className={`step ${state || ''}`}>
      <div className="step-rail"><span className="step-num">{state === 'done' ? <I.Check size={16} /> : n}</span><span className="step-line" /></div>
      <div className="step-body">
        <div className="step-when">{when}</div>
        <h3>{title}</h3>
        {lead && <p>{lead}</p>}
        {children}
      </div>
    </section>
  )
}

// The morning reading, board by board: which boards the camera could still pick out of the fog.
function Reading({ reading }) {
  const max = Math.max(...reading.boards.map((b) => b.contrast), 0.01)
  const [lo, hi] = reading.range_m
  return (
    <div className="panel" style={{ marginTop: 12 }}>
      <div className="row"><b style={{ fontSize: 20 }}>
        {reading.visibility_m != null ? `About ${reading.visibility_m} m` : `Below ${reading.below_m} m`}</b>
        <span className="chip">80% range {lo}–{hi} m</span></div>
      <p className="hint">{reading.method}. The decision uses the lower end of the range.</p>
      <div className="boards">
        {reading.boards.map((b) => (
          <div key={b.distance_m} className={`board-row ${b.visible ? '' : 'hidden'}`}>
            <span>{b.distance_m} m</span>
            <div className="meter" title={`contrast ${b.contrast}`}><div style={{ width: `${(100 * b.contrast) / max}%` }} /></div>
            <span className={`seen ${b.visible ? 'yes' : 'no'}`}>{b.visible ? 'seen' : 'not seen'}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

// From history: when fog was below the limit at 7 am, how often had it lifted by +30 ... +180 minutes?
function Clearing({ clearing }) {
  const entries = Object.entries(clearing.cleared_by_min)
  return (
    <div>
      <p className="sub-h">How often fog like this lifted ({clearing.mornings} past mornings)</p>
      <div className="clearing">
        {entries.map(([min, p]) => (
          <div className="col" key={min}>
            <span className="pct">{Math.round(p * 100)}%</span>
            <div className="bar"><div style={{ height: `${p * 100}%` }} /></div>
            <span>+{min} min</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function School() {
  const [sites, setSites] = useState(null)
  const [siteId, setSiteId] = useState(() => localStorage.getItem('ws.site') || 'lko-demo-school')
  const [card, setCard] = useState(null)
  const [calImg, setCalImg] = useState(null)
  const [reading, setReading] = useState(null)
  const [busy, setBusy] = useState(null)
  const [err, setErr] = useState(null)

  const load = () => api('/sites').then(setSites).catch((e) => setErr(e.message))
  useEffect(() => { load() }, [])
  const site = sites?.find((s) => s.id === siteId)

  const pick = (id) => { setSiteId(id); localStorage.setItem('ws.site', id); setCard(null); setReading(null); setCalImg(null); setErr(null) }
  const run = async (what, fn) => { setBusy(what); setErr(null); try { await fn() } catch (e) { setErr(e.message) } setBusy(null) }
  const outlook = () => run('outlook', async () => setCard(await api(`/sites/${siteId}/outlook`)))
  const saveBoards = (boards) => run('calibrate', async () => {
    await api(`/sites/${siteId}/calibrate`, { method: 'POST', body: { image_b64: calImg.dataUrl, boards } })
    setCalImg(null); await load()
  })
  const morning = (file) => run('reading', async () => {
    const img = await fileToDataUrl(file)
    const c = await api(`/sites/${siteId}/reading`, { method: 'POST', body: { image_b64: img.dataUrl } })
    setReading(c.data.reading); setCard(c)
  })

  return (
    <>
      <ViewHead
        title="Should the school buses run at the usual time?"
        lead="At 8 pm, a fog outlook for tomorrow from airport observations. At 6 am, one phone photo of marker boards at known distances measures visibility at your gate. The transport in-charge approves; drivers and parents get the same message."
        chips={site && <>
          <span className="chip">Limit <b>{site.limit_m} m</b></span>
          <span className="chip">{site.station ? <>Forecast from <b>{site.station}</b></> : 'No forecast here · photo only'}</span>
          <span className={`chip ${site.calibrated ? '' : 'warn'}`}>{site.calibrated ? 'Boards set up' : 'Boards not set up'}</span>
        </>}
      />

      <div className="layout">
        <div className="stack">
          <div className="panel">
            <label className="field">School or gate
              <select className="select" value={siteId} onChange={(e) => pick(e.target.value)} disabled={!sites}>
                {(sites || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
          </div>

          <ErrorBox error={err} onRetry={!sites ? load : undefined} />

          <div className="panel steps">
            <Step n={1} when="Evening · 8 pm" title="Fog outlook for tomorrow morning"
              state={card && !reading ? 'done' : 'active'}
              lead="Chance that visibility drops below your limit between 5 and 10 am, from a model trained on 14 winters at the nearest airport.">
              {site && !site.station
                ? <Note>No fog forecast for this site: the model was tested only near Delhi and Lucknow airports. Use the 6 am photo.</Note>
                : busy === 'outlook'
                  ? <Loading>Reading airport observations and tomorrow's forecast. This can take up to 30 seconds.</Loading>
                  : <button className="btn primary" disabled={!site || !!busy} onClick={outlook}><I.Fog /> Get tomorrow's outlook</button>}
            </Step>

            <Step n={2} when="Setup · once per site" title="Calibration photo of the boards"
              state={site?.calibrated && !calImg ? 'done' : ''}
              lead="On a day with good visibility, photograph the boards from the spot you will use every morning, then mark each board.">
              {calImg
                ? <BoardPicker image={calImg} busy={busy === 'calibrate'} onDone={saveBoards} onCancel={() => setCalImg(null)} />
                : <div style={{ maxWidth: 360 }}>
                    <PhotoButton disabled={!site || !!busy} onFile={async (f) => setCalImg(await fileToDataUrl(f))}>
                      {site?.calibrated ? 'Redo calibration photo' : 'Choose calibration photo'}
                    </PhotoButton>
                  </div>}
            </Step>

            <Step n={3} when="Morning · 6 am" title="Dawn photo from the same spot"
              state={!site?.calibrated ? 'locked' : reading ? 'done' : ''}
              lead={site?.calibrated ? 'Stand on your mark and photograph the boards. The app measures how far you can see.' : 'Set up the boards first (step 2).'}>
              <div style={{ maxWidth: 360 }}>
                {busy === 'reading'
                  ? <Loading>Measuring board contrast…</Loading>
                  : <PhotoButton primary capture disabled={!site?.calibrated || !!busy} onFile={morning}>Take dawn photo</PhotoButton>}
              </div>
              {reading && <Reading reading={reading} />}
            </Step>
          </div>
        </div>

        <aside className="aside">
          {card
            ? <DecisionCard key={card.id} card={card} audience="parents and bus drivers">
                {card.data?.clearing && <Clearing clearing={card.data.clearing} />}
              </DecisionCard>
            : <Empty icon={<I.Fog size={28} />} title="No proposal yet">Get the evening outlook or take the dawn photo. The proposal appears here for you to approve.</Empty>}
        </aside>
      </div>
    </>
  )
}

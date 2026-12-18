import React, { useEffect, useState } from 'react'
import { api, fileToDataUrl } from '../api.js'
import DecisionCard from '../components/DecisionCard.jsx'
import BoardPicker from '../components/BoardPicker.jsx'

export default function School() {
  const [sites, setSites] = useState([])
  const [siteId, setSiteId] = useState('lko-demo-school')
  const [card, setCard] = useState(null)
  const [clearImg, setClearImg] = useState(null)
  const [reading, setReading] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const load = () => api('/sites').then(setSites).catch((e) => setErr(e.message))
  useEffect(() => { load() }, [])
  const site = sites.find((s) => s.id === siteId)

  const go = async (fn) => { setBusy(true); setErr(null); try { await fn() } catch (e) { setErr(e.message) } setBusy(false) }
  const outlook = () => go(async () => setCard(await api(`/sites/${siteId}/outlook`)))
  const saveBoards = (boards) => go(async () => {
    await api(`/sites/${siteId}/calibrate`, { method: 'POST', body: { image_b64: clearImg.dataUrl, boards } })
    setClearImg(null); await load()
  })
  const morning = (file) => go(async () => {
    const img = await fileToDataUrl(file)
    const c = await api(`/sites/${siteId}/reading`, { method: 'POST', body: { image_b64: img.dataUrl } })
    setReading(c.data.reading); setCard(c)
  })

  return (
    <section>
      <div className="intro">
        <h2>Is it clear enough to send the school buses?</h2>
        <p>At 8 pm: a fog outlook for tomorrow from airport observations. At 6 am: one phone photo of marker boards at known distances measures visibility at your gate. The transport in-charge approves, then drivers and parents get the same message.</p>
      </div>
      <div className="row">
        <select value={siteId} onChange={(e) => { setSiteId(e.target.value); setCard(null) }}>
          {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        {site && <span className="muted">Limit {site.limit_m} m · {site.station ? `forecast from ${site.station}` : 'no forecast here, photo only'} · {site.calibrated ? 'boards set up' : 'boards not set up'}</span>}
      </div>
      {err && <p className="err">{err}</p>}
      <div className="grid2">
        <div>
          <div className="step"><h4>1. Evening (8 pm)</h4>
            <button disabled={busy || !site?.station} onClick={outlook}>Fog outlook for tomorrow</button></div>
          <div className="step"><h4>Setup, once: clear-day photo of the boards</h4>
            <input type="file" accept="image/*" onChange={async (e) => e.target.files[0] && setClearImg(await fileToDataUrl(e.target.files[0]))} />
            {clearImg && <BoardPicker image={clearImg} onDone={saveBoards} />}</div>
          <div className="step"><h4>2. Morning (6 am): photo from the same spot</h4>
            <input type="file" accept="image/*" capture="environment" disabled={!site?.calibrated || busy}
              onChange={(e) => e.target.files[0] && morning(e.target.files[0])} />
            {reading && (
              <table><thead><tr><th>Board</th><th>Contrast</th><th>Seen</th></tr></thead>
                <tbody>{reading.boards.map((b) => <tr key={b.distance_m}><td>{b.distance_m} m</td><td>{b.contrast}</td><td>{b.visible ? 'yes' : 'no'}</td></tr>)}</tbody></table>
            )}</div>
        </div>
        <div>{card && <DecisionCard key={card.id} card={card} audience="parents and bus drivers" />}</div>
      </div>
    </section>
  )
}

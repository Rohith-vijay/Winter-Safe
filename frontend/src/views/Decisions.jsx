import React, { useEffect, useState } from 'react'
import { api } from '../api.js'
import { tone, verb } from '../components/DecisionCard.jsx'
import { ViewHead, ErrorBox, Loading, Empty } from '../components/ui.jsx'
import * as I from '../components/icons.jsx'

const HAZARD = { school_bus: ['Fog', I.Fog], mountain_drive: ['Ice', I.Ice], maternal_move: ['Snow', I.Snow] }
const FILTERS = [['all', 'All'], ['school_bus', 'Fog'], ['mountain_drive', 'Ice'], ['maternal_move', 'Snow']]

export default function Decisions() {
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState(null)
  const [filter, setFilter] = useState('all')
  const load = () => { setErr(null); api('/cards').then(setRows).catch((e) => setErr(e.message)) }
  useEffect(() => { load() }, [])
  const shown = (rows || []).filter((c) => filter === 'all' || c.profile === filter)

  return (
    <>
      <ViewHead
        title="Every proposal, who approved it and what was sent"
        lead="The record of care taken. Useful to schools and health offices, and for checking later how good the proposals were."
        chips={rows && <>
          <span className="chip"><b>{rows.length}</b> proposals</span>
          <span className="chip"><b>{rows.filter((c) => c.status === 'approved').length}</b> approved</span>
        </>}
      />

      <div className="row" style={{ marginBottom: 12 }}>
        <div className="segmented" role="group" aria-label="Filter by hazard">
          {FILTERS.map(([k, v]) => <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{v}</button>)}
        </div>
        <span className="spacer" />
        <button className="btn" onClick={load}><I.Refresh size={16} /> Refresh</button>
      </div>

      <ErrorBox error={err} onRetry={load} />
      {!rows && !err && <Loading>Loading the decision log…</Loading>}
      {rows && shown.length === 0 && (
        <Empty icon={<I.Log size={28} />} title="Nothing logged yet">Proposals appear here as soon as they are made, approved or not.</Empty>
      )}
      {shown.length > 0 && (
        <div className="table-wrap">
          <table className="cards-sm">
            <thead><tr><th>When</th><th>Hazard</th><th>Proposal</th><th>Status</th><th>Approved by</th></tr></thead>
            <tbody>{shown.map((c) => {
              const [name, Icon] = HAZARD[c.profile] || [c.profile, I.Info]
              const d = new Date(c.created)
              return (
                <tr key={c.id}>
                  <td data-label="When" className="when">{d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                    <small>{d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</small></td>
                  <td data-label="Hazard"><span className="row" style={{ gap: 6 }}><Icon size={16} />{name}</span></td>
                  <td data-label="Proposal"><div><span className={`badge ${tone(c.action)}`}>{verb(c.action)}</span>
                    <div style={{ marginTop: 4 }}>{c.headline}</div></div></td>
                  <td data-label="Status"><span className={`badge ${c.status === 'approved' ? 'go' : 'info'}`}>
                    {c.status === 'approved' ? <><I.Check size={12} /> approved{c.sent ? ' · sent' : ''}</> : 'awaiting approval'}</span></td>
                  <td data-label="Approved by">{c.approved_by || '–'}</td>
                </tr>
              )
            })}</tbody>
          </table>
        </div>
      )}
    </>
  )
}

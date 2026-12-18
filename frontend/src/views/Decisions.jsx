import React, { useEffect, useState } from 'react'
import { api } from '../api.js'

export default function Decisions() {
  const [rows, setRows] = useState([])
  useEffect(() => { api('/cards').then(setRows).catch(() => {}) }, [])
  return (
    <section>
      <div className="intro"><h2>Every proposal, who approved it and what was sent</h2>
        <p>The record of care taken: useful for schools, health offices and later review of how good the proposals were.</p></div>
      <table>
        <thead><tr><th>Time</th><th>Hazard</th><th>Proposal</th><th>Status</th><th>Approved by</th></tr></thead>
        <tbody>{rows.map((c) => (
          <tr key={c.id}><td>{new Date(c.created).toLocaleString()}</td><td>{c.profile.replace('_', ' ')}</td>
            <td>{c.headline}</td><td>{c.status}</td><td>{c.approved_by || '-'}</td></tr>))}</tbody>
      </table>
    </section>
  )
}

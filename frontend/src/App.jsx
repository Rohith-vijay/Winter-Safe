import React, { useEffect, useState } from 'react'
import School from './views/School.jsx'
import Mountain from './views/Mountain.jsx'
import Snow from './views/Snow.jsx'
import Decisions from './views/Decisions.jsx'
import * as I from './components/icons.jsx'

// One tab per decider. The sub-line says who decides and by when, which is the core idea.
const TABS = [
  { id: 'school', label: 'School buses', sub: 'Fog · transport in-charge · 6 am', Icon: I.Fog, view: School },
  { id: 'mountain', label: 'Mountain road', sub: 'Ice · driver or hotel · before leaving', Icon: I.Ice, view: Mountain },
  { id: 'snow', label: 'Snowbound villages', sub: 'Snow · medical officer · before closure', Icon: I.Snow, view: Snow },
  { id: 'decisions', label: 'Decision log', sub: 'Who approved what, and when', Icon: I.Log, view: Decisions },
]

// The tab lives in the URL hash (#mountain), so a refresh or a shared link opens the same screen.
const fromHash = () => {
  const h = window.location.hash.slice(1)
  return TABS.some((t) => t.id === h) ? h : 'school'
}

export default function App() {
  const [tab, setTab] = useState(fromHash)
  useEffect(() => {
    const on = () => setTab(fromHash())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const View = TABS.find((t) => t.id === tab).view

  return (
    <>
      <header className="topbar">
        <div className="topbar-in">
          <a className="brand" href="#school">
            <span className="brand-mark"><I.Logo size={20} /></span>
            <span>
              <span className="brand-name">Winter Safe</span>
              <span className="brand-tag"> · go, wait or move before the deadline</span>
            </span>
          </a>
          <span className="approve-note" title="Nothing is sent until a named person approves it">
            <I.UserCheck size={16} /><span>A person approves every decision</span>
          </span>
        </div>
        <nav className="tabs" aria-label="Decisions">
          {TABS.map(({ id, label, sub, Icon }) => (
            <button key={id} className={`tab ${id === tab ? 'on' : ''}`} aria-current={id === tab ? 'page' : undefined}
              onClick={() => { window.location.hash = id }}>
              <span className="tab-ico"><Icon /></span>
              <span><span className="tab-label">{label}</span><span className="tab-sub">{sub}</span></span>
            </button>
          ))}
        </nav>
      </header>

      <main className="page"><View /></main>

      <footer className="footer">
        <div className="footer-in">
          <div><b>Estimates, not guarantees.</b> Winter Safe never says a road or a morning is safe. It shows what the data supports, how sure it is, and what it cannot see. A person decides.</div>
          <div>Data: OpenStreetMap contributors (ODbL) · Copernicus GLO-30 DEM · Open-Meteo and ERA5 · Iowa Environmental Mesonet · aviationweather.gov · Built on AWS.</div>
        </div>
      </footer>
    </>
  )
}

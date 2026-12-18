import React, { useState } from 'react'
import School from './views/School.jsx'
import Mountain from './views/Mountain.jsx'
import Snow from './views/Snow.jsx'
import Decisions from './views/Decisions.jsx'

const TABS = [
  { id: 'school', label: 'School buses', hazard: 'Fog', view: School },
  { id: 'mountain', label: 'Mountain road', hazard: 'Ice', view: Mountain },
  { id: 'snow', label: 'Snowbound villages', hazard: 'Snow', view: Snow },
  { id: 'decisions', label: 'Decision log', hazard: 'All', view: Decisions },
]

export default function App() {
  const [tab, setTab] = useState('school')
  const View = TABS.find((t) => t.id === tab).view
  return (
    <div className="app">
      <header>
        <div>
          <h1>Winter Safe</h1>
          <p className="sub">Go, wait or move: one decision engine for fog, ice and snow. A person approves every decision.</p>
        </div>
      </header>
      <nav>
        {TABS.map((t) => (
          <button key={t.id} className={t.id === tab ? 'on' : ''} onClick={() => setTab(t.id)}>
            <span className="hz">{t.hazard}</span>{t.label}
          </button>
        ))}
      </nav>
      <main><View /></main>
      <footer>Estimates, not guarantees. Winter Safe never says a road or morning is safe; it shows what the data supports and what it cannot see.</footer>
    </div>
  )
}

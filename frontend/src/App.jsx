import React, { useEffect, useMemo, useState } from 'react'
import Today from './views/Today.jsx'
import School from './views/School.jsx'
import Mountain from './views/Mountain.jsx'
import Snow from './views/Snow.jsx'
import Decisions from './views/Decisions.jsx'
import { ToastProvider } from './components/ui.jsx'
import { api, IS_LOCAL } from './api.js'
import { fmtDate, fmtTime, schoolDeadlines, until } from './lib/time.js'
import * as I from './components/icons.jsx'
import { go } from './lib/nav.js'

// One screen per decider. `profile` links a screen to the cards it produces.
export const SCREENS = [
  { id: 'today', title: 'Today', short: 'Today', sub: 'Every decision at a glance', Icon: I.Today, view: Today },
  { id: 'school', title: 'School buses', short: 'Fog', sub: 'Fog · transport in-charge · 6 am', Icon: I.Fog, view: School, profile: 'school_bus' },
  { id: 'mountain', title: 'Mountain road', short: 'Ice', sub: 'Ice · driver or hotel · departure', Icon: I.Ice, view: Mountain, profile: 'mountain_drive' },
  { id: 'snow', title: 'Snowbound villages', short: 'Snow', sub: 'Snow · medical officer · closure', Icon: I.Snow, view: Snow, profile: 'maternal_move' },
  { id: 'decisions', title: 'Decision log', short: 'Log', sub: 'Who approved what, and when', Icon: I.Log, view: Decisions },
]

// The screen lives in the URL hash (#mountain), so a refresh or a shared link opens the same place.
const fromHash = () => {
  const h = window.location.hash.slice(1)
  return SCREENS.some((s) => s.id === h) ? h : 'today'
}

/** Latest card per decision profile, refreshed whenever a screen creates or approves one. */
function useCards() {
  const [cards, setCards] = useState(null)
  const [online, setOnline] = useState(null)
  useEffect(() => {
    const load = () => api('/cards?limit=100').then((c) => { setCards(c); setOnline(true) }).catch(() => setOnline(false))
    load()
    window.addEventListener('ws:cards', load)
    return () => window.removeEventListener('ws:cards', load)
  }, [])
  const latest = useMemo(() => {
    const m = {}
    for (const c of cards || []) if (!m[c.profile]) m[c.profile] = c   // /cards is newest first
    return m
  }, [cards])
  return { cards, latest, online }
}

function useNow(ms = 30000) {
  const [now, setNow] = useState(new Date())
  useEffect(() => { const t = setInterval(() => setNow(new Date()), ms); return () => clearInterval(t) }, [ms])
  return now
}

export default function App() {
  const [screen, setScreen] = useState(fromHash)
  const { cards, latest, online } = useCards()
  const now = useNow()
  useEffect(() => {
    const on = () => setScreen(fromHash())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])

  const current = SCREENS.find((s) => s.id === screen)
  const View = current.view
  const waiting = (s) => s.profile && latest[s.profile] && latest[s.profile].status !== 'approved'
  const next = schoolDeadlines(now)[0]

  return (
    <ToastProvider>
      <div className="shell">
        <aside className="sidebar" aria-label="Main navigation">
          <a className="brand" href="#today">
            <span className="brand-mark"><I.Logo size={20} /></span>
            <span><span className="brand-name">Winter Safe</span><span className="brand-sub">Decisions before the deadline</span></span>
          </a>
          {SCREENS.map((s, i) => (
            <React.Fragment key={s.id}>
              {i === 1 && <div className="nav-label">Decisions</div>}
              {i === 4 && <div className="nav-label">Records</div>}
              <button className={`nav-item ${s.id === screen ? 'on' : ''}`} aria-current={s.id === screen ? 'page' : undefined} onClick={() => go(s.id)}>
                <span className="nav-ico"><s.Icon size={17} /></span>
                <span className="nav-text"><span className="nav-title">{s.title}</span><span className="nav-sub">{s.sub}</span></span>
                {waiting(s) && <span className="nav-count" title="Latest proposal is waiting for approval">1</span>}
              </button>
            </React.Fragment>
          ))}
          <div className="sidebar-foot">
            <div className="principle">
              <b><I.UserCheck size={16} /> A person approves</b>
              Winter Safe proposes. Nothing reaches parents, drivers or health workers until a named person approves it.
            </div>
            <div className="env">
              <span className={`dot ${online === null ? '' : online ? 'ok' : 'bad'}`} />
              {online === false ? 'Service unreachable' : IS_LOCAL ? 'Local service' : 'AWS · Mumbai (ap-south-1)'}
            </div>
          </div>
        </aside>

        <div className="main">
          <div className="topbar">
            <div className="mobile-brand"><span className="brand-mark"><I.Logo size={17} /></span>Winter Safe</div>
            <nav className="crumbs" aria-label="Breadcrumb">Winter Safe <I.Chevron size={14} /> <b>{current.title}</b></nav>
            <div className="clock">
              <span className="date">{fmtDate(now)}</span>
              <span className="time num">{fmtTime(now)} <span className="time-label">IST</span></span>
              <span className="deadline-pill" title={`Next fixed deadline: ${next.label}`}><I.Clock size={14} /> {next.short} in {until(next.at, now)}</span>
            </div>
          </div>

          <main className="content">
            <View cards={cards} latest={latest} now={now} />
          </main>

          <footer className="foot">
            <div><b>Estimates, not guarantees.</b> Winter Safe never says a road or a morning is safe. It shows what the data supports, how sure it is, and what it cannot see. A person decides.</div>
            <div>Data: OpenStreetMap contributors (ODbL) · Copernicus GLO-30 DEM · Open-Meteo and ERA5 · Iowa Environmental Mesonet · aviationweather.gov · Built on AWS.</div>
          </footer>
        </div>

        <nav className="tabbar" aria-label="Main navigation">
          {SCREENS.map((s) => (
            <button key={s.id} className={s.id === screen ? 'on' : ''} onClick={() => go(s.id)} aria-current={s.id === screen ? 'page' : undefined}>
              <s.Icon size={21} />{s.short}{waiting(s) && <span className="badge-dot" />}
            </button>
          ))}
        </nav>
      </div>
    </ToastProvider>
  )
}

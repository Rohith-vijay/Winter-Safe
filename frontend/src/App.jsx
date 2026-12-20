import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react'
import Landing from './views/Landing.jsx'
import Sos from './views/Sos.jsx'
import DemoBar from './components/DemoBar.jsx'
import WinterSky from './components/WinterSky.jsx'
import { fx, useFx } from './lib/atmosphere.js'
import { withTransition } from './lib/motion.js'
import { DEMO, PRESENT, hashParams } from './lib/demo.js'
import { ToastProvider, SkeletonCard } from './components/ui.jsx'
import { api } from './api.js'
import { LangCtx, useT } from './i18n.js'
import * as I from './components/icons.jsx'

// The map and plan code (Leaflet) loads only when a plan opens, so the first screen stays light on phones.
const Plan = lazy(() => import('./views/Plan.jsx'))
// Screens a first visit does not need load on demand, so the landing page parses less JavaScript.
const Proof = lazy(() => import('./views/Proof.jsx'))
const Decisions = lazy(() => import('./views/Decisions.jsx'))
const School = lazy(() => import('./views/School.jsx'))

// Screen in the URL hash: #/ (trips), #plan/<trip>, #proof, #log, #photo. A refresh or shared link opens the same place.
function parseHash() {
  const [h, qs] = window.location.hash.replace(/^#\/?/, '').split('?')
  const [screen, id] = h.split('/')
  const phase = new URLSearchParams(qs || '').get('phase') === 'recheck' ? 'recheck' : 'evening'
  if (screen === 'plan' && id) return { screen, id, phase }
  if (['proof', 'log', 'photo'].includes(screen)) return { screen }
  return { screen: 'trips' }
}

function useCards(active) {
  const [cards, setCards] = useState(null)
  useEffect(() => {
    if (!active) return undefined
    const load = () => api('/cards?limit=100').then(setCards).catch(() => setCards([]))
    load()
    window.addEventListener('ws:cards', load)
    return () => window.removeEventListener('ws:cards', load)
  }, [active])
  return cards
}

function Shell() {
  const { t, lang, setLang } = useT()
  const [route, setRoute] = useState(parseHash)
  const fxs = useFx()
  // Off the plan screen there is no trip hour: effects fall back to the normal few drifting flakes.
  useEffect(() => { if (route.screen !== 'plan') fx.setConditions(null) }, [route.screen])
  const cards = useCards(route.screen === 'log')
  useEffect(() => {
    const on = () => withTransition(() => { setRoute(parseHash()); window.scrollTo({ top: 0 }) })
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  if (route.screen === 'plan') localStorage.setItem('ws.trip', route.id)
  const lastTrip = route.id || localStorage.getItem('ws.trip') || 'lko-bus-3'

  const tabs = [
    { id: 'trips', href: '#/', label: t('nav_trips'), Icon: I.Route },
    { id: 'plan', href: `#plan/${lastTrip}`, label: t('nav_plan'), Icon: I.Clock },
    { id: 'proof', href: '#proof', label: t('nav_proof'), Icon: I.Shield },
    { id: 'log', href: '#log', label: t('nav_log'), Icon: I.Log },
  ]

  return (
    <div className={`app screen-${route.screen} ${fxs.tier !== 'off' && fxs.conditions.frost ? 'fx-frost' : ''} ${hashParams().get('sos') === '1' ? 'sos-on' : ''}`}>
      <WinterSky />
      <a className="skip" href="#main">Skip to content</a>
      <header className="top">
        <a className="brand" href="#/" aria-label="Winter Safe home">
          <span className="brand-mark"><I.Logo size={18} /></span>
          <span className="brand-name">Winter Safe</span>
        </a>
        <nav className="top-nav" aria-label="Main">
          {tabs.map((x) => (
            <a key={x.id} href={x.href} className={route.screen === x.id ? 'on' : ''} aria-current={route.screen === x.id ? 'page' : undefined}>{x.label}</a>
          ))}
        </nav>
        <button className="fx-btn" onClick={() => fx.setToggle(!fxs.toggle)} aria-pressed={fxs.toggle}
          title={fxs.reducedMotion ? t('fx_reduced') : fxs.tier === 'low' ? t('fx_low') : t('fx_tip')}>
          <I.Snow size={15} /> <span className="fx-label">{t('fx_label')}</span>
        </button>
        <button className="lang-btn" onClick={() => setLang(lang === 'en' ? 'hi' : 'en')} lang={lang === 'en' ? 'hi' : 'en'}
          aria-label={lang === 'en' ? 'हिन्दी में देखें' : 'View in English'}>
          <I.Globe size={16} /> {t('lang_other')}
        </button>
      </header>

      {DEMO && !PRESENT && <DemoBar />}
      <main id="main" className="page">
        {route.screen === 'trips' && <Landing />}
        {route.screen === 'plan' && (
          <Suspense fallback={<div className="wrap"><SkeletonCard lines={6} /></div>}>
            <Plan key={`${route.id}-${route.phase}`} tripId={route.id} initialPhase={route.phase} />
          </Suspense>
        )}
        <Suspense fallback={<div className="wrap"><SkeletonCard lines={6} /></div>}>
          {route.screen === 'proof' && <Proof />}
          {route.screen === 'log' && <div className="wrap legacy"><Decisions cards={cards} /></div>}
          {route.screen === 'photo' && <div className="wrap legacy"><School /></div>}
        </Suspense>
      </main>

      <footer className="foot">
        <p><b>{t('foot_1')}</b> {t('foot_2')}</p>
        <p>{t('foot_3')}</p>
      </footer>

      <nav className="tabbar" aria-label="Main">
        {tabs.map((x) => (
          <a key={x.id} href={x.href} className={route.screen === x.id ? 'on' : ''} aria-current={route.screen === x.id ? 'page' : undefined}>
            <x.Icon size={20} />{x.label}
          </a>
        ))}
      </nav>

      <Sos tripId={route.screen === 'plan' ? route.id : null} />
    </div>
  )
}

export default function App() {
  const [lang, setLangState] = useState(() => {
    const l = localStorage.getItem('ws.lang') === 'hi' ? 'hi' : 'en'
    document.documentElement.lang = l   // before the first render, so dates format in this language
    return l
  })
  const value = useMemo(() => ({
    lang,
    setLang: (l) => { document.documentElement.lang = l; setLangState(l); localStorage.setItem('ws.lang', l) },
  }), [lang])
  useEffect(() => { document.documentElement.lang = lang }, [lang])
  return (
    <LangCtx.Provider value={value}>
      <ToastProvider><Shell /></ToastProvider>
    </LangCtx.Provider>
  )
}

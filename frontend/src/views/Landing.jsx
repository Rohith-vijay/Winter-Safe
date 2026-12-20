import React, { Suspense, lazy } from 'react'
import { useAfterPaint, useCountUp, useNearView } from '../lib/motion.js'
import { useT } from '../i18n.js'
import * as I from '../components/icons.jsx'

// First screen: understood in 20 seconds. One claim, three sourced numbers, three people who open their own plan.
// No photos of real people: simple illustrations drawn in SVG.

function Scene({ kind }) {
  // Small line illustrations, one per person. Decorative: the text beside them carries the meaning.
  if (kind === 'bus') return (
    <svg viewBox="0 0 160 90" aria-hidden="true" className="scene">
      <g className="fogband"><path d="M0 30h160M0 44h160M0 58h160" /></g>
      <path className="road" d="M0 78h160" />
      <rect className="ink" x="38" y="42" width="70" height="30" rx="6" />
      <path className="ink" d="M38 54h70M50 72v6M96 72v6" />
      <circle className="lamp" cx="112" cy="64" r="3" />
    </svg>
  )
  if (kind === 'ice') return (
    <svg viewBox="0 0 160 90" aria-hidden="true" className="scene">
      <path className="hill" d="M0 80 46 26l26 30 22-22 66 46z" />
      <path className="shade" d="M72 56 94 34l22 46H58z" />
      <path className="road ice-road" d="M6 84C40 70 60 76 84 64s44-8 70-4" />
      <circle className="sun" cx="134" cy="20" r="8" />
    </svg>
  )
  return (
    <svg viewBox="0 0 160 90" aria-hidden="true" className="scene">
      <path className="hill" d="M0 82 52 20l30 34 18-16 60 44z" />
      <path className="snowcap" d="m42 32 10-12 10 12-5-2-5 4-5-4zM94 43l6-5 9 9-5-2-5 2z" />
      <path className="road" d="M10 86c26-8 40-24 70-26s46 10 76 4" />
      <g className="flakes"><circle cx="24" cy="14" r="1.6" /><circle cx="118" cy="12" r="1.6" /><circle cx="140" cy="30" r="1.6" /><circle cx="70" cy="10" r="1.6" /></g>
    </svg>
  )
}

const HeroTerrain = lazy(() => import('../components/LandingMaps.jsx').then((m) => ({ default: m.HeroTerrain })))
const WinterNow = lazy(() => import('../components/LandingMaps.jsx').then((m) => ({ default: m.WinterNow })))

function Stat({ v, l, ours }) {
  const [ref, shown] = useCountUp(v)
  return (
    <figure className={`stat ${ours ? 'stat-ours' : ''}`}>
      <div className="stat-v num" ref={ref} aria-label={v}><span aria-hidden="true">{shown}</span></div>
      <figcaption>{l}</figcaption>
    </figure>
  )
}

const PEOPLE = [
  { id: 'lko-bus-3', kind: 'bus', Icon: I.Bus, role: 'p_bus_role', q: 'p_bus_q', when: 'p_bus_when', hazard: I.Fog },
  { id: 'shimla-theog-day', kind: 'ice', Icon: I.Mountain, role: 'p_ice_role', q: 'p_ice_q', when: 'p_ice_when', hazard: I.Ice },
  { id: 'gurez-move-g9', kind: 'snow', Icon: I.Mother, role: 'p_snow_role', q: 'p_snow_q', when: 'p_snow_when', hazard: I.Snow },
]

const MORE = [
  { id: 'delhi-agra-dawn', Icon: I.Fog, name: 'more_agra', note: 'more_agra_note' },
  { id: 'manali-atal-day', Icon: I.Ice, name: 'more_manali', note: 'more_manali_note' },
  { id: 'lko-bus-5', Icon: I.Bus, name: 'more_bus5', note: 'more_bus5_note' },
]

export default function Landing() {
  const { t } = useT()
  const painted = useAfterPaint()
  const [nowRef, nowNear] = useNearView()
  return (
    <div className="landing">
      <div className="hero-stage">
        {/* One map at a time: the hero map is dropped once Winter now scrolls in (weak phones ran out of WebGL memory). */}
        {painted && !nowNear && <Suspense fallback={null}><HeroTerrain /></Suspense>}
        <div className="hero-veil" aria-hidden="true" />
      <section className="hero wrap">
        <div className="kicker"><I.Fog size={15} /><I.Ice size={15} /><I.Snow size={15} /> {t('hero_kicker')}</div>
        <h1 className="display">{t('hero_title')}</h1>
        <p className="hero-lead">{t('hero_lead')}</p>
        <p className="hero-lever"><I.Clock size={17} /> {t('hero_lever')}</p>
      </section>
      </div>

      <section className="wrap stats" aria-label="Numbers">
        <Stat v={t('stat1_v')} l={t('stat1_l')} />
        <Stat v={t('stat2_v')} l={t('stat2_l')} />
        <Stat v={t('stat3_v')} l={t('stat3_l')} ours />
        <p className="stat-src">{t('stat_src')} {t('stat3_src')}</p>
      </section>

      <section className="wrap why" aria-labelledby="why-h">
        <p className="etah">{t('etah')}</p>
        <h2 id="why-h" className="section-h">{t('why_title')}</h2>
        <ul className="why-list">
          <li><I.Fog size={18} /><span>{t('why1')} <a className="why-src" href="https://www.indiatvnews.com/education/news/lucknow-school-timings-changed-amid-rising-cold-and-dense-fog-check-new-schedule-here-2025-12-17-1022176" target="_blank" rel="noreferrer">India TV, 17 Dec 2025</a></span></li>
          <li><I.Ice size={18} /><span>{t('why2')} <a className="why-src" href="https://theprint.in/india/snow-forecast-lahaul-spiti-administration-issues-advisory-for-commuters/3122408/" target="_blank" rel="noreferrer">ThePrint</a></span></li>
          <li><I.Snow size={18} /><span>{t('why3')} <a className="why-src" href="https://www.dailyexcelsior.com/razdan-pass-thrown-open-for-traffic/" target="_blank" rel="noreferrer">Daily Excelsior</a> · <a className="why-src" href="https://en.wikipedia.org/wiki/Razdan_Pass" target="_blank" rel="noreferrer">Razdan Pass</a></span></li>
        </ul>
        <p className="why-end"><I.Clock size={17} /> {t('why_end')}</p>
      </section>

      <section className="wrap people" aria-labelledby="people-h">
        <h2 id="people-h" className="section-h">{t('people_title')}</h2>
        <div className="people-grid">
          {PEOPLE.map((p, i) => (
            <a key={p.id} className="person" href={`#plan/${p.id}`} style={{ '--i': i }}>
              <Scene kind={p.kind} />
              <span className="person-ico" style={{ viewTransitionName: `trip-${p.id}` }} aria-hidden="true"><p.Icon size={20} /></span>
              <div className="person-body">
                <div className="person-role"><p.Icon size={16} /> {t(p.role)}</div>
                <h3>{t(p.q)}</h3>
                <div className="person-when"><p.hazard size={14} /> {t(p.when)}</div>
                <span className="person-cta">{t('open_plan')} <I.Arrow size={16} /></span>
              </div>
            </a>
          ))}
        </div>
        <h3 className="more-h">{t('more_title')}</h3>
        <ul className="more-list">
          {MORE.map((m) => (
            <li key={m.id}><a href={`#plan/${m.id}`}><m.Icon size={16} /><span><b>{t(m.name)}</b><span className="muted">{t(m.note)}</span></span><I.Arrow size={14} /></a></li>
          ))}
        </ul>
      </section>

      <section className="wrap winter-now" aria-labelledby="wn-h" ref={nowRef}>
        <h2 id="wn-h" className="section-h">{t('wn_title')}</h2>
        <p className="muted wn-lead">{t('wn_lead')}</p>
        {nowNear ? <Suspense fallback={<div className="wn-map map-wait" aria-hidden="true" />}><WinterNow t={t} /></Suspense>
          : <div className="wn-map map-wait" aria-hidden="true" />}
      </section>

      <section className="wrap how" aria-labelledby="how-h">
        <h2 id="how-h" className="section-h">{t('how_title')}</h2>
        <ol className="how-steps">
          {['how1', 'how2', 'how3', 'how4'].map((k, i) => <li key={k}><span className="how-n num">{i + 1}</span>{t(k)}</li>)}
        </ol>
      </section>

      <section className="wrap next" aria-labelledby="next-h">
        <h2 id="next-h" className="section-h">{t('next_title')}</h2>
        <div className="next-grid">
          <figure className="stat next-impact">
            <div className="stat-v num">{t('next_impact_v')}</div>
            <figcaption>{t('next_impact_l')}<span className="next-note">{t('next_impact_note')}</span></figcaption>
          </figure>
          <ol className="how-steps next-steps">
            {['next1', 'next2', 'next3', 'next4'].map((k, i) => <li key={k}><span className="how-n num">{i + 1}</span>{t(k)}</li>)}
          </ol>
        </div>
      </section>

      <section className="wrap experimental" aria-labelledby="exp-h">
        <h2 id="exp-h" className="section-h"><I.Beaker size={18} /> {t('exp_title')}</h2>
        <p className="exp-lead">{t('exp_lead')}</p>
        <a className="exp-card" href="#photo">
          <I.Camera size={20} />
          <span><b>{t('exp_photo')}</b><span className="muted">{t('exp_photo_d')}</span></span>
          <I.Arrow size={16} />
        </a>
      </section>
    </div>
  )
}

import React, { useEffect } from 'react'
import { hashParams } from '../lib/demo.js'
import { useT } from '../i18n.js'
import * as I from '../components/icons.jsx'

// Numbers copied from docs/ACCURACY.md (produced by backend/scripts/train_fog.py). Do not edit by hand.
const BACKTEST = [
  ['Delhi', 100, 75, [44, 41], [87, 80]],
  ['Delhi', 200, 95, [70, 66], [104, 90]],
  ['Delhi', 400, 127, [111, 105], [130, 112]],
  ['Delhi', 600, 232, [223, 220], [205, 162]],
  ['Lucknow', 100, 102, [73, 73], [91, 76]],
  ['Lucknow', 200, 121, [88, 91], [92, 83]],
  ['Lucknow', 400, 147, [117, 119], [105, 109]],
  ['Lucknow', 600, 250, [221, 227], [113, 132]],
]
const LIFT = [
  ['Delhi', 100, 152, [5, 14, 25, 36, 55, 70]],
  ['Delhi', 200, 213, [6, 16, 25, 38, 50, 64]],
  ['Lucknow', 100, 202, [3, 15, 24, 33, 48, 66]],
  ['Lucknow', 200, 243, [5, 18, 24, 35, 43, 58]],
]

function Arrow({ a, b, lowerIsBetter }) {
  const better = lowerIsBetter ? b < a : b > a
  const same = a === b
  return (
    <span className={`cmp ${same ? '' : better ? 'up' : 'down'}`}>
      <span className="num">{a}</span> → <b className="num">{b}</b>
      <span className="sr-only">{same ? 'no change' : better ? 'better' : 'worse'}</span>
    </span>
  )
}

function Architecture() {
  // Boxes: x, y, w, h, title, sub
  const B = ({ x, y, w = 168, h = 58, t, s, k = '' }) => (
    <g className={`ab ${k}`}>
      <rect x={x} y={y} width={w} height={h} rx="10" />
      <text x={x + 14} y={y + 24} className="ab-t">{t}</text>
      <text x={x + 14} y={y + 43} className="ab-s">{s}</text>
    </g>
  )
  const A = ({ d, dash }) => <path d={d} className={`aa ${dash ? 'dash' : ''}`} markerEnd="url(#ah)" />
  return (
    <svg viewBox="0 0 760 360" className="arch" role="img" aria-labelledby="arch-t arch-d">
      <title id="arch-t">Winter Safe on AWS</title>
      <desc id="arch-d">Phone and browser load the app from AWS Amplify Hosting and call an HTTP API on API Gateway. One Lambda container runs the fog, ice and snow engines and stores cards, trips and reports in DynamoDB with a 2-hour TTL on reports. Bedrock only words messages. SNS emails approved messages and overdue alerts. EventBridge Scheduler runs the 8:15 pm plan, the 5:30 am re-check, one-shot overdue checks and a 5-minute warm-up. Map imagery comes from Terrain Tiles on AWS Open Data and Sentinel-2 cloudless by EOX.</desc>
      <defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" /></marker></defs>
      <B x={16} y={30} w={150} t="Phone / browser" s="PWA, works offline" k="ext" />
      <B x={16} y={150} w={150} t="AWS Amplify Hosting" s="web app, HTTPS + CDN" />
      <B x={226} y={30} t="API Gateway" s="HTTP API" />
      <B x={226} y={150} h={84} t="Lambda (container)" s="fog · ice · snow engines" />
      <text x={240} y={222} className="ab-s">trip plans, SOS, reports</text>
      <B x={470} y={30} t="Amazon Bedrock" s="reads words, words replies" k="ai" />
      <B x={470} y={120} t="DynamoDB" s="cards, trips, TTL pins" />
      <B x={470} y={210} t="Amazon SNS" s="email to contacts" />
      <B x={226} y={282} w={410} h={58} t="EventBridge Scheduler" s="20:15 plan · 05:30 re-check · overdue checks · 5-min warm-up" />
      <B x={648} y={120} w={100} h={74} t="Open data" s="Open-Meteo" k="ext" />
      <text x={662} y={182} className="ab-s">METAR, OSM</text>
      <text x={662} y={198} className="ab-s">Terrain Tiles</text>
      <A d="M91 88v58" />
      <A d="M166 59h56" />
      <A d="M310 88v58" />
      <A d="M394 165h72" />
      <A d="M394 192l74-37" />
      <A d="M394 210l72 22" />
      <A d="M394 170 470 70" dash />
      <A d="M430 282v-46" />
      <A d="M646 157h-8" dash />
    </svg>
  )
}

export default function Proof() {
  const { t } = useT()
  // #proof?focus=aws (or backtest) scrolls that panel into view once it has rendered.
  useEffect(() => {
    const sel = { aws: '.panel.arch', backtest: '.panel.backtest' }[hashParams().get('focus')]
    if (sel) setTimeout(() => document.querySelector(sel)?.scrollIntoView({ block: 'center', behavior: 'instant' }), 300)
  }, [])
  return (
    <div className="proof wrap">
      <header className="proof-head">
        <div className="kicker"><I.Shield size={15} /> {t('proof_title')}</div>
        <h1 className="display sm">{t('proof_lead')}</h1>
      </header>

      <section className="panel backtest">
        <h2 className="panel-h">{t('bt_title')}</h2>
        <p className="muted">{t('bt_lead')}</p>
        <div className="table-wrap">
          <table className="tbl">
            <thead><tr><th>{t('bt_air')}</th><th>{t('bt_lim')}</th><th className="r">{t('bt_fog')}</th><th>{t('bt_caught')}</th><th>{t('bt_fa')}</th></tr></thead>
            <tbody>
              {BACKTEST.map(([air, lim, fog, c, f]) => (
                <tr key={air + lim}>
                  <td>{t('air_' + air)}</td><td className="num">{lim} m</td><td className="r num">{fog}</td>
                  <td><Arrow a={c[0]} b={c[1]} /></td><td><Arrow a={f[0]} b={f[1]} lowerIsBetter /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="hint">{t('bt_note')}</p>
      </section>

      <section className="panel">
        <h2 className="panel-h">{t('lift_title')}</h2>
        <p className="muted">{t('lift_lead')}</p>
        <div className="table-wrap">
          <table className="tbl">
            <thead><tr><th>{t('bt_air')}</th><th>{t('bt_lim')}</th><th className="r">n</th>{['+30', '+60', '+90', '+120', '+150', '+180'].map((x) => <th key={x} className="r">{x} min</th>)}</tr></thead>
            <tbody>
              {LIFT.map(([air, lim, n, v]) => (
                <tr key={air + lim}><td>{t('air_' + air)}</td><td className="num">{lim} m</td><td className="r num">{n}</td>
                  {v.map((x, i) => <td key={i} className="r num"><span className="lift-bar" style={{ '--v': `${x}%` }} />{x}%</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="hint">{t('lift_note')}</p>
      </section>

      <section className="panel">
        <h2 className="panel-h">{t('ice_title')}</h2>
        <p>{t('ice_body')}</p>
        <p className="hint">Replay of 24 Jan 2026 (29 cm of snow in the previous 48 h): leaving at 7:00 gives 109 likely icy stretches of 200 m; leaving between 12:00 and 13:00 gives none; the plan picks 12:30.</p>
      </section>

      <section className="panel">
        <h2 className="panel-h">{t('more_title')}</h2>
        <ul className="sources">
          {t('more_items').map(([k, v]) => <li key={k}><b>{k}:</b> {v}</li>)}
        </ul>
      </section>

      <section className="panel">
        <h2 className="panel-h">{t('rules_title')}</h2>
        <ul className="rules">
          {['rule1', 'rule2', 'rule3', 'rule4'].map((k) => <li key={k}><I.Check size={16} />{t(k)}</li>)}
        </ul>
      </section>

      <section className="panel arch">
        <h2 className="panel-h">{t('arch_title')}</h2>
        <Architecture />
        <p className="hint">Region ap-south-1 (Mumbai). Template: infra/template.yaml (AWS SAM). No SMS from the server: India requires DLT registration, so the phone's own SMS and WhatsApp send messages.</p>
      </section>

      <section className="panel">
        <h2 className="panel-h">{t('data_title')}</h2>
        <ul className="sources">
          {t('src_list').map(([k, v]) => <li key={k}><b>{k}:</b> {v}</li>)}
        </ul>
      </section>
    </div>
  )
}

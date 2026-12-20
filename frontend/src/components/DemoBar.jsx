import React from 'react'
import { useT } from '../i18n.js'
import * as I from './icons.jsx'

// The ?demo=1 story: the same eight steps, in the same order, on replayed real days, every time.
// Each step is a place in the app (a URL hash); the caption says what to look at there.
// Ten steps, in the order of the video.
export const STORY = ['#/', '#plan/lko-bus-3', '#plan/lko-bus-3?phase=recheck', '#plan/lko-bus-3?phase=recheck&at=fleet',
  '#plan/shimla-theog-day', '#plan/shimla-theog-day?at=play', '#plan/shimla-theog-day?at=ways', '#plan/lko-bus-3?ask=1',
  '#plan/gurez-move-g9', '#proof']

export default function DemoBar() {
  const { t } = useT()
  const [i, setI] = React.useState(() => Number(sessionStorage.getItem('ws.demo') || 0))
  const steps = t('demo_steps')
  const go = (k) => {
    const n = Math.max(0, Math.min(STORY.length - 1, k))
    sessionStorage.setItem('ws.demo', String(n))
    setI(n)
    if (window.location.hash !== STORY[n]) window.location.hash = STORY[n]
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const last = i === STORY.length - 1
  return (
    <aside className="demo-bar" aria-label={t('demo_label')}>
      <div className="demo-inner">
        <span className="demo-step"><I.Play size={13} />{t('demo_label')} · {t('demo_of', { i: i + 1, n: STORY.length })}</span>
        <p className="demo-text" aria-live="polite">{steps[i]}</p>
        <div className="demo-btns">
          <button className="btn ghost sm" onClick={() => go(i - 1)} disabled={i === 0}>{t('demo_back')}</button>
          <button className="btn primary sm" onClick={() => go(last ? 0 : i + 1)}>{last ? t('demo_restart') : t('demo_next')}</button>
        </div>
      </div>
      <div className="demo-progress" aria-hidden="true"><i style={{ width: `${((i + 1) / STORY.length) * 100}%` }} /></div>
    </aside>
  )
}

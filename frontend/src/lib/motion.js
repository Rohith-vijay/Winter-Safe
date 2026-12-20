import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

// Motion without a library: the browser's View Transitions API for page and shared-element transitions,
// CSS for the rest. One easing family (see round3.css). Everything is skipped with reduced motion,
// and browsers without View Transitions simply change page without animating.

export const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

// Run a state update inside a view transition when the browser supports it.
export function withTransition(update) {
  if (typeof document === 'undefined' || !document.startViewTransition || reducedMotion()) { update(); return }
  // A newer transition skips the older one; that rejection is expected, so it is caught, not logged.
  const vt = document.startViewTransition(() => flushSync(update))
  for (const p of [vt.ready, vt.finished, vt.updateCallbackDone]) p?.catch(() => {})
}

// Count a number up from 0 when it first scrolls into view. Keeps the text's own formatting
// ("14,617", "109 → 0"): only the leading number animates; the rest appears when it lands.
export function useCountUp(text, ms = 900) {
  const ref = useRef(null)
  const m = /^([\d,]+)(.*)$/.exec(text || '')
  const target = m ? Number(m[1].replace(/,/g, '')) : null
  // Starts on the final text, so a screenshot, crawler or slow device never shows a bare 0.
  const [shown, setShown] = useState(text)
  useEffect(() => {
    if (target == null || reducedMotion()) { setShown(text); return undefined }
    const el = ref.current
    let raf = 0
    const run = () => {
      const t0 = performance.now()
      const tick = (now) => {
        const k = Math.min(1, (now - t0) / ms)
        const e = 1 - (1 - k) ** 3                      // ease-out cubic, same family as the CSS curve
        const v = Math.round(target * e).toLocaleString('en-IN')
        setShown(k < 1 ? v : text)
        if (k < 1) raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
    }
    if (!el || !('IntersectionObserver' in window)) { run(); return () => cancelAnimationFrame(raf) }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { io.disconnect(); run() } }, { threshold: 0.4 })
    io.observe(el)
    return () => { io.disconnect(); cancelAnimationFrame(raf) }
  }, [text, target, ms])
  return [ref, shown]
}

// Mount something heavy only once it is near the viewport (and after first paint).
export function useNearView(margin = '200px') {
  const ref = useRef(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || !('IntersectionObserver' in window)) { setNear(true); return undefined }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); io.disconnect() } }, { rootMargin: margin })
    io.observe(el)
    return () => io.disconnect()
  }, [margin])
  return [ref, near]
}

// Wait for the browser to be idle after first paint before starting optional work.
export function useAfterPaint(delay = 600) {
  const [ok, setOk] = useState(false)
  useEffect(() => {
    let id
    const go = () => setOk(true)
    if ('requestIdleCallback' in window) id = window.requestIdleCallback(go, { timeout: delay * 3 })
    else id = setTimeout(go, delay)
    return () => ('cancelIdleCallback' in window ? window.cancelIdleCallback(id) : clearTimeout(id))
  }, [delay])
  return ok
}

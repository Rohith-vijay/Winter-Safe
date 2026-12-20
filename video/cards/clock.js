// Card clock: the recorder calls __go() when recording starts; data-at is in seconds of the voiceover,
// which starts LEAD seconds into the clip. data-off hides an element again.
const LEAD = 1.0
window.__go = () => {
  const t0 = performance.now()
  const els = [...document.querySelectorAll('[data-at],[data-off]')]
  const tick = () => {
    const v = (performance.now() - t0) / 1000 - LEAD
    els.forEach((e) => {
      const on = e.dataset.at !== undefined && v >= +e.dataset.at
      const off = e.dataset.off !== undefined && v >= +e.dataset.off
      e.classList.toggle('on', on && !off); e.classList.toggle('off', off)
    })
    document.querySelectorAll('[data-count]').forEach((e) => {
      const a = +e.dataset.countAt, d = +e.dataset.countDur, to = +e.dataset.count
      const k = Math.max(0, Math.min(1, (v - a) / d)), ease = 1 - (1 - k) ** 3
      e.textContent = Math.round(to * ease).toLocaleString('en-IN')
    })
    requestAnimationFrame(tick)
  }
  tick()
}

// ?demo=1 pins every plan to its replay day and hides the live switch, so the video story is repeatable.
const sp = new URLSearchParams(window.location.search)
export const DEMO = sp.get('demo') === '1'
// ?present=1 is the recording mode: no demo bar, footer, floating SOS button (unless #...&sos=1) or scrollbar,
// and a steadier 3D camera. It changes nothing a normal visitor sees.
export const PRESENT = sp.get('present') === '1'
if (PRESENT) document.documentElement.classList.add('present')

/** Parameters after the ? in the hash, e.g. #plan/shimla-theog-day?hour=07:00&focus=map */
export const hashParams = () => new URLSearchParams(window.location.hash.split('?')[1] || '')

const IST = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' })
/** Index of the hour whose local (IST) clock time is closest to "HH:MM", or -1. */
export function hourIndex(hours, hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || '')
  if (!m || !hours?.length) return -1
  const want = Number(m[1]) * 60 + Number(m[2])
  let best = -1, gap = Infinity
  hours.forEach((h, i) => {
    const [hh, mm] = IST.format(new Date(h.t)).split(':').map(Number)
    const d = Math.abs(hh * 60 + mm - want)
    if (d < gap) { gap = d; best = i }
  })
  return best
}

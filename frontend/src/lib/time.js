// Every decider works on Indian Standard Time, whatever the device clock zone is.
const IST_OFFSET_MIN = 330

const istParts = (d = new Date()) => {
  const t = new Date(d.getTime() + IST_OFFSET_MIN * 60000)
  return { y: t.getUTCFullYear(), m: t.getUTCMonth(), d: t.getUTCDate(), h: t.getUTCHours(), min: t.getUTCMinutes() }
}

/** Next moment it is hh:mm in IST (today if still ahead, else tomorrow). */
export function nextIST(hh, mm = 0, now = new Date()) {
  const p = istParts(now)
  let t = Date.UTC(p.y, p.m, p.d, hh, mm) - IST_OFFSET_MIN * 60000
  if (t <= now.getTime()) t += 24 * 3600 * 1000
  return new Date(t)
}

/** "9 h 40 min", "25 min", "now". */
export function until(target, now = new Date()) {
  const m = Math.max(0, Math.round((target - now) / 60000))
  if (m < 1) return 'now'
  const h = Math.floor(m / 60)
  return h ? `${h} h ${m % 60} min` : `${m} min`
}

export const fmtTime = (d) => new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' })
// Day and month names follow the page language (set on <html lang> by App before it re-renders).
const loc = () => (typeof document !== 'undefined' && document.documentElement.lang === 'hi' ? 'hi-IN' : 'en-IN')
export const fmtDate = (d) => new Date(d).toLocaleDateString(loc(), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
export const fmtDay = (d) => new Date(d).toLocaleDateString(loc(), { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })

/** Today's date in IST as YYYY-MM-DD. */
export function todayIST(now = new Date()) {
  const p = istParts(now)
  return `${p.y}-${String(p.m + 1).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`
}

/** Whole days from today (IST) to a YYYY-MM-DD date; negative means in the past. */
export function daysFromToday(isoDate, now = new Date()) {
  if (!isoDate) return null
  const a = Date.parse(todayIST(now) + 'T00:00:00Z')
  const b = Date.parse(isoDate + 'T00:00:00Z')
  return Math.round((b - a) / 86400000)
}

/** The two fixed deadlines in the school workflow. */
export function schoolDeadlines(now = new Date()) {
  return [
    { key: 'outlook', label: '8 pm fog outlook', short: '8 pm outlook', at: nextIST(20, 0, now) },
    { key: 'photo', label: '6 am board photo', short: '6 am photo', at: nextIST(6, 0, now) },
  ].sort((a, b) => a.at - b.at)
}

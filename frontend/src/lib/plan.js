import { fmtTime } from './time.js'
import * as I from '../components/icons.jsx'

// Three risk levels only. "go" means no hazard signal from the engines: grey, never green,
// because green would read as "safe". Every level also has an icon and a label: colour is never alone.
export const LEVEL = {
  go: { key: 'level_go', Icon: I.Dot, cls: 'lv-go' },
  caution: { key: 'level_caution', Icon: I.Alert, cls: 'lv-caution' },
  avoid: { key: 'level_avoid', Icon: I.Ban, cls: 'lv-avoid' },
  not_covered: { key: 'level_not_covered', Icon: I.EyeOff, cls: 'lv-nc' },
}
// An hour an engine cannot see is shown as "not covered" (hatched), never as "no signal".
export const lvOf = (h) => (h?.coverage === 'not_covered' ? 'not_covered' : h?.level || 'go')
export const SEG = { H: 'avoid', C: 'caution', N: 'go' }
export const TRIP_ICON = { school_bus: I.Bus, fog_drive: I.Route, mountain_drive: I.Mountain, maternal_move: I.Mother }
export const HAZARD_ICON = { fog: I.Fog, ice: I.Ice, closure: I.Snow, dark: I.Moon }

const pct = (x) => `${Math.round(x * 100)}%`

/** A reason from the server -> { Icon, text, tip } in the current language (numbers come from the server). */
export function reasonView(r, t) {
  const tip = t(`tip_${r.code}`)
  if (r.code === 'fog') {
    if (r.probability == null) {
      const k = /Night/.test(r.text) ? 'r_fog_none_night' : /No fog forecast/.test(r.text) ? 'r_fog_none_site' : 'r_fog_none_day'
      return { Icon: I.Fog, text: t(k), tip, level: r.level }
    }
    const lim = (r.text.match(/below (\d+) m/) || [])[1] || ''
    const head = r.source === 'measured' ? t('r_fog_measured', { lim }) : t('r_fog', { lim, p: pct(r.outlook) })
    const lift = r.lift_chance > 0 ? ` · ${t('r_fog_lift', { l: pct(r.lift_chance) })}` : ''
    return { Icon: I.Fog, text: head + lift, big: pct(r.probability), bigLabel: t('m_fog'), tip, level: r.level }
  }
  if (r.code === 'ice') {
    const main = r.high || r.caution ? t('r_ice', { h: r.high, c: r.caution }) : t('r_ice_none')
    const many = r.high > 0
    return { Icon: I.Ice, text: `${main} · ${t('r_shade', { s: pct(r.shaded_share) })}`, big: String(many ? r.high : r.caution),
      bigLabel: t(many ? 'm_ice_high' : 'm_ice_caution'), tip, level: r.level }
  }
  if (r.code === 'ice_return') {
    const when = fmtTime(r.leave)
    const main = r.high || r.caution ? t('r_ice_back', { h: r.high, c: r.caution, time: when }) : t('r_ice_back_none', { time: when })
    return { Icon: I.Ice, text: main, tip: t('tip_ice_return'), level: r.level }
  }
  if (r.code === 'closure') {
    return { Icon: I.Snow, text: `${t('r_closure', { cm: Math.round(r.snow_cm), lim: Math.round(r.closure_cm) })} · ${t('r_scen', { n: r.scenarios_closed })}`,
      big: `${Math.round(r.snow_cm)} cm`, bigLabel: t('m_snow'), tip, level: r.level }
  }
  const m = r.minutes_after_sunset ?? r.minutes_before_sunrise
  const dark = t(r.minutes_after_sunset != null ? 'r_dark_after' : 'r_dark_before', { m })
  return { Icon: I.Moon, text: r.code === 'dark_return' ? `${t('way_back')}: ${dark}` : dark, tip: t('tip_dark'), level: r.level }
}

export const sameHour = (a, b) => a && b && new Date(a).getTime() === new Date(b).getTime()

/** sms: and WhatsApp links with a prefilled message (the phone sends it, not our server). */
export function shareLinks(text) {
  const enc = encodeURIComponent(text)
  return { sms: `sms:?&body=${enc}`, whatsapp: `https://wa.me/?text=${enc}` }
}

/** Index of the hour nearest to an ISO time (the best departure may fall on a half hour). */
export function nearestHour(hours, iso) {
  if (!iso) return 0
  const x = new Date(iso).getTime()
  let k = 0
  hours.forEach((h, i) => { if (Math.abs(new Date(h.t) - x) < Math.abs(new Date(hours[k].t) - x)) k = i })
  return k
}

import { useSyncExternalStore } from 'react'

// The weather-reactive effects layer reads one small store:
//   conditions: what the selected trip and hour look like (from the plan's own data, never invented)
//   tier:       how much effect this device and user allow ('off' | 'low' | 'full')
// The plan screen publishes conditions; the header toggle, SOS, reduced motion, tab visibility and the
// battery decide the tier. The visual layer (WinterSky) only reads; it never decides.

export const NORMAL = { snow: 0.12, haze: 0, frost: false, ice: false, source: 'default' }

// Map an hour of a plan to effect intensities (0..1). Each one names the field it came from.
export function conditionsFor(hour, tripType) {
  if (!hour) return NORMAL
  const w = hour.wx || {}
  const fog = hour.reasons?.find((r) => r.code === 'fog')
  const ice = hour.reasons?.some((r) => (r.code === 'ice' || r.code === 'ice_return') && r.level === 'avoid')
  // Snowfall rate (cm/h of fresh snow): 0 gives the normal few drifting flakes; about 1 cm/h is heavy.
  const rate = Number.isFinite(w.snow_cm_h) ? w.snow_cm_h : 0
  const snow = rate <= 0.02 ? NORMAL.snow : Math.min(1, 0.25 + rate * 0.6)
  // Haze: the fog probability on fog trips; otherwise cloud and falling snow thicken it a little.
  let haze = 0
  if (fog?.probability != null) haze = Math.min(1, fog.probability)
  else if (fog?.measured_m != null) haze = fog.measured_m < 200 ? 0.9 : 0.5
  else if (!['school_bus', 'fog_drive'].includes(tripType)) haze = Math.min(0.5, (w.cloud_pct || 0) / 300 + rate * 0.15)
  // Frost: the coldest road surface on the journey (ice trips) or the air (others) at or below 0 °C.
  const cold = Number.isFinite(w.surface_min_c) ? w.surface_min_c : w.temp_c
  return { snow, haze, frost: Number.isFinite(cold) && cold <= 0, ice: !!ice, source: 'plan' }
}

// Device and user rules. Any one of these turns effects off: the toggle, reduced motion, the SOS screen.
// Low battery (under 20% and not charging), a hidden tab or a low-end device reduces them.
export function effectsTier({ toggle = true, reducedMotion = false, sos = false, hidden = false, battery = null, cores = 8, memory = 8 } = {}) {
  if (!toggle || reducedMotion || sos) return 'off'
  if (hidden) return 'paused'
  if (battery && !battery.charging && battery.level < 0.2) return 'low'
  if (cores <= 4 || memory <= 2) return 'low'
  return 'full'
}

// ---- tiny store (no context needed; any component can read it)
const state = {
  conditions: NORMAL,
  toggle: (() => { try { return localStorage.getItem('ws.fx') !== 'off' } catch { return true } })(),
  reducedMotion: typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  sos: false,
  hidden: typeof document !== 'undefined' && document.hidden,
  battery: null,
  cores: (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 8,
  memory: (typeof navigator !== 'undefined' && navigator.deviceMemory) || 8,
}
let snap = { ...state, tier: effectsTier(state) }
const subs = new Set()
function set(patch) {
  Object.assign(state, patch)
  snap = { ...state, tier: effectsTier(state) }
  subs.forEach((f) => f())
}
export const fx = {
  set,
  setConditions: (c) => set({ conditions: c || NORMAL }),
  setToggle: (on) => { try { localStorage.setItem('ws.fx', on ? 'on' : 'off') } catch { /* private mode */ } set({ toggle: on }) },
  setSos: (on) => set({ sos: on }),
  get: () => snap,
  subscribe: (f) => { subs.add(f); return () => subs.delete(f) },
}
export const useFx = () => useSyncExternalStore(fx.subscribe, fx.get, fx.get)

// Browser signals, wired once.
if (typeof window !== 'undefined') {
  const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)')
  mq?.addEventListener?.('change', (e) => set({ reducedMotion: e.matches }))
  document.addEventListener('visibilitychange', () => set({ hidden: document.hidden }))
  navigator.getBattery?.().then((b) => {
    const upd = () => set({ battery: { level: b.level, charging: b.charging } })
    upd()
    b.addEventListener('levelchange', upd)
    b.addEventListener('chargingchange', upd)
  }).catch(() => {})
}

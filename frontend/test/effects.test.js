import { describe, expect, it } from 'vitest'
import { NORMAL, conditionsFor, effectsTier } from '../src/lib/atmosphere.js'
import { hasWebGL } from '../src/lib/webgl.js'

describe('effects tier', () => {
  it('is off with reduced motion, on the SOS screen, or when the user turns it off', () => {
    expect(effectsTier({ reducedMotion: true })).toBe('off')
    expect(effectsTier({ sos: true })).toBe('off')
    expect(effectsTier({ toggle: false })).toBe('off')
    expect(effectsTier({ reducedMotion: true, battery: { level: 0.9, charging: true } })).toBe('off')
  })
  it('pauses in a hidden tab and reduces on low battery or a light device', () => {
    expect(effectsTier({ hidden: true })).toBe('paused')
    expect(effectsTier({ battery: { level: 0.19, charging: false } })).toBe('low')
    expect(effectsTier({ battery: { level: 0.19, charging: true } })).toBe('full')
    expect(effectsTier({ cores: 2 })).toBe('low')
    expect(effectsTier({})).toBe('full')
  })
})

describe('conditions from the plan hour', () => {
  it('falls back to a few drifting flakes with no hour or no snowfall', () => {
    expect(conditionsFor(null)).toEqual(NORMAL)
    expect(conditionsFor({ wx: { snow_cm_h: 0, temp_c: 5 }, reasons: [] }, 'mountain_drive').snow).toBe(NORMAL.snow)
  })
  it('scales snow with the forecast snowfall rate', () => {
    const light = conditionsFor({ wx: { snow_cm_h: 0.1 }, reasons: [] }, 'maternal_move').snow
    const heavy = conditionsFor({ wx: { snow_cm_h: 3 }, reasons: [] }, 'maternal_move').snow
    expect(light).toBeGreaterThan(NORMAL.snow)
    expect(heavy).toBe(1)
  })
  it('takes haze from the fog probability and frost from the road surface', () => {
    const c = conditionsFor({ wx: { temp_c: 9 }, reasons: [{ code: 'fog', probability: 0.57, level: 'avoid' }] }, 'school_bus')
    expect(c.haze).toBeCloseTo(0.57)
    expect(c.frost).toBe(false)
    expect(conditionsFor({ wx: { temp_c: 3, surface_min_c: -6.2 }, reasons: [] }, 'mountain_drive').frost).toBe(true)
  })
  it('treats missing values as unknown, not zero risk', () => {
    const c = conditionsFor({ wx: { snow_cm_h: null, temp_c: null }, reasons: [] }, 'mountain_drive')
    expect(c.frost).toBe(false)
    expect(c.snow).toBe(NORMAL.snow)
  })
})

describe('map fallback', () => {
  it('uses the 2D map when WebGL is unavailable or throws', () => {
    expect(hasWebGL({ createElement: () => ({ getContext: () => null }) })).toBe(false)
    expect(hasWebGL({ createElement: () => { throw new Error('blocked') } })).toBe(false)
    expect(hasWebGL(null)).toBe(false)
    expect(hasWebGL({ createElement: () => ({ getContext: (k) => (k === 'webgl' ? {} : null) }) })).toBe(true)
  })
})

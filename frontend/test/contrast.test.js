import { describe, expect, it } from 'vitest'
import { over, ratio } from '../src/lib/contrast.js'

// Worst-case backdrops: the darkest sky stop, and the sky under full fog haze (lighter, but checked anyway).
const SKY = '#dde8f5'
const FOGGED = over([226, 232, 240, 0.85], SKY)
const INK = { ink: '#0f172a', 'ink-2': '#1e293b', 'ink-3': '#475569', 'ink-4': '#5f6c80' }

// Every text surface that sits over the effects layer: [name, rgba surface, text colours used on it].
const PANELS = [
  ['header (.top)', [255, 255, 255, 0.78], ['ink', 'ink-2', 'ink-3']],
  ['frosted panel (--frost)', [255, 255, 255, 0.84], ['ink', 'ink-2', 'ink-3', 'ink-4']],
  ['map legend and player', [255, 255, 255, 0.96], ['ink', 'ink-2', 'ink-3']],
  ['tab bar (mobile)', [255, 255, 255, 0.9], ['ink', 'ink-3']],
  ['hero lever note', [255, 255, 255, 0.62], ['ink', 'ink-2', 'ink-3']],
]

describe('AA contrast over the effects layer', () => {
  for (const [name, surface, inks] of PANELS) {
    for (const backdrop of [SKY, FOGGED]) {
      const bg = over(surface, backdrop)
      for (const k of inks) {
        it(`${k} on ${name}${backdrop === SKY ? '' : ' (fog on)'} is at least 4.5:1`, () => {
          expect(ratio(INK[k], bg)).toBeGreaterThanOrEqual(4.5)
        })
      }
    }
  }
  it('small grey text directly on the sky (stat sources, footer) uses ink-3 and passes', () => {
    expect(ratio(INK['ink-3'], SKY)).toBeGreaterThanOrEqual(4.5)
  })
  it('the white map pane tag on its dark chip passes over a white map', () => {
    expect(ratio('#ffffff', over([15, 23, 42, 0.82], '#ffffff'))).toBeGreaterThanOrEqual(4.5)
  })
})

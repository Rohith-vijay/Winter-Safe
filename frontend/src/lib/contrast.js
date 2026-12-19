// WCAG 2.x contrast for the text and surface pairs the panels use, with translucent surfaces composited
// over the worst backdrop they can sit on. test/contrast.test.js fails the build if any pair drops below AA.
const hex = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255] }
export function over([r, g, b, a], under) {
  const [ur, ug, ub] = Array.isArray(under) ? under : hex(under)
  return [r * a + ur * (1 - a), g * a + ug * (1 - a), b * a + ub * (1 - a)]
}
const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
const lum = (rgb) => { const [r, g, b] = (Array.isArray(rgb) ? rgb : hex(rgb)).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
export function ratio(fg, bg) {
  const a = lum(fg), b = lum(bg)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

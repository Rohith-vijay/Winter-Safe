// v3: records one screen clip per shot of script3.json in presenter mode (?demo=1&present=1), every shot from a deep link.
// Viewport 1280x720 CSS at deviceScaleFactor 1.5, so text is 1.5x larger in the 1920x1080 frame. Frames come from Chrome's own
// screencast as JPEG (quality 90) with timestamps; ffmpeg rebuilds them into constant 30 fps clips.
// Usage: node record.mjs [ids...]   e.g. node record.mjs 04 05
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const BASE = process.env.BASE || 'http://localhost:5173'
const ROOT = path.resolve(import.meta.dirname, '..')
const RAW = path.join(ROOT, 'raw3'); fs.mkdirSync(RAW, { recursive: true })
const TIMING = JSON.parse(fs.readFileSync(path.join(ROOT, 'vo3', 'timing.json'), 'utf8'))
const ONLY = process.argv.slice(2)
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a)

// A soft white ring that follows the mouse and pulses on click (the OS cursor is not in the screencast).
const CURSOR = `(() => {
  const add = () => {
    if (document.getElementById('__cur')) return
    const c = document.createElement('div'); c.id = '__cur'
    c.style.cssText = 'position:fixed;left:-50px;top:-50px;width:28px;height:28px;margin:-14px 0 0 -14px;border-radius:50%;' +
      'background:rgba(255,255,255,.28);border:2.5px solid #fff;box-shadow:0 0 0 2px rgba(15,23,42,.55),0 2px 10px rgba(0,0,0,.35);' +
      'pointer-events:none;z-index:2147483647'
    document.documentElement.appendChild(c)
    addEventListener('mousemove', (e) => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px' }, true)
    addEventListener('mousedown', () => c.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.9)', opacity: .5 }, { transform: 'scale(1)' }], { duration: 420 }), true)
  }
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', add); else add()
})()`
const PREFS = `try { localStorage.setItem('ws.lang', 'en'); localStorage.setItem('ws.approver', 'Transport head');
  localStorage.removeItem('ws.effects') } catch (e) {}
  // recording only: instant programmatic scrolls, so positions measured for the mouse are where things are
  document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.scrollBehavior = 'auto' })`

let mouse = { x: 640, y: 360 }
async function moveTo(page, x, y, ms = 600, every = 16) {
  // paced by the clock, not by step count: heavy pages (a drag re-renders the map) would otherwise stretch it
  const from = { ...mouse }, t0 = Date.now()
  for (;;) {
    const k = Math.min(1, (Date.now() - t0) / ms), e = k < .5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2
    await page.mouse.move(from.x + (x - from.x) * e, from.y + (y - from.y) * e)
    if (k >= 1) break
    await wait(every)
  }
  mouse = { x, y }
}
async function centre(page, sel) {
  const el = page.locator(sel).first()
  await el.scrollIntoViewIfNeeded()
  const b = await el.boundingBox()
  if (!b) throw new Error('not visible: ' + sel)
  return [b.x + b.width / 2, b.y + b.height / 2, b]
}
async function click(page, sel, ms = 650) {
  const [x, y] = await centre(page, sel)
  await moveTo(page, x, y, ms); await wait(180)
  await page.mouse.down(); await wait(70); await page.mouse.up()
}
async function smoothScroll(page, toY, ms) {
  await page.evaluate(async ([to, ms]) => {
    const from = scrollY, t0 = performance.now()
    await new Promise((res) => {
      const f = (now) => { const k = Math.min(1, (now - t0) / ms); const e = k < .5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2
        scrollTo(0, from + (to - from) * e); k < 1 ? requestAnimationFrame(f) : res() }
      requestAnimationFrame(f)
    })
  }, [toY, ms])
}
const yOf = (page, sel, off = 0) => page.evaluate(([s, o]) => {
  const el = document.querySelector(s); return el ? el.getBoundingClientRect().top + scrollY - o : 0 }, [sel, off])

async function settle(page, ms = 1500) {
  // nothing loading: no spinner, no 'Loading' text, maps idle enough
  const t0 = Date.now()
  for (;;) {
    const busy = await page.evaluate(() => !!document.querySelector('.spin, .adv-spin, .skeleton, .progress-note, [aria-busy="true"]')
      || /Loading/i.test(document.querySelector('main')?.innerText.slice(0, 400) || ''))
    if (!busy || Date.now() - t0 > 30000) break
    await wait(250)
  }
  await wait(ms)
}
async function go(page, hash, demoIdx) {
  await page.evaluate((i) => sessionStorage.setItem('ws.demo', String(i)), demoIdx)
  await page.goto(BASE + '/?demo=1&present=1' + hash); await page.reload(); await page.waitForLoadState('load'); await settle(page)
}

// ---- recording -------------------------------------------------------------------------------------
async function record(page, id, fn) {
  const dir = path.join(RAW, id); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true })
  const cdp = await page.context().newCDPSession(page)
  const frames = []; const writes = []; let n = 0; const bad = new Set()
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    const f = path.join(dir, String(n++).padStart(5, '0') + '.jpg')
    frames.push([f, metadata.timestamp]); writes.push(fs.promises.writeFile(f, Buffer.from(data, 'base64')))
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
  })
  const watch = setInterval(async () => {
    try {
      const b = await page.evaluate(() => [
        document.querySelector('.spin, .adv-spin, .skeleton') && 'spinner',
        document.querySelector('.alert.error, .adv-err, .err-page') && 'error',
        /Loading/i.test(document.querySelector('main')?.innerText.slice(0, 600) || '') && 'loading'].filter(Boolean))
      b.forEach((x) => bad.add(x))
    } catch (e) {}
  }, 200)
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 })
  const start = Date.now() / 1000
  const marks = {}
  await fn((k) => { marks[k] = +(Date.now() / 1000 - start).toFixed(2) })
  const end = Date.now() / 1000
  await cdp.send('Page.stopScreencast'); clearInterval(watch); await Promise.all(writes); await cdp.detach()
  // concat list with real frame durations, from the first frame to the stop time
  const lines = []
  for (let i = 0; i < frames.length; i++) {
    const next = i + 1 < frames.length ? frames[i + 1][1] : end
    lines.push(`file '${frames[i][0].replace(/\\/g, '/')}'`, `duration ${Math.max(0.001, next - frames[i][1]).toFixed(4)}`)
  }
  lines.push(`file '${frames.at(-1)[0].replace(/\\/g, '/')}'`)
  fs.writeFileSync(path.join(dir, 'list.txt'), lines.join('\n'))
  const out = path.join(RAW, id + '.mp4')
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(dir, 'list.txt'),
    '-vf', 'fps=30,scale=1920:1080:flags=lanczos,format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', out])
  const fps = (frames.length / (end - start)).toFixed(1)
  fs.writeFileSync(path.join(RAW, id + '.json'), JSON.stringify({ seconds: +(end - start).toFixed(2), frames: frames.length, fps: +fps, marks, problems: [...bad] }, null, 1))
  log(id, `${(end - start).toFixed(1)} s, ${fps} fps`, bad.size ? 'PROBLEMS: ' + [...bad].join(',') : 'clean', JSON.stringify(marks))
  fs.rmSync(dir, { recursive: true, force: true })
}
const LEAD = 1.0                       // the voice starts 1 s into each clip
const dur = (id) => TIMING[id].dur
const sent = (id, k) => TIMING[id].sents[k][0]
const CARDS = 'file:///' + path.join(ROOT, 'cards').replace(/\\/g, '/') + '/'

// clock for one recording: at(v) waits until the voice time v (seconds)
function clock() {
  const t0 = Date.now()
  return { at: async (v) => { const ms = (v + LEAD) * 1000 - (Date.now() - t0); if (ms > 0) await wait(ms) } }
}
async function shot(page, id, fn, tail = 1.6) {
  await record(page, id, async (mark) => {
    const c = clock(); await fn(c, mark); await c.at(dur(id) + tail)
  })
}
async function card(page, id, file, tail = 1.6) {
  await page.goto(CARDS + file); await page.evaluate(() => document.fonts.ready); await wait(500)
  await page.mouse.move(-20, -20); mouse = { x: -20, y: -20 }
  await page.evaluate(() => document.getElementById('__cur')?.remove())
  await record(page, id, async () => { await page.evaluate(() => window.__go()); const c = clock(); await c.at(dur(id) + tail) })
}
async function stepHours(page, n, ms) {
  await page.evaluate(() => document.querySelector('.strip-range')?.focus({ preventScroll: true }))
  for (let i = 0; i < n; i++) { await page.keyboard.press('ArrowRight'); await wait(ms) }
}

const SCENES = {
  // 1. Same road, same day: the 3D road at 07:00, then stepped to noon as the road cools
  s01: async (page) => {
    await go(page, '#plan/shimla-theog-day?hour=07:00&focus=map'); await settle(page, 9000)
    await moveTo(page, 1200, 700, 10)
    await shot(page, 's01', async (c, mark) => {
      await c.at(sent('s01', 2) - 1.4); mark('step'); await stepHours(page, 5, 260)
    }, 2.0)
  },
  s02: (page) => card(page, 's02', 'problem.html'),
  // 3. three people, three deadlines
  s03: async (page) => {
    await go(page, '#/'); const y = await yOf(page, '.people', 90); await smoothScroll(page, y, 10); await settle(page, 1500)
    const cards = await page.locator('.person').all()
    await shot(page, 's03', async (c, mark) => {
      const at = [0.0, 1.3, 2.4]
      for (let i = 0; i < 3 && i < cards.length; i++) {
        await c.at(at[i]); const b = await cards[i].boundingBox(); mark('p' + i); await moveTo(page, b.x + b.width / 2, b.y + b.height * 0.35, 600)
      }
      await c.at(sent('s03', 2)); await moveTo(page, 640, 650, 1200)
    })
  },
  // 4. Lucknow at 8 pm: the hour strip, then "No low-risk option" and its steps
  s04: async (page) => {
    await go(page, '#plan/lko-bus-3'); await settle(page, 4500)
    await page.evaluate(() => document.querySelector('.strip').scrollIntoView({ block: 'center' }))
    await wait(1200)
    const s = (await page.locator('.strip').first().boundingBox())
    await moveTo(page, s.x + 30, s.y + s.height / 2, 10)
    await shot(page, 's04', async (c, mark) => {
      await c.at(sent('s04', 1)); mark('strip'); await moveTo(page, s.x + s.width - 30, s.y + s.height / 2, 4200)
      await c.at(sent('s04', 2) - 0.2); mark('nlr')
      await smoothScroll(page, await yOf(page, '.nlr-h', 200), 1100)
      const [x, y] = await centre(page, '.nlr-h'); await moveTo(page, x, y, 700)
      await c.at(sent('s04', 2) + 5.2); const r = await page.locator('.nlr-h').boundingBox(); await moveTo(page, r.x + 60, r.y + 150, 900)
    })
  },
  // 5. 5:30 re-check: hold, what changed, the Hindi message, approve
  s05: async (page) => {
    await go(page, '#plan/lko-bus-3?phase=recheck'); await smoothScroll(page, 0, 10); await settle(page, 2500)
    await shot(page, 's05', async (c, mark) => {
      const [x, y] = await centre(page, '.changed'); await moveTo(page, x, y, 800); mark('changed')
      await c.at(sent('s05', 1) + 0.8)
      await smoothScroll(page, await yOf(page, '.dcard', 80), 900); mark('card')
      await click(page, '.dcard .langs button:has-text("English")', 500); await wait(250)
      await click(page, '.dcard .approve .btn.soft', 500); mark('draft')
      await page.waitForSelector('.dcard .msg, .dcard .msg-preview, .dcard .bubble', { timeout: 20000 }).catch(() => {})
      await settle(page, 300)
      await smoothScroll(page, await yOf(page, '.dcard .approve', 160), 700); await wait(1400)
      const name = page.locator('.dcard input[type="text"], .dcard input:not([type])').first()
      if (await name.count() && !(await name.inputValue())) { await name.click(); await page.keyboard.type('Transport head', { delay: 30 }) }
      await c.at(sent('s05', 3) - 0.6); await click(page, '.dcard .btn.primary.lg', 500); mark('approve')
      await settle(page, 300)
    }, 2.6)
  },
  // 6. a driver's fog report, confirmed, turns this bus's plan to hold
  s06: async (page) => {
    await go(page, '#plan/lko-bus-3?focus=report'); await settle(page, 2000)
    await shot(page, 's06', async (c, mark) => {
      await c.at(0.2); await click(page, '.panel.reports .btn.sm', 700); mark('report'); await settle(page, 400)
      await c.at(sent('s06', 1)); await click(page, '.panel.reports .btn.xs', 600); mark('confirm'); await settle(page, 600)
      await smoothScroll(page, 0, 1000); mark('top')
      const [x, y] = await centre(page, '.changed.hold'); await moveTo(page, x, y, 700)
    })
  },
  // 7. both departures side by side, the drive playing
  s07: async (page) => {
    await go(page, '#plan/shimla-theog-day?compare=07:00,12:00&focus=map&play=1&delay=1800'); await moveTo(page, 1250, 700, 10)
    await shot(page, 's07', async () => {}, 2.4)
  },
  // 8. ways to go at noon
  s08: async (page) => {
    await go(page, '#plan/shimla-theog-day?hour=12:00&focus=ways'); await settle(page, 2500)
    const rows = await page.locator('.panel.ways li, .panel.ways .way').all()
    await shot(page, 's08', async (c, mark) => {
      const at = [2.6, 3.6, 4.5]
      for (let i = 0; i < 3 && i < rows.length; i++) { await c.at(at[i]); const b = await rows[i].boundingBox(); if (b) await moveTo(page, b.x + b.width * 0.7, b.y + b.height / 2, 500) }
    })
  },
  // 9. Ask Winter Safe in a parent's words
  s09: async (page) => {
    await go(page, '#plan/lko-bus-3?focus=ask'); await settle(page, 2000)
    await shot(page, 's09', async (c, mark) => {
      await click(page, '.advisor textarea', 500)
      await page.keyboard.type('My son takes this bus, school starts at 8', { delay: 45 }); mark('typed')
      await c.at(sent('s09', 1) - 0.2); await click(page, '.advisor .btn.primary', 500); mark('ask'); await settle(page, 300)
      const r = await page.locator('.advisor').boundingBox(); await moveTo(page, r.x + r.width * 0.4, r.y + r.height - 90, 900)
    })
  },
  // 10. Gurez: move by 21 Jan, then SOS
  s10: async (page) => {
    await go(page, '#plan/gurez-move-g9?sos=1'); await settle(page, 3500)
    await shot(page, 's10', async (c, mark) => {
      const [x, y] = await centre(page, '.dcard h2'); await moveTo(page, x, y, 800); mark('moveby')
      await c.at(sent('s10', 1)); await click(page, '.sos-fab', 700); mark('sos'); await settle(page, 600)
      await c.at(sent('s10', 1) + 4.2); await click(page, '.sos-sheet .kinds button:has-text("Labour")', 700); mark('labour'); await settle(page, 400)
    })
  },
  s11: (page) => card(page, 's11', 'backtest.html'),
  s12: (page) => card(page, 's12', 'aws.html'),
  s13: (page) => card(page, 's13', 'end.html', 6.5),
}

async function warm(page) {
  for (const h of ['#/', '#plan/lko-bus-3', '#plan/lko-bus-3?phase=recheck', '#plan/shimla-theog-day', '#plan/gurez-move-g9']) {
    await page.goto(BASE + '/?demo=1&present=1' + h); await settle(page, 3000)
  }
  log('warm-up done')
}

const browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--window-size=1400,900', '--enable-gpu-rasterization', '--ignore-gpu-blocklist', '--allow-file-access-from-files'] })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5, locale: 'en-IN', colorScheme: 'dark' })
await ctx.addInitScript(PREFS); await ctx.addInitScript(CURSOR)
const page = await ctx.newPage()
const errors = []
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 160)) })
await page.goto(BASE + '/?demo=1&present=1#/'); await page.waitForLoadState('load'); await settle(page, 2000)
if (process.env.NOWARM !== '1') await warm(page)
for (const [id, fn] of Object.entries(SCENES)) {
  if (ONLY.length && !ONLY.includes(id)) continue
  try { await fn(page) } catch (e) { log(id, 'FAILED', e.message.split('\n')[0]) }
}
if (errors.length) log('console errors:', [...new Set(errors)].slice(0, 8).join(' | '))
await browser.close()

// Records one screen clip per script row from the live site (or BASE=http://localhost:5173 to rehearse).
// Headed Chrome on this laptop's GPU, 1920x1080 at deviceScaleFactor 1. Frames come from Chrome's own
// screencast as JPEG (quality 90) with timestamps; ffmpeg rebuilds them into constant 30 fps clips.
// Usage: node record.mjs [ids...]   e.g. node record.mjs 04 05
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const BASE = process.env.BASE || 'https://main.d2dgfvrljuexjl.amplifyapp.com'
const ROOT = path.resolve(import.meta.dirname, '..')
const RAW = path.join(ROOT, 'raw')
const VO = JSON.parse(fs.readFileSync(path.join(ROOT, 'vo', 'durations.json'), 'utf8').toString() || '{}')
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

let mouse = { x: 960, y: 540 }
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
  await page.goto(BASE + '/?demo=1' + hash); await page.reload(); await page.waitForLoadState('load'); await settle(page)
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
const need = (id) => (VO[id] ?? 8) * (process.env.VO_REAL ? 1 : 1.15) + 2.4    // voiceover plus about 1 s before and after, and the crossfade

// ---- scenes (one per script row) -------------------------------------------------------------------
const SCENES = {
  // 0:00 landing hero over the 3D Himalaya, falling snow
  '01': async (page) => {
    await go(page, '#/', 0); await smoothScroll(page, 0, 10); await moveTo(page, 1500, 760, 10); await settle(page, 3500)
    await record(page, '01', async () => { await moveTo(page, 1180, 700, 2500); await wait(need('01') * 1000 - 2500) })
  },
  // three numbers counting up
  '02': async (page) => {
    await go(page, '#/', 0); await smoothScroll(page, 0, 10); await settle(page, 1200)
    const y = await yOf(page, '.stats', 220)
    await record(page, '02', async (mark) => { await wait(600); mark('scroll'); await smoothScroll(page, y, 1600); await wait(need('02') * 1000 - 2200) })
  },
  // the three people cards
  '03': async (page) => {
    await go(page, '#/', 0); const y = await yOf(page, '.people', 120); await smoothScroll(page, y - 300, 10); await settle(page, 1200)
    await record(page, '03', async () => {
      await smoothScroll(page, y, 900)
      const cards = await page.locator('.person').all()
      const per = (need('03') * 1000 - 1500) / 3
      for (const c of cards.slice(0, 3)) { const b = await c.boundingBox(); await moveTo(page, b.x + b.width / 2, b.y + b.height / 2, 700); await wait(per - 700) }
    })
  },
  // Lucknow route 3 at 8 pm: hour strip, "No low-risk option", options
  '04': async (page) => {
    await go(page, '#/', 0); await smoothScroll(page, (await yOf(page, '.people', 120)), 10); await settle(page, 800)
    await record(page, '04', async (mark) => {
      await click(page, '.demo-bar .btn.primary'); mark('next')
      await page.waitForSelector('.strip', { timeout: 20000 }); await settle(page, 1800)
      const [, , sb] = await centre(page, '.strip')
      await smoothScroll(page, Math.max(0, (await yOf(page, '.strip', 260))), 900)
      const s2 = (await centre(page, '.strip'))[2]
      await moveTo(page, s2.x + 40, s2.y + s2.height / 2, 600)
      await moveTo(page, s2.x + s2.width - 40, s2.y + s2.height / 2, 2600)
      const nl = await yOf(page, '.nlr-h', 300)
      await smoothScroll(page, nl, 1200); mark('nlr')
      const [x, y] = await centre(page, '.nlr-h'); await moveTo(page, x, y, 700)
      await wait(Math.max(1500, need('04') * 1000 - 9500))
    })
  },
  // 5:30 re-check: hold, what changed, approve the Hindi message (approval persists on the live site: one take)
  '05': async (page) => {
    await go(page, '#plan/lko-bus-3', 1); await smoothScroll(page, 0, 10); await settle(page, 800)
    await record(page, '05', async (mark) => {
      await click(page, '.demo-bar .btn.primary'); mark('recheck')
      await settle(page, 2200)
      const dc = await yOf(page, '.dcard', 110); await smoothScroll(page, dc, 1200); await wait(1800)
      await click(page, `.dcard .langs button[lang="${process.env.MSG_LANG || 'hi'}"]`); await wait(500)
      await click(page, '.dcard .approve .btn.soft'); mark('draft')
      await page.waitForSelector('.dcard .msg, .dcard .msg-preview, .dcard .bubble', { timeout: 20000 }).catch(() => {})
      await settle(page, 600)
      const ap = await yOf(page, '.dcard .approve', 140); await smoothScroll(page, ap, 1100); await wait(1800)
      if (process.env.APPROVE === '1') { await click(page, '.dcard .btn.primary.lg'); mark('approve'); await settle(page, 400) }
      await wait(Math.max(1500, need('05') * 1000 - 12500))
    })
  },
  // fog report on route 3 confirmed → hold card (fleet shows route 5)
  '06': async (page) => {
    await go(page, '#plan/lko-bus-3?phase=recheck&at=fleet', 3); await settle(page, 1500)
    const y = await yOf(page, '.live-rep', 260); await smoothScroll(page, y, 10); await settle(page, 600)
    await record(page, '06', async (mark) => {
      await wait(500); await click(page, '.live-rep .live-head .btn'); mark('report')
      await page.waitForSelector('.live-rep .pins li', { timeout: 20000 }); await settle(page, 900)
      const conf = page.locator('.live-rep .pins .btn.xs').first()
      if (await conf.count()) { await click(page, '.live-rep .pins .btn.xs'); mark('confirm'); await settle(page, 900) }
      const fy = await yOf(page, '.panel.fleet', 200); await smoothScroll(page, fy, 1200)
      const [x, yy] = await centre(page, '.panel.fleet'); await moveTo(page, x - 200, yy, 800)
      await wait(Math.max(1500, need('06') * 1000 - 6500))
    })
  },
  // Dhalli–Theog: drag the hour strip 12:00 → 07:00 (109 likely icy), then to 12:00 and release: it snaps to the
  // window's best start, 12:30 (0). The strip is only reachable at the page bottom on 1920x1080 (sticky column),
  // so the drag happens there and the shot then rises to the 3D map at 12:30.
  '07': async (page) => {
    await go(page, '#plan/shimla-theog-day', 4); await settle(page, 2000)
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); await settle(page, 4000)
    await record(page, '07', async (mark) => {
      const r = await page.locator('.strip-range').boundingBox()
      const n = await page.evaluate(() => +document.querySelector('.strip-range').max + 1)
      const val = await page.evaluate(() => +document.querySelector('.strip-range').value)
      const ix = (i) => r.x + (r.width * (i + 0.5)) / n, y = r.y + r.height / 2
      await moveTo(page, ix(val), y, 800); await wait(250)
      await page.mouse.down(); await moveTo(page, ix(0), y, 1000); await page.mouse.up()
      mark('07:00=' + await page.evaluate(() => document.querySelector('.strip-range').value)); await wait(3800)
      await page.mouse.down(); await moveTo(page, ix(5) + 6, y, 2200); await page.mouse.up(); await wait(400)
      mark('release=' + await page.evaluate(() => document.querySelector('.leave-time, .if-leave .big, .leave h3')?.textContent || document.querySelector('.strip-range').value))
      await wait(3600)
      const wm = await yOf(page, '.wm-bar', 134); await smoothScroll(page, wm, 2200); mark('map')
      await wait(Math.max(2500, need('07') * 1000 - 14500))
    })
  },
  // play the drive, compare 07:00 vs 12:30
  '08': async (page) => {
    await go(page, '#plan/shimla-theog-day', 5); await settle(page, 1500)
    const wm = await yOf(page, '.wm-bar', 134); await page.evaluate((y) => scrollTo(0, y), wm); await settle(page, 5000)
    await record(page, '08', async (mark) => {
      await click(page, '.wm-bar .btn.sm'); mark('compare'); await settle(page, 2500)
      mark('other=' + await page.evaluate(() => document.querySelector('.pb-other select')?.selectedOptions[0]?.textContent))
      await click(page, '.player:not(.mini) .btn'); mark('play')
      await wait(Math.max(5000, need('08') * 1000 - 3500))
    })
  },
  // ways to go with the Winter Risk Index
  '09': async (page) => {
    await go(page, '#plan/shimla-theog-day?at=ways', 6); await settle(page, 3000)
    await record(page, '09', async () => {
      const rows = await page.locator('.panel.ways li, .panel.ways .way').all()
      const per = (need('09') * 1000 - 1000) / Math.max(1, Math.min(3, rows.length))
      for (const r of rows.slice(0, 3)) { const b = await r.boundingBox(); if (b) await moveTo(page, b.x + b.width * 0.7, b.y + b.height / 2, 700); await wait(per - 700) }
    })
  },
  // Ask Winter Safe: type the school-bus sentence
  '10': async (page) => {
    await go(page, '#plan/lko-bus-3', 7); await settle(page, 1500)
    const y = await yOf(page, '.advisor', 150); await smoothScroll(page, y, 10); await settle(page, 500)
    await record(page, '10', async (mark) => {
      await click(page, '.advisor textarea'); mark('type')
      await page.keyboard.type('My son takes this bus; school starts at 8:00 and we can leave home after 6:45', { delay: 38 })
      await wait(300); await click(page, '.adv-ask .btn.primary'); mark('ask')
      await page.waitForSelector('.adv-out', { timeout: 20000 }); await wait(600)
      const oy = await yOf(page, '.adv-out', 260); await smoothScroll(page, oy, 1000)
      await wait(Math.max(1500, need('10') * 1000 - 7000 - 3200))
    })
  },
  // Gurez: move-by, then SOS with hospitals
  '11': async (page) => {
    await go(page, '#plan/gurez-move-g9', 8); await smoothScroll(page, 0, 10); await settle(page, 4000)
    await record(page, '11', async (mark) => {
      const [x, y] = await centre(page, '.dcard h2'); await moveTo(page, x, y, 900); await wait(3800); mark('moveby')
      await click(page, '.sos-fab', 900); mark('sos'); await settle(page, 1200)
      await click(page, '.sos-sheet .kinds button:has-text("Labour")', 800); mark('labour'); await settle(page, 1200)
      const hy = await page.evaluate(() => { const el = [...document.querySelectorAll('.sos-sheet h3, .sos-sheet h2')].find((h) => /hospital/i.test(h.textContent)); return el ? el.getBoundingClientRect().top + document.querySelector('.sos-sheet').scrollTop - 120 : 600 })
      await page.evaluate(async (to) => { const s = document.querySelector('.sos-sheet'); const from = s.scrollTop, t0 = performance.now()
        await new Promise((res) => { const f = (now) => { const k = Math.min(1, (now - t0) / 1800); s.scrollTop = from + (to - from) * (1 - (1 - k) ** 3); k < 1 ? requestAnimationFrame(f) : res() }; requestAnimationFrame(f) }) }, hy)
      mark('hospitals'); await wait(Math.max(1500, need('11') * 1000 - 9500))
    })
  },
  // Proof: back-test table, then the AWS diagram
  '12': async (page) => {
    await go(page, '#proof', 9); await smoothScroll(page, 0, 10); await settle(page, 1500)
    await record(page, '12', async (mark) => {
      const t = await yOf(page, '.proof .tbl', 200); await smoothScroll(page, t, 1500); mark('table'); await wait(5000)
      const a = await yOf(page, '.arch', 120); await smoothScroll(page, a, 2500); mark('aws')
      await wait(Math.max(2000, need('12') * 1000 - 9000))
    })
  },
  // end: landing headline
  '13': async (page) => {
    await go(page, '#/', 0); await smoothScroll(page, 0, 10); await moveTo(page, 1700, 900, 10); await settle(page, 3000)
    await record(page, '13', async () => { await wait(need('13') * 1000 + 1500) })
  },
  // ---- v2: problem-first cut ----
  // cold open: Lucknow route 3 in thick fog, no clicks
  'n01': async (page) => {
    await go(page, '#plan/lko-bus-3', 1); await smoothScroll(page, Math.max(0, await yOf(page, '.wm', -134)), 10); await moveTo(page, 500, 700, 10); await settle(page, 4000)
    await record(page, 'n01', async () => { await moveTo(page, 980, 560, 6000); await moveTo(page, 1120, 470, 4000); await wait(need('01') * 1000 - 10000) })
  },
  // hero headline, then the numbers
  'n02': async (page) => {
    await go(page, '#/', 0); await smoothScroll(page, 0, 10); await moveTo(page, 1500, 820, 10); await settle(page, 3500)
    const y = await yOf(page, '.stats', 220)
    await record(page, 'n02', async (mark) => { await wait(5600); mark('scroll'); await smoothScroll(page, y, 1800); await wait(need('02') * 1000 - 7400) })
  },
  // why time: three blunt rules
  'n03': async (page) => {
    await go(page, '#/', 0); const y = await yOf(page, '.why', 140); await smoothScroll(page, y - 260, 10); await settle(page, 1500)
    await record(page, 'n03', async () => {
      await smoothScroll(page, y, 1200)
      const items = await page.locator('.why-list li').all(); const per = (need('03') * 1000 - 2400) / 4
      for (const it of items) { const b = await it.boundingBox(); await moveTo(page, b.x + 60, b.y + b.height / 2, 600); await wait(per - 600) }
      const e = await page.locator('.why-end').boundingBox(); await moveTo(page, e.x + 80, e.y + e.height / 2, 600); await wait(per)
    })
  },
  // the three people
  'n04': async (page) => {
    await go(page, '#/', 0); const y = await yOf(page, '.people', 120); await smoothScroll(page, y - 300, 10); await settle(page, 1200)
    await record(page, 'n04', async () => {
      await smoothScroll(page, y, 900)
      const cards = await page.locator('.person').all(); const per = (need('04') * 1000 - 1500) / 3
      for (const c of cards.slice(0, 3)) { const b = await c.boundingBox(); await moveTo(page, b.x + b.width / 2, b.y + b.height / 2, 700); await wait(per - 700) }
    })
  },
  // Gurez: move-by while the line names it, then SOS on "SOS"
  'n08': async (page) => {
    await go(page, '#plan/gurez-move-g9', 8); await smoothScroll(page, 0, 10); await settle(page, 4000)
    await record(page, 'n08', async (mark) => {
      await wait(1200); const [x, y] = await centre(page, '.dcard h2'); await moveTo(page, x, y, 900); mark('moveby'); await wait(6200)
      await click(page, '.sos-fab', 900); mark('sos'); await settle(page, 1000)
      await click(page, '.sos-sheet .kinds button:has-text("Labour")', 800); mark('labour'); await settle(page, 800)
      await wait(Math.max(1500, need('08') * 1000 - 9000))
    })
  },
  // what it would take
  'n10': async (page) => {
    await go(page, '#/', 0); const y = await yOf(page, '.next', 140); await smoothScroll(page, y - 300, 10); await settle(page, 1500)
    await record(page, 'n10', async (mark) => {
      await smoothScroll(page, y, 1200)
      const b = await page.locator('.next-impact').boundingBox(); await moveTo(page, b.x + 60, b.y + 40, 700); mark('impact'); await wait(7500)
      const steps = await page.locator('.next-steps li').all(); const per = Math.max(900, (need('10') * 1000 - 9400) / 4)
      for (const st of steps) { const r = await st.boundingBox(); await moveTo(page, r.x + r.width / 2, r.y + r.height / 2, 500); await wait(per - 500) }
    })
  },
  // close on the headline
  'n11': async (page) => {
    await go(page, '#/', 0); await smoothScroll(page, 0, 10); await moveTo(page, 1700, 900, 10); await settle(page, 3000)
    await record(page, 'n11', async () => { await wait(need('11') * 1000 + 1500) })
  },
}

async function warm(page) {
  for (const h of ['#/', '#plan/lko-bus-3', '#plan/lko-bus-3?phase=recheck', '#plan/lko-bus-5', '#plan/shimla-theog-day',
    '#plan/gurez-move-g9', '#plan/delhi-agra-dawn', '#plan/manali-dhundi', '#proof']) {
    await page.evaluate((x) => { location.hash = x }, h); await settle(page, 2500)
  }
  await page.evaluate(() => { location.hash = '#/' }); await settle(page, 1000)
  const y = await yOf(page, '.winter-now', 100); await smoothScroll(page, y, 10); await settle(page, 4000)
  log('warm-up done')
}

const browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--window-size=1600,900', '--enable-gpu-rasterization', '--ignore-gpu-blocklist'] })
const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, locale: 'en-IN', colorScheme: 'dark' })
await ctx.addInitScript(PREFS); await ctx.addInitScript(CURSOR)
const page = await ctx.newPage()
const errors = []
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 160)) })
await page.goto(BASE + '/?demo=1#/'); await page.waitForLoadState('load'); await settle(page, 2000)
if (process.env.NOWARM !== '1') await warm(page)
for (const [id, fn] of Object.entries(SCENES).sort(([a], [b]) => a.localeCompare(b))) {
  if (ONLY.length && !ONLY.includes(id)) continue
  try { await fn(page) } catch (e) { log(id, 'FAILED', e.message.split('\n')[0]) }
}
if (errors.length) log('console errors:', [...new Set(errors)].slice(0, 8).join(' | '))
await browser.close()

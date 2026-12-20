// Thumbnail source: the 3D Dhalli–Theog map with the departure set to 07:00 (likely icy road).
import { chromium } from 'playwright'
const b = await chromium.launch({ channel: 'chrome', headless: false, args: ['--ignore-gpu-blocklist'] })
const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })
await ctx.addInitScript(`try{localStorage.setItem('ws.lang','en')}catch(e){}`)
const p = await ctx.newPage()
await p.goto('https://main.d2dgfvrljuexjl.amplifyapp.com/?demo=1#plan/shimla-theog-day'); await p.waitForSelector('.strip-range')
await p.waitForTimeout(6000)
await p.evaluate(() => { document.documentElement.style.scrollBehavior = 'auto'; const r = document.querySelector('.strip-range'); r.focus({ preventScroll: true }) })
for (let i = 0; i < 8; i++) { await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(150) }
console.log('hour value', await p.evaluate(() => document.querySelector('.strip-range').value))
await p.evaluate(() => { const m = document.querySelector('.map-stage'); scrollTo(0, m.getBoundingClientRect().top + scrollY - 134) })
await p.waitForTimeout(16000)
const m = await p.locator('.map-stage').boundingBox()
console.log(JSON.stringify(m)); await p.screenshot({ path: process.argv[2] })
await b.close()

import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const base = process.env.HOMEJI_TEST_BASE_URL || 'http://127.0.0.1:5544'
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(base).hostname), 'Local AI animation fixtures only')
const out = 'output/verification/ai-bubble'
await mkdir(out, { recursive: true })
await writeFile(out + '/index.html', '<html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="./scene.tsx"></script></html>')
await writeFile(out + '/scene.tsx', `import React,{useEffect,useState}from'react';import{createRoot}from'react-dom/client';import{HomejiAiButton}from'/src/components/chrome/HomejiAiButton.tsx';import{onHomejiAiToggle,publishHomejiAiOpen}from'/src/lib/homejiAiLauncher.ts';import'/src/index.css';import'/src/glass-controls.css';import'/src/components/theme/dark-theme.css';import'./scene.css';document.documentElement.dataset.theme=new URLSearchParams(location.search).get('theme')||'light';function Scene(){const[open,setOpen]=useState(false),[mounted,setMounted]=useState(true);useEffect(()=>onHomejiAiToggle(()=>setOpen(value=>!value)),[]);useEffect(()=>publishHomejiAiOpen(open),[open]);return <main><h1>Trợ lý AI · Bong bóng ánh sáng</h1><p>Kính trong, ánh sáng có chiều sâu. Chạm để mở trợ lý.</p><section className="showcase" data-glass-surface><div className="stripes"/>{mounted?<HomejiAiButton/>:null}</section>{open?<div role="dialog" aria-label="Trợ lý Homeji"><h2>Homeji sẵn sàng</h2><button onClick={()=>setOpen(false)}>Đóng</button></div>:null}<button className="mount" onClick={()=>setMounted(value=>!value)}>Ẩn / hiện nút</button><div className="spacer"/></main>};createRoot(document.getElementById('root')).render(<Scene/>);`)
await writeFile(out + '/scene.css', `*{box-sizing:border-box}body{margin:0;background:var(--surface-muted);color:var(--text-heading)}main{max-width:950px;margin:auto;padding:56px 32px}h1{font:600 clamp(26px,4vw,44px)/1.2 system-ui;letter-spacing:-.035em}p{color:var(--text-secondary)}.showcase{margin:36px 0;isolation:isolate;position:relative;display:grid;place-items:center;height:300px;border-radius:32px;background:linear-gradient(120deg,#c3e8e6,#e2e6ef 50%,#efc8df)}html[data-theme=dark] .showcase{background:linear-gradient(120deg,#183344,#1d2435 50%,#3e2949)}.stripes{position:absolute;inset:0;overflow:hidden;border-radius:inherit;background:repeating-linear-gradient(105deg,transparent 0 19px,#75869d38 20px 21px,transparent 22px 40px);pointer-events:none}.hj-ai-btn{height:48px;padding:0 20px;gap:8px;font-size:16px}.hj-ai-btn svg.homeji-agent-mark{width:20px;height:20px}.mount,[role=dialog] button{font:inherit;padding:10px;border-radius:12px;background:var(--surface);color:var(--text-heading);border:1px solid var(--border)}[role=dialog]{border:1px solid var(--border);padding:20px;border-radius:20px;background:var(--surface)}.spacer{height:1300px}@media(max-width:760px){main{padding:24px 16px}.hj-ai-btn{width:48px;height:48px;padding:0}.showcase{height:260px}}`)
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const results = []
try {
  for (const [width, theme] of [[1280, 'light'], [1280, 'dark'], [390, 'light'], [320, 'dark']]) {
    console.log('Checking AI bubble', width, theme)
    const page = await browser.newPage({ viewport: { width, height: 850 } }), errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(() => {
      window.aiContexts = []; window.aiDraws = 0
      const get = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
        const context = get.call(this, kind, ...args)
        if (kind === 'webgl2' && context) {
          window.aiContexts.push(context)
          const draw = context.drawArrays.bind(context)
          context.drawArrays = (...args) => { window.aiDraws++; return draw(...args) }
        }
        return context
      }
    })
    await page.goto(base + '/' + out + '/index.html?theme=' + theme)
    const trigger = page.getByRole('button', { name: 'Trợ lý AI', exact: true })
    await page.waitForFunction(() => document.querySelector('.hj-ai-btn')?.hasAttribute('data-ai-gpu'), { timeout: 15000 })
    assert.equal(await page.evaluate(() => window.aiContexts.length), 1)
    const material = await trigger.evaluate(element => ({ backdrop: getComputedStyle(element).backdropFilter, filter: getComputedStyle(element).filter, before: getComputedStyle(element, '::before').display, canvasInput: getComputedStyle(element.querySelector('canvas')).pointerEvents }))
    assert.ok(material.backdrop.includes('url(')); assert.equal(material.filter, 'none'); assert.equal(material.before, 'none'); assert.equal(material.canvasInput, 'none')
    await page.waitForTimeout(1600)
    const idle = await page.evaluate(() => window.aiDraws)
    await page.waitForTimeout(180)
    const ambientFrames = await page.evaluate(() => window.aiDraws) - idle
    assert.ok(ambientFrames > 0 && ambientFrames <= 8, 'Visible idle gas must keep flowing within the 30 fps budget')
    const ambientFirst = await page.locator('.showcase').screenshot(); await page.waitForTimeout(450)
    assert.notDeepEqual(await page.locator('.showcase').screenshot(), ambientFirst, 'Gas pixels must move continuously without hover')
    const box = await trigger.boundingBox(), quiet = await page.locator('.showcase').screenshot()
    await trigger.hover(); await page.waitForTimeout(150)
    const energized = await page.locator('.showcase').screenshot()
    assert.notDeepEqual(quiet, energized, 'Shader must visibly energize on interaction')
    assert.deepEqual(await trigger.boundingBox(), box, 'GPU flex must not move the native button or text')
    await page.screenshot({ path: `${out}/${theme}-${width}.png` })
    await trigger.press('Enter'); await page.getByRole('dialog').waitFor()
    assert.equal(await trigger.getAttribute('aria-expanded'), 'true')
    await page.getByRole('button', { name: 'Đóng', exact: true }).click(); await page.getByRole('dialog').waitFor({ state: 'detached' })
    await page.waitForTimeout(1600)
    await page.evaluate(() => scrollTo(0, 1300)); await page.waitForTimeout(100)
    const offscreen = await page.evaluate(() => window.aiDraws); await page.waitForTimeout(180)
    assert.equal(await page.evaluate(() => window.aiDraws), offscreen, 'Offscreen bubble must not draw')
    await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(100)
    await page.evaluate(() => window.aiContexts[0].getExtension('WEBGL_lose_context').loseContext())
    await page.waitForFunction(() => document.querySelector('.hj-ai-btn').hasAttribute('data-ai-gpu-fallback'))
    await trigger.click(); await page.getByRole('dialog').waitFor()
    await page.getByRole('button', { name: 'Ẩn / hiện nút' }).click()
    assert.equal(await page.locator('.hj-ai-btn').count(), 0)
    assert.equal(await page.locator('filter[id^="ai-bubble-"]').count(), 0, 'Unmount must release optical filters')
    assert.deepEqual(errors, [])
    results.push({ width, theme, webgl: true, continuousGas: true, cappedFrameRate: true, visibleReaction: true, noLayoutShift: true, offscreenStops: true, keyboard: true, contextLossFallback: true })
    await page.close()
  }
  for (const preference of ['reducedMotion', 'forcedColors', 'noWebgl']) {
    console.log('Checking AI preference', preference)
    const page = await browser.newPage(preference === 'reducedMotion' ? { reducedMotion: 'reduce' } : preference === 'forcedColors' ? { forcedColors: 'active' } : {})
    if (preference === 'noWebgl') await page.addInitScript(() => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...args) { return kind === 'webgl2' ? null : get.call(this, kind, ...args) } })
    await page.goto(base + '/' + out + '/index.html')
    const trigger = page.getByRole('button', { name: 'Trợ lý AI', exact: true })
    if (preference === 'reducedMotion') {
      await page.waitForFunction(() => document.querySelector('.hj-ai-btn').hasAttribute('data-ai-gpu'))
      await trigger.hover(); await page.waitForTimeout(100)
      const first = await page.locator('.showcase').screenshot(); await page.waitForTimeout(200)
      assert.deepEqual(await page.locator('.showcase').screenshot(), first, 'Reduced motion uses a still bubble')
    } else { await page.waitForTimeout(150); assert.equal(await trigger.getAttribute('data-ai-gpu'), null) }
    await trigger.press('Enter'); await page.getByRole('dialog').waitFor(); await page.close()
  }
  console.log(JSON.stringify({ viewports: results, reducedMotion: true, forcedColors: true, noWebgl: true }, null, 2))
} finally { await writeFile(out + '/results.json', JSON.stringify(results, null, 2)); await browser.close() }

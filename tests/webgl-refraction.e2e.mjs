import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'
const base = process.env.HOMEJI_TEST_BASE_URL || 'http://127.0.0.1:5541'
if (!['localhost', '127.0.0.1'].includes(new URL(base).hostname)) throw Error('Local optical fixture only')
const out = 'output/verification/webgl-refraction'
await mkdir(out, { recursive: true })
await writeFile(out + '/index.html', '<html lang="vi"><meta name="viewport" content="width=device-width,initial-scale=1"><meta charset="utf-8"><div id="root"></div><script type="module" src="./scene.tsx"></script></html>')
await writeFile(out + '/scene.tsx', `import React,{useState}from'react';import{createRoot}from'react-dom/client';import{MotionTabs}from'/src/components/motion/MotionTabs.tsx';import{LiquidGlassEffects}from'/src/components/ui/LiquidGlassEffects.tsx';import'/src/index.css';import'/src/liquid-glass.css';import'/src/glass-controls.css';import'/src/components/theme/dark-theme.css';document.documentElement.dataset.theme=new URLSearchParams(location.search).get('theme')||'light';function Scene(){const[value,setValue]=useState('shop');return <main style={{padding:24}}><h1>Kính WebGL · Chợ Homeji</h1><MotionTabs webglGlass value={value} onChange={setValue} label="Chợ Homeji" items={[{id:'shopping',label:'Mua sắm'},{id:'purchases',label:'Đơn mua'},{id:'shop',label:'Quản lý cửa hàng'},{id:'wallet',label:'Ví Homeji'}]}/><p role="status">{value}</p><LiquidGlassEffects/></main>}createRoot(document.getElementById('root')).render(<Scene/>);`)
const browser = await chromium.launch({ headless: true, channel: 'msedge' })
const results = []
try {
  for (const [width, theme] of [[1280, 'light'], [1280, 'dark'], [390, 'light'], [320, 'dark']]) {
    const page = await browser.newPage({ viewport: { width, height: 700 }, reducedMotion: 'reduce' })
    await page.addInitScript(() => {
      window.tabGpuContexts = []; window.tabGpuDraws = 0
      const get = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
        const context = get.call(this, kind, ...args)
        if (kind === 'webgl2' && context) {
          window.tabGpuContexts.push(context)
          const draw = context.drawArrays.bind(context)
          context.drawArrays = (...args) => { window.tabGpuDraws++; return draw(...args) }
        }
        return context
      }
    })
    const errors = []; page.on('pageerror', error => errors.push(error.message))
    await page.goto(base + '/' + out + '/index.html?theme=' + theme)
    const rail = page.getByRole('tablist', { name: 'Chợ Homeji' })
    await rail.locator('canvas').waitFor()
    assert.ok(await rail.getAttribute('data-glass-webgl') !== null, 'Shared tabs must keep the restored GPU material enabled')
    await page.waitForFunction(() => document.querySelector('.liquid-tabs')?.dataset.glassRenderer === 'webgl-refraction')
    const optics = await rail.evaluate(root => {
      const lens = root.querySelector('.liquid-tabs__lens'), canvas = root.querySelector('canvas')
      const alpha = canvas.getContext('2d').getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data[3]
      return { alpha, backingPixels: canvas.width * canvas.height, backdrop: getComputedStyle(lens).backdropFilter, filter: getComputedStyle(lens).filter, nativeInk: [...root.querySelectorAll('[role=tab]')].every(button => getComputedStyle(button).opacity === '1'), channelSamples: root.querySelectorAll('feDisplacementMap').length }
    })
    assert.ok(optics.alpha < 20, 'GPU crown must transmit the actual backdrop')
    assert.ok(optics.backdrop.includes('url(')); assert.equal(optics.filter, 'none'); assert.equal(optics.nativeInk, true); assert.equal(optics.channelSamples, 3)
    assert.ok(optics.backingPixels <= 2048 * 256)
    await page.getByRole('tab', { name: 'Ví Homeji', exact: true }).click()
    assert.equal(await page.getByRole('tab', { name: 'Ví Homeji' }).getAttribute('aria-selected'), 'true')
    await page.waitForTimeout(800)
    await rail.screenshot({ path: `${out}/${theme}-${width}-wallet.png` })
    await page.getByRole('tab', { name: 'Ví Homeji' }).press('ArrowLeft')
    assert.equal(await page.getByRole('tab', { name: 'Quản lý cửa hàng' }).getAttribute('aria-selected'), 'true')
    await page.waitForTimeout(800)
    await page.screenshot({ path: `${out}/${theme}-${width}.png` })
    await page.waitForTimeout(100)
    const idleDraws = await page.evaluate(() => window.tabGpuDraws); await page.waitForTimeout(150)
    assert.equal(await page.evaluate(() => window.tabGpuDraws), idleDraws, 'Idle tabs stop GPU drawing')
    await page.evaluate(() => window.tabGpuContexts[0].getExtension('WEBGL_lose_context').loseContext())
    await page.waitForFunction(() => document.querySelector('.liquid-tabs')?.dataset.glassRenderer === 'fallback')
    assert.equal(await page.getByRole('tab', { name: 'Quản lý cửa hàng' }).evaluate(button => getComputedStyle(button).opacity), '1')
    await page.getByRole('tab', { name: 'Đơn mua' }).click()
    assert.equal(await page.getByRole('tab', { name: 'Đơn mua' }).getAttribute('aria-selected'), 'true')
    assert.deepEqual(errors, []); results.push({ width, theme, ...optics, contextLossFallback: true, keyboardAndPointer: true })
    await page.close()
  }
  const fallback = await browser.newPage()
  await fallback.addInitScript(() => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...args) { return kind === 'webgl2' ? null : get.call(this, kind, ...args) } })
  await fallback.goto(base + '/' + out + '/index.html')
  await fallback.waitForFunction(() => document.querySelector('.liquid-tabs')?.dataset.glassRenderer === 'fallback')
  await fallback.getByRole('tab', { name: 'Ví Homeji', exact: true }).click()
  assert.equal(await fallback.getByRole('tab', { name: 'Ví Homeji', exact: true }).getAttribute('aria-selected'), 'true')
  assert.ok(await fallback.getByRole('tab').evaluateAll(elements => elements.every(element => getComputedStyle(element).opacity === '1')))
  await fallback.close()
  const moving = await browser.newPage({ viewport: { width: 1280, height: 700 } })
  await moving.addInitScript(() => {
    window.draws = 0; const get = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (kind, ...args) { const context = get.call(this, kind, ...args); if (kind === 'webgl2' && context) { const draw = context.drawArrays.bind(context); context.drawArrays = (...args) => { window.draws++; return draw(...args) } } return context }
  })
  await moving.goto(base + '/' + out + '/index.html')
  await moving.waitForFunction(() => document.querySelector('.liquid-tabs')?.dataset.glassRenderer === 'webgl-refraction')
  const source = await moving.getByRole('tab', { name: 'Quản lý cửa hàng', exact: true }).boundingBox()
  const target = await moving.getByRole('tab', { name: 'Ví Homeji', exact: true }).boundingBox()
  await moving.mouse.move(source.x + source.width / 2, source.y + source.height / 2); await moving.mouse.down()
  await moving.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 8 })
  assert.ok(await moving.getByRole('tab').evaluateAll(elements => elements.every(element => getComputedStyle(element).opacity === '1')))
  await moving.screenshot({ path: out + '/dragging-native-labels.png' })
  await moving.mouse.up(); await moving.waitForTimeout(1100)
  assert.equal(await moving.getByRole('tab', { name: 'Ví Homeji', exact: true }).getAttribute('aria-selected'), 'true')
  const attached = await moving.locator('.liquid-tabs').evaluate(element => { const lens = element.querySelector('.liquid-tabs__lens').getBoundingClientRect(), canvas = element.querySelector('canvas').getBoundingClientRect(); return Math.abs(canvas.left - lens.left + 12) < 2 && Math.abs(canvas.top - lens.top + 12) < 2 })
  assert.equal(attached, true, 'GPU lighting must stay attached to the moving compositor lens')
  const idle = await moving.evaluate(() => window.draws); await moving.waitForTimeout(180)
  assert.equal(await moving.evaluate(() => window.draws), idle, 'Normal-motion tabs must stop GPU frames after settling')
  await moving.close()
  console.log(JSON.stringify({ viewports: results, noWebglFallback: true, dragWithNativeLabels: true, idleGpuStopped: true }, null, 2))
} finally { await writeFile(out + '/results.json', JSON.stringify(results, null, 2)); await browser.close() }

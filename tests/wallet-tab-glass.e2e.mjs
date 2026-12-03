import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'
const base = process.env.HOMEJI_TEST_BASE_URL || 'http://127.0.0.1:5544'
assert.ok(['localhost', '127.0.0.1'].includes(new URL(base).hostname))
const output = 'output/verification/wallet-tab-glass'
await mkdir(output, { recursive: true })
await writeFile(output + '/index.html', '<html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="./scene.tsx"></script></html>')
await writeFile(output + '/scene.tsx', `import React,{useState}from'react';import{createRoot}from'react-dom/client';import{MotionTabs}from'/src/components/motion/MotionTabs.tsx';import'/src/index.css';import'/src/components/marketplace/MarketplaceHeader.css';function Scene(){const[value,setValue]=useState('wallet');return <main style={{paddingTop:60}}><header className="marketplace-header"><MotionTabs items={[{id:'shopping',label:'Mua sắm'},{id:'orders',label:'Đơn mua'},{id:'store',label:'Cửa hàng'},{id:'wallet',label:'Ví Homeji'}]} value={value} onChange={setValue} label="Chợ Homeji" className="marketplace-header__tabs" buttonClassName="marketplace-header__tab"/></header></main>}createRoot(document.getElementById('root')).render(<Scene/>);`)
const browser = await chromium.launch({ headless: true, channel: 'msedge' })
const page = await browser.newPage({ viewport: { width: 1366, height: 800 }, reducedMotion: 'no-preference' })
const errors = []; page.on('pageerror', error => errors.push(error.message))
try {
  await page.goto(base + '/' + output + '/index.html')
  await page.waitForFunction(() => document.querySelector('[data-glass-renderer="webgl-refraction"]'))
  const rail = page.getByRole('tablist', { name: 'Chợ Homeji' })
  const results = []
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: 800 })
    for (const name of ['Mua sắm', 'Ví Homeji']) {
      await rail.getByRole('tab', { name, exact: true }).click()
      await page.waitForTimeout(750)
      const metrics = await rail.evaluate(element => {
        const lens = element.querySelector('.liquid-tabs__lens'), selected = element.querySelector('[aria-selected=true]')
        const face = lens.getBoundingClientRect(), label = selected.getBoundingClientRect()
        const probe = document.createElement('canvas'); probe.width = probe.height = 1
        const ctx = probe.getContext('2d'); ctx.fillStyle = getComputedStyle(element, '::before').backgroundColor; ctx.fillRect(0, 0, 1, 1)
        return { trackAlpha: ctx.getImageData(0, 0, 1, 1).data[3] / 255, offset: Math.abs(face.left + face.width / 2 - label.left - label.width / 2), widthDelta: Math.abs(face.width - label.width), nativeLabels: [...element.querySelectorAll('[role=tab]')].every(tab => getComputedStyle(tab).filter === 'none'), backdrop: getComputedStyle(lens).backdropFilter }
      })
      results.push({ width, name, ...metrics })
      await rail.screenshot({ path: `${output}/plain-${width}-${name === 'Ví Homeji' ? 'wallet' : 'shopping'}.png` })
      assert.ok(metrics.offset < 1 && metrics.widthDelta < 1, 'Glass face must fit the selected tab: ' + JSON.stringify(metrics))
      assert.ok(metrics.trackAlpha < .2, 'The rail must transmit the scene, rather than flatten it behind an opaque track: ' + JSON.stringify(metrics))
      assert.ok(metrics.nativeLabels); assert.match(metrics.backdrop, /url\(/)
    }
  }
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ results }))
} finally { await browser.close() }

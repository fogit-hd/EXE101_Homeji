import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'
const base = process.env.HOMEJI_TEST_BASE_URL || 'http://127.0.0.1:5544'
assert.ok(['localhost', '127.0.0.1'].includes(new URL(base).hostname))
const out = 'output/verification/tab-glass-foreground'
await mkdir(out, { recursive: true })
await writeFile(out + '/index.html', '<html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="./scene.tsx"></script></html>')
await writeFile(out + '/scene.tsx', `import React,{useState}from'react';import{createRoot}from'react-dom/client';import{MotionTabs}from'/src/components/motion/MotionTabs.tsx';import'/src/index.css';import'/src/liquid-glass.css';import'/src/glass-controls.css';import'./scene.css';function Scene(){const[t,setT]=useState('store');return <main><h1>Kính phải uốn nền, giữ nguyên nét chữ.</h1><MotionTabs className="audit-tabs" label="Chợ Homeji" value={t} onChange={setT} items={[{id:'browse',label:'Mua sắm'},{id:'orders',label:'Đơn mua'},{id:'store',label:'Cửa hàng'},{id:'wallet',label:'Ví Homeji'}]}/><p>Kiểm tra mép kính đi qua chữ ở nhiều vị trí.</p></main>}createRoot(document.getElementById('root')).render(<Scene/>);`)
await writeFile(out + '/scene.css', `body{margin:0;background:#edf3f7;color:#172c36;font:16px system-ui}main{padding:40px}h1{font-size:26px}#root .audit-tabs{width:680px;max-width:100%;background:repeating-linear-gradient(100deg,#c9e1dd 0 17px,#edf5f4 17px 34px)}#root .audit-tabs:before{background:transparent;border-color:#b3cbd0}#root .audit-tabs>button[role=tab]{color:#172c36!important;font:600 16px system-ui!important;flex:1}p{color:#435c66}`)
const browser = await chromium.launch({ channel: 'msedge' })
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 400 }, reducedMotion: 'reduce' })
  const errors = []; page.on('pageerror', error => errors.push(error.message))
  await page.goto(base + '/' + out + '/index.html')
  await page.waitForFunction(() => document.querySelector('[data-glass-renderer="webgl-refraction"]'), { timeout: 15000 })
  await page.screenshot({ path: out + '/after.png' })
  const labels = await page.getByRole('tab').evaluateAll(elements => elements.map(element => ({ label: element.textContent, opacity: getComputedStyle(element).opacity, filter: getComputedStyle(element).filter })))
  assert.ok(labels.every(label => label.opacity === '1' && label.filter === 'none'), 'Foreground labels must stay native and visible; a refracted texture must never replace their glyphs: ' + JSON.stringify(labels))
  const rail = page.getByRole('tablist'), lens = rail.locator('.liquid-tabs__lens')
  const inkMask = async png => page.evaluate(async bytes => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }))
    const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height
    const context = canvas.getContext('2d'); context.drawImage(bitmap, 0, 0)
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
    const mask = []
    for (let i = 0; i < pixels.length; i += 4) mask.push(Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) < 140 ? 1 : 0)
    return mask
  }, [...png])
  await rail.evaluate(element => {
    element.querySelector('canvas').style.setProperty('display', 'none', 'important')
    element.querySelector('.liquid-tabs__lens').style.setProperty('display', 'none', 'important')
  })
  const baselinePng = await rail.screenshot(); await writeFile(out + '/native-ink-baseline.png', baselinePng)
  const baseline = await inkMask(baselinePng)
  await rail.evaluate(element => { element.querySelector('canvas').style.removeProperty('display'); element.querySelector('.liquid-tabs__lens').style.removeProperty('display') })
  const metrics = []
  const pixelWidth = Math.round((await rail.boundingBox()).width)
  const covered = (mask, reference) => {
    let ink = 0, matched = 0
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i]) continue
      ink++
      let found = false
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const target = i + dy * pixelWidth + dx
        if (target >= 0 && target < reference.length && reference[target]) found = true
      }
      if (found) matched++
    }
    return matched / Math.max(1, ink)
  }
  for (const x of [240, 290, 340, 390, 440]) {
    await lens.evaluate((element, x) => { element.style.transform = `translate3d(${x}px,3px,0)` }, x)
    await page.waitForTimeout(80)
    const current = await inkMask(await rail.screenshot())
    // Water glass moves actual glyph pixels, while most of the rail stays readable.
    const glyphCoverage = Math.min(covered(current, baseline), covered(baseline, current))
    await rail.screenshot({ path: `${out}/crossing-${x}.png` })
    metrics.push({ x, glyphCoverage })
    assert.ok(glyphCoverage > .8, 'Refraction must remain local to the lens: ' + JSON.stringify(metrics.at(-1)))
    await rail.screenshot({ path: `${out}/crossing-${x}.png` })
  }
  assert.ok(metrics.some(metric => metric.glyphCoverage < .99), 'The droplet must measurably bend letters underneath it')
  await lens.evaluate(element => { element.style.transform = 'translate3d(290px,3px,0)' })
  await page.waitForTimeout(80)
  const refracted = await rail.screenshot()
  await lens.evaluate(element => element.style.setProperty('--tab-backdrop-filter', 'blur(0px)'))
  const flat = await rail.screenshot()
  assert.notDeepEqual(refracted, flat, 'The real backdrop and letters must refract under the droplet')
  await lens.evaluate(element => element.style.removeProperty('--tab-backdrop-filter'))
  // Re-register the same geometry after the deliberate filter ablation.
  await page.reload(); await page.waitForFunction(() => document.querySelector('[data-glass-renderer="webgl-refraction"]'))
  await page.waitForTimeout(100)
  // Dispersion is a continuous spectrum (several wavelength samples), not three RGB copies.
  const dispersed = await rail.screenshot()
  const waves = await rail.evaluate(element => {
    const active = element.querySelector('.liquid-tabs__lens').style.getPropertyValue('--tab-backdrop-filter').match(/#([^"]+)/)?.[1]
    const filter = element.querySelector(`filter[id="${active}"]`)
    const images = [...filter.querySelectorAll('feImage')], warps = [...filter.querySelectorAll('feDisplacementMap')]
    const middle = Math.floor(images.length / 2)
    images.forEach(image => image.setAttribute('href', images[middle].getAttribute('href')))
    warps.forEach(warp => warp.setAttribute('scale', warps[middle].getAttribute('scale')))
    return images.length
  })
  assert.ok(waves >= 5, 'Dispersion must blend enough wavelengths to read as one soft fringe: ' + waves)
  assert.notDeepEqual(dispersed, await rail.screenshot(), 'Dispersion must change actual background pixels, independently of reflection')
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ metrics, actualBackgroundRefraction: true, spectralWaves: waves, errors }, null, 2))
} finally { await browser.close() }

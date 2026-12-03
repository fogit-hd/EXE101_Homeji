import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'
const base = process.env.HOMEJI_TEST_BASE_URL || 'http://127.0.0.1:5544'
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(base).hostname))
const output = 'output/verification/tab-droplet-ink'
await mkdir(output, { recursive: true })
const icon = color => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><circle cx="8" cy="8" r="6" fill="${color}"/></svg>`)
await writeFile(output + '/index.html', '<html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="./scene.tsx"></script></html>')
await writeFile(output + '/scene.tsx', `import React,{useState}from'react';import{createRoot}from'react-dom/client';import{MotionTabs}from'/src/components/motion/MotionTabs.tsx';import'/src/index.css';function Scene(){const[v,setV]=useState('deposit');return <main style={{padding:'40px 8px'}}><MotionTabs className="droplet-test" label="Quản lý số dư" items={[{id:'deposit',label:'Nạp tiền'},{id:'withdraw',label:'Rút tiền'},{id:'history',label:'Lịch sử'}]} value={v} onChange={setV} renderLabel={(id,label)=><><img alt="" width={16} height={16} src={${JSON.stringify(icon('#78878e'))}} data-glass-idle-src={${JSON.stringify(icon('#78878e'))}} data-glass-active-src={${JSON.stringify(icon('#ff521f'))}}/>{label}</>}/></main>}createRoot(document.getElementById('root')).render(<Scene/>);`)
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const page = await browser.newPage({ viewport: { width: 900, height: 280 } })
const errors = []; page.on('pageerror', error => errors.push(error.message))
const orangePixels = async png => page.evaluate(async bytes => {
  const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }))
  const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height
  const ctx = canvas.getContext('2d'); ctx.drawImage(bitmap, 0, 0)
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
  let count = 0
  for (let i = 0; i < pixels.length; i += 4) if (pixels[i] > 180 && pixels[i + 1] < 145 && pixels[i + 2] < 110) count++
  return count
}, [...png])
try {
  await page.goto(base + '/' + output + '/index.html')
  await page.waitForFunction(() => document.querySelector('[data-glass-renderer="webgl-refraction"]'))
  const rail = page.getByRole('tablist', { name: 'Quản lý số dư' })
  const tabs = rail.getByRole('tab')
  const report = []
  for (const theme of ['light', 'dark']) {
    await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme)
    await tabs.first().click(); await page.waitForTimeout(750)
    const first = await tabs.first().boundingBox(), second = await tabs.nth(1).boundingBox()
    const targetIcon = tabs.nth(1).locator('img')
    const before = await orangePixels(await targetIcon.screenshot())
    await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2)
    await page.mouse.down()
    await page.mouse.move(second.x + second.width / 2, second.y + second.height / 2, { steps: 12 })
    await page.waitForTimeout(120)
    const covered = await orangePixels(await targetIcon.screenshot())
    assert.equal(await tabs.first().getAttribute('aria-selected'), 'true', 'Dragging must not navigate before release')
    assert.ok(covered > before + 35, 'An unselected icon changes color because the glass covers it: ' + JSON.stringify({ before, covered }))
    await rail.screenshot({ path: `${output}/${theme}-over-withdraw.png` })
    // Lifted, the droplet fringes softly: collapsing red/blue onto green's field changes real pixels.
    const dispersed = await rail.screenshot()
    const collapse = restore => rail.evaluate((element, restore) => {
      const active = element.querySelector('.liquid-tabs__lens').style.getPropertyValue('--tab-backdrop-filter').match(/#([^"]+)/)?.[1]
      const filter = element.querySelector(`filter[id="${active}"]`)
      const images = [...filter.querySelectorAll('feImage')], warps = [...filter.querySelectorAll('feDisplacementMap')]
      const saved = restore ?? { hrefs: images.map(image => image.getAttribute('href')), scales: warps.map(warp => warp.getAttribute('scale')) }
      images.forEach((image, i) => image.setAttribute('href', restore ? saved.hrefs[i] : saved.hrefs[1]))
      warps.forEach((warp, i) => warp.setAttribute('scale', restore ? saved.scales[i] : saved.scales[1]))
      return saved
    }, restore)
    const saved = await collapse(null)
    await page.waitForTimeout(60)
    assert.notDeepEqual(dispersed, await rail.screenshot(), 'The lifted droplet must disperse the ink under its edge')
    await collapse(saved)
    await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2, { steps: 12 })
    await page.waitForTimeout(120)
    const uncovered = await orangePixels(await targetIcon.screenshot())
    assert.ok(uncovered < covered - 35, 'Icon loses the tint as the glass moves away')
    await page.mouse.up()
    report.push({ theme, before, covered, uncovered })
  }
  await page.setViewportSize({ width: 390, height: 300 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await tabs.first().focus(); await page.keyboard.press('End')
  assert.equal(await tabs.last().getAttribute('aria-selected'), 'true')
  assert.equal(await page.getByRole('tab').count(), 3, 'Decorative ink must not duplicate accessible controls')
  await rail.screenshot({ path: `${output}/mobile-reduced-motion.png` })
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ report, keyboardAndReducedMotion: true, noDuplicateControls: true }))
} finally { await browser.close() }

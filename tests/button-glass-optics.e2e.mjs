import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const base = process.env.HOMEJI_TEST_BASE_URL || 'http://127.0.0.1:5544'
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(base).hostname), 'Optical mutations only run on local fixtures')
const out = 'output/verification/button-glass-optics'
await mkdir(out, { recursive: true })
await writeFile(out + '/index.html', '<html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="./scene.tsx"></script></html>')
await writeFile(out + '/scene.tsx', `import React from 'react';import{createRoot}from'react-dom/client';import{WebglButtonGlassEffects}from'/src/components/ui/WebglButtonGlassEffects.tsx';import'./scene.css';createRoot(document.getElementById('root')).render(<><WebglButtonGlassEffects/><main><h1>Trong suốt. Có chiều sâu.</h1><p>Liquid Glass · Homeji</p><section className="scene"><div className="art"/><div className="ruler"/><div className="controls"><button className="sample">Khám phá Homeji</button><button className="round" aria-label="Thêm">＋</button><button className="tinted">Tiếp tục</button></div></section><section className="scene neutral"><div className="art"/><div className="controls"><button>Nhìn xuyên lớp kính</button><button className="round" aria-label="Yêu thích">♡</button></div></section><p className="note">Kéo con trỏ qua nút hoặc chạm để xem phản sáng.</p></main></>);`)
await writeFile(out + '/scene.css', `*{box-sizing:border-box}body{margin:0;background:#e9edf1;color:#192a32;font:16px system-ui}main{max-width:1000px;margin:auto;padding:56px 32px}h1{font-size:clamp(28px,5vw,52px);font-weight:600;letter-spacing:-.045em;margin:0}p{color:#536671}.scene{position:relative;isolation:isolate;border-radius:36px;overflow:hidden;margin:32px 0;height:270px;background:linear-gradient(110deg,#72c8cc,#dcebd7 48%,#f199bf)}.art{position:absolute;inset:0;background:radial-gradient(ellipse at 25% 15%,#f8efaf 0,transparent 52%),radial-gradient(ellipse at 80% 100%,#3766a6 0,transparent 55%)}.ruler{position:absolute;inset:0;background:repeating-linear-gradient(90deg,transparent 0 9px,#182d383d 9px 11px,transparent 11px 20px);transform:rotate(-18deg) scale(1.5)}.controls{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:28px;padding:24px;flex-wrap:wrap}button{height:64px;border:1px solid #ffffff70;border-radius:999px;background:transparent;color:#172c36;padding:0 32px;font:600 16px system-ui;cursor:pointer}button.round{width:64px;padding:0;font-size:30px}button.tinted{background:#096d65;color:white}.neutral{height:200px;background:linear-gradient(90deg,#f4f8f9,#d9e1ea)}.neutral .art{background:radial-gradient(ellipse at 23% 50%,#82d7a5 0,transparent 43%),radial-gradient(ellipse at 80% 55%,#c7b1ed 0,transparent 40%)}.note{font-size:14px}@media(max-width:440px){main{padding:32px 16px}.scene{height:300px}.controls{gap:20px}button{height:56px;padding:0 24px}button.round{width:56px}}`)

const browser = await chromium.launch({ headless: true, channel: 'msedge' })
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(base + '/' + out + '/index.html')
  await page.waitForFunction(() => document.querySelector('.sample')?.hasAttribute('data-glass-button-ready'))
  await page.waitForFunction(() => [...document.querySelectorAll('feImage')].every(image => image.getAttribute('href')))
  await page.waitForTimeout(300)
  const sample = page.locator('.sample')
  const refracted = await sample.screenshot()
  await writeFile(out + '/refracted.png', refracted)
  // Remove only refraction, leaving the GPU shell and DOM text untouched.
  await sample.evaluate(element => element.style.setProperty('--button-glass-lens', 'blur(0px)'))
  const flat = await sample.screenshot()
  assert.notDeepEqual(refracted, flat, 'Real backdrop pixels must move when refraction is removed')
  await writeFile(out + '/without-refraction.png', flat)
  await sample.evaluate(element => element.style.removeProperty('--button-glass-lens'))
  // A style refresh restores the leased filter after the deliberate override.
  await sample.evaluate(element => element.classList.add('refresh'))
  await page.waitForFunction(() => document.querySelector('.sample').style.getPropertyValue('--button-glass-lens').includes('url('))
  const withDispersion = await sample.screenshot()
  await sample.evaluate(element => {
    const id = element.style.getPropertyValue('--button-glass-lens').match(/#([^"\)]+)/)[1]
    const warps = document.getElementById(id).querySelectorAll('feDisplacementMap')
    const greenScale = warps[1].getAttribute('scale')
    for (const warp of warps) warp.setAttribute('scale', greenScale)
  })
  const withoutDispersion = await sample.screenshot()
  assert.notDeepEqual(withDispersion, withoutDispersion, 'Channel-specific refraction must change actual scene pixels')
  await writeFile(out + '/without-dispersion.png', withoutDispersion)
  const alpha = await sample.evaluate(element => {
    const canvas = element.querySelector('canvas')
    return canvas.getContext('2d').getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data[3]
  })
  assert.ok(alpha < 20, 'Clear glass must transmit over 92% of the backdrop at its center')
  await page.reload()
  await page.waitForFunction(() => document.querySelector('.sample')?.hasAttribute('data-glass-button-ready'))
  await page.waitForTimeout(300)
  await page.screenshot({ path: out + '/desktop.png' })
  await page.setViewportSize({ width: 390, height: 900 })
  await page.waitForTimeout(200)
  await page.screenshot({ path: out + '/mobile.png' })
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ realBackdropRefraction: true, chromaticDispersion: true, centerAlpha: alpha, desktopAndMobile: true, errors }, null, 2))
} finally { await browser.close() }

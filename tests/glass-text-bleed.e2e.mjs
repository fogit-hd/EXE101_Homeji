import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const base = process.env.HOMEJI_TEST_BASE_URL || 'http://127.0.0.1:5521'
if (!['localhost', '127.0.0.1'].includes(new URL(base).hostname)) throw Error('Local fixtures only')
const out = 'output/verification/glass-readability'
await mkdir(out, { recursive: true })
await writeFile(out + '/index.html', '<html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="./scene.tsx"></script></html>')
await writeFile(out + '/scene.tsx', `
import React,{useState} from 'react';import{createRoot}from'react-dom/client';
import{WebglButtonGlassEffects}from'/src/components/ui/WebglButtonGlassEffects';
import{LiquidGlassEffects}from'/src/components/ui/LiquidGlassEffects';
import{LiquidTabList}from'/src/components/ui/LiquidTabList';
import'/src/index.css';import'/src/liquid-glass.css';import'/src/components/theme/dark-theme.css';
import'/src/glass-controls.css';import'./scene.css';
function Scene(){const[tab,setTab]=useState(0),[clicks,setClicks]=useState(0);return <>
<WebglButtonGlassEffects/><LiquidGlassEffects/><main>
<h1>Kiểm tra chữ trên nền kính</h1>
<div className="backdrop-text" aria-hidden="true">GIÁ PHÒNG 3.500.000 ₫ · THÔNG BÁO ĐƠN MỚI</div>
<section className="actions"><button id="action" onClick={()=>setClicks(n=>n+1)}>Lưu thay đổi</button><output>{clicks} lần bấm</output></section>
<div className="hj-account__menu" id="menu"><h2>Tài khoản</h2>
<button id="balance"><span>Ví Homeji</span><strong>14.897.329 ₫</strong></button>
<button id="notification"><span>Đơn hàng mới</span><small>Nhấn để xem chi tiết</small></button>
<label>Ngân sách<input aria-label="Ngân sách" defaultValue="3500000"/></label>
<button id="profile" className="chat-profile-link">Nguyễn Văn An</button></div>
<div role="dialog" aria-label="Xác nhận" id="dialog"><h2>Xác nhận lưu</h2><p>Thông tin chỉ hiển thị một lần, không lẫn chữ phía sau.</p><button id="confirm" onClick={()=>setClicks(n=>n+1)}>Xác nhận</button></div>
<LiquidTabList aria-label="Quản lý số dư">{['Nạp tiền','Rút tiền','Lịch sử'].map((label,i)=><button key={label} role="tab" aria-selected={tab===i} onClick={()=>setTab(i)}>{label}</button>)}</LiquidTabList>
<button id="standalone-balance"><span>Số dư khả dụng</span><strong>14.897.329 ₫</strong></button>
</main></>};createRoot(document.getElementById('root')).render(<Scene/>);
`)
await writeFile(out + '/scene.css', `
body{margin:0;background:var(--surface-muted);color:var(--text-primary)}main{position:relative;padding:20px;max-width:800px;margin:auto;isolation:isolate}
h1{font-size:24px}h2{font-size:18px;margin:0}button,input{font:inherit}button{cursor:pointer;min-height:44px;padding:10px 16px}
.actions{display:flex;align-items:center;gap:16px;margin-bottom:16px}
.backdrop-text{position:absolute;inset:85px 0 0;z-index:-1;font-size:48px;font-weight:800;overflow:hidden;word-break:break-all;line-height:1.2;background:repeating-linear-gradient(90deg,#112c37 0 12px,#f8edcf 12px 24px);color:#a8381a}
#menu,#dialog{position:relative;display:flex;flex-direction:column;align-items:stretch;gap:12px;padding:20px;margin-bottom:20px;border-radius:12px}
#menu>button,#standalone-balance{display:flex;flex-direction:column;align-items:flex-start;background:transparent;border:0;box-shadow:none}
label{display:flex;flex-direction:column;gap:6px}input{min-width:0;width:100%;box-sizing:border-box;background:var(--surface-input);color:var(--text-primary);padding:10px;border:1px solid var(--border);border-radius:8px}
#confirm{background:var(--action-primary);color:var(--action-on-primary);border:0;border-radius:8px}
`)

const browser = await chromium.launch({ headless: true, channel: 'msedge' })
try {
  for (const [width, theme, scale] of [[1440, 'light', 1], [1440, 'dark', 1], [320, 'light', 1], [390, 'dark', 1.25], [390, 'dark', 2]]) {
    const page = await browser.newPage({ viewport: { width, height: 1200 }, reducedMotion: 'reduce' })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(base + '/' + out + '/index.html', { waitUntil: 'networkidle' })
    await page.evaluate(({ theme, scale }) => {
      document.documentElement.dataset.theme = theme
      document.documentElement.style.fontSize = `${16 * scale}px`
    }, { theme, scale })
    await page.waitForFunction(() => document.querySelector('#action[data-glass-button-ready]'))
    await page.waitForFunction(() => document.querySelector('#menu[data-glass-surface]'))
    await page.waitForTimeout(200)

    for (const id of ['balance', 'notification', 'profile', 'confirm', 'standalone-balance']) {
      assert.equal(await page.locator('#' + id + ' .button-glass__surface').count(), 0, id)
    }
    for (const id of ['balance', 'notification', 'standalone-balance']) {
      const overlap = await page.locator('#' + id).evaluate(e => {
        const [label, detail] = [...e.children].map(child => child.getBoundingClientRect())
        return label.bottom > detail.top + 1
      })
      assert.equal(overlap, false, `${id} label must not overlap its amount or description`)
    }
    for (const id of ['menu', 'dialog']) {
      const panel = page.locator('#' + id)
      const paint = await panel.evaluate(e => {
        const style = getComputedStyle(e)
        const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1
        const ctx = canvas.getContext('2d'); ctx.fillStyle = style.backgroundColor; ctx.fillRect(0, 0, 1, 1)
        return { alpha: ctx.getImageData(0, 0, 1, 1).data[3], backdrop: style.backdropFilter }
      })
      assert.equal(paint.alpha, 255, `${id} must hide underlying text`)
      assert.equal(paint.backdrop, 'none')
      const box = await panel.boundingBox()
      const clip = { x: box.x + 20, y: box.y + 20, width: box.width - 40, height: box.height - 40 }
      const before = await page.screenshot({ clip, animations: 'disabled', caret: 'hide' })
      await page.locator('.backdrop-text').evaluate(e => { e.style.background = '#ff00ff'; e.style.color = '#00ff00' })
      assert.ok(before.equals(await page.screenshot({ clip, animations: 'disabled', caret: 'hide' })), `${id} text area must not depend on text behind it`)
    }
    const alpha = await page.locator('#action canvas').evaluate(c => c.getContext('2d').getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data[3])
    assert.ok(alpha >= 242, 'Action must cover background lettering')
    await page.waitForFunction(() => document.querySelector('.liquid-tabs[data-glass-renderer="webgl-refraction"]'))
    const tabAlpha = await page.locator('.liquid-tabs__webgl').evaluate(c => c.getContext('2d').getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data[3])
    assert.ok(tabAlpha >= 242, 'Selected tab must cover background lettering')

    await page.getByRole('textbox', { name: 'Ngân sách' }).fill('4200000')
    await page.locator('#action').click()
    await page.locator('#action').press('Enter')
    assert.equal(await page.locator('output').innerText(), '2 lần bấm')
    await page.getByRole('tab', { name: 'Nạp tiền' }).focus()
    await page.keyboard.press('ArrowRight')
    assert.equal(await page.getByRole('tab', { name: 'Rút tiền' }).getAttribute('aria-selected'), 'true')
    assert.equal(await page.getByRole('textbox', { name: 'Ngân sách' }).inputValue(), '4200000')
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)
    assert.equal(overflow, false, 'No page overflow at narrow widths or enlarged text')
    await page.screenshot({ path: `${out}/${theme}-${width}-${scale}.png`, fullPage: true })
    assert.deepEqual(errors, [])
    console.log(`PASS ${theme} ${width}px text ${scale * 100}%: opaque panels, readable action/tab, no extra frames, keyboard/input preserved`)
    await page.close()
  }
} finally {
  await browser.close()
}

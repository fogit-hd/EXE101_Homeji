import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const base = process.env.HOMEJI_TEST_BASE_URL || 'http://127.0.0.1:5541'
if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Local fixture only')
const out = 'output/verification/marketplace-no-games'
await mkdir(out, { recursive: true })
await writeFile(`${out}/index.html`, '<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="./scene.tsx"></script></html>')
await writeFile(`${out}/scene.tsx`, `
import React,{useState}from'react';import{createRoot}from'react-dom/client';import{MemoryRouter}from'react-router-dom';import{MarketplaceHeader}from'/src/components/marketplace/MarketplaceHeader.tsx';import{LiquidGlassEffects}from'/src/components/ui/LiquidGlassEffects.tsx';import{ChatbotProvider}from'/src/contexts/ChatbotContext.tsx';import{ToastProvider}from'/src/components/toast/ToastProvider.tsx';import{toggleHomejiAi}from'/src/lib/homejiAiLauncher.ts';
import'/src/index.css';import'/src/ui-consistency.css';import'/src/product-ui.css';import'/src/liquid-glass.css';import'/src/glass-controls.css';import'/src/components/theme/dark-theme.css';
function Scene(){const[tab,setTab]=useState('food');return <main style={{padding:16,maxWidth:1100,margin:'auto'}}><p>Dữ liệu kiểm thử local · không giao dịch thật</p><MarketplaceHeader tab={tab} availableBalance={0} walletStatus="ready" sellerActionCount={0} onTabChange={setTab} onOpenSell={()=>{}} onTopUp={()=>{}}/><section id="marketplace-panel" role="tabpanel">Tab hiện tại: {tab}</section><button data-homeji-ai-trigger="" onClick={event=>toggleHomejiAi(event.currentTarget,true)}>Mở AI kiểm thử</button></main>}
createRoot(document.getElementById('root')).render(<MemoryRouter><ToastProvider><ChatbotProvider><LiquidGlassEffects/><Scene/></ChatbotProvider></ToastProvider></MemoryRouter>);`)

const browser = await chromium.launch({ headless: true, executablePath: process.env.HOMEJI_CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--enable-webgl', '--enable-unsafe-swiftshader'] })
const results = []
try {
  for (const [width, theme] of [[390, 'light'], [1280, 'dark'], [390, 'dark']]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: width < 600 ? 3 : 1, reducedMotion: 'no-preference' })
    await context.addInitScript(({ theme }) => {
      localStorage.setItem('homeji_access_token', 'fixture')
      document.addEventListener('DOMContentLoaded', () => { document.documentElement.dataset.theme = theme }, { once: true })
    }, { theme })
    await context.route('**/src/contexts/AuthContext.tsx*', route => route.fulfill({ contentType: 'application/javascript', body: 'export const useAuth=()=>({isAuthenticated:true,profile:{id:"fixture",role:1,onboardingCompleted:true}})' }))
    await context.route('**/src/contexts/AuthModalContext.logic.tsx*', route => route.fulfill({ contentType: 'application/javascript', body: 'export const useAuthModal=()=>({isOpen:false,openAuthModal:()=>{}})' }))
    let held = null
    await context.route('**/api/**', route => {
      const path = new URL(route.request().url()).pathname
      if (!path.startsWith('/api/')) return route.continue()
      if (path === '/api/chatbot/popup-config') return route.fulfill({ json: { enabled: true, suggestedPrompts: [], historyStorageEnabled: false } })
      if (path === '/api/chatbot/messages') { held = route; return }
      return route.fulfill({ json: [] })
    })
    const page = await context.newPage(), errors = []
    page.on('pageerror', error => { errors.push(error.message); console.error(error.message) })
    page.setDefaultTimeout(15000)
    await page.goto(`${base}/${out}/index.html`)
    const tabs = page.getByRole('tablist', { name: 'Chợ Homeji', exact: true })
    await tabs.getByRole('tab', { name: 'Đơn mua', exact: true }).click()
    assert.equal(await tabs.getByRole('tab', { name: 'Đơn mua', exact: true }).getAttribute('aria-selected'), 'true')
    await page.keyboard.press('End')
    assert.equal(await tabs.getByRole('tab', { name: /^Ví(?: Homeji)?$/, exact: true }).getAttribute('aria-selected'), 'true')
    await page.keyboard.press('Home')
    await page.screenshot({ path: `${out}/${width}-${theme}-tabs.png`, fullPage: true })
    assert.equal(await page.getByRole('button', { name: 'Chơi một chút', exact: true }).count(), 0)
    await page.getByRole('button', { name: 'Mở AI kiểm thử' }).click()
    await page.locator('.homeji-assistant').waitFor({ state: 'attached' })
    await page.getByRole('textbox', { name: 'Nhập tin nhắn cho Homeji' }).fill('Xin chào')
    await page.getByRole('button', { name: 'Gửi', exact: true }).click()
    await page.getByRole('button', { name: 'Dừng chờ', exact: true }).waitFor()
    assert.equal(await page.getByRole('button', { name: 'Chơi một chút', exact: true }).count(), 0)
    assert.ok(held)
    await held.fulfill({ json: { conversationId: 'fixture', userMessage: { id: 'u', sender: 1, content: 'Xin chào' }, assistantMessage: { id: 'a', sender: 2, content: 'Phản hồi fixture đã sẵn sàng.' }, actions: [] } })
    await page.getByText('Phản hồi fixture đã sẵn sàng.', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Đóng Homeji', exact: true }).click()

    assert.deepEqual(errors, [])
    results.push({ width, theme, noMiniGames: true, chatReply: true })
    await context.close()
  }
  await writeFile(`${out}/results.json`, JSON.stringify({ environment: 'Desktop headless Chromium with mobile viewport emulation; all API responses use local fixtures.', results }, null, 2))
  console.log(JSON.stringify(results, null, 2))
} finally { await browser.close() }

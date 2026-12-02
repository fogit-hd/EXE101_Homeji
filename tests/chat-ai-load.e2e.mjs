import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { performance } from 'node:perf_hooks'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium, devices } from 'playwright'

const base = process.env.HOMEJI_TEST_BASE_URL || 'http://127.0.0.1:5541'
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(base).hostname), 'Local fixtures only')
const output = 'output/verification/chat-ai-load'
await mkdir(output, { recursive: true })
await writeFile(output + '/index.html', '<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><script type="module" src="./scene.tsx"></script></html>')
await writeFile(output + '/scene.tsx', [
  "import React from 'react'",
  "import {createRoot} from 'react-dom/client'",
  "import {MemoryRouter} from 'react-router-dom'",
  "import {ChatbotProvider} from '/src/contexts/ChatbotContext.tsx'",
  "import {ToastProvider} from '/src/components/toast/ToastProvider.tsx'",
  "import {HomejiAiButton} from '/src/components/chrome/HomejiAiButton.tsx'",
  "import '/src/index.css'",
  "createRoot(document.getElementById('root')).render(<MemoryRouter><ToastProvider><ChatbotProvider><HomejiAiButton /></ChatbotProvider></ToastProvider></MemoryRouter>)",
].join('\n'))

const browser = await chromium.launch({ headless: true, channel: 'msedge' })
try {
  const context = await browser.newContext({ ...devices['Pixel 7'] })
  await context.addInitScript(() => {
    localStorage.setItem('homeji_access_token', 'fixture')
    localStorage.setItem('homeji_user_id', 'me')
  })
  await context.route('**/src/contexts/AuthContext.tsx*', route => route.fulfill({
    contentType: 'application/javascript',
    body: 'export const useAuth=()=>({isAuthenticated:true,profile:{id:"me",role:1,displayName:"Fixture"}})',
  }))
  await context.route('**/src/contexts/AuthModalContext.logic.tsx*', route => route.fulfill({
    contentType: 'application/javascript',
    body: 'export const useAuthModal=()=>({isOpen:false,openAuthModal:()=>{}})',
  }))
  let sessionReads = 0
  let releaseSession
  const sessionReady = new Promise(resolve => { releaseSession = resolve })
  let turns = 0
  let releaseReply
  let replyReady = new Promise(resolve => { releaseReply = resolve })
  let failReply = false
  let firstAttachmentCount = 0
  const createdAt = '2026-11-25T12:00:00Z'
  await context.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname
    if (!path.startsWith('/api/')) return route.continue()
    if (path === '/api/chatbot/popup-config') {
      await delay(120)
      return route.fulfill({ json: { enabled: true, title: 'Homeji', greeting: 'Chào bạn', suggestedPrompts: [], historyStorageEnabled: false } })
    }
    if (path === '/api/chatbot/agent/session') {
      sessionReads++
      await sessionReady
      return route.fulfill({ json: { sessionId: 'old-session', turns: [{ id: 'old', content: 'Phiên Agent cũ', sender: 2, createdAt }] } })
    }
    if (path === '/api/chatbot/messages') {
      turns++
      const request = route.request().postDataJSON()
      if (turns === 1) firstAttachmentCount = request.attachments?.length ?? 0
      await replyReady
      if (failReply) return route.fulfill({ status: 503, json: { message: 'Lỗi kiểm thử' } })
      return route.fulfill({ json: {
        conversationId: 'fixture',
        userMessage: { id: 'question', conversationId: 'fixture', sender: 1, content: request.message, createdAt },
        assistantMessage: { id: 'answer', conversationId: 'fixture', sender: 2, content: 'Câu trả lời Homeji đã kiểm tra.', createdAt },
        actions: [],
      } })
    }
    return route.fulfill({ json: {} })
  })
  const page = await context.newPage()
  const fetched = new Set()
  const errors = []
  page.on('request', request => fetched.add(new URL(request.url()).pathname))
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(base + '/' + output + '/index.html')
  const trigger = page.getByRole('button', { name: 'Trợ lý AI', exact: true })
  await trigger.waitFor()
  assert.ok(!fetched.has('/src/components/map/MapChatbot.tsx'))
  assert.ok(!fetched.has('/api/chatbot/popup-config'))

  const started = performance.now()
  await trigger.click()
  const input = page.getByRole('textbox', { name: 'Nhập tin nhắn cho Homeji' })
  await input.waitFor()
  const openMs = Math.round(performance.now() - started)
  await page.getByRole('button', { name: 'Đính kèm ảnh' }).waitFor({ state: 'visible' })
  assert.ok(!fetched.has('/src/components/map/AgentDraftWorkspace.tsx'))
  assert.ok(!fetched.has('/src/components/ai/AiSearchReview.tsx'))
  const png = Buffer.from(await page.evaluate(() => { const canvas = document.createElement('canvas'); canvas.width = canvas.height = 8; return canvas.toDataURL('image/png').split(',')[1] }), 'base64')
  await page.getByLabel('Chọn ảnh gửi Homeji').setInputFiles(Array.from({ length: 5 }, (_, index) => ({ name: `phong-${index}.png`, mimeType: 'image/png', buffer: png })))
  await page.getByRole('button', { name: 'Gỡ phong-4.png', exact: true }).waitFor()
  await input.fill('Tôi muốn tạo tin đăng\nPhòng gác lửng sáng thoáng\nDiện tích 24 m², giá 2.800.000đ/phòng/tháng.')
  const submitted = performance.now()
  await page.getByRole('button', { name: 'Gửi', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('.map-chatbot__send')?.disabled)
  assert.equal(await input.inputValue(), '', 'Submitted content clears immediately while the AI is still thinking')
  assert.equal(await page.locator('.map-chatbot__form .homeji-assistant__attachment').count(), 0, 'All five submitted images clear from the composer')
  await page.screenshot({ path: output + '/pending-composer-cleared.png' })
  await input.fill('Tin tiếp theo đang soạn')
  releaseReply()
  await page.getByText('Câu trả lời Homeji đã kiểm tra.', { exact: true }).waitFor()
  assert.equal(await input.inputValue(), 'Tin tiếp theo đang soạn', 'Late success must preserve the next draft')
  const replyMs = Math.round(performance.now() - submitted)

  releaseSession()
  await delay(150)
  assert.equal(await page.getByText('Phiên Agent cũ', { exact: true }).count(), 0)
  assert.equal(sessionReads, 1)
  assert.equal(turns, 1)
  assert.equal(firstAttachmentCount, 5, 'Clearing the composer must retain the five images in the outgoing request')
  replyReady = new Promise(resolve => { releaseReply = resolve }); failReply = true
  await input.fill('Nội dung gửi lỗi cần giữ lại')
  await input.press('Enter')
  await page.waitForFunction(() => document.querySelector('.map-chatbot__send')?.disabled)
  assert.equal(await input.inputValue(), '', 'Failed request also releases the composer while pending')
  releaseReply()
  await page.waitForFunction(() => document.querySelector('.map-chatbot__form textarea')?.value === 'Nội dung gửi lỗi cần giữ lại')
  replyReady = new Promise(resolve => { releaseReply = resolve })
  failReply = false
  await page.getByRole('button', { name: 'Thử lại câu hỏi này', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('.map-chatbot__send')?.disabled)
  assert.equal(await input.inputValue(), '', 'Retry must clear the restored original draft while thinking')
  releaseReply()
  await page.waitForFunction(() => document.querySelector('.map-chatbot__send')?.closest('form')?.querySelector('textarea')?.value === '' && !document.querySelector('.homeji-assistant__request-status'))
  await page.getByRole('button', { name: 'Thử lại câu hỏi này', exact: true }).waitFor({ state: 'hidden' })
  replyReady = new Promise(resolve => { releaseReply = resolve }); failReply = true
  await input.fill('Tin tiếp theo sẽ gửi lỗi')
  await page.getByRole('button', { name: 'Gửi', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('.map-chatbot__send')?.disabled)
  await input.fill('Không ghi đè bản nháp mới này')
  releaseReply()
  await page.waitForFunction(() => document.querySelector('.map-chatbot__send')?.disabled === false)
  assert.equal(await input.inputValue(), 'Không ghi đè bản nháp mới này', 'Late failure must not restore the old message over the next draft')
  replyReady = new Promise(resolve => { releaseReply = resolve }); failReply = false
  await page.getByRole('button', { name: 'Thử lại câu hỏi này', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('.map-chatbot__send')?.disabled)
  assert.equal(await input.inputValue(), 'Không ghi đè bản nháp mới này', 'Retrying an older message must preserve a newer composer draft')
  releaseReply()
  await page.waitForFunction(() => document.querySelector('.map-chatbot__send')?.disabled === false)
  assert.equal(await input.inputValue(), 'Không ghi đè bản nháp mới này')
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ openMs, replyMs, sessionReads, fiveImagesCleared: true, textClearedWhilePending: true, errorRestoresDraft: true, retryClearsRestoredDraft: true, nextDraftPreserved: true, model: 'fixture' }))
} finally {
  await browser.close()
}

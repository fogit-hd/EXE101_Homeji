import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const base = process.env.HOMEJI_TEST_BASE_URL || 'http://127.0.0.1:5544'
if (!['localhost', '127.0.0.1'].includes(new URL(base).hostname)) throw Error('Local fixtures only')
const output = 'output/verification/agent-rental-facts'
await mkdir(output, { recursive: true })
const details = {
  kind: 'rental', title: 'Phòng gác lửng sáng thoáng — DEMO-0312-A01',
  description: 'Phòng có gác, diện tích sử dụng 24 m².\n- Giữ xe: 100.000đ/xe máy/tháng.\n- Vệ sinh và rác: 50.000đ/phòng/tháng.\n- Hợp đồng: Tối thiểu 6 tháng; thanh toán đầu tháng.',
  price: 2800000, deposit: 2800000, area: 24, maxOccupants: 2, availableSlots: 2,
  electricityPrice: 3500, waterPrice: 18000, internetPrice: 100000,
  minimumLeaseMonths: 6, availableFrom: '2026-12-10',
  houseRules: 'Giờ giấc tự do, không nuôi thú cưng, không hút thuốc trong phòng.',
  amenities: ['LOFT', 'AIR_CONDITIONER', 'WINDOW', 'KITCHEN', 'PRIVATE_BATHROOM', 'PARKING', 'WIFI', 'FREE_TIME'],
  address: 'Lô DEMO-0312-A01, khu vực đường Lã Xuân Oai, TP.HCM.', latitude: 10.84, longitude: 106.8,
  condition: '', category: '',
}
const draft = { id: 'fixture-rental', details, images: Array(3).fill('/brand/homeji-logo2.png'), expiresAt: '2099-01-01T00:00:00Z', publishedPostId: null }
await writeFile(output + '/index.html', '<html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="./scene.tsx"></script></html>')
await writeFile(output + '/scene.tsx', `import React,{useRef}from'react';import{createRoot}from'react-dom/client';import{MemoryRouter}from'react-router-dom';import{AgentDraftWorkspace}from'/src/components/map/AgentDraftWorkspace.tsx';import'/src/index.css';import'/src/components/map/MapChatbot.css';function Scene(){const closeRef=useRef(null);return <MemoryRouter><div className="homeji-assistant"><div className="homeji-assistant__window is-visible" style={{position:'fixed',inset:0,width:'100%',height:'100%'}}><AgentDraftWorkspace draft={${JSON.stringify(draft)}} sharedLocation={null} active open closeRef={closeRef} onReturnToChat={()=>{}} onFinished={()=>{}}/></div></div></MemoryRouter>}createRoot(document.getElementById('root')).render(<Scene/>);`)
const browser = await chromium.launch({ headless: true, channel: 'msedge' })
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } })
await page.addInitScript(() => localStorage.setItem('homeji_access_token', 'fixture'))
const errors = [], confirmations = []
page.on('pageerror', error => errors.push(error.message))
await page.route('**/api/**', route => {
  const path = new URL(route.request().url()).pathname
  if (!path.startsWith('/api/')) return route.continue()
  if (path.endsWith('/confirm')) {
    confirmations.push(route.request().postDataJSON())
    return route.fulfill({ json: { postId: 'fixture-published' } })
  }
  return route.fulfill({ json: [] })
})
try {
  await page.goto(base + '/' + output + '/index.html')
  const editor = page.getByRole('region', { name: 'Xác nhận bài đăng AI' })
  await editor.waitFor()
  assert.equal(await editor.getByLabel('Diện tích (m²)', { exact: true }).inputValue(), '24')
  for (const [label, value] of [['Tiền điện (đ/kWh)', '3.500'], ['Tiền nước (đ/m³)', '18.000'], ['Internet (đ/phòng/tháng)', '100.000']])
    assert.equal(await editor.getByLabel(label, { exact: true }).inputValue(), value)
  assert.equal(await editor.getByLabel('Số chỗ còn trống', { exact: true }).inputValue(), '2')
  assert.equal(await editor.getByLabel('Ngày dự kiến nhận phòng', { exact: true }).inputValue(), '2026-12-10')
  assert.equal(await editor.getByRole('checkbox', { checked: true }).count(), 8)
  assert.ok(!await editor.getByRole('checkbox').nth(15).isChecked(), 'Pets must stay unchecked')
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await editor.getByRole('group', { name: 'Tiện ích' }).scrollIntoViewIfNeeded()
    const checkbox = await editor.getByRole('checkbox').first().boundingBox()
    assert.equal(checkbox.width, 18); assert.equal(checkbox.height, 18)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.screenshot({ path: `${output}/review-${width}.png` })
  }
  await editor.getByLabel('Internet (đ/phòng/tháng)', { exact: true }).fill('120000')
  assert.equal(confirmations.length, 0)
  await editor.getByRole('button', { name: 'Xác nhận đăng bài', exact: true }).click()
  await page.getByText('Đã gửi tin phòng để kiểm duyệt', { exact: true }).waitFor()
  assert.equal(confirmations.length, 1)
  assert.deepEqual(confirmations[0], { ...details, internetPrice: 120000 })
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ fieldsFilled: true, eightAmenitiesChecked: true, feesEditableAndSubmitted: true, compactCheckboxes: true, model: 'fixture' }))
} finally {
  await browser.close()
}

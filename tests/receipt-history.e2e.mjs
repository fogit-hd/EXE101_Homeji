import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'
const out = 'output/verification/receipt-history'
await mkdir(out, {recursive:true})
await writeFile(`${out}/index.html`, '<html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="./scene.tsx"></script></html>')
await writeFile(`${out}/scene.tsx`, `import React from 'react';import{createRoot}from'react-dom/client';import{MemoryRouter}from'react-router-dom';import{ReceiptsPage}from'/src/pages/ReceiptsPage.tsx';import'/src/index.css';createRoot(document.getElementById('root')).render(<MemoryRouter><ReceiptsPage admin={location.search.includes('admin')}/></MemoryRouter>);`)
const browser = await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'})
try {
 for (const admin of [false,true]) {
  const context = await browser.newContext({viewport:{width:admin?1280:390,height:900}})
  await context.route('**/src/contexts/AuthContext.tsx*',r=>r.fulfill({contentType:'application/javascript',body:'export const useAuth=()=>({profile:{id:"fixture"}})'}))
  await context.addInitScript(() => localStorage.setItem('homeji_access_token','fixture'))
  const calls=[]
  const row={id:'11111111-1111-4111-8111-111111111111',referenceId:'22222222-2222-4222-8222-222222222222',event:2,amount:24750,currency:'VND',referenceCode:'TEST-PAYMENT-123',description:'Gói Premium tháng',issuedAt:'2026-12-03T03:00:00Z',emailScheduled:false,emailSentAt:null,emailAttempts:0,emailFailed:false,...(admin?{userId:'fixture',customerName:'Khách kiểm thử'}:{})}
  await context.route('**/api/**',r=>{
   const u=new URL(r.request().url()); if(!u.pathname.startsWith('/api/'))return r.continue(); calls.push(u.pathname+u.search)
   if(u.pathname.endsWith('/pdf'))return r.fulfill({contentType:'application/pdf',body:'%PDF-1.4 fixture'})
   return r.fulfill({json:{items:u.searchParams.get('page')==='2'?[]:(u.searchParams.get('keyword')?[row]:[row,{...row,id:'33333333-3333-4333-8333-333333333333',event:1,amount:1000000,description:'Nạp tiền vào Ví Homeji',issuedAt:'2026-12-02T02:00:00Z'},{...row,id:'44444444-4444-4444-8444-444444444444',event:7,amount:350000,description:'Hoàn tiền đơn mua hàng',issuedAt:'2026-12-01T02:00:00Z'}]),hasMore:u.searchParams.get('page')!=='2'}})
  })
  const page=await context.newPage()
  page.setDefaultTimeout(15000)
  page.on('pageerror',e=>console.log('PAGE ERROR',e.message))
  await page.goto(`http://127.0.0.1:5548/${out}/index.html${admin?'?admin':''}`)
  await page.getByRole('button',{name:'Xem biên nhận',exact:true}).first().click()
  await page.getByText('TEST-PAYMENT-123',{exact:true}).waitFor()
  if(admin) await page.getByRole('definition').filter({hasText:'Khách kiểm thử'}).waitFor()
  const download=page.waitForEvent('download')
  await page.getByRole('button',{name:'Tải bill PDF',exact:true}).click()
  assert.match((await download).suggestedFilename(),/^Homeji-.*\.pdf$/)
  assert.ok(calls.some(p=>p===`${admin?'/api/admin/receipts':'/api/receipts'}/${row.id}/pdf`))
  await page.screenshot({path:`${out}/${admin?'admin':'customer-mobile'}-detail.png`,fullPage:true})
  await page.getByRole('button',{name:'Đóng chi tiết',exact:true}).click()
  if(admin){await page.getByLabel('Tên khách hàng, mã giao dịch hoặc nội dung').fill('TEST-PAYMENT');await page.getByRole('button',{name:'Tìm biên nhận',exact:true}).click();await page.getByRole('button',{name:'Xem biên nhận',exact:true}).first().waitFor();assert.ok(calls.some(p=>p.includes('keyword=TEST-PAYMENT')))}
  await page.screenshot({path:`${out}/${admin?'admin':'customer-mobile'}.png`,fullPage:true})
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
  await page.getByRole('button',{name:'Xem biên nhận',exact:true}).first().click()
  await page.keyboard.press('Escape')
  assert.equal(await page.getByRole('dialog').count(),0)
  await page.evaluate(()=>document.documentElement.dataset.theme='dark')
  await page.screenshot({path:`${out}/${admin?'admin':'customer-mobile'}-dark.png`,fullPage:true})
  await page.getByRole('button',{name:'Trang sau',exact:true}).click()
  await page.getByText('Chưa có biên nhận giao dịch.',{exact:true}).waitFor()
  await context.close()
 }
 console.log('PASS customer/admin receipt preview, exact reference, PDF downloads, search, paging and mobile width')
}finally{await browser.close()}

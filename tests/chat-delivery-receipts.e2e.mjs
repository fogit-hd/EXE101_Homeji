import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir, writeFile } from 'node:fs/promises'
const { chromium } = createRequire(import.meta.url)(process.env.HOMEJI_PLAYWRIGHT_MODULE || 'playwright')
const base = process.env.HOMEJI_TEST_BASE_URL || 'http://127.0.0.1:5515'
if (!['127.0.0.1','localhost'].includes(new URL(base).hostname)) throw Error('Local fixtures only')
const out = 'output/verification/chat-delivery-receipts'
await mkdir(out,{recursive:true})
await mkdir('output/verification/be-fe-scan',{recursive:true})
await writeFile(out+'/index.html','<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="./scene.tsx"></script></html>')
await writeFile(out+'/scene.tsx',`
import React from 'react';import{createRoot}from'react-dom/client';import{QueryClient,QueryClientProvider}from'@tanstack/react-query';import{MemoryRouter}from'react-router-dom';
import{ToastProvider}from'/src/components/toast/ToastProvider.tsx';import{MapMessagesPanel}from'/src/components/map/MapMessagesPanel.tsx';
import'/src/index.css';import'/src/ui-consistency.css';import'/src/liquid-glass.css';import'/src/components/theme/dark-theme.css';import'/src/product-ui.css';import'/src/glass-controls.css';import'/src/content-surfaces.css';import'/src/workspace-readability.css';
createRoot(document.getElementById('root')).render(<MemoryRouter><QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><ToastProvider><div style={{height:'95dvh'}}><MapMessagesPanel embedded initialConversationId="conversation"/></div></ToastProvider></QueryClientProvider></MemoryRouter>);
`)
const browser = await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'})
const context = await browser.newContext({viewport:{width:1440,height:1000}})
await context.addInitScript(()=>{localStorage.setItem('homeji_access_token','fixture');localStorage.setItem('homeji_user_id','me')})
await context.route('**/src/contexts/AuthContext.tsx*',r=>r.fulfill({contentType:'application/javascript',body:'export const useAuth=()=>({isAuthenticated:true,profile:{id:"me",role:1,displayName:"Thử nghiệm",onboardingCompleted:true},refreshProfile:async()=>{}})'}))
let sentTo=null;let sends=0;let receipt={deliveredAt:null,deliveredMessageId:null,readAt:null,readMessageId:null}
await context.route('**/api/**',async r=>{
 const url=new URL(r.request().url());const path=url.pathname;if(!path.startsWith('/api/'))return r.continue();let json=[]
 if(path==='/api/conversations')json=[{id:'conversation',otherParticipantId:'peer',otherParticipantName:'Trần An',subjectType:2,subjectId:'product',updatedAt:new Date().toISOString(),unreadCount:0},{id:'conversation-b',otherParticipantId:'peer',otherParticipantName:'Trần An',subjectType:3,subjectId:'wanted',updatedAt:new Date().toISOString(),unreadCount:0}]
 if(path==='/api/marketplace-posts/product')json={id:'product',title:'Motor máy may công nghiệp',sellerId:'peer',listingType:1,price:400000,mediaUrls:[]}
 if(path==='/api/rental-wanted-posts/wanted')json={id:'wanted',title:'Cần tìm phòng gần trường'};
 if(path.endsWith('/messages/page'))json={items:[],nextCursor:null}
 if(path.endsWith('/receipt'))json=receipt;
 if(path.endsWith('/read'))json={unreadCount:0,notificationsChanged:false}
 if(path.endsWith('/messages')&&r.request().method()==='POST'){sentTo=path.split('/')[3];sends++;await new Promise(resolve=>setTimeout(resolve,1500));json={id:'message-'+sends,conversationId:sentTo,senderId:'me',body:r.request().postDataJSON().body,sentAt:new Date().toISOString()}}
 return r.fulfill({json})
})
const page=await context.newPage();const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
page.on('console',m=>{if(m.type()==='error')console.error(m.text())});page.on('requestfailed',r=>console.error(r.url(),r.failure()?.errorText));
const open=mode=>page.goto(base+'/'+out+'/index.html?scene='+mode)

try {
 await open('chat');
 await page.locator('.map-messages__topics').waitFor();
 assert.equal(await page.locator('.map-messages__row').count(),1);
 assert.ok((await page.locator('.map-messages__row').innerText()).includes('2 chủ đề'));
 await page.getByRole('combobox',{name:'Chủ đề đang trao đổi',exact:true}).click();
 await page.getByRole('option').filter({hasText:'Tin cần tìm'}).click();
 await page.getByRole('textbox',{name:'Nội dung tin nhắn'}).fill('Hỏi về tin cần tìm');
 await page.getByRole('button',{name:'Gửi',exact:true}).click();
 await page.waitForTimeout(2000);
 assert.equal(sentTo,'conversation-b');
 await page.getByText('Đã gửi',{exact:true}).waitFor();
 receipt={...receipt,deliveredAt:'2099-01-01T00:00:00Z'};
 const change=()=>page.evaluate(()=>window.dispatchEvent(new CustomEvent('homeji:conversation-receipt-changed',{detail:{ownerId:'me',conversationId:'conversation-b'}})));
 await change();await page.getByText('Đã nhận',{exact:true}).waitFor();
 receipt={...receipt,readAt:'2099-01-01T00:00:00Z'};
 await change();await page.getByText('Đã xem',{exact:true}).waitFor();
 await page.screenshot({path:'output/verification/be-fe-scan/chat-grouped-desktop.png'});
 await page.setViewportSize({width:390,height:844});
 await page.screenshot({path:'output/verification/be-fe-scan/chat-grouped-mobile.png'});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 assert.deepEqual(errors,[]);
 console.log('PASS grouped inbox, topic selection, send destination, mobile overflow');
}finally{await browser.close()}

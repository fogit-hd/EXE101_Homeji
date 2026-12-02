import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'
const base = process.env.HOMEJI_TEST_BASE_URL || 'http://127.0.0.1:5544'
assert.ok(['localhost','127.0.0.1'].includes(new URL(base).hostname))
const out = 'output/verification/chatbot-remove-size'
await mkdir(out,{recursive:true})
await writeFile(out+'/index.html','<html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="./scene.tsx"></script></html>')
await writeFile(out+'/scene.tsx',`import React,{useState}from'react';import{createRoot}from'react-dom/client';import{ChatbotMediaPreview}from'/src/components/map/ChatbotMediaPreview.tsx';import'/src/index.css';import'/src/components/map/MapChatbot.css';import'/src/components/theme/dark-theme.css';function Scene(){const[files,setFiles]=useState([1,2,3].map(id=>({id:String(id),name:'Ảnh '+id,mimeType:'image/png',preview:'/brand/homeji-logo2.png',data:'',bytes:1})));return <div className="homeji-assistant" style={{position:'static',pointerEvents:'auto',padding:24}}><ChatbotMediaPreview attachments={files} onRemove={id=>setFiles(current=>current.filter(file=>file.id!==id))}/></div>}createRoot(document.getElementById('root')).render(<Scene/>);`)
const browser=await chromium.launch({channel:'msedge'})
try{
 for(const [width,theme] of [[390,'light'],[1280,'dark']]){
  const page=await browser.newPage({viewport:{width,height:350}})
  await page.goto(base+'/'+out+'/index.html');await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme)
  const remove=page.getByRole('button',{name:'Gỡ Ảnh 1',exact:true});await remove.waitFor()
  const box=await remove.boundingBox();assert.equal(box.width,28);assert.equal(box.height,28)
  const hit=await remove.evaluate(element=>{const style=getComputedStyle(element,'::after');return {top:style.top,left:style.left}})
  assert.equal(hit.top,'-8px');assert.equal(hit.left,'-8px')
  await page.screenshot({path:out+'/'+theme+'.png'})
  await page.mouse.click(box.x-4,box.y+14)
  assert.equal(await page.locator('.homeji-assistant__attachment').count(),2,'Expanded transparent target removes exactly one image')
  await page.getByRole('button',{name:'Gỡ Ảnh 2',exact:true}).press('Enter')
  assert.equal(await page.locator('.homeji-assistant__attachment').count(),1)
  await page.close()
 }
 console.log('PASS 28px visible circle, 44px hit target, image removal and keyboard in mobile light/desktop dark')
}finally{await browser.close()}

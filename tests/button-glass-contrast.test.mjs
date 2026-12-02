import assert from 'node:assert/strict'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import {reactDomModule} from './helpers/react-dom-module.mjs'
const {chooseGlassInk,glassContrast,supportsButtonGlass}=await import(reactDomModule('src/components/ui/buttonGlassPaint.ts'))

test('glass never adds a second face to menus, compound controls or inline profile links',()=>{
 const dom=new JSDOM(`<button id="simple">Lưu thay đổi</button>
 <button id="balance"><span>Số dư</span><strong>14.897.329 ₫</strong></button>
 <button id="description"><span>Thông báo</span><small>Đơn hàng mới</small></button>
 <button id="editor"><input value="Tìm phòng"></button>
 <button id="profile" class="chat-profile-link">Nguyễn Văn An</button>
 <button id="chip" class="m-chip">Đang bán</button>
 <div role="dialog"><button id="dialog">Xác nhận</button></div>
 <div class="hj-account__menu"><button id="menu">Cài đặt</button></div>
 <div role="tablist"><button id="tab">Tất cả</button></div>`)
 try {
  assert.equal(supportsButtonGlass(dom.window.document.querySelector('#simple')),true)
  for(const id of ['balance','description','editor','profile','chip','dialog','menu','tab']){
   assert.equal(supportsButtonGlass(dom.window.document.querySelector('#'+id)),false,id)
  }
 } finally {dom.window.close()}
})
test('button ink stays readable across every neutral gray, including the midtone gap',()=>{
 for(let value=0;value<=255;value++){
  const face=Array(3).fill(value/255),ink=chooseGlassInk([.95,.98,1],face)
  assert.ok(glassContrast(ink,face)>=4.6,`Gray ${value} must have readable ink`)
 }
})
test('safe authored semantic ink is preserved and unsafe ink is repaired',()=>{
 const white=[1,1,1],teal=[.03,.3,.34],red=[.6,.08,.17]
 assert.deepEqual(chooseGlassInk(white,teal),white)
 assert.deepEqual(chooseGlassInk(white,red),white)
 assert.ok(glassContrast(chooseGlassInk(white,[1,1,1]),[1,1,1])>10)
 assert.ok(glassContrast(chooseGlassInk([0,0,0],[.03,.03,.03]),[.03,.03,.03])>10)
})

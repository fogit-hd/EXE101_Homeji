import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import vm from 'node:vm'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

test('report progress displays each server period independently, handles loading and request failure', async () => {
  const source = readFileSync(new URL('../src/components/admin/AdminReportProgress.tsx', import.meta.url), 'utf8')
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true } }).outputText
  const totals = { sessions: 5, searches: 7, listingViews: 8, saves: 2, viewingRequests: 1, paidSubscriptions: 9, premiumRevenue: 222750 }
  const progress = { generatedAt: '2026-12-03T08:00:00Z', periodFrom: '2026-10-24T17:00:00Z', reportThrough: '2026-11-27T16:59:59Z', reported: { ...totals, searches: 5, premiumRevenue: 198000 }, current: totals, sinceReport: { ...totals, searches: 2, paidSubscriptions: 0, premiumRevenue: 0 } }
  function render(values) {
    let index = 0
    const module = { exports: {} }
    const fakeReact = { ...React, useState: () => [values[index++], () => {}], useEffect: () => {} }
    vm.runInNewContext(js, { React, exports: module.exports, module, require: id => id === 'react' ? fakeReact : id.includes('errors') ? { getErrorMessage: () => 'Lỗi kết nối' } : {}, Date })
    return renderToStaticMarkup(React.createElement(module.exports.AdminReportProgress))
  }
  const html = render([progress, '', 0, false])
  assert.match(html, /222\.750 đ/)
  assert.match(html, /198\.000 đ/)
  assert.match(html, /Đến 27\/11\/2026/)
  assert.match(html, /Tăng thêm/)
  assert.doesNotMatch(html, /v3\.1|Báo cáo ghi|đối chiếu|demo|kiểm thử/i)
  assert.doesNotMatch(html, /420\.750/)
  assert.match(render([null, '', 0, true]), /Đang tổng hợp/)
  assert.match(render([null, 'Lỗi kết nối', 0, false]), /role="alert"/)
})

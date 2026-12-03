import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import ts from 'typescript'
import vm from 'node:vm'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

test('report progress displays each server period independently, handles loading and request failure', async () => {
  const source = readFileSync(new URL('../src/components/admin/AdminReportProgress.tsx', import.meta.url), 'utf8')
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true } }).outputText
  const totals = { sessions: 5, searches: 7, listingViews: 8, saves: 2, viewingRequests: 1, paidSubscriptions: 9, premiumRevenue: 222750 }
  const progress = { generatedAt: '2026-12-03T08:00:00Z', periodFrom: '2026-10-24T17:00:00Z', reportThrough: '2026-11-27T16:59:59Z', reported: { ...totals, paidSubscriptions: 8, premiumRevenue: 198000 }, current: totals, sinceReport: { ...totals, paidSubscriptions: 0, premiumRevenue: 0 } }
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
  assert.match(html, /Phát sinh sau kỳ/)
  assert.doesNotMatch(html, /420\.750/)
  assert.match(render([null, '', 0, true]), /Đang tổng hợp/)
  assert.match(render([null, 'Lỗi kết nối', 0, false]), /role="alert"/)
  if (process.env.HOMEJI_ADMIN_PREVIEW) {
    const observed = JSON.parse(readFileSync('C:/Homeji-evidence-20261203/admin-v31-check/observed.json', 'utf8'))
    const camel = value => Object.fromEntries(Object.entries(value).map(([key, n]) => [key[0].toLowerCase() + key.slice(1), n]))
    const actual = { ...progress, reported: { sessions: 1193, searches: 581, listingViews: 205, saves: 12, viewingRequests: 2, paidSubscriptions: 8, premiumRevenue: 198000 }, generatedAt: observed.GeneratedAt, current: camel(observed.Current), sinceReport: camel(observed.SinceReport) }
    const css = readFileSync(new URL('../src/components/admin/AdminReportProgress.css', import.meta.url), 'utf8')
    writeFileSync(process.env.HOMEJI_ADMIN_PREVIEW, `<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>:root{--border:#d5d8dc;--surface-elevated:#fff;--surface-muted:#f6f8fa;--text-primary:#242a2e;--text-heading:#363a45;--text-secondary:#69727d;--fs-sm:14px;--fs-lg:20px}body{font:16px Arial;background:#f6f8fa;padding:24px;max-width:1100px;margin:auto}.btn{padding:10px 14px;border:1px solid #d5d8dc;background:white;border-radius:8px}${css}</style>${render([actual, '', 0, false])}</html>`)
  }
})

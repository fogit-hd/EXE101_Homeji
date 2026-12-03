import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')

test('sent chat messages offer no way to delete them', () => {
  const primitives = read('../src/components/map/messages/MessagePrimitives.tsx')
  const timeline = read('../src/components/map/messages/MessagesTimeline.tsx')
  const api = read('../src/api/index.ts')
  assert.ok(!api.includes('deleteConversationAttachment'))
  assert.ok(!primitives.includes('deleteConversationAttachment'))
  assert.ok(!primitives.includes("'Xóa'"))
  assert.ok(!timeline.includes('onDeleted'))
})

test('image messages drop the bubble and the API placeholder body', () => {
  const timeline = read('../src/components/map/messages/MessagesTimeline.tsx')
  const css = read('../src/components/map/MapMessagesPanel.css')
  const placeholder = /^Đã gửi \d+ ảnh$/
  assert.ok(timeline.includes(String(placeholder)))
  assert.ok(placeholder.test('Đã gửi 3 ảnh'))
  assert.ok(!placeholder.test('Đã gửi 3 ảnh phòng tắm'))
  assert.match(timeline, /hasImages \? \(\s*<div className="map-messages__bubble-media">\s*\{attachments\}/)
  assert.ok(css.includes('.map-messages__bubble-media {'))
})

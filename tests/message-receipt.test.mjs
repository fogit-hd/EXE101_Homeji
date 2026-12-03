import assert from 'node:assert/strict'
import test from 'node:test'
import { receiptCovers } from '../src/lib/messageReceipt.ts'

test('receipts require an actual acknowledgment and compare sub-millisecond cursors', () => {
  const message = { id: 'b', sentAt: '2026-12-03T08:00:00.123456Z' }
  assert.equal(receiptCovers(message, { at: null, id: null }), false)
  assert.equal(receiptCovers(message, { at: 'invalid', id: null }), false)
  assert.equal(receiptCovers(message, { at: '2026-12-03T08:00:00.123455Z', id: 'z' }), false)
  assert.equal(receiptCovers(message, { at: message.sentAt, id: 'a' }), false)
  assert.equal(receiptCovers(message, { at: message.sentAt, id: 'b' }), true)
  assert.equal(receiptCovers(message, { at: '2026-12-03T08:00:01Z', id: 'a' }), true)
})

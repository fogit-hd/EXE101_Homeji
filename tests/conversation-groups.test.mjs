import assert from 'node:assert/strict'
import test from 'node:test'
import { groupConversations } from '../src/lib/conversationGroups.ts'

const topic = (id, peer, hour, unreadCount = 0) => ({
  id, otherParticipantId: peer, otherParticipantName: 'Same name',
  updatedAt: `2026-12-03T${hour}:00:00Z`, createdAt: `2026-12-03T${hour}:00:00Z`, unreadCount,
})

test('one row per account preserves topics and sums unread without mutating input', () => {
  const input = [topic('rental', 'peer', '08', 3), topic('wanted', 'peer', '09', 1), topic('other', 'different', '07', 2)]
  const groups = groupConversations(input)
  assert.equal(groups.length, 2)
  assert.equal(groups[0].latest.id, 'wanted')
  assert.equal(groups[0].unreadCount, 4)
  assert.deepEqual(groups[0].topics.map(t => t.id), ['wanted', 'rental'])
  assert.equal(input[0].unreadCount, 3)
})

test('missing account IDs never group unrelated conversations by name', () => {
  assert.equal(groupConversations([topic('one', '', '07'), topic('two', null, '08')]).length, 2)
  assert.deepEqual(groupConversations([]), [])
})

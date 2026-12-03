import type { PostConversation } from '../api/types'
import { sortConversationsByActivity } from './conversationOrder.ts'

export type ConversationGroup = {
  key: string
  latest: PostConversation
  topics: PostConversation[]
  unreadCount: number
}

/** Group by account ID; names are not unique and missing IDs must stay separate. */
export function groupConversations(conversations: readonly PostConversation[]): ConversationGroup[] {
  const groups = new Map<string, ConversationGroup>()
  for (const conversation of sortConversationsByActivity(conversations)) {
    const key = conversation.otherParticipantId ? `peer:${conversation.otherParticipantId}` : `conversation:${conversation.id}`
    const existing = groups.get(key)
    if (existing) {
      existing.topics.push(conversation)
      existing.unreadCount += conversation.unreadCount ?? 0
    } else {
      groups.set(key, { key, latest: conversation, topics: [conversation], unreadCount: conversation.unreadCount ?? 0 })
    }
  }
  for (const group of groups.values()) group.latest = sortConversationsByActivity(group.topics)[0]
  return [...groups.values()]
}

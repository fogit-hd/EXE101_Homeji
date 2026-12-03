import { useQueries } from '@tanstack/react-query'
import { ConversationSubjectType, getMarketplacePost, getRentalPost, getWantedPost, type PostConversation } from '../../../api'
import { ChoicePicker } from '../../ui/ChoicePicker'
import { subjectTag } from './MessageFormatting'

export function ConversationTopics({ active, topics, disabled, onSelect }: {
  active: PostConversation
  topics: PostConversation[]
  disabled: boolean
  onSelect: (id: string) => void
}) {
  const subjects = useQueries({ queries: topics.map(topic => ({
    queryKey: ['conversation-subject-title', topic.subjectType, topic.subjectId],
    queryFn: async () => {
      switch (topic.subjectType) {
        case ConversationSubjectType.RentalPost: return (await getRentalPost(topic.subjectId)).title
        case ConversationSubjectType.MarketplacePost: return (await getMarketplacePost(topic.subjectId)).title
        case ConversationSubjectType.WantedPost: return (await getWantedPost(topic.subjectId)).title
        default: return null
      }
    },
    staleTime: 300_000,
    retry: false,
  })) })
  const label = (topic: PostConversation, index: number) => {
    const kind = subjectTag[topic.subjectType]?.label ?? 'Trò chuyện'
    const title = subjects[index].data
    const fallback = subjects[index].isPending ? 'Đang tải tin đăng…' : 'Tin không còn khả dụng'
    const detail = title || (topic.subjectType === ConversationSubjectType.RoommateInvitation ? 'Lời mời ở ghép' : fallback)
    return `${kind} · ${detail}${title ? '' : ` · #${topic.subjectId.slice(0, 8)}`}${topic.unreadCount > 0 ? ` (${topic.unreadCount} chưa đọc)` : ''}`
  }
  const otherUnread = topics.reduce((sum, topic) => topic.id === active.id ? sum : sum + Math.max(0, topic.unreadCount ?? 0), 0)
  return (
    <div className="map-messages__topics">
      <label>
        <span className="map-messages__topics-head">
          Đang trao đổi về
          {otherUnread > 0 ? (
            <span className="map-messages__unread-badge map-messages__topic-badge" role="status" aria-label={`${otherUnread} tin chưa đọc ở chủ đề khác`}>
              {otherUnread > 99 ? '99+' : otherUnread} tin mới
            </span>
          ) : null}
        </span>
        <ChoicePicker aria-label="Chủ đề đang trao đổi" value={active.id} disabled={disabled} onChange={event => onSelect(event.target.value)}>
          {topics.map((topic, index) => <option key={topic.id} value={topic.id}>{label(topic, index)}</option>)}
        </ChoicePicker>
      </label>
      {topics.length > 1 ? <small>Chọn tin đăng để xem và trả lời đúng chủ đề.</small> : null}
    </div>
  )
}

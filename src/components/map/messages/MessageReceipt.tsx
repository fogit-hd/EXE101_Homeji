import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getConversationReceipt, type PostMessage } from '../../../api'
import { getStoredSession } from '../../../api/client'
import { CONVERSATION_RECEIPT_CHANGED, hasNotificationConnection } from '../../../lib/conversationRealtime'
import { receiptCovers } from '../../../lib/messageReceipt'

export function MessageReceipt({ message, ownerId }: { message: PostMessage; ownerId: string }) {
  const client = useQueryClient()
  const key = ['conversation-receipt', ownerId, message.conversationId]
  const receipt = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => getConversationReceipt(message.conversationId, signal),
    staleTime: 30_000,
    retry: false,
    refetchInterval: () => hasNotificationConnection(ownerId) ? false : 30_000,
  })
  useEffect(() => {
    const update = (event: Event) => {
      const detail = (event as CustomEvent<{ ownerId: string; conversationId: string }>).detail
      if (detail?.ownerId === ownerId && detail.conversationId === message.conversationId && getStoredSession()?.userId === ownerId)
        void client.invalidateQueries({ queryKey: ['conversation-receipt', ownerId, message.conversationId] })
    }
    window.addEventListener(CONVERSATION_RECEIPT_CHANGED, update)
    return () => window.removeEventListener(CONVERSATION_RECEIPT_CHANGED, update)
  }, [client, ownerId, message.conversationId])
  const state = receipt.data
  const seen = state && receiptCovers(message, { at: state.readAt, id: state.readMessageId })
  const delivered = state && receiptCovers(message, { at: state.deliveredAt, id: state.deliveredMessageId })
  return <span className="map-messages__receipt" role="status">{seen ? 'Đã xem' : delivered ? 'Đã nhận' : 'Đã gửi'}</span>
}

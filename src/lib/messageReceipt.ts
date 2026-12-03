import type { PostMessage } from '../api/types'

type Cursor = { at: string | null; id: string | null }
export function receiptCovers(message: Pick<PostMessage, 'id' | 'sentAt'>, cursor: Cursor): boolean {
  if (!cursor.at) return false
  const sent = Date.parse(message.sentAt), cutoff = Date.parse(cursor.at)
  if (!Number.isFinite(sent) || !Number.isFinite(cutoff)) return false
  if (sent !== cutoff) return sent < cutoff
  const fraction = (iso: string) => (iso.match(/\.(\d+)/)?.[1] ?? '').padEnd(7, '0')
  const precision = fraction(message.sentAt).localeCompare(fraction(cursor.at))
  return precision < 0 || (precision === 0 && (!cursor.id || message.id.toLowerCase() <= cursor.id.toLowerCase()))
}

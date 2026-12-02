import { useEffect, useState } from 'react'

export const STREET_SEARCH_EXAMPLES = [
  'Tìm phòng gần Lê Văn Việt',
  'Tìm phòng gần Nguyễn Văn Tăng',
  'Căn hộ gần Đỗ Xuân Hợp',
  'Tìm trọ gần Võ Văn Ngân',
  'Phòng thuê gần Nguyễn Duy Trinh',
  'Tìm phòng gần Man Thiện',
  'Căn hộ gần Lã Xuân Oai',
] as const

/**
 * Typewriter hints for the search field. Only the placeholder changes: the user's query and the
 * accessible label stay put. Changing text is not spatial motion, so it keeps running under
 * reduced-motion preferences; it pauses while the tab is hidden.
 */
export function useStreetSearchPlaceholder(enabled: boolean, fallback: string) {
  const [text, setText] = useState('')
  useEffect(() => {
    if (!enabled) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let phraseIndex = 0, characterIndex = 0, deleting = false
    let disposed = false
    const tick = () => {
      if (disposed || document.hidden) return
      const phrase = STREET_SEARCH_EXAMPLES[phraseIndex]
      characterIndex += deleting ? -1 : 1
      setText(phrase.slice(0, characterIndex))
      if (characterIndex === phrase.length) deleting = true
      else if (characterIndex === 0) { deleting = false; phraseIndex = (phraseIndex + 1) % STREET_SEARCH_EXAMPLES.length }
      timer = setTimeout(tick, characterIndex === phrase.length ? 1700 : characterIndex === 0 ? 300 : deleting ? 28 : 65)
    }
    const restart = () => {
      clearTimeout(timer)
      phraseIndex = 0; characterIndex = 0; deleting = false
      setText('')
      if (!document.hidden) timer = setTimeout(tick, 350)
    }
    restart()
    document.addEventListener('visibilitychange', restart)
    return () => { disposed = true; clearTimeout(timer); document.removeEventListener('visibilitychange', restart) }
  }, [enabled])
  return enabled ? text || fallback : fallback
}

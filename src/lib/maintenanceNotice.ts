// Presentation rules for the public maintenance notice. Times are always shown
// in Vietnam time so every visitor reads the same schedule.
const timeZone = 'Asia/Ho_Chi_Minh'
const minute = 60_000

export type MaintenancePhase = 'unscheduled' | 'upcoming' | 'active'

export type MaintenanceSchedule = {
  phase: MaintenancePhase
  /** One line that names the time and full date, e.g. "03:00 – 04:00, Thứ Sáu 04/12/2026". */
  window: string | null
  duration: string | null
  /** Relative status, e.g. "Bắt đầu sau 2 giờ 5 phút" or "Còn khoảng 20 phút". */
  countdown: string | null
}

const parse = (value: string | null | undefined) => {
  if (!value) return null
  const time = Date.parse(value)
  return Number.isFinite(time) ? time : null
}

const parts = (time: number) => {
  const values = Object.fromEntries(new Intl.DateTimeFormat('vi-VN', {
    timeZone, weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(time)).map(part => [part.type, part.value]))
  const weekday = values.weekday ? values.weekday.charAt(0).toUpperCase() + values.weekday.slice(1) : ''
  return { clock: `${values.hour}:${values.minute}`, date: `${values.day}/${values.month}/${values.year}`, weekday }
}

export function formatSpan(ms: number) {
  const total = Math.max(1, Math.ceil(ms / minute))
  const days = Math.floor(total / 1440)
  const hours = Math.floor((total % 1440) / 60)
  const minutes = total % 60
  return [days && `${days} ngày`, hours && `${hours} giờ`, minutes && `${minutes} phút`].filter(Boolean).join(' ')
}

export function describeMaintenanceSchedule(startAt: string | null, endAt: string | null, now: number): MaintenanceSchedule {
  const start = parse(startAt)
  const end = parse(endAt)
  if (start === null) return { phase: 'unscheduled', window: null, duration: null, countdown: null }
  const from = parts(start)
  const validEnd = end !== null && end > start ? end : null
  const to = validEnd === null ? null : parts(validEnd)
  const window = to === null
    ? `Từ ${from.clock}, ${from.weekday} ${from.date}`
    : to.date === from.date
      ? `${from.clock} – ${to.clock}, ${from.weekday} ${from.date}`
      : `${from.clock} ${from.weekday} ${from.date} – ${to.clock} ${to.weekday} ${to.date}`
  const duration = validEnd === null ? null : `Khoảng ${formatSpan(validEnd - start)}`
  if (now < start) return { phase: 'upcoming', window, duration, countdown: `Bắt đầu sau ${formatSpan(start - now)}` }
  const countdown = validEnd === null ? null : now < validEnd ? `Dự kiến xong sau ${formatSpan(validEnd - now)}` : 'Đang hoàn tất, sắp hoạt động lại'
  return { phase: 'active', window, duration, countdown }
}

const bullet = /^\s*(?:[-–•*]|\d+[.)])\s+/

/** Splits an admin message into intro paragraphs and the bulleted work list. */
export function splitMaintenanceMessage(message: string) {
  const intro: string[] = []
  const items: string[] = []
  for (const line of message.split(/\r?\n/).map(row => row.trim()).filter(Boolean)) {
    if (/^[-–•*]$/.test(line)) continue
    if (bullet.test(line)) items.push(line.replace(bullet, '').trim())
    else intro.push(line)
  }
  return { intro, items: items.filter(Boolean) }
}

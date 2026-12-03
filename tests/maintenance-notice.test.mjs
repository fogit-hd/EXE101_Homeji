import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import ts from 'typescript'

const source = await readFile(new URL('../src/lib/maintenanceNotice.ts', import.meta.url), 'utf8')
const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText
const { describeMaintenanceSchedule, splitMaintenanceMessage } = await import(`data:text/javascript;base64,${Buffer.from(javascript).toString('base64')}`)

const start = '2026-12-03T20:00:00Z' // 03:00 04/12 in Vietnam
const end = '2026-12-03T21:00:00Z'

test('upcoming window names full Vietnam date, duration and countdown', () => {
  const now = Date.parse('2026-12-03T17:45:00Z')
  const schedule = describeMaintenanceSchedule(start, end, now)
  assert.equal(schedule.phase, 'upcoming')
  assert.match(schedule.window, /^03:00 – 04:00, Thứ \S+ 04\/12\/2026$/)
  assert.equal(schedule.duration, 'Khoảng 1 giờ')
  assert.equal(schedule.countdown, 'Bắt đầu sau 2 giờ 15 phút')
})

test('active, overrunning, cross-day and unscheduled notices', () => {
  assert.equal(describeMaintenanceSchedule(start, end, Date.parse('2026-12-03T20:40:00Z')).countdown, 'Dự kiến xong sau 20 phút')
  assert.equal(describeMaintenanceSchedule(start, end, Date.parse('2026-12-03T21:05:00Z')).countdown, 'Đang hoàn tất, sắp hoạt động lại')
  assert.match(describeMaintenanceSchedule('2026-12-03T16:30:00Z', '2026-12-03T17:30:00Z', 0).window, /^23:30 .*03\/12\/2026 – 00:30 .*04\/12\/2026$/)
  assert.match(describeMaintenanceSchedule(start, null, 0).window, /^Từ 03:00, /)
  assert.equal(describeMaintenanceSchedule(start, start, 0).duration, null)
  assert.equal(describeMaintenanceSchedule(null, end, 0).phase, 'unscheduled')
  assert.equal(describeMaintenanceSchedule('not a date', end, 0).phase, 'unscheduled')
})

test('message lines become intro text and a work list', () => {
  assert.deepEqual(splitMaintenanceMessage('Homeji nâng cấp.\n- Sửa lỗi\r\n• Tăng tốc\n2) Giao diện\n\n-   '), { intro: ['Homeji nâng cấp.'], items: ['Sửa lỗi', 'Tăng tốc', 'Giao diện'] })
})

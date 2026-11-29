import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const src = readFileSync(new URL('../src/pages/CreateRentalPostPage.tsx', import.meta.url), 'utf8')

test('every role sees all three post type cards; unavailable ones are locked with a reason', () => {
  assert.match(src, /const visibleTypes = \[RentalPostType\.VacantRoom, RentalPostType\.RoommateShare, RentalPostType\.RoomTransfer\]/)
  assert.match(src, /disabled=\{loading \|\| !availableTypes\.includes\(t\)\}/)
  // Renters see «Phòng trống» locked with an explanation, as landlords see «Nhượng phòng».
  assert.match(src, /Dành cho tài khoản chủ nhà đăng phòng cho thuê\./)
  assert.match(src, /Dành cho tài khoản người thuê đang muốn nhượng lại phòng\./)
})

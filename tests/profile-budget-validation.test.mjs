import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const src = readFileSync(new URL('../src/pages/ProfilePage.tsx', import.meta.url), 'utf8')

test('GHI-07: a budget of 0 shows the app message, not the browser "≥ 0,01" bubble', () => {
  const input = src.match(/<input\s+id="profile-budget"[\s\S]*?\/>/)?.[0]
  assert.ok(input, 'budget input exists')
  // A min attribute makes the browser block the submit first, so the app message never shows.
  assert.doesNotMatch(input, /\bmin=/)
  assert.match(src, /budget <= 0\)\) \{\s*showToast\('Ngân sách tối đa phải là số lớn hơn 0\.', 'error'\)/)
})

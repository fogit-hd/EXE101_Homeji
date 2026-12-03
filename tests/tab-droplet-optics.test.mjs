import assert from 'node:assert/strict'
import test from 'node:test'
import { dropLanding, dropProfile, puddleSection, waterIndex } from '../src/components/ui/tabDropletLens.ts'

const rest = { contactAngle: 105, edge: .5 }, lifted = { contactAngle: 125, edge: .62 }
const at = (profile, u, channel = 1) => profile[Math.round(u * 255) * 4 + channel]

test('water index follows measured dispersion: violet above red, about 1.333 at the sodium D line', () => {
  assert.ok(Math.abs(waterIndex(589) - 1.33336) < 1e-5)
  assert.ok(waterIndex(404) > waterIndex(540) && waterIndex(540) > waterIndex(633))
})

test('the gravity-flattened crown leaves labels in proportion: no stretch, no slope', () => {
  for (const shape of [rest, lifted]) {
    const section = puddleSection(shape)
    for (const r of [0, .1, .25, section.flatTo]) assert.equal(dropLanding(r, section, 1.333), r)
    assert.equal(at(dropProfile(shape), .2, 3), 0)
  }
})

test('the meniscus edge bends inward and stretches labels toward the rim', () => {
  const profile = dropProfile(rest)
  assert.ok(at(profile, .98) < .9, `rim lands at ${at(profile, .98)}`)
  // Landing grows slower than radius across the edge: the rim magnifies what lies inside it.
  assert.ok(at(profile, .95) - at(profile, .75) < .2 * .9)
  assert.ok(at(profile, .98, 3) > .9, 'the rim is steep')
})

test('blue bends more than red, by only a few percent (water, not glass)', () => {
  const section = puddleSection(rest)
  const shift = ior => .9 - dropLanding(.9, section, ior)
  const red = shift(waterIndex(620)), blue = shift(waterIndex(460))
  assert.ok(blue > red && blue / red < 1.08, JSON.stringify({ red, blue }))
})

test('pressing raises the contact angle, so the edge bends further', () => {
  const [calm, pressed] = [rest, lifted].map(shape => dropProfile(shape))
  for (const u of [.6, .8, .95]) assert.ok(at(pressed, u) < at(calm, u), `${u}`)
})

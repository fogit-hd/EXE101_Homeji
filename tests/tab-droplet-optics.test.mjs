import assert from 'node:assert/strict'
import test from 'node:test'
import { dropLanding, dropProfile, dropSphereRadius, waterIndex } from '../src/components/ui/tabDropletLens.ts'

const rad = degrees => degrees * Math.PI / 180

test('water index follows measured dispersion: violet above red, about 1.333 at the sodium D line', () => {
  assert.ok(Math.abs(waterIndex(589) - 1.33336) < 1e-5)
  assert.ok(waterIndex(404) > waterIndex(540) && waterIndex(540) > waterIndex(633))
})

test('a drop magnifies: rays near the centre land closer to the centre than they enter', () => {
  for (const angle of [60, 90, 105, 125]) {
    const sphere = dropSphereRadius(1, rad(angle))
    const landing = dropLanding(.3, sphere, rad(angle), 1.333)
    assert.ok(landing > 0 && landing < .3, `${angle}°: ${landing}`)
  }
})

test('blue bends more than red, by only a few percent (water, not glass)', () => {
  const sphere = dropSphereRadius(1, rad(105))
  const shift = ior => .5 - dropLanding(.5, sphere, rad(105), ior)
  const red = shift(waterIndex(620)), blue = shift(waterIndex(460))
  assert.ok(blue > red && blue / red < 1.08, JSON.stringify({ red, blue }))
})

test('a bulging drop magnifies more and folds its overhang rim back inward', () => {
  const [rest, lifted] = [105, 125].map(contactAngle => dropProfile({ contactAngle }))
  const at = (profile, u) => profile[Math.round(u * 255) * 4 + 1]
  assert.ok(at(lifted, .4) < at(rest, .4), 'a higher contact angle bends further')
  // Under the overhang the view ray refracts out of the drop's underside: the rim shows
  // labels from well inside it, the stretched, bent band of a real bead.
  assert.ok(at(rest, .98) < .9, `rim lands at ${at(rest, .98)}`)
})

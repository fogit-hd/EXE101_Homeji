/** Optics of a water drop resting on the tab labels. Pure functions: the WebGL renderer
 * samples the radial profile they produce. */

/** Contact angle in degrees: higher means a taller, more bulging drop. Water beads on a
 * hydrophobic surface at 100–150°. */
export type DropletShape = {
  /** Degrees, measured inside the water. */
  contactAngle: number
  /** Meniscus radius as a fraction of the outline radius; the rest of the crown is flat. */
  edge: number
}

/** Refractive index of liquid water at 20 °C (IAPWS / CRC tables), interpolated in wavelength. */
const WATER = [[404, 1.34315], [486, 1.3371], [589, 1.33336], [633, 1.33211], [656, 1.3311]] as const
export function waterIndex(nm: number) {
  for (let i = 1; i < WATER.length; i++) {
    const [l0, n0] = WATER[i - 1], [l1, n1] = WATER[i]
    if (nm <= l1) return n0 + (n1 - n0) * Math.max(0, (nm - l0) / (l1 - l0))
  }
  return WATER[WATER.length - 1][1]
}

/** Wavelengths standing for the red, green and blue output channels. */
export const CHANNEL_WAVELENGTHS = [620, 540, 460] as const

/** Cross-section of the tab drop's rim. A drop as long as a tab is far wider than water's
 * capillary length (about 2.7 mm), so gravity flattens it into a puddle: a flat crown, and a
 * meniscus edge only about one capillary length wide. That edge is an arc of radius `edge`
 * (a fraction of the outline radius) meeting the surface at the contact angle; past 90° it
 * overhangs, and the outline seen from above is the arc's widest point. */
export function puddleSection(shape: DropletShape) {
  const angle = shape.contactAngle * Math.PI / 180, edge = shape.edge
  return {
    edge,
    /** Where the flat crown ends and the edge arc (centred here) begins. */
    flatTo: angle >= Math.PI / 2 ? 1 - edge : 1 - edge * Math.sin(angle),
    centre: -edge * Math.cos(angle),
  }
}
export type PuddleSection = ReturnType<typeof puddleSection>

/** Radial slope of the surface above radius `r`: the outward normal's horizontal component. */
export const surfaceSlope = (r: number, { edge, flatTo }: PuddleSection) => r <= flatTo ? 0 : Math.min(1, (r - flatTo) / edge)

/** Ray trace in the drop's radial cross-section (the capsule is a circle swept along its axis,
 * and each cap is rotationally symmetric, so every view ray stays in one radial plane).
 * Returns the radial position where the ray looking straight down at radius `r` meets the
 * printed surface. Under the flat crown the ray passes straight through, so labels keep their
 * proportions; on the edge it refracts into the water, then reaches the floor directly or,
 * under an overhang, refracts out through the drop's underside (or reflects totally) first. */
export function dropLanding(r: number, section: PuddleSection, ior: number) {
  const { edge, flatTo, centre } = section
  if (r <= flatTo) return r
  const dx = r - flatTo
  const top = centre + Math.sqrt(Math.max(0, edge * edge - dx * dx))
  const nx = dx / edge, nz = (top - centre) / edge
  const eta = 1 / ior
  const k = eta * nz - Math.sqrt(Math.max(0, 1 - eta * eta * (1 - nz * nz)))
  let tx = k * nx, tz = -eta + k * nz
  const toFloor = top / -tz
  const toEdge = -2 * (dx * tx + (top - centre) * tz)
  const qx = r + toEdge * tx
  // The second crossing only exists where the arc is real water surface, outside the crown.
  if (!(toEdge > 1e-6 && toEdge < toFloor && qx >= flatTo)) return r + toFloor * tx
  const qz = top + toEdge * tz
  const mx = (qx - flatTo) / edge, mz = (qz - centre) / edge
  const cosine = mx * tx + mz * tz, inside = 1 - ior * ior * (1 - cosine * cosine)
  if (inside < 0) { tx -= 2 * cosine * mx; tz -= 2 * cosine * mz } // total internal reflection
  else { const c = ior * cosine - Math.sqrt(inside); tx = ior * tx - c * mx; tz = ior * tz - c * mz }
  return tz < -1e-4 ? qx + qz / -tz * tx : qx
}

/** Landing radius per channel (RGB), as a fraction of the outline radius, and the surface slope
 * (A), sampled at `size` evenly spaced radii from the centre (0) to the rim (1). */
export function dropProfile(shape: DropletShape, size = 256) {
  const section = puddleSection(shape)
  const iors = CHANNEL_WAVELENGTHS.map(waterIndex)
  const data = new Float32Array(size * 4)
  for (let i = 0; i < size; i++) {
    const r = Math.min(i / (size - 1), .9999)
    iors.forEach((ior, c) => { data[i * 4 + c] = dropLanding(r, section, ior) })
    data[i * 4 + 3] = surfaceSlope(r, section)
  }
  return data
}

/** Optics of a water drop resting on the tab labels. Pure functions: the WebGL renderer
 * samples the radial profile they produce. */

/** Contact angle in degrees: higher means a taller, more bulging drop. Water beads on a
 * hydrophobic surface at 100–150°. */
export type DropletShape = { contactAngle: number }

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

/** Radius of the sphere the drop is cut from, given the drop's outline radius seen from above.
 * Up to 90° the outline is the contact circle; past 90° the drop overhangs and the outline is
 * the sphere's equator. */
export const dropSphereRadius = (outline: number, contactAngleRad: number) =>
  contactAngleRad < Math.PI / 2 ? outline / Math.sin(contactAngleRad) : outline

/** Ray trace in the drop's radial cross-section (the capsule is a circle swept along its axis,
 * and each cap is rotationally symmetric, so every view ray stays in one radial plane).
 * Returns the radial position where the ray looking straight down at radius `r` meets the
 * printed surface: refraction into the water at the top, then either the floor directly or,
 * under an overhang, a second refraction out through the drop's underside (or total internal
 * reflection) before reaching the floor. */
export function dropLanding(r: number, sphere: number, contactAngleRad: number, ior: number) {
  const centre = -sphere * Math.cos(contactAngleRad) // sphere centre height above the floor
  const top = centre + Math.sqrt(Math.max(0, sphere * sphere - r * r))
  const nx = r / sphere, nz = (top - centre) / sphere
  const eta = 1 / ior
  const k = eta * nz - Math.sqrt(Math.max(0, 1 - eta * eta * (1 - nz * nz)))
  let tx = k * nx, tz = -eta + k * nz
  const toFloor = top / -tz
  const toSphere = -2 * (r * tx + (top - centre) * tz)
  if (!(toSphere > 1e-6 && toSphere < toFloor)) return r + toFloor * tx
  const qx = r + toSphere * tx, qz = top + toSphere * tz
  const mx = qx / sphere, mz = (qz - centre) / sphere
  const cosine = mx * tx + mz * tz, inside = 1 - ior * ior * (1 - cosine * cosine)
  if (inside < 0) { tx -= 2 * cosine * mx; tz -= 2 * cosine * mz } // total internal reflection
  else { const c = ior * cosine - Math.sqrt(inside); tx = ior * tx - c * mx; tz = ior * tz - c * mz }
  return tz < -1e-4 ? qx + qz / -tz * tx : qx
}

/** Landing radius per channel, as a fraction of the outline radius, sampled at `size` evenly
 * spaced radii from the centre (0) to the rim (1). Interleaved RGBA for a float texture. */
export function dropProfile(shape: DropletShape, size = 256) {
  const angle = shape.contactAngle * Math.PI / 180, sphere = dropSphereRadius(1, angle)
  const iors = CHANNEL_WAVELENGTHS.map(waterIndex)
  const data = new Float32Array(size * 4)
  for (let i = 0; i < size; i++) {
    const r = Math.min(i / (size - 1), .9999)
    iors.forEach((ior, c) => { data[i * 4 + c] = dropLanding(r, sphere, angle, ior) })
    data[i * 4 + 3] = 1
  }
  return data
}

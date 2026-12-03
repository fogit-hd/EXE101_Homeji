const svg = 'http://www.w3.org/2000/svg'

/** A sessile water drop shaped like the tab capsule: a spherical-cap cross-section swept
 * along the capsule's axis. Its only free parameter is the contact angle with the surface. */
export type DropletShape = {
  /** Contact angle in degrees: higher means a taller, more bulging drop. */
  contactAngle: number
}

/** Refractive index of liquid water at 20 °C (IAPWS / CRC tables): 404 nm 1.3432,
 * 589 nm 1.3334, 633 nm 1.3321. Interpolated in wavelength for the samples below. */
const WATER = [[404, 1.34315], [486, 1.3371], [589, 1.33336], [633, 1.33211], [656, 1.3311]] as const
export function waterIndex(nm: number) {
  for (let i = 1; i < WATER.length; i++) {
    const [l0, n0] = WATER[i - 1], [l1, n1] = WATER[i]
    if (nm <= l1) return n0 + (n1 - n0) * Math.max(0, (nm - l0) / (l1 - l0))
  }
  return WATER[WATER.length - 1][1]
}

/** Red, green and blue primaries: water's real dispersion is ~3% of the bend, so three
 * wavelengths already land within a fraction of a pixel of each other. */
const SAMPLES = [
  { nm: 620, matrix: '1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0' },
  { nm: 540, matrix: '0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0' },
  { nm: 460, matrix: '0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0' },
] as const

type Field = { href: string; scale: number }

/** Where the eye, looking straight down, sees the surface through the drop. For each point:
 * the cap's normal, Snell refraction of the view ray into water of index `ior`, and the
 * travel through the drop's local thickness down to the printed surface. */
export function dropletField(width: number, height: number, shape: DropletShape, ior: number, density = 2): Field | null {
  const w = Math.max(1, Math.round(width * density)), h = Math.max(1, Math.round(height * density))
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const a = height / 2, half = Math.max(0, width / 2 - a)
  const angle = shape.contactAngle * Math.PI / 180
  const sphere = a / Math.sin(angle), base = sphere * Math.cos(angle), eta = 1 / ior
  const offsets = new Float32Array(w * h * 2)
  let peak = 0
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const px = (i + .5) / density - width / 2, py = (j + .5) / density - height / 2
    // Distance from the capsule's axis segment: the drop is a cap of a sphere around it.
    const qx = px - Math.max(-half, Math.min(half, px)), qy = py, r = Math.hypot(qx, qy)
    if (r >= a) continue
    const s = Math.sqrt(sphere * sphere - r * r), thickness = s - base
    // Unit outward normal of the sphere at this point; view ray is (0, 0, -1).
    const nx = qx / sphere, ny = qy / sphere, nz = s / sphere
    const cosT = Math.sqrt(Math.max(0, 1 - eta * eta * (1 - nz * nz)))
    const k = eta * nz - cosT // refract(): t = eta·v + k·n, with v = (0, 0, -1)
    const tx = k * nx, ty = k * ny, tz = -eta + k * nz
    const ox = tx / -tz * thickness, oy = ty / -tz * thickness
    const index = (j * w + i) * 2
    offsets[index] = ox; offsets[index + 1] = oy
    peak = Math.max(peak, Math.abs(ox), Math.abs(oy))
  }
  const scale = Math.max(1, peak * 2.04)
  const image = ctx.createImageData(w, h)
  for (let n = 0; n < w * h; n++) {
    image.data[n * 4] = Math.round((.5 + offsets[n * 2] / scale) * 255)
    image.data[n * 4 + 1] = Math.round((.5 + offsets[n * 2 + 1] / scale) * 255)
    image.data[n * 4 + 2] = 128; image.data[n * 4 + 3] = 255
  }
  ctx.putImageData(image, 0, 0)
  return { href: canvas.toDataURL('image/png'), scale }
}

/** SVG filters keyed by lens size and shape name; the backdrop is sampled once per wavelength. */
export function createDropletLensFilters(defs: SVGDefsElement, prefix: string) {
  const filters = new Map<string, SVGFilterElement>()
  const set = (node: Element, attributes: Record<string, string | number>) =>
    Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, String(value)))
  const acquire = (width: number, height: number, name: string, shape: DropletShape) => {
    const id = `${prefix}droplet-${name}-${width}x${height}`
    if (filters.has(id)) return id
    const filter = document.createElementNS(svg, 'filter')
    set(filter, { id, x: 0, y: 0, width: 1, height: 1, filterUnits: 'objectBoundingBox', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' })
    for (const [index, { nm, matrix }] of SAMPLES.entries()) {
      const field = dropletField(width, height, shape, waterIndex(nm))
      if (!field) return null
      const map = document.createElementNS(svg, 'feImage')
      set(map, { href: field.href, x: 0, y: 0, width, height, preserveAspectRatio: 'none', result: `field-${index}` })
      const warp = document.createElementNS(svg, 'feDisplacementMap')
      set(warp, { in: 'SourceGraphic', in2: `field-${index}`, scale: field.scale, xChannelSelector: 'R', yChannelSelector: 'G', result: `warp-${index}` })
      const tone = document.createElementNS(svg, 'feColorMatrix')
      set(tone, { in: `warp-${index}`, type: 'matrix', values: matrix, result: `wave-${index}` })
      filter.append(map, warp, tone)
    }
    // Disjoint channels; the arithmetic sum recombines them.
    for (const [first, second, result] of [['wave-0', 'wave-1', 'sum-1'], ['sum-1', 'wave-2', 'sum-2']]) {
      const sum = document.createElementNS(svg, 'feComposite')
      set(sum, { in: first, in2: second, operator: 'arithmetic', k1: 0, k2: 1, k3: 1, k4: 0, result })
      filter.append(sum)
    }
    defs.append(filter); filters.set(id, filter)
    return id
  }
  const release = (id: string) => { filters.get(id)?.remove(); filters.delete(id) }
  return { acquire, release, clear: () => { filters.forEach(node => node.remove()); filters.clear() } }
}

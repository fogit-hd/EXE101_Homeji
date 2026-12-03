const svg = 'http://www.w3.org/2000/svg'

export type DropletOptics = {
  /** Magnification of the crown, as a convex water droplet does (1 = none). */
  zoom: number
  /** Inward bend at the bevel, as a fraction of the cap radius. */
  rim: number
  /** Channel spread: red bends more than green, blue less. Mostly a small shift toward the
   * bevel; the crown's magnification only carries a fraction of it. */
  dispersion: number
}

type Field = { href: string; scale: number }

const CROWN_DISPERSION = .15
const FRINGE = .12

/** Displacement field of a capsule-shaped convex lens for one colour channel, encoded for
 * feDisplacementMap. Every sample is pulled toward the centre: the crown magnifies and the
 * bevel compresses what lies beneath, so the lens never samples outside its own footprint. */
export function dropletField(width: number, height: number, optics: DropletOptics, channel: -1 | 0 | 1, density = 2): Field | null {
  const w = Math.max(1, Math.round(width * density)), h = Math.max(1, Math.round(height * density))
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const radius = height / 2, half = Math.max(0, width / 2 - radius)
  const spread = channel * optics.dispersion
  const shrink = (1 - 1 / optics.zoom) * (1 + spread * CROWN_DISPERSION)
  const rim = radius * optics.rim
  // The channel split near the edge is a small fixed shift, not a multiple of the bend:
  // the rim compresses ~3:1, so scaling the split with it tore glyphs into colour strips.
  const fringe = radius * FRINGE * spread
  const offsets = new Float32Array(w * h * 2)
  let peak = 0
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const px = (i + .5) / density - width / 2, py = (j + .5) / density - height / 2
    const qx = px - Math.max(-half, Math.min(half, px)), length = Math.hypot(qx, py)
    const d = length / radius
    if (d >= 1) continue
    // As in Apple's clear-glass reference, compression grows gradually over the outer
    // third and is steepest only at the very edge: one continuous curve, no stepped band.
    const t = Math.max(0, Math.min(1, (d - .65) / .35))
    const bend = rim * t * t * t + fringe * t * t
    const nx = length > 1e-3 ? qx / length : 0, ny = length > 1e-3 ? py / length : 0
    const ox = -px * shrink - nx * bend, oy = -py * shrink - ny * bend
    const k = (j * w + i) * 2
    offsets[k] = ox; offsets[k + 1] = oy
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

const channels = [
  ['red', 1, '1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0'],
  ['green', 0, '0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0'],
  ['blue', -1, '0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0'],
] as const

/** SVG filters keyed by lens size and optics name; the backdrop is sampled once per channel. */
export function createDropletLensFilters(defs: SVGDefsElement, prefix: string) {
  const filters = new Map<string, SVGFilterElement>()
  const set = (node: Element, attributes: Record<string, string | number>) =>
    Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, String(value)))
  const acquire = (width: number, height: number, name: string, optics: DropletOptics) => {
    const id = `${prefix}droplet-${name}-${width}x${height}`
    if (filters.has(id)) return id
    const filter = document.createElementNS(svg, 'filter')
    set(filter, { id, x: 0, y: 0, width: 1, height: 1, filterUnits: 'objectBoundingBox', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' })
    for (const [channel, sign, matrix] of channels) {
      const field = dropletField(width, height, optics, sign)
      if (!field) return null
      const map = document.createElementNS(svg, 'feImage')
      set(map, { href: field.href, x: 0, y: 0, width, height, preserveAspectRatio: 'none', result: `field-${channel}` })
      const warp = document.createElementNS(svg, 'feDisplacementMap')
      set(warp, { in: 'SourceGraphic', in2: `field-${channel}`, scale: field.scale, xChannelSelector: 'R', yChannelSelector: 'G', result: `warp-${channel}` })
      const mask = document.createElementNS(svg, 'feColorMatrix')
      set(mask, { in: `warp-${channel}`, type: 'matrix', values: matrix, result: channel })
      filter.append(map, warp, mask)
    }
    // Channels are disjoint, so a plain sum recombines them.
    for (const [first, second, result] of [['red', 'green', 'red-green'], ['red-green', 'blue', 'dispersed']]) {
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

const svg = 'http://www.w3.org/2000/svg'

export type DropletOptics = {
  /** Magnification of the crown, as a convex water droplet does (1 = none). */
  zoom: number
  /** Inward bend at the bevel, as a fraction of the cap radius. */
  rim: number
  /** Spread of the bend across wavelengths: red bends more, violet less. Full strength at
   * the bevel; the crown's magnification carries only a quarter of it. */
  dispersion: number
}

type Field = { href: string; scale: number }

const CROWN_DISPERSION = .25
/** Wavelength samples. Three (R, G, B) show as three separate copies of each glyph at the
 * rim; seven blended samples read as one continuous, soft spectral smear. */
const SPECTRUM = 7

/** Displacement field of a capsule-shaped convex lens at one wavelength (`wave` from -1 =
 * violet to 1 = red), encoded for feDisplacementMap. Every sample is pulled toward the
 * centre: the crown magnifies and the bevel compresses what lies beneath, so the lens never
 * samples outside its own footprint. */
export function dropletField(width: number, height: number, optics: DropletOptics, wave: number, density = 2): Field | null {
  const w = Math.max(1, Math.round(width * density)), h = Math.max(1, Math.round(height * density))
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const radius = height / 2, half = Math.max(0, width / 2 - radius)
  const spread = wave * optics.dispersion
  const shrink = (1 - 1 / optics.zoom) * (1 + spread * CROWN_DISPERSION)
  const rim = radius * optics.rim * (1 + spread)
  const offsets = new Float32Array(w * h * 2)
  let peak = 0
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const px = (i + .5) / density - width / 2, py = (j + .5) / density - height / 2
    const qx = px - Math.max(-half, Math.min(half, px)), length = Math.hypot(qx, py)
    const d = length / radius
    if (d >= 1) continue
    // Compression grows gradually over the outer third: one continuous curve, no stepped band.
    const t = Math.max(0, Math.min(1, (d - .65) / .35))
    const bend = rim * t * t * t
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

/** Each wavelength feeds R, G and B through overlapping triangular responses, normalised so
 * every output channel sums to exactly 1 (no tint). */
export function spectralWeights(samples: number) {
  const waves = Array.from({ length: samples }, (_, i) => samples === 1 ? 0 : 1 - 2 * i / (samples - 1))
  const response = (wave: number, centre: number) => Math.max(0, 1 - Math.abs(wave - centre))
  const raw = waves.map(wave => [response(wave, 1), response(wave, 0), response(wave, -1)])
  const totals = [0, 1, 2].map(c => raw.reduce((sum, row) => sum + row[c], 0))
  return waves.map((wave, i) => ({ wave, rgb: raw[i].map((value, c) => value / totals[c]) }))
}

/** SVG filters keyed by lens size and optics name; the backdrop is sampled once per wavelength. */
export function createDropletLensFilters(defs: SVGDefsElement, prefix: string) {
  const filters = new Map<string, SVGFilterElement>()
  const set = (node: Element, attributes: Record<string, string | number>) =>
    Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, String(value)))
  const acquire = (width: number, height: number, name: string, optics: DropletOptics) => {
    const id = `${prefix}droplet-${name}-${width}x${height}`
    if (filters.has(id)) return id
    const filter = document.createElementNS(svg, 'filter')
    set(filter, { id, x: 0, y: 0, width: 1, height: 1, filterUnits: 'objectBoundingBox', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' })
    const samples = spectralWeights(optics.dispersion > 0 ? SPECTRUM : 1)
    const results: string[] = []
    for (const [index, { wave, rgb: [r, g, b] }] of samples.entries()) {
      const field = dropletField(width, height, optics, wave)
      if (!field) return null
      const map = document.createElementNS(svg, 'feImage')
      set(map, { href: field.href, x: 0, y: 0, width, height, preserveAspectRatio: 'none', result: `field-${index}` })
      const warp = document.createElementNS(svg, 'feDisplacementMap')
      set(warp, { in: 'SourceGraphic', in2: `field-${index}`, scale: field.scale, xChannelSelector: 'R', yChannelSelector: 'G', result: `warp-${index}` })
      const tone = document.createElementNS(svg, 'feColorMatrix')
      set(tone, { in: `warp-${index}`, type: 'matrix', values: `${r} 0 0 0 0 0 ${g} 0 0 0 0 0 ${b} 0 0 0 0 0 1 0`, result: `wave-${index}` })
      filter.append(map, warp, tone)
      results.push(`wave-${index}`)
    }
    // The arithmetic sum runs on premultiplied colour, so weighted colours add up to the full
    // colour while alpha saturates at the (opaque) backdrop's own value.
    results.reduce((first, second, index) => {
      const sum = document.createElementNS(svg, 'feComposite')
      set(sum, { in: first, in2: second, operator: 'arithmetic', k1: 0, k2: 1, k3: 1, k4: 0, result: `sum-${index}` })
      filter.append(sum)
      return `sum-${index}`
    })
    defs.append(filter); filters.set(id, filter)
    return id
  }
  const release = (id: string) => { filters.get(id)?.remove(); filters.delete(id) }
  return { acquire, release, clear: () => { filters.forEach(node => node.remove()); filters.clear() } }
}

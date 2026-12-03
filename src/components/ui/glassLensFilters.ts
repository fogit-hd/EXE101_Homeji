import { glassLensId, type GlassLensVariant } from './glassLensGeometry'

const svg = 'http://www.w3.org/2000/svg'
type LensMapSet = { circle: string; vertical: string; horizontal: string }

/** Standalone button lenses split backdrop channels; other materials stay neutral. */
export function createGlassLensFilters(defs: SVGDefsElement, maps: { capsule: LensMapSet; bead: LensMapSet }, prefix = '', optics = { strength: .65, dispersion: .09 }) {
  const filters = new Map<string, { node: SVGFilterElement; users: number }>()
  const acquire = (width: number, height: number, ratio: number, variant: GlassLensVariant) => {
    const id = `${prefix}size-${width}x${height}-${glassLensId(ratio, variant)}`
    const existing = filters.get(id)
    if (existing) { existing.users++; return id }
    const filter = document.createElementNS(svg, 'filter')
    Object.entries({ id, x: '0', y: '0', width: '1', height: '1', filterUnits: 'objectBoundingBox',
      primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' })
      .forEach(([key, value]) => filter.setAttribute(key, value))
    const button = variant === 'control' || variant === 'control-active'
    if (button) {
      const image = (href: string, x: number, w: number, aspect: string, result: string) => {
        const node = document.createElementNS(svg, 'feImage')
        Object.entries({ href, x, y: 0, width: w, height, preserveAspectRatio: aspect, result })
          .forEach(([key, value]) => node.setAttribute(key, String(value)))
        filter.append(node)
      }
      // Keep both cap normals circular; only the straight middle may stretch.
      if (width > height) {
        image(maps.capsule.circle, 0, height / 2, 'xMinYMid slice', 'start')
        image(maps.capsule.circle, width - height / 2, height / 2, 'xMaxYMid slice', 'end')
        image(maps.capsule.vertical, height / 2, width - height, 'none', 'stem')
        const merge = document.createElementNS(svg, 'feMerge'); merge.setAttribute('result', 'lens')
        for (const input of ['start', 'stem', 'end']) {
          const node = document.createElementNS(svg, 'feMergeNode'); node.setAttribute('in', input); merge.append(node)
        }
        filter.append(merge)
      } else image(maps.capsule.circle, 0, width, 'none', 'lens')
      const normals = document.createElementNS(svg, 'feGaussianBlur')
      Object.entries({ in: 'lens', stdDeviation: '.55', edgeMode: 'duplicate', result: 'normals' })
        .forEach(([key, value]) => normals.setAttribute(key, value))
      filter.append(normals)
      // Separate samples of the actual backdrop create chromatic refraction.
      for (const [channel, factor, matrix] of [
        ['red', 1 + optics.dispersion, '1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0'],
        ['green', 1, '0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0'],
        ['blue', 1 - optics.dispersion, '0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0'],
      ] as const) {
        const warp = document.createElementNS(svg, 'feDisplacementMap')
        Object.entries({ in: 'SourceGraphic', in2: 'normals', scale: String(Math.min(width, height) * optics.strength * factor),
          xChannelSelector: 'R', yChannelSelector: 'G', result: `warp-${channel}` })
          .forEach(([key, value]) => warp.setAttribute(key, value))
        const mask = document.createElementNS(svg, 'feColorMatrix')
        Object.entries({ in: `warp-${channel}`, type: 'matrix', values: matrix, result: channel })
          .forEach(([key, value]) => mask.setAttribute(key, value))
        filter.append(warp, mask)
      }
      for (const [first, second, result] of [['red', 'green', 'red-green'], ['red-green', 'blue', 'dispersed']]) {
        const sum = document.createElementNS(svg, 'feComposite')
        Object.entries({ in: first, in2: second, operator: 'arithmetic', k1: 0, k2: 1, k3: 1, k4: 0, result })
          .forEach(([key, value]) => sum.setAttribute(key, String(value)))
        filter.append(sum)
      }
    } else {
    const image = document.createElementNS(svg, 'feImage')
    Object.entries({ href: variant.startsWith('bead') ? maps.bead.circle : maps.capsule.circle,
      width: String(width), height: String(height), preserveAspectRatio: 'none', result: 'lens' })
      .forEach(([key, value]) => image.setAttribute(key, value))
    const warp = document.createElementNS(svg, 'feDisplacementMap')
    Object.entries({ in: 'SourceGraphic', in2: 'lens', scale: '2', xChannelSelector: 'R', yChannelSelector: 'G' })
      .forEach(([key, value]) => warp.setAttribute(key, value))
    filter.append(image, warp)
    }
    defs.append(filter)
    filters.set(id, { node: filter, users: 1 })
    return id
  }
  const release = (id: string) => {
    const entry = filters.get(id)
    if (entry && --entry.users === 0) { entry.node.remove(); filters.delete(id) }
  }
  return { acquire, release, clear: () => { filters.forEach(entry => entry.node.remove()); filters.clear() } }
}

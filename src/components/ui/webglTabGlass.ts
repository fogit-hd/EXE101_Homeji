import { createDropletLensFilters } from './tabDropletLens'
import { createTabDropletShell } from './tabDropletShell'
import { createTabGlassInk } from './tabGlassInk'

let instanceId = 0
const SHELL_PAD = 12
/** A water drop resting on the labels. Everything optical follows from its contact angle and
 * water's refractive index; pressing or dragging makes the drop bulge (higher angle), so it
 * magnifies more, the way a drop pushed together does. */
// Capped at 90° (a hemisphere): beyond it the drop overhangs its contact line and its outline
// would grow past the capsule this model draws. Centre magnification ≈ 1.23× at rest, 1.33× pressed.
const dropletOptics = {
  rest: { contactAngle: 75 },
  lifted: { contactAngle: 90 },
} as const

/** The compositor refracts backdrop and ink underneath the droplet; WebGL shades its curved shell. */
export function attachWebglTabGlass(root: HTMLElement, lens: HTMLElement) {
  if (typeof ResizeObserver === 'undefined' || typeof IntersectionObserver === 'undefined') return () => {}
  const preference = matchMedia('(prefers-reduced-transparency: reduce), (forced-colors: active), (prefers-contrast: more)')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const canvas = document.createElement('canvas')
  canvas.className = 'liquid-tabs__webgl'; canvas.setAttribute('aria-hidden', 'true'); canvas.dataset.glassExclude = ''
  const namespace = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(namespace, 'svg'), defs = document.createElementNS(namespace, 'defs')
  svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false')
  svg.style.position = 'absolute'; svg.style.pointerEvents = 'none'; svg.append(defs)
  const bank = CSS.supports('backdrop-filter', 'url("#lens")') ? createDropletLensFilters(defs, `tab-backdrop-${++instanceId}-`) : null
  const ink = createTabGlassInk(root)
  let frame = 0, visible = false, disposed = false, failed = false, until = 0
  let leases: Partial<Record<keyof typeof dropletOptics, string | null>> = {}, geometryKey = ''
  let appliedFilter: string | null | undefined
  let renderer: ReturnType<typeof createTabDropletShell> = null
  const fallback = () => {
    failed = true; canvas.hidden = true; root.dataset.glassRenderer = 'fallback'
    ink.plane.hidden = true
    lens.style.removeProperty('--tab-backdrop-filter')
  }
  const schedule = () => {
    if (!disposed && !failed && !frame && visible && !document.hidden && !preference.matches) frame = requestAnimationFrame(render)
  }
  function render(now: number) {
    frame = 0
    if (disposed || failed || !visible || document.hidden || preference.matches) return
    const rail = root.getBoundingClientRect(), face = lens.getBoundingClientRect()
    if (lens.hidden || !lens.getClientRects().length || face.width < 1 || face.height < 1) { canvas.hidden = true; return }
    const width = Math.round(face.width * 100) / 100, height = Math.round(face.height * 100) / 100
    ink.plane.hidden = false
    ink.update(face, rail)
    // Only actual resizes need normal maps, never every drag position.
    const layoutWidth = lens.offsetWidth, layoutHeight = lens.offsetHeight
    const mapKey = `${layoutWidth}x${layoutHeight}`
    if (bank && mapKey !== geometryKey) {
      Object.values(leases).forEach(id => id && bank.release(id))
      leases = {
        rest: bank.acquire(layoutWidth, layoutHeight, 'rest', dropletOptics.rest),
        lifted: bank.acquire(layoutWidth, layoutHeight, 'lifted', dropletOptics.lifted),
      }
      geometryKey = mapKey; appliedFilter = undefined
    }
    const lifted = !reduced.matches && root.hasAttribute('data-lens-engaged')
    const filter = leases[lifted ? 'lifted' : 'rest'] ?? leases.rest
    // Write only on a real change: a style write re-triggers the observer below.
    if (filter !== appliedFilter) {
      appliedFilter = filter
      if (filter) lens.style.setProperty('--tab-backdrop-filter', `url("#${filter}")`)
      else lens.style.removeProperty('--tab-backdrop-filter')
    }
    renderer ??= createTabDropletShell(fallback)
    const lightX = parseFloat(lens.style.getPropertyValue('--lens-light-x'))
    const dark = document.documentElement.dataset.theme === 'dark'
    if (!renderer?.draw(canvas, width, height, SHELL_PAD, dropletOptics[lifted ? 'lifted' : 'rest'].contactAngle, dark, [Number.isFinite(lightX) ? lightX / 50 - 1 : -.48, .8])) { fallback(); return }
    canvas.style.left = `${face.left - rail.left + root.scrollLeft - root.clientLeft - SHELL_PAD}px`
    canvas.style.top = `${face.top - rail.top + root.scrollTop - root.clientTop - SHELL_PAD}px`
    canvas.style.width = `${width + SHELL_PAD * 2}px`; canvas.style.height = `${height + SHELL_PAD * 2}px`
    canvas.hidden = false; root.dataset.glassRenderer = 'webgl-refraction'
    if (!reduced.matches && (now < until || lens.getAnimations().some(animation => animation.playState === 'running'))) schedule()
  }
  const animate = () => { until = performance.now() + (reduced.matches ? 0 : 850); schedule() }
  const resize = new ResizeObserver(() => { ink.invalidate(); schedule() }); resize.observe(root); resize.observe(lens)
  const changes = new MutationObserver(records => {
    const relevant = records.filter(record => record.target !== canvas && !(record.target instanceof Element && record.target.closest('svg,.liquid-tabs__ink')))
    if (relevant.some(record => record.target !== lens && record.target !== root)) ink.invalidate()
    if (relevant.length) schedule()
  })
  changes.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-selected', 'disabled', 'style', 'hidden', 'data-lens-engaged', 'data-lens-travel', 'class'] })
  const theme = new MutationObserver(() => { ink.invalidate(); schedule() }); theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] })
  const intersection = new IntersectionObserver(entries => {
    visible = entries[0]?.isIntersecting ?? false
    if (visible) schedule(); else { cancelAnimationFrame(frame); frame = 0 }
  }); intersection.observe(root)
  const visibility = () => { cancelAnimationFrame(frame); frame = 0; if (!document.hidden) schedule() }
  const onPreference = () => {
    cancelAnimationFrame(frame); frame = 0
    if (preference.matches) {
      canvas.hidden = true; delete root.dataset.glassRenderer; lens.style.removeProperty('--tab-backdrop-filter')
      ink.plane.hidden = true
    } else { geometryKey = ''; ink.invalidate(); schedule() }
  }
  for (const event of ['focusin', 'focusout', 'scroll', 'pointermove', 'pointerdown', 'pointerup', 'pointercancel']) root.addEventListener(event, animate)
  preference.addEventListener('change', onPreference); reduced.addEventListener('change', onPreference); document.addEventListener('visibilitychange', visibility)
  root.append(svg, canvas)
  return () => {
    disposed = true; cancelAnimationFrame(frame); resize.disconnect(); changes.disconnect(); theme.disconnect(); intersection.disconnect()
    for (const event of ['focusin', 'focusout', 'scroll', 'pointermove', 'pointerdown', 'pointerup', 'pointercancel']) root.removeEventListener(event, animate)
    preference.removeEventListener('change', onPreference); reduced.removeEventListener('change', onPreference); document.removeEventListener('visibilitychange', visibility)
    renderer?.dispose(); bank?.clear(); ink.dispose(); canvas.remove(); svg.remove(); lens.style.removeProperty('--tab-backdrop-filter'); delete root.dataset.glassRenderer
  }
}

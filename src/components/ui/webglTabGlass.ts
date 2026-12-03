import { dropProfile } from './tabDropletLens'
import { createTabDropletRenderer } from './tabDropletRenderer'
import { createTabDropletScene } from './tabDropletScene'

const SHADOW_PAD = 12
// A drop the size of a tab is far wider than water's capillary length, so gravity flattens
// it: the crown is flat and leaves labels in proportion, and only the meniscus edge bends.
// Water beads on a hydrophobic surface at 100–150°; past 90° the edge overhangs its contact
// line, so rays there refract twice (or reflect internally), which bends, stretches and
// darkens the labels at the rim. Pressing makes the drop bulge further.
const dropletShapes = {
  rest: { contactAngle: 105, edge: .5 },
  lifted: { contactAngle: 125, edge: .62 },
} as const
const profiles = Object.fromEntries(Object.entries(dropletShapes).map(([name, shape]) => [name, dropProfile(shape)])) as Record<keyof typeof dropletShapes, Float32Array>

/** Opaque paint layers behind the rail, back to front, for the label texture's paper. */
function railPaper(root: HTMLElement, dark: boolean) {
  const layers: string[] = []
  for (let node = root.parentElement; node; node = node.parentElement) {
    const color = getComputedStyle(node).backgroundColor
    if (color && color !== 'transparent' && color !== 'rgba(0, 0, 0, 0)') {
      layers.unshift(color)
      if (!/rgba|\/|color\(/.test(color)) break
    }
  }
  if (!layers.length || /rgba|\/|color\(/.test(layers[0])) layers.unshift(dark ? '#0b1215' : '#ffffff')
  layers.push(getComputedStyle(root).backgroundColor, getComputedStyle(root, '::before').backgroundColor)
  return layers
}

/** A water drop over the tabs, refracting a texture of the labels on the GPU. */
export function attachWebglTabGlass(root: HTMLElement, lens: HTMLElement) {
  if (typeof ResizeObserver === 'undefined' || typeof IntersectionObserver === 'undefined') return () => {}
  const preference = matchMedia('(prefers-reduced-transparency: reduce), (forced-colors: active), (prefers-contrast: more)')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const canvas = document.createElement('canvas')
  canvas.className = 'liquid-tabs__webgl'; canvas.setAttribute('aria-hidden', 'true'); canvas.dataset.glassExclude = ''
  // Resolves the selected-tab ink (a CSS custom property) to a colour the 2D canvas accepts.
  const inkProbe = document.createElement('span')
  inkProbe.className = 'liquid-tabs__ink-probe'; inkProbe.hidden = true; inkProbe.setAttribute('aria-hidden', 'true')
  let frame = 0, visible = false, disposed = false, failed = false, until = 0, sceneDirty = true
  const invalidate = () => { sceneDirty = true; schedule() }
  const scene = createTabDropletScene(() => { if (!disposed) invalidate() })
  let renderer: ReturnType<typeof createTabDropletRenderer> = null
  const tabs = () => [...root.querySelectorAll<HTMLButtonElement>(':scope > button[role="tab"]')]
  const hide = () => { canvas.hidden = true; delete root.dataset.glassRenderer }
  const fallback = () => { failed = true; canvas.hidden = true; root.dataset.glassRenderer = 'fallback' }
  function schedule() {
    if (!disposed && !failed && !frame && visible && !document.hidden && !preference.matches) frame = requestAnimationFrame(render)
  }
  function render(now: number) {
    frame = 0
    if (disposed || failed || !visible || document.hidden || preference.matches) return
    const rail = root.getBoundingClientRect(), face = lens.getBoundingClientRect()
    if (lens.hidden || !lens.getClientRects().length || face.width < 1 || face.height < 1) { hide(); return }
    renderer ??= createTabDropletRenderer(fallback)
    if (!renderer) { fallback(); return }
    const dark = document.documentElement.dataset.theme === 'dark'
    if (sceneDirty) {
      const ratio = Math.min(Math.max((window.devicePixelRatio || 1) * 2, 2), 4, 4096 / Math.max(1, root.scrollWidth), 1024 / Math.max(1, root.clientHeight))
      const painted = scene.paint(root, tabs(), railPaper(root, dark), getComputedStyle(inkProbe).color, ratio)
      // Labels the canvas cannot reproduce (inline SVG, video) keep the plain HTML tabs.
      if (!painted) { hide(); return }
      if (!renderer.setScene(painted.canvas, painted.width, painted.height)) { fallback(); return }
      sceneDirty = false
    }
    const lifted = !reduced.matches && root.hasAttribute('data-lens-engaged')
    const shape = lifted ? 'lifted' : 'rest'
    renderer.setProfile(shape, profiles[shape])
    const x = face.left - rail.left + root.scrollLeft - root.clientLeft, y = face.top - rail.top - root.clientTop
    const lightX = parseFloat(lens.style.getPropertyValue('--lens-light-x'))
    const drawn = renderer.draw(canvas, {
      lens: { x, y, width: face.width, height: face.height }, pad: SHADOW_PAD,
      dark,
      light: [Number.isFinite(lightX) ? lightX / 50 - 1 : -.48, .8],
    })
    if (!drawn) { fallback(); return }
    canvas.style.left = `${x - SHADOW_PAD}px`; canvas.style.top = `${y - SHADOW_PAD}px`
    canvas.style.width = `${face.width + SHADOW_PAD * 2}px`; canvas.style.height = `${face.height + SHADOW_PAD * 2}px`
    canvas.hidden = false; root.dataset.glassRenderer = 'webgl-refraction'
    if (!reduced.matches && (now < until || lens.getAnimations().some(animation => animation.playState === 'running'))) schedule()
  }
  const animate = () => { until = performance.now() + (reduced.matches ? 0 : 850); schedule() }
  const resize = new ResizeObserver(invalidate); resize.observe(root); resize.observe(lens)
  const changes = new MutationObserver(records => {
    const relevant = records.filter(record => record.target !== canvas && record.target !== inkProbe)
    if (relevant.some(record => record.target !== lens && record.target !== root)) sceneDirty = true
    if (relevant.length) schedule()
  })
  changes.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-selected', 'disabled', 'style', 'hidden', 'data-lens-engaged', 'data-lens-travel', 'class', 'src'] })
  const theme = new MutationObserver(invalidate); theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] })
  const intersection = new IntersectionObserver(entries => {
    visible = entries[0]?.isIntersecting ?? false
    if (visible) schedule(); else { cancelAnimationFrame(frame); frame = 0 }
  }); intersection.observe(root)
  const visibility = () => { cancelAnimationFrame(frame); frame = 0; if (!document.hidden) schedule() }
  const onPreference = () => {
    cancelAnimationFrame(frame); frame = 0
    if (preference.matches) hide(); else invalidate()
  }
  for (const event of ['focusin', 'focusout', 'scroll', 'pointermove', 'pointerdown', 'pointerup', 'pointercancel']) root.addEventListener(event, animate)
  preference.addEventListener('change', onPreference); reduced.addEventListener('change', onPreference); document.addEventListener('visibilitychange', visibility)
  void document.fonts?.ready.then(() => { if (!disposed) invalidate() })
  root.append(inkProbe, canvas)
  return () => {
    disposed = true; cancelAnimationFrame(frame); resize.disconnect(); changes.disconnect(); theme.disconnect(); intersection.disconnect()
    for (const event of ['focusin', 'focusout', 'scroll', 'pointermove', 'pointerdown', 'pointerup', 'pointercancel']) root.removeEventListener(event, animate)
    preference.removeEventListener('change', onPreference); reduced.removeEventListener('change', onPreference); document.removeEventListener('visibilitychange', visibility)
    renderer?.dispose(); canvas.remove(); inkProbe.remove(); delete root.dataset.glassRenderer
  }
}

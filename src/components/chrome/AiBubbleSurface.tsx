import { useEffect, useId, useRef } from 'react'
import { createAiBubbleRenderer } from './aiBubbleRenderer'
import { createGlassLensFilters } from '../ui/glassLensFilters'
import { nearestLensRatio } from '../ui/glassLensGeometry'
import circle from '../ui/liquid-lens-map-1.png'
import vertical from '../ui/liquid-lens-map-stem.png'
import horizontal from '../ui/liquid-lens-map-stem-horizontal.png'

const maps = { capsule: { circle, vertical, horizontal }, bead: { circle, vertical, horizontal } }

/** Only the optical layer animates. Idle, hidden and offscreen buttons draw no frames. */
export function AiBubbleSurface({ active }: { active: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null), defsRef = useRef<SVGDefsElement>(null)
  const controller = useRef<{ setActive: (active: boolean) => void } | null>(null)
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  useEffect(() => {
    const canvas = canvasRef.current, button = canvas?.closest('button'), defs = defsRef.current
    if (!canvas || !button || !defs) return
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    const opaque = matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)')
    const bank = CSS.supports('backdrop-filter', 'url("#lens")') ? createGlassLensFilters(defs, maps, `ai-bubble-${id}-`) : null
    let renderer: ReturnType<typeof createAiBubbleRenderer> = null
    let frame = 0, last = 0, until = 0, phase = 0, energy = 0, press = 0
    let width = 0, height = 0, visible = false, hovered = false, focused = false, opened = false, pressed = false, unavailable = false, disposed = false
    let lens: string | null = null, light: [number, number] = [-.5, .8]
    const fallback = () => { delete button.dataset.aiGpu; button.dataset.aiGpuFallback = ''; unavailable = true }
    const schedule = () => { if (!disposed && !frame && visible && !document.hidden && !opaque.matches && !unavailable) frame = requestAnimationFrame(draw) }
    const pulse = () => { until = performance.now() + (reduced.matches ? 0 : 1100); schedule() }
    function draw(now: number) {
      frame = 0
      if (!visible || document.hidden || opaque.matches || unavailable || !width || !height) return
      // Small optical surfaces are capped at 30 fps while responding to input.
      if (last && now - last < 32 && !reduced.matches) { schedule(); return }
      const dt = Math.min((now - (last || now - 32)) / 1000, .05); last = now
      const targetEnergy = opened ? .9 : hovered || focused ? .5 : 0, targetPress = pressed ? 1 : 0
      const blend = reduced.matches ? 1 : 1 - Math.exp(-dt * 15)
      energy += (targetEnergy - energy) * blend; press += (targetPress - press) * blend
      if (!reduced.matches && now < until) phase += dt
      renderer ??= createAiBubbleRenderer(canvas!, fallback)
      if (!renderer?.draw(width, height, phase, energy, press, light, document.documentElement.dataset.theme === 'dark')) { fallback(); return }
      button!.dataset.aiGpu = ''; delete button!.dataset.aiGpuFallback
      if (!reduced.matches && (now < until || Math.abs(targetEnergy - energy) > .001 || Math.abs(targetPress - press) > .001)) schedule()
    }
    const measure = () => {
      width = button.offsetWidth; height = button.offsetHeight
      if (bank && width && height && !opaque.matches) {
        const next = bank.acquire(width, height, nearestLensRatio(width, height), 'control')
        if (lens) bank.release(lens)
        lens = next; button.style.setProperty('--ai-bubble-lens', `url("#${next}")`)
      }
      schedule()
    }
    const resize = new ResizeObserver(measure); resize.observe(button)
    const intersection = new IntersectionObserver(entries => {
      visible = entries[0].isIntersecting
      if (visible) { last = 0; measure() } else { cancelAnimationFrame(frame); frame = 0 }
    }); intersection.observe(button)
    const abort = new AbortController(), options = { signal: abort.signal }
    button.addEventListener('pointerenter', () => { hovered = true; pulse() }, options)
    button.addEventListener('pointerleave', () => { hovered = false; pressed = false; pulse() }, options)
    button.addEventListener('pointermove', event => {
      if (reduced.matches) return
      const box = button.getBoundingClientRect()
      light = [(event.clientX - box.left) / Math.max(1, box.width) * 2 - 1, 1 - (event.clientY - box.top) / Math.max(1, box.height) * 2]
      pulse()
    }, options)
    button.addEventListener('pointerdown', () => { pressed = true; pulse() }, options)
    const release = () => { pressed = false; pulse() }
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) window.addEventListener(type, release, options)
    button.addEventListener('focus', () => { focused = true; pulse() }, options)
    button.addEventListener('blur', () => { focused = false; pressed = false; pulse() }, options)
    button.addEventListener('keydown', event => { if (event.key === ' ' || event.key === 'Enter') { pressed = true; pulse() } }, options)
    button.addEventListener('keyup', release, options)
    window.addEventListener('blur', () => { hovered = focused = pressed = false; pulse() }, options)
    const preference = () => {
      cancelAnimationFrame(frame); frame = 0; last = 0
      if (opaque.matches) { renderer?.dispose(); renderer = null; delete button.dataset.aiGpu }
      else { unavailable = false; measure() }
    }
    const visibility = () => {
      cancelAnimationFrame(frame); frame = 0; last = 0; pressed = false
      if (!document.hidden) schedule()
    }
    reduced.addEventListener('change', preference); opaque.addEventListener('change', preference)
    document.addEventListener('visibilitychange', visibility)
    const theme = new MutationObserver(schedule); theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    controller.current = { setActive(value) { opened = value; pulse() } }
    return () => {
      disposed = true; cancelAnimationFrame(frame); abort.abort(); resize.disconnect(); intersection.disconnect(); theme.disconnect()
      reduced.removeEventListener('change', preference); opaque.removeEventListener('change', preference); document.removeEventListener('visibilitychange', visibility)
      renderer?.dispose(); bank?.clear(); controller.current = null
      delete button.dataset.aiGpu; delete button.dataset.aiGpuFallback; button.style.removeProperty('--ai-bubble-lens')
    }
  }, [id])
  useEffect(() => { controller.current?.setActive(active) }, [active])
  return <><canvas ref={canvasRef} className="hj-ai-btn__bubble" aria-hidden="true" /><svg className="hj-ai-btn__defs" width="0" height="0" aria-hidden="true" focusable="false"><defs ref={defsRef} /></svg></>
}

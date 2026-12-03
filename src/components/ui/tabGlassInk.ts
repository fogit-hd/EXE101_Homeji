/** A decorative ink plane gives the compositor real text/icons to refract.
 * The original buttons retain semantics, focus, hit targets and event handlers. */
export function createTabGlassInk(root: HTMLElement) {
  const plane = document.createElement('span')
  plane.className = 'liquid-tabs__ink'
  plane.setAttribute('aria-hidden', 'true')
  plane.hidden = true
  plane.dataset.glassExclude = ''
  root.append(plane)
  let dirty = true
  const rebuild = () => {
    plane.replaceChildren()
    for (const button of root.querySelectorAll<HTMLButtonElement>(':scope > button[role="tab"]')) {
      const label = document.createElement('span')
      label.className = 'liquid-tabs__ink-label'
      const style = getComputedStyle(button)
      Object.assign(label.style, {
        left: `${button.offsetLeft}px`, top: `${button.offsetTop}px`,
        width: `${button.offsetWidth}px`, height: `${button.offsetHeight}px`,
        font: style.font, letterSpacing: style.letterSpacing, gap: style.gap,
        padding: style.padding, border: `${style.borderWidth} solid transparent`,
        opacity: button.disabled ? '.4' : '1',
      })
      for (const node of button.childNodes) label.append(node.cloneNode(true))
      label.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'))
      label.querySelectorAll('img[data-glass-active-src]').forEach(image => {
        const source = image.getAttribute('data-glass-active-src')
        if (source) image.setAttribute('src', source)
      })
      plane.append(label)
    }
    dirty = false
  }
  return {
    plane,
    invalidate() { dirty = true },
    update(face: DOMRect, rail: DOMRect) {
      if (dirty) rebuild()
      const width = root.scrollWidth, height = root.scrollHeight
      const x = face.left - rail.left + root.scrollLeft - root.clientLeft
      const y = face.top - rail.top + root.scrollTop - root.clientTop
      plane.style.width = `${width}px`; plane.style.height = `${height}px`
      plane.style.clipPath = `inset(${y}px ${width - x - face.width}px ${height - y - face.height}px ${x}px round ${face.height / 2}px)`
    },
    dispose() { plane.remove() },
  }
}

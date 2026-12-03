/** Paints what lies under the tab droplet — the rail's paper and every label in its selected
 * ink — into a high-resolution canvas the GPU can sample with bilinear filtering. The HTML
 * tabs stay the interaction and accessibility layer; this canvas is decorative. */

const hasPaint = (value: string) => {
  const alpha = /\/\s*([\d.]+%?)\s*\)$|,\s*([\d.]+)\s*\)$/.exec(value)
  if (value === 'transparent' || value === 'rgba(0, 0, 0, 0)') return false
  if (!alpha) return true
  const raw = alpha[1] ?? alpha[2]
  return (raw.endsWith('%') ? parseFloat(raw) / 100 : parseFloat(raw)) > .05
}

export function createTabDropletScene(onImageLoad: () => void) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  const images = new Map<string, HTMLImageElement>()
  const imageFor = (url: string) => {
    let image = images.get(url)
    if (!image) {
      image = new Image(); image.decoding = 'async'; image.src = url; images.set(url, image)
      image.addEventListener('load', onImageLoad, { once: true })
    }
    return image.complete && image.naturalWidth ? image : null
  }
  /** Returns the painted canvas, or null when the labels hold content it cannot reproduce. */
  const paint = (root: HTMLElement, buttons: HTMLButtonElement[], paper: string[], ink: string, ratio: number) => {
    if (!ctx || buttons.some(button => button.querySelector('svg,canvas,video'))) return null
    const width = Math.max(1, root.scrollWidth), height = Math.max(1, root.clientHeight)
    canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio)
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.imageSmoothingQuality = 'high'
    for (const fill of paper) { ctx.fillStyle = fill; ctx.fillRect(0, 0, width, height) }
    // Padding-box coordinates, the same frame the lens is positioned in.
    const box = root.getBoundingClientRect()
    const offsetX = root.scrollLeft - box.left - root.clientLeft, offsetY = -box.top - root.clientTop
    for (const button of buttons) {
      ctx.globalAlpha = button.disabled ? .4 : 1
      const walker = document.createTreeWalker(button, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node instanceof HTMLImageElement) {
          const rect = node.getBoundingClientRect()
          if (!rect.width || !rect.height) continue
          const source = node.dataset.glassActiveSrc
          const image = source ? imageFor(source) : node.complete && node.naturalWidth ? node : imageFor(node.currentSrc || node.src)
          if (image) ctx.drawImage(image, rect.left + offsetX, rect.top + offsetY, rect.width, rect.height)
          continue
        }
        if (node instanceof HTMLElement) {
          const style = getComputedStyle(node), rect = node.getBoundingClientRect()
          if (rect.width && hasPaint(style.backgroundColor)) {
            ctx.fillStyle = style.backgroundColor
            ctx.beginPath(); ctx.roundRect(rect.left + offsetX, rect.top + offsetY, rect.width, rect.height, Math.min(parseFloat(style.borderTopLeftRadius) || 0, rect.height / 2)); ctx.fill()
          }
          continue
        }
        const text = node.textContent?.trim(), parent = node.parentElement
        if (!text || !parent) continue
        const range = document.createRange(); range.selectNodeContents(node)
        const rect = range.getBoundingClientRect(), style = getComputedStyle(parent)
        if (!rect.width) continue
        // Badges keep their own colours; labels take the selected ink, as under the lens.
        const badge = parent !== button && hasPaint(style.backgroundColor)
        ctx.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
        ctx.fillStyle = badge ? style.color : ink
        ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left'
        ctx.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing
        const metrics = ctx.measureText(text)
        const left = rect.left + (rect.width - metrics.width) / 2
        const baseline = rect.top + (rect.height + metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent) / 2
        ctx.fillText(text, left + offsetX, baseline + offsetY)
      }
    }
    ctx.globalAlpha = 1
    return { canvas, width, height }
  }
  return { paint }
}

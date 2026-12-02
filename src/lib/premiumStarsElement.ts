import '../components/PremiumStars.css'

/** Must match `--premium-cycle` in PremiumStars.css, in tenths of a second. */
const PREMIUM_CYCLE_TENTHS = 36

/**
 * Stable negative animation-delay for one map pin, so many Premium pins on screen
 * shine at different moments instead of flashing together. Set once at creation:
 * no timer, no per-frame JS.
 */
export function premiumPhaseDelay(seed: string): string {
  let hash = 0
  for (let index = 0; index < seed.length; index++) {
    hash = (hash * 31 + seed.charCodeAt(index)) | 0
  }
  return `-${(Math.abs(hash) % PREMIUM_CYCLE_TENTHS) / 10}s`
}

/** DOM equivalent of PremiumStars for Google Maps markers, without a React root per pin. */
export function createPremiumStarsElement(): HTMLSpanElement {
  const root = document.createElement('span')
  root.className = 'premium-stars'
  root.setAttribute('aria-hidden', 'true')
  for (let star = 0; star < 3; star++) {
    const group = document.createElement('span')
    group.className = 'premium-stars__star'
    for (let frame = 0; frame < 4; frame++) {
      const element = document.createElement('i')
      element.className = 'premium-stars__frame'
      group.appendChild(element)
    }
    root.appendChild(group)
  }
  return root
}

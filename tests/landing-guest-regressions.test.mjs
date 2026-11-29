import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

// Regression checks for two landing bugs found by the click-through UI suite (LP-10, LP-18).
// Each component runs with tiny hook/module adapters; this is not a DOM test.
async function loadComponent(path, adapters) {
  const source = await readFile(new URL(path, import.meta.url), 'utf8')
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  const exports = {}
  const jsx = { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }), Fragment: 'fragment' }
  vm.runInNewContext(compiled, {
    exports,
    require: name => {
      if (name.endsWith('.css')) return {}
      if (name === 'react/jsx-runtime') return jsx
      assert.ok(name in adapters, `Unexpected dependency ${name}`)
      return adapters[name]
    },
  })
  return exports
}

function hooks() {
  const state = []
  let cursor = 0
  return {
    reset: () => { cursor = 0 },
    react: {
      useState: initial => {
        const index = cursor++
        if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial
        return [state[index], value => { state[index] = typeof value === 'function' ? value(state[index]) : value }]
      },
      useRef: initial => { const index = cursor++; return state[index] ??= { current: initial } },
      useMemo: factory => { cursor++; return factory() },
      useCallback: callback => { cursor++; return callback },
      useEffect: () => { cursor++ },
    },
  }
}

const components = names => Object.fromEntries(names.map(name => [name, name]))
function find(node, predicate) {
  if (Array.isArray(node)) { for (const item of node) { const hit = find(item, predicate); if (hit) return hit } return null }
  if (!node || typeof node !== 'object') return null
  if (predicate(node)) return node
  return find(node.props?.children ?? null, predicate)
}

test('LP-10: after choosing «Ở ghép», the featured listings section is marked as «Ở ghép», not «Tìm trọ»', async () => {
  const h = hooks()
  const { LandingPage } = await loadComponent('../src/features/landing-hx/LandingPage.tsx', {
    react: h.react,
    'motion/react': components(['MotionConfig']),
    './sections/FeaturedListings': components(['FeaturedListings']),
    './sections/Footer': components(['Footer']),
    './sections/HowItWorks': components(['HowItWorks']),
    './sections/Navbar': components(['Navbar']),
    './sections/format': { formatMillions: value => String(value) },
    '../../lib/mock/homeji': { DISTRICT_OPTIONS: [{ value: '', label: 'Tất cả' }] },
    './sections/SearchBar': {},
    './sections/useLandingListings': { useLandingListings: () => ({ listings: [] }) },
    './introGate': { markLandingReady: () => {} },
    './jump': { jumpToSection: () => {} },
    './scrolly/ScrollyStory': components(['ScrollyStory']),
    './pinstory/LandlordBlock': components(['LandlordBlock']),
  })
  const navItems = () => { h.reset(); return find(LandingPage(), node => node.type === 'Navbar').props.items }
  const item = (items, label) => items.find(entry => entry.label === label)
  const owners = items => Array.from(items).filter(entry => entry.spy.split(',').map(s => s.trim()).includes('#tin-noi-bat')).map(entry => entry.label)

  // Default filter: the featured section belongs to «Tìm trọ» only.
  assert.deepEqual(owners(navItems()), ['Tìm trọ'])

  // The visitor clicks «Ở ghép» in the top bar: now that word, and only it, owns the section.
  item(navItems(), 'Ở ghép').onSelect()
  assert.deepEqual(owners(navItems()), ['Ở ghép'])

  // Clicking «Tìm trọ» hands it back.
  item(navItems(), 'Tìm trọ').onSelect()
  assert.deepEqual(owners(navItems()), ['Tìm trọ'])
})

test('LP-18: a guest pressing the heart on a featured card is sent to sign in and back, with no fake "saved" state', async () => {
  const h = hooks()
  const navigations = []
  const { ListingCard } = await loadComponent('../src/features/landing-hx/sections/ListingCard.tsx', {
    react: h.react,
    'react-router-dom': { Link: 'Link', useNavigate: () => (to, options) => navigations.push({ to, options }) },
    'border-beam': components(['BorderBeam']),
    'lucide-react': components(['BadgeCheck', 'DoorOpen', 'Heart', 'MapPin', 'Ruler', 'Sparkles', 'Users']),
    '../../../lib/mock/homeji': {},
    '../../../lib/cloudinaryImage': { listingThumbSrcSet: () => '' },
    '../ui/primitives': components(['Badge', 'Card', 'IconButton']),
    './format': { formatPrice: value => String(value), initials: () => 'NA', listingCardId: id => `card-${id}` },
    '../../../components/PremiumBadge': components(['PremiumBadge']),
  })
  const listing = {
    id: 'l1', title: 'Phòng gần ĐHQG', href: '/rooms/l1', price: 3000000, area: 20, address: '1 Đường A', district: 'Thủ Đức',
    tags: [], owner: { name: 'Nguyễn An', role: 'Chủ trọ' },
    image: { src: '/a.webp', srcSmall: '/a-s.webp', width: 640, height: 480, alt: 'Ảnh phòng' },
  }
  const heart = () => { h.reset(); return find(ListingCard({ listing }), node => node.type === 'IconButton') }

  const button = heart()
  assert.match(button.props.label, /^Đăng nhập để lưu tin: Phòng gần ĐHQG$/)
  assert.equal(button.props.pressed ?? button.props['aria-pressed'], undefined, 'a guest heart must not show a saved state')
  button.props.onClick()
  // The object literal was created inside the vm realm, so compare its plain shape.
  assert.deepEqual(JSON.parse(JSON.stringify(navigations)), [{ to: '/auth?section=login', options: { state: { from: '/rooms/l1' } } }])
  // Pressing it changes nothing on the card itself.
  assert.equal(heart().props.className, 'hx-listing__save')
})

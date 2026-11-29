import { X } from 'lucide-react'
import { MoneyInput } from '../components/ui/MoneyInput'
import { confirmDialog } from '../components/ui/confirmDialog'
import './pages.css'
import './post-form.css'
import { VoucherPicker, type VoucherSelection } from '../components/marketplace/VoucherPicker'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  acceptMarketplaceOrder,
  archiveMarketplacePost,
  cancelMarketplaceOrder,
  completeMarketplaceOrder,
  createMarketplaceCartOrder,
  createMarketplaceOrder,
  createMarketplacePost,
  createMomoPayment,
  createPayOsPayment,
  createPayPalPayment,
  createWalletWithdrawal,
  getMarketplacePost,
  getMyMarketplaceOrders,
  getMyMarketplacePosts,
  getMyWallet,
  getMyWalletTransactions,
  getMyWalletWithdrawals,
  getStoredSession,
  markMarketplaceOrderDelivered,
  markMarketplacePostSold,
  rejectMarketplaceOrder,
  searchMarketplacePosts,
  startMarketplaceConversation,
  startMarketplaceOrderConversation,
  updateMarketplacePost,
  uploadImages,
  type MarketplaceOrder,
  type MarketplacePost,
  type Wallet,
  type WalletTransaction,
  type WalletWithdrawal,
} from '../api'
import {
  MarketplaceListingType,
  MarketplaceOrderStatus,
  MarketplacePostStatus,
} from '../api/types'
import {
  DeferredMapBlock,
  exploreMapUrl,
  PageFrame,
  usePageFrameChromePortals,
} from '../components/chrome'
import { HomejiLoader } from "../components/HomejiLoader"
import { usePersistentLoad } from "../components/HomejiLoader.logic"
import { AddressAutocomplete, type PlaceResult } from '../components/map/AddressAutocomplete'
import { LocationPickerMap } from '../components/map/LocationPickerMap'
import { MapToast } from '../components/map/MapToast'
import { FoodMarketplaceView } from '../components/marketplace/food/FoodMarketplaceView'
import '../components/marketplace/food/FoodMarketplaceView.css'
import { MarketplaceSellFoodForm, type FoodFormData } from '../components/marketplace/food/MarketplaceSellFoodForm'
import { KitchenOrderBoard } from '../components/marketplace/food/KitchenOrderBoard'
import { QuantityStepper } from '../components/marketplace/food/QuantityStepper'
import { MarketplaceFilterPanel } from '../components/marketplace/MarketplaceFilterPanel'
import type { MarketplaceFilterValue } from '../components/marketplace/marketplaceFilterValue'
import { MarketplaceHeader, type WalletHeaderStatus } from '../components/marketplace/MarketplaceHeader'
import { MarketplaceSellerCatalog } from '../components/marketplace/MarketplaceSellerCatalog'
import {
  WalletPage,
  type DepositMethod,
} from '../components/marketplace/wallet/WalletPage'
import { MarketplaceLoadingSkeleton } from '../components/MarketplaceLoadingSkeleton'
import { useTabTransition } from '../components/motion/useTabTransition'
import { ChoicePicker } from '../components/ui/ChoicePicker'
import { useDialogFocus } from '../hooks/useDialogFocus'
import { useAuth } from '../contexts/AuthContext'
import { getErrorMessage } from '../lib/errors'
import { FOOD_PRESETS } from '../lib/foodPresets'
import { trackFunnelEvent } from '../lib/ga4'
import { isValidCoord, MAP_FOCUS_ZOOM } from '../lib/googleMaps'
import {
  FOOD_CATEGORIES,
  formatDate,
  formatPrice,
  marketplaceValueLabel,
  GOODS_CATEGORIES,
  MARKETPLACE_CATEGORIES,
  MARKETPLACE_CONDITIONS,
  marketplaceOrderStatusLabel,
  marketplacePostStatusLabel,
} from '../lib/labels'
import { getDeviceLocation } from '../lib/geolocation'
import { mapMessagesUrl } from '../lib/mapDeepLinks'
import { paymentWaitingUrl } from '../lib/paymentLifecycle'
import { isMomoWallet } from '../hooks/useMomoWallets'
import { catalogCategories, filterCatalog } from '../lib/marketplaceFilters'
import {
  primaryOf,
  resolveMarketplaceDestination,
  subscribeToMarketplaceTabRequests,
  takeMarketplaceTabRequest,
  type MarketplaceTab,
} from '../lib/marketplaceNavigation'
import { marketplaceOrderGroupKey } from '../lib/marketplaceOrderGroups'
import {
  marketplacePostsToSellerPins,
  type MarketplaceMapPin,
} from '../lib/marketplaceSellerPins'
import { marketplaceItemUrl, marketplaceStoreUrl } from '../lib/marketplaceSellers'
import {
  purchaseKindLabel,
  resolvePurchaseKinds,
  type PurchaseKind,
} from '../lib/purchaseCatalog'
import { announceSellerOrdersChanged, SELLER_ORDERS_SNAPSHOT } from '../lib/sellerOrderAlerts'
import { formatWalletAmount, parseWalletTab, readDepositReturn } from '../lib/walletMoney'
import { groupMarketplaceOrderRefunds } from '../lib/walletTransactionDisplay'
import { withdrawalAttempt } from '../lib/withdrawalRequest'
import { LiquidProgressLayer } from '../components/motion/LiquidProgressLayer'
import { useIsMobile } from '../mobile/useIsMobile'
import { MobileRoomCard } from '../mobile/listings/MobileRoomCard'
import { MobileDetailPage, MobileDetailSection } from '../mobile/detail/MobileDetailPage'
import './MarketplacePage.css'

const TAB_MOTION_ORDER: readonly MarketplaceTab[] = ['food', 'browse', 'purchases', 'mine', 'sell', 'sales', 'wallet']

const DEFAULT_LAT = 10.8706
const DEFAULT_LNG = 106.7974
/** Placeholder — API requires ≥1 media URL when no file selected. */
const DEFAULT_MEDIA = '/brand/homeji-logo2.png'
const MAX_MEDIA = 10
const MINIMUM_FOOD_CART_TOTAL = 25_000

type MediaDraft = {
  id: string
  file: File
  previewUrl: string
}

type MarketplaceCartItem = {
  postId: string
  sellerId: string
  sellerName: string
  sellerAddress: string
  title: string
  price: number
  unit: string
  quantity: number
  availableQuantity: number
  imageUrl: string | null
  preparationMinutes: number
}

type OrderStatusFilter = 'all' | MarketplaceOrderStatus

const ORDER_STATUS_FILTERS: { id: OrderStatusFilter; label: string }[] = [
  { id: 'all', label: 'Tất cả' },
  { id: MarketplaceOrderStatus.Requested, label: marketplaceOrderStatusLabel[MarketplaceOrderStatus.Requested] ?? 'Chờ xác nhận' },
  { id: MarketplaceOrderStatus.Accepted, label: marketplaceOrderStatusLabel[MarketplaceOrderStatus.Accepted] ?? 'Đã nhận' },
  { id: MarketplaceOrderStatus.Delivered, label: marketplaceOrderStatusLabel[MarketplaceOrderStatus.Delivered] ?? 'Đã giao' },
  { id: MarketplaceOrderStatus.Completed, label: marketplaceOrderStatusLabel[MarketplaceOrderStatus.Completed] ?? 'Hoàn tất' },
  { id: MarketplaceOrderStatus.Cancelled, label: marketplaceOrderStatusLabel[MarketplaceOrderStatus.Cancelled] ?? 'Đã hủy' },
  { id: MarketplaceOrderStatus.Rejected, label: marketplaceOrderStatusLabel[MarketplaceOrderStatus.Rejected] ?? 'Từ chối' },
  { id: MarketplaceOrderStatus.Expired, label: marketplaceOrderStatusLabel[MarketplaceOrderStatus.Expired] ?? 'Hết hạn' },
]

// Short labels so all four steps fit side by side on a 375px phone; the full status sits in the pill above.
const ORDER_STEPS = ["Chờ phản hồi", "Đã nhận đơn", "Đã giao", "Hoàn tất"] as const

type MarketplaceOrderGroup = {
  groupKey: string
  name: string
  role: string
  address: string
  orders: MarketplaceOrder[]
  status: MarketplaceOrder['status']
  createdAt: string
  pickupAt: string
  total: number
  isBuyer: boolean
  isSeller: boolean
}

function matchesOrderStatusFilter(
  group: MarketplaceOrderGroup,
  filter: OrderStatusFilter,
): boolean {
  if (filter === 'all') return true
  return group.status === filter
}

function formatOrderEta(group: MarketplaceOrderGroup): string {
  if (group.status === MarketplaceOrderStatus.Requested) {
    return 'Chờ người bán xác nhận'
  }

  if (group.status === MarketplaceOrderStatus.Delivered
      || (group.status === MarketplaceOrderStatus.Completed
        && group.orders.some((order) => !order.fundsReleasedAt))) {
    const releaseDueAt = group.orders[0]?.fundsReleaseDueAt
    return releaseDueAt
      ? `Tiền dự kiến về ví người bán lúc ${formatDate(releaseDueAt)}`
      : 'Tiền đang được giữ; chưa có thời điểm chuyển về ví người bán'
  }

  const pickupAt = new Date(group.pickupAt)
  const remainingMinutes = Math.ceil((pickupAt.getTime() - Date.now()) / 60_000)
  if (remainingMinutes <= 0) return `Dự kiến nhận: ${formatDate(group.pickupAt)}`
  if (remainingMinutes < 60) return `Dự kiến sẵn sàng sau ${remainingMinutes} phút`
  const hours = Math.floor(remainingMinutes / 60)
  const minutes = remainingMinutes % 60
  return `Dự kiến sẵn sàng sau ${hours} giờ${minutes ? ` ${minutes} phút` : ''}`
}

function orderProgressStep(status: MarketplaceOrder['status']): number | null {
  if (status === MarketplaceOrderStatus.Completed) return 4
  if (status === MarketplaceOrderStatus.Delivered) return 3
  if (status === MarketplaceOrderStatus.Accepted) return 2
  if (status === MarketplaceOrderStatus.Requested) return 1
  return null
}

type ResolvedPurchaseKind = PurchaseKind | 'mixed' | 'unknown'

function resolvedPurchaseKind(
  group: MarketplaceOrderGroup,
  kinds: Record<string, PurchaseKind>,
  failed: ReadonlySet<string>,
): ResolvedPurchaseKind | null {
  const ids = [...new Set(group.orders.map((order) => order.marketplacePostId))]
  if (ids.some((id) => !kinds[id] && !failed.has(id))) return null
  if (ids.some((id) => failed.has(id) || !kinds[id])) return 'unknown'
  const present = new Set(ids.map((id) => kinds[id]))
  if (present.size > 1) return 'mixed'
  return present.has('food') ? 'food' : 'goods'
}

type Props = {
  embedded?: boolean
  onPostsForMap?: (pins: MarketplaceMapPin[]) => void
  onFocusMap?: (loc: { lat: number; lng: number; zoom?: number }) => void
  selectedMarketplaceId?: string | null
  onSelectMarketplaceId?: (id: string | null) => void
  userLocation?: { lat: number; lng: number } | null
  onRequestLocation?: () => void
  locating?: boolean
  onCartOpenChange?: (open: boolean) => void
}

function postThumb(p: MarketplacePost): string | null {
  const url = p.mediaUrls?.find((u) => u && !u.endsWith('/vite.svg'))
  return url || null
}

function formatDistanceKm(distanceKm: number): string {
  const digits = distanceKm < 10 ? 1 : 0
  return `${new Intl.NumberFormat('vi-VN', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(distanceKm)} km`
}

function formatNearbyDistance(
  distanceKm: number | null,
  locating: boolean,
  hasUserLocation: boolean,
): string {
  if (distanceKm == null) {
    if (locating) return 'Đang định vị…'
    return hasUserLocation ? 'Chưa rõ khoảng cách' : 'Chưa có vị trí'
  }
  const limit = distanceKm <= 1 ? 1 : Math.ceil(distanceKm)
  return `< ${new Intl.NumberFormat('vi-VN').format(limit)} km`
}

function readCart(storageKey: string): MarketplaceCartItem[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(storageKey) ?? '[]') as MarketplaceCartItem[]
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item) =>
      item
      && typeof item.postId === 'string'
      && typeof item.sellerId === 'string'
      && typeof item.title === 'string'
      && Number.isFinite(item.price)
      && Number.isInteger(item.quantity)
      && item.quantity > 0,
    ).map((item) => ({
      ...item,
      preparationMinutes: Number.isFinite(item.preparationMinutes)
        ? Math.max(0, item.preparationMinutes)
        : 30,
    }))
  } catch {
    return []
  }
}

export function MarketplacePage({
  embedded = false,
  onPostsForMap,
  onFocusMap,
  selectedMarketplaceId: selectedMarketplaceIdProp = null,
  onSelectMarketplaceId,
  userLocation: userLocationProp = null,
  onRequestLocation: onRequestLocationProp,
  locating: locatingProp = false,
  onCartOpenChange,
}: Props) {
  const [internalLocation, setInternalLocation] = useState<{ lat: number; lng: number } | null>(null)
  const [internalLocating, setInternalLocating] = useState(false)
  const [quickControlsTarget, setQuickControlsTarget] = useState<HTMLDivElement | null>(null)
  const [locationNotice, setLocationNotice] = useState<string | null>(null)

  const userLocation = userLocationProp ?? internalLocation
  const locating = Boolean(locatingProp || internalLocating)

  const handleRequestLocation = useCallback(async () => {
    onRequestLocationProp?.()
    setInternalLocating(true)
    setLocationNotice(null)
    try {
      const loc = await getDeviceLocation({ fast: true })
      setInternalLocation({ lat: loc.lat, lng: loc.lng })
      setLocationNotice(null)
    } catch (err) {
      console.warn('Geolocation unavailable, falling back to university coordinates:', err)
      setInternalLocation({ lat: DEFAULT_LAT, lng: DEFAULT_LNG })
      setLocationNotice('Khu đô thị ĐHQG TP.HCM / Thủ Đức')
    } finally {
      setInternalLocating(false)
    }
  }, [onRequestLocationProp])
  const { profile, needsProfileSetup, isLoading: authLoading } = useAuth()
  const withdrawalSubmitting = useRef(false)
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const selectedMarketplaceId = searchParams.get('seller')?.trim() || selectedMarketplaceIdProp
  const storePageValue = Number(searchParams.get('storePage') ?? '1')
  const storePage = Number.isSafeInteger(storePageValue) && storePageValue > 0 ? storePageValue : 1
  const requestedItemId = searchParams.get('item')
  const myUserId = profile?.id ?? getStoredSession()?.userId ?? null
  const cartStorageKey = `homeji:marketplace-cart:v1:${myUserId ?? 'guest'}`

  const isMobile = useIsMobile()
  const [tab, setTab] = useState<MarketplaceTab>(() => {
    const params = new URLSearchParams(window.location.search)
    const fromUrl = resolveMarketplaceDestination(params).tab
    if (fromUrl) return fromUrl
    return takeMarketplaceTabRequest('food')
  })
  const tabPanelRef = useTabTransition(tab, TAB_MOTION_ORDER, tab === 'food' ? '.food-catalog, .food-rail-desktop' : undefined)
  const [posts, setPosts] = useState<MarketplacePost[]>([])
  const [detailPostState, setDetailPost] = useState<MarketplacePost | null>(null)
  const detailPost = detailPostState?.id === requestedItemId ? detailPostState : null
  const productDialogRef = useRef<HTMLElement>(null)
  useDialogFocus(Boolean(detailPost), productDialogRef)
  const [purchaseConfirmation, setPurchaseConfirmation] = useState<string | null>(null)
  const confirmItemPurchase = requestedItemId !== null && purchaseConfirmation === requestedItemId
  const singlePurchaseLock = useRef(false)
  const closeProductDetails = () => {
    setDetailPost(null)
    setPurchaseConfirmation(null)
    if (searchParams.has('item')) {
      const params = new URLSearchParams(searchParams)
      params.delete('item')
      setSearchParams(params, { replace: true })
    }
  }


  const [orders, setOrders] = useState<MarketplaceOrder[]>([])
  useEffect(() => {
    if (tab !== 'sales' || !myUserId) return
    const sync = (event: Event) => {
      const payload = (event as CustomEvent<{ ownerId: string; orders: MarketplaceOrder[] }>).detail
      if (payload?.ownerId === myUserId && Array.isArray(payload.orders)) setOrders(payload.orders)
    }
    window.addEventListener(SELLER_ORDERS_SNAPSHOT, sync)
    return () => window.removeEventListener(SELLER_ORDERS_SNAPSHOT, sync)
  }, [tab, myUserId])
  const [categorySelection, setCategorySelection] = useState({ tab, value: '' })
  const category = categorySelection.tab === tab ? categorySelection.value : ''
  const setCategory = (value: string) => setCategorySelection({ tab, value })
  const [kindFilter, setKindFilter] = useState('')
  const [postStatusFilter, setPostStatusFilter] = useState('')
  const [priceFilter, setPriceFilter] = useState('')
  const [catalogSort, setCatalogSort] = useState('default')
  const [actionError, setActionError] = useState('')
  const [actionMsg, setActionMsg] = useState('')
  useEffect(() => {
    if (!requestedItemId) return
    let active = true
    void getMarketplacePost(requestedItemId).then(post => {
      if (active && (!selectedMarketplaceId || post.sellerId === selectedMarketplaceId)) setDetailPost(post)
    }).catch(err => { if (active) setActionError(getErrorMessage(err, 'Chưa mở được sản phẩm. Thử lại từ cửa hàng.')) })
    return () => { active = false }
  }, [requestedItemId, selectedMarketplaceId])
  const [orderingPostId, setOrderingPostId] = useState<string | null>(null)
  const [contactingPostId, setContactingPostId] = useState<string | null>(null)
  const [purchaseReceipt, setPurchaseReceipt] = useState<{ message: string; orderId: string } | null>(null)
  const [purchaseKinds, setPurchaseKinds] = useState<Record<string, PurchaseKind>>({})
  const [purchaseKindFailures, setPurchaseKindFailures] = useState<string[]>([])
  const purchaseKindAttempts = useRef(new Set<string>())

  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [price, setPrice] = useState('')
  const [condition, setCondition] = useState<string>(MARKETPLACE_CONDITIONS[2])
  const [sellCategory, setSellCategory] = useState<string>('Cơm nhà')
  const [address, setAddress] = useState('')
  const [latitude, setLatitude] = useState('')
  const [longitude, setLongitude] = useState('')
  const [mapPickerOpen, setMapPickerOpen] = useState(false)
  const [mediaFiles, setMediaFiles] = useState<MediaDraft[]>([])
  const [uploading, setUploading] = useState(false)
  const [listingType, setListingType] = useState<MarketplaceListingType>(MarketplaceListingType.Food)
  const [availableQuantity, setAvailableQuantity] = useState('10')
  const [unit, setUnit] = useState('phần')
  const [preparationMinutes, setPreparationMinutes] = useState('20')
  const [foodEstimatedCost, setFoodEstimatedCost] = useState<number | undefined>(undefined)
  const [foodDailyQuota, setFoodDailyQuota] = useState<number | undefined>(undefined)
  const [foodFreshnessBadge, setFoodFreshnessBadge] = useState<string | undefined>(undefined)
  const [foodAllergenAlerts, setFoodAllergenAlerts] = useState<string | undefined>(undefined)
  const [foodIsSamplePhoto, setFoodIsSamplePhoto] = useState<boolean>(false)
  const [presetImageUrl, setPresetImageUrl] = useState('')
  const [existingMediaUrls, setExistingMediaUrls] = useState<string[]>([])
  const [orderQuantities, setOrderQuantities] = useState<Record<string, number>>({})
  const [cartItems, setCartItems] = useState<MarketplaceCartItem[]>(() => readCart(cartStorageKey))
  const [loadedCartKey, setLoadedCartKey] = useState(cartStorageKey)
  // Reload before committing effects for a different cart owner.
  if (loadedCartKey !== cartStorageKey) {
    setCartItems(readCart(cartStorageKey))
    setLoadedCartKey(cartStorageKey)
  }
  const [cartOpen, setCartOpen] = useState(false)
  const [cartBusy, setCartBusy] = useState(false)
  const [foodVoucher, setFoodVoucher] = useState<VoucherSelection | null>(null)
  const [checkoutConfirmationOpen, setCheckoutConfirmationOpen] = useState(false)
  const checkoutDialogRef = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = checkoutDialogRef.current
    if (!dialog || !checkoutConfirmationOpen || tab !== 'food') return
    dialog.showModal()
    return () => dialog.close()
  }, [checkoutConfirmationOpen, tab])
  const cartTotal = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.price * item.quantity, 0),
    [cartItems],
  )
  const [cartNote, setCartNote] = useState('')
  const [fulfillmentMode, setFulfillmentMode] = useState<'pickup' | 'delivery'>('pickup')
  const [recipientName, setRecipientName] = useState('')
  const [recipientPhone, setRecipientPhone] = useState('')
  const [deliveryAddress, setDeliveryAddress] = useState('')
  const [orderGroupBusy, setOrderGroupBusy] = useState('')
  const [inventoryBusy, setInventoryBusy] = useState(false)
  const inventoryActionLock = useRef(false)
  const [orderStatusFilter, setOrderStatusFilter] = useState<OrderStatusFilter>('all')
  const [editingPostId, setEditingPostId] = useState<string | null>(null)
  const handledMarketplaceSelectionRef = useRef<string | null>(null)
  const [wallet, setWallet] = useState<Wallet | null>(null)
  const [walletHeaderStatus, setWalletHeaderStatus] = useState<WalletHeaderStatus>('loading')
  const [walletTransactions, setWalletTransactions] = useState<WalletTransaction[]>([])
  const [withdrawals, setWithdrawals] = useState<WalletWithdrawal[]>([])
  const [withdrawalsUnavailable, setWithdrawalsUnavailable] = useState(false)
  const [walletBusy, setWalletBusy] = useState('')
  const walletTab = parseWalletTab(searchParams.get('wallet')) ?? 'deposit'

  const setWalletTab = useCallback((next: 'deposit' | 'withdraw' | 'history') => {
    const params = new URLSearchParams(searchParams)
    if (!params.get('section')) params.set('section', 'marketplace')
    params.set('wallet', next)
    setSearchParams(params, { replace: true })
  }, [searchParams, setSearchParams])

  const isWalletPage = tab === 'wallet'
  useEffect(() => {
    // The wallet route owns its fresh balance load; only other tabs need this header request.
    if (!myUserId || isWalletPage) return
    let active = true
    void getMyWallet()
      .then((next) => {
        if (!active) return
        setWallet(next)
        setWalletHeaderStatus('ready')
      })
      .catch(() => {
        if (!active) return
        setWalletHeaderStatus((current) => (current === 'ready' ? 'ready' : 'error'))
      })
    return () => {
      active = false
    }
  }, [myUserId, isWalletPage])

  const keyword = searchParams.get('q') ?? ''
  const destination = resolveMarketplaceDestination(searchParams)
  const [previousSearch, setPreviousSearch] = useState(searchParams.toString())
  if (previousSearch !== searchParams.toString()) {
    setPreviousSearch(searchParams.toString())
    setTab(destination.tab ?? 'food')
  }

  useEffect(() => {
    const id = searchParams.get('notificationOrder')
    const order = id && orders.find(order => order.id === id)
    if (!order || !myUserId) return
    const seller = order.sellerId === myUserId
    const params = new URLSearchParams(searchParams)
    params.set('market', seller ? 'sales' : 'purchases')
    params.delete('notificationOrder')
    params.delete('purchase')
    params.set(seller ? 'sale' : 'purchase', order.id)
    setSearchParams(params, { replace: true })
  }, [orders, myUserId, searchParams, setSearchParams])

  const openLeaf = useCallback((next: MarketplaceTab, options?: { replace?: boolean; purchaseId?: string }) => {
    if (next === 'food' || next === 'browse') onSelectMarketplaceId?.(null)
    setTab(next)
    const params = new URLSearchParams(searchParams)
    if (!params.get('section')) params.set('section', 'marketplace')
    const nextPurchase = next === 'purchases' ? (options?.purchaseId ?? '') : ''
    params.delete('seller'); params.delete('item'); params.delete('storePage')
    const unchanged = !searchParams.has('seller') && !searchParams.has('item') && params.get('market') === next
      && !params.has('notificationOrder')
      && !params.get('order')
      && !params.get('side')
      && !params.get('role')
      && (params.get('purchase') ?? '') === nextPurchase
      && (next === 'wallet'
        ? Boolean(parseWalletTab(params.get('wallet')))
        : !params.get('wallet'))
    if (unchanged) return
    params.set('market', next)
    params.delete('notificationOrder')
    params.delete('order')
    params.delete('side')
    params.delete('role')
    if (nextPurchase) params.set('purchase', nextPurchase)
    else params.delete('purchase')
    if (next === 'wallet') params.set('wallet', parseWalletTab(params.get('wallet')) ?? 'deposit')
    else params.delete('wallet')
    setSearchParams(params, { replace: options?.replace ?? false })
  }, [onSelectMarketplaceId, searchParams, setSearchParams])

  useEffect(() => subscribeToMarketplaceTabRequests((next) => openLeaf(next)), [openLeaf])

  useEffect(() => {
    if (!destination.legacy || !destination.tab) return
    const params = new URLSearchParams(searchParams)
    if (!params.get('section')) params.set('section', 'marketplace')
    params.set('market', destination.tab)
    params.delete('order')
    params.delete('side')
    params.delete('role')
    setSearchParams(params, { replace: true })
  }, [destination.legacy, destination.tab, searchParams, setSearchParams])

  useEffect(() => {
    if (tab !== 'wallet') return
    // Read the live URL: right after a tab click the router can still hand us the previous
    // search params, and rewriting from them reverted the click (the Ví tab needed two taps).
    const params = new URLSearchParams(window.location.search)
    const market = params.get('market')
    if (market && market !== 'wallet') return
    const current = params.get('wallet')
    const parsed = parseWalletTab(current)
    if (parsed && current === parsed) return
    if (!params.get('section')) params.set('section', 'marketplace')
    params.set('wallet', parsed ?? 'deposit')
    setSearchParams(params, { replace: true })
  }, [tab, searchParams, setSearchParams])

  useEffect(() => {
    if (!myUserId) return
    let active = true
    const refreshOrders = () => {
      void getMyMarketplaceOrders()
        .then((nextOrders) => {
          if (active) setOrders(nextOrders)
        })
        .catch(() => undefined)
    }
    refreshOrders()
    const intervalId = window.setInterval(refreshOrders, 30_000)
    return () => {
      active = false
      window.clearInterval(intervalId)
    }
  }, [myUserId])

  useEffect(() => {
    if (tab !== 'purchases' || !myUserId) return
    const ids = [...new Set(
      orders.filter((order) => order.buyerId === myUserId).map((order) => order.marketplacePostId),
    )]
    const missing = ids.filter((id) => !purchaseKindAttempts.current.has(id))
    if (missing.length === 0) return
    let cancelled = false
    void resolvePurchaseKinds(missing).then((result) => {
      if (cancelled) return
      for (const postId of missing) purchaseKindAttempts.current.add(postId)
      setPurchaseKinds((current) => ({ ...current, ...result.kinds }))
      if (result.failedIds.length > 0) {
        setPurchaseKindFailures((current) => [...new Set([...current, ...result.failedIds])])
      }
    }).catch(() => {
      if (cancelled) return
      for (const postId of missing) purchaseKindAttempts.current.add(postId)
      setPurchaseKindFailures((current) => [...new Set([...current, ...missing])])
    })
    return () => {
      cancelled = true
    }
  }, [tab, orders, myUserId])

  useEffect(() => {
    if (loadedCartKey !== cartStorageKey || (authLoading && !myUserId)) return
    localStorage.setItem(cartStorageKey, JSON.stringify(cartItems))
  }, [cartItems, cartStorageKey, loadedCartKey, authLoading, myUserId])

  useEffect(() => {
    if (!cartOpen) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !cartBusy && !checkoutConfirmationOpen) setCartOpen(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [cartBusy, cartOpen, checkoutConfirmationOpen])

  useEffect(() => {
    onCartOpenChange?.(cartOpen)
  }, [cartOpen, onCartOpenChange])

  useEffect(() => () => onCartOpenChange?.(false), [onCartOpenChange])


  const isMine = useCallback(
    (p: MarketplacePost) => Boolean(myUserId && p.sellerId === myUserId),
    [myUserId],
  )

  const browsePosts = useMemo(
    () =>
      posts.filter(
        (p) =>
          !isMine(p) &&
          (p.status === MarketplacePostStatus.Active || p.status == null),
      ),
    [posts, isMine],
  )

  const myPosts = useMemo(() => posts.filter((p) => isMine(p)), [posts, isMine])
  const sellerLocationPost = useMemo(() => [...myPosts].filter(post => post.id !== editingPostId).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))[0] ?? null, [myPosts, editingPostId])
  const sellingAddress = sellerLocationPost?.address ?? address
  const latNum = sellerLocationPost?.latitude ?? (latitude.trim() ? Number(latitude) : Number.NaN)
  const lngNum = sellerLocationPost?.longitude ?? (longitude.trim() ? Number(longitude) : Number.NaN)

  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('seller')) return
    if (!selectedMarketplaceId) {
      handledMarketplaceSelectionRef.current = null
      return
    }
    if (
      posts.length === 0 ||
      handledMarketplaceSelectionRef.current === selectedMarketplaceId
    ) return
    const sellerPosts = posts.filter(
      (post) =>
        post.sellerId === selectedMarketplaceId &&
        (post.status === MarketplacePostStatus.Active || post.status == null),
    )
    const nextTab = sellerPosts.some(
      (post) => post.listingType === MarketplaceListingType.Food,
    )
      ? 'food'
      : 'browse'
    setTab((current) => (current === nextTab ? current : nextTab))
    handledMarketplaceSelectionRef.current = selectedMarketplaceId
    const params = new URLSearchParams(window.location.search)
    if (params.get('market') === nextTab) return
    params.set('section', 'marketplace')
    params.set('market', nextTab)
    params.delete('wallet')
    params.delete('order')
    params.delete('side')
    params.delete('role')
    setSearchParams(params, { replace: true })
  }, [posts, selectedMarketplaceId, setSearchParams])

  useEffect(() => {
    return () => {
      for (const m of mediaFiles) URL.revokeObjectURL(m.previewUrl)
    }
    // Only revoke on unmount; drafts manage revoke on remove.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const addMediaFiles = (list: FileList | null) => {
    if (!list?.length) return
    setMediaFiles((prev) => {
      const room = MAX_MEDIA - prev.length
      if (room <= 0) return prev
      const next: MediaDraft[] = []
      for (const file of Array.from(list)) {
        if (next.length >= room) break
        if (!file.type.startsWith('image/')) continue
        next.push({
          id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 7)}`,
          file,
          previewUrl: URL.createObjectURL(file),
        })
      }
      return [...prev, ...next]
    })
  }

  const removeMedia = (id: string) => {
    setMediaFiles((prev) => {
      const target = prev.find((m) => m.id === id)
      if (target) URL.revokeObjectURL(target.previewUrl)
      return prev.filter((m) => m.id !== id)
    })
  }

  const inventoryRequest = useRef(0)
  const loadFn = useCallback(async () => {
    const requestId = ++inventoryRequest.current
    if (tab === 'wallet') {
      const nextWallet = await getMyWallet()
      if (requestId !== inventoryRequest.current) return
      setWallet(nextWallet)
      setWalletHeaderStatus('ready')
      return
    }
    if (tab === 'purchases' || tab === 'sales') {
      setOrders(await getMyMarketplaceOrders())
      return
    }
    if (tab === 'sell' || tab === 'mine') {
      const ownPosts = await getMyMarketplacePosts()
      if (requestId === inventoryRequest.current) setPosts(ownPosts)
      return
    }
    const list = await searchMarketplacePosts({
      sellerId: selectedMarketplaceId || undefined,
      page: selectedMarketplaceId ? storePage : undefined,
      keyword: keyword.trim() || undefined,
      category: category.trim() || undefined,
      minPrice: priceFilter === '100to500' ? 100_000 : priceFilter === 'over500' ? 500_001 : undefined,
      maxPrice: priceFilter === 'under100' ? 99_999 : priceFilter === '100to500' ? 500_000 : undefined,
      listingType:
        tab === 'food'
          ? MarketplaceListingType.Food
          : tab === 'browse'
            ? MarketplaceListingType.SecondHand
            : undefined,
      latitude: selectedMarketplaceId ? undefined : userLocation?.lat,
      longitude: selectedMarketplaceId ? undefined : userLocation?.lng,
      radiusKm: !selectedMarketplaceId && userLocation ? 50 : undefined,
      pageSize: 50,
    })
    if (requestId !== inventoryRequest.current) return
    setPosts(list)
    if (tab === 'browse' || tab === 'food') trackFunnelEvent('view_item_list', { item_category: 'marketplace' })

    if (tab === 'browse' || tab === 'food') {
      const forMap = list.filter(
        (p) =>
          isValidCoord(p.latitude, p.longitude) &&
          (p.status === MarketplacePostStatus.Active || p.status == null),
      )
      onPostsForMap?.(marketplacePostsToSellerPins(forMap))
    }
  }, [tab, keyword, category, priceFilter, onPostsForMap, userLocation, selectedMarketplaceId, storePage])

  const { showLoader, onIntroComplete, error, disrupted, reload: reloadMain } = usePersistentLoad(
    loadFn,
    [tab, keyword, category, priceFilter, myUserId, selectedMarketplaceId, storePage, userLocation?.lat, userLocation?.lng],
    { holdForIntro: false },
  )

  const walletDetailsRequest = useRef(0)
  const walletDetailsScope = useRef('')
  useLayoutEffect(() => {
    walletDetailsScope.current = isWalletPage ? myUserId ?? '' : ''
    return () => { walletDetailsScope.current = ''; walletDetailsRequest.current += 1 }
  }, [isWalletPage, myUserId])
  const loadWalletDetails = useCallback(async () => {
    const scope = walletDetailsScope.current
    if (!scope) return
    const requestId = ++walletDetailsRequest.current
    const [transactions, marketplaceOrders, withdrawalResult] = await Promise.all([
      getMyWalletTransactions(50),
      getMyMarketplaceOrders(),
      getMyWalletWithdrawals()
        .then((items) => ({ items, unavailable: false }))
        .catch(() => ({ items: [] as WalletWithdrawal[], unavailable: true })),
    ])
    if (requestId !== walletDetailsRequest.current || scope !== walletDetailsScope.current) return
    setWalletTransactions(transactions)
    setOrders(marketplaceOrders)
    setWithdrawals(withdrawalResult.items)
    setWithdrawalsUnavailable(withdrawalResult.unavailable)
  }, [])
  const { showLoader: walletDetailsLoading, error: walletDetailsError, reload: reloadWalletDetails } = usePersistentLoad(
    loadWalletDetails,
    [myUserId],
    { enabled: isWalletPage, holdForIntro: false },
  )
  // Existing purchase/withdrawal refreshes still refresh both balance and ledger.
  const reload = useCallback(async () => {
    await Promise.all([reloadMain(), ...(isWalletPage ? [reloadWalletDetails()] : [])])
  }, [isWalletPage, reloadMain, reloadWalletDetails])

  const depositReturn = readDepositReturn(searchParams)
  const refreshedGatewayReturn = useRef(false)
  useEffect(() => {
    if (tab !== 'wallet' || depositReturn !== 'processing' || refreshedGatewayReturn.current) return
    refreshedGatewayReturn.current = true
    void reload()
  }, [tab, depositReturn, reload])

  const [hiddenLoadError, setHiddenLoadError] = useState('')

  const toastMessage =
    actionError ||
    actionMsg ||
    (error && !disrupted && error !== hiddenLoadError ? error : '') ||
    null
  const toastTone = actionMsg && !actionError ? 'success' : 'error'

  useEffect(() => {
    if (!toastMessage) return
    const timer = window.setTimeout(() => {
      setActionMsg('')
      setActionError('')
      if (error && !disrupted) setHiddenLoadError(error)
    }, 5000)
    return () => window.clearTimeout(timer)
  }, [toastMessage, error, disrupted])

  const handlePlaceSelect = (place: PlaceResult) => {
    setAddress(place.address)
    setLatitude(String(place.lat))
    setLongitude(String(place.lng))
  }

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    setActionError('')
    setActionMsg('')
    if (!sellingAddress.trim()) {
      setActionError('Nhập địa chỉ bán đồ.')
      return
    }
    if (!isValidCoord(latNum, lngNum)) {
      setActionError('Chọn vị trí trên bản đồ hoặc gợi ý địa chỉ.')
      return
    }
    try {
      setUploading(true)
      let urls: string[] = presetImageUrl ? [presetImageUrl] : existingMediaUrls.length ? existingMediaUrls : [DEFAULT_MEDIA]
      if (mediaFiles.length > 0) {
        const uploaded = await uploadImages(
          mediaFiles.map((m) => m.file),
          'marketplace',
        )
        urls = uploaded.map((u) => u.url).filter(Boolean)
        if (urls.length === 0) {
          setActionError('Chưa tải ảnh lên được. Hãy thử lại.')
          return
        }
      }
      if (listingType === MarketplaceListingType.Food && urls[0] === DEFAULT_MEDIA) {
        setActionError('Chọn ảnh món thật hoặc một ảnh mẫu có giấy phép trước khi đăng.')
        return
      }
      const createdOrUpdated = editingPostId
        ? await updateMarketplacePost(editingPostId, {
          title,
          description,
          price: Number(price) || 0,
          condition,
          category: sellCategory,
          address: sellingAddress.trim(),
          latitude: latNum,
          longitude: lngNum,
          mediaUrls: urls,
          listingType,
          availableQuantity: Number(availableQuantity) || 1,
          unit: unit.trim() || 'phần',
          preparationMinutes:
            listingType === MarketplaceListingType.Food ? Number(preparationMinutes) || 0 : null,
        })
        : await createMarketplacePost({
          title,
          description,
          price: Number(price) || 0,
          condition,
          category: sellCategory,
          address: sellingAddress.trim(),
          latitude: latNum,
          longitude: lngNum,
          mediaUrls: urls,
          listingType,
          availableQuantity: Number(availableQuantity) || 1,
          unit: unit.trim() || 'phần',
          preparationMinutes:
            listingType === MarketplaceListingType.Food ? Number(preparationMinutes) || 0 : null,
        })
      if (editingPostId) {
        setEditingPostId(null)
        setActionMsg('Đã cập nhật tin.')
        setTitle('')
        setDescription('')
        setPrice('')
        setPresetImageUrl('')
        for (const m of mediaFiles) URL.revokeObjectURL(m.previewUrl)
        setMediaFiles([])
        openLeaf('mine')
        void reload()
        return
      }
      const destinationTab = createdOrUpdated.listingType === MarketplaceListingType.Food
        ? 'food'
        : 'browse'
      setActionMsg(
        destinationTab === 'food'
          ? 'Đã đăng món ăn — tin được chuyển vào “Đồ ăn”.'
          : 'Đã đăng vật dụng — tin được chuyển vào “Đồ cũ”.',
      )
      setTitle('')
      setDescription('')
      setPrice('')
      setPresetImageUrl('')
      for (const m of mediaFiles) URL.revokeObjectURL(m.previewUrl)
      setMediaFiles([])
      openLeaf(destinationTab)
      void reload()
      onFocusMap?.({ lat: latNum, lng: lngNum, zoom: MAP_FOCUS_ZOOM })
    } catch (err) {
      setActionError(getErrorMessage(err, 'Chưa đăng được tin. Vui lòng thử lại.'))
    } finally {
      setUploading(false)
    }
  }

  const updateInventoryStatus = async (postId: string, action: 'sold' | 'archive') => {
    if (inventoryActionLock.current) return
    inventoryActionLock.current = true
    setInventoryBusy(true)
    setActionError('')
    setActionMsg('')
    try {
      await (action === 'sold' ? markMarketplacePostSold(postId) : archiveMarketplacePost(postId))
      await reload()
      setActionMsg(action === 'sold' ? 'Đã đánh dấu tin đã bán.' : 'Đã ẩn tin.')
    } catch (error) {
      setActionError(getErrorMessage(error, 'Không cập nhật được trạng thái tin. Vui lòng thử lại.'))
    } finally {
      inventoryActionLock.current = false
      setInventoryBusy(false)
    }
  }

  const refreshPurchaseBalance = () => {
    setWalletHeaderStatus('loading')
    return getMyWallet().then(fresh => { setWallet(fresh); setWalletHeaderStatus('ready') })
      .catch(() => { setWallet(null); setWalletHeaderStatus('error') })
  }

  const rememberCreatedPurchase = async (orderId: string, message: string) => {
    setPurchaseReceipt({ message, orderId })
    if (myUserId) announceSellerOrdersChanged(myUserId)
    void refreshPurchaseBalance()
    try {
      setOrders(await getMyMarketplaceOrders())
    } catch {
      setActionError('Đơn đã tạo, nhưng danh sách Đơn mua chưa tải lại. Mở Đơn mua để thử lại.')
    }
  }

  const handleOrder = async (post: MarketplacePost) => {
    if (singlePurchaseLock.current || orderingPostId) return false
    singlePurchaseLock.current = true
    setOrderingPostId(post.id)
    setActionError('')
    try {
      const pickupAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
      const quantity = orderQuantities[post.id] ?? 1
      const created = await createMarketplaceOrder(post.id, {
        pickupAt,
        pickupAddress: 'Thỏa thuận khi chat',
        note: 'Đặt từ bản đồ Homeji',
        quantity,
      })
      await rememberCreatedPurchase(created.id, 'Đã gửi yêu cầu mua.')
      return true
    } catch (err) {
      setActionError(getErrorMessage(err, 'Chưa đặt mua được. Vui lòng thử lại.'))
      return false
    } finally {
      singlePurchaseLock.current = false
      setOrderingPostId(null)
    }
  }

  const startWalletTopUp = async (amount: number, method: DepositMethod) => {
    if (needsProfileSetup) return { ok: false as const, message: 'Lưu Thông tin cơ bản trong Hồ sơ trước khi nạp tiền. Dùng nút Bổ sung thông tin tài khoản ở đầu trang.' }
    setWalletBusy(method)
    try {
      if (method === 'paypal') {
        const result = await createPayPalPayment(amount, 'Nạp ví Homeji')
        void navigate(paymentWaitingUrl(result.paymentId))
        return { ok: true as const }
      }
      if (isMomoWallet(method)) {
        const result = await createMomoPayment(amount, 'Nạp ví Homeji', method)
        void navigate(paymentWaitingUrl(result.paymentId))
        return { ok: true as const }
      }
      let url: string | null | undefined
      if (method === 'momo') {
        const result = await createMomoPayment(amount, 'Nạp ví Homeji')
        url = result.payUrl ?? result.deeplink ?? result.qrCodeUrl
      } else {
        const result = await createPayOsPayment(amount, 'Nạp ví Homeji')
        url = result.checkoutUrl
      }
      if (!url) throw new Error('Cổng thanh toán chưa trả về đường dẫn thanh toán.')
      window.open(url, '_blank', 'noopener,noreferrer')
      return { ok: true as const }
    } catch (err) {
      return { ok: false as const, message: getErrorMessage(err, 'Không tạo được giao dịch nạp số dư') }
    } finally {
      setWalletBusy('')
    }
  }

  const addToCart = async (post: MarketplacePost) => {
    const quantity = orderQuantities[post.id] ?? 1
    const currentSellerId = cartItems[0]?.sellerId
    if (currentSellerId && currentSellerId !== post.sellerId) {
      const replaceCart = await confirmDialog({ title: 'Đổi sang bếp khác?', message: 'Giỏ hàng đang có món của một bếp khác. Món cũ sẽ bị xóa khỏi giỏ.', confirmLabel: 'Xóa giỏ cũ và thêm món' })
      if (!replaceCart) return
    }

    setCartItems((current) => {
      const sameSellerItems = currentSellerId && currentSellerId !== post.sellerId ? [] : current
      const existing = sameSellerItems.find((item) => item.postId === post.id)
      if (existing) {
        return sameSellerItems.map((item) => item.postId === post.id
          ? {
              ...item,
              quantity: Math.min(item.availableQuantity, item.quantity + quantity),
            }
          : item)
      }

      return [...sameSellerItems, {
        postId: post.id,
        sellerId: post.sellerId,
        sellerName: post.sellerDisplayName || 'Bếp Homeji',
        sellerAddress: post.address,
        title: post.title,
        price: post.price,
        unit: post.unit,
        quantity,
        availableQuantity: post.availableQuantity,
        imageUrl: postThumb(post),
        preparationMinutes: post.preparationMinutes ?? 30,
      }]
    })
    setOrderQuantities((current) => ({ ...current, [post.id]: 1 }))
    setActionError('')
    setActionMsg(`Đã thêm ${post.title} vào giỏ.`)
    trackFunnelEvent('add_to_cart', { item_category: 'marketplace' })
  }

  const updateCartQuantity = (postId: string, quantity: number) => {
    setCartItems((current) => current.map((item) => item.postId === postId
      ? { ...item, quantity: Math.max(1, Math.min(item.availableQuantity, quantity)) }
      : item))
  }

  const removeFromCart = (post: MarketplacePost) => {
    setCartItems((current) => current.filter((item) => item.postId !== post.id))
    setActionError('')
    setActionMsg(`Đã xóa ${post.title} khỏi giỏ.`)
  }

  const checkoutCart = async () => {
    if (!checkoutConfirmationOpen || tab !== 'food' || foodVoucher?.pending) return
    if (cartItems.length === 0 || cartBusy) return
    if (fulfillmentMode === 'delivery') {
      const cleanName = recipientName.trim()
      const cleanPhone = recipientPhone.trim()
      const cleanAddress = deliveryAddress.trim()
      if (!cleanName || !cleanPhone || !cleanAddress) {
        setActionError('Vui lòng điền đầy đủ họ tên, số điện thoại và phòng KTX để bếp giao tận nơi.')
        return
      }
    }
    trackFunnelEvent('begin_checkout', { item_category: 'marketplace' })
    setCartBusy(true)
    setActionError('')
    try {
      const estimatedPreparationMinutes = Math.max(
        10,
        ...cartItems.map((item) => item.preparationMinutes),
      )
      const created = await createMarketplaceCartOrder({
        voucherId: foodVoucher?.amount === cartTotal ? foodVoucher.id : undefined,
        items: cartItems.map((item) => ({ postId: item.postId, quantity: item.quantity })),
        pickupAt: new Date(Date.now() + estimatedPreparationMinutes * 60 * 1000).toISOString(),
        pickupAddress: cartItems[0]?.sellerAddress || 'Nhận tại bếp Homeji',
        note: cartNote.trim() || 'Đặt từ giỏ hàng Homeji',
        fulfillment: fulfillmentMode === 'delivery' ? {
          mode: 1,
          delivery: {
            recipientName: recipientName.trim() || 'Sinh viên Homeji',
            recipientPhone: recipientPhone.trim() || '0900000000',
            address: deliveryAddress.trim() || cartItems[0]?.sellerAddress || 'KTX ĐHQG',
            latitude: 10.8805,
            longitude: 106.7820,
          },
        } : {
          mode: 0,
        },
      })
      const createdOrder = created[0]
      if (!createdOrder) {
        setActionError('Máy chủ chưa trả về đơn vừa tạo.')
        return
      }
      const itemCount = cartItems.reduce((sum, item) => sum + item.quantity, 0)
      setCartItems([])
      setFoodVoucher(null)
      setCartNote('')
      setCartOpen(false)
      setCheckoutConfirmationOpen(false)
      await rememberCreatedPurchase(createdOrder.id, `Đã gửi yêu cầu mua ${itemCount} món. Người bán có thể nhận hoặc từ chối; bạn sẽ được hoàn tiền nếu yêu cầu bị từ chối.`)
      await reload()
    } catch (err) {
      setActionError(getErrorMessage(err, 'Chưa thanh toán được giỏ hàng. Vui lòng thử lại.'))
    } finally {
      setCartBusy(false)
    }
  }

  const submitWithdrawal = async (input: {
    amount: number
    bankName: string
    accountNumber: string
    accountHolder: string
  }) => {
    if (withdrawalSubmitting.current) return { ok: false as const, message: 'Yêu cầu đang được xử lý.' }
    if (!wallet) return { ok: false as const, message: 'Chưa tải được số dư ví.' }
    withdrawalSubmitting.current = true
    const accessToken = getStoredSession()?.accessToken
    const reserve = wallet.minimumWithdrawalReserve ?? 20_000
    setWalletBusy('withdraw')
    try {
      const attempt = await withdrawalAttempt(wallet.userId, input)
      if (!accessToken || getStoredSession()?.accessToken !== accessToken) {
        return { ok: false as const, message: 'Phiên đăng nhập đã thay đổi. Vui lòng tải lại ví.' }
      }
      if (!attempt.reused && wallet.balance - input.amount < reserve) {
        attempt.complete()
        return {
          ok: false as const,
          message: `Ví phải còn tối thiểu ${formatWalletAmount(reserve)} sau khi rút.`,
        }
      }
      await createWalletWithdrawal({ ...input, requestId: attempt.requestId })
      attempt.complete()
      // Creation succeeded even if refreshing the screen fails afterwards.
      await reload().catch(() => setActionError('Yêu cầu rút tiền đã được nhận. Vui lòng tải lại số dư.'))
      return { ok: true as const }
    } catch (err) {
      return { ok: false as const, message: getErrorMessage(err, 'Không thể tạo yêu cầu rút tiền.') }
    } finally {
      withdrawalSubmitting.current = false
      setWalletBusy('')
    }
  }

  const showOnMap = (p: MarketplacePost) => {
    if (!isValidCoord(p.latitude, p.longitude)) return
    onSelectMarketplaceId?.(p.sellerId)
    if (onFocusMap) {
      onFocusMap({ lat: p.latitude, lng: p.longitude, zoom: MAP_FOCUS_ZOOM })
      return
    }
    navigate(exploreMapUrl())
  }

  const renderPostCard = (p: MarketplacePost, mode: 'browse' | 'mine') => {
    const thumb = postThumb(p)
    const mine = mode === 'mine'
    if (isMobile) {
      const own = mine || p.sellerId === profile?.id
      const facts = [marketplaceValueLabel(p.condition), p.distanceKm != null && !mine ? `cách ${formatDistanceKm(p.distanceKm)}` : p.address]
        .filter(Boolean).join(' · ')
      return (
        <MobileRoomCard
          key={p.id}
          id={`market:${p.id}`}
          photo={thumb}
          cloudinary={false}
          price={<>{formatPrice(p.price)}{p.unit ? <small> / {p.unit}</small> : null}</>}
          title={p.title}
          meta={facts}
          badge={mine && marketplacePostStatusLabel[p.status] ? <span className="m-room__pill">{marketplacePostStatusLabel[p.status]}</span> : undefined}
          to={marketplaceItemUrl(p)}
          actions={mine && p.status === MarketplacePostStatus.Active ? <>
            <button type="button" disabled={inventoryBusy} onClick={() => beginEdit(p)}>Chỉnh sửa</button>
            {p.listingType !== MarketplaceListingType.Food ? (
              <button type="button" disabled={inventoryBusy} onClick={() => void updateInventoryStatus(p.id, 'sold')}>Đã bán</button>
            ) : null}
            <button type="button" disabled={inventoryBusy} onClick={() => void updateInventoryStatus(p.id, 'archive')}>Ẩn tin</button>
          </> : !own && p.status === MarketplacePostStatus.Active ? (
            <button type="button" disabled={contactingPostId !== null} onClick={() => void contactAboutPost(p.id)}>
              {contactingPostId === p.id ? 'Đang mở…' : 'Nhắn người bán'}
            </button>
          ) : undefined}
        />
      )
    }
    return (
      <article
        key={p.id}
        className={`marketplace-card${!mine ? ' marketplace-product-row' : ''} marketplace-card--${mine ? 'mine' : 'browse'} map-motion-fade-up${
          selectedMarketplaceId === p.sellerId ? ' is-selected' : ''
        }`}
      >
        <div
          className="marketplace-card__main marketplace-card__main--clickable"
          role="button"
          tabIndex={0}
          aria-label={`Xem chi tiết: ${p.title}`}
          onClick={() => navigate(marketplaceItemUrl(p))}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              navigate(marketplaceItemUrl(p))
            }
          }}
        >
          {thumb ? (
            <div className="marketplace-product-photo"><img className="marketplace-card__thumb" src={thumb} alt={p.title} loading="lazy" /></div>
          ) : (
            <div className="marketplace-card__thumb marketplace-card__thumb--empty" aria-hidden>
              Đồ
            </div>
          )}
          <div className="marketplace-card__body">
            <div className="marketplace-card__meta-row">
              <span className={`marketplace-card__badge${mine ? ' is-mine' : ''}`}>
                {mine
                  ? 'Tin của tôi'
                  : p.listingType === MarketplaceListingType.Food
                    ? formatNearbyDistance(p.distanceKm, locating, Boolean(userLocation))
                    : marketplacePostStatusLabel[p.status] ?? p.category}
              </span>
              {mine ? (
                <span className="marketplace-card__status">
                  {marketplacePostStatusLabel[p.status] ?? p.category}
                </span>
              ) : null}
            </div>
            <h3 className="marketplace-card__title">{p.title}</h3>
            <p className="marketplace-card__price">
              {formatPrice(p.price)}{p.unit ? ` / ${p.unit}` : ''}
            </p>
            <p className="marketplace-card__info">
              {marketplaceValueLabel(p.condition)}
              {p.category ? ` · ${marketplaceValueLabel(p.category)}` : ''}
            </p>
            {p.listingType === MarketplaceListingType.Food ? (
              <p className="marketplace-card__info">
                Còn {p.availableQuantity} {p.unit}
                {p.preparationMinutes ? ` · Chuẩn bị khoảng ${p.preparationMinutes} phút` : ''}
              </p>
            ) : null}
            {!mine && p.distanceKm != null ? (
              <p
                className="marketplace-card__distance"
                title="Khoảng cách ước tính từ vị trí của bạn"
              >
                <span aria-hidden="true">◎</span>
                Cách bạn khoảng {formatDistanceKm(p.distanceKm)}
              </p>
            ) : null}
            {p.address ? <p className="marketplace-card__addr">{p.address}</p> : null}
            {!mine && p.sellerDisplayName ? (
              <p className="marketplace-card__seller">Người bán: {p.sellerDisplayName}</p>
            ) : null}
          </div>
        </div>
        <div className="marketplace-card__actions">
          {isValidCoord(p.latitude, p.longitude) ? (
            <button type="button" className="btn btn-ghost btn-sm btn-map-cta" onClick={() => showOnMap(p)}>
              Xem trên bản đồ
            </button>
          ) : null}
          {mine && p.status === MarketplacePostStatus.Active ? (
            <>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={inventoryBusy}
                onClick={() => beginEdit(p)}
              >
                Chỉnh sửa
              </button>
              {p.listingType !== MarketplaceListingType.Food ? (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={inventoryBusy}
                  onClick={() => void updateInventoryStatus(p.id, 'sold')}
                >
                  Đánh dấu đã bán
                </button>
              ) : null}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={inventoryBusy}
                onClick={() => void updateInventoryStatus(p.id, 'archive')}
              >
                Ẩn tin
              </button>
            </>
          ) : null}
          {!mine && p.sellerId !== profile?.id && p.status === MarketplacePostStatus.Active ? (
            <>
              <button type="button" className="btn btn-secondary btn-sm"
                disabled={contactingPostId !== null}
                onClick={() => void contactAboutPost(p.id)}>
                {contactingPostId === p.id ? 'Đang mở…' : 'Nhắn người bán'}
              </button>
              {p.listingType === MarketplaceListingType.Food ? (
                <label className="marketplace-quantity">
                  <span>Số lượng</span>
                  <MoneyInput

                    min={1}
                    max={p.availableQuantity}
                    value={orderQuantities[p.id] ?? 1}
                    onValueChange={value => setOrderQuantities((current) => ({
                      ...current,
                      [p.id]: Math.max(1, Math.min(p.availableQuantity, Number(value) || 1)),
                    }))}
                    aria-label={`Số lượng ${p.title}`}
                  />
                </label>
              ) : null}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={orderingPostId != null}
                onClick={() => navigate(marketplaceItemUrl(p))}
              >
                Xem và mua
              </button>
            </>
          ) : null}
        </div>
      </article>
    )
  }

  const categoriesForKind = useCallback((kindValue: string) => {
    const kind = tab === 'food' ? MarketplaceListingType.Food
      : tab === 'browse' ? MarketplaceListingType.SecondHand
        : kindValue ? Number(kindValue) : null
    const defaults = kind === MarketplaceListingType.Food ? FOOD_CATEGORIES
      : kind === MarketplaceListingType.SecondHand ? GOODS_CATEGORIES : MARKETPLACE_CATEGORIES
    return catalogCategories(tab === 'mine' ? myPosts : browsePosts, defaults, kind, category)
  }, [tab, myPosts, browsePosts, category])

  /** Loaded posts for the current tab before catalog filters (map seller selection applied). */
  const baseListForTab = useMemo(() => {
    const unfiltered = tab === 'mine'
      ? myPosts
      : tab === 'food'
        ? browsePosts.filter((post) => post.listingType === MarketplaceListingType.Food)
        : browsePosts.filter((post) => post.listingType !== MarketplaceListingType.Food)
    return selectedMarketplaceId && tab !== 'mine'
      ? unfiltered.filter((post) => post.sellerId === selectedMarketplaceId)
      : unfiltered
  }, [tab, myPosts, browsePosts, selectedMarketplaceId])

  const listForTab = useMemo(
    () => filterCatalog(baseListForTab, { keyword, category, kind: tab === 'mine' ? kindFilter : '', status: tab === 'mine' ? postStatusFilter : '', price: priceFilter, sort: catalogSort }),
    [tab, baseListForTab, keyword, category, kindFilter, postStatusFilter, priceFilter, catalogSort],
  )

  /** Count loaded posts that a staged panel selection would show (sorting does not change counts). */
  const countForFilters = useCallback((f: MarketplaceFilterValue) =>
    filterCatalog(baseListForTab, { keyword, category: f.category, kind: tab === 'mine' ? f.kind : '', status: tab === 'mine' ? f.status : '', price: f.price, sort: '' }).length,
  [baseListForTab, keyword, tab])

  const foodSellerGroups = useMemo(() => {
    if (tab !== 'food') return []
    const grouped = new Map<string, MarketplacePost[]>()
    for (const post of listForTab) {
      const current = grouped.get(post.sellerId) ?? []
      current.push(post)
      grouped.set(post.sellerId, current)
    }
    return Array.from(grouped.entries()).map(([sellerId, sellerPosts]) => ({
      sellerId,
      sellerName: sellerPosts[0]?.sellerDisplayName || 'Bếp Homeji',
      address: sellerPosts[0]?.address || '',
      distanceKm: sellerPosts.reduce<number | null>((nearest, post) => {
        if (post.distanceKm == null) return nearest
        return nearest == null ? post.distanceKm : Math.min(nearest, post.distanceKm)
      }, null),
      preparationMinutes: sellerPosts.reduce<number | null>((fastest, post) => {
        const minutes = post.preparationMinutes ?? 0
        if (minutes <= 0) return fastest
        return fastest == null ? minutes : Math.min(fastest, minutes)
      }, null),
      posts: sellerPosts,
      categoryHint: sellerPosts[0]?.category || 'Cơm nhà',
    }))
  }, [tab, listForTab])

  const foodKitchens = useMemo(
    () => foodSellerGroups.map((group) => ({
      sellerId: group.sellerId,
      sellerName: group.sellerName,
      address: group.address,
      distanceKm: group.distanceKm,
      preparationMinutes: group.preparationMinutes,
      postsCount: group.posts.length,
      categoryHint: group.categoryHint,
    })),
    [foodSellerGroups],
  )

  const locationPrimary = userLocation
    ? locationNotice
      ? 'Khu đô thị ĐHQG TP.HCM'
      : 'Vị trí hiện tại của bạn'
    : 'Chưa có vị trí của bạn'
  // A refused or failed lookup falls back to the ĐHQG area; say so instead of passing it off as theirs.
  const locationSecondary = userLocation
    ? locationNotice
      ? 'Chưa lấy được vị trí của bạn nên đang tạm tính khoảng cách từ đây. Bật quyền vị trí rồi bấm lại.'
      : 'Đang xếp bếp theo khoảng cách gần nhất'
    : locating
      ? 'Đang lấy vị trí…'
      : 'Bật định vị để xếp gần nhất'
  const cartItemCount = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.quantity, 0),
    [cartItems],
  )
  const displayedWalletTransactions = useMemo(
    () => groupMarketplaceOrderRefunds(walletTransactions, orders),
    [walletTransactions, orders],
  )

  const orderGroups = useMemo<MarketplaceOrderGroup[]>(() => {
    const grouped = new Map<string, MarketplaceOrder[]>()
    for (const order of orders) {
      const groupKey = marketplaceOrderGroupKey(order)
      const current = grouped.get(groupKey) ?? []
      current.push(order)
      grouped.set(groupKey, current)
    }
    return Array.from(grouped.entries()).map(([groupKey, groupedOrders]) => {
      const first = groupedOrders[0]!
      const iAmBuyer = first?.buyerId === myUserId
      return {
        groupKey,
        name: iAmBuyer
          ? first?.sellerDisplayName || 'Người bán Homeji'
          : first?.buyerDisplayName || 'Người mua Homeji',
        role: iAmBuyer ? 'Người bán' : 'Người mua',
        address: first?.sellerAddress || '',
        orders: groupedOrders,
        status: first.status,
        createdAt: first.createdAt,
        pickupAt: first.pickupAt,
        total: groupedOrders.reduce((sum, order) => sum + (order.buyerPaidAmount ?? order.agreedPrice), 0),
        isBuyer: iAmBuyer,
        isSeller: first?.sellerId === myUserId,
      }
    }).sort((left, right) =>
      new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime())
  }, [orders, myUserId])

  const buyingOrderGroups = useMemo(
    () => orderGroups.filter((group) => group.isBuyer),
    [orderGroups],
  )
  const sellingOrderGroups = useMemo(
    () => orderGroups.filter((group) => group.isSeller),
    [orderGroups],
  )
  const sellerActionCount = useMemo(
    () => sellingOrderGroups.filter(
      (group) => group.status === MarketplaceOrderStatus.Requested,
    ).length,
    [sellingOrderGroups],
  )
  const selectedOrderGroups = tab === 'sales' ? sellingOrderGroups : buyingOrderGroups
  const filteredOrderGroups = selectedOrderGroups.filter((group) =>
    group.orders.some(order => order.id === searchParams.get(tab === 'sales' ? 'sale' : 'purchase')) || matchesOrderStatusFilter(group, orderStatusFilter),
  )
  const purchaseFocusId = searchParams.get(tab === 'sales' ? 'sale' : 'purchase')
  const buyerPurchasePostIds = useMemo(() => {
    if (!myUserId) return [] as string[]
    return [...new Set(
      orders.filter((order) => order.buyerId === myUserId).map((order) => order.marketplacePostId),
    )]
  }, [orders, myUserId])
  const purchaseKindsReady = buyerPurchasePostIds.every((id) =>
    Boolean(purchaseKinds[id]) || purchaseKindFailures.includes(id))
  const failedPurchaseIdSet = useMemo(
    () => new Set(purchaseKindFailures),
    [purchaseKindFailures],
  )
  const purchaseBuckets = useMemo(() => {
    const food: MarketplaceOrderGroup[] = []
    const goods: MarketplaceOrderGroup[] = []
    const other: MarketplaceOrderGroup[] = []
    for (const group of filteredOrderGroups) {
      const kind = resolvedPurchaseKind(group, purchaseKinds, failedPurchaseIdSet)
      if (kind === 'food') food.push(group)
      else if (kind === 'goods') goods.push(group)
      else if (kind) other.push(group)
    }
    return { food, goods, other }
  }, [filteredOrderGroups, purchaseKinds, failedPurchaseIdSet])

  useEffect(() => {
    if (!['purchases', 'sales'].includes(tab) || !purchaseFocusId || (tab === 'purchases' && !purchaseKindsReady)) return
    document.querySelector('.marketplace-order-group.is-purchase-focus')
      ?.scrollIntoView({ block: 'nearest' })
  }, [tab, purchaseFocusId, purchaseKindsReady, orders, orderStatusFilter])

  const handleOrderGroupAction = async (
    groupKey: string,
    action: () => Promise<unknown>,
    successMessage: string,
  ) => {
    if (orderGroupBusy) return
    setOrderGroupBusy(groupKey)
    setActionError('')
    setActionMsg('')
    try {
      await action()
      setActionMsg(successMessage)
      if (myUserId) announceSellerOrdersChanged(myUserId)
      await reload()
    } catch (err) {
      setActionError(getErrorMessage(err, 'Không thể cập nhật đơn hàng'))
    } finally {
      setOrderGroupBusy('')
    }
  }
  const selectedFoodPreset = FOOD_PRESETS.find((preset) => preset.imageUrl === presetImageUrl)

  const beginEdit = (post: MarketplacePost) => {
    setEditingPostId(post.id)
    setListingType(post.listingType)
    setTitle(post.title)
    setDescription(post.description)
    setPrice(String(post.price))
    setCondition(post.condition)
    setSellCategory(post.category)
    setAddress(post.address)
    setLatitude(String(post.latitude))
    setLongitude(String(post.longitude))
    setAvailableQuantity(String(post.availableQuantity))
    setUnit(post.unit || 'phần')
    setPreparationMinutes(String(post.preparationMinutes ?? 0))
    setFoodEstimatedCost(post.estimatedCost ?? undefined)
    setFoodDailyQuota(post.dailyQuota ?? undefined)
    setFoodFreshnessBadge(post.freshnessBadge ?? undefined)
    setFoodAllergenAlerts(post.allergenAlerts ?? undefined)
    setFoodIsSamplePhoto(post.isSamplePhoto ?? false)
    setPresetImageUrl('')
    setExistingMediaUrls(post.mediaUrls ?? [])
    openLeaf('sell')
  }

  const contactAboutPost = async (postId: string, orderId?: string) => {
    if (contactingPostId !== null) return
    setContactingPostId(postId)
    setActionError('')
    try {
      const conversation = await (orderId ? startMarketplaceOrderConversation(orderId) : startMarketplaceConversation(postId))
      navigate(mapMessagesUrl(conversation.id))
    } catch (err) {
      setActionError(getErrorMessage(err, 'Không mở được cuộc trò chuyện'))
    } finally {
      setContactingPostId(null)
    }
  }

  const beginNewSale = () => {
    setEditingPostId(null)
    setExistingMediaUrls([])
    setTitle('')
    setDescription('')
    setPrice('')
    setFoodEstimatedCost(undefined)
    setFoodDailyQuota(undefined)
    setFoodFreshnessBadge(undefined)
    setFoodAllergenAlerts(undefined)
    setFoodIsSamplePhoto(false)
    setPresetImageUrl('')
    mediaFiles.forEach(media => URL.revokeObjectURL(media.previewUrl))
    setMediaFiles([])
    openLeaf('sell')
  }

  const sellAction = (
    <button
      type="button"
      className="btn btn-primary btn-sm"
      onClick={beginNewSale}
    >
      Đăng bán
    </button>
  )

  const catalogQuickControls = (<>
      {tab === 'browse' ? (
        <div className={`marketplace-distance-sort${userLocation ? ' is-active' : ''}`}>
          {userLocation ? (
            <span>{catalogSort === 'nearby' ? 'Xếp từ gần đến xa' : 'Trong phạm vi 50 km quanh bạn'}</span>
          ) : (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={locating}
              onClick={handleRequestLocation}
            >
              {locating ? 'Đang lấy vị trí…' : 'Dùng vị trí để xếp gần nhất'}
            </button>
          )}
        </div>
      ) : null}
  </>)

  const catalogToolbar = (
    <div className={`marketplace-toolbar marketplace-toolbar--panel${tab === 'mine' ? '' : ' marketplace-toolbar--inline'}`} aria-label="Bộ lọc">
      <MarketplaceFilterPanel
        value={{ category, price: priceFilter, sort: catalogSort, kind: tab === 'mine' ? kindFilter : '', status: tab === 'mine' ? postStatusFilter : '' }}
        onApply={(next) => {
          if (tab === 'mine') { setKindFilter(next.kind); setPostStatusFilter(next.status) }
          setCategory(next.category)
          setPriceFilter(next.price)
          setCatalogSort(next.sort)
        }}
        categoriesFor={categoriesForKind}
        countFor={countForFilters}
        unit={tab === 'food' ? 'món' : tab === 'browse' ? 'món đồ' : 'tin'}
        hasLocation={Boolean(userLocation)}
        mineOptions={tab === 'mine' ? {
          kinds: [{ value: '', label: 'Tất cả' }, { value: String(MarketplaceListingType.Food), label: 'Đồ ăn' }, { value: String(MarketplaceListingType.SecondHand), label: 'Đồ dùng' }],
          statuses: [{ value: '', label: 'Tất cả' }, ...Object.entries(marketplacePostStatusLabel).map(([value, label]) => ({ value, label }))],
        } : undefined}
      />

    </div>
  )

  const orderToolbar = isMobile ? (
    <div className="m-chips m-market-status" role="group" aria-label="Lọc trạng thái đơn">
      {ORDER_STATUS_FILTERS.map((item) => (
        <button key={item.id} type="button" className="m-chip" aria-pressed={orderStatusFilter === item.id}
          onClick={() => setOrderStatusFilter(item.id)}>
          {item.label}
        </button>
      ))}
    </div>
  ) : (
    <div className="marketplace-toolbar" aria-label="Lọc trạng thái đơn">
      <span className="marketplace-toolbar__label">Trạng thái</span>
      <div className="marketplace-status-filter" role="group">
        {ORDER_STATUS_FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={orderStatusFilter === item.id ? 'is-active' : ''}
            aria-pressed={orderStatusFilter === item.id}
            onClick={() => setOrderStatusFilter(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>
  )

  const mapCta = (
    <Link to={exploreMapUrl()} className="btn btn-secondary btn-sm btn-map-cta">
      Xem trên bản đồ
    </Link>
  )
  const frameActions =
    tab !== 'sell' ? (
      <>
        {mapCta}
        {sellAction}
      </>
    ) : (
      mapCta
    )
  const chromePortals = usePageFrameChromePortals({
    actions: frameActions,
  })

  const openWalletDeposit = () => openLeaf('wallet')

  const productQuantity = detailPost ? orderQuantities[detailPost.id] ?? 1 : 1
  const productTotal = detailPost ? detailPost.price * productQuantity : 0
  const productCanBuy = Boolean(detailPost) && detailPost?.sellerId !== profile?.id && detailPost?.status === MarketplacePostStatus.Active
  const mobileProduct = detailPost && isMobile ? (
          <MobileDetailPage
            titleId="marketplace-detail-title"
            title="Chi tiết sản phẩm"
            dialogRef={productDialogRef as RefObject<HTMLDivElement | null>}
            onClose={() => { if (!orderingPostId) closeProductDetails() }}
            busy={Boolean(orderingPostId)}
            toast={actionError ? <p className="is-err" role="alert">{actionError}</p> : null}
            bar={productCanBuy ? <>
              <button type="button" className="m-btn m-btn--secondary" disabled={contactingPostId !== null || orderingPostId !== null}
                onClick={() => { const post = detailPost; closeProductDetails(); void contactAboutPost(post.id) }}>
                Nhắn người bán
              </button>
              <button type="button" className="m-btn m-btn--primary"
                disabled={orderingPostId !== null || detailPost.availableQuantity <= 0 || productQuantity > detailPost.availableQuantity || (confirmItemPurchase && (walletHeaderStatus !== 'ready' || !wallet || wallet.balance < productTotal))}
                onClick={() => {
                  if (!confirmItemPurchase) { setActionError(''); setPurchaseConfirmation(detailPost.id); void refreshPurchaseBalance(); return }
                  const post = detailPost
                  void handleOrder(post).then(success => { if (success) closeProductDetails() })
                }}>
                {orderingPostId ? 'Đang đặt mua…' : detailPost.availableQuantity <= 0 ? 'Đã hết hàng' : confirmItemPurchase ? 'Xác nhận mua' : 'Mua bằng số dư'}
              </button>
            </> : null}
          >
            {postThumb(detailPost) ? <img className="m-product__photo" src={postThumb(detailPost)!} alt={detailPost.title} /> : null}
            <div className="m-detail__head">
              <p className="m-detail__price">{formatPrice(detailPost.price)}{detailPost.unit ? <small> / {detailPost.unit}</small> : null}</p>
              <h2 className="m-detail__name">{detailPost.title}</h2>
              {detailPost.address ? <p className="m-detail__where">{detailPost.address}</p> : null}
              <ul className="m-detail__tags">
                {detailPost.condition ? <li>{marketplaceValueLabel(detailPost.condition)}</li> : null}
                {detailPost.category ? <li>{marketplaceValueLabel(detailPost.category)}</li> : null}
                <li>Còn {detailPost.availableQuantity} {detailPost.unit || 'sản phẩm'}</li>
              </ul>
            </div>
            {productCanBuy ? (
              <MobileDetailSection title="Thanh toán">
                {detailPost.availableQuantity > 1 ? <div className="m-product__qty">
                  <QuantityStepper value={productQuantity} max={Math.max(1, detailPost.availableQuantity)} disabled={Boolean(orderingPostId) || detailPost.availableQuantity <= 0}
                    label={`Số lượng ${detailPost.title}`} onChange={next => { setOrderQuantities(current => ({ ...current, [detailPost.id]: next })); setPurchaseConfirmation(null) }} />
                  <strong>{formatPrice(productTotal)}</strong>
                </div> : null}
                <p className="m-detail__muted">Thanh toán bằng số dư ví Homeji, hẹn nhận hàng với người bán qua tin nhắn.</p>
                {confirmItemPurchase ? <div className="m-detail__note m-product__confirm" role="status">
                  <strong>Xác nhận mua {productQuantity} {detailPost.unit || 'sản phẩm'} · {formatPrice(productTotal)}</strong>
                  Số dư hiện tại: {walletHeaderStatus === 'loading' ? 'đang kiểm tra' : wallet ? formatPrice(wallet.balance) : 'chưa tải được'}.
                  {wallet && wallet.balance < productTotal ? <Link className="m-btn m-btn--secondary m-btn--block m-product__topup" to="/?section=marketplace&market=wallet&wallet=deposit">Số dư chưa đủ · Nạp tiền</Link> : null}
                  {walletHeaderStatus === 'error' ? <button type="button" className="m-btn m-btn--secondary m-btn--block m-product__topup" onClick={() => void refreshPurchaseBalance()}>Tải lại số dư</button> : null}
                </div> : null}
              </MobileDetailSection>
            ) : null}
            <MobileDetailSection title="Mô tả">
              <p className="m-detail__desc">{detailPost.description || 'Người đăng chưa cung cấp mô tả.'}</p>
            </MobileDetailSection>
            <MobileDetailSection title="Người đăng">
              <p>{detailPost.sellerDisplayName}</p>
            </MobileDetailSection>
          </MobileDetailPage>
  ) : null

  const body = (
    <>
      {chromePortals}

      <MarketplaceHeader
        tab={tab}
        availableBalance={wallet?.balance ?? null}
        walletStatus={!myUserId ? 'error' : wallet ? 'ready' : walletHeaderStatus}
        sellerActionCount={sellerActionCount}
        onTabChange={openLeaf}
        onOpenSell={beginNewSale}
        onTopUp={openWalletDeposit}
        subtabsExtra={tab === 'food' || tab === 'browse' ? catalogToolbar : null}
        quickControlsRef={setQuickControlsTarget}
        quickControls={catalogQuickControls}
      />

      {purchaseReceipt ? (
        <div className="marketplace-purchase-receipt" role="status">
          <p>{purchaseReceipt.message}</p>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => openLeaf('purchases', { purchaseId: purchaseReceipt.orderId })}
          >
            Xem đơn
          </button>
        </div>
      ) : null}

      {tab === 'food' ? (
        <dialog ref={checkoutDialogRef} className="food-checkout-confirmation" role="alertdialog" aria-modal="true" aria-labelledby="checkout-confirmation-title" tabIndex={-1}
          onCancel={event => { event.preventDefault(); if (!cartBusy) setCheckoutConfirmationOpen(false) }}
          onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            if (!cartBusy) setCheckoutConfirmationOpen(false)
          }
          if (event.key === 'Tab') {
            const buttons = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), select:not(:disabled), input:not(:disabled), a[href]')]
            if (!buttons.length) { event.preventDefault(); event.currentTarget.focus(); return }
            const first = buttons[0], last = buttons.at(-1)
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
            if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
          }
        }}>
          <h2 id="checkout-confirmation-title">Xác nhận đặt món</h2>
          <p>{cartItemCount} món · Tạm tính {formatPrice(cartTotal)}</p>

          {/* Phương thức nhận món Dual Fulfillment */}
          <div style={{ marginBottom: '12px', background: 'var(--surface-muted)', padding: '10px 12px', borderRadius: '12px' }}>
            <span style={{ fontSize: '0.82rem', fontWeight: 600, display: 'block', marginBottom: '8px', color: 'var(--text-primary)' }}>
              Phương thức nhận món:
            </span>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <button
                type="button"
                className={`btn ${fulfillmentMode === 'pickup' ? 'btn-primary' : 'btn-secondary'} btn-sm`}
                onClick={() => setFulfillmentMode('pickup')}
                style={{ fontSize: '0.78rem', padding: '6px 8px' }}
              >
                Tự đến lấy tại bếp
              </button>
              <button
                type="button"
                className={`btn ${fulfillmentMode === 'delivery' ? 'btn-primary' : 'btn-secondary'} btn-sm`}
                onClick={() => setFulfillmentMode('delivery')}
                style={{ fontSize: '0.78rem', padding: '6px 8px' }}
              >
                Bếp giao tận phòng KTX
              </button>
            </div>
          </div>

          {fulfillmentMode === 'delivery' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '12px', background: 'var(--success-soft)', padding: '12px', borderRadius: '10px', border: '1px solid var(--border)' }}>
              <div>
                <label htmlFor="checkout-recipient-name" style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '2px' }}>Họ và tên người nhận</label>
                <input
                  id="checkout-recipient-name"
                  className="form-input"
                  style={{ fontSize: '0.82rem', padding: '6px 8px', minHeight: '36px' }}
                  placeholder="Ví dụ: Nguyễn Văn Sinh Viên"
                  value={recipientName}
                  onChange={e => setRecipientName(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="checkout-recipient-phone" style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '2px' }}>Số điện thoại</label>
                <input
                  id="checkout-recipient-phone"
                  type="tel"
                  className="form-input"
                  style={{ fontSize: '0.82rem', padding: '6px 8px', minHeight: '36px' }}
                  placeholder="Ví dụ: 0912345678"
                  value={recipientPhone}
                  onChange={e => setRecipientPhone(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="checkout-delivery-address" style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '2px' }}>Tòa nhà / Số phòng KTX</label>
                <input
                  id="checkout-delivery-address"
                  className="form-input"
                  style={{ fontSize: '0.82rem', padding: '6px 8px', minHeight: '36px' }}
                  placeholder="Ví dụ: Phòng 314, Nhà B4, KTX Khu B"
                  value={deliveryAddress}
                  onChange={e => setDeliveryAddress(e.target.value)}
                />
              </div>
              <small style={{ color: 'var(--success)', fontSize: '0.72rem', fontWeight: 500 }}>✓ Miễn phí giao tận phòng ký túc xá.</small>
            </div>
          ) : (
            <p>Nhận tại {cartItems[0]?.sellerAddress || 'bếp Homeji'}. Chỉ xác nhận khi đã kiểm tra món và tổng tiền.</p>
          )}

          {checkoutConfirmationOpen && <VoucherPicker key={cartTotal} purpose="food" amount={cartTotal} disabled={cartBusy} onChange={setFoodVoucher} />}
          <p>Voucher: −{formatPrice(foodVoucher?.amount === cartTotal ? foodVoucher.discount : 0)} · Cần trả {formatPrice(cartTotal - (foodVoucher?.amount === cartTotal ? foodVoucher.discount : 0))}</p>
          <p style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', margin: '4px 0 8px 0' }}>
            🔒 Tiền thanh toán được bảo vệ bởi Homeji Escrow và chỉ giải ngân cho người bán sau 24 giờ kể từ khi nhận món.
          </p>
          {actionError && <p className="form-error" role="alert" style={{ color: 'var(--error)', fontSize: '0.82rem', margin: '6px 0' }}>{actionError}</p>}
          <div className="food-checkout-confirmation__actions">
          <button type="button" className="btn btn-secondary" autoFocus disabled={cartBusy} onClick={() => setCheckoutConfirmationOpen(false)}>Quay lại giỏ</button>
          <button type="button" className="btn btn-primary" disabled={cartBusy || Boolean(foodVoucher?.pending) || cartItems.length === 0} onClick={() => void checkoutCart()}>{cartBusy ? 'Đang đặt…' : 'Xác nhận đặt món'}</button>
          </div>
        </dialog>
      ) : null}

      {selectedMarketplaceId && (tab === 'browse' || tab === 'food') ? (
        <header className="seller-store-header" aria-label="Cửa hàng người bán">
          <div><button type="button" className="btn btn-secondary" onClick={() => openLeaf(tab)}>← Tất cả người bán</button>
            <h2>{posts.find(post => post.sellerId === selectedMarketplaceId)?.sellerDisplayName || 'Cửa hàng người bán'}</h2>
            <p>Chọn sản phẩm để xem chi tiết, nhắn người bán hoặc mua bằng ví Homeji.</p>
          </div>
          <p>{listForTab.length} sản phẩm trên trang {storePage}</p>
          {storePage > 1 || posts.length >= 50 ? <nav aria-label="Trang sản phẩm cửa hàng">
            {storePage > 1 ? <button type="button" className="btn btn-secondary" onClick={() => { const params = new URLSearchParams(searchParams); params.set('storePage', String(storePage - 1)); setSearchParams(params) }}>Trang trước</button> : null}
            {posts.length >= 50 ? <button type="button" className="btn btn-secondary" onClick={() => { const params = new URLSearchParams(searchParams); params.set('storePage', String(storePage + 1)); setSearchParams(params) }}>Trang sau</button> : null}
          </nav> : null}
        </header>
      ) : null}

      {error ? <button type="button" className="btn btn-secondary" onClick={() => void reloadMain()}>Thử lại</button> : null}
      {isWalletPage && walletDetailsError ? <button type="button" className="btn btn-secondary" onClick={() => void reloadWalletDetails()}>Thử lại</button> : null}
      <div ref={tabPanelRef} className="marketplace-tab-panel" id="marketplace-panel" role="tabpanel"
        aria-labelledby={`marketplace-${tab === 'purchases' || tab === 'wallet' ? 'primary' : 'subtab'}-${tab === 'purchases' || tab === 'wallet' ? primaryOf(tab) : tab}`}>
      {tab === 'food' ? (
        <>
        <FoodMarketplaceView
          quickControlsTarget={quickControlsTarget}
          onRetry={() => void reloadMain()}
          posts={listForTab}
          sellerGroups={foodSellerGroups}
          kitchens={foodKitchens}
          quantities={orderQuantities}
          cartItems={cartItems.map((item) => ({
            postId: item.postId,
            sellerName: item.sellerName,
            title: item.title,
            price: item.price,
            quantity: item.quantity,
            availableQuantity: item.availableQuantity,
            imageUrl: item.imageUrl,
          }))}
          cartItemCount={cartItemCount}
          cartTotal={cartTotal}
          cartBusy={cartBusy}
          cartNote={cartNote}
          cartOpen={cartOpen}
          loading={Boolean(showLoader)}
          error={error && !disrupted ? error : null}
          locating={Boolean(locating)}
          hasUserLocation={Boolean(userLocation)}
          locationLabel={locationPrimary}
          locationSecondary={locationSecondary}
          minimumCartTotal={MINIMUM_FOOD_CART_TOTAL}
          onQuantityChange={(postId, quantity) => {
            setOrderQuantities((current) => ({ ...current, [postId]: quantity }))
          }}
          onAddToCart={(post) => {
            const cartItem = cartItems.find((item) => item.postId === post.id)
            if (cartItem) removeFromCart(post)
            else addToCart(post)
          }}
          onShowOnMap={showOnMap}
          onRequestLocation={handleRequestLocation}
          onUpdateCartQuantity={updateCartQuantity}
          onRemoveCartItem={(postId) => {
            setCartItems((current) => current.filter((item) => item.postId !== postId))
          }}
          onClearCart={() => setCartItems([])}
          onCheckout={() => {
            setFoodVoucher(null)
            setRecipientName(current => current || profile?.displayName || '')
            setRecipientPhone(current => current || profile?.phone || '')
            setCheckoutConfirmationOpen(true)
          }}
          onCartNoteChange={setCartNote}
          onCartOpenChange={setCartOpen}
          onSelectKitchen={(sellerId) => navigate(marketplaceStoreUrl(sellerId, true))}
        />
        </>
      ) : tab === 'wallet' ? (
        <WalletPage
          tab={walletTab}
          wallet={wallet}
          transactions={displayedWalletTransactions}
          withdrawals={withdrawals}
          withdrawalsUnavailable={withdrawalsUnavailable}
          loading={Boolean(showLoader) && !error}
          loadError={error}
          onRetry={reloadMain}
          detailsLoading={Boolean(walletDetailsLoading)}
          detailsError={walletDetailsError}
          onRetryDetails={reloadWalletDetails}
          busy={Boolean(walletBusy)}
          depositReturn={depositReturn}
          onTabChange={setWalletTab}
          onDeposit={startWalletTopUp}
          onWithdraw={submitWithdrawal}
        />
      ) : (
      <div className="marketplace-workspace">
        {tab === 'mine' && !isMobile ? (
          <div className="marketplace-workspace__intro">
            <h2>Tin của tôi</h2>
            <p>Quản lý tin bạn đã đăng — đánh dấu đã bán hoặc ẩn tin.</p>
          </div>
        ) : null}
        {tab === 'purchases' && !isMobile ? (
          <div className="marketplace-workspace__intro">
            <h2>Đơn mua</h2>
            <p>Đơn đồ ăn và đồ dùng của bạn. Mỗi đơn giữ đúng trạng thái và thao tác của loại đó.</p>
          </div>
        ) : null}
        {tab === 'sales' && !isMobile ? (
          <div className="marketplace-workspace__intro">
            <h2>Đơn bán của bạn</h2>
          </div>
        ) : null}
        {tab === 'sell' ? (
          <div className="marketplace-type-choice">
            <p>Bạn muốn đăng gì?</p>
            <div role="group" aria-label="Loại tin đăng">
              <button
                type="button"
                className={listingType === MarketplaceListingType.Food ? 'is-active' : ''}
                onClick={() => {
                  setListingType(MarketplaceListingType.Food)
                  setCondition('Mới làm trong ngày')
                  setSellCategory('Cơm nhà')
                  setUnit('phần')
                  setAvailableQuantity('10')
                }}
              >
                Đồ ăn
              </button>
              <button
                type="button"
                className={listingType === MarketplaceListingType.SecondHand ? 'is-active' : ''}
                onClick={() => {
                  setListingType(MarketplaceListingType.SecondHand)
                  setCondition(MARKETPLACE_CONDITIONS[2])
                  setSellCategory('Nội thất')
                  setUnit('sản phẩm')
                  setAvailableQuantity('1')
                  setPresetImageUrl('')
                }}
              >
                Đồ dùng
              </button>
            </div>
          </div>
        ) : null}
        {tab === 'mine' ? catalogToolbar : null}
        {tab === 'purchases' || tab === 'sales' ? orderToolbar : null}
      {showLoader ? (
        disrupted ? (
          <HomejiLoader onIntroComplete={onIntroComplete} message={error} />
        ) : (
          <MarketplaceLoadingSkeleton tab={tab}  />
        )
      ) : tab === 'sell' ? (
        listingType === MarketplaceListingType.Food ? (
          <MarketplaceSellFoodForm
            key={editingPostId ?? 'new-food'}
            editingPostId={editingPostId}
            initialValues={{
              title,
              description,
              price: Number(price) || undefined,
              category: sellCategory,
              availableQuantity: availableQuantity === '' ? undefined : Number(availableQuantity),
              unit,
              preparationMinutes: Number(preparationMinutes) || undefined,
              estimatedCost: foodEstimatedCost,
              dailyQuota: foodDailyQuota,
              freshnessBadge: foodFreshnessBadge,
              allergenAlerts: foodAllergenAlerts,
              isSamplePhoto: foodIsSamplePhoto,
              mediaUrls: presetImageUrl ? [presetImageUrl] : existingMediaUrls,
            }}
            sellingAddress={sellingAddress}
            latNum={latNum}
            lngNum={lngNum}
            hasAddressAnchor={Boolean(sellerLocationPost)}
            uploading={uploading}
            actionError={actionError}
            onSubmit={async (foodData: FoodFormData) => {
              setActionError('')
              try {
                setUploading(true)
                let urls: string[] = foodData.mediaUrls.length ? foodData.mediaUrls : existingMediaUrls.length ? existingMediaUrls : []
                if (foodData.mediaFiles.length > 0) {
                  const uploaded = await uploadImages(foodData.mediaFiles, 'marketplace')
                  urls = uploaded.map((u) => u.url).filter(Boolean)
                }
                if (urls.length === 0) {
                  urls = [DEFAULT_MEDIA]
                }
                if (editingPostId) {
                  await updateMarketplacePost(editingPostId, {
                    title: foodData.title,
                    description: foodData.description,
                    price: foodData.price,
                    condition: '',
                    category: foodData.category,
                    address: sellingAddress.trim() || 'Thủ Đức, TP.HCM',
                    latitude: isValidCoord(latNum, lngNum) ? latNum : 10.8805,
                    longitude: isValidCoord(latNum, lngNum) ? lngNum : 106.7820,
                    mediaUrls: urls,
                    listingType: MarketplaceListingType.Food,
                    availableQuantity: foodData.availableQuantity,
                    unit: foodData.unit,
                    preparationMinutes: foodData.preparationMinutes,
                    estimatedCost: foodData.estimatedCost,
                    dailyQuota: foodData.dailyQuota,
                    freshnessBadge: foodData.freshnessBadge,
                    allergenAlerts: foodData.allergenAlerts,
                    isSamplePhoto: foodData.isSamplePhoto,
                  })
                  setEditingPostId(null)
                  setActionMsg('Đã cập nhật món ăn.')
                  openLeaf('mine')
                  void reload()
                  return
                }
                await createMarketplacePost({
                  title: foodData.title,
                  description: foodData.description,
                  price: foodData.price,
                  condition: '',
                  category: foodData.category,
                  address: sellingAddress.trim() || 'Thủ Đức, TP.HCM',
                  latitude: isValidCoord(latNum, lngNum) ? latNum : 10.8805,
                  longitude: isValidCoord(latNum, lngNum) ? lngNum : 106.7820,
                  mediaUrls: urls,
                  listingType: MarketplaceListingType.Food,
                  availableQuantity: foodData.availableQuantity,
                  unit: foodData.unit,
                  preparationMinutes: foodData.preparationMinutes,
                  estimatedCost: foodData.estimatedCost,
                  dailyQuota: foodData.dailyQuota,
                  freshnessBadge: foodData.freshnessBadge,
                  allergenAlerts: foodData.allergenAlerts,
                  isSamplePhoto: foodData.isSamplePhoto,
                })
                setActionMsg('Đã đăng món ăn thành công!')
                openLeaf('food')
                void reload()
              } catch (err) {
                setActionError(getErrorMessage(err, 'Chưa đăng món được. Vui lòng kiểm tra lại.'))
              } finally {
                setUploading(false)
              }
            }}
          />
        ) : (
          <form className="card marketplace-sell-form" onSubmit={(e) => void handleCreate(e)}>
            <header className="sell-form-heading"><span>{editingPostId ? 'Chỉnh sửa tin bán' : 'Tạo tin bán mới'}</span><h2>Trao đồ cũ, đón giá trị mới</h2><p>Điền thông tin, thêm ảnh và kiểm tra điểm bán trước khi đăng.</p></header>

            <div className="form-group">
              <label className="form-label" htmlFor="sale-title">Tiêu đề</label>
              <input id="sale-title" className="form-input" aria-label="Tiêu đề tin bán" maxLength={200} placeholder="Ví dụ: Bàn học gỗ còn tốt" value={title} onChange={(e) => setTitle(e.target.value)} required />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="sale-description">Mô tả</label>
              <textarea id="sale-description" className="form-textarea" maxLength={3000} value={description} onChange={(e) => setDescription(e.target.value)} required />
            </div>
            <div className="marketplace-sell-grid">
              <div className="form-group">
                <label className="form-label" htmlFor="sale-price">Giá (VND)</label>
                <MoneyInput id="sale-price" className="form-input" aria-label="Giá bán"  min={1} step={1} value={price} onValueChange={value => setPrice(value)} required />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="sale-condition">Tình trạng</label>
                <ChoicePicker
                  id="sale-condition"
                  className="form-select"
                  aria-label="Tình trạng sản phẩm"
                  value={condition}
                  onChange={(e) => setCondition(e.target.value)}
                  required
                >
                  {MARKETPLACE_CONDITIONS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </ChoicePicker>
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="sale-category">Danh mục</label>
                <ChoicePicker
                  id="sale-category"
                  className="form-select"
                  aria-label="Danh mục tin bán"
                  value={sellCategory}
                  onChange={(e) => setSellCategory(e.target.value)}
                  required
                >
                  {[...new Set([...GOODS_CATEGORIES, ...(editingPostId ? [sellCategory] : [])])].map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </ChoicePicker>
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="sale-quantity">Số lượng sẵn bán</label>
                <MoneyInput
                  id="sale-quantity"
                  className="form-input"

                  aria-label="Số lượng sẵn bán"
                  min={1}
                  max={1}
                  value={availableQuantity}
                  onValueChange={value => setAvailableQuantity(value)}
                  required
                />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="sale-unit">Đơn vị</label>
                <input
                  id="sale-unit"
                  className="form-input"
                  aria-label="Đơn vị bán"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  maxLength={30}
                  placeholder="sản phẩm..."
                  required
                />
              </div>
            </div>
          <div className="form-group">
            <label className="form-label" htmlFor={sellerLocationPost ? undefined : 'sale-address'}>Địa chỉ / điểm giao cố định</label>
            {sellerLocationPost ? (
              <div className="seller-location-lock">
                <strong>{sellerLocationPost.address}</strong>

              </div>
            ) : (
              <AddressAutocomplete
                id="sale-address"
                value={address}
                onChange={(value) => { setAddress(value); setLatitude(''); setLongitude('') }}
                onPlaceSelect={handlePlaceSelect}
                placeholder="Nhập địa chỉ rồi chọn từ gợi ý"
                required
              />
            )}
          </div>
          <div className="form-group post-form-map-block">
            <div className="post-form-map-block__head">
              <div>
                <span className="form-label" id="marketplace-map-label">
                  Vị trí trên bản đồ
                </span>
                {sellerLocationPost ? (
                  <p className="form-hint">Vị trí được khóa theo điểm bán đầu tiên của tài khoản.</p>
                ) : (
                  <p className="form-hint">Chọn một gợi ý địa chỉ để xác định tọa độ, hoặc đặt ghim trên bản đồ.</p>
                )}
              </div>
              {!sellerLocationPost ? (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  aria-expanded={mapPickerOpen}
                  aria-controls="marketplace-map-picker"
                  onClick={() => setMapPickerOpen((open) => !open)}
                >
                  {mapPickerOpen ? 'Ẩn bản đồ' : 'Chỉnh trên bản đồ'}
                </button>
              ) : null}
            </div>
            {!sellerLocationPost ? (
              <div id="marketplace-map-picker">
                <DeferredMapBlock visible={mapPickerOpen} label="Chọn vị trí trên bản đồ">
                  <LocationPickerMap
                    latitude={Number.isFinite(latNum) ? latNum : DEFAULT_LAT}
                    longitude={Number.isFinite(lngNum) ? lngNum : DEFAULT_LNG}
                    onLocationChange={(lat, lng) => {
                      setLatitude(String(lat))
                      setLongitude(String(lng))
                    }}
                  />
                </DeferredMapBlock>
              </div>
            ) : null}
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="sale-images">Ảnh sản phẩm</label>
            <p className="form-hint">Chọn tối đa {MAX_MEDIA} ảnh (có thể chọn nhiều file cùng lúc).</p>
            <input
              id="sale-images"
              className="form-input marketplace-file-input"
              type="file"
              accept="image/*"
              multiple
              disabled={uploading || mediaFiles.length >= MAX_MEDIA}
              onChange={(e) => {
                addMediaFiles(e.target.files)
                e.target.value = ''
              }}
            />
            {mediaFiles.length > 0 ? (
              <ul className="marketplace-media-grid" aria-label="Ảnh đã chọn">
                {mediaFiles.map((m) => (
                  <li key={m.id} className="marketplace-media-tile">
                    <img src={m.previewUrl} alt={m.file.name} />
                    <button
                      type="button"
                      className="marketplace-media-remove"
                      aria-label={`Xóa ${m.file.name}`}
                      onClick={() => removeMedia(m.id)}
                      disabled={uploading}
                    >
                      <X aria-hidden="true" size={18} style={{ verticalAlign: 'middle' }} />
                    </button>
                    <span className="marketplace-media-name" title={m.file.name}>
                      {m.file.name}
                    </span>
                  </li>
                ))}
              </ul>
            ) : presetImageUrl ? (
              <div className="food-preset-selected">
                <img src={presetImageUrl} alt="Ảnh món mẫu đang chọn" />
                <p>
                  Đang dùng ảnh mẫu. Người bán chịu trách nhiệm thay bằng ảnh đúng món và khẩu phần thực tế.
                  {selectedFoodPreset ? (
                    <> Nguồn ảnh: <a href={selectedFoodPreset.imageSource} target="_blank" rel="noreferrer">{selectedFoodPreset.imageAuthor}</a>.</>
                  ) : null}
                </p>
              </div>
            ) : existingMediaUrls.length > 0 ? (
              <div className="food-preset-selected">
                <img src={existingMediaUrls[0]} alt="Ảnh hiện tại của tin bán" />
                <p>Giữ {existingMediaUrls.length} ảnh hiện tại. Chọn ảnh mới để thay thế.</p>
              </div>
            ) : (
              <p className="form-hint">Chưa chọn ảnh — sẽ dùng ảnh mặc định.</p>
            )}
          </div>
          <button type="submit" className="btn btn-primary" disabled={uploading}>
            {uploading ? 'Đang tải ảnh / đăng tin…' : editingPostId ? 'Lưu chỉnh sửa' : 'Đăng tin'}
          </button>
        </form>
        )
      ) : tab === 'purchases' || tab === 'sales' ? (
        <div className="marketplace-orders-dashboard">
          {tab === 'sales' && (
            <KitchenOrderBoard
              orders={orders.filter(o => o.sellerId === myUserId)}
              busyGroupKey={orderGroupBusy}
              onAcceptOrder={async (orderId: string) => {
                await handleOrderGroupAction(orderId, () => acceptMarketplaceOrder(orderId), 'Đã nhận đơn hàng.')
              }}
              onRejectOrder={async (orderId: string) => {
                await handleOrderGroupAction(orderId, () => rejectMarketplaceOrder(orderId), 'Đã từ chối đơn hàng.')
              }}
              onDeliverOrder={async (orderId: string) => {
                await handleOrderGroupAction(orderId, () => markMarketplaceOrderDelivered(orderId), 'Đã cập nhật trạng thái đơn.')
              }}
              onContactCustomer={(postId: string, orderId: string) => void contactAboutPost(postId, orderId)}
            />
          )}

          {tab === 'sales' && sellerActionCount > 0 && orderStatusFilter === 'all' ? (
            <div className="marketplace-order-alert" role="status">
              <span aria-hidden="true">!</span>
              <div>
                <strong>Bạn có {sellerActionCount} đơn mới cần xác nhận</strong>
                <p>Người mua đang chờ bạn xác nhận. Đơn có thể hết hạn nếu chưa được xử lý.</p>
              </div>
            </div>
          ) : null}

          {filteredOrderGroups.length === 0 ? (
            tab === 'sales' && orderStatusFilter === 'all' ? (
              <div className="marketplace-empty">
                <h3>Chưa có đơn bán</h3>
                <p>Đơn hàng từ khách mua sẽ xuất hiện tại đây.</p>
                <button type="button" className="btn btn-primary" onClick={() => openLeaf('mine')}>
                  Xem tin đã đăng
                </button>
              </div>
            ) : (
              <div className="page-frame-empty">
                <p className="page-frame-empty__title">
                  {orderStatusFilter !== 'all'
                    ? 'Không có đơn khớp bộ lọc trạng thái'
                    : 'Chưa có đơn đồ ăn hoặc đồ dùng'}
                </p>
              </div>
            )
          ) : tab === 'purchases' && !purchaseKindsReady
            && purchaseBuckets.food.length + purchaseBuckets.goods.length + purchaseBuckets.other.length === 0 ? (
            <p className="marketplace-card__info">Đang phân loại đơn đồ ăn và đồ dùng…</p>
          ) : (
            <>
              {tab === 'purchases' && purchaseKindFailures.length > 0 ? (
                <p className="marketplace-card__info" role="alert">
                  Không tải được loại sản phẩm cho một số đơn. Những đơn đó không được gán vào Đồ ăn hay Đồ dùng.
                </p>
              ) : null}
              {(tab === 'purchases'
                ? [
                    { id: 'food', title: 'Đồ ăn', groups: purchaseBuckets.food, empty: orderStatusFilter === 'all' ? 'Chưa có đơn đồ ăn.' : 'Không có đơn đồ ăn khớp bộ lọc.' },
                    { id: 'goods', title: 'Đồ dùng', groups: purchaseBuckets.goods, empty: orderStatusFilter === 'all' ? 'Chưa có đơn đồ dùng.' : 'Không có đơn đồ dùng khớp bộ lọc.' },
                    ...(purchaseBuckets.other.length > 0
                      ? [{ id: 'other', title: 'Chưa xếp loại', groups: purchaseBuckets.other, empty: '' }]
                      : []),
                  ]
                : [{ id: 'orders', title: '', groups: filteredOrderGroups, empty: '' }]
              ).map((source) => (
                <section key={source.id} className={source.title ? 'marketplace-purchase-source' : undefined}>
                  {source.title ? (
                    <h3>
                      {source.title}
                      <span>{source.groups.length} đơn</span>
                    </h3>
                  ) : null}
                  {source.title && source.groups.length === 0 ? (
                    <p>{source.empty}</p>
                  ) : (
            <div className="marketplace-order-groups">
              {source.groups.map((group) => {
                const firstOrder = group.orders[0]
                const requested = group.status === MarketplaceOrderStatus.Requested
                const accepted = group.status === MarketplaceOrderStatus.Accepted
                const delivered = group.status === MarketplaceOrderStatus.Delivered
                const completedAwaitingRelease = group.status === MarketplaceOrderStatus.Completed
                  && group.orders.some((order) => !order.fundsReleasedAt)
                const busy = orderGroupBusy === group.groupKey
                const progressStep = orderProgressStep(group.status)
                const happyPathComplete = progressStep === ORDER_STEPS.length
                const purchaseKind = tab === 'purchases'
                  ? resolvedPurchaseKind(group, purchaseKinds, failedPurchaseIdSet)
                  : null
                const focused = purchaseFocusId != null && group.orders.some((order) => order.id === purchaseFocusId)
                const actions = firstOrder ? (
                      <footer className="marketplace-order-group__actions">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={contactingPostId !== null}
                          onClick={() => void contactAboutPost(firstOrder.marketplacePostId, firstOrder.id)}
                        >
                          {group.isSeller ? 'Liên hệ người mua' : 'Liên hệ người bán'}
                        </button>
                        {requested && group.isSeller ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              disabled={busy}
                              onClick={() => void handleOrderGroupAction(
                                group.groupKey,
                                () => rejectMarketplaceOrder(firstOrder.id),
                                'Đã từ chối và hoàn tiền toàn bộ đơn.',
                              )}
                            >
                              Từ chối đơn
                            </button>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={busy}
                              onClick={() => void handleOrderGroupAction(
                                group.groupKey,
                                () => acceptMarketplaceOrder(firstOrder.id),
                                'Đã nhận toàn bộ đơn hàng.',
                              )}
                            >
                              {busy ? 'Đang xử lý…' : 'Nhận đơn'}
                            </button>
                          </>
                        ) : null}
                        {requested && group.isBuyer ? (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={busy}
                            onClick={async () => {
                              if (!await confirmDialog({ title: `Hủy đơn gồm ${group.orders.length} món?`, message: 'Tiền sẽ được hoàn về ví Homeji.', confirmLabel: 'Hủy đơn và hoàn tiền', cancelLabel: 'Giữ đơn', danger: true })) return
                              void handleOrderGroupAction(
                                group.groupKey,
                                () => cancelMarketplaceOrder(firstOrder.id),
                                'Đã hủy và hoàn tiền toàn bộ đơn.',
                              )
                            }}
                          >
                            {busy ? 'Đang hủy…' : 'Hủy đơn'}
                          </button>
                        ) : null}
                        {accepted && group.isBuyer ? (
                          <p className="marketplace-card__info">Người bán đang chuẩn bị đơn. Bạn sẽ xác nhận sau khi người bán báo đã giao.</p>
                        ) : null}
                        {accepted && group.isSeller ? (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={busy}
                            onClick={() => void handleOrderGroupAction(
                              group.groupKey,
                              () => markMarketplaceOrderDelivered(firstOrder.id),
                              'Đã báo giao toàn bộ đơn. Xem thời điểm tiền dự kiến về ví trong chi tiết đơn.',
                            )}
                          >
                            {busy ? 'Đang xử lý…' : 'Đã giao đủ món'}
                          </button>
                        ) : null}
                        {delivered && group.isBuyer ? (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={busy}
                            onClick={() => void handleOrderGroupAction(
                              group.groupKey,
                              () => completeMarketplaceOrder(firstOrder.id),
                              'Đã xác nhận nhận hàng. Tiền sẽ về ví người bán theo thời điểm hiển thị trong đơn.',
                            )}
                          >
                            {busy ? 'Đang xử lý…' : 'Đã nhận đủ món'}
                          </button>
                        ) : null}
                        {delivered && group.isSeller ? (
                          <p className="marketplace-card__info">
                            {firstOrder.fundsReleaseDueAt
                              ? <>Tiền dự kiến về ví lúc <strong>{formatDate(firstOrder.fundsReleaseDueAt)}</strong>.</>
                              : 'Tiền đang được giữ; chưa có thời điểm chuyển về ví.'}
                          </p>
                        ) : null}
                        {completedAwaitingRelease ? (
                          <p className="marketplace-card__info">
                            Người mua đã xác nhận. {firstOrder.fundsReleaseDueAt
                              ? <>Tiền dự kiến về ví người bán lúc <strong>{formatDate(firstOrder.fundsReleaseDueAt)}</strong>.</>
                              : 'Chưa có thời điểm chuyển tiền về ví người bán.'}
                          </p>
                        ) : null}
                      </footer>
                    ) : null
                const statusLabel = marketplaceOrderStatusLabel[group.status] ?? 'Đơn hàng'

                if (isMobile) {
                  return (
                    <section key={group.groupKey} className={`m-order${focused ? ' is-purchase-focus' : ''}`} aria-label={`Đơn ${group.name}`}>
                      <header className="m-order__head">
                        <span className="m-order__avatar" aria-hidden="true">{group.name.slice(0, 1).toUpperCase()}</span>
                        <div className="m-order__who">
                          <h3>{group.name}</h3>
                          <p>{purchaseKind ? `${purchaseKindLabel(purchaseKind)} · ` : group.isSeller ? 'Người mua · ' : ''}{formatDate(group.createdAt)}</p>
                        </div>
                        <span className={`m-order__status${happyPathComplete ? ' is-done' : progressStep == null ? ' is-off' : ''}`}>{statusLabel}</span>
                      </header>
                      {progressStep != null ? (
                        <div className="m-order__progress" role="img" aria-label={happyPathComplete ? 'Tiến trình đơn hàng: hoàn tất' : `Tiến trình đơn hàng: bước ${progressStep} trên ${ORDER_STEPS.length}, ${ORDER_STEPS[progressStep - 1]}`}>
                          {ORDER_STEPS.map((label, index) => (
                            <span key={label} className={happyPathComplete || index + 1 < progressStep ? 'is-done' : index + 1 === progressStep ? 'is-current' : ''} />
                          ))}
                        </div>
                      ) : null}
                      <p className="m-order__eta">{formatOrderEta(group)}</p>
                      <ul className="m-order__items">
                        {group.orders.map((order) => (
                          <li key={order.id}>
                            {order.postImageUrl ? <img src={order.postImageUrl} alt="" loading="lazy" /> : <span className="m-order__noimg" aria-hidden="true" />}
                            <div>
                              <strong>{order.postTitle || 'Món Homeji'}</strong>
                              <small>{order.quantity} × {formatPrice(order.unitPrice)}</small>
                            </div>
                          </li>
                        ))}
                      </ul>
                      <dl className="m-order__facts">
                        <div><dt>{group.isSeller ? 'Thực nhận sau phí' : 'Tổng thanh toán'}</dt>
                          <dd className="m-order__total">{formatPrice(group.isSeller ? group.orders.reduce((sum, order) => sum + order.sellerNetAmount, 0) : group.total)}</dd></div>
                        <div><dt>Địa điểm</dt><dd>{firstOrder?.pickupAddress || group.address}</dd></div>
                      </dl>
                      {actions}
                    </section>
                  )
                }


                return (
                  <section
                    key={group.groupKey}
                    className={`marketplace-order-group is-active-order${focused ? ' is-purchase-focus' : ''}`}
                  >
                    <header className="marketplace-order-group__header">
                      <div className="marketplace-store-avatar" aria-hidden="true">
                        {group.name.slice(0, 1).toUpperCase()}
                      </div>
                      <div>
                        <span>
                          {group.isSeller ? 'Đơn từ người mua' : 'Đơn từ người bán'}
                          {purchaseKind ? ` · ${purchaseKindLabel(purchaseKind)}` : ''}
                        </span>
                        <h3>{group.name}</h3>
                        <p>{formatDate(group.createdAt)}</p>
                      </div>
                      <span className="marketplace-order-status-pill">
                        {marketplaceOrderStatusLabel[group.status] ?? 'Đơn hàng'}
                      </span>
                    </header>

                    {progressStep != null ? (
                      <div className="marketplace-order-progress has-liquid" aria-label={happyPathComplete ? 'Tiến trình đơn hàng: hoàn tất' : `Tiến trình đơn hàng: bước ${progressStep} trên 4`}>
                        <LiquidProgressLayer total={ORDER_STEPS.length} current={progressStep - 1} complete={happyPathComplete} />
                        {ORDER_STEPS.map((label, index) => {
                          const step = index + 1
                          const done = happyPathComplete || step < progressStep
                          const state = done ? 'is-done' : step === progressStep ? 'is-current' : ''
                          return (
                            <div key={label} className={state}>
                              <span aria-hidden="true">{done ? '✓' : step}</span>
                              <strong>{label}</strong>
                            </div>
                          )
                        })}
                      </div>
                    ) : (
                      <p className="marketplace-card__info">
                        Trạng thái ghi nhận: {marketplaceOrderStatusLabel[group.status] ?? 'Đơn hàng'}.
                      </p>
                    )}

                    <div className="marketplace-order-summary">
                      <div>
                        <span>Tổng thanh toán · Ví Homeji</span>
                        <strong>{formatPrice(group.total)}</strong>
                      </div>
                      <div className="marketplace-order-eta">
                        <span aria-hidden="true">◷</span>
                        <div>
                          <strong>{formatOrderEta(group)}</strong>
                          <small>{formatDate(group.pickupAt)}</small>
                        </div>
                      </div>
                    </div>

                    <ul className="marketplace-order-items">
                      {group.orders.map((order) => (
                        <li key={order.id}>
                          {order.postImageUrl ? <img loading="lazy" decoding="async" src={order.postImageUrl} alt="" /> : <span aria-hidden="true" />}
                          <div>
                            <strong>{order.postTitle || 'Món Homeji'}</strong>
                            <small>{order.quantity} × {formatPrice(order.unitPrice)}</small>
                          </div>
                          <b>{formatPrice(order.buyerPaidAmount ?? order.agreedPrice)}</b>
                        </li>
                      ))}
                    </ul>

                    <div className="marketplace-order-pickup">
                      <span aria-hidden="true">⌖</span>
                      <p>{firstOrder?.pickupAddress || group.address}</p>
                    </div>

                    {group.isSeller ? (
                      <div className="marketplace-order-seller-total">
                        <span>Thực nhận sau phí</span>
                        <strong>{formatPrice(group.orders.reduce((sum, order) => sum + order.sellerNetAmount, 0))}</strong>
                      </div>
                    ) : null}

                    {actions}
                  </section>
                )
              })}
            </div>
                  )}
                </section>
              ))}
            </>
          )}
        </div>
      ) : listForTab.length === 0 ? (
        <div className="page-frame-empty">
          <p className="page-frame-empty__title">
            {tab === 'mine'
              ? myPosts.length > 0
                ? 'Không có tin nào phù hợp với bộ lọc'
                : 'Bạn chưa có tin đăng nào'
              : keyword.trim() || category || priceFilter
                ? 'Không có đồ dùng phù hợp với bộ lọc'
                : 'Chưa có đồ dùng đang bán quanh đây'}
          </p>
        </div>
      ) : (
        tab === 'browse' ? <MarketplaceSellerCatalog posts={listForTab} selectedSellerId={selectedMarketplaceId}
          renderItem={post => renderPostCard(post, 'browse')} /> :
        <div className={`marketplace-list${tab === 'mine' ? ' marketplace-list--rows' : ''}`}>
          {listForTab.map((p) => renderPostCard(p, tab === 'mine' ? 'mine' : 'browse'))}
        </div>
      )}
        </div>
      )}

      </div>

      <MapToast
        message={toastMessage}
        tone={toastTone}
        onDismiss={() => {
          setActionMsg('')
          setActionError('')
          if (error && !disrupted) setHiddenLoadError(error)
        }}
      />
      {mobileProduct ?? (detailPost ? (
        <div
          className="marketplace-detail-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget && !orderingPostId) closeProductDetails()
          }}
        >
          <section
            ref={productDialogRef}
            className="marketplace-detail-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="marketplace-detail-title"
            onKeyDown={(event) => {
              if (event.key === 'Escape' && !orderingPostId) closeProductDetails()
            }}
          >
            <header className="marketplace-detail-dialog__header">
              <strong>Chi tiết sản phẩm</strong>
              <button type="button" className="btn btn-secondary btn-sm" disabled={Boolean(orderingPostId)} onClick={() => closeProductDetails()} aria-label="Đóng chi tiết"><X aria-hidden="true" size={18} style={{ verticalAlign: 'middle' }} /></button>
            </header>
            <div className="marketplace-detail-dialog__content">
              {postThumb(detailPost) ? <img className="marketplace-detail-dialog__image" src={postThumb(detailPost)!} alt={detailPost.title} /> : null}
              <div className="marketplace-detail-dialog__summary">
                <p className="marketplace-detail-dialog__price">{formatPrice(detailPost.price)}{detailPost.unit ? ` / ${detailPost.unit}` : ''}</p>
                <h2 id="marketplace-detail-title">{detailPost.title}</h2>
                <p className="marketplace-detail-dialog__meta">{marketplaceValueLabel(detailPost.condition)} · {marketplaceValueLabel(detailPost.category)}</p>
                <p className="marketplace-detail-dialog__meta">{detailPost.address}</p>
                <p className="marketplace-detail-dialog__seller">Người đăng: {detailPost.sellerDisplayName}</p>
                <p>Còn {detailPost.availableQuantity} {detailPost.unit || 'sản phẩm'}</p>
                <QuantityStepper value={orderQuantities[detailPost.id] ?? 1} max={Math.max(1, detailPost.availableQuantity)} disabled={Boolean(orderingPostId) || detailPost.availableQuantity <= 0}
                  label={`Số lượng ${detailPost.title}`} onChange={quantity => { setOrderQuantities(current => ({ ...current, [detailPost.id]: quantity })); setPurchaseConfirmation(null) }} />
                {confirmItemPurchase ? <div className="marketplace-item-confirmation" role="status">
                  <strong>Xác nhận mua {orderQuantities[detailPost.id] ?? 1} {detailPost.unit || 'sản phẩm'} · {formatPrice(detailPost.price * (orderQuantities[detailPost.id] ?? 1))}</strong>
                  <p>Thanh toán bằng số dư Homeji. Hẹn nhận hàng với người bán qua tin nhắn.</p>
                  <p>Số dư hiện tại: {walletHeaderStatus === 'loading' ? 'Đang kiểm tra…' : wallet ? formatPrice(wallet.balance) : 'Chưa tải được số dư'}</p>
                  {wallet && wallet.balance < detailPost.price * (orderQuantities[detailPost.id] ?? 1) ? <Link className="btn btn-secondary" to="/?section=marketplace&market=wallet&wallet=deposit">Số dư chưa đủ · Nạp tiền</Link> : null}
                  {walletHeaderStatus === 'error' ? <button type="button" className="btn btn-secondary" onClick={() => void refreshPurchaseBalance()}>Tải lại số dư</button> : null}
                </div> : null}
                {actionError ? <p className="form-error" role="alert">{actionError}</p> : null}
                <h3>Mô tả</h3>
                <p className="marketplace-detail-dialog__description">{detailPost.description || 'Người đăng chưa cung cấp mô tả.'}</p>
              </div>
            </div>
            {detailPost.sellerId !== profile?.id && detailPost.status === MarketplacePostStatus.Active ? (
              <footer className="marketplace-detail-dialog__actions">
                <button type="button" className="btn btn-secondary" disabled={contactingPostId !== null || orderingPostId !== null} onClick={() => { const post = detailPost; closeProductDetails(); void contactAboutPost(post.id) }}>
                  Nhắn người bán
                </button>
                <button type="button" className="btn btn-primary" disabled={orderingPostId !== null || detailPost.availableQuantity <= 0 || (orderQuantities[detailPost.id] ?? 1) > detailPost.availableQuantity || (confirmItemPurchase && (walletHeaderStatus !== 'ready' || !wallet || wallet.balance < detailPost.price * (orderQuantities[detailPost.id] ?? 1)))} onClick={() => {
                  if (!confirmItemPurchase) { setActionError(''); setPurchaseConfirmation(detailPost.id); void refreshPurchaseBalance(); return }
                  const post = detailPost
                  void handleOrder(post).then(success => { if (success) closeProductDetails() })
                }}>
                  {orderingPostId ? 'Đang đặt mua…' : detailPost.availableQuantity <= 0 ? 'Đã hết hàng' : confirmItemPurchase ? `Xác nhận mua · ${formatPrice(detailPost.price * (orderQuantities[detailPost.id] ?? 1))}` : 'Mua bằng số dư'}
                </button>
              </footer>
            ) : null}
          </section>
        </div>
      ) : null)}
    </>
  )

  if (embedded) {
    return (
      <div className={`feature-page marketplace-page marketplace-page--food`}>
        {body}
      </div>
    )
  }

  return (
    <PageFrame title="Chợ Homeji" titleAs="p" actions={frameActions}>
      <div className="marketplace-page marketplace-page--food">{body}</div>
    </PageFrame>
  )
}

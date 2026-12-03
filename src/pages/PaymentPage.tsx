import { VoucherPicker, type VoucherSelection } from '../components/marketplace/VoucherPicker'
import { motion } from 'motion/react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  createPremiumMomoPayment,
  createPremiumPayOsPayment,
  createPremiumWalletPayment,
  getMySubscription,
  getMyWallet,
  getPayment,
  getPayments,
  getSubscriptionPackages,
  quotePremiumWalletPromotion,
  type MySubscription,
  type Payment,
  type PremiumPromotionQuote,
  type SubscriptionPackage,
} from '../api'
import { ApiRequestError } from '../api/client'
import { PaymentStatus, SubscriptionTier } from '../api/types'
import { HomejiLoader } from "../components/HomejiLoader"
import { usePersistentLoad } from "../components/HomejiLoader.logic"
import { MapToast } from '../components/map/MapToast'
import { RevealText } from '../components/motion/RevealText'
import { CancelPendingPaymentButton } from '../components/payments/CancelPendingPaymentButton'
import { PaymentDetails, PaymentStatusBadge } from '../components/payments/PaymentDetails'
import { MomoBadge, PayOsBadge, PayPalLogo, PaymentMethodBadges } from '../components/payments/PaymentMethodMarks'
import { PremiumListingPreview } from '../components/payments/PremiumListingPreview'
import { PremiumPaymentPicker } from '../components/payments/PremiumPaymentPicker'
import { PremiumPurchaseConfirmation, type PremiumPurchase } from '../components/payments/PremiumPurchaseConfirmation'
import { marketplaceHref } from '../components/shell/navigation'
import { ShellIcon } from '../components/shell/ShellIcons'
import { PaymentsSkeleton } from '../components/skeletons/PageSkeletons'
import { PageNotice } from '../components/toast/PageNotice'
import { ChoicePicker } from '../components/ui/ChoicePicker'
import { LiquidTabList } from '../components/ui/LiquidTabList'
import { useAuth } from '../contexts/AuthContext'
import { currentSubscription } from '../lib/currentSubscription'
import { getErrorMessage } from '../lib/errors'
import { StarIcon, CrownIcon, ShieldCheckIcon, CheckIcon } from '../components/icons/SvgIcons'
import { trackFunnelEvent } from '../lib/ga4'
import {
  formatDate,
  formatPrice,
  paymentMethodShortLabel,
  formatPaymentHistoryTime,
} from '../lib/labels'
import { paymentWaitingUrl } from '../lib/paymentLifecycle'
import { paymentReturnUrl } from '../lib/paymentReturn'
import { isMomoWallet, momoWalletLabels, useMomoWallets } from '../hooks/useMomoWallets'
import { getDailyEquivalentAmount, getPlanDisplay, sortPlansForDisplay } from '../lib/subscriptionPlanDisplay'
import './MarketplacePage.css'
import './PaymentPage.css'
import { Disclosure } from '../components/ui/Disclosure'

type PayTab = 'plans' | 'history'

function PayPalComingSoon({ quick = false }: { quick?: boolean }) {
  return (
    <button
      type="button"
      className={`pay-method is-paypal${quick ? ' pay-plan__quick-paypal' : ''}`}
      aria-label="PayPal · Sẽ có mặt sớm"
      data-glass-exclude
      disabled
    >
      <PayPalLogo compact />
      <span className="pay-method__caption">Sẽ có mặt sớm</span>
    </button>
  )
}

export function PaymentPage({ embedded = false }: { embedded?: boolean }) {
  const { refreshProfile, needsProfileSetup } = useAuth()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const tab: PayTab = searchParams.get('tab') === 'history' ? 'history' : 'plans'
  const setTab = (value: PayTab) => setSearchParams((previous) => {
    const next = new URLSearchParams(previous)
    next.set('tab', value)
    return next
  }, { replace: true })
  const [packages, setPackages] = useState<SubscriptionPackage[]>([])
  const [mine, setMine] = useState<MySubscription | null>(null)
  const [subscriptionError, setSubscriptionError] = useState('')
  const isPurchaseLocked = (plan: SubscriptionPackage) =>
    plan.tier === SubscriptionTier.Premium && plan.durationDays < (mine?.minimumPurchaseDurationDays ?? 0)
  const [payments, setPayments] = useState<Payment[]>([])
  const [selectedCode, setSelectedCode] = useState<string | null>(null)
  const [vipVoucher, setVipVoucher] = useState<(VoucherSelection & { packageCode: string }) | null>(null)
  const [promotionInput, setPromotionInput] = useState('')
  const [promotion, setPromotion] = useState<(PremiumPromotionQuote & { packageCode: string; listedPrice: number }) | null>(null)
  const [promotionPending, setPromotionPending] = useState(false)
  const [promotionError, setPromotionError] = useState('')
  const promotionRequest = useRef<AbortController | null>(null)
  const promotionInputId = useId()
  const [payPickerCode, setPayPickerCode] = useState<string | null>(null)
  // Phones show three benefits per plan; the rest open on request so four plans stay scannable.
  const [expandedPlans, setExpandedPlans] = useState<ReadonlySet<string>>(() => new Set())
  const [busyCode, setBusyCode] = useState<string | null>(null)
  const [busyMethod, setBusyMethod] = useState<PremiumPurchase['method'] | null>(null)
  const momoWallets = useMomoWallets(payPickerCode !== null)
  const checkoutGuard = useRef(false)
  const [walletBalance, setWalletBalance] = useState<number | null>(null)
  const [walletError, setWalletError] = useState('')
  const [walletLoading, setWalletLoading] = useState(true)
  const [historyLoading, setHistoryLoading] = useState(true)
  const [purchaseConfirmation, setPurchaseConfirmation] = useState<PremiumPurchase | null>(null)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [statusFilter, setStatusFilter] = useState('all')
  const [checking, setChecking] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' | 'info' } | null>(
    null,
  )

  const lookupId = searchParams.get('paymentId')
  const lookupOrder =
    searchParams.get('orderCode') ?? searchParams.get('orderId')

  const loadFn = useCallback(async () => {
    const [catalog, current] = await Promise.allSettled([
      getSubscriptionPackages(),
      getMySubscription(),
    ])
    if (catalog.status === 'fulfilled') {
      setPackages(catalog.value)
      const firstPremium = catalog.value.find((p) => p.tier === SubscriptionTier.Premium)
      setSelectedCode((prev) => prev ?? firstPremium?.code ?? catalog.value[0]?.code ?? null)
    }
    if (current.status === 'fulfilled') {
      setMine(current.value)
      setSubscriptionError('')
    } else {
      setMine(null)
      setSubscriptionError('Chưa tải được gói đang dùng. Bấm Làm mới để thử lại.')
    }
    if (catalog.status === 'rejected') throw catalog.reason
  }, [])

  useEffect(() => {
    let disposed = false
    let checkingSubscription = false
    const check = async () => {
      if (checkingSubscription || document.hidden) return
      checkingSubscription = true
      try {
        const snapshot = await getMySubscription()
        if (!disposed) {
          setMine(snapshot)
          setSubscriptionError('')
          await refreshProfile()
        }
      } catch {
        if (!disposed) setSubscriptionError('Không thể cập nhật gói. Thông tin bên dưới là lần kiểm tra gần nhất.')
      } finally { checkingSubscription = false }
    }
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    return () => { disposed = true; window.removeEventListener('focus', check); document.removeEventListener('visibilitychange', check) }
  }, [refreshProfile])

  const { showLoader, onIntroComplete, error, disrupted, reload: reloadMain } = usePersistentLoad(loadFn, [])
  const loadExtras = useCallback(async () => {
    setHistoryLoading(true)
    setWalletLoading(true)
    await Promise.allSettled([
      getPayments({ take: 30 }).then(history => {
        setPayments(history)
        setHistoryError('')
      }).catch(() => setHistoryError('Chưa tải được lịch sử thanh toán. Gói hiện tại vẫn được kiểm tra riêng.'))
        .finally(() => setHistoryLoading(false)),
      getMyWallet().then(wallet => {
        setWalletBalance(wallet.balance)
        setWalletError('')
      }).catch(() => { setWalletBalance(null); setWalletError('Chưa tải được số dư ví. Vui lòng làm mới.') })
        .finally(() => setWalletLoading(false)),
    ])
  }, [])
  const { reload: reloadExtras } = usePersistentLoad(loadExtras, [])
  const reload = useCallback(async () => {
    await Promise.all([reloadMain(), reloadExtras()])
  }, [reloadMain, reloadExtras])

  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(null), 4200)
    return () => window.clearTimeout(t)
  }, [toast])

  useEffect(() => {
    if (lookupId || lookupOrder) {
      navigate(paymentReturnUrl(searchParams), { replace: true })
    }
  }, [lookupId, lookupOrder, navigate, searchParams])

  const hasPending = payments.some((payment) => payment.status === PaymentStatus.Pending)
  useEffect(() => {
    if (tab !== 'history' || !hasPending) return
    let disposed = false
    let inFlight = false
    const update = async () => {
      if (inFlight || document.visibilityState !== 'visible') return
      inFlight = true
      try {
        const history = await getPayments({ take: 30 })
        if (!disposed) {
          setPayments(history)
          setHistoryError('')
        }
      } catch (err) {
        if (!disposed) setHistoryError(getErrorMessage(err, 'Chưa thể cập nhật giao dịch.'))
      } finally {
        inFlight = false
      }
    }
    const timer = window.setInterval(() => void update(), 10000)
    document.addEventListener('visibilitychange', update)
    window.addEventListener('online', update)
    return () => {
      disposed = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', update)
      window.removeEventListener('online', update)
    }
  }, [tab, hasPending])

  const showToast = (message: string, tone: 'success' | 'error' | 'info' = 'info') => {
    setToast({ message, tone })
  }

  useEffect(() => () => promotionRequest.current?.abort(), [])

  const resetPromotion = () => {
    promotionRequest.current?.abort()
    promotionRequest.current = null
    setPromotionInput('')
    setPromotion(null)
    setPromotionPending(false)
    setPromotionError('')
  }

  const promotionFor = (plan: SubscriptionPackage) =>
    promotion?.packageCode === plan.code && promotion.listedPrice === plan.price ? promotion : null

  const applyPromotion = async (plan: SubscriptionPackage) => {
    const code = promotionInput.trim()
    const hasVoucher = vipVoucher?.packageCode === plan.code && vipVoucher.amount === plan.price
    if (!code || promotionRequest.current || busyCode || needsProfileSetup || purchaseConfirmation || hasVoucher || promotionFor(plan)) return
    const controller = new AbortController()
    promotionRequest.current = controller
    setPromotionPending(true)
    setPromotionError('')
    try {
      const quote = await quotePremiumWalletPromotion(plan.code, code, controller.signal)
      if (!controller.signal.aborted) setPromotion({ ...quote, packageCode: plan.code, listedPrice: plan.price })
    } catch (error) {
      if (!controller.signal.aborted) setPromotionError(getErrorMessage(error, 'Chưa kiểm tra được mã giảm giá.'))
    } finally {
      if (!controller.signal.aborted) {
        promotionRequest.current = null
        setPromotionPending(false)
      }
    }
  }

  const startCheckout = async (purchase: PremiumPurchase) => {
    const { plan: { code: packageCode }, method, amountDue, promotionCode } = purchase
    if (method === 'wallet' || checkoutGuard.current || busyCode || needsProfileSetup) return
    checkoutGuard.current = true
    trackFunnelEvent('begin_checkout', { item_category: 'premium' })
    setBusyCode(packageCode)
    setBusyMethod(method)
    try {
      const momoWallet = isMomoWallet(method) ? method : undefined
      const res = method === 'payos'
        ? await createPremiumPayOsPayment(packageCode, amountDue, promotionCode)
        : await createPremiumMomoPayment(packageCode, amountDue, momoWallet, promotionCode)
      setPayPickerCode(null)
      navigate(paymentWaitingUrl(res.paymentId))
    } catch (err) {
      showToast(getErrorMessage(err, 'Không tạo được thanh toán gói'), 'error')
      if (err instanceof ApiRequestError && err.status === 400 && (err.body.errors?.promotionCode || err.body.errors?.expectedAmount || err.body.errors?.packageCode)) {
        resetPromotion()
        void reload()
      }
    } finally {
      setBusyCode(null)
      setBusyMethod(null)
      checkoutGuard.current = false
      setPurchaseConfirmation(null)
    }
  }

  const checkoutWithWallet = async (purchase: PremiumPurchase) => {
    if (checkoutGuard.current || needsProfileSetup || vipVoucher?.pending) return
    const { plan } = purchase
    trackFunnelEvent('begin_checkout', { item_category: 'premium' })
    checkoutGuard.current = true
    setBusyCode(plan.code)
    setBusyMethod('wallet')
    let paid = false
    try {
      // Keep this ID across retries, including an ambiguous network timeout.
      const storageKey = `homeji-premium-wallet:${plan.code}`
      let requestId = sessionStorage.getItem(storageKey)
      if (!requestId) { requestId = crypto.randomUUID(); sessionStorage.setItem(storageKey, requestId) }
      await createPremiumWalletPayment(plan.code, requestId, purchase.amountDue, purchase.voucherId, purchase.promotionCode)
      paid = true
      setVipVoucher(null)
      resetPromotion()
      try { sessionStorage.removeItem(storageKey) } catch { /* A retained key remains safe to replay. */ }
      setPayPickerCode(null)
      showToast('Thanh toán bằng ví thành công. Gói Premium đã được kích hoạt.', 'success')
    } catch (err) {
      const uncertain = err instanceof ApiRequestError && (err.status === 0 || err.status === 408 || err.status >= 500)
      showToast(uncertain ? 'Chưa xác nhận được kết quả. Kiểm tra lịch sử hoặc thử lại; hệ thống giữ cùng mã yêu cầu để tránh trừ tiền hai lần.' : getErrorMessage(err, 'Không thể thanh toán bằng ví.'), 'error')
      if (err instanceof ApiRequestError && err.status === 400) {
        void getMyWallet().then(wallet => setWalletBalance(wallet.balance)).catch(() => setWalletBalance(null))
        if (err.body.errors?.packageCode || (purchase.promotionCode && (err.body.errors?.promotionCode || err.body.errors?.expectedAmount))) {
          resetPromotion()
          void reload()
        }
      }
    } finally {
      if (paid) await Promise.allSettled([reload(), refreshProfile()])
      setBusyCode(null)
      setBusyMethod(null)
      checkoutGuard.current = false
      setPurchaseConfirmation(null)
    }
  }

  const confirmPurchase = (plan: SubscriptionPackage, method: PremiumPurchase['method']) => {
    if (checkoutGuard.current || busyCode || needsProfileSetup || isPurchaseLocked(plan)) return
    const voucher = vipVoucher?.packageCode === plan.code && vipVoucher.amount === plan.price ? vipVoucher : null
    const appliedPromotion = promotionFor(plan)
    if (voucher?.pending || (plan.code === payPickerCode && promotionPending)
      || (method !== 'wallet' && voucher)) return
    const discount = appliedPromotion?.discount ?? voucher?.discount ?? 0
    const amountDue = appliedPromotion?.amountDue ?? plan.price - discount
    if (method === 'wallet' && (walletLoading || walletBalance === null || walletBalance < amountDue)) return
    setPurchaseConfirmation({
      plan, method, amountDue, discount, voucherId: voucher?.id,
      promotionCode: appliedPromotion?.code, basePrice: appliedPromotion?.basePrice,
    })
  }

  const refreshActivePayment = async () => {
    if (!activePayment || checking) return
    setChecking(true)
    try {
      const detail = await getPayment(activePayment.id)
      setPayments((prev) => prev.map((p) => (p.id === detail.id ? detail : p)))
      setHistoryError('')
      if (detail.status === PaymentStatus.Completed) {
        await refreshProfile()
        setMine(await getMySubscription())
        showToast('Thanh toán thành công. Gói Premium đã được kích hoạt.', 'success')
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Không kiểm tra được giao dịch'), 'error')
    } finally {
      setChecking(false)
    }
  }

  const handlePaymentCancellation = (updated: Payment) => {
    setPayments(previous => previous.map(payment => payment.id === updated.id ? updated : payment))
    if (updated.status === PaymentStatus.Completed) {
      showToast('Homeji đã xác nhận đơn này được thanh toán.', 'info')
      void reload()
    } else if (updated.status === PaymentStatus.Cancelled) {
      showToast('Đã hủy đơn thanh toán.', 'success')
    }
  }

  const handlePaymentCancellationError = (message: string) => {
    showToast(message, 'error')
    void reload()
  }

  if (showLoader) {
    return disrupted ? (
      <><button type="button" className="btn btn-secondary" onClick={() => void reload()}>Thử lại</button><HomejiLoader
        fullPage={!embedded}
        label="Đang tải gói đăng ký..."
        onIntroComplete={onIntroComplete}
        message={error}
      /></>
    ) : (
      <div className={embedded ? 'map-embed payment-embed' : 'container page payment-page'}>
        <PaymentsSkeleton />
      </div>
    )
  }

  const premiumPlans = packages.filter((p) => p.tier === SubscriptionTier.Premium)
  const shortestPremiumPlan = premiumPlans.reduce<SubscriptionPackage | null>(
    (shortest, candidate) => (!shortest || candidate.durationDays < shortest.durationDays ? candidate : shortest),
    null,
  )
  const baselineDailyRate = shortestPremiumPlan
    ? getDailyEquivalentAmount(shortestPremiumPlan.price, shortestPremiumPlan.durationDays)
    : null
  const premiumAreaLimit = premiumPlans.some(plan => plan.maxFollowedAreas === 30) ? 30 : 10
  const premiumComparisonLimit = premiumPlans.some(plan => plan.maxComparedPosts === 5) ? 5 : 3
  const basicPlan = packages.find((p) => p.tier === SubscriptionTier.Basic)
  const displayPlans = sortPlansForDisplay([
    ...(basicPlan ? [basicPlan] : []),
    ...premiumPlans,
  ])

  const current = currentSubscription(mine)
  const currentLabel = current.label

  const filteredPayments = payments.filter((payment) => statusFilter === 'all' || String(payment.status) === statusFilter)
  const activePayment = filteredPayments.find((payment) => payment.id === activeId) ?? filteredPayments[0] ?? null
  const pendingCount = payments.filter((payment) => payment.status === PaymentStatus.Pending).length
  const paidPayments = payments.filter((payment) => payment.status === PaymentStatus.Completed)
  const paidTotal = paidPayments.reduce((sum, payment) => sum + payment.amount, 0)

  const pendingPayment = payments.find((payment) => payment.status === PaymentStatus.Pending) ?? null
  const planName = (payment: Payment) =>
    payment.packageCode ? packages.find((plan) => plan.code === payment.packageCode)?.name ?? payment.description : payment.description

  return (
    <div className={`payment-page pay-v2${embedded ? ' payment-embed map-embed' : ' container page'}`}>
      {purchaseConfirmation ? <PremiumPurchaseConfirmation purchase={purchaseConfirmation} walletBalance={walletBalance} busy={busyCode !== null}
        onCancel={() => { if (!checkoutGuard.current) setPurchaseConfirmation(null) }}
        onConfirm={() => { if (purchaseConfirmation.method === 'wallet') void checkoutWithWallet(purchaseConfirmation); else void startCheckout(purchaseConfirmation) }} /> : null}
      <header className="pay-head">
        <RevealText as="h1" className="pay-head__title" text="Gói Premium" />
        <p className="pay-head__lead">
          {tab === 'history'
            ? 'Xem gói đang dùng và các lần thanh toán.'
            : 'Xem giá, thời hạn và quyền lợi của từng gói.'}
        </p>
      </header>

      <PageNotice message={error && !disrupted ? error : ''} tone="error" />
      <PageNotice message={subscriptionError} tone="error" />
      {error || subscriptionError ? <button type="button" className="btn btn-secondary" onClick={() => void reloadMain()}>Thử lại</button> : null}

      <section className="pay-current" aria-label="Gói hiện tại">
        <span className="pay-current__icon" aria-hidden="true"><ShellIcon name="shield" /></span>
        <div className="pay-current__copy">
          <p className="pay-label">Gói hiện tại</p>
          <p className="pay-current__name">
            <strong>{currentLabel}</strong>
            <span className={`pay-pill${current.premium === null ? '' : ' is-green'}`}>
              {current.premium === null ? 'Chưa tải được' : 'Đang dùng'}
            </span>
          </p>
          <p className="pay-current__meta">
            {mine?.premiumExpiresAt
              ? `Hết hạn ${formatDate(mine.premiumExpiresAt)}`
              : mine?.isPremium
                ? 'Quyền lợi Premium đang được kích hoạt cho tài khoản của bạn.'
                : 'Gói Premium giúp tin đăng được ưu tiên hiển thị và có nhãn Premium.'}
          </p>
        </div>
        <div className="pay-current__actions" data-glass-exclude>
          <span className="pay-pill pay-current__wallet">Ví Homeji: {walletBalance === null ? (walletLoading ? 'Đang tải…' : '—') : formatPrice(walletBalance)}</span>
          <Link className="pay-btn pay-btn--primary" to={marketplaceHref('wallet')}>Nạp tiền vào ví</Link>
          <button type="button" className="pay-btn" onClick={() => void reload()}>Cập nhật số dư</button>
        </div>
      </section>

      <LiquidTabList className="pay-tabs" role="tablist" aria-label="Gói và giao dịch">
        {(['plans', 'history'] as const).map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            className={tab === value ? 'is-active' : ''}
            onClick={() => setTab(value)}
          >
            <span className="pay-tabs__text">
              {value === 'plans' ? 'Các gói' : 'Giao dịch'}
              {value === 'history' && pendingCount > 0 ? <em>{pendingCount}</em> : null}
            </span>
          </button>
        ))}
      </LiquidTabList>

      {tab === 'plans' ? (
        <div className="pay-plans">
          <h2 className="sr-only">Các gói</h2>
          <div className={`pay-plan-grid${payPickerCode ? ' has-picker' : ''}`} style={{ ['--pay-cols' as string]: String(Math.max(1, Math.min(4, displayPlans.length))) }}>
            {displayPlans.map((plan, index) => {
              const view = getPlanDisplay(plan)
              const isPremium = plan.tier === SubscriptionTier.Premium && plan.price > 0
              const purchaseLocked = isPurchaseLocked(plan)
              const isCurrent = isPremium
                ? !!(current.premium && current.code === plan.code.trim().toUpperCase())
                : current.premium === false
              const busy = busyCode !== null || needsProfileSetup
              const planVoucher = vipVoucher?.packageCode === plan.code && vipVoucher.amount === plan.price ? vipVoucher : null
              const planPromotion = promotionFor(plan)
              const quotingPromotion = payPickerCode === plan.code && promotionPending
              const gatewayDisabled = busy || Boolean(planVoucher) || quotingPromotion
              const amountDue = planPromotion?.amountDue ?? plan.price - (planVoucher?.discount ?? 0)
              const dailyAmount = isPremium ? getDailyEquivalentAmount(amountDue, plan.durationDays) : null
              const previousDailyAmount = isPremium && plan.originalPrice && plan.originalPrice > plan.price
                ? getDailyEquivalentAmount(plan.originalPrice, plan.durationDays)
                : null
              const discountPercent = plan.originalPrice && plan.originalPrice > plan.price
                ? Math.round((plan.originalPrice - plan.price) / plan.originalPrice * 100)
                : 0
              const savingsVsBaselinePercent = isPremium && discountPercent === 0 && baselineDailyRate && dailyAmount && plan.durationDays > (shortestPremiumPlan?.durationDays ?? 0)
                ? Math.max(0, Math.round((1 - dailyAmount / baselineDailyRate) * 100))
                : 0
              const effectiveSavePercent = discountPercent > 0 ? discountPercent : savingsVsBaselinePercent
              const pickingPay = payPickerCode === plan.code
              const isRecommended = !isCurrent && isPremium && (plan.durationDays === 30 || (!displayPlans.some((p) => p.tier === SubscriptionTier.Premium && p.durationDays === 30) && index === 1))

              return (
                <motion.article
                  key={plan.code}
                  data-plan-tone={view.tone}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.35, delay: index * 0.05, ease: [0.22, 1, 0.36, 1] }}
                  className={[
                    'pay-plan',
                    isRecommended ? 'is-recommended' : '',
                    selectedCode === plan.code ? 'is-selected' : '',
                    isCurrent ? 'is-current' : '',
                    pickingPay ? 'is-paying' : '',
                    expandedPlans.has(plan.code) ? 'is-expanded' : '',
                  ].filter(Boolean).join(' ')}
                >
                  <div className="pay-plan__identity">
                    <span className="pay-plan__icon" aria-hidden="true">
                      {isPremium ? <CrownIcon size={16} /> : <ShieldCheckIcon size={16} />}
                    </span>
                    <small className="pay-plan__tier-tag">{isPremium ? 'Premium' : 'Cơ bản'}</small>
                    {isRecommended ? (
                      <span className="pay-plan__recommended-badge" aria-label="Gói được khuyên dùng">
                        <StarIcon size={11} fill="currentColor" />
                        <span>Khuyên dùng</span>
                      </span>
                    ) : isCurrent ? (
                      <em className="pay-plan__current-tag">Đang dùng</em>
                    ) : effectiveSavePercent > 0 ? (
                      <span className="pay-plan__save-badge">Tiết kiệm {effectiveSavePercent}%</span>
                    ) : null}
                  </div>
                  <div className="pay-plan__heading">
                    <h3>{view.title}</h3>
                    <p className="pay-plan__duration">
                      {isPremium ? `Thời hạn ${plan.durationDays} ngày` : 'Dành cho mọi tài khoản'}
                    </p>
                  </div>
                  <div className="pay-plan__price-box">
                    <p className="pay-plan__rate-label">
                      <span>{isPremium ? 'Chi phí mỗi ngày' : 'Chi phí sử dụng'}</span>
                      {isPremium && isRecommended && effectiveSavePercent > 0 ? (
                        <strong>Giảm {effectiveSavePercent}%</strong>
                      ) : isPremium && discountPercent > 0 && !isRecommended ? (
                        <strong>Giảm {discountPercent}%</strong>
                      ) : null}
                    </p>
                    <p className={`pay-plan__price${isPremium ? ' is-daily-rate' : ''}`}>
                      {isPremium && previousDailyAmount ? <del>{formatPrice(previousDailyAmount)}</del> : null}
                      <strong>{isPremium && dailyAmount !== null ? formatPrice(dailyAmount) : formatPrice(0)}</strong>
                      <small>{isPremium ? '/ ngày' : '/ không giới hạn'}</small>
                    </p>
                    {plan.offerUsed ? <p className="pay-plan__offer-used">Ưu đãi đợt này đã dùng. Bạn vẫn có thể gia hạn với giá thường.</p> : null}
                    <p className="pay-plan__total">
                      {isPremium ? (
                        <>
                          <span>Tổng</span>
                          <strong>{formatPrice(amountDue)}</strong>
                          <span>/ {plan.durationDays} ngày</span>
                        </>
                      ) : (
                        <span>Mặc định · Không giới hạn thời gian</span>
                      )}
                    </p>
                  </div>
                  <ul className="pay-plan__benefits-list">
                    {view.benefits.map((benefit) => <li key={benefit}>{benefit}</li>)}
                  </ul>
                  {view.benefits.length > 3 && !expandedPlans.has(plan.code) ? (
                    <button type="button" className="pay-plan__more" onClick={() => setExpandedPlans(prev => new Set(prev).add(plan.code))}>
                      Xem thêm {view.benefits.length - 3} quyền lợi
                    </button>
                  ) : null}

                  <div className="pay-plan__actions">
                    {!isPremium ? (
                      <span className="pay-btn pay-btn--current" data-glass-exclude>{isCurrent ? <><CheckIcon size={14} /> Gói hiện tại</> : 'Gói miễn phí'}</span>
                    ) : purchaseLocked ? (
                      <>
                        <button type="button" className="pay-btn pay-btn--current" disabled>Đã khóa</button>
                        <p className="pay-plan__offer-used">Bạn còn thời hạn gói Premium cao hơn.</p>
                      </>
                    ) : isCurrent ? (
                      <button type="button" className="pay-btn pay-btn--primary" disabled={busy} onClick={() => { setVipVoucher(null); resetPromotion(); setPayPickerCode(plan.code) }}>Gia hạn</button>
                    ) : (
                      <button
                        type="button"
                        className="pay-btn pay-btn--primary"
                        disabled={busy}
                        onClick={() => {
                          setVipVoucher(null)
                          resetPromotion()
                          setPayPickerCode(plan.code)
                        }}
                      >
                        Chọn gói
                      </button>
                    )}
                    {isPremium && !purchaseLocked ? <PayPalComingSoon quick /> : null}
                  </div>
                  {pickingPay ? <PremiumPaymentPicker name={view.title} durationDays={plan.durationDays} amount={amountDue}
                    busy={busy || purchaseConfirmation !== null} onClose={() => { setVipVoucher(null); resetPromotion(); setPayPickerCode(null) }}>
                      <motion.div
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.2 }}
                        className="pay-plan__methods"
                        data-glass-exclude
                        role="group"
                        aria-label="Chọn hình thức thanh toán"
                      >
                        <div className="pay-wallet-card">
                          <div className="pay-wallet-card__balance"><span>Ví Homeji</span><strong>{walletBalance === null ? (walletLoading ? 'Đang tải…' : 'Chưa tải được') : formatPrice(walletBalance)}</strong></div>
                          <button type="button" className="pay-method pay-wallet-method" disabled={busy || Boolean(planVoucher?.pending) || quotingPromotion || walletLoading || walletBalance === null || walletBalance < amountDue} onClick={() => confirmPurchase(plan, 'wallet')}>
                            Thanh toán bằng ví
                            <small>{walletBalance !== null && walletBalance < amountDue ? `Còn thiếu ${formatPrice(amountDue - walletBalance)}` : formatPrice(amountDue)}</small>
                          </button>
                        </div>
                        {walletError && <><p className="pay-wallet-note is-error" role="status">{walletError}</p><button type="button" className="btn btn-secondary" onClick={() => void reloadExtras()}>Thử lại</button></>}
                        {walletBalance !== null && walletBalance < amountDue && <Link className="pay-wallet-note" to={marketplaceHref('wallet')}>Nạp thêm tiền vào ví</Link>}
                        {/* Optional: the voucher only applies to wallet payments, so it stays folded under the wallet. */}
                        <Disclosure className="pay-voucher-panel" title="Ưu đãi thanh toán" summary="Voucher giới thiệu hoặc mã giảm giá, áp dụng khi trả bằng Ví Homeji.">
                          <VoucherPicker
                            key={plan.code + ':' + plan.price}
                            purpose="vip"
                            amount={plan.price}
                            disabled={busy || purchaseConfirmation !== null}
                            onChange={value => setVipVoucher(value ? { ...value, packageCode: plan.code } : null)}
                            customCode={{
                              onDeselect: resetPromotion,
                              content: <form className="pay-promotion-form" onSubmit={event => { event.preventDefault(); void applyPromotion(plan) }}>
                                <label htmlFor={promotionInputId}>Mã giảm giá</label>
                                <div className="pay-promotion-code">
                                  <input id={promotionInputId} type="text" maxLength={80} autoCapitalize="none" spellCheck={false}
                                    value={promotionInput} disabled={busy || purchaseConfirmation !== null || quotingPromotion || Boolean(planPromotion)}
                                    onChange={event => { setPromotionInput(event.target.value); setPromotionError('') }} />
                                  {planPromotion
                                    ? <button type="button" className="pay-btn" disabled={busy || purchaseConfirmation !== null} onClick={resetPromotion}>Bỏ mã</button>
                                    : <button type="submit" className="pay-btn" disabled={busy || purchaseConfirmation !== null || quotingPromotion || !promotionInput.trim()}>
                                        {quotingPromotion ? 'Đang kiểm tra…' : 'Áp dụng'}
                                      </button>}
                                </div>
                                {promotionError && <p role="alert">{promotionError}</p>}
                                {planPromotion && <p className="pay-voucher-summary" role="status">Mã giảm {formatPrice(planPromotion.discount)} · Còn trả {formatPrice(amountDue)}.</p>}
                              </form>,
                            }}
                          />
                        </Disclosure>
                        {planVoucher && !planVoucher.pending && <p className="pay-voucher-summary" role="status">Voucher giảm {formatPrice(planVoucher.discount)} · Còn trả {formatPrice(amountDue)} bằng ví.</p>}
                        <div className="pay-plan__external-methods">
                          <button type="button" className="pay-method is-momo" disabled={gatewayDisabled} onClick={() => confirmPurchase(plan, 'momo')}>
                            {busy && busyMethod === 'momo' ? 'Đang tạo…' : <><MomoBadge compact /><span className="sr-only">MoMo</span></>}
                          </button>
                          <button type="button" className="pay-method is-payos" disabled={gatewayDisabled} onClick={() => confirmPurchase(plan, 'payos')}>
                            {busy && busyMethod === 'payos' ? 'Đang tạo…' : <><PayOsBadge compact /><span className="sr-only">PayOS</span></>}
                          </button>
                          <PayPalComingSoon />
                          {momoWallets.map(wallet => (
                            <button key={wallet} type="button" className="pay-method" disabled={gatewayDisabled} onClick={() => confirmPurchase(plan, wallet)}>
                              {busy && busyMethod === wallet ? 'Đang tạo…' : `${momoWalletLabels[wallet]} qua MoMo`}
                            </button>
                          ))}
                        </div>
                        <button type="button" className="pay-plan__cancel" disabled={busy} onClick={() => { setVipVoucher(null); resetPromotion(); setPayPickerCode(null) }}>
                          Đóng lựa chọn
                        </button>
                      </motion.div>
                  </PremiumPaymentPicker> : null}
                </motion.article>
              )
            })}
          </div>

          {premiumPlans.length === 0 ? (
            <div className="pay-empty-line">Chưa có gói Premium để đăng ký.</div>
          ) : null}

          <PremiumListingPreview maxFollowedAreas={premiumAreaLimit} maxComparedPosts={premiumComparisonLimit} />
          <section className="pay-compare" aria-labelledby="pay-compare-title">
            <h2 id="pay-compare-title" className="pay-compare__title">So sánh quyền lợi</h2>
            <table>
              <thead>
                <tr>
                  <th scope="col">Quyền lợi</th>
                  <th scope="col">Miễn phí</th>
                  <th scope="col">Premium</th>
                </tr>
              </thead>
              <tbody>
                <tr><th scope="row">Tìm và lưu phòng</th><td>Có</td><td className="is-accent">Có</td></tr>
                <tr><th scope="row">Theo dõi khu vực để nhận tin mới</th><td>Tối đa 10</td><td className="is-accent">Tối đa {premiumAreaLimit}</td></tr>
                <tr><th scope="row">So sánh trong mục Đã lưu</th><td>Tối đa 3 phòng/lần</td><td className="is-accent">Tối đa {premiumComparisonLimit} phòng/lần</td></tr>
                <tr><th scope="row">Nhãn Premium trên tin</th><td>Không</td><td className="is-accent">Có</td></tr>
                <tr><th scope="row">Khung viền nổi bật cho tin phòng</th><td>Không</td><td className="is-accent">Có, kèm hiệu ứng nhẹ</td></tr>
                <tr><th scope="row">Ưu tiên hiển thị tin đăng</th><td>Không</td><td className="is-accent">Có</td></tr>
                <tr><th scope="row">Trợ lý Agent AI &amp; soạn bài từ ảnh</th><td>1 lượt miễn phí / tuần</td><td className="is-accent">Không giới hạn, đăng sau khi xác nhận</td></tr>
              </tbody>
            </table>
          </section>
          <p className="pay-foot"><ShellIcon name="shield" />Thanh toán bằng Ví Homeji, MoMo hoặc PayOS. Đơn chờ tự hủy sau 15 phút.</p>
        </div>
      ) : null}

      {tab === 'history' ? (
        <section className="pay-history" aria-label="Lịch sử giao dịch">
          {pendingPayment ? (
            <div className="pay-pending">
              <span className="pay-pill is-amber">Chờ thanh toán</span>
              <p>
                <strong>{planName(pendingPayment)} · {formatPrice(pendingPayment.amount)}</strong>
                <span> — tự hủy sau 15 phút kể từ lúc tạo</span>
              </p>
              <Link className="pay-btn pay-btn--primary" to={paymentWaitingUrl(pendingPayment.id)}>Tiếp tục thanh toán →</Link>
              <CancelPendingPaymentButton key={pendingPayment.id} payment={pendingPayment} className="pay-btn"
                onUpdated={handlePaymentCancellation} onError={handlePaymentCancellationError} />
            </div>
          ) : null}

          {historyLoading ? <p role="status">Đang tải lịch sử thanh toán…</p> : null}
          <div className="pay-stats">
            <div><span className="pay-label">Đã thanh toán</span><strong>{historyError || historyLoading ? '—' : formatPrice(paidTotal)}</strong><small>{historyError || historyLoading ? (historyLoading ? 'Đang tải giao dịch…' : 'Chưa cập nhật được dữ liệu') : `${paidPayments.length} giao dịch hoàn tất`}</small></div>
            <div><span className="pay-label">Chờ thanh toán</span><strong>{historyError || historyLoading ? '—' : String(pendingCount)}</strong><small>Tự hủy sau 15 phút</small></div>
            <div><span className="pay-label">Gần đây</span><strong>{historyError || historyLoading ? '—' : String(payments.length)}</strong><small>Tối đa 30 giao dịch mới nhất</small></div>
          </div>

          <div className={`pay-history__layout${activePayment ? '' : ' is-single'}`}>
            <div className="pay-history__card">
              <div className="pay-history__toolbar">
                <h2>Lịch sử giao dịch</h2>
                <label className="pay-filter">
                  <span className="sr-only">Lọc trạng thái giao dịch</span>
                  <ChoicePicker value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                    <option value="all">Tất cả trạng thái</option>
                    <option value={PaymentStatus.Pending}>Chờ thanh toán</option>
                    <option value={PaymentStatus.Completed}>Hoàn tất</option>
                    <option value={PaymentStatus.Cancelled}>Đã hủy</option>
                    <option value={PaymentStatus.Failed}>Thất bại</option>
                    <option value={PaymentStatus.Expired}>Hết hạn</option>
                  </ChoicePicker>
                </label>
              </div>
              {historyError && <p className="payment-inline-error" role="alert">{historyError}</p>}
              {historyLoading && payments.length === 0 ? <p role="status">Đang tải giao dịch…</p> : historyError && payments.length === 0 ? (
                <div className="pay-empty"><ShellIcon name="receipt" /><h3>Chưa thể tải giao dịch</h3><p>Không thể xác định lịch sử trong lần kiểm tra này.</p><button type="button" className="pay-btn pay-btn--primary" onClick={() => void reload()}>Thử lại</button></div>
              ) : filteredPayments.length === 0 ? (
                <div className="pay-empty"><ShellIcon name="receipt" /><h3>{payments.length === 0 ? 'Chưa có giao dịch' : 'Không có giao dịch phù hợp'}</h3><p>{payments.length === 0 ? 'Giao dịch sẽ xuất hiện tại đây khi bạn đăng ký gói.' : 'Thử chọn một trạng thái khác để xem giao dịch.'}</p>{payments.length === 0 && <button type="button" className="pay-btn pay-btn--primary" onClick={() => setTab('plans')}>Xem các gói</button>}</div>
              ) : (
                <div className="pay-table" role="list">
                  <div className="pay-table__head" aria-hidden="true">
                    <span>Gói</span><span>Phương thức</span><span>Thời gian</span><span className="is-num">Số tiền</span><span>Trạng thái</span>
                  </div>
                  {filteredPayments.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      role="listitem"
                      className={`pay-table__row${activePayment?.id === p.id ? ' is-active' : ''}`}
                      onClick={() => setActiveId(p.id)}
                      aria-pressed={activePayment?.id === p.id}
                    >
                      <span className="pay-table__plan"><strong>{planName(p)}</strong></span>
                      <span className="pay-table__method"><span className="sr-only">{paymentMethodShortLabel[p.method]}</span><PaymentMethodBadges method={p.method} compact /></span>
                      <time className="pay-table__time" dateTime={p.createdAt} title={formatDate(p.createdAt)}>{formatPaymentHistoryTime(p.createdAt)}</time>
                      <span className="pay-table__amount">{formatPrice(p.amount)}</span>
                      <span className="pay-table__status"><PaymentStatusBadge status={p.status} /></span>
                    </button>
                  ))}
                </div>
              )}
              <p className="pay-foot is-left"><ShellIcon name="shield" />Trạng thái thanh toán được xác nhận bởi hệ thống. Chọn một giao dịch để xem chi tiết.</p>
            </div>
            {activePayment && (
              <aside className="payment-detail-card pay-detail">
                <PaymentDetails payment={activePayment} />
                <Link className="pay-btn" to="/receipts">Xem biên nhận & tải bill PDF →</Link>
                {activePayment.status === PaymentStatus.Pending ? (
                  <>
                    <div className="payment-detail-note is-pending"><p>Đơn tự hủy nếu chưa thanh toán trong 15 phút kể từ lúc tạo.</p></div>
                    <Link className="pay-btn pay-btn--primary" to={paymentWaitingUrl(activePayment.id)}>Tiếp tục thanh toán →</Link>
                    {pendingPayment?.id !== activePayment.id && <CancelPendingPaymentButton key={activePayment.id} payment={activePayment} className="pay-btn"
                      onUpdated={handlePaymentCancellation} onError={handlePaymentCancellationError} />}
                  </>
                ) : activePayment.status === PaymentStatus.Cancelled || activePayment.status === PaymentStatus.Expired ? (
                  <div className="payment-detail-note"><p>{activePayment.providerMessage || 'Đơn đã hủy. Bạn có thể tạo một giao dịch mới.'}</p></div>
                ) : null}
                <button type="button" className="pay-btn" disabled={checking} onClick={() => void refreshActivePayment()}>
                  {checking ? 'Đang kiểm tra…' : 'Cập nhật trạng thái'}
                </button>
              </aside>
            )}
          </div>
        </section>
      ) : null}

      <MapToast
        message={toast?.message ?? null}
        tone={toast?.tone ?? 'info'}
        onDismiss={() => setToast(null)}
      />
    </div>
  )
}

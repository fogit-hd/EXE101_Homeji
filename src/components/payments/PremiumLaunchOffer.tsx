import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import { getSubscriptionPackages, NotificationType, type SubscriptionPackage } from '../../api'
import { getPremiumPriceAnnouncements, type PremiumPriceAnnouncement } from '../../api/premiumPricing'
import { getMaintenanceAnnouncements, type MaintenanceAnnouncement } from '../../api/maintenance'
import { NOTIFICATION_RECEIVED, NOTIFICATION_CONNECTED } from '../../lib/sellerOrderAlerts'
import { formatPrice } from '../../lib/labels'
import { formatDailyEquivalentPrice, getDailyEquivalentAmount } from '../../lib/subscriptionPlanDisplay'
import { useBrandIntroComplete } from '../../hooks/useBrandIntroComplete'
import { useAuth } from '../../contexts/AuthContext'
import { describeMaintenanceSchedule, splitMaintenanceMessage } from '../../lib/maintenanceNotice'
import './PremiumLaunchOffer.css'

const seenKey = 'homeji-seen-price-announcements'
function readSeen(): string[] { try { const value: unknown = JSON.parse(localStorage.getItem(seenKey) || '[]'); return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [] } catch { return [] } }
export function PremiumLaunchOffer() {
  const [plan, setPlan] = useState<SubscriptionPackage | null>(null)
  const [catalog, setCatalog] = useState<SubscriptionPackage[]>([])
  const [changes, setChanges] = useState<PremiumPriceAnnouncement[]>([])
  const [maintenanceNotices, setMaintenanceNotices] = useState<MaintenanceAnnouncement[]>([])
  const [maintenanceLoaded, setMaintenanceLoaded] = useState(false)
  const [seen, setSeen] = useState(readSeen)
  const [dismissed, setDismissed] = useState(false)
  const [now, setNow] = useState(Date.now)
  const dialog = useRef<HTMLDialogElement>(null)
  const location = useLocation()
  const navigate = useNavigate()
  const brandIntroComplete = useBrandIntroComplete()
  const { isAuthenticated } = useAuth()
  useEffect(() => {
    let active = true
    const load = () => {
      void getMaintenanceAnnouncements().then(rows => {
        if (active) { setMaintenanceNotices(rows); setNow(Date.now()) }
      }).catch(() => {}).finally(() => { if (active) setMaintenanceLoaded(true) })
    }
    const onNotification = (event: Event) => {
      const notification = (event as CustomEvent<{ notification?: { type: number } }>).detail?.notification
      if (notification?.type === NotificationType.MaintenanceAnnouncement) load()
    }
    load()
    // A hidden tab cannot show the notice; focusing it loads again straight away.
    const timer = setInterval(() => { if (!document.hidden) load() }, 30_000)
    window.addEventListener('focus', load)
    window.addEventListener(NOTIFICATION_RECEIVED, onNotification)
    window.addEventListener(NOTIFICATION_CONNECTED, load)
    return () => {
      active = false
      clearInterval(timer)
      window.removeEventListener('focus', load)
      window.removeEventListener(NOTIFICATION_RECEIVED, onNotification)
      window.removeEventListener(NOTIFICATION_CONNECTED, load)
    }
  }, [])
  useEffect(() => {
    // Offers and price news are only shown to signed-in users, so visitors do not fetch them.
    if (!isAuthenticated) return
    let active = true
    const load = () => {
      void getSubscriptionPackages().then(plans => {
        if (!active) return
        setCatalog(plans)
        const offer = plans.find(row => row.code === 'PREMIUM_MONTHLY' && row.originalPrice && row.offerEndsAt) ?? null
        setPlan(offer)
        if (offer) { try { setDismissed(sessionStorage.getItem('homeji-premium-offer-dismissed') === offer.offerEndsAt) } catch { /* Optional preference. */ } }
      }).catch(() => {})
      void getPremiumPriceAnnouncements().then(rows => { if (active) setChanges(rows) }).catch(() => {})
      setNow(Date.now())
    }
    load()
    const timer = setInterval(() => { if (!document.hidden) load() }, 60_000)
    window.addEventListener('focus', load)
    return () => { active = false; clearInterval(timer); window.removeEventListener('focus', load) }
  }, [isAuthenticated])
  // Each published revision gets its own acknowledgement, including a price
  // changed back to an earlier value. No announcement invents an expiry date.
  const announcement = changes.filter(row => !seen.includes(row.id)).at(-1)
  const maintenance = maintenanceNotices.find(row => !seen.includes(row.id) && Date.parse(row.expiresAt) > now)
  const showOffer = !!plan?.offerEndsAt && !dismissed && now < Date.parse(plan.offerEndsAt)
  // Visitors see rooms first; price news is for people who already use Homeji.
  const visible = brandIntroComplete && maintenanceLoaded && !!(maintenance || (isAuthenticated && (announcement || showOffer))) && !location.pathname.startsWith('/admin') && (maintenance || new URLSearchParams(location.search).get('section') !== 'payments')
  useEffect(() => {
    const node = dialog.current
    if (visible && node && !node.open) node.showModal()
    else if (!visible && node?.open) node.close()
  }, [visible, announcement?.id, maintenance?.id])
  const announcementId = maintenance?.id ?? announcement?.id
  const offerEndsAt = plan?.offerEndsAt
  const dismiss = () => {
    if (announcementId) {
      const next = [...readSeen(), announcementId].slice(-100)
      setSeen(next)
      try { localStorage.setItem(seenKey, JSON.stringify(next)) } catch { /* Still dismissed in memory. */ }
    } else {
      setDismissed(true)
      try { if (offerEndsAt) sessionStorage.setItem('homeji-premium-offer-dismissed', offerEndsAt) } catch { /* Optional preference. */ }
    }
  }
  if (!visible) return null
  if (maintenance) {
    const schedule = describeMaintenanceSchedule(maintenance.scheduledStartAt, maintenance.scheduledEndAt, now)
    const { intro, items } = splitMaintenanceMessage(maintenance.message)
    const active = schedule.phase === 'active'
    return createPortal(<dialog ref={dialog} data-glass-exclude className={`premium-launch-offer maintenance-banner is-${schedule.phase}`} aria-labelledby="maintenance-banner-title" aria-describedby="maintenance-banner-description" onCancel={event => { event.preventDefault(); dismiss() }}>
    <button className="premium-launch-offer__close" type="button" aria-label="Đóng thông báo bảo trì" title="Đóng thông báo bảo trì" autoFocus onClick={dismiss}><X aria-hidden="true" size={20} style={{ verticalAlign: 'middle' }} /></button>
    <header className="premium-launch-offer__banner">
      <img loading="lazy" decoding="async" width={640} height={400} className="premium-launch-offer__art" src="/images/maintenance-notice-art.svg" alt="" aria-hidden="true" />
      <div className="premium-launch-offer__banner-copy">
        <div className="premium-launch-offer__banner-top">
          <span className="maintenance-banner__status">{active ? 'Đang bảo trì' : schedule.phase === 'upcoming' ? 'Sắp bảo trì' : 'Lịch bảo trì'}</span>
        </div>
        <h2 id="maintenance-banner-title">{maintenance.title}</h2>
      </div>
    </header>
    <div className="premium-launch-offer__body">
      <div id="maintenance-banner-description">
        {schedule.window ? <dl className="maintenance-banner__schedule">
          <dt>Thời gian</dt><dd>{schedule.window}</dd>
          {schedule.duration ? <><dt>Thời lượng</dt><dd>{schedule.duration}</dd></> : null}
          {schedule.countdown ? <><dt>Trạng thái</dt><dd className="maintenance-banner__countdown">{schedule.countdown}</dd></> : null}
          <dt>Múi giờ</dt><dd>Giờ Việt Nam (GMT+7)</dd>
        </dl> : <p className="maintenance-banner__pending">Homeji sẽ cập nhật thời gian cụ thể trong thông báo tiếp theo.</p>}
        {intro.map((line, index) => <p key={index}>{line}</p>)}
        {items.length ? <section className="maintenance-banner__section" aria-labelledby="maintenance-banner-work">
          <h3 id="maintenance-banner-work">Homeji sẽ thực hiện</h3>
          <ul>{items.map((item, index) => <li key={index}>{item}</li>)}</ul>
        </section> : null}
        <section className="maintenance-banner__section maintenance-banner__impact" aria-labelledby="maintenance-banner-impact">
          <h3 id="maintenance-banner-impact">{active ? 'Trong lúc bảo trì' : 'Bạn nên chuẩn bị'}</h3>
          <ul>
            <li>Đăng nhập, nhắn tin, đăng tin và thanh toán có thể tạm gián đoạn.</li>
            <li>{active ? 'Nếu thao tác bị lỗi, hãy thử lại sau khi bảo trì xong.' : 'Lưu tin đang soạn và hoàn tất thanh toán trước giờ bắt đầu.'}</li>
          </ul>
        </section>
      </div>
      <button className="premium-launch-offer__cta" type="button" onClick={dismiss}>Đã hiểu</button>
    </div>
  </dialog>, document.body)
  }
  const previousPrice = announcement?.previousPrice ?? plan!.originalPrice!
  const currentPrice = announcement?.price ?? plan!.price
  const pricePlan = announcement ? catalog.find(row => row.code === announcement.packageCode) : plan
  const durationDays = pricePlan?.durationDays ?? 0
  const dailyEquivalent = formatDailyEquivalentPrice(currentPrice, durationDays)
  const currentDailyAmount = getDailyEquivalentAmount(currentPrice, durationDays)
  const previousDailyAmount = getDailyEquivalentAmount(previousPrice, durationDays)
  const saving = previousPrice - currentPrice
  const percent = previousPrice > 0 ? Math.round(Math.abs(saving) / previousPrice * 100) : 0
  const reduced = saving > 0
  return createPortal(<dialog ref={dialog} data-glass-exclude className={`premium-launch-offer ${reduced ? 'is-reduction' : 'is-increase'}`} aria-labelledby="premium-offer-title" aria-describedby="premium-offer-description" onCancel={event => { event.preventDefault(); dismiss() }}>
    <button className="premium-launch-offer__close" type="button" aria-label="Đóng thông báo Premium" title="Đóng thông báo Premium" autoFocus onClick={dismiss}><X aria-hidden="true" size={20} style={{ verticalAlign: 'middle' }} /></button>
    <header className="premium-launch-offer__banner">
      <img loading="lazy" decoding="async" width={640} height={400} className="premium-launch-offer__art" src="/images/premium-offer-art.svg" alt="" aria-hidden="true" />
      <div className="premium-launch-offer__banner-copy">
        <div className="premium-launch-offer__banner-top">
          
          <span className="premium-launch-offer__discount">{reduced ? `GIẢM ${percent}%` : `ĐIỀU CHỈNH TĂNG ${percent}%`}</span>
        </div>
        <h2 id="premium-offer-title">{announcement ? `Giá mới cho ${announcement.packageName}` : <>Bạn gửi ảnh.<br />Homeji lo bản nháp.</>}</h2>
      </div>
    </header>
    <div className="premium-launch-offer__body">
    <p id="premium-offer-description">{announcement ? announcement.reason : 'Để AI soạn tin từ ảnh. Bạn chỉnh sửa, duyệt nội dung rồi xác nhận đăng lên Chợ Homeji.'}</p>
    <div className="premium-launch-offer__price-card">
      <div className="premium-launch-offer__price-copy">
        <span>{durationDays > 0 ? 'MỖI NGÀY CHỈ KHOẢNG' : 'GÓI PREMIUM'}</span>
        <p className="premium-launch-offer__saving">{reduced ? `Tiết kiệm ${formatPrice(saving)}` : `Tăng ${formatPrice(-saving)} so với giá trước`}</p>
      </div>
      <div className="premium-launch-offer__price">
        {previousDailyAmount !== null ? <del>{formatPrice(previousDailyAmount)} / ngày</del> : <del>{formatPrice(previousPrice)}</del>}
        <b>{currentDailyAmount !== null ? formatPrice(currentDailyAmount) : formatPrice(currentPrice)}</b>
        <span>{currentDailyAmount !== null ? '/ ngày' : durationDays > 0 ? `/ ${durationDays} ngày` : ''}</span>
      </div>
    </div>
    {dailyEquivalent ? <p className="premium-launch-offer__daily">Tổng <strong>{formatPrice(currentPrice)}</strong> cho {durationDays} ngày Premium.</p> : null}
    <button className="premium-launch-offer__cta" type="button" onClick={() => { dismiss(); navigate('/?section=payments&tab=plans') }}>Xem gói Premium</button>
    <button className="premium-launch-offer__later" type="button" onClick={dismiss}>Để sau</button>
    </div>
  </dialog>, document.body)
}

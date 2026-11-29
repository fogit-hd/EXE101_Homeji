import { MoneyInput } from '../components/ui/MoneyInput'
import { confirmDialog } from '../components/ui/confirmDialog'
import './post-form.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  addRentalPostMedia,
  archiveRentalPost,
  deleteRentalPostMedia,
  getRentalPost,
  submitRentalPost,
  updateRentalPost,
  uploadImages,
  type RentalPost,
} from '../api'
import { MediaType, RentalPostType, RoomTransferKind, UserRole } from '../api/types'
import { DeferredMapBlock, PageFrame } from '../components/chrome'
import { HomejiLoader } from "../components/HomejiLoader"
import { usePersistentLoad } from "../components/HomejiLoader.logic"
import { AddressAutocomplete } from '../components/map/AddressAutocomplete'
import { LocationPickerMap } from '../components/map/LocationPickerMap'
import { PostFormSkeleton } from '../components/skeletons/PageSkeletons'
import { PageNotice } from '../components/toast/PageNotice'
import { ChoicePicker } from '../components/ui/ChoicePicker'
import { useAuth } from '../contexts/AuthContext'
import { useGoogleMaps } from "../contexts/GoogleMapsProvider.logic"

import { RentalDraftAssistant } from '../components/ai/RentalDraftAssistant'
import { rentalPriceBasis } from '../components/ai/rentalPriceBasis'
import { aiFeatureFlags } from '../lib/aiFeatureFlags'
import { getErrorMessage } from '../lib/errors'
import { geocodeAddress, isValidCoord } from '../lib/googleMaps'
import { AMENITY_OPTIONS, amenityLabel, normalizeAmenityCode, rentalPostTypeLabel } from '../lib/labels'
import { mapSectionUrl } from '../lib/mapDeepLinks'
import { DEFAULT_MAP_CENTER } from '../lib/googleMaps'
import { isInHomejiServiceArea } from '../lib/homejiServiceArea'

export function EditRentalPostPage() {
  const { postId } = useParams<{ postId: string }>()
  const navigate = useNavigate()
  const { isLoaded: mapsLoaded, loadError: mapsLoadError } = useGoogleMaps()
  const { profile } = useAuth()

  const [post, setPost] = useState<RentalPost | null>(null)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [price, setPrice] = useState('')
  const [maxOccupants, setMaxOccupants] = useState('')
  const [availableSlots, setAvailableSlots] = useState('')
  const [deposit, setDeposit] = useState('')
  const [area, setArea] = useState('')
  const [address, setAddress] = useState('')
  const [latitude, setLatitude] = useState('')
  const [longitude, setLongitude] = useState('')
  const [type, setType] = useState<RentalPostType>(RentalPostType.VacantRoom)
  const isRenterShare = type === RentalPostType.RoommateShare && (post?.ownerRole ?? profile?.role) === UserRole.Renter
  const [amenities, setAmenities] = useState<string[]>([])
  const [mediaFiles, setMediaFiles] = useState<File[]>([])
  const [uploadingMedia, setUploadingMedia] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const [findingLocation, setFindingLocation] = useState(false)
  const operationLock = useRef(false)
  const addressVersion = useRef(0)
  const busy = saving || uploadingMedia || findingLocation
  const formRef = useRef<HTMLFormElement>(null)
  const [availableFrom, setAvailableFrom] = useState('')
  const [originalLeaseEndsOn, setOriginalLeaseEndsOn] = useState('')
  const [transferKind, setTransferKind] = useState<RoomTransferKind>(RoomTransferKind.LeaseAssignment)
  const [passFee, setPassFee] = useState('0')
  const [mapPickerOpen, setMapPickerOpen] = useState(false)
  const [transferReason, setTransferReason] = useState('')
  const [ownerConsentConfirmed, setOwnerConsentConfirmed] = useState(false)
  const [ownerConsentContact, setOwnerConsentContact] = useState('')

  const loadFn = useCallback(async () => {
    if (!postId) return
    const data = await getRentalPost(postId)
    setPost(data)
    setTitle(data.title)
    setDescription(data.description)
    setPrice(String(data.price))
    setMaxOccupants(data.maxOccupants ? String(data.maxOccupants) : '')
    setAvailableSlots(data.availableSlots ? String(data.availableSlots) : '')
    setDeposit(String(data.deposit))
    setArea(String(data.area))
    setAddress(data.address)
    setLatitude(String(data.latitude))
    setLongitude(String(data.longitude))
    setType(data.type)
    setAmenities(data.amenities.map((a) => normalizeAmenityCode(a)))
    setAvailableFrom(data.availableFrom ?? '')
    setOriginalLeaseEndsOn(data.originalLeaseEndsOn ?? '')
    setTransferKind(data.transferKind ?? RoomTransferKind.LeaseAssignment)
    setPassFee(String(data.passFee ?? 0))
    setTransferReason(data.transferReason ?? '')
    setOwnerConsentConfirmed(data.ownerConsentConfirmed ?? false)
    setOwnerConsentContact(data.ownerConsentContact ?? '')
    if (typeof localStorage !== 'undefined') {
      try {
        const stored = localStorage.getItem(`homeji_draft_backup_${postId}`)
        if (stored) {
          const backup = JSON.parse(stored)
          if (backup && (!data.title && backup.title || !data.description && backup.description)) {
            if (backup.title && !data.title) setTitle(backup.title)
            if (backup.description && !data.description) setDescription(backup.description)
            if (backup.price && !data.price) setPrice(backup.price)
            if (backup.deposit && !data.deposit) setDeposit(backup.deposit)
            if (backup.area && !data.area) setArea(backup.area)
            if (backup.address && !data.address) setAddress(backup.address)
          }
        }
      } catch { /* Local draft backup is optional. */ }
    }
  }, [postId])

  useEffect(() => {
    if (!postId || !post) return
    if (typeof localStorage === 'undefined' || typeof setTimeout === 'undefined') return
    const key = `homeji_draft_backup_${postId}`
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(key, JSON.stringify({
          title, description, price, deposit, area, address, latitude, longitude,
          maxOccupants, availableSlots, amenities, passFee, transferReason, ownerConsentContact,
        }))
      } catch { /* Local draft backup is optional. */ }
    }, 1200)
    return () => clearTimeout(timer)
  }, [postId, post, title, description, price, deposit, area, address, latitude, longitude, maxOccupants, availableSlots, amenities, passFee, transferReason, ownerConsentContact])

  const { showLoader, onIntroComplete, error: loadError, disrupted, reload } = usePersistentLoad(
    loadFn,
    [postId],
    { enabled: !!postId },
  )

  const persistDraft = async () => {
    if (!postId) throw new Error('Không tìm thấy tin đăng.')
    let coordinates = { lat: latNum, lng: lngNum }
    if (!isValidCoord(coordinates.lat, coordinates.lng)) {
      if (!mapsLoaded) throw new Error('Chưa dùng được bản đồ để tìm vị trí. Nội dung bạn nhập vẫn được giữ trên trang; hãy thử lại khi bản đồ tải xong.')
      const resolved = await geocodeAddress(address, { throwOnError: true }).catch(() => {
        throw new Error('Chưa kết nối được dịch vụ tìm vị trí. Hãy thử lại hoặc chọn vị trí trên bản đồ; tin chưa được lưu.')
      })
      if (!resolved) throw new Error('Chưa tìm thấy vị trí. Hãy nhập đủ số nhà, tên đường, phường/xã hoặc chọn vị trí trên bản đồ rồi lưu lại.')
      coordinates = resolved
      setLatitude(String(resolved.lat))
      setLongitude(String(resolved.lng))
    }
    if (!isInHomejiServiceArea(coordinates.lat, coordinates.lng)) throw new Error('Homeji hiện hỗ trợ khu vực Thủ Đức và Quận 9 cũ. Hãy chọn vị trí trong khu vực này.')
    if (isRenterShare && (!Number.isInteger(Number(maxOccupants)) || Number(maxOccupants) < 1
      || !Number.isInteger(Number(availableSlots)) || Number(availableSlots) < 1
      || Number(availableSlots) > Number(maxOccupants))) {
      throw new Error('Số người ở tối đa và số người cần ghép phải là số nguyên dương; số người cần ghép không vượt quá sức chứa.')
    }
    const updated = await updateRentalPost(postId, {
        type,
        title,
        description,
        price: Number(price),
        deposit: Number(deposit),
        area: Number(area),
        address,
        latitude: coordinates.lat,
        longitude: coordinates.lng,
        amenities: amenities.map((a) => normalizeAmenityCode(a)),
        // PUT replaces these terms even though this form does not edit them.
        electricityPrice: post?.electricityPrice ?? 0,
        waterPrice: post?.waterPrice ?? 0,
        internetPrice: post?.internetPrice ?? 0,
        maxOccupants: isRenterShare ? Number(maxOccupants) : post?.maxOccupants ?? 1,
        availableSlots: isRenterShare ? Number(availableSlots) : post?.availableSlots ?? 1,
        houseRules: post?.houseRules ?? undefined,
        availableFrom: availableFrom || undefined,
        transferKind: type === RentalPostType.RoomTransfer ? transferKind : undefined,
        originalLeaseEndsOn: type === RentalPostType.RoomTransfer ? originalLeaseEndsOn : undefined,
        passFee: type === RentalPostType.RoomTransfer ? Number(passFee) : undefined,
        transferReason: type === RentalPostType.RoomTransfer ? transferReason : undefined,
        ownerConsentConfirmed: type === RentalPostType.RoomTransfer ? ownerConsentConfirmed : undefined,
        ownerConsentContact: type === RentalPostType.RoomTransfer ? ownerConsentContact : undefined,
      })
    setPost(updated)
    return updated
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (operationLock.current) return
    operationLock.current = true
    addressVersion.current += 1
    setError('')
    setMessage('')
    setSaving(true)
    try {
      await persistDraft()
      if (typeof localStorage !== 'undefined') { try { localStorage.removeItem(`homeji_draft_backup_${postId}`) } catch { /* Local draft backup is optional. */ } }
      setMessage('Đã lưu tin đăng.')
    } catch (err) {
      setError(getErrorMessage(err, 'Chưa lưu được tin. Vui lòng thử lại.'))
    } finally {
      setSaving(false)
      operationLock.current = false
    }
  }

  /** Uploads as soon as files are picked; `files` defaults to what is left over from a failed attempt. */
  const handleAddMedia = async (files: File[] = mediaFiles) => {
    if (!postId || !profile || operationLock.current || files.length === 0) return
    setError('')
    operationLock.current = true
    addressVersion.current += 1
    setMessage('')
    setUploadingMedia(true)
    try {
      const remainingSlots = Math.max(0, 10 - (post?.media.length ?? 0))
      const selectedFiles = files.slice(0, remainingSlots)
      if (selectedFiles.length === 0) {
        setError('Mỗi tin được tối đa 10 ảnh.')
        return
      }

      const uploaded = await uploadImages(
        selectedFiles,
        `rental-posts/${profile.id}/${postId}`,
      )
      let updated = post
      for (const image of uploaded) {
        updated = await addRentalPostMedia(postId, {
          mediaType: MediaType.Image,
          bucket: 'cloudinary',
          path: image.url,
          isThumbnail: (updated?.media.length ?? 0) === 0,
          sortOrder: updated?.media.length ?? 0,
        })
        // Keep acknowledged attachments visible even if a later request fails.
        setPost(updated)
        setMediaFiles((remaining) => remaining.slice(1))
      }
      setMessage(`Đã tải lên ${uploaded.length} ảnh.`)
    } catch (err) {
      setError(getErrorMessage(err, 'Chưa thêm được ảnh. Vui lòng thử lại.'))
    } finally {
      setUploadingMedia(false)
      operationLock.current = false
    }
  }

  const handleDeleteMedia = async (mediaId: string) => {
    if (!postId || operationLock.current) return
    operationLock.current = true
    addressVersion.current += 1
    setSaving(true)
    setError('')
    try {
      await deleteRentalPostMedia(postId, mediaId)
      const updated = await getRentalPost(postId)
      setPost(updated)
    } catch (err) {
      setError(getErrorMessage(err, 'Chưa xóa được ảnh. Vui lòng thử lại.'))
    } finally {
      setSaving(false)
      operationLock.current = false
    }
  }

  const handleSubmit = async () => {
    if (!postId || operationLock.current || !formRef.current?.reportValidity()) return
    operationLock.current = true
    addressVersion.current += 1
    setError('')
    setSaving(true)
    try {
      const saved = await persistDraft()
      if (saved.media.length < 3) throw new Error('Thêm ít nhất 3 ảnh thật trước khi gửi duyệt.')
      await submitRentalPost(postId)
      if (typeof localStorage !== 'undefined') { try { localStorage.removeItem(`homeji_draft_backup_${postId}`) } catch { /* Local draft backup is optional. */ } }
      setMessage('Tin đăng đã gửi duyệt.')
      navigate(mapSectionUrl('myPosts'))
    } catch (err) {
      setError(getErrorMessage(err, 'Chưa gửi duyệt được. Vui lòng thử lại.'))
    } finally {
      setSaving(false)
      operationLock.current = false
    }
  }

  const handleArchive = async () => {
    if (!postId || operationLock.current) return
    // Hold the lock across the dialog so a second click or a save cannot slip in.
    operationLock.current = true
    if (!await confirmDialog({ title: 'Lưu trữ tin này?', message: 'Các thay đổi chưa lưu sẽ không được giữ lại.', confirmLabel: 'Lưu trữ', danger: true })) { operationLock.current = false; return }
    operationLock.current = true
    addressVersion.current += 1
    setSaving(true)
    setError('')
    try {
      await archiveRentalPost(postId)
      navigate(mapSectionUrl('myPosts'))
    } catch (err) {
      setError(getErrorMessage(err, 'Chưa lưu trữ được tin. Vui lòng thử lại.'))
    } finally {
      setSaving(false)
      operationLock.current = false
    }
  }

  const toggleAmenity = (amenity: string) => {
    const code = normalizeAmenityCode(amenity)
    setAmenities((prev) =>
      prev.includes(code) ? prev.filter((a) => a !== code) : [...prev, code],
    )
  }

  const handlePlaceSelect = (place: { address: string; lat: number; lng: number }) => {
    if (operationLock.current) return
    addressVersion.current += 1
    setAddress(place.address)
    setLatitude(String(place.lat))
    setLongitude(String(place.lng))
  }

  const handleGeocodeAddress = async () => {
    if (operationLock.current) return
    if (!address.trim()) { setError('Nhập địa chỉ trước khi tìm vị trí.'); return }
    if (!mapsLoaded) { setError(mapsLoadError ? 'Chưa tải được bản đồ. Hãy kiểm tra kết nối rồi tải lại trang.' : 'Bản đồ chưa sẵn sàng. Hãy đợi một chút rồi thử lại.'); return }
    operationLock.current = true
    setFindingLocation(true)
    const version = ++addressVersion.current
    setError('')
    try {
      const result = await geocodeAddress(address, { throwOnError: true })
      if (version !== addressVersion.current) return
      if (!result) {
        setError('Không tìm thấy tọa độ cho địa chỉ này.')
        return
      }
      setAddress(result.formattedAddress)
      setLatitude(String(result.lat))
      setLongitude(String(result.lng))
      setMapPickerOpen(true)
      setMessage('Đã cập nhật tọa độ từ địa chỉ.')
    } catch {
      if (version === addressVersion.current)
        setError('Chưa kết nối được dịch vụ tìm vị trí. Hãy thử lại hoặc chọn vị trí trên bản đồ.')
    } finally {
      operationLock.current = false
      setFindingLocation(false)
    }
  }

  const latNum = latitude.trim() ? Number(latitude) : Number.NaN
  const lngNum = longitude.trim() ? Number(longitude) : Number.NaN
  const draftFacts = {
    typeLabel: rentalPostTypeLabel[type], address, rent: price, area,
    priceBasis: rentalPriceBasis({ type, ownerRole: post?.ownerRole ?? profile?.role }),
    amenities: amenities.map(amenityLabel), imageCount: post?.media.length ?? 0,
  }
  const photoCount = post?.media.length ?? 0
  // What still blocks "Lưu & gửi duyệt"; each open item links to its field.
  const checklist = [
    { label: 'Tiêu đề', href: '#rental-title', done: title.trim().length > 0 },
    { label: 'Mô tả', href: '#rental-description', done: description.trim().length > 0 },
    { label: 'Giá thuê', href: '#rental-price', done: Number(price) > 0 },
    { label: 'Tiền cọc', href: '#rental-deposit', done: deposit.trim().length > 0 },
    { label: 'Diện tích', href: '#rental-area', done: Number(area) > 0 },
    { label: 'Địa chỉ và vị trí', href: '#rental-address', done: address.trim().length > 0 && Number.isFinite(latNum) && Number.isFinite(lngNum) },
    { label: `Ít nhất 3 ảnh (đang có ${photoCount})`, href: '#post-editor-photos', done: photoCount >= 3 },
  ]
  const missing = checklist.filter(item => !item.done)

  if (showLoader) {
    return disrupted ? (
      <HomejiLoader
        fullPage
        onIntroComplete={onIntroComplete}
        message={loadError}
      />
    ) : (
      <PageFrame title="Chỉnh sửa tin đăng">
        <PostFormSkeleton withHeader={false} />
      </PageFrame>
    )
  }

  // Nothing to edit (missing post, no access, or the load failed): no empty form that could be "saved".
  if (!post && loadError && !disrupted) {
    return (
      <PageFrame title="Chỉnh sửa tin đăng" className="rental-post-page">
        <div className="empty-state card post-editor__missing" role="alert">
          <p><strong>Không mở được tin đăng này.</strong></p>
          <p>{loadError}</p>
          <div className="post-editor__missing-actions">
            <button type="button" className="btn btn-secondary" onClick={() => { void reload() }}>Thử lại</button>
            <button type="button" className="btn btn-primary" onClick={() => navigate(mapSectionUrl('myPosts'))}>Về Tin phòng của tôi</button>
          </div>
        </div>
      </PageFrame>
    )
  }

  return (
    <PageFrame
      title="Chỉnh sửa tin đăng"
      className="rental-post-page"
    >
      <p className="page-subtitle" style={{ marginTop: 0 }}>{rentalPostTypeLabel[type]}</p>

      <PageNotice message={!disrupted ? (error || loadError) : ''} tone="error" />
      <PageNotice message={message} tone="success" />

      <nav className="post-steps" aria-label="Quy trình đăng tin"><span>1. Chọn loại tin</span><strong>2. Thông tin & ảnh</strong><span>3. Gửi duyệt</span></nav>
      <fieldset disabled={busy} aria-label="Thông tin và ảnh tin đăng" style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
      {/* Two columns: the form on the left, a sticky column with photos, what is missing and the actions. */}
      <div className="post-editor">
      <form ref={formRef} id="rental-edit-form" className="card rental-edit-form post-editor__main" data-glass-exclude onSubmit={handleSave}>
        {type === RentalPostType.RoomTransfer ? (
          <section className="room-transfer-form" aria-labelledby="room-transfer-title">
            <div className="room-transfer-form__notice">
              <strong id="room-transfer-title">Thông tin nhượng phòng</strong>
              <p>Homeji tách chuyển hợp đồng và cho thuê lại. Tin chỉ công khai sau khi đội ngũ kiểm tra xác nhận của chủ nhà.</p>
            </div>
            <div className="form-row">
              <div className="form-group">
                <label className="form-label" htmlFor="transfer-kind">Hình thức</label>
                <ChoicePicker
                  id="transfer-kind"
                  className="form-select"
                  value={transferKind}
                  onChange={(event) => setTransferKind(Number(event.target.value) as RoomTransferKind)}
                >
                  <option value={RoomTransferKind.LeaseAssignment}>Chuyển hợp đồng — rời hẳn</option>
                  <option value={RoomTransferKind.TemporarySublet}>Cho thuê lại tạm thời — sẽ quay lại</option>
                </ChoicePicker>
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="transfer-from">Ngày có thể vào</label>
                <input id="transfer-from" className="form-input" type="date" value={availableFrom} onChange={(event) => setAvailableFrom(event.target.value)} required />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="lease-end">Hợp đồng gốc kết thúc</label>
                <input id="lease-end" className="form-input" type="date" value={originalLeaseEndsOn} onChange={(event) => setOriginalLeaseEndsOn(event.target.value)} required />
              </div>
            </div>
            <div className="form-row">
              <div className="form-group">
                <label className="form-label" htmlFor="pass-fee">Phí nhượng (đ, nếu có)</label>
                <MoneyInput id="pass-fee" className="form-input" value={passFee} onValueChange={setPassFee} maxLength={19} />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="owner-contact">Kênh để Homeji xác minh chủ nhà</label>
                <input id="owner-contact" className="form-input" inputMode="tel" autoComplete="tel" value={ownerConsentContact} onChange={(event) => setOwnerConsentContact(event.target.value)} maxLength={200} placeholder="Số điện thoại hoặc email chủ nhà/người quản lý" required />
                <small className="form-hint">Thông tin này chỉ hiển thị cho bộ phận kiểm duyệt.</small>
              </div>
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="transfer-reason">Lý do nhượng phòng</label>
              <textarea id="transfer-reason" className="form-textarea" value={transferReason} onChange={(event) => setTransferReason(event.target.value)} maxLength={500} required />
            </div>
            <label className="room-transfer-form__consent">
              <input type="checkbox" checked={ownerConsentConfirmed} onChange={(event) => setOwnerConsentConfirmed(event.target.checked)} required />
              Tôi xác nhận chủ nhà/người cho thuê đã đồng ý cho chuyển hợp đồng hoặc cho thuê lại và Homeji có thể liên hệ để kiểm tra.
            </label>
            <p className="room-transfer-form__warning">Không đặt cọc trước khi xem phòng, xác minh người cho thuê và đọc văn bản chuyển giao.</p>
          </section>
        ) : null}
        {isRenterShare ? <section aria-label="Thông tin tìm người ghép">
          <h2 className="post-editor__h">Tin tìm người ở cùng</h2>
          <p className="form-hint">Giới thiệu bạn học hoặc làm ở đâu, lối sống và người bạn muốn ở cùng. Chi phí bên dưới là phần dự kiến mỗi người trả hàng tháng; nêu rõ điện, nước trong phần giới thiệu. Tin chỉ công khai sau khi được duyệt.</p>
          <div className="form-row">
            <div className="form-group"><label className="form-label" htmlFor="share-capacity">Tổng số người có thể ở</label>
              <MoneyInput id="share-capacity" className="form-input"  min="1" step="1" required value={maxOccupants} onValueChange={value => setMaxOccupants(value)} /></div>
            <div className="form-group"><label className="form-label" htmlFor="share-slots">Số người đang cần ghép thêm</label>
              <MoneyInput id="share-slots" className="form-input"  min="1" max={Number(maxOccupants) > 0 ? Number(maxOccupants) : undefined} step="1" required value={availableSlots} onValueChange={value => setAvailableSlots(value)} /></div>
          </div>
        </section> : null}
        <h2 className="post-editor__h">Tiêu đề và mô tả</h2>
        <div className="form-group">
          <label className="form-label" htmlFor="rental-title">Tiêu đề</label>
          <input id="rental-title" className="form-input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required />
          {aiFeatureFlags.draftAssistant ? <RentalDraftAssistant field="title" facts={draftFacts}
            title={title} description={description} disabled={busy} onApply={setTitle} /> : null}
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="rental-description">{isRenterShare ? 'Giới thiệu bản thân và chỗ ở' : 'Mô tả'}</label>
          <textarea id="rental-description" className="form-textarea" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={4000} required />
          {aiFeatureFlags.draftAssistant ? <RentalDraftAssistant field="description" facts={draftFacts}
            title={title} description={description} disabled={busy} onApply={setDescription} /> : null}
        </div>
        <h2 className="post-editor__h">Giá và diện tích</h2>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="rental-price">{isRenterShare ? 'Mỗi người/tháng (đ)' : 'Giá thuê/tháng (đ)'}</label>
            <MoneyInput id="rental-price" className="form-input" value={price} onValueChange={setPrice} min={1} maxLength={19} required />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="rental-deposit">Tiền cọc (đ)</label>
            <MoneyInput id="rental-deposit" className="form-input" value={deposit} onValueChange={setDeposit} maxLength={19} required />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="rental-area">Diện tích (m²)</label>
            <input id="rental-area" className="form-input" type="number" inputMode="decimal" min="0.1" step="0.1" value={area} onChange={(e) => setArea(e.target.value)} required />
          </div>
        </div>
        <h2 className="post-editor__h">Vị trí</h2>
        <div className="form-group">
          <label className="form-label" htmlFor="rental-address">Địa chỉ</label>
          <AddressAutocomplete
            id="rental-address"
            value={address}
            disabled={busy}
            onChange={(value) => {
              if (operationLock.current) return
              addressVersion.current += 1
              setAddress(value)
              setLatitude('')
              setLongitude('')
            }}
            required
            onPlaceSelect={handlePlaceSelect}
            placeholder="Ví dụ: 12 đường số 8, phường Linh Trung, Thủ Đức"
          />
          <div className="post-form-address-actions">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleGeocodeAddress()}>
              {findingLocation ? 'Đang tìm vị trí…' : 'Tìm vị trí từ địa chỉ'}
            </button>
            {isValidCoord(latNum, lngNum) ? (
              <span className="map-coord-hint">
                {latNum.toFixed(5)}, {lngNum.toFixed(5)}
              </span>
            ) : null}
          </div>
        </div>

        <div className="form-group post-form-map-block">
          <div className="post-form-map-block__head">
            <div>
              <span className="form-label" id="edit-post-map-label">
                Vị trí trên bản đồ
              </span>
              <p className="form-hint">Chọn một địa chỉ gợi ý hoặc đánh dấu đúng chỗ ở trên bản đồ trước khi lưu.</p>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              aria-expanded={mapPickerOpen}
              aria-controls="edit-post-map-picker"
              onClick={() => setMapPickerOpen((open) => !open)}
            >
              {mapPickerOpen ? 'Ẩn bản đồ' : 'Chỉnh trên bản đồ'}
            </button>
          </div>
          <div id="edit-post-map-picker">
            <DeferredMapBlock visible={mapPickerOpen} label="Chọn vị trí trên bản đồ">
              <LocationPickerMap
                latitude={isValidCoord(latNum, lngNum) ? latNum : DEFAULT_MAP_CENTER.lat}
                longitude={isValidCoord(latNum, lngNum) ? lngNum : DEFAULT_MAP_CENTER.lng}
                onLocationChange={(lat, lng) => {
                  if (operationLock.current) return
                  addressVersion.current += 1
                  setLatitude(String(lat))
                  setLongitude(String(lng))
                }}
              />
            </DeferredMapBlock>
          </div>
        </div>

        <div className="form-group" role="group" aria-labelledby="post-editor-amenities">
          <h2 className="post-editor__h" id="post-editor-amenities">Tiện ích</h2>
          <div className="amenity-filters">
            {AMENITY_OPTIONS.map((a) => (
              <button
                key={a}
                type="button"
                className={`amenity-chip ${amenities.includes(a) ? 'active' : ''}`}
                aria-pressed={amenities.includes(a)}
                onClick={() => toggleAmenity(a)}
              >
                <span className="amenity-chip__check" aria-hidden="true">{amenities.includes(a) ? '✓' : '+'}</span>{amenityLabel(a)}
              </button>
            ))}
          </div>
        </div>
      </form>

      <div className="post-editor__side">
      <section className="card rental-media-card" id="post-editor-photos">
        <h2 className="post-editor__h">Hình ảnh <span className="post-editor__count">{photoCount}/10</span></h2>
        <div className="form-group">
          <p className="form-hint">Tối thiểu 3 ảnh thật, tối đa 10 ảnh. Chấp nhận JPEG, PNG hoặc WebP.</p>
          <div className="rental-media-upload">
            <div className="post-editor__pick">
            <input
              id="rental-media"
              className="post-editor__file"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              disabled={busy}
              onChange={(event) => {
                const files = Array.from(event.target.files ?? [])
                // Clear the control so picking the same photos again still fires a change.
                event.target.value = ''
                setMediaFiles(files)
                void handleAddMedia(files)
              }}
            />
            <label htmlFor="rental-media" className={`btn btn-sm ${photoCount < 3 ? 'btn-primary' : 'btn-secondary'}`}>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
              Chọn ảnh từ máy
            </label>
              <label htmlFor="rental-media-camera" className="btn btn-secondary btn-sm">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
                Chụp bằng camera
                <input
                  id="rental-media-camera"
                  type="file"
                  accept="image/*"
                  capture="environment"
                  style={{ display: 'none' }}
                  disabled={busy}
                  onChange={(event) => {
                    const files = Array.from(event.target.files ?? [])
                    event.target.value = ''
                    if (files.length) {
                      setMediaFiles(files)
                      void handleAddMedia(files)
                    }
                  }}
                />
              </label>
            </div>
            {uploadingMedia ? <span role="status">Đang tải ảnh lên…</span>
              : mediaFiles.length > 0 ? <button type="button" className="btn btn-secondary" disabled={saving || (post?.media.length ?? 0) >= 10} onClick={() => void handleAddMedia()}>
                Thử tải lại {mediaFiles.length} ảnh
              </button> : null}
          </div>
        </div>
        {photoCount > 0 ? <ul className="post-editor__photos">
          {post?.media.map((m, index) => (
            <li key={m.id}>
              <img loading="lazy" decoding="async" src={m.path} alt="" width={160} height={120} />
              <button type="button" className="post-editor__photo-remove" aria-label={`Xóa ảnh ${index + 1}`} title={`Xóa ảnh ${index + 1}`} onClick={() => void handleDeleteMedia(m.id)}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
                <span className="post-editor__sr">Xóa</span>
              </button>
            </li>
          ))}
        </ul> : null}
      </section>

      <section className="card post-editor__checklist" aria-labelledby="post-editor-checklist">
        <h2 className="post-editor__h" id="post-editor-checklist">
          {missing.length ? `Còn thiếu ${missing.length} mục` : 'Đã đủ thông tin để gửi duyệt'}
          <span className="post-editor__count">{checklist.length - missing.length}/{checklist.length}</span>
        </h2>
        <div className="post-editor__meter" aria-hidden="true"><span style={{ width: `${((checklist.length - missing.length) / checklist.length) * 100}%` }} /></div>
        {missing.length ? <ul>
          {missing.map(item => <li key={item.label}><a href={item.href}>{item.label}</a></li>)}
        </ul> : null}
      </section>

      <div className="rental-form-actions post-editor__actions">
        <button type="submit" form="rental-edit-form" className="btn btn-secondary" disabled={busy}>{saving ? 'Đang lưu…' : 'Lưu nháp'}</button>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void handleSubmit()}>{saving ? 'Đang xử lý…' : 'Lưu & gửi duyệt'}</button>
      </div>
      <button type="button" className="btn btn-ghost btn-sm post-editor__archive" disabled={busy} onClick={() => void handleArchive()}>Lưu trữ</button>
      </div>
      </div>
      </fieldset>
    </PageFrame>
  )
}

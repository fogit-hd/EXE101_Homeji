import { MoneyInput } from '../components/ui/MoneyInput'
import './pages.css'
import './post-form.css'
import { useCallback, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  closeWantedPost,
  createWantedPost,
  searchWantedPosts,
  startWantedPostConversation,
  type RentalWantedPost,
} from '../api'
import { UserRole, WantedPostStatus } from '../api/types'
import {
  PageFrame,
  exploreMapUrl,
  usePageFrameChromeActive,
  usePageFrameChromePortals,
} from '../components/chrome'
import { HomejiLoader } from "../components/HomejiLoader"
import { usePersistentLoad } from "../components/HomejiLoader.logic"
import { WantedSkeleton } from '../components/skeletons/PageSkeletons'
import { PageNotice } from '../components/toast/PageNotice'
import { useAuth } from '../contexts/AuthContext'
import { getErrorMessage } from '../lib/errors'
import {
  AMENITY_OPTIONS,
  amenityLabel,
  formatCompactRent,
  wantedPostStatusLabel,
} from '../lib/labels'
import { mapMessagesUrl } from '../lib/mapDeepLinks'
import { memberWantedDescription } from '../lib/wantedPostCopy'

function moveInDayMonth(value?: string | null) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const parts = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', timeZone: 'UTC' }).formatToParts(date)
  return `${parts.find(part => part.type === 'day')?.value}/${parts.find(part => part.type === 'month')?.value}`
}

const ICON = { width: 15, height: 15, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, 'aria-hidden': true } as const

export function WantedPostsPage({ embedded = false }: { embedded?: boolean }) {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const myId = profile?.id ?? null
  const isRenter = profile?.role === UserRole.Renter

  const [tab, setTab] = useState<'browse' | 'create'>('browse')
  const [posts, setPosts] = useState<RentalWantedPost[]>([])
  const [area, setArea] = useState('')
  const [maxBudgetFilter, setMaxBudgetFilter] = useState('')
  const [actionError, setActionError] = useState('')
  const [actionMsg, setActionMsg] = useState('')
  const [chatBusyId, setChatBusyId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [preferredArea, setPreferredArea] = useState('Thủ Đức')
  const [maxBudget, setMaxBudget] = useState('4000000')
  const [occupantCount, setOccupantCount] = useState('1')
  const [amenityCodes, setAmenityCodes] = useState<string[]>([])
  const [desiredMoveInDate, setDesiredMoveInDate] = useState(() => {
    const d = new Date()
    d.setDate(d.getDate() + 14)
    return d.toISOString().slice(0, 10)
  })

  const loadFn = useCallback(async () => {
    setPosts(
      await searchWantedPosts({
        area: area.trim() || undefined,
        maxBudget: maxBudgetFilter ? Number(maxBudgetFilter) : undefined,
        pageSize: 30,
      }),
    )
  }, [area, maxBudgetFilter])

  const { showLoader, onIntroComplete, error, disrupted, reload } = usePersistentLoad(loadFn, [
    area,
    maxBudgetFilter,
  ])

  const toggleAmenity = (code: string) => {
    setAmenityCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code],
    )
  }

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (creating) return
    setActionError('')
    setActionMsg('')
    if (!isRenter) {
      setActionError('Chỉ tài khoản người thuê mới đăng tin tìm phòng.')
      return
    }
    if (!title.trim() || !description.trim() || !preferredArea.trim()) {
      setActionError('Nhập đủ tiêu đề, mô tả và khu vực mong muốn.')
      return
    }
    const budget = Number(maxBudget)
    const occupants = Number(occupantCount)
    if (!Number.isFinite(budget) || budget <= 0 || !Number.isInteger(occupants) || occupants <= 0) {
      setActionError('Ngân sách phải lớn hơn 0 và số người phải là số nguyên dương.')
      return
    }
    setCreating(true)
    try {
      await createWantedPost({
        title: title.trim(),
        description: description.trim(),
        preferredArea: preferredArea.trim(),
        maxBudget: budget,
        occupantCount: occupants,
        amenityCodes,
        desiredMoveInDate,
      })
      setActionMsg('Đã đăng tin tìm phòng.')
      setTitle('')
      setDescription('')
      setAmenityCodes([])
      setTab('browse')
      void reload()
    } catch (err) {
      setActionError(getErrorMessage(err, 'Chưa đăng được tin. Vui lòng thử lại.'))
    } finally {
      setCreating(false)
    }
  }

  const handleClose = async (id: string) => {
    setActionError('')
    setActionMsg('')
    try {
      await closeWantedPost(id)
      setActionMsg('Đã đóng tin.')
      void reload()
    } catch (err) {
      setActionError(getErrorMessage(err, 'Không đóng được tin'))
    }
  }

  const handleChat = async (postId: string) => {
    setChatBusyId(postId)
    setActionError('')
    try {
      const convo = await startWantedPostConversation(postId)
      navigate(mapMessagesUrl(convo.id))
    } catch (err) {
      setActionError(getErrorMessage(err, 'Không mở được chat'))
    } finally {
      setChatBusyId(null)
    }
  }

  const actions = (
    <>
      <Link to={exploreMapUrl()} className="btn btn-secondary btn-sm btn-map-cta">
        Xem trên bản đồ
      </Link>
      <button
        type="button"
        className="btn btn-primary btn-sm"
        onClick={() => setTab('create')}
        disabled={!isRenter}
        title={!isRenter ? 'Chỉ người thuê mới đăng nhu cầu' : undefined}
      >
        Đăng nhu cầu
      </button>
    </>
  )

  const filters =
    tab === 'browse' ? (
      <div className="wanted-filters">
        <input
          className="form-input"
          placeholder="Khu vực"
          value={area}
          onChange={(e) => setArea(e.target.value)}
          aria-label="Lọc khu vực"
        />
        <MoneyInput
          className="form-input"

          placeholder="Ngân sách"
          value={maxBudgetFilter}
          onValueChange={value => setMaxBudgetFilter(value)}
          aria-label="Lọc ngân sách"
        />
      </div>
    ) : null

  const frameActions = tab === 'browse' ? actions : undefined
  const liftChrome = usePageFrameChromeActive()
  const chromePortals = usePageFrameChromePortals({
    actions: frameActions,
    filters,
  })

  const body = (
    <>
      {chromePortals}
      {embedded && !liftChrome && tab === 'browse' ? (
        <div className="page-frame__actions">{actions}</div>
      ) : null}
      {embedded && !liftChrome && filters ? (
        <div className="page-frame__filters">{filters}</div>
      ) : null}

      <PageNotice message={actionError || (error && !disrupted ? error : '')} tone="error" />
      {error ? <button type="button" className="btn btn-secondary" onClick={() => void reload()}>Thử lại</button> : null}
      <PageNotice message={actionMsg} tone="success" />

      {showLoader ? (
        disrupted
          ? <HomejiLoader onIntroComplete={onIntroComplete} message={error} />
          : <WantedSkeleton form={tab === 'create'} />
      ) : tab === 'create' ? (
        !isRenter ? (
          <div className="page-frame-empty">
            <p className="page-frame-empty__title">Chỉ người thuê được đăng</p>
            <p>Đăng nhập bằng tài khoản người thuê để đăng nhu cầu tìm phòng.</p>
          </div>
        ) : (
          <form className="card wanted-post-form" aria-busy={creating} aria-labelledby="wanted-form-title" onSubmit={(e) => void handleCreate(e)}>
            <div className="wanted-post-form__head">
              <h2 id="wanted-form-title">Đăng nhu cầu tìm phòng</h2>
              <button type="button" className="btn btn-ghost btn-sm" disabled={creating} onClick={() => setTab('browse')}>Hủy</button>
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="wanted-title">Tiêu đề</label>
              <input
                id="wanted-title"
                className="form-input"
                maxLength={200}
                placeholder="VD: Tìm phòng gần ĐH Bách Khoa"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="wanted-description">Mô tả ngắn</label>
              <textarea
                id="wanted-description"
                className="form-textarea"
                maxLength={2000}
                rows={3}
                placeholder="Bạn cần gì nhất ở căn phòng?"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
              />
            </div>
            <div className="wanted-post-form__row">
            <div className="form-group">
              <label className="form-label" htmlFor="wanted-area">Khu vực</label>
              <input
                id="wanted-area"
                className="form-input"
                maxLength={300}
                value={preferredArea}
                onChange={(e) => setPreferredArea(e.target.value)}
                required
              />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="wanted-budget">Tối đa (đ/tháng)</label>
              <MoneyInput
                id="wanted-budget"
                className="form-input"

                value={maxBudget}
                onValueChange={value => setMaxBudget(value)}
                required
                min={1}
                step={1}
              />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="wanted-occupants">Số người</label>
              <MoneyInput
                id="wanted-occupants"
                className="form-input"

                value={occupantCount}
                onValueChange={value => setOccupantCount(value)}
                required
                min={1}
                step={1}
              />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="wanted-move-in">Ngày vào ở</label>
              <input
                id="wanted-move-in"
                className="form-input"
                type="date"
                value={desiredMoveInDate}
                onChange={(e) => setDesiredMoveInDate(e.target.value)}
                required
              />
            </div>
            </div>
            <div className="form-group" role="group" aria-labelledby="wanted-amenities">
              <span className="form-label" id="wanted-amenities">Cần có</span>
              <div className="amenity-chip-row wanted-post-form__chips">
                {AMENITY_OPTIONS.map((code) => {
                  const on = amenityCodes.includes(code)
                  return (
                    <button
                      key={code}
                      type="button"
                      className={`btn btn-sm ${on ? 'btn-primary' : 'btn-secondary'}`}
                      aria-pressed={on}
                      onClick={() => toggleAmenity(code)}
                    >
                      {amenityLabel(code)}
                    </button>
                  )
                })}
              </div>
            </div>
            <div className="wanted-post-form__actions">
              <button type="submit" className="btn btn-primary" disabled={creating}>
                {creating ? 'Đang đăng…' : 'Đăng tin'}
              </button>
            </div>
          </form>
        )
      ) : posts.length === 0 ? (
        <div className="page-frame-empty">
          <p className="page-frame-empty__title">Chưa có tin phù hợp</p>
          <p>Thử bỏ bớt bộ lọc.</p>
        </div>
      ) : (
        <div className="wanted-list">
          {posts.map((p) => {
            const mine = Boolean(myId && p.requesterId === myId)
            const moveIn = moveInDayMonth(p.desiredMoveInDate)
            const memberDescription = memberWantedDescription(p.description)
            return (
              <article key={p.id} className="card wanted-card map-motion-fade-up">
                <div className="wanted-card__head">
                  <h2 className="wanted-card__title">{p.title}</h2>
                  <span className="wanted-card__budget" title="Ngân sách tối đa mỗi tháng">≤ {formatCompactRent(p.maxBudget)}</span>
                </div>
                <ul className="wanted-card__facts">
                  <li><svg {...ICON}><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></svg>{p.preferredArea}</li>
                  <li><svg {...ICON}><circle cx="12" cy="8" r="3.5" /><path d="M5 20a7 7 0 0 1 14 0" /></svg>{p.occupantCount} người</li>
                  {moveIn ? <li><svg {...ICON}><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M8 3v4M16 3v4M4 10h16" /></svg>từ {moveIn}</li> : null}
                </ul>
                {memberDescription ? <p className="wanted-description">{memberDescription}</p> : null}
                {p.amenityCodes?.length ? (
                  <ul className="wanted-card__tags" aria-label="Cần có">
                    {p.amenityCodes.slice(0, 3).map(code => <li key={code}>{amenityLabel(code)}</li>)}
                    {p.amenityCodes.length > 3 ? <li>+{p.amenityCodes.length - 3}</li> : null}
                  </ul>
                ) : null}
                <div className="wanted-card__foot">
                  <span className="wanted-card__who">
                    <span className="wanted-card__avatar" aria-hidden="true">{(p.requesterDisplayName || '?').trim().charAt(0).toUpperCase()}</span>
                    <span className="wanted-card__name">{mine ? 'Tin của bạn' : p.requesterDisplayName}</span>
                    {p.status !== WantedPostStatus.Active ? <span className="badge badge-gray">{wantedPostStatusLabel[p.status] ?? 'Tin'}</span> : null}
                  </span>
                  {!mine && p.status === WantedPostStatus.Active ? (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={chatBusyId === p.id}
                      onClick={() => void handleChat(p.id)}
                    >
                      {chatBusyId === p.id ? 'Đang mở…' : 'Nhắn tin'}
                    </button>
                  ) : null}
                  {mine && p.status === WantedPostStatus.Active ? (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => void handleClose(p.id)}
                    >
                      Đóng tin
                    </button>
                  ) : null}
                </div>
              </article>
            )
          })}
        </div>
      )}
    </>
  )

  if (embedded) {
    return <div className="feature-page">{body}</div>
  }

  return (
    <PageFrame title="Tin tìm phòng" actions={actions} filters={filters}>
      {body}
    </PageFrame>
  )
}

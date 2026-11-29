import './post-form.css'
import { useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { createRentalPostDraft } from '../api'
import { RentalPostType, UserRole } from '../api/types'
import { PageFrame } from '../components/chrome'
import { PageNotice } from '../components/toast/PageNotice'
import { useAuth } from '../contexts/AuthContext'
import { rentalPostTypeLabel } from '../lib/labels'
import { getErrorMessage } from '../lib/errors'

function typeFromQuery(raw: string | null): RentalPostType {
  if (raw === 'roommate' || raw === String(RentalPostType.RoommateShare)) {
    return RentalPostType.RoommateShare
  }
  if (raw === 'transfer' || raw === 'pass' || raw === String(RentalPostType.RoomTransfer)) {
    return RentalPostType.RoomTransfer
  }
  return RentalPostType.VacantRoom
}

export function CreateRentalPostPage() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const [searchParams] = useSearchParams()
  const initialType = useMemo(
    () => typeFromQuery(searchParams.get('type')),
    [searchParams],
  )
  const [type, setType] = useState<RentalPostType>(initialType)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const createLock = useRef(false)
  const availableTypes = useMemo<RentalPostType[]>(
    () => profile?.role === UserRole.Renter
      ? [RentalPostType.RoommateShare, RentalPostType.RoomTransfer]
      : [RentalPostType.VacantRoom, RentalPostType.RoommateShare],
    [profile?.role],
  )
  const selectedType = availableTypes.includes(type) ? type : availableTypes[0]
  // Every role sees all three cards; a card the role cannot use stays visible, locked, with the reason.
  const visibleTypes = [RentalPostType.VacantRoom, RentalPostType.RoommateShare, RentalPostType.RoomTransfer]

  const handleCreate = async () => {
    if (createLock.current) return
    createLock.current = true
    setError('')
    setLoading(true)
    try {
      const post = await createRentalPostDraft(selectedType)
      navigate(`/posts/${post.id}/edit`)
    } catch (err) {
      setError(getErrorMessage(err, 'Không thể tạo tin nháp'))
    } finally {
      createLock.current = false
      setLoading(false)
    }
  }

  return (
    <PageFrame
      title="Đăng tin mới"
      className="rental-post-page"
    >
      <p className="page-subtitle" style={{ marginTop: 0 }}>
        Chọn loại tin. Bước sau bạn điền thông tin và thêm ảnh trên cùng một màn hình.
      </p>
      <nav className="post-steps" aria-label="Quy trình đăng tin"><strong>1. Chọn loại tin</strong><span>2. Thông tin & ảnh</span><span>3. Gửi duyệt</span></nav>

      <PageNotice message={error} tone="error" />

      <div className="type-selector" role="group" aria-label="Loại tin đăng">
        {visibleTypes.map((t) => (
          <button
            key={t}
            type="button"
            className={`type-card card ${selectedType === t ? 'selected' : ''}${availableTypes.includes(t) ? '' : ' is-locked'}`}
            data-glass-exclude=""
            aria-pressed={selectedType === t}
            disabled={loading || !availableTypes.includes(t)}
            onClick={() => setType(t)}
          >
            <span className="type-card__state" aria-hidden="true">{!availableTypes.includes(t) ? (t === RentalPostType.RoomTransfer ? 'Chỉ dành cho người thuê' : 'Chỉ dành cho chủ nhà') : selectedType === t ? '✓ Đã chọn' : 'Chọn loại tin'}</span>
            <strong className="type-card__title">{rentalPostTypeLabel[t]}</strong>
            {t === RentalPostType.RoomTransfer ? (
              <p>{availableTypes.includes(t) ? 'Chuyển hợp đồng hoặc cho thuê lại có xác nhận của chủ nhà' : 'Dành cho tài khoản người thuê đang muốn nhượng lại phòng. Tài khoản chủ nhà dùng mục Phòng trống để đăng cho thuê.'}</p>
            ) : (
              <p>
                {t === RentalPostType.VacantRoom
                  ? availableTypes.includes(t) ? 'Cho thuê phòng trống' : 'Dành cho tài khoản chủ nhà đăng phòng cho thuê. Người thuê muốn để lại phòng đang ở dùng mục Nhượng phòng.'
                  : profile?.role === UserRole.Renter ? 'Bạn tự đăng tìm người ở cùng: giới thiệu bản thân, chỗ đang ở và số người cần ghép' : 'Tìm bạn ở ghép cùng phòng'}
              </p>
            )}
          </button>
        ))}
      </div>

      <div className="rental-form-actions post-create__actions">
        <span className="form-hint">Đã chọn: <strong>{rentalPostTypeLabel[selectedType]}</strong></span>
        <button type="button" className="btn btn-primary" disabled={loading} onClick={() => void handleCreate()}>
          {loading ? 'Đang tạo…' : 'Tiếp tục'}
        </button>
      </div>
    </PageFrame>
  )
}

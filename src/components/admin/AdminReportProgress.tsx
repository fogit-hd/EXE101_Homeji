import { useEffect, useState } from 'react'
import { apiRequest } from '../../api/client'
import { getErrorMessage } from '../../lib/errors'
import './AdminReportProgress.css'

type Totals = { sessions: number; searches: number; listingViews: number; saves: number; viewingRequests: number; paidSubscriptions: number; premiumRevenue: number }
type Progress = { generatedAt: string; periodFrom: string; reportThrough: string; reported: Totals; current: Totals; sinceReport: Totals }
const metrics: { key: keyof Totals; label: string; money?: boolean }[] = [
  { key: 'sessions', label: 'Phiên ghé website' },
  { key: 'searches', label: 'Lượt tìm phòng' },
  { key: 'listingViews', label: 'Lượt xem tin' },
  { key: 'saves', label: 'Lượt lưu phòng' },
  { key: 'viewingRequests', label: 'Yêu cầu xem phòng' },
  { key: 'paidSubscriptions', label: 'Giao dịch gói trải nghiệm' },
  { key: 'premiumRevenue', label: 'Doanh thu gói trải nghiệm', money: true },
]
const date = (value: string) => new Date(value).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
const number = (value: number, money?: boolean) => `${value.toLocaleString('vi-VN')}${money ? ' đ' : ''}`

export function AdminReportProgress() {
  const [progress, setProgress] = useState<Progress | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let active = true
    void apiRequest<Progress>('/api/admin/analytics/report-progress').then(value => {
      if (active) { setProgress(value); setError(''); setLoading(false) }
    }).catch(reason => { if (active) { setError(getErrorMessage(reason, 'Chưa tải được số liệu theo kỳ báo cáo.')); setLoading(false) } })
    return () => { active = false }
  }, [attempt])
  return <section className="admin-report-progress" aria-labelledby="report-progress-title" aria-busy={loading}>
    <div className="admin-report-progress__heading">
      <div><h2 id="report-progress-title">Từ kỳ báo cáo đến hôm nay</h2><p>Mốc báo cáo 27/11/2026 và hoạt động tiếp nối trên Homeji.</p></div>
      <button type="button" className="btn btn-secondary btn-sm" disabled={loading} onClick={() => { setLoading(true); setAttempt(value => value + 1) }}>{loading ? 'Đang cập nhật…' : 'Cập nhật'}</button>
    </div>
    {error ? <p role="alert">{error}</p> : null}
    {loading && !progress ? <p role="status">Đang tổng hợp giao dịch và hoạt động…</p> : null}
    {progress ? <>
      <div className="admin-report-progress__table" tabIndex={0} role="region" aria-label="Đối chiếu kỳ báo cáo và hoạt động hiện tại">
        <table><thead><tr><th scope="col">Chỉ số</th><th scope="col">Báo cáo v3.1<br /><small>Chốt 27/11/2026</small></th><th scope="col">Đến {date(progress.generatedAt)}<br /><small>Từ {date(progress.periodFrom)}</small></th><th scope="col">Phát sinh sau kỳ<br /><small>Từ 28/11/2026</small></th></tr></thead>
          <tbody>{metrics.map(metric => <tr key={metric.key}><th scope="row">{metric.label}</th><td>{number(progress.reported[metric.key], metric.money)}</td><td><strong>{number(progress.current[metric.key], metric.money)}</strong></td><td>{number(progress.sinceReport[metric.key], metric.money)}</td></tr>)}</tbody>
        </table>
      </div>
      <p className="admin-report-progress__note">Cột báo cáo giữ số đã chốt trong v3.1. Hai cột còn lại đọc từ hệ thống theo thời điểm phát sinh, giờ Việt Nam; phần phát sinh sau kỳ được đếm riêng, không cộng lại vào tổng.</p>
      <details><summary>Phạm vi và cách tính</summary><p>Lưu lượng và giao dịch tính từ 25/10/2026. Kỳ tương tác trong báo cáo là 28/10–27/11; tổng hiện tại mở rộng từ 25/10. Lượt lưu đếm các mục còn được lưu, nên có thể thay đổi khi bỏ lưu. Phiên được đếm duy nhất trong từng kỳ, vì vậy hai kỳ không nhất thiết cộng lại bằng tổng.</p><p>Gói trải nghiệm: giao dịch đã thanh toán qua MoMo hoặc PayOS, áp dụng mã trainghiemtructiep, tính theo ngày thanh toán. Báo cáo ghi 8 giao dịch / 198.000 đ; sổ thanh toán hiện có 9 giao dịch / 222.750 đ trước ngày chốt. Chênh lệch một lượt đã được giữ trong hồ sơ đối chiếu.</p></details>
      <small>Cập nhật {new Date(progress.generatedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} (UTC+7)</small>
    </> : null}
  </section>
}

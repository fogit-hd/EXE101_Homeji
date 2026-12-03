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
      <div><h2 id="report-progress-title">Từ kỳ báo cáo đến hôm nay</h2><p>Mốc chốt 27/11/2026 và hoạt động tiếp nối trên Homeji.</p></div>
      <button type="button" className="btn btn-secondary btn-sm" disabled={loading} onClick={() => { setLoading(true); setAttempt(value => value + 1) }}>{loading ? 'Đang cập nhật…' : 'Cập nhật'}</button>
    </div>
    {error ? <p role="alert">{error}</p> : null}
    {loading && !progress ? <p role="status">Đang tổng hợp giao dịch và hoạt động…</p> : null}
    {progress ? <>
      <div className="admin-report-progress__table" tabIndex={0} role="region" aria-label="Số liệu tại mốc báo cáo và đến hôm nay">
        <table><thead><tr><th scope="col">Chỉ số</th><th scope="col">Đến {date(progress.reportThrough)}<br /><small>Từ {date(progress.periodFrom)}</small></th><th scope="col">Đến {date(progress.generatedAt)}<br /><small>Từ {date(progress.periodFrom)}</small></th><th scope="col">Tăng thêm<br /><small>Từ 28/11/2026</small></th></tr></thead>
          <tbody>{metrics.map(metric => <tr key={metric.key}><th scope="row">{metric.label}</th><td>{number(progress.reported[metric.key], metric.money)}</td><td><strong>{number(progress.current[metric.key], metric.money)}</strong></td><td>{number(progress.sinceReport[metric.key], metric.money)}</td></tr>)}</tbody>
        </table>
      </div>
      <p className="admin-report-progress__note">Cả ba cột đọc từ hệ thống Homeji theo thời điểm phát sinh, giờ Việt Nam. Số đến 27/11 cộng phần tăng thêm từ 28/11 bằng tổng đến hôm nay.</p>
      <details><summary>Phạm vi và cách tính</summary><p>Mọi chỉ số tính từ 25/10/2026. Phiên ghé website được đếm không trùng trong từng khoảng, nên một phiên kéo dài qua đêm 27/11 có thể xuất hiện ở cả hai cột. Lượt lưu đếm các phòng đang được lưu.</p><p>Gói trải nghiệm: giao dịch đã thanh toán qua MoMo hoặc PayOS với mã trainghiemtructiep, tính theo ngày thanh toán.</p></details>
      <small>Cập nhật {new Date(progress.generatedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} (UTC+7)</small>
    </> : null}
  </section>
}

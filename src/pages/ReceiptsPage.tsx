import { ArrowUpRight } from 'lucide-react'
import { WALLET_HISTORY_PATH } from '../lib/marketplaceNavigation'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { downloadReceipt, getAdminReceipts, getMyReceipts, type TransactionReceipt } from '../api/receipts'
import { getErrorMessage } from '../lib/errors'
import { marketplaceHref } from '../components/shell/navigation'
import './receipts.css'
import { useAuth } from '../contexts/AuthContext'

const titles: Record<TransactionReceipt['event'], string> = {
  1: 'Nạp tiền thành công', 2: 'Thanh toán thành công', 3: 'Yêu cầu rút tiền',
  4: 'Rút tiền hoàn tất', 5: 'Rút tiền bị từ chối · đã hoàn vào ví',
  6: 'Thanh toán mua hàng', 7: 'Hoàn tiền mua hàng vào ví',
}
const money = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 })
const time = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'medium', timeZone: 'Asia/Ho_Chi_Minh' })
function emailStatus(receipt: TransactionReceipt) {
  if (!receipt.emailScheduled) return 'Biên nhận lịch sử · không gửi email'
  if (receipt.emailSentAt) return 'Đã chuyển cho dịch vụ email'
  if (receipt.emailFailed) return 'Email chưa được xác nhận · xem biên nhận tại đây'
  return 'Email đang chờ gửi'
}
function issuedAt(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Chưa có thời gian' : time.format(date)
}

/** Keyed by account: a different account signed in from another tab starts with fresh state, never the last one's receipts. */
export function ReceiptsPage({ admin = false }: { admin?: boolean }) {
  const { profile } = useAuth()
  return <OwnedReceiptsPage key={`${profile?.id ?? 'none'}:${admin}`} admin={admin} />
}

function OwnedReceiptsPage({ admin }: { admin: boolean }) {
  const [keyword, setKeyword] = useState('')
  const [query, setQuery] = useState('')
  const [downloading, setDownloading] = useState(false)
  const [page, setPage] = useState(1)
  const [items, setItems] = useState<TransactionReceipt[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [selected, setSelected] = useState<TransactionReceipt | null>(null)
  const previewHeading = useRef<HTMLHeadingElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!selected) return
    previewHeading.current?.focus({ preventScroll: true })
    previewHeading.current?.scrollIntoView({ block: 'start', behavior: 'instant' })
  }, [selected])
  useEffect(() => {
    const controller = new AbortController()
    void (admin ? getAdminReceipts(page, query, controller.signal) : getMyReceipts(page, controller.signal)).then(result => {
      if (controller.signal.aborted) return
      setItems(result.items)
      setHasMore(result.hasMore)
      setLoading(false)
    }).catch(err => {
      if (controller.signal.aborted) return
      setError(getErrorMessage(err, 'Không tải được lịch sử biên nhận.'))
      setLoading(false)
    })
    return () => controller.abort()
  }, [page, refresh, admin, query])
  function load(nextPage: number) {
    setPage(nextPage)
    setRefresh(value => value + 1)
    setLoading(true)
    setError('')
    setItems([])
    setSelected(null)
  }
  async function savePdf(receipt: TransactionReceipt) {
    setDownloading(true)
    setError('')
    try {
      const blob = await downloadReceipt(receipt.id, admin)
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `Homeji-${receipt.id}.pdf`
      anchor.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (err) {
      setError(getErrorMessage(err, 'Không tải được biên nhận PDF. Vui lòng thử lại.'))
    } finally { setDownloading(false) }
  }
  return <div className="container page receipts-page" data-glass-exclude>
    <header className="receipts-page__header"><div>
      <h1 className="page-title">{admin ? 'Thanh toán & biên nhận' : 'Lịch sử thanh toán & biên nhận'}</h1><p>Xem lại biên nhận và trạng thái gửi email tại một nơi.</p></div>
      {!admin && <div className="receipts-actions"><Link className="btn" to={WALLET_HISTORY_PATH}>Xem lịch sử giao dịch</Link><Link className="btn" to={marketplaceHref('wallet')}>Về ví Homeji →</Link></div>}</header>
    {admin && <form className="receipts-toolbar" onSubmit={event => { event.preventDefault(); setQuery(keyword.trim()); load(1) }}>
      <label htmlFor="receipt-search">Tên khách hàng, mã giao dịch hoặc nội dung</label>
      <input id="receipt-search" className="form-input" type="search" maxLength={100} value={keyword} onChange={event => setKeyword(event.target.value)} />
      <button className="btn" disabled={loading}>Tìm biên nhận</button>
    </form>}
    <div className="receipts-toolbar"><p>Thời gian Việt Nam (UTC+7) · Không phải hóa đơn thuế/VAT.</p>
      <button type="button" className="btn" disabled={loading} onClick={() => load(page)}>Tải lại danh sách</button></div>
    {error && <p role="alert" className="receipts-error">{error}</p>}
    {loading ? <p role="status">Đang tải biên nhận…</p> : !error && items.length === 0 ? <p className="receipts-empty">Chưa có biên nhận giao dịch.</p> : null}
    <ul className="receipts-list" aria-label="Danh sách biên nhận">
      {items.map(receipt => <li key={receipt.id} className={`receipts-list__item${selected?.id === receipt.id ? ' is-selected' : ''}`}>
        <span className="receipts-list__icon" aria-hidden="true"><ArrowUpRight aria-hidden="true" size={20} style={{ verticalAlign: 'middle' }} /></span>
        <div><h2>{titles[receipt.event]}</h2>{admin && <p>{receipt.customerName || 'Tài khoản chưa có tên'}</p>}<time dateTime={receipt.issuedAt}>{issuedAt(receipt.issuedAt)}</time>
          {receipt.emailScheduled && !receipt.emailSentAt ? <p className="receipts-email">{emailStatus(receipt)}</p> : null}</div>
        <div className="receipts-list__action"><strong>{money.format(receipt.amount)} đ</strong>
          <button type="button" className="btn" disabled={loading} aria-expanded={selected?.id === receipt.id}
            onClick={event => { opener.current = event.currentTarget; setSelected(receipt) }}>Xem biên nhận</button></div>
      </li>)}
    </ul>
    <nav aria-label="Phân trang biên nhận" className="receipts-actions">
      <button className="btn" disabled={loading || page === 1} onClick={() => load(page - 1)}>Trang trước</button>
      <span>Trang {page}</span><button className="btn" disabled={loading || !hasMore} onClick={() => load(page + 1)}>Trang sau</button>
    </nav>
    {selected && <section className="receipts-preview" aria-label="Chi tiết biên nhận">
      <header><div><h2 ref={previewHeading} tabIndex={-1}>{titles[selected.event]}</h2></div>
        <button className="btn" onClick={() => { setSelected(null); opener.current?.focus() }}>Đóng chi tiết</button></header>
      <p className="receipts-preview__amount">{money.format(selected.amount)} đ</p>
      <dl>{admin && <div><dt>Khách hàng</dt><dd>{selected.customerName || 'Chưa có tên'}<br />{selected.userId}</dd></div>}<div><dt>Thời gian</dt><dd>{issuedAt(selected.issuedAt)}</dd></div>
        <div><dt>Mã giao dịch</dt><dd>{selected.referenceCode}</dd></div>
        <div><dt>Mã biên nhận</dt><dd>{selected.id}</dd></div>
        <div><dt>Nội dung</dt><dd>{selected.description}</dd></div>
        <div><dt>Email</dt><dd>{emailStatus(selected)}</dd></div></dl>
      <button className="btn" disabled={downloading} onClick={() => void savePdf(selected)}>{downloading ? 'Đang tải PDF…' : 'Tải bill PDF'}</button>
      <p className="receipts-preview__note">{selected.event === 3 ? 'Yêu cầu rút tiền chưa xác nhận tiền đã tới tài khoản ngân hàng. ' : ''}Biên nhận giao dịch Homeji không phải hóa đơn thuế/VAT.</p>
    </section>}
  </div>
}
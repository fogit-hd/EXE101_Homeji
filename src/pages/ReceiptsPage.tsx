import { ArrowDownLeft, ArrowUpRight, ArrowLeft, ChevronLeft, ChevronRight, Download, FileText, RefreshCw, Search, X } from 'lucide-react'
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
  const dialog = useRef<HTMLDialogElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!selected) return
    const receiptDialog = dialog.current
    receiptDialog?.showModal()
    previewHeading.current?.focus({ preventScroll: true })
    return () => receiptDialog?.close()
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
  function closePreview() {
    setSelected(null)
    opener.current?.focus()
  }
  return <div className="receipts-page" data-glass-exclude>
    <header className="receipts-page__header">
      <div className="receipts-heading">
        {!admin && <Link className="receipts-back" to={marketplaceHref('wallet')}><ArrowLeft size={16} /> Ví Homeji</Link>}
        <h1>{admin ? 'Thanh toán & biên nhận' : 'Thanh toán'}</h1>
        <p>{admin ? 'Tra cứu và tải biên nhận giao dịch của khách hàng.' : 'Lịch sử giao dịch và biên nhận của bạn.'}</p>
      </div>
      <button type="button" className="receipts-button receipts-button--icon" aria-label="Tải lại danh sách" title="Tải lại danh sách" disabled={loading} onClick={() => load(page)}><RefreshCw size={17} /></button>
    </header>
    <div className="receipts-tabs">
      <span aria-current="page">Biên nhận</span>
      {!admin && <Link to={WALLET_HISTORY_PATH}>Lịch sử ví <ArrowUpRight size={14} /></Link>}
    </div>
    {admin && <form className="receipts-search" onSubmit={event => { event.preventDefault(); setQuery(keyword.trim()); load(1) }}>
      <Search size={18} aria-hidden="true" />
      <label className="sr-only" htmlFor="receipt-search">Tên khách hàng, mã giao dịch hoặc nội dung</label>
      <input id="receipt-search" type="search" maxLength={100} placeholder="Tìm khách hàng, mã giao dịch hoặc nội dung…" value={keyword} onChange={event => setKeyword(event.target.value)} />
      <button className="receipts-button" disabled={loading}>Tìm biên nhận</button>
    </form>}
    {error && <p role="alert" className="receipts-error">{error}</p>}
    <div className="receipts-list-heading"><h2>Giao dịch gần đây</h2><span>Giờ Việt Nam · VND</span></div>
    {loading ? <div className="receipts-loading" role="status"><RefreshCw size={18} /> Đang tải biên nhận…</div> : !error && items.length === 0 ? <div className="receipts-empty"><FileText size={28} /><h2>Chưa có biên nhận giao dịch.</h2><p>Biên nhận sẽ xuất hiện sau khi giao dịch được ghi nhận.</p></div> : null}
    <ul className="receipts-list" aria-label="Danh sách biên nhận">
      {items.map(receipt => <li key={receipt.id}>
        <button type="button" className="receipts-row" disabled={loading} aria-label="Xem biên nhận" aria-haspopup="dialog"
          onClick={event => { opener.current = event.currentTarget; setSelected(receipt) }}>
          <span className="receipts-row__icon" aria-hidden="true">{[1, 5, 7].includes(receipt.event) ? <ArrowDownLeft size={19} /> : <ArrowUpRight size={19} />}</span>
          <span className="receipts-row__body"><strong>{titles[receipt.event]}</strong><span className="receipts-row__description">{admin ? `${receipt.customerName || 'Tài khoản chưa có tên'} · ` : ''}{receipt.description}</span><time dateTime={receipt.issuedAt}>{issuedAt(receipt.issuedAt)}</time></span>
          <span className="receipts-row__amount">{money.format(receipt.amount)} <span>đ</span></span>
          <ChevronRight className="receipts-row__chevron" size={17} aria-hidden="true" />
        </button>
      </li>)}
    </ul>
    <nav aria-label="Phân trang biên nhận" className="receipts-pagination">
      <span>Trang {page}</span><div>
        <button className="receipts-button" disabled={loading || page === 1} onClick={() => load(page - 1)}><ChevronLeft size={16} />Trang trước</button>
        <button className="receipts-button" disabled={loading || !hasMore} onClick={() => load(page + 1)}>Trang sau<ChevronRight size={16} /></button>
      </div>
    </nav>
    <p className="receipts-footnote"><FileText size={14} />Biên nhận Homeji dùng để đối chiếu giao dịch, không phải hóa đơn thuế/VAT.</p>
    {selected && <dialog ref={dialog} className="receipts-dialog" aria-labelledby="receipt-title" onCancel={event => { event.preventDefault(); closePreview() }} onClick={event => { if (event.target === event.currentTarget) closePreview() }}>
      <div className="receipts-preview">
        <header><span className="receipts-preview__label"><FileText size={17} /> Biên nhận giao dịch</span><button type="button" className="receipts-button receipts-button--icon" aria-label="Đóng chi tiết" onClick={closePreview}><X size={19} /></button></header>
        <div className="receipts-preview__summary"><span className="receipts-preview__event">{titles[selected.event]}</span><h2 id="receipt-title" ref={previewHeading} tabIndex={-1}>{money.format(selected.amount)} <span>đ</span></h2><time dateTime={selected.issuedAt}>{issuedAt(selected.issuedAt)}</time></div>
        <dl>
          {admin && <div><dt>Khách hàng</dt><dd>{selected.customerName || 'Chưa có tên'}<small>{selected.userId}</small></dd></div>}
          <div><dt>Nội dung</dt><dd>{selected.description}</dd></div>
          <div><dt>Mã giao dịch</dt><dd className="receipts-code">{selected.referenceCode}</dd></div>
          <div><dt>Mã biên nhận</dt><dd className="receipts-code">{selected.id}</dd></div>
          <div><dt>Email</dt><dd>{emailStatus(selected)}</dd></div>
        </dl>
        {selected.event === 3 && <p className="receipts-preview__note">Yêu cầu rút tiền chưa xác nhận tiền đã tới tài khoản ngân hàng.</p>}
        {error && <p role="alert" className="receipts-error">{error}</p>}
        <footer><p>Biên nhận giao dịch Homeji<br />Không phải hóa đơn thuế/VAT.</p><button className="receipts-button receipts-button--primary" disabled={downloading} onClick={() => void savePdf(selected)}><Download size={17} />{downloading ? 'Đang tải PDF…' : 'Tải bill PDF'}</button></footer>
      </div>
    </dialog>}
  </div>
}

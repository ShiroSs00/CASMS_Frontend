import { useCallback, useRef, useState } from 'react'
import { useSessionAccess } from '@/shared/auth'
import { useReadQuery } from '@/shared/api'
import { Badge, Button, DataTable, Empty, Field, Loading, Modal, Notice, PageHeader, Panel } from '@/shared/ui'
import { geographyApi, type GeographyItem } from '../api/geography'
import styles from '../Planning.module.css'

export function GeographyPage() {
  const access = useSessionAccess()
  const allowed = access.status === 'ready' && access.roles.includes('CRUISE_MANAGER')
  const list = useReadQuery(`geography:${access.userId}:${allowed}`, useCallback(signal => allowed ? geographyApi.list(signal) : Promise.resolve(null), [allowed]))
  const countries = useReadQuery(`geography-countries:${access.userId}:${allowed}`, useCallback(signal => allowed ? geographyApi.countries(signal) : Promise.resolve(null), [allowed]))
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('')
  const [page, setPage] = useState(1)
  const [countryCode, setCountryCode] = useState('')
  const [countrySearch,setCountrySearch]=useState('')
  const [adding, setAdding] = useState(false)
  const [target, setTarget] = useState<GeographyItem | null>(null)
  const [targetStatus, setTargetStatus] = useState<GeographyItem['status']>('ACTIVE')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [uncertain, setUncertain] = useState(false)
  const lock = useRef(false)

  if (!allowed) return <Notice title="Không có quyền quản lý phạm vi">Mục này dành cho Quản lý lịch trình.</Notice>
  const availableCountries = countries.data?.filter(country => !list.data?.some(item => item.kind === 'COUNTRY' && item.code === country.code)) ?? []
  const vietnamActive = list.data?.some(item => item.kind === 'COUNTRY' && item.code === 'VN' && item.status === 'ACTIVE')
  const visible = list.data?.filter(item => item.kind==='REGION'||((!filter || item.status === filter) && `${item.label} ${item.code}`.toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi')))) ?? []

  async function reconcile() {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    try {
      await geographyApi.list()
      setUncertain(false)
      setError('')
      list.retry()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Chưa tải lại được danh mục.') }
    finally { lock.current = false; setBusy(false) }
  }

  async function save() {
    if (lock.current || uncertain || !list.data || list.error || list.loading) return
    const country = availableCountries.find(item => item.code === countryCode)
    if (!target && !country) return
    lock.current = true
    setBusy(true)
    setError('')
    setMessage('')
    try {
      if (target) await geographyApi.status(target, targetStatus)
      else await geographyApi.add(country!)
      setMessage(target ? `Đã cập nhật ${target.label}: ${targetStatus === 'ACTIVE' ? 'Đang sử dụng' : 'Ngừng sử dụng'}.` : `Đã thêm ${country!.label} vào phạm vi lập chuyến.`)
      setTarget(null)
      setAdding(false)
      setCountryCode('')
      list.retry()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chưa xác nhận được thay đổi.')
      setUncertain(true)
      setTarget(null)
    } finally { lock.current = false; setBusy(false) }
  }

  return <div className={styles.geographyWorkspace}>
    <PageHeader
      title="Phạm vi hành trình"
      description="Quản lý danh mục miền Việt Nam và quốc gia dùng khi lập khung chuyến. Thay đổi danh mục chỉ áp dụng cho lựa chọn mới và không viết lại các lịch trình đã lưu."
      actions={<Button autoWidth disabled={busy || uncertain || !list.data || list.loading || Boolean(list.error)} onClick={() => { setAdding(true); setError('') }}>Thêm quốc gia</Button>}
    />
    {message && <Notice tone="success" title="Đã cập nhật phạm vi">{message}</Notice>}
    {error && <Notice tone="error" title="Chưa xác nhận được thay đổi"><p>{error}</p><Button tone="secondary" disabled={busy} onClick={() => void reconcile()}>Tải lại để kiểm tra</Button></Notice>}
    <section aria-label="Phạm vi lập chuyến">
      {adding && <Modal title="Thêm quốc gia vào phạm vi lập chuyến" busy={busy} onClose={() => { if (!busy) setAdding(false) }} footer={<><Button tone="secondary" disabled={busy} onClick={() => setAdding(false)}>Hủy</Button><Button type="submit" form="geography-add-country" busy={busy} disabled={!countryCode || uncertain || Boolean(countries.error) || countries.loading}>Thêm quốc gia</Button></>}>
        <form id="geography-add-country" className={styles.geographyAdd} onSubmit={event => { event.preventDefault(); void save() }}>
          {countries.loading && <Loading label="Đang tải danh sách quốc gia…" />}
          {countries.error && <Notice title="Chưa tải được quốc gia" tone="error"><Button tone="secondary" onClick={countries.retry}>Tải lại</Button></Notice>}
          <Field htmlFor="geography-country-search" label="Tìm quốc gia"><input id="geography-country-search" type="search" value={countrySearch} onChange={event=>setCountrySearch(event.target.value)} placeholder="Tên hoặc mã quốc gia…"/></Field><Field htmlFor="geography-country" label="Quốc gia cần thêm"><select id="geography-country" value={countryCode} disabled={busy || countries.loading || Boolean(countries.error)} onChange={event => setCountryCode(event.target.value)}><option value="">Chọn quốc gia</option>{availableCountries.filter(country=>country.code===countryCode||`${country.label} ${country.code}`.toLocaleLowerCase('vi').includes(countrySearch.trim().toLocaleLowerCase('vi'))).map(country => <option key={country.code} value={country.code}>{country.label}</option>)}</select></Field>
        </form></Modal>}
      {list.loading && <Loading label="Đang tải phạm vi…" />}
      {list.error && <Notice title="Chưa tải được phạm vi" tone="error"><p>{list.error.message}</p><Button tone="secondary" onClick={list.retry}>Tải lại</Button></Notice>}
      {list.data && !list.loading && !list.error && <>
        {!visible.length && <Empty title="Không có khu vực phù hợp"><Button tone="secondary" onClick={() => { setSearch(''); setFilter('') }}>Xóa bộ lọc</Button></Empty>}
        {(['REGION', 'COUNTRY'] as const).map(kind => {
          const items = visible.filter(item => item.kind === kind)
          const totalCountries = list.data!.filter(item => item.kind === 'COUNTRY').length
          const title = kind === 'REGION' ? `Các miền Việt Nam (${items.length})` : `Quốc gia (${items.length}/${totalCountries})`
          return (kind==='COUNTRY'||items.length>0) && <Panel key={kind} title={title} className={styles.geographyGroup}>
            {(() => {
              const pages = Math.max(1, Math.ceil(items.length / 20))
              const currentPage = kind === 'COUNTRY' ? Math.min(page, pages) : 1
              const rows = kind === 'COUNTRY' ? items.slice((currentPage - 1) * 20, currentPage * 20) : items
              return <>{kind==='COUNTRY'&&(<div className={styles.geographyToolbar}>
        <Field htmlFor="geography-search" label="Tìm quốc gia"><input id="geography-search" type="search" placeholder="Tên hoặc mã quốc gia…" value={search} onChange={event => { setSearch(event.target.value); setPage(1) }} /></Field>
        <Field htmlFor="geography-filter" label="Trạng thái sử dụng"><select id="geography-filter" value={filter} onChange={event => { setFilter(event.target.value); setPage(1) }}><option value="">Tất cả</option><option value="ACTIVE">Đang sử dụng</option><option value="INACTIVE">Ngừng sử dụng</option></select></Field>
        {Boolean(search || filter) && <Button tone="secondary" autoWidth onClick={() => { setSearch(''); setFilter(''); setPage(1) }}>Xóa lọc</Button>}
      </div>)}{kind==='COUNTRY'&&!items.length?<Empty title="Không có quốc gia khớp bộ lọc"><Button tone="secondary" size="compact" onClick={() => { setSearch(''); setFilter(''); setPage(1) }}>Xóa bộ lọc</Button></Empty>:<DataTable label={title} headers={kind === 'COUNTRY' ? ['Quốc gia', 'Mã quốc gia', 'Trạng thái', 'Thao tác'] : ['Miền', 'Trạng thái', 'Thao tác']}>
                {rows.map(item => <tr key={item.code}><th scope="row">{item.label}</th>{kind === 'COUNTRY' && <td>{item.code}</td>}<td><Badge label={item.status === 'ACTIVE' ? 'Đang sử dụng' : 'Ngừng sử dụng'} tone={item.status === 'ACTIVE' ? 'success' : 'neutral'} /></td><td><Button tone="secondary" size="compact" autoWidth disabled={busy || uncertain || item.kind === 'REGION' && !vietnamActive} onClick={() => { setTarget(item); setTargetStatus(item.status); setError('') }}>Chỉnh sửa</Button></td></tr>)}
              </DataTable>}{kind === 'COUNTRY' && pages > 1 && <nav className={styles.pagination} aria-label="Phân trang quốc gia"><span>Hiển thị {(currentPage - 1) * 20 + 1}–{Math.min(currentPage * 20, items.length)} / {items.length} quốc gia · Trang {currentPage}/{pages}</span><div className={styles.actions}><Button tone="secondary" size="compact" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}>Trước</Button><Button tone="secondary" size="compact" disabled={currentPage >= pages} onClick={() => setPage(currentPage + 1)}>Sau</Button></div></nav>}</>
            })()}

            {kind === 'REGION' && !vietnamActive && <Notice tone="info" title="Cần kích hoạt Việt Nam">Cho phép lựa chọn Việt Nam trước khi sử dụng các miền.</Notice>}
          </Panel>
        })}
      </>}
    </section>
    {target && <Modal title={`Chỉnh sửa phạm vi: ${target.label}`} busy={busy} onClose={() => { if (!busy) setTarget(null) }} footer={<><Button tone="secondary" disabled={busy} onClick={() => setTarget(null)}>Hủy</Button><Button busy={busy} disabled={targetStatus === target.status} onClick={() => void save()}>Lưu thay đổi</Button></>}>
      <Field htmlFor="geography-edit-status" label="Trạng thái" hint="Áp dụng cho danh sách lựa chọn khi lập chuyến. Các lịch trình đã lưu được giữ nguyên."><select id="geography-edit-status" value={targetStatus} disabled={busy} onChange={event => setTargetStatus(event.target.value as GeographyItem['status'])}><option value="ACTIVE">Đang sử dụng</option><option value="INACTIVE">Ngừng sử dụng</option></select></Field>
      {target.kind === 'COUNTRY' && target.code === 'VN' && targetStatus !== target.status && <p>{targetStatus === 'INACTIVE' ? 'Các miền Việt Nam cũng sẽ chuyển sang Ngừng sử dụng.' : 'Sau khi sử dụng lại Việt Nam, chỉnh sửa trạng thái từng miền cần hoạt động.'}</p>}
    </Modal>}
  </div>
}

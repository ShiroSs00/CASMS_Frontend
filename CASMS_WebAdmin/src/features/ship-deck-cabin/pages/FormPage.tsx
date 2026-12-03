import { MAX_PASSENGER_DECKS, MIN_PASSENGER_DECKS, passengerDeckCountHint } from '@/shared/lib/ship-deck-count'
import { EditorLayout } from '@/shared/ui'
import { PermissionLink as Link } from '@/shared/ui'
import { FormErrorSummary, FormSection } from '@/shared/ui'
import { ShipProfileFields } from '@/shared/ui/ShipProfileFields'
import { useSessionAccess } from '@/shared/auth'
import { entityPermission } from '../model/permissions'
import { useRef, useState, type FormEvent } from 'react'
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router'
import {readinessContextReturn} from '@/shared/lib/cruise-context'
import { Button, Notice, PageHeader, Panel, RecordFacts } from '@/shared/ui'
import { useFormChanges } from '@/shared/ui/useUnsavedFormGuard'
import { AdminShell } from '@/shared/ui/admin-shell'
import { useAdminData, useEntity, useMutation } from '../hooks/useAdminData'
import { shipDeckCabinApi } from '../api/ship-deck-cabin-api'
import { validateShip, validateDeck, validateCabin, deckValidationContextError, cabinValidationContextError } from '../model/validation'
import { cabinStatuses, cabinTypes, kindLabels, shipStatuses } from '../model/types'
import type { Cabin, CabinDraft, CabinStatus, CabinType, DataSnapshot, Deck, DeckDraft, EntityKind, FieldErrors, Ship, ShipDraft, ShipStatus } from '../model/types'
import { DataState, InputField, NotFound, SelectField } from '../components/Common'
import styles from '../components/Management.module.css'

function FormContent({ kind, data, ship, deck, cabin, hostId, deckId }:
  { kind: EntityKind; data: DataSnapshot; ship?: Ship; deck?: Deck; cabin?: Cabin; hostId: string; deckId: string }) {
  const navigate = useNavigate()
  const source = ship ?? deck ?? cabin
  const [params]=useSearchParams(),returnTo=readinessContextReturn(params,kind==='ships'?'SHIP':kind==='cabins'?'CABIN':'DECK',source?.id)
  const access = useSessionAccess()
  const permitted = access.canDo(entityPermission(kind, source ? 'UPDATE' : 'CREATE'))
  const [shipDraft, setShip] = useState<ShipDraft>(ship ?? { code: '', name: '', capacity: 0, totalDecks: 0, commissionDate: '', status: 'DRAFT' })
  const [deckDraft, setDeck] = useState<DeckDraft>(deck ? { shipId: deck.shipId, number: deck.number, name: deck.name } : { shipId: hostId, number: '', name: '' })
  const [cabinDraft, setCabin] = useState<CabinDraft>(cabin ?? { shipId: hostId,
    deckId: data.decks.some(row => row.id === deckId && row.shipId === hostId) ? deckId : '',
    number: '', type: 'INTERIOR', capacity: 0, status: 'AVAILABLE', accessible: false })
  const [errors, setErrors] = useState<FieldErrors>({})
  const [dirty, setDirty] = useState(false)
  const mutation = useMutation()
  useFormChanges(dirty, mutation.busy)
  const form = useRef<HTMLFormElement>(null)
  const clearError = (key: string) => setErrors((current) => ({ ...current, [key]: '' }))
  const changeShip = <K extends keyof ShipDraft>(key: K, value: ShipDraft[K]) => { setShip((current) => ({ ...current, [key]: value })); setDirty(true); clearError(key) }
  const changeDeck = <K extends keyof DeckDraft>(key: K, value: DeckDraft[K]) => { setDeck((current) => ({ ...current, [key]: value })); setDirty(true); clearError(key) }
  const changeCabin = <K extends keyof CabinDraft>(key: K, value: CabinDraft[K]) => { setCabin((current) => ({ ...current, [key]: value, ...(key === 'shipId' ? { deckId: '' } : {}) })); setDirty(true); clearError(key); if (key === 'shipId') clearError('deckId') }
  const focusError = () => requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (mutation.busy || !permitted) return
    const validation = kind === 'ships' ? validateShip(shipDraft, ship)
      : kind === 'decks' ? validateDeck(deckDraft, data, deck?.id) : validateCabin(cabinDraft, data, cabin?.id)
    setErrors(validation)
    if (Object.keys(validation).length) { focusError(); return }
    void mutation.run(async () => {
      const saved = kind === 'ships' ? await shipDeckCabinApi.saveShip(shipDraft, ship)
        : kind === 'decks' ? await shipDeckCabinApi.saveDeck(deckDraft, source?.id)
          : await shipDeckCabinApi.saveCabin(cabinDraft, source?.id)
      setDirty(false)
      navigate(returnTo??`/ship-management/${kind}/${saved.id}`, { state: { saved: true } })
    })
  }
  const deckShip = data.ships.find((row) => row.id === deckDraft.shipId)
  const deckNumberLimit = deckShip?.deckNumberLimit ?? deckShip?.totalDecks
  const hostOptions = <><option value="">Chọn tàu</option>{data.ships.map((row) => <option key={row.id} value={row.id}>{row.code} · {row.name}</option>)}</>
  return <>
    <PageHeader title={`${source ? 'Chỉnh sửa' : kind === 'ships' ? 'Tạo' : 'Thêm'} ${kindLabels[kind]}`}
       />
    <div className={styles.stack}>
      {mutation.error && <Notice title="Không lưu được dữ liệu" tone="error">{mutation.error}</Notice>}
      <EditorLayout><form noValidate ref={form} onSubmit={submit}>
        <Panel>
          <FormErrorSummary errors={errors} />
          <div className={styles.grid}>
            {kind === 'ships' ? <>
              <FormSection title="Thông tin nhận diện">
                <div data-span="full"><InputField label="Tên tàu *" value={shipDraft.name} maxLength={100} disabled={mutation.busy} error={errors.name} onChange={(event) => changeShip('name', event.target.value)} /></div>
                {ship ? <div data-span="full"><RecordFacts entries={[['Mã tàu', ship.code], ['Trạng thái hoạt động', shipStatuses[ship.status] ?? ship.status]]} /></div>
                  : <SelectField label="Trạng thái *" value={shipDraft.status} disabled={mutation.busy} error={errors.status} onChange={(value) => changeShip('status', value as ShipStatus)}>{Object.entries(shipStatuses).filter(([value]) => value !== 'DRAFT' && value !== 'IN_SERVICE').map(([value, label]) => <option key={value} value={value}>{label}</option>)}</SelectField>}
                <InputField label="Ngày đưa vào hoạt động" type="date" value={shipDraft.commissionDate} disabled={mutation.busy} error={errors.commissionDate} onChange={(event) => changeShip('commissionDate', event.target.value)} />
              </FormSection>
              <FormSection title="Thông số cấu trúc">
                <div data-size="compact"><InputField label="Sức chứa *" type="number" min={1} step={1} value={shipDraft.capacity ?? ''} disabled={mutation.busy} error={errors.capacity} onChange={(event) => changeShip('capacity', Number(event.target.value))} /></div>
                <div data-size="compact"><InputField label="Số boong *" type="number" min={MIN_PASSENGER_DECKS} max={MAX_PASSENGER_DECKS} step={1} hint={passengerDeckCountHint} value={shipDraft.totalDecks ?? ''} disabled={mutation.busy} error={errors.totalDecks} onChange={(event) => changeShip('totalDecks', Number(event.target.value))} /></div>
              </FormSection>
              <FormSection title="Hồ sơ vận hành và đăng kiểm">
                <ShipProfileFields profile={shipDraft} errors={errors} disabled={mutation.busy} onChange={changeShip} />
              </FormSection>
            </> : kind === 'decks' ? <FormSection title="Thông tin boong">
              {deck ? <div data-span="full"><RecordFacts entries={[['Tàu', deckShip ? `${deckShip.code} · ${deckShip.name}` : deck.shipId]]} /></div>
                : <div data-span="full"><SelectField label="Tàu *" value={deckDraft.shipId} disabled={mutation.busy} error={errors.shipId} onChange={(value) => changeDeck('shipId', value)}>{hostOptions}</SelectField></div>}
              <InputField label="Số hiệu boong" type="number" min={1} step={1} max={deckNumberLimit} value={deckDraft.number} disabled={mutation.busy} error={errors.number} onChange={(event) => changeDeck('number', event.target.value === '' ? '' : Number(event.target.value))} hint={deckNumberLimit != null ? `Để trống để tự đánh số (tối đa ${deckNumberLimit}).` : 'Chọn tàu trước khi nhập số hiệu boong.'} />
              <InputField label="Tên boong" maxLength={50} value={deckDraft.name} disabled={mutation.busy} error={errors.name} onChange={(event) => changeDeck('name', event.target.value)} />
            </FormSection> : cabin ? <FormSection title="Cập nhật cabin">
              <div data-span="full"><RecordFacts entries={[
                ['Tàu', (() => { const s = data.ships.find(r => r.id === cabin.shipId); return s ? `${s.code} · ${s.name}` : cabin.shipId })()],
                ['Boong', (() => { const d = data.decks.find(r => r.id === cabin.deckId); return d ? `Boong ${d.number}${d.name ? ` · ${d.name}` : ''}` : cabin.deckId })()],
                ['Số cabin', cabin.number],
                ['Loại phòng', cabinTypes[cabin.type] ?? cabin.type],
                ['Trạng thái', cabinStatuses[cabin.status] ?? cabin.status],
              ]} /></div>
              <InputField label="Sức chứa *" type="number" min={1} step={1} value={cabinDraft.capacity ?? ''} disabled={mutation.busy || cabin.status === 'OCCUPIED'} hint={cabin.status === 'OCCUPIED' ? 'Không thể thay đổi sức chứa khi cabin đang có khách sử dụng.' : undefined} error={errors.capacity} onChange={(event) => changeCabin('capacity', Number(event.target.value))} />
              <label className={`${styles.check} ${styles.full}`}><input type="checkbox" checked={cabinDraft.accessible} aria-invalid={Boolean(errors.accessible)} disabled={mutation.busy || cabin.status === 'OCCUPIED'} onChange={(event) => changeCabin('accessible', event.target.checked)} />Hỗ trợ người khuyết tật / tiếp cận</label>
              {errors.accessible && <Notice title="Thông tin tiếp cận chưa hợp lệ" tone="error">{errors.accessible}</Notice>}
            </FormSection> : <FormSection title="Thông tin cabin">
              <SelectField label="Tàu *" value={cabinDraft.shipId} disabled={mutation.busy} error={errors.shipId} onChange={(value) => changeCabin('shipId', value)}>{hostOptions}</SelectField>
              <SelectField label="Boong *" value={cabinDraft.deckId} disabled={mutation.busy || !cabinDraft.shipId} error={errors.deckId} onChange={(value) => changeCabin('deckId', value)}><option value="">Chọn boong</option>{data.decks.filter((row) => row.shipId === cabinDraft.shipId).map((row) => <option value={row.id} key={row.id}>Boong {row.number} · {row.name || 'Chưa đặt tên'}</option>)}</SelectField>
              <InputField label="Số cabin *" maxLength={10} value={cabinDraft.number} disabled={mutation.busy} error={errors.number} onChange={(event) => changeCabin('number', event.target.value)} />
              <SelectField label="Loại phòng *" value={cabinDraft.type} disabled={mutation.busy} error={errors.type} onChange={(value) => changeCabin('type', value as CabinType)}>{Object.entries(cabinTypes).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</SelectField>
              <InputField label="Sức chứa *" type="number" min={1} step={1} value={cabinDraft.capacity ?? ''} disabled={mutation.busy} error={errors.capacity} onChange={(event) => changeCabin('capacity', Number(event.target.value))} />
              <SelectField label="Trạng thái *" value={cabinDraft.status} disabled={mutation.busy} error={errors.status} onChange={(value) => changeCabin('status', value as CabinStatus)}>{Object.entries(cabinStatuses).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</SelectField>
              <label className={`${styles.check} ${styles.full}`}><input type="checkbox" checked={cabinDraft.accessible} aria-invalid={Boolean(errors.accessible)} disabled={mutation.busy} onChange={(event) => changeCabin('accessible', event.target.checked)} />Hỗ trợ người khuyết tật / tiếp cận</label>
              {errors.accessible && <Notice title="Thông tin tiếp cận chưa hợp lệ" tone="error">{errors.accessible}</Notice>}
              {!data.decks.some((row) => row.shipId === cabinDraft.shipId) && cabinDraft.shipId && <div className={styles.full}><Notice title="Tàu chưa có boong" tone="warning">Tạo boong cho tàu trước khi thêm cabin. <Link className={styles.link} to={`/ship-management/decks/new?ship=${cabinDraft.shipId}`}>Thêm boong</Link></Notice></div>}
            </FormSection>}
          </div>
          <div className={styles.actions}><Button tone="secondary" disabled={mutation.busy} onClick={() => navigate(source ? `/ship-management/${kind}/${source.id}` : `/ship-management/${kind}${hostId && kind !== 'ships' ? `?ship=${hostId}` : ''}`)}>Hủy</Button><Button type="submit" disabled={mutation.busy || !permitted}>{mutation.busy ? 'Đang lưu…' : source ? 'Lưu thay đổi' : `Tạo ${kindLabels[kind]}`}</Button></div>
        </Panel>
      </form></EditorLayout>
    </div>
  </>
}
function FormPage({ kind }: { kind: EntityKind }) {
  const { id } = useParams()
  const [params] = useSearchParams()
  const { data, loading, error, retry } = useAdminData()
  const entity = useEntity(kind, id)
  if (loading || error || !data) return <DataState loading={loading} error={error || (!loading ? kind === 'decks' ? deckValidationContextError(data) : kind === 'cabins' ? cabinValidationContextError(data) : '' : '')} retry={retry} />
  const contextError = kind === 'decks' ? deckValidationContextError(data) : kind === 'cabins' ? cabinValidationContextError(data) : ''
  if (contextError) return <DataState loading={false} error={contextError} retry={retry} />
  if (entity.loading || entity.error) return <DataState loading={entity.loading} error={entity.error} retry={entity.retry} />
  if (id && !entity.data) return <NotFound back={`/ship-management/${kind}`} />
  const item = entity.data
  if (item && 'code' in item && item.shipTypeId) return <Navigate replace to={`/ship-management/ships/${item.id}`} />
  return <FormContent key={`${kind}:${id ?? 'new'}`} kind={kind} data={data} hostId={params.get('ship') ?? (kind === 'cabins' ? data.decks.find(row => row.id === params.get('deck'))?.shipId ?? '' : '')} deckId={params.get('deck') ?? ''}
    ship={item && 'code' in item ? item : undefined}
    deck={item && !('code' in item) && !('deckId' in item) ? item : undefined}
    cabin={item && 'deckId' in item ? item : undefined} />
}
export function ShipFormPage() { return <AdminShell><FormPage kind="ships" /></AdminShell> }
export function DeckFormPage() { return <AdminShell><FormPage kind="decks" /></AdminShell> }
export function CabinFormPage() { return <AdminShell><FormPage kind="cabins" /></AdminShell> }

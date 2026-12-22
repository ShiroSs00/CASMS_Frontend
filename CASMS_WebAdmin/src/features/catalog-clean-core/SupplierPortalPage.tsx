import { useEffect, useState, type FormEvent } from 'react'
import {
  Badge,
  Button,
  DataTable,
  DurationInput,
  Empty,
  EntityIdentity,
  Field,
  Loading,
  Modal,
  Notice,
  PageHeader,
  Panel,
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  computeCommissionBreakdownVnd,
  formatDurationHmVi,
  formatVnDateOnly,
  PRODUCT_UNIT_SUGGESTIONS,
  suggestBusinessCode,
} from '@/shared/lib/smart-data-entry'
import {
  buildPreservedShoreTermsUpsert,
  createMenu,
  createOffering,
  createProduct,
  formatCatalogStatusLabel,
  formatContractStatusLabel,
  getOfferingShoreLocation,
  getOfferingShoreTerms,
  listContractRates,
  listCrewTeams,
  listMenus,
  listOfferings,
  listProducts,
  listSupplierContracts,
  parseExactVnd,
  percentToCommissionFraction,
  proposeContractRate,
  proposeCrewTeam,
  putOfferingShoreLocation,
  putOfferingShoreTerms,
  replaceMenuItems,
  TEAM_TYPE_LABELS,
  transitionMenu,
  transitionOffering,
  type CatalogMenu,
  type CatalogOffering,
  type CatalogProduct,
  type CommercialRate,
  type CrewTeamPackage,
  type CrewTeamType,
  type OfferingKind,
  type OfferingLocationType,
  type ShoreLocationView,
  type ShoreTermsView,
  type SupplierContract,
} from './catalog-api'
import styles from './CatalogWorkspace.module.css'

export type SupplierSection = 'offerings' | 'products' | 'menus' | 'contracts' | 'teams'

export type SupplierPortOption = { id: string; code: string; name: string }
export type SupplierDestinationOption = { id: string; portId: string; code: string; name: string }

const SECTION_META: Readonly<Record<SupplierSection, { title: string; description: string }>> = {
  offerings: {
    title: 'Dịch vụ và hoạt động',
    description: 'Quản lý dịch vụ trên tàu, hoạt động trên tàu và hoạt động tại điểm dừng bờ của đơn vị bạn.',
  },
  products: {
    title: 'Sản phẩm / món',
    description: 'Quản lý danh mục món ăn, đồ uống hoặc hạng mục phục vụ dùng để xây dựng thực đơn (không khai báo giá bán lẻ).',
  },
  menus: {
    title: 'Thực đơn',
    description: 'Tạo thực đơn nháp, lựa chọn danh sách món đang hoạt động và phát hành theo khoảng thời gian hiệu lực.',
  },
  contracts: {
    title: 'Hợp đồng và đơn giá',
    description: 'Theo dõi hợp đồng của đơn vị bạn và gửi đề xuất đơn giá thỏa thuận cho Quản lý tài chính phê duyệt.',
  },
  teams: {
    title: 'Nhà cung cấp · Đội nhân sự',
    description: 'Đề xuất và theo dõi các gói đội thuyền viên hoặc đội buồng phòng gắn với hợp đồng của đơn vị bạn.',
  },
}

function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat('vi-VN').format(amount)} ₫`
}

export function SupplierPortalPage({
  section,
  loadPorts,
  loadPortDestinations,
}: {
  section: SupplierSection
  loadPorts?: (signal: AbortSignal) => Promise<readonly SupplierPortOption[]>
  loadPortDestinations?: (portId: string, signal: AbortSignal) => Promise<readonly SupplierDestinationOption[]>
}) {
  const [reloadTick, setReloadTick] = useState(0)
  const requestKey = `${section}|${reloadTick}`
  const [settledKey, setSettledKey] = useState('')

  const [offerings, setOfferings] = useState<readonly CatalogOffering[]>([])
  const [products, setProducts] = useState<readonly CatalogProduct[]>([])
  const [menus, setMenus] = useState<readonly CatalogMenu[]>([])
  const [contracts, setContracts] = useState<readonly SupplierContract[]>([])
  const [selectedContract, setSelectedContract] = useState<SupplierContract | null>(null)
  const [rates, setRates] = useState<readonly CommercialRate[]>([])
  const [teams, setTeams] = useState<readonly CrewTeamPackage[]>([])
  const [error, setError] = useState<string | null>(null)
  const [feedbackState, setFeedbackState] = useState<{ section: SupplierSection; text: string } | null>(null)
  const feedback = feedbackState && feedbackState.section === section ? feedbackState.text : null
  const setFeedback = (text: string | null) => setFeedbackState(text ? { section, text } : null)

  const [modal, setModal] = useState<
    'offering' | 'product' | 'menu' | 'menu-items' | 'rate' | 'team' | 'shore-location' | 'shore-terms' | null
  >(null)
  const [mutating, setMutating] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)

  // Offering form
  const [offCode, setOffCode] = useState('')
  const [offName, setOffName] = useState('')
  const [offKind, setOffKind] = useState<OfferingKind>('SERVICE')
  const [offLoc, setOffLoc] = useState<OfferingLocationType>('ONBOARD')
  const [offCap, setOffCap] = useState('40')
  const [offDuration, setOffDuration] = useState('90')
  const [offRes, setOffRes] = useState(false)

  // Product form
  const [prodCode, setProdCode] = useState('')
  const [prodName, setProdName] = useState('')
  const [prodUnit, setProdUnit] = useState('Phần')

  // Menu form & items
  const [menuOffId, setMenuOffId] = useState('')
  const [menuName, setMenuName] = useState('')
  const [menuFrom, setMenuFrom] = useState('')
  const [menuTo, setMenuTo] = useState('')
  const [editMenuTarget, setEditMenuTarget] = useState<CatalogMenu | null>(null)
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([])

  // Rate form
  const [rateOffId, setRateOffId] = useState('')
  const [rateVnd, setRateVnd] = useState('500000')
  const [rateCommPct, setRateCommPct] = useState('10')
  const [rateFrom, setRateFrom] = useState('')
  const [rateTo, setRateTo] = useState('')

  // Team form
  const [teamContractId, setTeamContractId] = useState('')
  const [teamCode, setTeamCode] = useState('')
  const [teamName, setTeamName] = useState('')
  const [teamType, setTeamType] = useState<CrewTeamType>('SHIP_CREW')
  const [teamHeadcount, setTeamHeadcount] = useState('8')
  const [teamRateVnd, setTeamRateVnd] = useState('12000000')

  // Shore location state (Task 4: GET/PUT /supplier/me/offerings/{id}/shore-location)
  const [shoreOffTarget, setShoreOffTarget] = useState<CatalogOffering | null>(null)
  const [ports, setPorts] = useState<readonly SupplierPortOption[]>([])
  const [destinations, setDestinations] = useState<readonly SupplierDestinationOption[]>([])
  const [shorePortId, setShorePortId] = useState('')
  const [shoreDestId, setShoreDestId] = useState('')
  const [shoreCond, setShoreCond] = useState('')
  const [shoreLoaded, setShoreLoaded] = useState<ShoreLocationView | null>(null)
  const [shoreLoading, setShoreLoading] = useState(false)

  // Shore terms form (mutually exclusive durationBasis; preserves canonical fields on PUT)
  const [existingShoreTerms, setExistingShoreTerms] = useState<ShoreTermsView | null>(null)
  const [durationBasis, setDurationBasis] = useState<'TOTAL_INCLUSIVE' | 'COMPONENT_BASED'>('TOTAL_INCLUSIVE')
  const [totalDur, setTotalDur] = useState('150')
  const [outMin, setOutMin] = useState('20')
  const [actMin, setActMin] = useState('90')
  const [retMin, setRetMin] = useState('20')
  const [bufMin, setBufMin] = useState('15')
  const [shoreSourceRef, setShoreSourceRef] = useState('')

  const loading = settledKey !== requestKey

  // Fetch ONLY the APIs needed for the currently active submenu section
  useEffect(() => {
    const controller = new AbortController()
    const run = async () => {
      try {
        if (section === 'offerings') {
          const res = await listOfferings({ scope: 'me', signal: controller.signal })
          if (!controller.signal.aborted) setOfferings(res.items)
        } else if (section === 'products') {
          const res = await listProducts({ scope: 'me', signal: controller.signal })
          if (!controller.signal.aborted) setProducts(res.items)
        } else if (section === 'menus') {
          const [mRes, oRes, pRes] = await Promise.all([
            listMenus({ scope: 'me', signal: controller.signal }),
            listOfferings({ scope: 'me', signal: controller.signal }),
            listProducts({ scope: 'me', signal: controller.signal }),
          ])
          if (!controller.signal.aborted) {
            setMenus(mRes.items)
            setOfferings(oRes.items)
            setProducts(pRes.items)
          }
        } else if (section === 'contracts') {
          const [cRes, oRes] = await Promise.all([
            listSupplierContracts({ supplierId: 'me', signal: controller.signal }),
            listOfferings({ scope: 'me', signal: controller.signal }),
          ])
          if (!controller.signal.aborted) {
            setContracts(cRes.items)
            setOfferings(oRes.items)
            setSelectedContract(prev => (prev && cRes.items.some(x => x.id === prev.id) ? prev : cRes.items[0] ?? null))
          }
        } else if (section === 'teams') {
          const [tRes, cRes] = await Promise.all([
            listCrewTeams({ supplierId: 'me', signal: controller.signal }),
            listSupplierContracts({ supplierId: 'me', signal: controller.signal }),
          ])
          if (!controller.signal.aborted) {
            setTeams(tRes.items)
            setContracts(cRes.items)
          }
        }
        if (!controller.signal.aborted) {
          setError(null)
          setSettledKey(requestKey)
        }
      } catch (err) {
        if (controller.signal.aborted) return
        if (err instanceof CleanCoreApiError && err.kind === 'abort') return
        setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải dữ liệu cung ứng.')
        setSettledKey(requestKey)
      }
    }
    void run()
    return () => controller.abort()
  }, [section, requestKey])

  // Load rates ONLY when on contracts section and a contract is selected
  useEffect(() => {
    if (section !== 'contracts' || !selectedContract) return
    const controller = new AbortController()
    listContractRates({ supplierId: 'me', contractId: selectedContract.id, signal: controller.signal })
      .then(res => {
        if (!controller.signal.aborted) setRates(res.items)
      })
      .catch(() => {
        if (!controller.signal.aborted) setRates([])
      })
    return () => controller.abort()
  }, [section, selectedContract, reloadTick])

  // Load destinations whenever port changes inside shore-location modal
  useEffect(() => {
    if (modal !== 'shore-location' || !shorePortId || !loadPortDestinations) return
    const controller = new AbortController()
    loadPortDestinations(shorePortId, controller.signal)
      .then(items => {
        if (!controller.signal.aborted) {
          setDestinations(items)
          setShoreDestId(prev => (items.some(d => d.id === prev) ? prev : ''))
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setDestinations([])
      })
    return () => controller.abort()
  }, [modal, shorePortId, loadPortDestinations])

  function closeModal() {
    if (!mutating) {
      setModal(null)
      setModalError(null)
    }
  }

  async function openShoreLocationModal(offering: CatalogOffering) {
    setShoreOffTarget(offering)
    setShoreLoaded(null)
    setShorePortId('')
    setShoreDestId('')
    setShoreCond('')
    setDestinations([])
    setModalError(null)
    setShoreLoading(true)
    setModal('shore-location')

    const controller = new AbortController()
    try {
      const [loadedPorts, existing] = await Promise.all([
        loadPorts ? loadPorts(controller.signal) : Promise.resolve([] as readonly SupplierPortOption[]),
        getOfferingShoreLocation({ offeringId: offering.id, signal: controller.signal }).catch(err => {
          if (err instanceof CleanCoreApiError && err.status === 404) return null
          throw err
        }),
      ])
      setPorts(loadedPorts)
      if (existing) {
        setShoreLoaded(existing)
        setShorePortId(existing.portId ?? '')
        setShoreDestId(existing.destinationId ?? '')
        setShoreCond(existing.operatingConditions ?? '')
      }
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải thông tin địa điểm bờ.')
    } finally {
      setShoreLoading(false)
    }
  }

  async function handleSaveShoreLocation(e: FormEvent) {
    e.preventDefault()
    if (mutating || !shoreOffTarget) return
    if (shoreOffTarget.status !== 'DRAFT' || shoreOffTarget.locationType !== 'ONSHORE' || shoreOffTarget.kind !== 'ACTIVITY') {
      setModalError('Chỉ có thể cập nhật địa điểm bờ cho hoạt động trên bờ ở trạng thái Bản nháp.')
      return
    }
    if (!shorePortId || !shoreDestId) {
      setModalError('Vui lòng chọn cảng và điểm đến bờ tương ứng.')
      return
    }
    setMutating(true)
    setModalError(null)
    try {
      await putOfferingShoreLocation({
        offeringId: shoreOffTarget.id,
        portId: shorePortId,
        destinationId: shoreDestId,
        operatingConditions: shoreCond,
      })
      // Canonical readback after save
      const canonical = await getOfferingShoreLocation({ offeringId: shoreOffTarget.id })
      setShoreLoaded(canonical)
      setFeedback(`Đã lưu địa điểm bờ cho hoạt động ${shoreOffTarget.name}.`)
      setModal(null)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể lưu địa điểm bờ.')
    } finally {
      setMutating(false)
    }
  }

  async function handleCreateOffering(e: FormEvent) {
    e.preventDefault()
    if (mutating) return
    if (offKind === 'SERVICE' && offLoc === 'ONSHORE') {
      setModalError('Dịch vụ không áp dụng trên bờ; chỉ hoạt động mới có thể cấu hình trên bờ.')
      return
    }
    if (!offCode.trim() || !offName.trim()) {
      setModalError('Vui lòng nhập mã và tên dịch vụ/hoạt động.')
      return
    }
    setMutating(true)
    setModalError(null)
    try {
      const created = await createOffering({
        code: offCode,
        name: offName,
        kind: offKind,
        locationType: offLoc,
        capacity: offCap ? Number(offCap) : null,
        durationMinutes: offDuration ? Number(offDuration) : null,
        requiresReservation: offRes,
      })
      setFeedback(`Đã tạo ${created.name} (${created.code}).`)
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tạo dịch vụ/hoạt động.')
    } finally {
      setMutating(false)
    }
  }

  async function handleCreateProduct(e: FormEvent) {
    e.preventDefault()
    if (mutating || !prodCode.trim() || !prodName.trim() || !prodUnit.trim()) {
      setModalError('Vui lòng nhập đầy đủ mã, tên sản phẩm/món và đơn vị tính.')
      return
    }
    setMutating(true)
    setModalError(null)
    try {
      const created = await createProduct({ code: prodCode, name: prodName, unit: prodUnit })
      setFeedback(`Đã thêm ${created.name} (${created.unit}).`)
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể thêm sản phẩm/món.')
    } finally {
      setMutating(false)
    }
  }

  async function handleCreateMenu(e: FormEvent) {
    e.preventDefault()
    if (mutating || !menuOffId || !menuName.trim() || !menuFrom || !menuTo) {
      setModalError('Vui lòng chọn dịch vụ và nhập tên, thời gian hiệu lực thực đơn.')
      return
    }
    setMutating(true)
    setModalError(null)
    try {
      const created = await createMenu({ offeringId: menuOffId, name: menuName, effectiveFrom: menuFrom, effectiveTo: menuTo })
      setFeedback(`Đã tạo thực đơn nháp ${created.name}.`)
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tạo thực đơn.')
    } finally {
      setMutating(false)
    }
  }

  async function handleSaveMenuItems(e: FormEvent) {
    e.preventDefault()
    if (mutating || !editMenuTarget) return
    setMutating(true)
    setModalError(null)
    try {
      const items = selectedProductIds
        .map(id => products.find(p => p.id === id))
        .filter((p): p is CatalogProduct => Boolean(p))
        .map((p, idx) => ({
          productId: p.id,
          displayName: p.name,
          portionDescription: p.unit,
          sortOrder: idx,
          enabled: true,
        }))
      await replaceMenuItems({ menuId: editMenuTarget.id, revision: editMenuTarget.revision, items })
      setFeedback(`Đã cập nhật ${items.length} món trong thực đơn ${editMenuTarget.name}.`)
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể lưu danh sách món.')
    } finally {
      setMutating(false)
    }
  }

  async function handleProposeRate(e: FormEvent) {
    e.preventDefault()
    if (mutating || !selectedContract) return
    const vnd = parseExactVnd(rateVnd)
    const comm = percentToCommissionFraction(rateCommPct)
    if (!rateOffId || vnd === null || comm === null || !rateFrom || !rateTo) {
      setModalError('Vui lòng chọn dịch vụ, nhập đơn giá VNĐ nguyên, tỷ lệ hoa hồng (0–100%) và thời gian hiệu lực.')
      return
    }
    setMutating(true)
    setModalError(null)
    try {
      await proposeContractRate({
        contractId: selectedContract.id,
        offeringId: rateOffId,
        priceVnd: vnd,
        commissionRate: comm,
        effectiveFrom: rateFrom,
        effectiveTo: rateTo,
      })
      setFeedback('Đã gửi đề xuất đơn giá thỏa thuận cho bộ phận Quản lý tài chính xem xét.')
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể gửi đề xuất đơn giá.')
    } finally {
      setMutating(false)
    }
  }

  async function handleProposeTeam(e: FormEvent) {
    e.preventDefault()
    if (mutating) return
    const hc = Number(teamHeadcount)
    const vnd = parseExactVnd(teamRateVnd)
    if (!teamContractId || !teamCode.trim() || !teamName.trim() || !/^\d+$/.test(teamHeadcount.trim()) || !Number.isSafeInteger(hc) || hc < 1 || hc > 2147483647 || vnd === null) {
      setModalError('Vui lòng nhập đầy đủ thông tin gói đội thuê ngoài.')
      return
    }
    setMutating(true)
    setModalError(null)
    try {
      await proposeCrewTeam({
        supplierId: 'me',
        contractId: teamContractId,
        code: teamCode,
        name: teamName,
        teamType,
        headcount: hc,
        pricePerDayVnd: vnd,
      })
      setFeedback('Đã gửi đề xuất gói đội thuê ngoài.')
      setModal(null)
      setReloadTick(t => t + 1)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể đề xuất gói đội.')
    } finally {
      setMutating(false)
    }
  }

  async function handleSaveShoreTerms(e: FormEvent) {
    e.preventDefault()
    if (mutating || !shoreOffTarget) return
    setMutating(true)
    setModalError(null)
    try {
      const body = buildPreservedShoreTermsUpsert(
        existingShoreTerms,
        durationBasis === 'TOTAL_INCLUSIVE'
          ? {
              durationBasis: 'TOTAL_INCLUSIVE',
              totalDurationMinutes: Number(totalDur),
              sourceReference: shoreSourceRef.trim() || null,
            }
          : {
              durationBasis: 'COMPONENT_BASED',
              outboundTransferMinutes: Number(outMin),
              activityDurationMinutes: Number(actMin),
              returnTransferMinutes: Number(retMin),
              tourBufferMinutes: Number(bufMin),
              sourceReference: shoreSourceRef.trim() || null,
            },
      )
      await putOfferingShoreTerms({ offeringId: shoreOffTarget.id, body })
      // Canonical readback after PUT replacement
      const canonical = await getOfferingShoreTerms({ offeringId: shoreOffTarget.id }).catch(() => null)
      if (canonical) setExistingShoreTerms(canonical)
      setFeedback(`Đã lưu điều kiện hoạt động bờ cho ${shoreOffTarget.name} (các trường hiệu lực, sức chứa & khung giờ sẵn sàng hiện có đã được bảo toàn).`)
      setModal(null)
    } catch (err) {
      setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể lưu điều kiện hoạt động bờ.')
    } finally {
      setMutating(false)
    }
  }

  async function openShoreTermsModal(o: CatalogOffering) {
    setShoreOffTarget(o)
    setExistingShoreTerms(null)
    setModalError(null)
    setShoreLoading(true)
    setModal('shore-terms')
    try {
      const existing = await getOfferingShoreTerms({ offeringId: o.id })
      setExistingShoreTerms(existing)
      setDurationBasis(existing.durationBasis)
      setTotalDur(existing.totalDurationMinutes !== null ? String(existing.totalDurationMinutes) : '150')
      setOutMin(existing.outboundTransferMinutes !== null ? String(existing.outboundTransferMinutes) : '20')
      setActMin(existing.activityDurationMinutes !== null ? String(existing.activityDurationMinutes) : '90')
      setRetMin(existing.returnTransferMinutes !== null ? String(existing.returnTransferMinutes) : '20')
      setBufMin(String(existing.tourBufferMinutes))
      setShoreSourceRef(existing.sourceReference ?? '')
    } catch (err) {
      if (err instanceof CleanCoreApiError && err.status === 404) {
        setExistingShoreTerms(null)
        setDurationBasis('TOTAL_INCLUSIVE')
        setTotalDur('150')
        setOutMin('20')
        setActMin('90')
        setRetMin('20')
        setBufMin('15')
        setShoreSourceRef('')
      } else {
        setModalError(err instanceof CleanCoreApiError ? err.message : 'Không thể tải điều kiện hoạt động bờ hiện có.')
      }
    } finally {
      setShoreLoading(false)
    }
  }

  const meta = SECTION_META[section]
  const canEditShoreLocation = Boolean(
    shoreOffTarget
      && shoreOffTarget.status === 'DRAFT'
      && shoreOffTarget.locationType === 'ONSHORE'
      && shoreOffTarget.kind === 'ACTIVITY',
  )

  const headerAction =
    section === 'offerings' ? (
      <Button type="button" tone="primary" autoWidth onClick={() => { setOffCode(''); setOffName(''); setModalError(null); setModal('offering') }}>
        Tạo dịch vụ / hoạt động
      </Button>
    ) : section === 'products' ? (
      <Button type="button" tone="primary" autoWidth onClick={() => { setProdCode(''); setProdName(''); setProdUnit('Phần'); setModalError(null); setModal('product') }}>
        Thêm sản phẩm / món
      </Button>
    ) : section === 'menus' ? (
      <Button
        type="button"
        tone="primary"
        autoWidth
        disabled={offerings.length === 0}
        onClick={() => {
          setMenuOffId(offerings[0]?.id ?? '')
          setMenuName('')
          setMenuFrom('')
          setMenuTo('')
          setModalError(null)
          setModal('menu')
        }}
      >
        Tạo thực đơn mới
      </Button>
    ) : section === 'teams' ? (
      <Button
        type="button"
        tone="primary"
        autoWidth
        disabled={contracts.length === 0}
        onClick={() => {
          setTeamContractId(contracts[0]?.id ?? '')
          setTeamCode('')
          setTeamName('')
          setModalError(null)
          setModal('team')
        }}
      >
        Đề xuất gói đội
      </Button>
    ) : undefined

  return (
    <div className={styles.stack}>
      <PageHeader
        title={meta.title}
        description={meta.description}
        breadcrumbItems={[{ label: 'Không gian cung ứng', to: '/supplier/offerings' }]}
        actions={headerAction}
      />

      {feedback && <Notice tone="success" title="Đã cập nhật">{feedback}</Notice>}
      {error && <Notice tone="error" title="Không thể tải dữ liệu">{error}</Notice>}

      {loading && <Panel><Loading label="Đang tải dữ liệu…" /></Panel>}

      {!loading && section === 'offerings' && (
        <Panel title={`Danh sách dịch vụ và hoạt động (${offerings.length})`}>
          {offerings.length === 0 ? (
            <Empty title="Chưa có dịch vụ hoặc hoạt động nào" />
          ) : (
            <DataTable label="Dịch vụ và hoạt động" headers={['Tên', 'Loại', 'Vị trí', 'Thời lượng', 'Trạng thái', '']}>
              {offerings.map(o => (
                <tr key={o.id}>
                  <td><EntityIdentity name={o.name} code={o.code} /></td>
                  <td className={styles.nowrap}>{o.kind === 'SERVICE' ? 'Dịch vụ' : 'Hoạt động'}</td>
                  <td className={styles.nowrap}>{o.locationType === 'ONBOARD' ? 'Trên tàu' : 'Trên bờ'}</td>
                  <td className={styles.nowrap}>{o.durationMinutes ? `${o.durationMinutes} phút` : '—'}</td>
                  <td className={styles.nowrap}><Badge label={formatCatalogStatusLabel(o.status)} tone={o.status === 'ACTIVE' ? 'success' : 'neutral'} /></td>
                  <td>
                    <div className={styles.actionRow}>
                      {o.locationType === 'ONSHORE' && o.kind === 'ACTIVITY' && (
                        <>
                          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => void openShoreLocationModal(o)}>
                            Địa điểm bờ
                          </Button>
                          <Button type="button" tone="secondary" size="compact" autoWidth onClick={() => void openShoreTermsModal(o)}>
                            Điều kiện bờ
                          </Button>
                        </>
                      )}
                      {o.status === 'DRAFT' && (
                        <Button
                          type="button"
                          tone="secondary"
                          size="compact"
                          autoWidth
                          onClick={async () => {
                            try {
                              await transitionOffering({ offeringId: o.id, action: 'activate', revision: o.revision })
                              setFeedback(`Đã kích hoạt ${o.name}.`)
                              setReloadTick(t => t + 1)
                            } catch (err) {
                              setError(err instanceof CleanCoreApiError ? err.message : 'Không thể kích hoạt.')
                            }
                          }}
                        >
                          Kích hoạt
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </DataTable>
          )}
        </Panel>
      )}

      {!loading && section === 'products' && (
        <Panel title={`Danh mục sản phẩm / món (${products.length})`}>
          {products.length === 0 ? (
            <Empty title="Chưa có sản phẩm hoặc món nào" />
          ) : (
            <DataTable label="Sản phẩm và món" headers={['Tên sản phẩm / món', 'Đơn vị tính', 'Trạng thái']}>
              {products.map(p => (
                <tr key={p.id}>
                  <td><EntityIdentity name={p.name} code={p.code} /></td>
                  <td className={styles.nowrap}>{p.unit}</td>
                  <td className={styles.nowrap}><Badge label={formatCatalogStatusLabel(p.status)} tone={p.status === 'ACTIVE' ? 'success' : 'neutral'} /></td>
                </tr>
              ))}
            </DataTable>
          )}
        </Panel>
      )}

      {!loading && section === 'menus' && (
        <Panel title={`Danh sách thực đơn (${menus.length})`}>
          {menus.length === 0 ? (
            <Empty title="Chưa có thực đơn nào" />
          ) : (
            <DataTable label="Thực đơn" headers={['Tên thực đơn', 'Hiệu lực', 'Số món', 'Trạng thái', '']} numericColumns={[2]}>
              {menus.map(m => (
                <tr key={m.id}>
                  <td><strong>{m.name}</strong></td>
                  <td className={styles.nowrap}>
                    <div>{m.effectiveFrom} → {m.effectiveTo}</div>
                    {(() => {
                      const today = new Date().toISOString().slice(0, 10)
                      const temporal =
                        m.effectiveTo < today
                          ? { label: 'Hết kỳ hiệu lực', tone: 'warning' as const }
                          : m.effectiveFrom > today
                            ? { label: 'Chưa đến kỳ hiệu lực', tone: 'neutral' as const }
                            : { label: 'Trong kỳ hiệu lực', tone: 'success' as const }
                      return <Badge label={temporal.label} tone={temporal.tone} />
                    })()}
                  </td>
                  <td className={styles.numericCell}>{m.items.length}</td>
                  <td className={styles.nowrap}><Badge label={formatCatalogStatusLabel(m.status)} tone={m.status === 'PUBLISHED' || m.status === 'ACTIVE' ? 'success' : 'neutral'} /></td>
                  <td>
                    <div className={styles.actionRow}>
                      {m.status === 'DRAFT' && (
                        <>
                          <Button
                            type="button"
                            tone="secondary"
                            size="compact"
                            autoWidth
                            onClick={() => {
                              setEditMenuTarget(m)
                              setSelectedProductIds(m.items.map(it => it.productId))
                              setModalError(null)
                              setModal('menu-items')
                            }}
                          >
                            Chọn món
                          </Button>
                          <Button
                            type="button"
                            tone="primary"
                            size="compact"
                            autoWidth
                            onClick={async () => {
                              try {
                                await transitionMenu({ menuId: m.id, action: 'publish', revision: m.revision })
                                setFeedback(`Đã phát hành thực đơn ${m.name}.`)
                                setReloadTick(t => t + 1)
                              } catch (err) {
                                setError(err instanceof CleanCoreApiError ? err.message : 'Không thể phát hành thực đơn.')
                              }
                            }}
                          >
                            Phát hành
                          </Button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </DataTable>
          )}
        </Panel>
      )}

      {!loading && section === 'contracts' && (
        <div className={styles.stack}>
          <Panel title={`Hợp đồng của đơn vị (${contracts.length})`}>
            {contracts.length === 0 ? (
              <Empty title="Chưa có hợp đồng nào được thiết lập với đơn vị của bạn" />
            ) : (
              <DataTable label="Hợp đồng của tôi" headers={['Mã hợp đồng', 'Hiệu lực', 'Trạng thái', '']}>
                {contracts.map(c => (
                  <tr key={c.id}>
                    <td className={styles.nowrap}><strong>{c.code}</strong></td>
                    <td className={styles.nowrap}>{c.validFrom} → {c.validTo}</td>
                    <td className={styles.nowrap}><Badge label={formatContractStatusLabel(c)} tone={c.status === 'ACTIVE' ? 'success' : 'warning'} /></td>
                    <td>
                      <div className={styles.actionRow}>
                        <Button type="button" tone={selectedContract?.id === c.id ? 'primary' : 'secondary'} size="compact" autoWidth onClick={() => setSelectedContract(c)}>
                          Xem đơn giá
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </DataTable>
            )}
          </Panel>

          {selectedContract && (
            <Panel
              title={`Đơn giá thỏa thuận — ${selectedContract.code}`}
              actions={
                <Button
                  type="button"
                  tone="primary"
                  size="compact"
                  autoWidth
                  disabled={offerings.length === 0}
                  onClick={() => {
                    setRateOffId(offerings[0]?.id ?? '')
                    setRateFrom(selectedContract.validFrom)
                    setRateTo(selectedContract.validTo)
                    setModalError(null)
                    setModal('rate')
                  }}
                >
                  Đề xuất đơn giá
                </Button>
              }
            >
              {rates.length === 0 ? (
                <Empty title="Chưa có đơn giá nào cho hợp đồng này" />
              ) : (
                <DataTable label="Đơn giá của tôi" headers={['Đơn giá thỏa thuận', 'Tỷ lệ hoa hồng', 'Hiệu lực', 'Trạng thái']} numericColumns={[0, 1]}>
                  {rates.map(r => (
                    <tr key={r.id}>
                      <td className={styles.numericCell}><strong>{formatVnd(r.priceVnd)}</strong></td>
                      <td className={styles.numericCell}>{(r.commissionRate * 100).toFixed(2)}%</td>
                      <td className={styles.nowrap}>{r.effectiveFrom} → {r.effectiveTo}</td>
                      <td className={styles.nowrap}><Badge label={formatCatalogStatusLabel(r.status)} tone={r.status === 'APPROVED' ? 'success' : 'warning'} /></td>
                    </tr>
                  ))}
                </DataTable>
              )}
            </Panel>
          )}
        </div>
      )}

      {!loading && section === 'teams' && (
        <Panel title={`Nhà cung cấp · Đội nhân sự (${teams.length})`}>
          {teams.length === 0 ? (
            <Empty title="Chưa có gói đội thuê ngoài nào" />
          ) : (
            <DataTable label="Đội nhân sự của nhà cung cấp" headers={['Gói đội', 'Phân loại', 'Số người', 'Đơn giá / ngày', 'Trạng thái']} numericColumns={[2, 3]}>
              {teams.map(t => (
                <tr key={t.id}>
                  <td><EntityIdentity name={t.name} code={t.code} /></td>
                  <td className={styles.nowrap}>{TEAM_TYPE_LABELS[t.teamType]}</td>
                  <td className={styles.numericCell}>{t.headcount}</td>
                  <td className={styles.numericCell}>{t.pricePerDayVnd === null ? 'Không có thông tin giá' : formatVnd(t.pricePerDayVnd)}</td>
                  <td className={styles.nowrap}><Badge label={formatCatalogStatusLabel(t.status)} tone={t.status === 'APPROVED' ? 'success' : 'warning'} /></td>
                </tr>
              ))}
            </DataTable>
          )}
        </Panel>
      )}

      {/* Shore Activity Location Modal (Task 4) */}
      {modal === 'shore-location' && shoreOffTarget && (
        <Modal
          title={`Địa điểm bờ — ${shoreOffTarget.name}`}
          description="Khai báo cảng dừng và điểm đến bờ để CASMS điều phối và xây dựng gói nghỉ dưỡng. Nhà cung cấp chịu trách nhiệm tổ chức; CASMS hỗ trợ bán tour trong gói."
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={mutating} onClick={closeModal}>
                {canEditShoreLocation ? 'Hủy' : 'Đóng'}
              </Button>
              {canEditShoreLocation && (
                <Button type="submit" form="cc-shore-loc-form" tone="primary" autoWidth busy={mutating} disabled={shoreLoading}>
                  {mutating ? 'Đang lưu…' : 'Lưu địa điểm bờ'}
                </Button>
              )}
            </div>
          }
        >
          {shoreLoading ? (
            <Loading label="Đang tải thông tin địa điểm bờ…" />
          ) : (
            <form id="cc-shore-loc-form" className={styles.formStack} onSubmit={handleSaveShoreLocation} noValidate>
              {modalError && <Notice tone="error" title="Không thể xử lý">{modalError}</Notice>}
              {!canEditShoreLocation && (
                <Notice tone="info" title="Chế độ chỉ xem">
                  Hoạt động này không ở trạng thái Bản nháp nên không thể thay đổi địa điểm bờ.
                </Notice>
              )}
              {!shoreLoaded && !modalError && (
                <Notice tone="info" title="Chưa khai báo địa điểm bờ">
                  Hoạt động này hiện chưa được gắn với cảng và điểm đến bờ nào.
                </Notice>
              )}
              <Field htmlFor="shore-port" label="Cảng dừng *">
                <select
                  id="shore-port"
                  value={shorePortId}
                  onChange={e => {
                    setShorePortId(e.target.value)
                    setShoreDestId('')
                    setDestinations([])
                  }}
                  disabled={mutating || !canEditShoreLocation}
                >
                  <option value="">Chọn cảng dừng</option>
                  {ports.map(p => (
                    <option key={p.id} value={p.id}>{p.name} ({p.code})</option>
                  ))}
                </select>
              </Field>
              <Field htmlFor="shore-dest" label="Điểm đến bờ *" hint="Danh sách điểm đến sẽ tự động lọc theo cảng đã chọn.">
                <select
                  id="shore-dest"
                  value={shoreDestId}
                  onChange={e => setShoreDestId(e.target.value)}
                  disabled={mutating || !canEditShoreLocation || !shorePortId}
                >
                  <option value="">{shorePortId ? 'Chọn điểm đến bờ' : 'Hãy chọn cảng trước'}</option>
                  {destinations.map(d => (
                    <option key={d.id} value={d.id}>{d.name} ({d.code})</option>
                  ))}
                </select>
              </Field>
              <Field htmlFor="shore-cond" label="Điều kiện tổ chức (tùy chọn)">
                <textarea
                  id="shore-cond"
                  rows={3}
                  value={shoreCond}
                  onChange={e => setShoreCond(e.target.value)}
                  disabled={mutating || !canEditShoreLocation}
                />
              </Field>
            </form>
          )}
        </Modal>
      )}

      {/* Offering Modal */}
      {modal === 'offering' && (
        <Modal
          title="Tạo dịch vụ / hoạt động mới"
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-sup-offering-form" tone="primary" autoWidth busy={mutating}>Tạo mới</Button>
            </div>
          }
        >
          <form id="cc-sup-offering-form" className={styles.formStack} onSubmit={handleCreateOffering} noValidate>
            {modalError && <Notice tone="error" title="Không thể tạo">{modalError}</Notice>}
            <div className={styles.formGrid}>
              <Field htmlFor="off-name" label="Tên *"><input id="off-name" type="text" value={offName} onChange={e => setOffName(e.target.value)} disabled={mutating} /></Field>
              <Field htmlFor="off-code" label="Mã *">
                <div className={styles.actionRow}>
                  <input id="off-code" type="text" value={offCode} onChange={e => setOffCode(e.target.value)} disabled={mutating} style={{ flex: 1 }} />
                  <Button type="button" tone="secondary" size="compact" autoWidth disabled={mutating || !offName.trim()} onClick={() => setOffCode(suggestBusinessCode(offName, 'OFF'))}>
                    Gợi ý mã
                  </Button>
                </div>
              </Field>
            </div>
            <div className={styles.formGrid}>
              <Field htmlFor="off-kind" label="Phân loại *">
                <select id="off-kind" value={offKind} onChange={e => { const k = e.target.value as OfferingKind; setOffKind(k); if (k === 'SERVICE') setOffLoc('ONBOARD') }} disabled={mutating}>
                  <option value="SERVICE">Dịch vụ</option>
                  <option value="ACTIVITY">Hoạt động</option>
                </select>
              </Field>
              <Field htmlFor="off-loc" label="Địa điểm *">
                <select id="off-loc" value={offLoc} onChange={e => setOffLoc(e.target.value as OfferingLocationType)} disabled={mutating}>
                  <option value="ONBOARD">Trên tàu</option>
                  {offKind === 'ACTIVITY' && <option value="ONSHORE">Trên bờ</option>}
                </select>
              </Field>
            </div>
            <div className={styles.formGrid}>
              <Field htmlFor="off-cap" label="Sức chứa"><input id="off-cap" type="number" min={1} value={offCap} onChange={e => setOffCap(e.target.value)} disabled={mutating} /></Field>
              <Field htmlFor="off-dur" label="Thời lượng (phút)"><input id="off-dur" type="number" min={1} value={offDuration} onChange={e => setOffDuration(e.target.value)} disabled={mutating} /></Field>
            </div>
            <label className={styles.checkCard}>
              <input type="checkbox" checked={offRes} onChange={e => setOffRes(e.target.checked)} disabled={mutating} />
              <span>Yêu cầu đặt chỗ trước</span>
            </label>
          </form>
        </Modal>
      )}

      {modal === 'product' && (
        <Modal
          title="Thêm sản phẩm / món"
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-sup-prod-form" tone="primary" autoWidth busy={mutating}>Lưu</Button>
            </div>
          }
        >
          <form id="cc-sup-prod-form" className={styles.formStack} onSubmit={handleCreateProduct} noValidate>
            {modalError && <Notice tone="error" title="Không thể lưu">{modalError}</Notice>}
            <Field htmlFor="prod-name" label="Tên sản phẩm / món *"><input id="prod-name" type="text" value={prodName} onChange={e => setProdName(e.target.value)} disabled={mutating} /></Field>
            <Field htmlFor="prod-code" label="Mã sản phẩm / món *">
              <div className={styles.actionRow}>
                <input id="prod-code" type="text" value={prodCode} onChange={e => setProdCode(e.target.value)} disabled={mutating} style={{ flex: 1 }} />
                <Button type="button" tone="secondary" size="compact" autoWidth disabled={mutating || !prodName.trim()} onClick={() => setProdCode(suggestBusinessCode(prodName, 'PRD'))}>
                  Gợi ý mã
                </Button>
              </div>
            </Field>
            <Field htmlFor="prod-unit" label="Đơn vị tính *" hint="Chọn đơn vị phổ biến hoặc tự nhập (không khai báo giá bán lẻ).">
              <input id="prod-unit" list="cc-prod-unit-suggestions" type="text" value={prodUnit} onChange={e => setProdUnit(e.target.value)} disabled={mutating} />
              <datalist id="cc-prod-unit-suggestions">
                {PRODUCT_UNIT_SUGGESTIONS.map(u => <option key={u} value={u} />)}
              </datalist>
            </Field>
          </form>
        </Modal>
      )}

      {modal === 'menu' && (
        <Modal
          title="Tạo thực đơn mới"
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-sup-menu-form" tone="primary" autoWidth busy={mutating}>Tạo thực đơn</Button>
            </div>
          }
        >
          <form id="cc-sup-menu-form" className={styles.formStack} onSubmit={handleCreateMenu} noValidate>
            {modalError && <Notice tone="error" title="Không thể tạo thực đơn">{modalError}</Notice>}
            <Field htmlFor="menu-off" label="Dịch vụ áp dụng *">
              <select id="menu-off" value={menuOffId} onChange={e => setMenuOffId(e.target.value)} disabled={mutating}>
                {offerings.map(o => <option key={o.id} value={o.id}>{o.name} ({o.code})</option>)}
              </select>
            </Field>
            <Field htmlFor="menu-name" label="Tên thực đơn *"><input id="menu-name" type="text" value={menuName} onChange={e => setMenuName(e.target.value)} disabled={mutating} /></Field>
            <div className={styles.formGrid}>
              <Field htmlFor="menu-from" label="Hiệu lực từ *"><input id="menu-from" type="date" value={menuFrom} onChange={e => setMenuFrom(e.target.value)} disabled={mutating} /></Field>
              <Field htmlFor="menu-to" label="Hiệu lực đến *"><input id="menu-to" type="date" value={menuTo} onChange={e => setMenuTo(e.target.value)} disabled={mutating} /></Field>
            </div>
          </form>
        </Modal>
      )}

      {modal === 'menu-items' && editMenuTarget && (
        <Modal
          title={`Chọn món cho thực đơn: ${editMenuTarget.name}`}
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-menu-items-form" tone="primary" autoWidth busy={mutating}>Lưu danh sách món</Button>
            </div>
          }
        >
          <form id="cc-menu-items-form" className={styles.formStack} onSubmit={handleSaveMenuItems} noValidate>
            {modalError && <Notice tone="error" title="Không thể lưu">{modalError}</Notice>}
            <div className={styles.checkGrid}>
              {products.filter(p => p.status === 'ACTIVE').map(p => (
                <label key={p.id} className={styles.checkCard}>
                  <input
                    type="checkbox"
                    checked={selectedProductIds.includes(p.id)}
                    onChange={() => setSelectedProductIds(prev => (prev.includes(p.id) ? prev.filter(x => x !== p.id) : [...prev, p.id]))}
                    disabled={mutating}
                  />
                  <span>{p.name} ({p.unit})</span>
                </label>
              ))}
            </div>
          </form>
        </Modal>
      )}

      {modal === 'rate' && selectedContract && (() => {
        const parsedGross = parseExactVnd(rateVnd)
        const parsedCommPct = Number(rateCommPct)
        const breakdown = parsedGross !== null ? computeCommissionBreakdownVnd(parsedGross, parsedCommPct) : null
        const outOfContractRange =
          (rateFrom && rateFrom < selectedContract.validFrom)
          || (rateTo && rateTo > selectedContract.validTo)
          || (rateFrom && rateTo && rateFrom > rateTo)

        return (
          <Modal
            title={`Đề xuất đơn giá thỏa thuận — ${selectedContract.code}`}
            onClose={closeModal}
            busy={mutating}
            footer={
              <div className={styles.modalFooter}>
                <Button type="button" tone="secondary" autoWidth disabled={mutating} onClick={closeModal}>Hủy</Button>
                <Button type="submit" form="cc-sup-rate-form" tone="primary" autoWidth busy={mutating}>Gửi đề xuất</Button>
              </div>
            }
          >
            <form id="cc-sup-rate-form" className={styles.formStack} onSubmit={handleProposeRate} noValidate>
              {modalError && <Notice tone="error" title="Không thể gửi đề xuất">{modalError}</Notice>}
              <Notice tone="info" title={`Hiệu lực hợp đồng: ${formatVnDateOnly(selectedContract.validFrom)} → ${formatVnDateOnly(selectedContract.validTo)}`}>
                Đơn giá đề xuất nên nằm trong kỳ hiệu lực hợp đồng. Theo quy tắc thương mại, hoa hồng đã bao gồm trong đơn giá thỏa thuận.
              </Notice>
              <Field htmlFor="rate-off" label="Dịch vụ / hoạt động *">
                <select id="rate-off" value={rateOffId} onChange={e => setRateOffId(e.target.value)} disabled={mutating}>
                  {offerings.map(o => <option key={o.id} value={o.id}>{o.name} ({o.code})</option>)}
                </select>
              </Field>
              <div className={styles.formGrid}>
                <Field
                  htmlFor="rate-vnd"
                  label="Đơn giá thỏa thuận (VNĐ) *"
                  hint={parsedGross !== null ? `Hiển thị: ${formatVnd(parsedGross)}` : 'Nhập số nguyên VNĐ không âm.'}
                >
                  <input id="rate-vnd" type="text" value={rateVnd} onChange={e => setRateVnd(e.target.value)} disabled={mutating} />
                </Field>
                <Field htmlFor="rate-comm" label="Tỷ lệ hoa hồng (%) *"><input id="rate-comm" type="number" min={0} max={100} step="0.01" value={rateCommPct} onChange={e => setRateCommPct(e.target.value)} disabled={mutating} /></Field>
              </div>
              {breakdown && (
                <div className={styles.readinessCard} style={{ padding: 12, borderRadius: 8, border: '1px solid var(--oc-border, #d8dfe6)' }}>
                  <strong>Phân bổ giá tham chiếu (hoa hồng đã nằm trong đơn giá)</strong>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, marginTop: 8 }}>
                    <div>
                      <div className={styles.metaText}>Đơn giá thỏa thuận</div>
                      <strong>{formatVnd(breakdown.grossPriceVnd)}</strong>
                    </div>
                    <div>
                      <div className={styles.metaText}>Hoa hồng công ty ({rateCommPct || '0'}%)</div>
                      <strong>{formatVnd(breakdown.companyCommissionVnd)}</strong>
                    </div>
                    <div>
                      <div className={styles.metaText}>Phải trả nhà cung cấp</div>
                      <strong>{formatVnd(breakdown.supplierPayableVnd)}</strong>
                    </div>
                  </div>
                </div>
              )}
              <div className={styles.formGrid}>
                <Field htmlFor="rate-from" label="Hiệu lực từ *"><input id="rate-from" type="date" value={rateFrom} onChange={e => setRateFrom(e.target.value)} disabled={mutating} /></Field>
                <Field htmlFor="rate-to" label="Hiệu lực đến *"><input id="rate-to" type="date" value={rateTo} onChange={e => setRateTo(e.target.value)} disabled={mutating} /></Field>
              </div>
              {outOfContractRange && (
                <Notice tone="warning" title="Khoảng hiệu lực vượt ngoài kỳ hợp đồng">
                  Kỳ hiệu lực đơn giá ({formatVnDateOnly(rateFrom)} → {formatVnDateOnly(rateTo)}) cần nằm trong khoảng hợp đồng ({formatVnDateOnly(selectedContract.validFrom)} → {formatVnDateOnly(selectedContract.validTo)}).
                </Notice>
              )}
            </form>
          </Modal>
        )
      })()}

      {modal === 'team' && (
        <Modal
          title="Đề xuất gói đội thuê ngoài"
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-sup-team-form" tone="primary" autoWidth busy={mutating}>Gửi đề xuất</Button>
            </div>
          }
        >
          <form id="cc-sup-team-form" className={styles.formStack} onSubmit={handleProposeTeam} noValidate>
            {modalError && <Notice tone="error" title="Không thể gửi đề xuất">{modalError}</Notice>}
            <Field htmlFor="s-team-contract" label="Hợp đồng áp dụng *">
              <select id="s-team-contract" value={teamContractId} onChange={e => setTeamContractId(e.target.value)} disabled={mutating}>
                {contracts.map(c => <option key={c.id} value={c.id}>{c.code}</option>)}
              </select>
            </Field>
            <div className={styles.formGrid}>
              <Field htmlFor="s-team-code" label="Mã gói đội *"><input id="s-team-code" type="text" value={teamCode} onChange={e => setTeamCode(e.target.value)} disabled={mutating} /></Field>
              <Field htmlFor="s-team-type" label="Loại đội *">
                <select id="s-team-type" value={teamType} onChange={e => setTeamType(e.target.value as CrewTeamType)} disabled={mutating}>
                  <option value="SHIP_CREW">{TEAM_TYPE_LABELS.SHIP_CREW}</option>
                  <option value="HOUSEKEEPING_CREW">{TEAM_TYPE_LABELS.HOUSEKEEPING_CREW}</option>
                </select>
              </Field>
            </div>
            <Field htmlFor="s-team-name" label="Tên gói đội *"><input id="s-team-name" type="text" value={teamName} onChange={e => setTeamName(e.target.value)} disabled={mutating} /></Field>
            <div className={styles.formGrid}>
              <Field htmlFor="s-team-hc" label="Số người tham chiếu *"><input id="s-team-hc" type="number" min={1} value={teamHeadcount} onChange={e => setTeamHeadcount(e.target.value)} disabled={mutating} /></Field>
              <Field htmlFor="s-team-vnd" label="Đơn giá / ngày (VNĐ) *"><input id="s-team-vnd" type="text" value={teamRateVnd} onChange={e => setTeamRateVnd(e.target.value)} disabled={mutating} /></Field>
            </div>
          </form>
        </Modal>
      )}

      {modal === 'shore-terms' && shoreOffTarget && (
        <Modal
          title={`Điều kiện hoạt động bờ — ${shoreOffTarget.name}`}
          onClose={closeModal}
          busy={mutating}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={mutating} onClick={closeModal}>Hủy</Button>
              <Button type="submit" form="cc-shore-terms-form" tone="primary" autoWidth busy={mutating}>Lưu điều kiện</Button>
            </div>
          }
        >
          <form id="cc-shore-terms-form" className={styles.formStack} onSubmit={handleSaveShoreTerms} noValidate>
            {modalError && <Notice tone="error" title="Không thể lưu điều kiện">{modalError}</Notice>}
            <Notice tone="info" title="Bảo toàn dữ liệu điều kiện hiện có">
              Cập nhật thời lượng hoặc nguồn xác nhận sẽ giữ nguyên các trường hiệu lực, sức chứa xác nhận, khung giờ sẵn sàng và trạng thái xác nhận theo chuyến đã khai báo trước đó.
            </Notice>
            {existingShoreTerms && (
              <div style={{ padding: 10, borderRadius: 6, border: '1px solid var(--oc-border, #d8dfe6)', fontSize: '0.8125rem', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 6 }}>
                <div><strong>Sức chứa xác nhận:</strong> {existingShoreTerms.confirmedCapacity != null ? `${existingShoreTerms.confirmedCapacity} khách` : 'Chưa khai báo'}</div>
                <div><strong>Kỳ hiệu lực:</strong> {existingShoreTerms.effectiveFrom || existingShoreTerms.effectiveTo ? `${formatVnDateOnly(existingShoreTerms.effectiveFrom)} → ${formatVnDateOnly(existingShoreTerms.effectiveTo)}` : 'Chưa khai báo'}</div>
                <div><strong>Khung giờ sẵn sàng:</strong> {existingShoreTerms.availabilityWindows.length > 0 ? existingShoreTerms.availabilityWindows.map(w => `${w.start}–${w.end}`).join(', ') : 'Chưa khai báo'}</div>
                <div><strong>Xác nhận theo chuyến:</strong> {existingShoreTerms.tripSpecificConfirmed ? 'Yêu cầu xác nhận riêng' : 'Không bắt buộc'}</div>
              </div>
            )}
            <Field htmlFor="shore-basis" label="Cách tính thời lượng *">
              <select id="shore-basis" value={durationBasis} onChange={e => setDurationBasis(e.target.value as 'TOTAL_INCLUSIVE' | 'COMPONENT_BASED')} disabled={mutating}>
                <option value="TOTAL_INCLUSIVE">Tổng thời lượng trọn gói</option>
                <option value="COMPONENT_BASED">Tách thành phần (di chuyển đi + hoạt động + về + dự phòng)</option>
              </select>
            </Field>
            {durationBasis === 'TOTAL_INCLUSIVE' ? (
              <DurationInput
                label="Tổng thời lượng trọn gói *"
                valueMinutes={Number(totalDur) || 0}
                onChangeMinutes={mins => setTotalDur(String(mins))}
                disabled={mutating}
                hint="Nhập theo giờ và phút (hệ thống tự quy đổi sang phút tiêu chuẩn)."
              />
            ) : (
              <>
                <div className={styles.formGrid}>
                  <Field htmlFor="shore-out" label="Di chuyển đi (phút)"><input id="shore-out" type="number" min={0} value={outMin} onChange={e => setOutMin(e.target.value)} disabled={mutating} /></Field>
                  <Field htmlFor="shore-act" label="Hoạt động chính (phút) *"><input id="shore-act" type="number" min={1} value={actMin} onChange={e => setActMin(e.target.value)} disabled={mutating} /></Field>
                  <Field htmlFor="shore-ret" label="Di chuyển về (phút)"><input id="shore-ret" type="number" min={0} value={retMin} onChange={e => setRetMin(e.target.value)} disabled={mutating} /></Field>
                  <Field htmlFor="shore-buf" label="Dự phòng (phút)"><input id="shore-buf" type="number" min={0} value={bufMin} onChange={e => setBufMin(e.target.value)} disabled={mutating} /></Field>
                </div>
                <p className={styles.metaText} style={{ margin: 0 }}>
                  Tổng thời lượng tham chiếu:{' '}
                  <strong>
                    {formatDurationHmVi(
                      (Number(outMin) || 0) + (Number(actMin) || 0) + (Number(retMin) || 0) + (Number(bufMin) || 0),
                    )}
                  </strong>
                  {' '}({(Number(outMin) || 0) + (Number(actMin) || 0) + (Number(retMin) || 0) + (Number(bufMin) || 0)} phút).
                </p>
              </>
            )}
            <Field htmlFor="shore-ref" label="Nguồn xác nhận tham chiếu"><input id="shore-ref" type="text" value={shoreSourceRef} onChange={e => setShoreSourceRef(e.target.value)} disabled={mutating} /></Field>
          </form>
        </Modal>
      )}
    </div>
  )
}

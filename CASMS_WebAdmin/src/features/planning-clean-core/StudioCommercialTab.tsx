import { useState, type FormEvent } from 'react'
import {
  Badge,
  Button,
  DataTable,
  Empty,
  EntityIdentity,
  Field,
  Modal,
  Notice,
  Panel,
} from '@/shared/ui'
import { CleanCoreApiError } from '@/shared/api/clean-core-errors'
import {
  COST_GROUP_LABELS,
  COST_TYPE_LABELS,
  createCruiseCost,
  createCruisePackage,
  deleteCruiseCabinPrice,
  deleteCruiseCost,
  deleteCruisePackage,
  evaluateCruiseEconomics,
  formatBreakEvenStatusLabel,
  formatVndAmount,
  patchCruiseCost,
  patchCruisePackage,
  putCruiseCabinPrices,
  type CostGroup,
  type CostType,
  type CruiseCostView,
  type CruiseDetail,
  type CruiseEconomicsReport,
  type CruiseOfferingView,
  type ServicePackageView,
} from './planning-api'
import styles from './PlanningWorkspace.module.css'

export function StudioCommercialTab({
  mode,
  cruise,
  offerings,
  packages,
  costs,
  canEditPackages,
  canEditPricingAndCosts,
  onMutated,
}: {
  mode: 'packages' | 'pricing-economics'
  cruise: CruiseDetail
  offerings: readonly CruiseOfferingView[]
  packages: readonly ServicePackageView[]
  costs: readonly CruiseCostView[]
  canEditPackages: boolean
  canEditPricingAndCosts: boolean
  onMutated: (feedback: string) => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Package modal
  const [pkgModal, setPkgModal] = useState<'create' | ServicePackageView | null>(null)
  const [pkgCode, setPkgCode] = useState('')
  const [pkgName, setPkgName] = useState('')
  const [pkgOfferingIds, setPkgOfferingIds] = useState<readonly string[]>([])

  // Cabin prices state
  const [cabinPriceInputs, setCabinPriceInputs] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {}
    for (const ct of cruise.cabinTypes) {
      init[ct.cabinTypeId] = ct.roomPriceVnd !== null ? String(ct.roomPriceVnd) : ''
    }
    return init
  })

  // Cost modal (MANUAL only)
  const [costModal, setCostModal] = useState<'create' | CruiseCostView | null>(null)
  const [costGroup, setCostGroup] = useState<CostGroup>('OPERATION')
  const [costType, setCostType] = useState<CostType>('FUEL')
  const [costDesc, setCostDesc] = useState('')
  const [costEst, setCostEst] = useState('')

  // Economics simulation state (BE canonical calculation, never local formula)
  const [targetProfitVnd, setTargetProfitVnd] = useState('0')
  const [scenarioRooms, setScenarioRooms] = useState<Record<string, string>>({})
  const [scenarioPax, setScenarioPax] = useState<Record<string, string>>({})
  const [econReport, setEconReport] = useState<CruiseEconomicsReport | null>(null)
  const [econStale, setEconStale] = useState(false)

  const commercialOfferings = offerings.filter(o => o.sourceKind === 'COMMERCIAL')
  const offeringById = new Map(offerings.map(o => [o.id, o]))

  function togglePkgOffering(id: string) {
    setPkgOfferingIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]))
  }

  async function handleSavePackage(e: FormEvent) {
    e.preventDefault()
    if (busy || !pkgModal) return
    if (!pkgName.trim() || pkgOfferingIds.length === 0) {
      setError('Vui lòng nhập tên gói và chọn tối thiểu 1 dịch vụ/hoạt động thương mại.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      if (pkgModal === 'create') {
        if (!pkgCode.trim()) {
          setError('Vui lòng nhập mã gói dịch vụ.')
          setBusy(false)
          return
        }
        await createCruisePackage({
          cruiseId: cruise.id,
          code: pkgCode,
          name: pkgName,
          cruiseOfferingIds: pkgOfferingIds,
          revision: cruise.revision,
        })
        setPkgModal(null)
        setEconStale(true)
        await onMutated('Đã tạo gói dịch vụ mới. Giá gói, hoa hồng và phần trả đối tác được tính tự động từ đơn giá đã duyệt.')
      } else {
        await patchCruisePackage({
          cruiseId: cruise.id,
          packageId: pkgModal.id,
          name: pkgName,
          cruiseOfferingIds: pkgOfferingIds,
          packageRevision: pkgModal.revision,
          cruiseRevision: cruise.revision,
        })
        setPkgModal(null)
        setEconStale(true)
        await onMutated(`Đã cập nhật gói dịch vụ ${pkgModal.code}.`)
      }
    } catch (err) {
      setError(err instanceof CleanCoreApiError ? err.message : 'Không thể lưu gói dịch vụ.')
    } finally {
      setBusy(false)
    }
  }

  async function handleDeletePackage(pkg: ServicePackageView) {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await deleteCruisePackage({ cruiseId: cruise.id, packageId: pkg.id, cruiseRevision: cruise.revision })
      setEconStale(true)
      await onMutated(`Đã xóa gói dịch vụ ${pkg.code}.`)
    } catch (err) {
      setError(err instanceof CleanCoreApiError ? err.message : 'Không thể xóa gói dịch vụ.')
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveCabinPrices(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const payload: { cabinTypeId: string; roomPriceVnd: number }[] = []
    for (const ct of cruise.cabinTypes) {
      const raw = (cabinPriceInputs[ct.cabinTypeId] ?? '').replace(/[^\d]/g, '')
      if (!raw) {
        setError(`Vui lòng nhập giá phòng nguyên VND cho hạng phòng ${ct.cabinTypeName}.`)
        return
      }
      const val = Number(raw)
      if (!Number.isSafeInteger(val) || val <= 0) {
        setError(`Giá phòng của hạng ${ct.cabinTypeName} không hợp lệ.`)
        return
      }
      payload.push({ cabinTypeId: ct.cabinTypeId, roomPriceVnd: val })
    }
    setBusy(true)
    setError(null)
    try {
      await putCruiseCabinPrices({ cruiseId: cruise.id, prices: payload, revision: cruise.revision })
      setEconStale(true)
      await onMutated('Đã lưu bảng giá phòng theo hạng phòng (VND / phòng / chuyến).')
    } catch (err) {
      setError(err instanceof CleanCoreApiError ? err.message : 'Không thể lưu giá phòng.')
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteCabinPrice(cabinTypeId: string, cabinTypeName: string) {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await deleteCruiseCabinPrice({ cruiseId: cruise.id, cabinTypeId, revision: cruise.revision })
      setCabinPriceInputs(prev => ({ ...prev, [cabinTypeId]: '' }))
      setEconStale(true)
      await onMutated(`Đã gỡ giá phòng hạng "${cabinTypeName}". Dự toán và trạng thái rà soát cần được cập nhật lại.`)
    } catch (err) {
      setError(err instanceof CleanCoreApiError ? err.message : 'Không thể gỡ giá phòng.')
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveCost(e: FormEvent) {
    e.preventDefault()
    if (busy || !costModal) return
    const val = Number(costEst.replace(/[^\d]/g, ''))
    if (!costDesc.trim() || !Number.isSafeInteger(val) || val < 0) {
      setError('Vui lòng nhập mô tả và số tiền dự toán VND hợp lệ.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      if (costModal === 'create') {
        await createCruiseCost({
          cruiseId: cruise.id,
          costGroup,
          costType,
          description: costDesc,
          estimatedVnd: val,
          revision: cruise.revision,
        })
        setCostModal(null)
        setEconStale(true)
        await onMutated('Đã thêm khoản mục chi phí dự toán.')
      } else {
        await patchCruiseCost({
          cruiseId: cruise.id,
          costId: costModal.id,
          description: costDesc,
          estimatedVnd: val,
          revision: cruise.revision,
        })
        setCostModal(null)
        setEconStale(true)
        await onMutated('Đã cập nhật khoản mục chi phí dự toán.')
      }
    } catch (err) {
      setError(err instanceof CleanCoreApiError ? err.message : 'Không thể lưu khoản chi phí.')
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteCost(cost: CruiseCostView) {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await deleteCruiseCost({ cruiseId: cruise.id, costId: cost.id, revision: cruise.revision })
      setEconStale(true)
      await onMutated('Đã xóa khoản chi phí thủ công.')
    } catch (err) {
      setError(err instanceof CleanCoreApiError ? err.message : 'Không thể xóa khoản chi phí.')
    } finally {
      setBusy(false)
    }
  }

  async function handleEvaluateEconomics(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const target = Number(targetProfitVnd.replace(/[^\d-]/g, '')) || 0
    const roomsMap: Record<string, number> = {}
    for (const [k, v] of Object.entries(scenarioRooms)) {
      const n = Number(v)
      if (Number.isInteger(n) && n > 0) roomsMap[k] = n
    }
    const paxMap: Record<string, number> = {}
    for (const [k, v] of Object.entries(scenarioPax)) {
      const n = Number(v)
      if (Number.isInteger(n) && n > 0) paxMap[k] = n
    }
    setBusy(true)
    setError(null)
    try {
      const report = await evaluateCruiseEconomics({
        cruiseId: cruise.id,
        targetProfitVnd: target,
        scenarioRoomsByCabinType: roomsMap,
        scenarioPassengersByPackage: paxMap,
      })
      setEconReport(report)
      setEconStale(false)
    } catch (err) {
      setError(err instanceof CleanCoreApiError ? err.message : 'Không thể tính toán dự toán hiệu quả chuyến.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={styles.stack}>
      {error && <Notice tone="error" title="Thao tác chưa hoàn tất">{error}</Notice>}

      {/* PL-11: Service Packages & Benefit Comparison Matrix (Packages workspace only) */}
      {mode === 'packages' && (
      <Panel
        title={`Gói nghỉ dưỡng hành khách (${packages.length})`}
        actions={
          canEditPackages ? (
            <Button
              type="button"
              tone="primary"
              size="compact"
              autoWidth
              disabled={commercialOfferings.length === 0}
              onClick={() => {
                setPkgCode('')
                setPkgName('')
                setPkgOfferingIds([])
                setPkgModal('create')
              }}
            >
              Tạo gói dịch vụ
            </Button>
          ) : undefined
        }
      >
        <div className={styles.stack}>
          <p className={styles.metaText} style={{ margin: 0 }}>
            Đơn giá gói (VND/khách/chuyến), hoa hồng doanh nghiệp và phần thanh toán đối tác được hệ thống tổng hợp tự động từ đơn giá đã phê duyệt (hoa hồng nằm trong giá bán gói). Hoạt động chung của tàu không cộng vào giá gói.
          </p>
          {packages.length === 0 ? (
            <Empty title="Chưa cấu hình gói dịch vụ nào cho chuyến" />
          ) : (
            <DataTable
              label="Danh sách gói dịch vụ"
              headers={['Gói dịch vụ', 'Thành phần bao gồm', 'Giá gói / khách', 'Hoa hồng', 'Trả đối tác', 'Trạng thái', '']}
              numericColumns={[2, 3, 4]}
            >
              {packages.map(pkg => (
                <tr key={pkg.id}>
                  <td className={styles.nowrap}><EntityIdentity name={pkg.name} code={pkg.code} /></td>
                  <td>
                    {pkg.cruiseOfferingIds.map(id => offeringById.get(id)?.offeringName ?? 'Dịch vụ thương mại').join(', ')}
                  </td>
                  <td className={styles.numericCell}><strong>{formatVndAmount(pkg.unitPriceVnd)}</strong></td>
                  <td className={styles.numericCell}>{formatVndAmount(pkg.commissionUnitVnd)}</td>
                  <td className={styles.numericCell}>{formatVndAmount(pkg.supplierPayableUnitVnd)}</td>
                  <td className={styles.nowrap}>
                    <Badge label={pkg.frozen ? 'Đã khóa theo bản duyệt' : pkg.status === 'ACTIVE' ? 'Đang áp dụng' : pkg.status} tone={pkg.frozen ? 'neutral' : 'success'} />
                  </td>
                  <td>
                    {canEditPackages && !pkg.frozen && (
                      <div className={styles.actionRow}>
                        <Button
                          type="button"
                          tone="secondary"
                          size="compact"
                          autoWidth
                          onClick={() => {
                            setPkgCode(pkg.code)
                            setPkgName(pkg.name)
                            setPkgOfferingIds([...pkg.cruiseOfferingIds])
                            setPkgModal(pkg)
                          }}
                        >
                          Sửa
                        </Button>
                        <Button type="button" tone="text" size="compact" autoWidth disabled={busy} onClick={() => void handleDeletePackage(pkg)}>
                          Xóa
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </DataTable>
          )}

          {/* Benefit comparison matrix across packages (no hardcoded 2-package limit) */}
          {packages.length > 0 && commercialOfferings.length > 0 && (
            <div className={styles.stack} style={{ gap: 8 }}>
              <strong style={{ fontSize: '0.875rem' }}>So sánh quyền lợi giữa các gói nghỉ dưỡng</strong>
              <DataTable
                label="Ma trận quyền lợi các gói nghỉ dưỡng"
                headers={['Dịch vụ / Hoạt động thương mại', ...packages.map(p => `${p.name} (${p.code})`)]}
              >
                {commercialOfferings.map(off => (
                  <tr key={off.id}>
                    <td className={styles.nowrap}><strong>{off.offeringName}</strong></td>
                    {packages.map(pkg => (
                      <td key={pkg.id} className={styles.nowrap}>
                        {pkg.cruiseOfferingIds.includes(off.id) ? (
                          <Badge label="Bao gồm" tone="success" />
                        ) : (
                          <span className={styles.metaText}>Không bao gồm</span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </DataTable>
            </div>
          )}
        </div>
      </Panel>
      )}

      {/* PL-12: Cabin Pricing (Pricing & Economics workspace only) */}
      {mode === 'pricing-economics' && (
      <Panel title="Giá phòng theo hạng phòng (VND / phòng / chuyến)">
        {cruise.cabinTypes.length === 0 ? (
          <Empty title="Chưa có dữ liệu hạng phòng khả dụng cho tàu này" />
        ) : (
          <form className={styles.stack} onSubmit={handleSaveCabinPrices} noValidate>
            <DataTable
              label="Bảng giá phòng theo hạng phòng"
              headers={['Hạng phòng', 'Số khách / phòng', 'Số phòng mở bán', 'Giá phòng / chuyến (VND)', 'Trạng thái', '']}
              numericColumns={[2, 3]}
            >
              {cruise.cabinTypes.map(ct => (
                <tr key={ct.cabinTypeId}>
                  <td className={styles.nowrap}><EntityIdentity name={ct.cabinTypeName} code={ct.cabinTypeCode} /></td>
                  <td className={styles.nowrap}>{ct.minOccupancy}–{ct.maxOccupancy} khách</td>
                  <td className={styles.numericCell}>{ct.totalInventory} phòng</td>
                  <td className={styles.numericCell}>
                    {canEditPricingAndCosts && !ct.frozen ? (
                      <input
                        type="text"
                        aria-label={`Giá phòng ${ct.cabinTypeName}`}
                        value={cabinPriceInputs[ct.cabinTypeId] ?? ''}
                        onChange={e => {
                          setCabinPriceInputs(prev => ({ ...prev, [ct.cabinTypeId]: e.target.value }))
                          setEconStale(true)
                        }}
                        style={{ width: 150, textAlign: 'right' }}
                      />
                    ) : (
                      <strong>{formatVndAmount(ct.roomPriceVnd)}</strong>
                    )}
                  </td>
                  <td className={styles.nowrap}>
                    <Badge label={ct.priceConfigured ? 'Đã cấu hình' : 'Chưa đặt giá'} tone={ct.priceConfigured ? 'success' : 'warning'} />
                  </td>
                  <td className={styles.nowrap}>
                    {canEditPricingAndCosts && !ct.frozen && ct.priceConfigured && (
                      <Button
                        type="button"
                        tone="text"
                        size="compact"
                        autoWidth
                        disabled={busy}
                        onClick={() => void handleDeleteCabinPrice(ct.cabinTypeId, ct.cabinTypeName)}
                      >
                        Gỡ giá
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </DataTable>
            {canEditPricingAndCosts && (
              <div className={styles.actionRow}>
                <Button type="submit" tone="primary" size="compact" autoWidth busy={busy}>Lưu bảng giá phòng</Button>
              </div>
            )}
          </form>
        )}
      </Panel>
      )}

      {/* PL-12: Costs (Derived read-only vs MANUAL editable) */}
      {mode === 'pricing-economics' && (
      <Panel
        title={`Dự toán chi phí chuyến (${costs.length} khoản mục)`}
        actions={
          canEditPricingAndCosts ? (
            <Button
              type="button"
              tone="primary"
              size="compact"
              autoWidth
              onClick={() => {
                setCostGroup('OPERATION')
                setCostType('FUEL')
                setCostDesc('')
                setCostEst('')
                setCostModal('create')
              }}
            >
              Thêm chi phí thủ công
            </Button>
          ) : undefined
        }
      >
        {costs.length === 0 ? (
          <Empty title="Chưa có khoản mục chi phí nào" />
        ) : (
          <DataTable
            label="Bảng dự toán chi phí chuyến"
            headers={['Nhóm chi phí', 'Loại chi phí', 'Mô tả', 'Nguồn tạo', 'Dự toán (VND)', 'Thực tế (VND)', '']}
            numericColumns={[4, 5]}
          >
            {costs.map(c => {
              const isManual = c.derivedSource === 'MANUAL'
              return (
                <tr key={c.id}>
                  <td className={styles.nowrap}>{COST_GROUP_LABELS[c.costGroup]}</td>
                  <td className={styles.nowrap}>{COST_TYPE_LABELS[c.costType]}</td>
                  <td>{c.description}</td>
                  <td className={styles.nowrap}>
                    <Badge label={isManual ? 'Nhập thủ công' : 'Tự động từ kế hoạch'} tone={isManual ? 'neutral' : 'success'} />
                  </td>
                  <td className={styles.numericCell}><strong>{formatVndAmount(c.estimatedVnd)}</strong></td>
                  <td className={styles.numericCell}>{c.actualVnd !== null ? formatVndAmount(c.actualVnd) : 'Chưa quyết toán'}</td>
                  <td>
                    {canEditPricingAndCosts && isManual && (
                      <div className={styles.actionRow}>
                        <Button
                          type="button"
                          tone="secondary"
                          size="compact"
                          autoWidth
                          onClick={() => {
                            setCostGroup(c.costGroup)
                            setCostType(c.costType)
                            setCostDesc(c.description)
                            setCostEst(String(c.estimatedVnd))
                            setCostModal(c)
                          }}
                        >
                          Sửa
                        </Button>
                        <Button type="button" tone="text" size="compact" autoWidth disabled={busy} onClick={() => void handleDeleteCost(c)}>
                          Xóa
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              )
            })}
          </DataTable>
        )}
      </Panel>
      )}

      {/* TASK 04: Responsive Economics Workspace — Side-by-side Assumptions + KPIs, Full-width Scenario Comparison below */}
      {mode === 'pricing-economics' && (() => {
        const hasCustomAssumptions =
          Object.values(scenarioRooms).some(v => v.trim() !== '')
          || Object.values(scenarioPax).some(v => v.trim() !== '')
          || (targetProfitVnd.trim() !== '' && targetProfitVnd.trim() !== '0')
        return (
      <Panel title="Dự toán hiệu quả tài chính & điểm hòa vốn">
        <div className={styles.stack}>
        <div className={styles.itinerarySplit}>
          {/* Left: Scenario Assumptions */}
          <div className={styles.schematicBox}>
            <div className={styles.cardHeaderRow}>
              <strong>Giả định kịch bản kinh doanh</strong>
              {econStale && <Badge label="Chưa cập nhật" tone="warning" />}
            </div>
            <p className={styles.metaText} style={{ margin: '0 0 8px' }}>
              Để trống số phòng hoặc số khách chọn gói để hệ thống tự tính theo <strong>kịch bản mặc định</strong> (toàn bộ phòng khả dụng & cơ cấu gói hiện tại).
            </p>
            <form className={styles.formStack} onSubmit={handleEvaluateEconomics} noValidate>
              <Field htmlFor="econ-profit" label="Lợi nhuận mục tiêu (VND)">
                <input
                  id="econ-profit"
                  type="text"
                  value={targetProfitVnd}
                  onChange={e => { setTargetProfitVnd(e.target.value); setEconStale(true) }}
                />
              </Field>
              {cruise.cabinTypes.map(ct => (
                <Field key={ct.cabinTypeId} htmlFor={`sc-room-${ct.cabinTypeId}`} label={`Số phòng ${ct.cabinTypeName} (tối đa ${ct.totalInventory})`}>
                  <input
                    id={`sc-room-${ct.cabinTypeId}`}
                    type="number"
                    min={0}
                    max={ct.totalInventory}
                    placeholder={`Mặc định: ${ct.totalInventory} phòng`}
                    value={scenarioRooms[ct.cabinTypeId] ?? ''}
                    onChange={e => { setScenarioRooms(prev => ({ ...prev, [ct.cabinTypeId]: e.target.value })); setEconStale(true) }}
                  />
                </Field>
              ))}
              {(() => {
                const enteredRooms = cruise.cabinTypes.reduce((sum, ct) => {
                  const raw = scenarioRooms[ct.cabinTypeId]?.trim()
                  const n = raw ? Number(raw) : ct.totalInventory
                  return sum + (Number.isFinite(n) && n > 0 ? n : 0)
                }, 0)
                const enteredPkgPax = packages.reduce((sum, p) => {
                  const raw = scenarioPax[p.id]?.trim()
                  const n = raw ? Number(raw) : 0
                  return sum + (Number.isFinite(n) && n > 0 ? n : 0)
                }, 0)
                return (
                  <p className={styles.metaText} style={{ margin: 0 }}>
                    Quy mô giả định: <strong>{enteredRooms}</strong> phòng
                    {enteredPkgPax > 0 ? ` · ${enteredPkgPax} lượt khách chọn gói` : ''}
                    {' '}(số khách và doanh thu chính thức sẽ do hệ thống tính).
                  </p>
                )
              })()}
              {packages.map(pkg => (
                <Field key={pkg.id} htmlFor={`sc-pkg-${pkg.id}`} label={`Số khách chọn ${pkg.name}`}>
                  <input
                    id={`sc-pkg-${pkg.id}`}
                    type="number"
                    min={0}
                    placeholder="Mặc định theo cơ cấu chuyến"
                    value={scenarioPax[pkg.id] ?? ''}
                    onChange={e => { setScenarioPax(prev => ({ ...prev, [pkg.id]: e.target.value })); setEconStale(true) }}
                  />
                </Field>
              ))}
              <div className={styles.actionRow}>
                <Button type="submit" tone="primary" autoWidth busy={busy}>
                  {busy ? 'Đang tính dự toán…' : 'Tính dự toán hiệu quả'}
                </Button>
              </div>
            </form>
          </div>

          {/* Right: Canonical Economics KPIs & Cashflow Details */}
          <div className={styles.stack}>
            {!econReport ? (
              <Panel>
                <Empty title="Chưa có kết quả dự toán">
                  <p style={{ margin: '8px 0 0' }}>Giữ mặc định hoặc nhập giả định kịch bản bên trái rồi bấm "Tính dự toán hiệu quả" để xem lợi nhuận, dòng tiền và điểm hòa vốn từ hệ thống.</p>
                </Empty>
              </Panel>
            ) : (
            <div className={styles.stack}>
              <div className={styles.cardHeaderRow}>
                <span className={styles.metaText}>
                  <strong>Kịch bản đang hiển thị:</strong>{' '}
                  {hasCustomAssumptions
                    ? 'Kịch bản tùy chỉnh theo giả định bên trái'
                    : 'Kịch bản mặc định (100% công suất tàu & bảng giá hiện hành)'}
                </span>
                {econStale && <Badge label="Kết quả đã cũ — cần tính lại" tone="warning" />}
              </div>
              {econStale && (
                <Notice tone="warning" title="Giả định hoặc bảng giá vừa thay đổi">
                  Kết quả dưới đây là của lần tính trước. Hãy bấm "Tính dự toán hiệu quả" để cập nhật.
                </Notice>
              )}
              <div className={styles.kpiGrid}>
                <div className={styles.kpiCard}>
                  <span className={styles.kpiLabel}>Lợi nhuận dự kiến</span>
                  <span className={styles.kpiValue}>
                    {econReport.statedScenario ? formatVndAmount(econReport.statedScenario.projectedProfitVnd) : '—'}
                  </span>
                  <span className={styles.metaText}>
                    {econReport.statedScenario ? `${econReport.statedScenario.label} · ${econReport.statedScenario.passengers} khách` : '—'}
                  </span>
                </div>
                <div className={styles.kpiCard}>
                  <span className={styles.kpiLabel}>Doanh thu công ty</span>
                  <span className={styles.kpiValue}>
                    {econReport.statedScenario ? formatVndAmount(econReport.statedScenario.projectedCompanyRevenueVnd) : '—'}
                  </span>
                  <span className={styles.metaText}>Phòng + hoa hồng gói</span>
                </div>
                <div className={styles.kpiCard}>
                  <span className={styles.kpiLabel}>Tổng chi phí dự toán</span>
                  <span className={styles.kpiValue}>{formatVndAmount(econReport.totalCostVnd)}</span>
                  <span className={styles.metaText}>Trần khách: {econReport.effectiveMaxPassengers}</span>
                </div>
                <div className={styles.kpiCard}>
                  <span className={styles.kpiLabel}>Hòa vốn cơ cấu hiện tại</span>
                  <span className={styles.kpiValue}>
                    {econReport.statedMixBreakEven?.minimumPassengers != null ? `${econReport.statedMixBreakEven.minimumPassengers} khách` : '—'}
                  </span>
                  <span className={styles.metaText}>
                    {formatBreakEvenStatusLabel(econReport.statedMixBreakEven?.feasibilityStatus)}
                  </span>
                </div>
              </div>

              {econReport.blockers.length > 0 && (
                <Notice tone="warning" title="Lưu ý dữ liệu đầu vào dự toán">
                  {econReport.blockers.join('; ')}
                </Notice>
              )}

              {/* Explanatory cashflow & theoretical break-even details (no duplicated KPIs) */}
              {econReport.statedScenario && (() => {
                const sc = econReport.statedScenario
                const grossTotal = sc.projectedRoomRevenueVnd + sc.projectedGrossPackageVnd
                const maxVal = Math.max(grossTotal, sc.projectedCompanyRevenueVnd, sc.projectedSupplierPayableVnd, sc.totalCostVnd, 1)
                const pct = (v: number) => `${Math.max(2, Math.min(100, Math.round((Math.max(0, v) / maxVal) * 100)))}%`
                return (
                  <details className={styles.readinessCard}>
                    <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: '0.875rem' }}>
                      Chi tiết dòng tiền & hòa vốn tối ưu lý thuyết
                    </summary>
                    <div className={styles.stack} style={{ marginTop: 10 }}>
                      <div className={styles.barChartList}>
                        <div className={styles.barRow}>
                          <div className={styles.barRowHeader}><span>Tổng thu gộp (Phòng + Gói)</span><strong>{formatVndAmount(grossTotal)}</strong></div>
                          <div className={styles.barTrack}><div className={styles.barFill} style={{ width: pct(grossTotal) }} /></div>
                        </div>
                        <div className={styles.barRow}>
                          <div className={styles.barRowHeader}><span>Khoản phải trả đối tác</span><strong>{formatVndAmount(sc.projectedSupplierPayableVnd)}</strong></div>
                          <div className={styles.barTrack}><div className={`${styles.barFill} ${styles.barFillMuted}`} style={{ width: pct(sc.projectedSupplierPayableVnd) }} /></div>
                        </div>
                        <div className={styles.barRow}>
                          <div className={styles.barRowHeader}><span>Tổng chi phí (Quản lý {formatVndAmount(econReport.managementCostVnd)} + Vận hành {formatVndAmount(econReport.operationCostVnd)})</span><strong>{formatVndAmount(sc.totalCostVnd)}</strong></div>
                          <div className={styles.barTrack}><div className={`${styles.barFill} ${styles.barFillWarning}`} style={{ width: pct(sc.totalCostVnd) }} /></div>
                        </div>
                      </div>
                      {econReport.optimisticBreakEven && (
                        <div className={styles.metaText}>
                          <strong>Hòa vốn tối ưu (lý thuyết):</strong> {econReport.optimisticBreakEven.minimumPassengers ?? '—'} khách ({formatBreakEvenStatusLabel(econReport.optimisticBreakEven.feasibilityStatus)}) — khác với hòa vốn cơ cấu hiện tại vì giả định ưu tiên bán hết hạng biên lợi nhuận cao trước.
                        </div>
                      )}
                    </div>
                  </details>
                )
              })()}
            </div>
            )}
          </div>
        </div>

        {/* Full-width Scenario Comparison Table below the 2-column split */}
        {econReport && (econReport.statedScenario || econReport.occupancyScenarios.length > 0) && (
          <div className={styles.stack} style={{ gap: 8 }}>
            <strong>So sánh các kịch bản công suất & lợi nhuận dự kiến</strong>
            <DataTable
              label="So sánh các kịch bản công suất & lợi nhuận dự kiến"
              headers={['Kịch bản', 'Cơ cấu phòng / gói', 'Số khách', 'Doanh thu công ty', 'Lợi nhuận dự kiến', 'Khả thi']}
              numericColumns={[2, 3, 4]}
            >
              {[...(econReport.statedScenario ? [econReport.statedScenario] : []), ...econReport.occupancyScenarios].map((sc, idx) => {
                const roomParts = Object.entries(sc.roomAllocationByType).map(([k, v]) => `${k}: ${v}p`)
                const pkgParts = Object.entries(sc.packageAllocation).map(([k, v]) => `${k}: ${v}k`)
                const mixSummary = [...roomParts, ...pkgParts].join(', ') || `${sc.occupancyPercent}% công suất`
                return (
                  <tr key={`${sc.label}-${idx}`}>
                    <td className={styles.nowrap}><strong>{sc.label}</strong></td>
                    <td><span className={styles.metaText}>{mixSummary}</span></td>
                    <td className={styles.numericCell}>{sc.passengers}</td>
                    <td className={styles.numericCell}>{formatVndAmount(sc.projectedCompanyRevenueVnd)}</td>
                    <td className={styles.numericCell}><strong>{formatVndAmount(sc.projectedProfitVnd)}</strong></td>
                    <td className={styles.nowrap}>
                      <Badge label={sc.feasible ? 'Khả thi' : sc.infeasibilityReason ?? 'Không khả thi'} tone={sc.feasible ? 'success' : 'error'} />
                    </td>
                  </tr>
                )
              })}
            </DataTable>
          </div>
        )}
        </div>
      </Panel>
        )
      })()}

      {/* Package Modal */}
      {pkgModal && (
        <Modal
          title={pkgModal === 'create' ? 'Tạo gói dịch vụ mới' : `Chỉnh sửa gói ${pkgModal.code}`}
          onClose={() => { if (!busy) setPkgModal(null) }}
          busy={busy}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={busy} onClick={() => setPkgModal(null)}>Hủy</Button>
              <Button type="submit" form="cc-pkg-form" tone="primary" autoWidth busy={busy}>Lưu gói dịch vụ</Button>
            </div>
          }
        >
          <form id="cc-pkg-form" className={styles.formStack} onSubmit={handleSavePackage} noValidate>
            {pkgModal === 'create' && (
              <Field htmlFor="pkg-code" label="Mã gói *">
                <input id="pkg-code" type="text" value={pkgCode} onChange={e => setPkgCode(e.target.value)} />
              </Field>
            )}
            <Field htmlFor="pkg-name" label="Tên gói dịch vụ *">
              <input id="pkg-name" type="text" value={pkgName} onChange={e => setPkgName(e.target.value)} />
            </Field>
            <div className={styles.stack} style={{ gap: 6 }}>
              <strong style={{ fontSize: '0.875rem' }}>Chọn dịch vụ / hoạt động thương mại trong gói *</strong>
              <p className={styles.metaText} style={{ margin: 0 }}>
                Giá gói được tổng hợp từ đơn giá dịch vụ đã duyệt; hoa hồng công ty đã nằm trong đơn giá dịch vụ.
              </p>
              {commercialOfferings.map(off => (
                <label key={off.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.875rem' }}>
                  <input
                    type="checkbox"
                    checked={pkgOfferingIds.includes(off.id)}
                    onChange={() => togglePkgOffering(off.id)}
                  />
                  <span>{off.offeringName} ({formatVndAmount(off.pricePerPassengerVnd)}/khách)</span>
                </label>
              ))}
            </div>
          </form>
        </Modal>
      )}

      {/* Cost Modal */}
      {costModal && (
        <Modal
          title={costModal === 'create' ? 'Thêm khoản chi phí thủ công' : 'Cập nhật chi phí thủ công'}
          onClose={() => { if (!busy) setCostModal(null) }}
          busy={busy}
          footer={
            <div className={styles.modalFooter}>
              <Button type="button" tone="secondary" autoWidth disabled={busy} onClick={() => setCostModal(null)}>Hủy</Button>
              <Button type="submit" form="cc-cost-form" tone="primary" autoWidth busy={busy}>Lưu chi phí</Button>
            </div>
          }
        >
          <form id="cc-cost-form" className={styles.formStack} onSubmit={handleSaveCost} noValidate>
            {costModal === 'create' && (
              <div className={styles.formGrid}>
                <Field htmlFor="cost-grp" label="Nhóm chi phí *">
                  <select id="cost-grp" value={costGroup} onChange={e => setCostGroup(e.target.value as CostGroup)}>
                    <option value="OPERATION">Chi phí vận hành chuyến</option>
                    <option value="MANAGEMENT">Chi phí quản lý & đội ngũ</option>
                  </select>
                </Field>
                <Field htmlFor="cost-type" label="Loại chi phí *">
                  <select id="cost-type" value={costType} onChange={e => setCostType(e.target.value as CostType)}>
                    <option value="FUEL">Nhiên liệu vận hành</option>
                    <option value="OTHER">Chi phí vận hành khác</option>
                  </select>
                </Field>
              </div>
            )}
            <Field htmlFor="cost-desc" label="Mô tả khoản mục *">
              <input id="cost-desc" type="text" value={costDesc} onChange={e => setCostDesc(e.target.value)} />
            </Field>
            <Field htmlFor="cost-est" label="Số tiền dự toán (VND) *">
              <input id="cost-est" type="text" value={costEst} onChange={e => setCostEst(e.target.value)} />
            </Field>
          </form>
        </Modal>
      )}
    </div>
  )
}

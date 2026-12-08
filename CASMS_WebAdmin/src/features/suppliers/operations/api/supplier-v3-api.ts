import type { SupplierReadinessDto, SupplierReferenceOptions } from '../model/supplier-v3'
import { apiRequest } from '@/shared/api/client'
import type {
  SupplierCapability,
  SupplierClassificationDto,
  SupplierClassificationRequest,
  SupplierContractActivateRequest,
  SupplierContractCreateRequest,
  SupplierContractDto,
  SupplierContractRenewRequest,
  SupplierEngagement,
  SupplierMemberStatus,
  SupplierOfferingCreateRequest,
  SupplierOfferingDto,
  SupplierStationDto,
  SupplierStationSaveRequest,
  SupplierWorkforceMemberDto,
  SupplierWorkforceRequest,
} from '../model/supplier-v3'

export type ReferenceOption = {
  id: string
  label: string
  secondary?: string
  unitCode?: string | null
}

export type ShipReference = {
  id: string
  code: string
  name: string
  status: string
}

export type ShipAreaReference = {
  id: string
  name: string | null
  kind: string | null
  deckId: string
  deckName: string
  deckNumber: number
}

export type PosTerminalReference = {
  terminalId: string
  shipId: string
  areaId: string | null
  code: string
  name: string
  permissions: string[]
  enabled: boolean
}

type PageDto<T> = {
  content: T[]
  totalPages: number
  totalElements: number
  number: number
}

type ShipListDto = {
  shipId: string
  shipCode: string
  shipName: string
  status: string
  archivedAt?: string | null
}

type ShipAreaDto = {
  id: string
  shipId: string
  name: string | null
  kind: string | null
  deckId: string
  deckName: string
  deckNumber: number
}

type ActivityCatalogDto = {
  id?: string
  activityId?: string
  code?: string | null
  name?: string
  activityName?: string
  category?: string | null
}

type ExcursionDefinitionDto = {
  definitionId: string
  excursionCode?: string | null
  excursionName: string
  destinationName?: string | null
}

const encode = (value: string) => encodeURIComponent(value)

export const supplierV3Api = {
  readiness(supplierId: string, signal?: AbortSignal) {
    return apiRequest<SupplierReadinessDto>(`/suppliers/${encode(supplierId)}/readiness`, { signal })
  },
  referenceOptions(signal?: AbortSignal) {
    return apiRequest<SupplierReferenceOptions>('/suppliers/reference-options', { signal })
  },
  updateContract(supplierId: string, contractId: string, body: SupplierContractCreateRequest) {
    return apiRequest<SupplierContractDto>(`/suppliers/${encode(supplierId)}/contracts/${encode(contractId)}`, { method: 'PUT', body })
  },
  deleteContract(supplierId: string, contractId: string) {
    return apiRequest<void>(`/suppliers/${encode(supplierId)}/contracts/${encode(contractId)}`, { method: 'DELETE' })
  },
  updateOffering(supplierId: string, contractId: string, offeringId: string, body: SupplierOfferingCreateRequest) {
    return apiRequest<SupplierOfferingDto>(`/suppliers/${encode(supplierId)}/contracts/${encode(contractId)}/offerings/${encode(offeringId)}`, { method: 'PUT', body })
  },
  deleteOffering(supplierId: string, contractId: string, offeringId: string) {
    return apiRequest<void>(`/suppliers/${encode(supplierId)}/contracts/${encode(contractId)}/offerings/${encode(offeringId)}`, { method: 'DELETE' })
  },
  retireOffering(supplierId: string, contractId: string, offeringId: string, reason: string) {
    return apiRequest<SupplierOfferingDto>(`/suppliers/${encode(supplierId)}/contracts/${encode(contractId)}/offerings/${encode(offeringId)}/retire`, { method: 'POST', body: { reason } })
  },
  removeStation(supplierId: string, contractId: string, offeringId: string, shipId: string) {
    return apiRequest<void>(`/suppliers/${encode(supplierId)}/contracts/${encode(contractId)}/offerings/${encode(offeringId)}/stations/${encode(shipId)}`, { method: 'DELETE' })
  },
  async listClassifications(
    filters?: { capability?: SupplierCapability | ''; engagementType?: SupplierEngagement | '' },
    signal?: AbortSignal,
  ): Promise<SupplierClassificationDto[]> {
    const query: Record<string, string | undefined> = {}
    if (filters?.capability) query.capability = filters.capability
    if (filters?.engagementType) query.engagementType = filters.engagementType
    const rows = await apiRequest<SupplierClassificationDto[]>('/suppliers/classifications', {
      query,
      signal,
    })
    return Array.isArray(rows) ? rows : []
  },

  async updateClassification(
    supplierId: string,
    body: SupplierClassificationRequest,
  ): Promise<SupplierClassificationDto> {
    return apiRequest<SupplierClassificationDto>(`/suppliers/${encode(supplierId)}/classification`, {
      method: 'PUT',
      body,
    })
  },

  async listContracts(supplierId: string, signal?: AbortSignal): Promise<SupplierContractDto[]> {
    const rows = await apiRequest<SupplierContractDto[]>(`/suppliers/${encode(supplierId)}/contracts`, {
      signal,
    })
    return Array.isArray(rows) ? rows : []
  },

  async createContract(
    supplierId: string,
    body: SupplierContractCreateRequest,
  ): Promise<SupplierContractDto> {
    return apiRequest<SupplierContractDto>(`/suppliers/${encode(supplierId)}/contracts`, {
      method: 'POST',
      body,
    })
  },

  async activateContract(
    supplierId: string,
    contractId: string,
    body: SupplierContractActivateRequest,
  ): Promise<SupplierContractDto> {
    return apiRequest<SupplierContractDto>(
      `/suppliers/${encode(supplierId)}/contracts/${encode(contractId)}/activate`,
      {
        method: 'POST',
        body,
      },
    )
  },

  async renewContract(
    supplierId: string,
    contractId: string,
    body: SupplierContractRenewRequest,
  ): Promise<SupplierContractDto> {
    return apiRequest<SupplierContractDto>(
      `/suppliers/${encode(supplierId)}/contracts/${encode(contractId)}/renew`,
      {
        method: 'POST',
        body,
      },
    )
  },

  async listOfferings(
    supplierId: string,
    contractId: string,
    signal?: AbortSignal,
  ): Promise<SupplierOfferingDto[]> {
    const rows = await apiRequest<SupplierOfferingDto[]>(
      `/suppliers/${encode(supplierId)}/contracts/${encode(contractId)}/offerings`,
      { signal },
    )
    return Array.isArray(rows) ? rows : []
  },

  async createOffering(
    supplierId: string,
    contractId: string,
    body: SupplierOfferingCreateRequest,
  ): Promise<SupplierOfferingDto> {
    return apiRequest<SupplierOfferingDto>(
      `/suppliers/${encode(supplierId)}/contracts/${encode(contractId)}/offerings`,
      {
        method: 'POST',
        body,
      },
    )
  },

  async listStations(
    supplierId: string,
    contractId: string,
    offeringId: string,
    signal?: AbortSignal,
  ): Promise<SupplierStationDto[]> {
    const rows = await apiRequest<SupplierStationDto[]>(
      `/suppliers/${encode(supplierId)}/contracts/${encode(contractId)}/offerings/${encode(offeringId)}/stations`,
      { signal },
    )
    return Array.isArray(rows) ? rows : []
  },

  async saveStation(
    supplierId: string,
    contractId: string,
    offeringId: string,
    shipId: string,
    body: SupplierStationSaveRequest,
  ): Promise<SupplierStationDto> {
    return apiRequest<SupplierStationDto>(
      `/suppliers/${encode(supplierId)}/contracts/${encode(contractId)}/offerings/${encode(offeringId)}/stations/${encode(shipId)}`,
      {
        method: 'PUT',
        body,
      },
    )
  },

  async listWorkforce(
    supplierId: string,
    status?: SupplierMemberStatus | '',
    signal?: AbortSignal,
  ): Promise<SupplierWorkforceMemberDto[]> {
    const rows = await apiRequest<SupplierWorkforceMemberDto[]>(
      `/suppliers/${encode(supplierId)}/workforce`,
      {
        query: status ? { status } : undefined,
        signal,
      },
    )
    return Array.isArray(rows) ? rows : []
  },

  async createWorkforceMember(
    supplierId: string,
    body: SupplierWorkforceRequest,
  ): Promise<SupplierWorkforceMemberDto> {
    return apiRequest<SupplierWorkforceMemberDto>(`/suppliers/${encode(supplierId)}/workforce`, {
      method: 'POST',
      body,
    })
  },

  async updateWorkforceMember(
    supplierId: string,
    memberId: string,
    body: SupplierWorkforceRequest,
  ): Promise<SupplierWorkforceMemberDto> {
    return apiRequest<SupplierWorkforceMemberDto>(
      `/suppliers/${encode(supplierId)}/workforce/${encode(memberId)}`,
      {
        method: 'PUT',
        body,
      },
    )
  },

  async listShips(signal?: AbortSignal): Promise<ShipReference[]> {
    const first = await apiRequest<PageDto<ShipListDto>>('/ships', {
      query: { page: 0, size: 100 },
      signal,
    })
    const rows = Array.isArray(first?.content) ? [...first.content] : []
    const totalPages = typeof first?.totalPages === 'number' ? first.totalPages : 1
    for (let page = 1; page < totalPages; page += 1) {
      const next = await apiRequest<PageDto<ShipListDto>>('/ships', {
        query: { page, size: 100 },
        signal,
      })
      if (Array.isArray(next?.content)) rows.push(...next.content)
    }
    return rows
      .filter((ship) => ship && !ship.archivedAt)
      .map((ship) => ({
        id: ship.shipId,
        code: ship.shipCode,
        name: ship.shipName,
        status: ship.status,
      }))
  },

  async listShipAreas(shipId: string, signal?: AbortSignal): Promise<ShipAreaReference[]> {
    const rows = await apiRequest<ShipAreaDto[]>(`/ships/${encode(shipId)}/areas`, { signal })
    return (Array.isArray(rows) ? rows : [])
      .filter((row) => row && row.shipId === shipId && typeof row.id === 'string')
      .map((row) => ({
        id: row.id,
        name: row.name ?? null,
        kind: row.kind ?? null,
        deckId: row.deckId,
        deckName: row.deckName,
        deckNumber: row.deckNumber,
      }))
  },

  async listShipPosTerminals(shipId: string, signal?: AbortSignal): Promise<PosTerminalReference[]> {
    const rows = await apiRequest<PosTerminalReference[]>(
      `/ships/${encode(shipId)}/pos-terminals`,
      { signal },
    )
    return Array.isArray(rows) ? rows : []
  },

  async listServiceOptions(signal?: AbortSignal): Promise<ReferenceOption[]> {
    const rows = await apiRequest<Array<{ id: string; code?: string; name: string; status?: string; unitCode?: string | null }>>(
      '/servicepackage/services',
      { signal },
    )
    return (Array.isArray(rows) ? rows : [])
      .filter((row) => row && typeof row.id === 'string' && typeof row.name === 'string')
      .map((row) => ({
        id: row.id,
        label: row.code ? `${row.name} (${row.code})` : row.name,
        secondary: row.status,
        unitCode: typeof row.unitCode === 'string' && row.unitCode.trim() ? row.unitCode.trim() : null,
      }))
  },

  async listActivityCatalogOptions(signal?: AbortSignal): Promise<ReferenceOption[]> {
    const rows = await apiRequest<ActivityCatalogDto[]>('/activities/catalog', { signal })
    return (Array.isArray(rows) ? rows : [])
      .filter((row) => row && (typeof row.id === 'string' || typeof row.activityId === 'string'))
      .map((row) => {
        const id = row.id ?? row.activityId ?? ''
        const name = row.name ?? row.activityName ?? id
        return {
          id,
          label: row.code ? `${name} (${row.code})` : name,
          secondary: row.category ?? undefined,
        }
      })
  },

  async listExcursionDefinitionOptions(
    supplierId?: string,
    signal?: AbortSignal,
  ): Promise<ReferenceOption[]> {
    const first = await apiRequest<PageDto<ExcursionDefinitionDto>>('/shore-excursions/definitions', {
      query: { ...(supplierId ? { supplierId } : {}), page: 0, size: 100 },
      signal,
    })
    const rows = Array.isArray(first?.content) ? [...first.content] : []
    const totalPages = typeof first?.totalPages === 'number' ? Math.min(first.totalPages, 20) : 1
    for (let page = 1; page < totalPages; page += 1) {
      const next = await apiRequest<PageDto<ExcursionDefinitionDto>>('/shore-excursions/definitions', {
        query: { ...(supplierId ? { supplierId } : {}), page, size: 100 },
        signal,
      })
      if (Array.isArray(next?.content)) rows.push(...next.content)
    }
    return rows.map((row) => ({
      id: row.definitionId,
      label: row.excursionCode ? `${row.excursionName} (${row.excursionCode})` : row.excursionName,
      secondary: row.destinationName ?? undefined,
    }))
  },

  async listShipTypeOptions(signal?: AbortSignal): Promise<ReferenceOption[]> {
    const data = await apiRequest<PageDto<{ shipTypeId?: string; id?: string; code?: string; name?: string; status?: string }>>(
      '/ship-types',
      { query: { page: 0, size: 100 }, signal },
    )
    const rows = Array.isArray(data?.content) ? data.content : []
    return rows
      .filter(row => row && (typeof row.shipTypeId === 'string' || typeof row.id === 'string'))
      .map(row => {
        const id = row.shipTypeId ?? row.id ?? ''
        const name = row.name ?? row.code ?? id
        return {
          id,
          label: row.code && row.name ? `${row.name} (${row.code})` : name,
          secondary: row.status,
        }
      })
  },

  async listProductOptions(signal?: AbortSignal): Promise<ReferenceOption[]> {
    const rows = await apiRequest<Array<{ id?: string; productId?: string; code?: string; productCode?: string; name?: string; productName?: string; status?: string }>>(
      '/servicepackage/products',
      { signal },
    )
    return (Array.isArray(rows) ? rows : [])
      .filter(row => row && (typeof row.id === 'string' || typeof row.productId === 'string'))
      .map(row => {
        const id = row.id ?? row.productId ?? ''
        const name = row.name ?? row.productName ?? id
        const code = row.code ?? row.productCode
        return {
          id,
          label: code ? `${name} (${code})` : name,
          secondary: row.status,
        }
      })
  },

  async listTaxRateOptions(signal?: AbortSignal): Promise<Array<{ taxCode: string; label: string; active: boolean }>> {
    const rows = await apiRequest<Array<{ taxCode?: string; code?: string; name?: string; ratePercent?: number | string; active?: boolean }>>(
      '/tax-rates',
      { signal },
    )
    return (Array.isArray(rows) ? rows : [])
      .filter(row => row && (typeof row.taxCode === 'string' || typeof row.code === 'string'))
      .map(row => {
        const taxCode = row.taxCode ?? row.code ?? ''
        const pct = row.ratePercent != null ? ` (${row.ratePercent}%)` : ''
        return {
          taxCode,
          label: row.name ? `${taxCode} — ${row.name}${pct}` : `${taxCode}${pct}`,
          active: row.active !== false,
        }
      })
  },

  async listAllOfferings(supplierId: string, signal?: AbortSignal): Promise<Array<SupplierOfferingDto & { contractNumber?: string }>> {
    const contracts = await supplierV3Api.listContracts(supplierId, signal)
    const nested = await Promise.all(
      contracts.map(async contract => {
        const offerings = await supplierV3Api.listOfferings(supplierId, contract.contractId, signal)
        return offerings.map(o => ({ ...o, contractNumber: contract.code }))
      }),
    )
    return nested.flat()
  },
}

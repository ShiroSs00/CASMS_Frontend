import { apiRequest } from '@/shared/api/client'
import type { SupplierListItem, SupplierStatus, SupplierVerification } from '../model/supplier-list'

export type SupplierDto = {
  supplierId: string
  supplierName: string
  supplierType: string | null
  contactName: string | null
  contactPhone: string | null
  contactEmail: string | null
  status: SupplierStatus
  verificationStatus: SupplierVerification
  verifiedAt: string | null
  verifiedBy: string | null
  verificationNotes: string | null
  notes: string | null
  createdAt: string
  updatedAt: string
}

export type SupplierRequest = {
  supplierName: string
  supplierType?: string | null
  contactName: string
  contactPhone?: string | null
  contactEmail?: string | null
  notes?: string | null
}

export type SupplierVerificationRequest = {
  verificationStatus: SupplierVerification
  verificationNotes?: string | null
}

export function mapSupplier(dto: SupplierDto): SupplierListItem {
  return {
    id: dto.supplierId,
    supplierName: dto.supplierName,
    supplierType: dto.supplierType ?? '',
    contactName: dto.contactName ?? null,
    contactEmail: dto.contactEmail ?? null,
    contactPhone: dto.contactPhone ?? null,
    status: dto.status,
    verificationStatus: dto.verificationStatus,
    updatedAt: dto.updatedAt,
    notes: dto.notes ?? null,
    createdAt: dto.createdAt ?? null,
    verifiedAt: dto.verifiedAt ?? null,
    verifiedBy: dto.verifiedBy ?? null,
    verificationNotes: dto.verificationNotes ?? null,
  }
}

/**
 * Build exact PUT /suppliers/{id} payload from canonical raw DTO + edited identity/contact fields.
 * Preserves nullable supplierType (null stays null) and notes verbatim so contact-only edits
 * never accidentally trigger SupplierService RG-09 verification downgrade.
 */
export function buildSupplierIdentityPutPayload(
  raw: Pick<SupplierDto, 'supplierType' | 'notes'>,
  edited: { supplierName: string; contactName: string; contactPhone: string; contactEmail: string },
): SupplierRequest {
  return {
    supplierName: edited.supplierName.trim(),
    supplierType: raw.supplierType,
    contactName: edited.contactName.trim(),
    contactPhone: edited.contactPhone.trim() || null,
    contactEmail: edited.contactEmail.trim() || null,
    notes: raw.notes,
  }
}

/** True when editing supplierName on a VERIFIED supplier will trigger Backend RG-09 re-verification & deactivation. */
export function isSupplierNameChangeCritical(
  raw: Pick<SupplierDto, 'supplierName' | 'verificationStatus'>,
  nextSupplierName: string,
): boolean {
  return raw.verificationStatus === 'VERIFIED' && nextSupplierName.trim() !== raw.supplierName
}

/** Detect concurrent server edits before issuing PUT /suppliers/{id}. */
export function hasConcurrentSupplierChange(baseline: SupplierDto, latest: SupplierDto): boolean {
  return (
    baseline.updatedAt !== latest.updatedAt
    || baseline.supplierName !== latest.supplierName
    || baseline.supplierType !== latest.supplierType
    || baseline.contactName !== latest.contactName
    || baseline.contactPhone !== latest.contactPhone
    || baseline.contactEmail !== latest.contactEmail
    || baseline.notes !== latest.notes
    || baseline.status !== latest.status
    || baseline.verificationStatus !== latest.verificationStatus
  )
}

export function supplierMatchesPutPayload(latest: SupplierDto, payload: SupplierRequest): boolean {
  return (
    latest.supplierName === payload.supplierName
    && (latest.contactName ?? '') === payload.contactName
    && (latest.contactPhone ?? null) === (payload.contactPhone ?? null)
    && (latest.contactEmail ?? null) === (payload.contactEmail ?? null)
  )
}

export type SupplierListOptions = {
  supplierType?: string
  includeInternal?: boolean
}

export function buildSupplierListQuery(options?: SupplierListOptions): Record<string, string | boolean> | undefined {
  if (!options) return undefined
  const query: Record<string, string | boolean> = {}
  if (options.supplierType && options.supplierType.trim()) {
    query.supplierType = options.supplierType.trim()
  }
  if (options.includeInternal === true) {
    query.includeInternal = true
  }
  return Object.keys(query).length > 0 ? query : undefined
}

export const supplierApi = {
  async list(options?: SupplierListOptions, signal?: AbortSignal): Promise<SupplierListItem[]> {
    const query = buildSupplierListQuery(options)
    const data = await apiRequest<SupplierDto[]>('/suppliers', { query, signal })
    return data.map(mapSupplier)
  },

  async getRaw(id: string, signal?: AbortSignal): Promise<SupplierDto> {
    return apiRequest<SupplierDto>(`/suppliers/${encodeURIComponent(id)}`, { signal })
  },

  async get(id: string, signal?: AbortSignal): Promise<SupplierListItem> {
    const data = await apiRequest<SupplierDto>(`/suppliers/${encodeURIComponent(id)}`, { signal })
    return mapSupplier(data)
  },

  async create(request: SupplierRequest): Promise<SupplierListItem> {
    const data = await apiRequest<SupplierDto>('/suppliers', {
      method: 'POST',
      body: request,
    })
    return mapSupplier(data)
  },

  async update(id: string, request: SupplierRequest): Promise<SupplierListItem> {
    const data = await apiRequest<SupplierDto>(`/suppliers/${id}`, {
      method: 'PUT',
      body: request,
    })
    return mapSupplier(data)
  },

  async deleteUnused(id: string): Promise<void> {
    await apiRequest<void>(`/suppliers/${id}`, {
      method: 'DELETE',
    })
  },

  async activate(id: string): Promise<SupplierListItem> {
    const data = await apiRequest<SupplierDto>(`/suppliers/${id}/activate`, {
      method: 'PATCH',
    })
    return mapSupplier(data)
  },

  async deactivate(id: string): Promise<SupplierListItem> {
    const data = await apiRequest<SupplierDto>(`/suppliers/${id}/deactivate`, {
      method: 'PATCH',
    })
    return mapSupplier(data)
  },

  async verify(id: string, request: SupplierVerificationRequest): Promise<SupplierListItem> {
    const data = await apiRequest<SupplierDto>(`/suppliers/${id}/verification`, {
      method: 'POST',
      body: request,
    })
    return mapSupplier(data)
  },

  async validate(id: string): Promise<{ message: string }> {
    return apiRequest<{ message: string }>(`/suppliers/${id}/validate`, {
      method: 'POST',
    })
  },
}

import { useState } from 'react'
import { Button } from '@/shared/ui'
import type { SupplierClassificationDto, SupplierContractDto } from '../model/supplier-v3'
import { supportsSupplierMenus } from '../model/supplier-role-policy'
import { SupplierOfferingsPanel } from './SupplierOfferingsPanel'
import { SupplierMenusPanel } from './SupplierMenusPanel'
import styles from './SupplierOperations.module.css'

/**
 * SUP-R04 Unified Supply Catalogue workspace ("Danh mục cung ứng").
 * Consolidates contract supply offerings (Service / Activity / Shore Tour) and SupplierMenu management
 * under one workspace while hiding menu management for tour-only / activity-only suppliers.
 */
export function SupplierCatalogPanel({
  supplierId,
  classification,
  contracts,
  selectedContractId,
  onSelectContract,
  canUpdate,
  onOpenStations,
  onChanged,
  initialView = 'offerings',
}: {
  supplierId: string
  classification: SupplierClassificationDto
  contracts: SupplierContractDto[]
  selectedContractId: string
  onSelectContract: (contractId: string) => void
  canUpdate: boolean
  onOpenStations: (contractId: string, offeringId: string) => void
  onChanged?: () => void
  initialView?: 'offerings' | 'menus'
}) {
  const showMenus = supportsSupplierMenus(classification)
  const [section, setSection] = useState<'offerings' | 'menus'>(
    initialView === 'menus' && showMenus ? 'menus' : 'offerings',
  )
  const effectiveSection = section === 'menus' && !showMenus ? 'offerings' : section

  return (
    <div className={styles.tabPanel}>
      {showMenus && (
        <div
          className={styles.actionRow}
          role="group"
          aria-label="Phân mục danh mục cung ứng"
          style={{ marginBottom: 'var(--space-2)' }}
        >
          <Button
            type="button"
            size="compact"
            autoWidth
            tone={effectiveSection === 'offerings' ? 'primary' : 'secondary'}
            aria-pressed={effectiveSection === 'offerings'}
            onClick={() => setSection('offerings')}
          >
            Mục cung ứng theo hợp đồng
          </Button>
          <Button
            type="button"
            size="compact"
            autoWidth
            tone={effectiveSection === 'menus' ? 'primary' : 'secondary'}
            aria-pressed={effectiveSection === 'menus'}
            onClick={() => setSection('menus')}
          >
            Thực đơn &amp; sản phẩm cung ứng
          </Button>
        </div>
      )}

      {effectiveSection === 'offerings' ? (
        <SupplierOfferingsPanel
          supplierId={supplierId}
          classification={classification}
          contracts={contracts}
          selectedContractId={selectedContractId}
          onSelectContract={onSelectContract}
          canUpdate={canUpdate}
          onOpenStations={onOpenStations}
          onChanged={onChanged}
        />
      ) : (
        <SupplierMenusPanel supplierId={supplierId} canUpdate={canUpdate} />
      )}
    </div>
  )
}

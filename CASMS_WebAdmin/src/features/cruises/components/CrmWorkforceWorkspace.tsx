import type { ReactNode } from 'react'
import { Notice, Panel } from '@/shared/ui'
import type { useSupplierWorkforce } from '../hooks/useSupplierWorkforce'
import type { WorkforceBlockerTarget } from '../model/supplier-workforce'
import { CrmCompanyStaff } from './CrmCompanyStaff'
import { CrmExternalWorkforce } from './CrmExternalWorkforce'
import { CrmWorkforceManagers } from './CrmWorkforceManagers'
import { CrmWorkforceReadiness } from './CrmWorkforceReadiness'
import styles from './CrmWorkforceWorkspace.module.css'

export type SupplierWorkforceController = ReturnType<typeof useSupplierWorkforce>

function focusSection(target: WorkforceBlockerTarget) {
  const id = target === 'managers' ? 'workforce-section-managers' : `workforce-section-${target}`
  const el = document.getElementById(id)
  if (!el) return
  el.tabIndex = -1
  el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  el.focus({ preventScroll: true })
}

export function CrmWorkforceWorkspace({
  workforce,
  editable,
  footer,
}: {
  workforce: SupplierWorkforceController
  editable: boolean
  footer?: ReactNode
}) {
  const { summaryQuery, optionsQuery, readiness, mutationPending, mutationUncertain, feedback } = workforce
  const canMutate = editable && !mutationPending && !mutationUncertain && !summaryQuery.stale && Boolean(summaryQuery.data)

  return (
    <Panel id="crm-workforce-workspace" title="Chuẩn bị nhân lực">
      <div className={styles.workspace}>
        {feedback && (
          <Notice tone={feedback.tone} title={feedback.title}>
            <p>{feedback.message}</p>
          </Notice>
        )}

        <CrmWorkforceReadiness
          readiness={readiness}
          loading={summaryQuery.loading}
          refreshing={summaryQuery.refreshing}
          error={summaryQuery.error}
          stale={summaryQuery.stale}
          mutationUncertain={mutationUncertain}
          onReload={workforce.reloadAll}
          onClearUncertain={() => void workforce.clearUncertainAfterReload()}
          onJumpToSection={focusSection}
        />

        {optionsQuery.error && editable && (
          <Notice tone="warning" title="Chưa tải được danh sách ứng viên từ máy chủ">
            <p>{optionsQuery.error.message || 'Không thể tải danh sách ứng viên để chỉnh sửa nhân lực.'}</p>
          </Notice>
        )}

        {summaryQuery.data && (
          <>
            <CrmWorkforceManagers
              managers={summaryQuery.data.managers}
              options={optionsQuery.data?.managers ?? null}
              editable={canMutate}
              busy={mutationPending}
              onSave={workforce.saveManagers}
            />

            <CrmExternalWorkforce
              summary={summaryQuery.data}
              offerings={optionsQuery.data?.offerings ?? []}
              editable={canMutate}
              busy={mutationPending}
              onAddAssignment={workforce.addAssignment}
              onRemoveAssignment={workforce.removeAssignment}
            />

            <CrmCompanyStaff
              assigned={summaryQuery.data.companyStaff}
              candidates={optionsQuery.data?.companyStaff ?? []}
              editable={canMutate}
              busy={mutationPending}
              onAdd={workforce.addCompanyStaff}
              onRemove={workforce.removeCompanyStaff}
            />
          </>
        )}

        {footer}
      </div>
    </Panel>
  )
}

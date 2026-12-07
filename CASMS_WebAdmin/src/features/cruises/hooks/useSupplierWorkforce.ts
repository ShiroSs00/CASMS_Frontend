import { useCallback, useRef, useState } from 'react'
import { useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { mutationOutcomeUnknown } from '@/shared/lib/mutation-outcome'
import {
  supplierWorkforceApi,
  type AddCompanyStaffInput,
  type AddWorkforceAssignmentInput,
  type SaveManagersInput,
} from '../api/supplier-workforce-api'
import {
  describeWorkforceMutationError,
  resolveWorkforceReadiness,
  type WorkforceSummary,
} from '../model/supplier-workforce'

function sameMemberSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false
  const setA = new Set(a)
  return b.every(id => setA.has(id))
}

export function useSupplierWorkforce({
  cruiseId,
  refreshKey,
  enabled,
  canEditOptions,
  onChanged,
}: {
  cruiseId: string
  refreshKey: string
  enabled: boolean
  canEditOptions: boolean
  onChanged?: () => void
}) {
  const access = useSessionAccess()
  const sessionScope = `${access.userId ?? 'anon'}:${access.status}:${cruiseId}`
  const summaryBaseKey = `crm-workforce-summary:${sessionScope}`
  const optionsBaseKey = `crm-workforce-options:${sessionScope}`

  const summaryQuery = useReadQuery(
    `${summaryBaseKey}:${refreshKey}:${enabled}`,
    useCallback(
      signal => (enabled && cruiseId ? supplierWorkforceApi.summary(cruiseId, signal) : Promise.resolve(null)),
      [enabled, cruiseId],
    ),
    summaryBaseKey,
  )

  const optionsQuery = useReadQuery(
    `${optionsBaseKey}:${refreshKey}:${enabled && canEditOptions}`,
    useCallback(
      signal => (enabled && canEditOptions && cruiseId ? supplierWorkforceApi.options(cruiseId, signal) : Promise.resolve(null)),
      [enabled, canEditOptions, cruiseId],
    ),
    optionsBaseKey,
  )

  const lockRef = useRef(false)
  const [mutationPending, setMutationPending] = useState(false)
  const [mutationUncertain, setMutationUncertain] = useState(false)
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error' | 'warning'; title: string; message: string } | null>(null)

  const reloadAll = useCallback(() => {
    summaryQuery.retry()
    if (canEditOptions) optionsQuery.retry()
    onChanged?.()
  }, [summaryQuery, optionsQuery, canEditOptions, onChanged])

  const reconcileSummary = useCallback(
    async (verify?: (actual: WorkforceSummary) => boolean): Promise<boolean> => {
      try {
        const actual = await supplierWorkforceApi.summary(cruiseId)
        summaryQuery.retry()
        if (canEditOptions) optionsQuery.retry()
        onChanged?.()
        if (verify && verify(actual)) {
          setMutationUncertain(false)
          return true
        }
        return false
      } catch {
        return false
      }
    },
    [cruiseId, summaryQuery, optionsQuery, canEditOptions, onChanged],
  )

  const runMutation = useCallback(
    async <T>(
      action: () => Promise<T>,
      successTitle: string,
      successMessage: string,
      verifyUncertain?: (actual: WorkforceSummary) => boolean,
    ): Promise<boolean> => {
      if (lockRef.current || mutationUncertain) return false
      lockRef.current = true
      setMutationPending(true)
      setFeedback(null)
      try {
        await action()
        reloadAll()
        setFeedback({ tone: 'success', title: successTitle, message: successMessage })
        return true
      } catch (cause) {
        if (mutationOutcomeUnknown(cause)) {
          setMutationUncertain(true)
          const verified = await reconcileSummary(verifyUncertain)
          if (verified) {
            setFeedback({ tone: 'success', title: successTitle, message: 'Đã đối chiếu từ máy chủ: thay đổi đã được ghi nhận.' })
            return true
          }
          setFeedback({
            tone: 'warning',
            title: 'Chưa xác định được kết quả lưu',
            message: 'Kết nối bị gián đoạn khi gửi yêu cầu. Hệ thống đã khóa gửi trùng — hãy tải lại để đối chiếu trạng thái trước khi thử lại.',
          })
          return false
        }
        reloadAll()
        setFeedback({
          tone: 'error',
          title: 'Chưa hoàn tất cập nhật nhân lực',
          message: describeWorkforceMutationError(cause),
        })
        return false
      } finally {
        lockRef.current = false
        setMutationPending(false)
      }
    },
    [mutationUncertain, reloadAll, reconcileSummary],
  )

  const saveManagers = useCallback(
    (input: SaveManagersInput) =>
      runMutation(
        () => supplierWorkforceApi.updateManagers(cruiseId, input),
        'Đã lưu 3 người phụ trách chuyến',
        'Hệ thống đã cập nhật danh sách người phụ trách và điều kiện sẵn sàng.',
        actual =>
          actual.managers.financeOfficerId === input.financeOfficerId
          && actual.managers.shipManagerId === input.shipManagerId
          && actual.managers.operationsManagerId === input.operationsManagerId,
      ),
    [cruiseId, runMutation],
  )

  const addAssignment = useCallback(
    (input: AddWorkforceAssignmentInput) =>
      runMutation(
        () => supplierWorkforceApi.addAssignment(cruiseId, input),
        'Đã phân công nhân lực thuê ngoài',
        'Phân công mới đã được ghi nhận và đối chiếu lại với điều kiện sẵn sàng.',
        actual =>
          actual.assignments.some(
            a =>
              a.status !== 'CANCELLED'
              && a.offeringId === input.offeringId
              && a.duty === input.duty
              && sameMemberSet(a.memberIds, input.memberIds),
          ),
      ),
    [cruiseId, runMutation],
  )

  const removeAssignment = useCallback(
    (assignmentId: string) =>
      runMutation(
        () => supplierWorkforceApi.removeAssignment(cruiseId, assignmentId),
        'Đã hủy phân công nháp',
        'Phân công đã chuyển sang trạng thái đã hủy và điều kiện sẵn sàng đã được cập nhật.',
        actual => !actual.assignments.some(a => a.assignmentId === assignmentId && a.status !== 'CANCELLED'),
      ),
    [cruiseId, runMutation],
  )

  const addCompanyStaff = useCallback(
    (input: AddCompanyStaffInput) =>
      runMutation(
        () => supplierWorkforceApi.addCompanyStaff(cruiseId, input),
        'Đã thêm nhân viên nội bộ',
        'Nhân viên nội bộ đã được ghi nhận vào chuyến khởi hành.',
        actual => actual.companyStaff.some(s => s.userId === input.userId && s.roleInCruise === input.roleInCruise),
      ),
    [cruiseId, runMutation],
  )

  const removeCompanyStaff = useCallback(
    (userId: string) =>
      runMutation(
        () => supplierWorkforceApi.removeCompanyStaff(cruiseId, userId),
        'Đã gỡ nhân viên nội bộ',
        'Nhân viên đã được gỡ khỏi danh sách phân công chuyến.',
        actual => !actual.companyStaff.some(s => s.userId === userId),
      ),
    [cruiseId, runMutation],
  )

  const clearUncertainAfterReload = useCallback(async () => {
    setMutationPending(true)
    try {
      await supplierWorkforceApi.summary(cruiseId)
      setMutationUncertain(false)
      setFeedback(null)
      reloadAll()
    } catch (cause) {
      setFeedback({
        tone: 'error',
        title: 'Chưa thể đối chiếu lại dữ liệu',
        message: describeWorkforceMutationError(cause),
      })
    } finally {
      setMutationPending(false)
    }
  }, [cruiseId, reloadAll])

  const readiness = resolveWorkforceReadiness({
    summary: summaryQuery.data,
    loading: summaryQuery.loading,
    refreshing: summaryQuery.refreshing,
    error: summaryQuery.error,
    stale: summaryQuery.stale,
    mutationPending,
    mutationUncertain,
  })

  return {
    summaryQuery,
    optionsQuery,
    readiness,
    mutationPending,
    mutationUncertain,
    feedback,
    clearFeedback: () => setFeedback(null),
    reloadAll,
    clearUncertainAfterReload,
    saveManagers,
    addAssignment,
    removeAssignment,
    addCompanyStaff,
    removeCompanyStaff,
  }
}

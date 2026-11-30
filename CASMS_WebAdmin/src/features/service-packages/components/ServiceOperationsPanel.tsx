import { useCallback, useRef, useState } from 'react'
import { apiRequest, useReadQuery } from '@/shared/api'
import { useSessionAccess } from '@/shared/auth'
import { usePageActivation } from '@/shared/lib/usePageActivation'
import { Button, Loading, Modal, Notice, Panel } from '@/shared/ui'
import { decodeServiceOperationDefinitions, decodeServiceOperationPolicy, serviceOperationLabels, servicePolicyFingerprint, type ServiceOperationDefinition, type ServiceOperationPolicy } from '../model/service-operations'
import styles from './Catalog.module.css'

/** Source policy for one service; never grants employee roles or removes POS restrictions. */
export function ServiceOperationsPanel({ serviceId }: { serviceId: string }) {
  const access = useSessionAccess()
  const canRead = access.has('SERVICE_READ') || access.has('POS_MANAGE')
  const canEdit = access.roles.includes('ACTIVITY_SERVICE_MANAGER') && access.has('SERVICE_UPDATE')
  const path = `/servicepackage/services/${encodeURIComponent(serviceId)}/permissions`
  const read = useReadQuery('service-operations:' + serviceId, useCallback(async signal => canRead ? {
    policy: decodeServiceOperationPolicy(await apiRequest<ServiceOperationPolicy>(path, { signal }), serviceId),
    definitions: decodeServiceOperationDefinitions(await apiRequest<ServiceOperationDefinition[]>('/operation-permissions', { query: { resourceType: 'SERVICE' }, signal })),
  } : null, [canRead, path, serviceId]))
  usePageActivation(read.retry, canRead)
  const [draft, setDraft] = useState<{ baseline: string; permissions: string[] } | null>(null)
  const [error, setError] = useState(''), [saved, setSaved] = useState(false), [busy, setBusy] = useState(false)
  const lock = useRef(false)
  if (!canRead) return null
  const current = read.data, staleDraft = Boolean(draft && current && draft.baseline !== servicePolicyFingerprint(current.policy))
  async function save() {
    if (lock.current || !canEdit || !draft || !current || read.stale || staleDraft) return
    lock.current = true; setBusy(true); setError(''); setSaved(false)
    try {
      decodeServiceOperationPolicy(await apiRequest<ServiceOperationPolicy>(path, { method: 'PUT', body: { permissions: draft.permissions } }), serviceId)
      setDraft(null); setSaved(true); read.retry()
    } catch { setError('Chưa xác nhận được cấu hình thao tác. Tải lại để đối chiếu trước khi lưu tiếp.'); setDraft(null); read.retry() }
    finally { lock.current = false; setBusy(false) }
  }
  return <Panel title="Thao tác dịch vụ tại khu vực và POS" subtitle="Quản lý hoạt động và dịch vụ cấu hình thao tác cho từng dịch vụ.">
    <div className={styles.stack}>
      <p>Khu vực và POS kế thừa cấu hình này, đồng thời vẫn chịu giới hạn của thiết bị và phân công nhân sự. Chưa cấu hình nghĩa là chưa cho phép thao tác.</p>
      {read.loading && <Loading label="Đang tải cấu hình thao tác…" />}
      {read.error && <Notice title="Chưa đọc được cấu hình thao tác" tone="error"><Button onClick={read.retry}>Tải lại cấu hình thao tác</Button></Notice>}
      {current && <>
        {current.policy.permissions.length ? <ul className={styles.benefits}>{current.policy.permissions.map(permission => <li key={permission}>{serviceOperationLabels[permission]}</li>)}</ul> : <p>Chưa cho phép thao tác nào đối với dịch vụ này.</p>}
        <div className={styles.detailActions}>
          <Button tone="secondary" disabled={busy || read.refreshing} onClick={read.retry}>Tải lại cấu hình thao tác</Button>
          {canEdit && <Button disabled={busy || read.stale} onClick={() => { setDraft({ baseline: servicePolicyFingerprint(current.policy), permissions: [...current.policy.permissions] }); setError(''); setSaved(false) }}>Cấu hình thao tác dịch vụ</Button>}
        </div>
      </>}
      {saved && <Notice title="Đã lưu cấu hình thao tác" tone="success">Khu vực và POS đang kế thừa sẽ sử dụng cấu hình mới trong giới hạn hiện có.</Notice>}
      {error && <Notice title="Cần đối chiếu lại cấu hình" tone="error">{error}</Notice>}
    </div>
    {draft && current && <Modal title="Cấu hình thao tác dịch vụ" busy={busy} onClose={() => setDraft(null)} footer={<><Button tone="secondary" disabled={busy} onClick={() => setDraft(null)}>Hủy</Button><Button disabled={busy || read.stale || staleDraft} onClick={() => void save()}>Lưu cấu hình thao tác</Button></>}>
      <div className={styles.stack}>
        <p>Thay đổi có hiệu lực với các khu vực và POS đang kế thừa. Chỉ chọn thao tác cần thiết cho dịch vụ này; không thay đổi quyền tài khoản nhân viên.</p>
        <fieldset disabled={busy || read.stale || staleDraft}><legend>Thao tác được phép</legend>{current.definitions.map(definition => <label key={definition.code} className={styles.operationChoice}>
          <input type="checkbox" checked={draft.permissions.includes(definition.code)} onChange={event => setDraft({ ...draft, permissions: event.target.checked ? [...draft.permissions, definition.code] : draft.permissions.filter(value => value !== definition.code) })} />{serviceOperationLabels[definition.code]}
        </label>)}</fieldset>
        {!draft.permissions.length && <p>Không chọn thao tác nào sẽ chặn mọi thao tác của dịch vụ ở cấp cấu hình nguồn.</p>}
        {staleDraft && <Notice title="Cấu hình đã thay đổi" tone="warning">Đóng biểu mẫu, tải lại và đối chiếu cấu hình mới trước khi sửa.</Notice>}
      </div>
    </Modal>}
  </Panel>
}

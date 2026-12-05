import { useCallback, useState } from 'react'
import { useReadQuery } from '@/shared/api'
import { Button, Empty, Panel } from '@/shared/ui'
import { crmV3Api, type RegulationDocuments } from '../api/crm-v3-api'
import { CrmReadFeedback, CrmRevisionEditor, CrmTextField } from './CrmEconomics'
import styles from './CrmV3.module.css'

const scopeLabels = { ALL: 'Mọi chuyến', DOMESTIC: 'Chuyến nội địa', INTERNATIONAL: 'Chuyến quốc tế' }
const dateFormat = new Intl.DateTimeFormat('vi-VN', { timeZone: 'UTC', dateStyle: 'short' })
function effectiveDate(value: string) {
  const time = Date.parse(value)
  return Number.isFinite(time) ? dateFormat.format(time) : 'Chưa xác định'
}

export function CrmRegulationDocuments({ cruiseId, refreshKey, canEdit, onChanged, anchorId }: {
  cruiseId: string; refreshKey: string; canEdit: boolean; onChanged: () => void; anchorId?: string
}) {
  const key = `crm-regulation-documents:${cruiseId}`
  const query = useReadQuery(`${key}:${refreshKey}`, useCallback(signal => crmV3Api.regulations(cruiseId, signal), [cruiseId]), key)
  const [editor, setEditor] = useState<RegulationDocuments | null>(null)
  const [saved, setSaved] = useState(false)
  const data = query.data
  const writable = canEdit && !query.stale

  return <Panel id={anchorId} title="Quy định áp dụng">
    <div className={styles.section}>
      <CrmReadFeedback query={query} label="quy định áp dụng" />
      {saved && <p role="status">Đã lưu quy định riêng và cập nhật danh sách văn bản áp dụng.</p>}
      {data && <>
        <section className={styles.section} aria-label="Quy định riêng của chuyến">
          <div className={styles.head}><h3>Quy định riêng của chuyến</h3>
            {writable && <Button tone="secondary" onClick={() => { setEditor(data); setSaved(false) }}>
              {data.privateContent ? 'Chỉnh sửa quy định riêng' : 'Nhập quy định riêng'}
            </Button>}
          </div>
          {!canEdit && <p className={styles.muted}>Quy định riêng hiện chỉ được xem.</p>}
          <p className={styles.text}>{data.privateContent || 'Chưa có nội dung riêng.'}</p>
          {data.privateRevision > 0 && <p className={styles.muted}>Phiên bản {data.privateRevision}</p>}
        </section>
        <section aria-label="Văn bản do Quản lý vận hành phát hành">
          <h3>Văn bản do Quản lý vận hành phát hành</h3>
          {data.documents.length ? data.documents.map(doc => <details key={doc.id}>
            <summary>{doc.titleVi}</summary>
            <p className={styles.muted}>Phiên bản {doc.version} · {scopeLabels[doc.scope] ?? 'Chưa xác định phạm vi'} · Hiệu lực từ {effectiveDate(doc.effectiveFrom)}
              {doc.effectiveTo ? ` đến trước ${effectiveDate(doc.effectiveTo)}` : ''}</p>
            <p className={styles.text}>{doc.contentVi}</p>
          </details>) : <Empty title="Chưa có văn bản chung được ghi nhận cho chuyến" />}
        </section>
      </>}
    </div>
    {editor && <CrmRevisionEditor title="Chỉnh sửa quy định riêng" initial={{ content: editor.privateContent ?? '' }}
      revision={editor.privateRevision} latestRevision={data?.privateRevision} writable={writable}
      review={data && <details><summary>Xem nội dung riêng đang lưu</summary><p className={styles.text}>{data.privateContent || 'Chưa có nội dung riêng.'}</p></details>}
      onClose={() => setEditor(null)} onRead={query.retry} onSaved={() => { setSaved(true); onChanged() }}
      validate={values => {
        const content = values.content
        const error = content.length > 100000 ? 'Nhập tối đa 100.000 ký tự.'
          : Array.from(content).some(char => '<[&'.includes(char) || (/\p{Cc}/u.test(char) && !'\n\r\t'.includes(char)))
            ? 'Chỉ nhập văn bản. Bỏ mã HTML, ký tự điều khiển và liên kết Markdown.' : ''
        return error ? { content: error } as Record<string, string> : {}
      }}
      save={(values, revision) => crmV3Api.saveRegulations(cruiseId, revision, values.content)}>
      {fields => <div className={styles.block}><CrmTextField fields={fields} name="content" label="Nội dung quy định riêng"
        maxLength={100000} multiline hint="Tối đa 100.000 ký tự. Có thể để trống nội dung riêng." /></div>}
    </CrmRevisionEditor>}
  </Panel>
}

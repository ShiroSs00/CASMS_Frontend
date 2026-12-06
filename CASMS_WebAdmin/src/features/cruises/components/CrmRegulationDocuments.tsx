import { useEffect, useRef, useState } from 'react'
import { ApiError } from '@/shared/api'
import { formatRegulationValue, regulationStatusLabels, regulationTypeLabels, type SharedRegulationStatus, type SharedRegulationType } from '@/shared/i18n/regulation-labels'
import { Badge, Button, DataTable, Empty, Notice, Panel, SafeMarkdown } from '@/shared/ui'
import { crmV3Api, type CrmRead, type RegulationDocument, type RegulationDocuments } from '../api/crm-v3-api'
import {
  cruiseRegulationErrorMessage,
  formatEffectivePeriod,
  HISTORICAL_UNAVAILABLE_CRM_COPY,
  REGULATION_SCOPE_LABELS,
  selectCruiseRegulationSource,
  validatePrivateRegulationContent,
  type ResolvedDocumentVersions,
  type StructuredOperationalRule,
  type SubmittedRegulationSnapshot,
} from '../model/cruise-regulation-evidence'
import { CrmReadFeedback, CrmRevisionEditor, CrmTextField } from './CrmEconomics'
import crmStyles from './CrmV3.module.css'
import styles from './CrmRegulationDocuments.module.css'

function useCompactContainer(threshold = 640) {
  const ref = useRef<HTMLDivElement | null>(null)
  const [compact, setCompact] = useState(false)

  useEffect(() => {
    const node = ref.current
    if (!node) return
    const update = () => setCompact(node.clientWidth > 0 && node.clientWidth <= threshold)
    update()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(update)
    observer.observe(node)
    return () => observer.disconnect()
  }, [threshold])

  return { ref, compact }
}

function DocumentCard({ doc, defaultOpen = false, badgeLabel }: {
  doc: RegulationDocument
  defaultOpen?: boolean
  badgeLabel?: string
}) {
  return (
    <article className={styles.docCard}>
      <details className={styles.docDetails} open={defaultOpen}>
        <summary className={styles.docSummary}>
          <div className={styles.docTitleRow}>
            <span className={styles.docTitle}>{doc.titleVi}</span>
            {badgeLabel && <Badge label={badgeLabel} tone="info" />}
          </div>
          <div className={styles.docMeta}>
            {doc.documentCode && <span className={styles.docCode}>{doc.documentCode}</span>}
            <span>Phiên bản {doc.version}</span>
            <span>{REGULATION_SCOPE_LABELS[doc.scope] ?? 'Chưa xác định phạm vi'}</span>
            <span>{formatEffectivePeriod(doc.effectiveFrom, doc.effectiveTo)}</span>
          </div>
        </summary>
        <div className={styles.docBody}>
          <SafeMarkdown content={doc.contentVi} emptyLabel="Văn bản chưa có nội dung." />
        </div>
      </details>
    </article>
  )
}

function StructuredRulesBlock({ rules, compact }: { rules: StructuredOperationalRule[]; compact: boolean }) {
  if (!rules.length) return null
  const scopeLabel = (rule: StructuredOperationalRule) =>
    rule.owningCruiseId ? 'Riêng chuyến này'
      : rule.scope === 'GLOBAL' ? 'Toàn hệ thống'
        : rule.scope === 'SHIP' ? 'Theo tàu'
          : 'Được gán cho chuyến'

  return (
    <section className={styles.sectionBlock} aria-label="Quy tắc vận hành có cấu trúc">
      <div className={styles.sectionHeader}>
        <h3>C. Quy tắc vận hành có cấu trúc</h3>
        <Badge label={`${rules.length} quy tắc`} tone="neutral" />
      </div>
      <p className={styles.sectionSub}>
        Bằng chứng quy tắc vận hành có cấu trúc trong hồ sơ đã lưu (tách biệt với văn bản chính sách Markdown).
      </p>
      {compact ? (
        <div className={styles.ruleCards}>
          {rules.map(rule => (
            <article key={rule.id} className={styles.ruleCard}>
              <div className={styles.ruleCardHead}>
                <strong>{rule.name}</strong>
                <Badge
                  label={regulationStatusLabels[rule.status as SharedRegulationStatus] ?? 'Chưa xác định'}
                  tone="neutral"
                />
              </div>
              <div className={styles.ruleCardMeta}>
                <span>Loại: {regulationTypeLabels[rule.regulationType as SharedRegulationType] ?? 'Chưa xác định loại'}</span>
                <span>Giá trị: {formatRegulationValue(rule.value, rule.unit)}</span>
                <span>Phạm vi: {scopeLabel(rule)}</span>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <DataTable label="Quy tắc vận hành có cấu trúc trong hồ sơ" headers={['Quy tắc', 'Loại', 'Giá trị', 'Phạm vi', 'Trạng thái']}>
          {rules.map(rule => (
            <tr key={rule.id}>
              <th scope="row">{rule.name}</th>
              <td>{regulationTypeLabels[rule.regulationType as SharedRegulationType] ?? 'Chưa xác định loại'}</td>
              <td>{formatRegulationValue(rule.value, rule.unit)}</td>
              <td>{scopeLabel(rule)}</td>
              <td>{regulationStatusLabels[rule.status as SharedRegulationStatus] ?? 'Chưa xác định trạng thái'}</td>
            </tr>
          ))}
        </DataTable>
      )}
    </section>
  )
}

function SubmittedEvidenceBlocks({
  snapshot,
  resolution,
  compact,
  contextLabel,
}: {
  snapshot: SubmittedRegulationSnapshot
  resolution: ResolvedDocumentVersions
  compact: boolean
  contextLabel: string
}) {
  return (
    <>
      <section className={styles.sectionBlock} aria-label="Văn bản chính sách chung trong hồ sơ đã lưu">
        <div className={styles.sectionHeader}>
          <h3>A. Văn bản chính sách chung</h3>
          <Badge label={`${resolution.total} tham chiếu`} tone="info" />
        </div>
        <p className={styles.sectionSub}>{contextLabel}</p>
        {resolution.total === 0 ? (
          <Empty title="Hồ sơ đã lưu không ghi nhận văn bản chính sách chung nào" />
        ) : (
          <>
            <div className={styles.summaryStrip} role="status">
              <span>Tổng tham chiếu: <strong>{resolution.total}</strong></span>
              <span>Đã đối chiếu đúng phiên bản: <strong>{resolution.resolved.length}</strong></span>
              <span>Chưa đọc lại được: <strong>{resolution.unresolvedIds.length}</strong></span>
            </div>
            {resolution.resolved.length > 0 && (
              <div className={styles.docList}>
                {resolution.resolved.map((doc, idx) => (
                  <DocumentCard
                    key={doc.id}
                    doc={doc}
                    defaultOpen={idx === 0}
                    badgeLabel="Đúng phiên bản đã lưu"
                  />
                ))}
              </div>
            )}
            {resolution.unresolvedIds.length > 0 && (
              <Notice tone="warning" title={HISTORICAL_UNAVAILABLE_CRM_COPY}>
                <p>
                  {resolution.unresolvedIds.length} / {resolution.total} phiên bản văn bản trong hồ sơ đã lưu không còn nằm trong danh sách văn bản hiện hành của chuyến và không thể đọc trực tiếp bằng quyền Quản lý lịch trình.
                </p>
              </Notice>
            )}
          </>
        )}
      </section>

      <section className={styles.sectionBlock} aria-label="Quy định riêng chuyến trong hồ sơ đã lưu">
        <div className={styles.sectionHeader}>
          <h3>B. Quy định riêng của chuyến</h3>
          {snapshot.privateRegulation.state === 'present' && (
            <Badge label={`Phiên bản ${snapshot.privateRegulation.revision}`} tone="neutral" />
          )}
        </div>
        <div className={styles.privateBox}>
          {snapshot.privateRegulation.state === 'present' ? (
            <SafeMarkdown
              content={snapshot.privateRegulation.content}
              emptyLabel="Hồ sơ không có nội dung quy định riêng."
            />
          ) : (
            <p className={styles.sectionSub}>Hồ sơ đã lưu không ghi nhận nội dung quy định riêng.</p>
          )}
        </div>
      </section>

      {snapshot.structuredRules.state === 'present' && snapshot.structuredRules.rows.length > 0 && (
        <StructuredRulesBlock rules={snapshot.structuredRules.rows} compact={compact} />
      )}
    </>
  )
}

export function CrmRegulationDocuments({
  cruiseId,
  query,
  canRead = true,
  canEdit,
  planStatus,
  submittedSnapshot,
  submittedRevision,
  historical = false,
  onChanged,
  anchorId,
}: {
  cruiseId: string
  query: CrmRead<RegulationDocuments>
  canRead?: boolean
  canEdit: boolean
  planStatus?: string | null
  submittedSnapshot?: unknown
  submittedRevision?: number | null
  historical?: boolean
  onChanged: () => void
  anchorId?: string
}) {
  const { ref, compact } = useCompactContainer(640)
  const [editor, setEditor] = useState<RegulationDocuments | null>(null)
  const [editorTab, setEditorTab] = useState<'edit' | 'preview'>('edit')
  const [saved, setSaved] = useState(false)
  const data = query.data

  const evidence = selectCruiseRegulationSource({
    planStatus,
    historical,
    currentDocs: data,
    submittedSnapshot,
    submittedRevision,
  })

  const writable = canEdit && !evidence.readOnly && !query.stale && Boolean(data)

  return (
    <Panel id={anchorId} title="Quy định chuyến khởi hành">
      <div ref={ref} className={styles.workspace}>
        <section className={styles.contextBar} aria-label="Ngữ cảnh nguồn quy định">
          <div className={styles.contextHead}>
            <h2>{evidence.heading}</h2>
            <Badge label={evidence.badgeLabel} tone={evidence.badgeTone} />
          </div>
          <p className={styles.contextNote}>{evidence.contextNote}</p>
        </section>

        {saved && (
          <Notice tone="success" title="Đã lưu quy định riêng">
            <p>Đã lưu quy định riêng và đồng bộ danh sách văn bản chính sách chung áp dụng cho chuyến.</p>
          </Notice>
        )}

        {evidence.mode === 'unavailable' && (
          <Notice tone="warning" title={evidence.heading}>
            <p>{evidence.contextNote}</p>
          </Notice>
        )}

        {evidence.mode === 'preparing' && (
          <>
            {!canRead ? (
              <Notice tone="info" title="Chưa có quyền xem văn bản quy định">
                <p>Tài khoản hiện tại chưa có quyền đọc văn bản quy định theo chuyến.</p>
              </Notice>
            ) : (
              <CrmReadFeedback query={query} label="quy định áp dụng" />
            )}

            {data && (
              <>
                <section className={styles.sectionBlock} aria-label="Văn bản chính sách chung">
                  <div className={styles.sectionHeader}>
                    <h3>A. Văn bản chính sách chung</h3>
                    <Badge label={`${data.documents.length} văn bản`} tone="info" />
                  </div>
                  <p className={styles.sectionSub}>
                    Văn bản do Quản lý vận hành phát hành, áp dụng theo phạm vi chuyến. Nội dung chỉ xem tại đây.
                  </p>
                  {data.documents.length > 0 ? (
                    <div className={styles.docList}>
                      {data.documents.map((doc, idx) => (
                        <DocumentCard key={doc.id} doc={doc} defaultOpen={idx === 0} />
                      ))}
                    </div>
                  ) : (
                    <Empty title="Chưa có văn bản chính sách chung được ghi nhận cho chuyến" />
                  )}
                </section>

                <section className={styles.sectionBlock} aria-label="Quy định riêng của chuyến">
                  <div className={styles.sectionHeader}>
                    <h3>B. Quy định riêng của chuyến</h3>
                    {writable && (
                      <Button
                        tone="secondary"
                        size="compact"
                        onClick={() => {
                          setEditor(data)
                          setEditorTab('edit')
                          setSaved(false)
                        }}
                      >
                        {data.privateContent ? 'Chỉnh sửa quy định riêng' : 'Nhập quy định riêng'}
                      </Button>
                    )}
                  </div>
                  {!writable && (
                    <p className={styles.sectionSub}>Quy định riêng hiện ở chế độ chỉ xem.</p>
                  )}
                  <div className={styles.privateBox}>
                    <div className={styles.privateMeta}>
                      <span>{data.privateRevision > 0 ? `Phiên bản ${data.privateRevision}` : 'Chưa có phiên bản lưu'}</span>
                      <span>Định dạng: Markdown văn bản thuần</span>
                    </div>
                    <SafeMarkdown
                      content={data.privateContent}
                      emptyLabel="Chưa có nội dung quy định riêng."
                    />
                  </div>
                </section>
              </>
            )}

            {evidence.previousSubmitted && (
              <section className={styles.comparisonBox} aria-label="Đối chiếu bản đã trình trước đó">
                <details open>
                  <summary className={styles.comparisonSummary}>
                    Đối chiếu bản đã trình trước đó
                    {evidence.previousSubmitted.revision != null ? ` (Bản #${evidence.previousSubmitted.revision} · Chỉ xem)` : ' (Chỉ xem)'}
                  </summary>
                  <div className={styles.comparisonBody}>
                    <SubmittedEvidenceBlocks
                      snapshot={evidence.previousSubmitted.snapshot}
                      resolution={evidence.previousSubmitted.resolution}
                      compact={compact}
                      contextLabel="Văn bản chính sách chung đã ghi nhận trong lần trình trước đó (chỉ xem để đối chiếu khi bổ sung)."
                    />
                  </div>
                </details>
              </section>
            )}
          </>
        )}

        {(evidence.mode === 'submitted' || evidence.mode === 'approved' || evidence.mode === 'historical')
          && evidence.submitted
          && evidence.submittedResolution && (
          <SubmittedEvidenceBlocks
            snapshot={evidence.submitted}
            resolution={evidence.submittedResolution}
            compact={compact}
            contextLabel="Văn bản chính sách chung được đối chiếu đúng mã phiên bản đã ghi nhận trong bản hồ sơ."
          />
        )}
      </div>

      {editor && (
        <CrmRevisionEditor
          title="Chỉnh sửa quy định riêng của chuyến"
          initial={{ content: editor.privateContent ?? '' }}
          revision={editor.privateRevision}
          latestRevision={data?.privateRevision}
          writable={writable}
          review={data && (
            <details>
              <summary>Xem nội dung riêng đang lưu trên hệ thống</summary>
              <SafeMarkdown content={data.privateContent} emptyLabel="Chưa có nội dung riêng." />
            </details>
          )}
          onClose={() => setEditor(null)}
          onRead={query.retry}
          onSaved={() => {
            setSaved(true)
            onChanged()
          }}
          validate={values => {
            const error = validatePrivateRegulationContent(values.content)
            return (error ? { content: error } : {}) as Record<string, string>
          }}
          save={async (values, revision) => {
            try {
              return await crmV3Api.saveRegulations(cruiseId, revision, values.content)
            } catch (cause) {
              if (cause instanceof ApiError) {
                throw new ApiError(cruiseRegulationErrorMessage(cause), cause.status, cause.code, cause.details)
              }
              throw cause
            }
          }}
        >
          {fields => (
            <div className={crmStyles.block}>
              <div className={styles.workspace}>
                <Notice tone="info" title="Lưu ý đồng bộ văn bản chung">
                  <p>
                    Khi lưu quy định riêng, máy chủ cũng cập nhật lại danh sách văn bản chính sách chung đang có hiệu lực cho chuyến theo phạm vi hiện tại.
                  </p>
                </Notice>
                <div className={styles.editorToolbar}>
                  <div className={styles.modeGroup} role="group" aria-label="Chế độ soạn thảo quy định riêng">
                    <button
                      type="button"
                      className={styles.modeBtn}
                      aria-pressed={editorTab === 'edit'}
                      onClick={() => setEditorTab('edit')}
                    >
                      Soạn thảo
                    </button>
                    <button
                      type="button"
                      className={styles.modeBtn}
                      aria-pressed={editorTab === 'preview'}
                      onClick={() => setEditorTab('preview')}
                    >
                      Xem trước
                    </button>
                  </div>
                  <span className={styles.charCount}>
                    {(fields.values.content ?? '').length.toLocaleString('vi-VN')} / 100.000 ký tự
                  </span>
                </div>
                {editorTab === 'edit' ? (
                  <CrmTextField
                    fields={fields}
                    name="content"
                    label="Nội dung quy định riêng"
                    maxLength={100000}
                    multiline
                    hint="Hỗ trợ Markdown văn bản thuần (tiêu đề #, danh sách, **in đậm**, *in nghiêng*). Không dùng HTML, ký tự & hoặc liên kết Markdown."
                  />
                ) : (
                  <div className={styles.previewFrame} aria-label="Xem trước quy định riêng">
                    <SafeMarkdown
                      content={fields.values.content}
                      emptyLabel="Chưa có nội dung quy định riêng để xem trước."
                    />
                  </div>
                )}
              </div>
            </div>
          )}
        </CrmRevisionEditor>
      )}
    </Panel>
  )
}

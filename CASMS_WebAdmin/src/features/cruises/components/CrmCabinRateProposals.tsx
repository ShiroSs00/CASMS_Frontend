import { useCallback, useState } from 'react'
import { useReadQuery } from '@/shared/api'
import { cabinTypeLabel } from '@/shared/i18n/business-copy'
import { Button, DataTable, Empty, Notice, Panel, RecordFacts } from '@/shared/ui'
import { crmV3Api, type CabinProposal } from '../api/crm-v3-api'
import { decimalText, formatDecimal, formatMoney, readDecimalInput } from '../model/crm-v3-economics'
import { CrmReadFeedback, CrmRevisionEditor, CrmTextField, type SharedQuery } from './CrmEconomics'
import styles from './CrmV3.module.css'

export function CrmCabinRateProposals({ cruiseId, refreshKey, canEdit, onChanged, anchorId, providedQuery }: {
  cruiseId: string; refreshKey: string; canEdit: boolean; onChanged: () => void; anchorId?: string
  providedQuery?: SharedQuery<CabinProposal[]>
}) {
  const key = `crm-cabin-rates:${cruiseId}`
  const fallback = useReadQuery(
    `${key}:${refreshKey}:${Boolean(providedQuery)}`,
    useCallback(signal => (providedQuery ? Promise.resolve(null) : crmV3Api.cabinProposals(cruiseId, signal)), [cruiseId, providedQuery]),
    key,
  )
  const query = providedQuery ?? fallback
  const [editor, setEditor] = useState<CabinProposal | null>(null)
  const [saved, setSaved] = useState(false)
  const current = query.data?.find(row => row.cabinType === editor?.cabinType)
  const canEditRows = canEdit && !query.stale

  return <Panel id={anchorId} title="Giá phòng đề xuất">
    <div className={styles.section}>
      <p className={styles.muted}>Giá tham chiếu tính theo phòng mỗi đêm. Giá đề xuất áp dụng cho một phòng cả chuyến. Có thể giữ giá tham chiếu nếu phù hợp.</p>
      {saved && <p role="status">Đã lưu đề xuất giá phòng.</p>}
      {!canEdit && <p className={styles.muted}>Hồ sơ hiện chỉ cho phép xem giá phòng.</p>}
      <CrmReadFeedback query={query} label="giá phòng" />
      {query.data?.some(row => row.stale) && <Notice title="Có giá phòng cần rà soát" tone="warning">
        Tàu, số đêm hoặc giá tham chiếu đã thay đổi. Đối chiếu căn cứ hiện tại trước khi lưu lại đề xuất.
      </Notice>}
      {query.data && (query.data.length ? <DataTable label="Giá theo loại phòng" numericColumns={[1, 2, 3, 4, 5]}
        headers={['Loại phòng và căn cứ', 'Số đêm', 'Tham chiếu / đêm', 'Tham chiếu / chuyến', 'Đề xuất / chuyến', 'Điều chỉnh', 'Trạng thái', 'Thao tác']}>
        {query.data.map(row => <tr key={row.cabinType}>
          <th scope="row">{cabinTypeLabel(row.cabinType)}{row.sourceNote && <p className={styles.text}>{row.sourceNote}</p>}</th>
          <td>{formatDecimal(row.nights)}</td><td>{formatMoney(row.nightlyAmountVnd)}</td><td>{formatMoney(row.proposedRoomAmountVnd)}</td>
          <td>{formatMoney(row.enteredRoomAmountVnd)}{row.reason && <p className={styles.text}>{row.reason}</p>}</td>
          <td>{formatDecimal(row.adjustmentPercent, '%')}</td>
          <td>{row.stale ? 'Cần rà soát' : row.proposedRoomAmountVnd == null ? 'Thiếu căn cứ giá' : row.enteredRoomAmountVnd == null ? 'Dùng giá tham chiếu' : 'Đã lưu đề xuất'}
            {row.enteredRoomAmountVnd != null && <p>Phiên bản {row.revision}</p>}</td>
          <td>{canEditRows && row.proposedRoomAmountVnd != null && <Button tone="text" size="compact"
            aria-label={`Chỉnh giá phòng ${cabinTypeLabel(row.cabinType)}`} onClick={() => { setSaved(false); setEditor(row) }}>
            {row.stale ? 'Rà soát' : 'Chỉnh giá'}
          </Button>}</td>
        </tr>)}
      </DataTable> : <Empty title="Chưa có loại phòng để lập giá" />)}
    </div>
    {editor && <CrmRevisionEditor title={`Giá phòng ${cabinTypeLabel(editor.cabinType)}`}
      initial={{ amount: decimalText(editor.enteredRoomAmountVnd ?? editor.proposedRoomAmountVnd), reason: editor.reason ?? '' }}
      revision={editor.revision} latestRevision={current?.revision}
      latestBasis={current && JSON.stringify([current.nights, current.nightlyAmountVnd, current.proposedRoomAmountVnd, current.stale])}
      writable={canEditRows && current?.proposedRoomAmountVnd != null}
      review={current && <RecordFacts entries={[
        ['Giá tham chiếu hiện tại cho cả chuyến', formatMoney(current.proposedRoomAmountVnd)],
        ['Giá đề xuất đang lưu', formatMoney(current.enteredRoomAmountVnd)],
        ['Lý do đang lưu', current.reason || 'Chưa nhập'],
      ]} />}
      onClose={() => setEditor(null)} onRead={query.retry} onSaved={() => { setSaved(true); onChanged() }}
      validate={values => {
        const amount = readDecimalInput(values.amount, 19, 0)
        if (!amount) return { amount: 'Nhập số tiền VND nguyên dương, tối đa 19 chữ số.' } as Record<string, string>
        const reference = decimalText(current?.proposedRoomAmountVnd).replace(/\.0+$/, '')
        if (reference && amount !== reference && !values.reason.trim()) return { reason: 'Nhập lý do điều chỉnh so với giá tham chiếu.' } as Record<string, string>
        return {}
      }}
      save={(values, expectedRevision) => crmV3Api.saveCabinProposal(cruiseId, editor.cabinType, {
        expectedRevision, enteredRoomAmountVnd: values.amount.trim(), reason: values.reason.trim(),
      })}>
      {fields => <>
        <div className={styles.block}><p>Giá tham chiếu hiện tại cho cả chuyến: {formatMoney(current?.proposedRoomAmountVnd)}</p></div>
        <CrmTextField fields={fields} name="amount" label="Giá đề xuất mỗi phòng cho cả chuyến (VND)" maxLength={19} inputMode="numeric" />
        <div className={styles.block}><CrmTextField fields={fields} name="reason" label="Lý do điều chỉnh" maxLength={2000} multiline /></div>
      </>}
    </CrmRevisionEditor>}
  </Panel>
}

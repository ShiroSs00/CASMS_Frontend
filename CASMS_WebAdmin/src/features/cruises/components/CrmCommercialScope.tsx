import type { SaleScope } from '../model/crm-commercial-scope'
import { saleScopeLabels } from '../model/crm-commercial-scope'
import styles from './CrmV3.module.css'

export function CrmCommercialScope({ value, onChange, locked, cabinAvailable, reason }: {
  value: SaleScope; onChange: (value: SaleScope) => void; locked: boolean; cabinAvailable: boolean; reason?: string
}) {
  return <fieldset className={styles.scope} id="crm-commercial-scope" aria-describedby="crm-commercial-status" disabled={locked}>
    <legend>Phương án thương mại</legend>
    <label><input type="radio" name="crm-sale-scope" value="WHOLE_CRUISE" checked={value === 'WHOLE_CRUISE'}
      onChange={() => onChange('WHOLE_CRUISE')} />{saleScopeLabels.WHOLE_CRUISE}</label>
    <label><input type="radio" name="crm-sale-scope" value="CABIN_ONLY" checked={value === 'CABIN_ONLY'}
      disabled={!cabinAvailable} onChange={() => onChange('CABIN_ONLY')} />{saleScopeLabels.CABIN_ONLY}</label>
    <p id="crm-commercial-status" className={styles.muted}>
      {reason ?? 'Lựa chọn đang chuẩn bị. Hệ thống ghi nhận phương án khi gửi hồ sơ thành công.'}
    </p>
  </fieldset>
}

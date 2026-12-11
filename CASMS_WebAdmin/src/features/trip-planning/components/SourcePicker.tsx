import { CatalogPicker, type CatalogPickerProps } from '@/shared/ui/CatalogPicker'
import styles from '../Planning.module.css'

/** Keep the planner layout hooks while sharing selection and recovery behavior. */
export function SourcePicker(props: CatalogPickerProps) {
  const portColumns = props.portLayout && props.onSearch
  return <CatalogPicker {...props} className={`${styles.sourcePicker} ${portColumns ? styles.portPicker : ''}`} />
}

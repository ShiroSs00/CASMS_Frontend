import { ProgramOperationsPage } from '@/features/activities'
import { shoreExcursionApi } from '@/features/shore-excursions'

export function ProgramOperationsRoute() {
  return <ProgramOperationsPage fetchExcursions={(signal) => shoreExcursionApi.list({}, signal)} />
}

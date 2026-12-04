import { useParams } from 'react-router'
import { useCruiseRegulationWriteAccess } from '@/features/cruises'
import { CruiseRegulationsPage } from '@/features/regulations'

export function CrmCruiseRegulationsRoute() {
  const { cruiseId = '' } = useParams()
  const writeAllowed = useCruiseRegulationWriteAccess(cruiseId)
  return <CruiseRegulationsPage writeAllowed={writeAllowed} />
}

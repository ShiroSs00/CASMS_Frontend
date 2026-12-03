import { RegistrationPanel } from '@/features/activities'
import { ShoreExcursionDetailPage } from '@/features/shore-excursions'
import { ExcursionTourGroupsPanel } from '@/features/tour-groups'

export function ShoreExcursionDetailRoute() {
  return (
    <ShoreExcursionDetailPage
      renderRegistrations={({ mode, context }) => (
        <RegistrationPanel key={`${context.id}:${context.status}:${mode}`} mode={mode} context={context} />
      )}
      renderTourGroups={({ excursionId, returnTo }) => (
        <ExcursionTourGroupsPanel excursionId={excursionId} returnTo={returnTo} />
      )}
    />
  )
}

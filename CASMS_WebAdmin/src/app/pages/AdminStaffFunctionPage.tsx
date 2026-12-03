import { useParams } from 'react-router'
import { PageHeader } from '@/shared/ui'
import { AdminShell } from '@/shared/ui/admin-shell'
import { CheckinDesk, FinanceBookingsPage, PassengerCheckinActions } from '@/features/booking'
import { useSessionAccess } from '@/shared/auth'
import { DepartureManifestWorkspace } from '@/domain/cruise-manifest'
import { CruiseOperations } from '@/features/cruises'

export function AdminStaffFunctionPage({ area: propArea }: { area?: 'checkin' | 'finance' } = {}) {
  const { area: paramArea } = useParams()
  const area = propArea ?? paramArea
  const access = useSessionAccess()
  if (area === 'finance') return <FinanceBookingsPage />
  if (area === 'checkin' && access.roles.includes('BOOKING_AGENT') && !access.has('CRUISE_MANIFEST_READ')) {
    return <AdminShell><PageHeader title="Check-in" /><CheckinDesk /></AdminShell>
  }
  return (
    <AdminShell>
      <PageHeader title="Check-in" />
      <DepartureManifestWorkspace
        renderCheckin={(person, onChanged, cruiseId) => (
          <PassengerCheckinActions
            key={person.bookingPassengerId}
            passengerId={person.bookingPassengerId}
            fullName={person.fullName}
            bookingStatus={person.bookingStatus}
            bookingReference={person.bookingCode}
            cruiseId={cruiseId}
            cabinNumber={person.cabinNumber}
            initialStatus={person.checkinStatus}
            onChanged={onChanged}
          />
        )}
        renderDeparture={cruiseId => <CruiseOperations key={cruiseId} cruiseId={cruiseId} view="guidance" />}
      />
    </AdminShell>
  )
}

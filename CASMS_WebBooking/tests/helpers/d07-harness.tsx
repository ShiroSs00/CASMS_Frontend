import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { setSessionAccess } from '../../src/shared/auth/session-access'
import { setApiAccessToken } from '../../src/shared/api/client'
import '../../src/styles/fonts.css'
import '../../src/styles/tokens.css'
import '../../src/styles/reset.css'
import '../../src/styles/global.css'
// Isolated component fixture. Never imported by a production entry point.
import { OnlineCheckinPanel } from '../../src/features/booking/components/OnlineCheckinPanel'
import { PassengerServiceRequestsPanel } from '../../src/features/booking/components/PassengerServiceRequestsPanel'
import type { BookingDetail } from '../../src/features/booking/api/real-booking-api'
setSessionAccess({ status: 'ready', userId: 'fixture-passenger', roles: ['PASSENGER'], permissions: ['CHECKIN_READ', 'CHECKIN_CREATE', 'CHECKIN_UPDATE', 'SERVICE_REQUEST_READ', 'SERVICE_REQUEST_CREATE', 'SERVICE_REQUEST_UPDATE', 'SERVICE_REQUEST_CANCEL'], error: '' })
setApiAccessToken('fixture-only')
const booking = {
  bookingId: 'booking-a', cruiseId: 'cruise-a', bookingReference: 'D07-FIXTURE', cruiseName: 'Chuyến đi kiểm thử', bookingStatus: 'Confirmed', contractStatus: 'Accepted', fullyPaid: true, outstandingBalance: 0,
  departureDatetime: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  passengers: [{ bookingPassengerId: 'passenger-a', fullName: 'Nguyễn An', participationStatus: 'Active', cabinId: null, cabinNumber: null, cabinSelectionMode: 'CATEGORY_HOLD' }, { bookingPassengerId: 'passenger-b', fullName: 'Trần Bình', participationStatus: 'Active', cabinId: 'cabin-b', cabinNumber: 'B201', cabinSelectionMode: 'PHYSICAL_CABIN' }],
} as BookingDetail
function Harness() {
  const [current, select] = useState(booking)
  Object.assign(window, { d07: {
    select: (bookingId: string) => select({ ...booking, bookingId }),
    selectCruise: (cruiseId: string) => select({ ...booking, cruiseId }),
    switchUser: (userId: string | null) => {
      setApiAccessToken(userId ? 'fixture-only' : null)
      setSessionAccess({ status: userId ? 'ready' : 'anonymous', userId, roles: userId ? ['PASSENGER'] : [], permissions: userId ? ['CHECKIN_READ', 'CHECKIN_CREATE', 'CHECKIN_UPDATE', 'SERVICE_REQUEST_READ', 'SERVICE_REQUEST_CREATE', 'SERVICE_REQUEST_UPDATE', 'SERVICE_REQUEST_CANCEL'] : [], error: '' })
    },
  } })
  return <BrowserRouter><main style={{ padding: 24, maxWidth: 1100, margin: 'auto' }}><h1>D07 · Chuyến đi kiểm thử</h1>{new URLSearchParams(location.search).has('services') ? <PassengerServiceRequestsPanel booking={current} /> : <OnlineCheckinPanel booking={current} />}</main></BrowserRouter>
}
createRoot(document.getElementById('root')!).render(<Harness />)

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
import { OnboardSettlement } from '../../src/features/booking/components/OnboardSettlement'
import { PassengerCheckinActions } from '../../src/features/booking/pages/CheckinDesk'
const permissions = ['PAYMENT_READ', 'SETTLEMENT_PROCESS', 'CHECKIN_READ', 'CHECKIN_CREATE', 'CHECKIN_UPDATE']
setSessionAccess({ status: 'ready', userId: 'fixture-finance', roles: ['FINANCE_OFFICER', 'BOOKING_AGENT'], permissions, error: '' })
setApiAccessToken('fixture-only')
function Harness() {
  const [bookingId, select] = useState('booking-a')
  Object.assign(window, { d07: { select, deny: () => setSessionAccess({ status: 'ready', userId: 'fixture-other', roles: ['PASSENGER'], permissions: [], error: '' }) } })
  const checkin = new URLSearchParams(location.search).has('checkin')
  return <BrowserRouter><main className="admin" style={{ padding: 24 }}><h1>D07 · Chuyến đi kiểm thử · {bookingId}</h1>{checkin
    ? <PassengerCheckinActions passengerId={bookingId === 'booking-a' ? 'passenger-a' : 'passenger-b'} fullName={bookingId === 'booking-a' ? 'Nguyễn An' : 'Trần Bình'} bookingId={bookingId} cruiseId="cruise-a" bookingStatus="Confirmed" participationStatus="Active" cabinNumber={null} />
    : <OnboardSettlement bookingId={bookingId} />}</main></BrowserRouter>
}
createRoot(document.getElementById('root')!).render(<Harness />)

// Isolated real-component fixture; all network data is synthetic.
import React, {useState} from 'react'
import {createRoot} from 'react-dom/client'
import {createMemoryRouter,RouterProvider} from 'react-router'
import {setSessionAccess} from '../../src/shared/auth'
import {setApiAccessToken} from '../../src/shared/api'
import {PublicBookingRecord} from '../../src/features/booking/components/PublicBookingRecord'
import {BookingPaymentActionCard} from '../../src/features/booking/components/BookingPaymentActionCard'
import type {BookingDetail} from '../../src/features/booking/api/real-booking-api'
import {vietQrAttemptStorage} from '../../src/features/booking/api/sepay-payment-api'
import '../../src/styles/fonts.css'
import '../../src/styles/tokens.css'
import '../../src/styles/reset.css'
import '../../src/styles/global.css'
setApiAccessToken('synthetic-test-token')
setSessionAccess({status:'ready',userId:'u1',roles:['PASSENGER'],permissions:['BOOKING_READ','PAYMENT_READ'],error:''})
const mode=new URLSearchParams(location.search).get('mode')??'unpaid'
const cancelled=mode==='cancelled',paid=mode==='paid',expired=mode==='expired'
const booking:BookingDetail={bookingId:'b1',bookingReference:'BP09-TEST',cruiseId:'c1',cruiseCode:'CR-TEST',cruiseName:'Hải trình OceVie',bookingStatus:cancelled?'Cancelled':mode==='confirmed'?'Confirmed':'Draft',currency:'VND',agreedFareAmount:2000000,requiredDepositAmount:500000,totalPaidAmount:paid?2000000:cancelled?500000:0,outstandingBalance:paid||cancelled?0:2000000,collectibleOutstanding:paid||cancelled||expired?0:2000000,grossCollectedAmount:cancelled?1000000:paid?2000000:0,completedRefundAmount:cancelled?500000:0,fullyPaid:paid,holdExpiresAt:expired?'2000-01-01T00:00:00Z':mode==='live'?new Date(Date.now()+1800).toISOString():'2099-01-01T00:00:00Z',contractStatus:cancelled?'Cancelled':'Draft',contractReference:'CTR-BP09',contractSigningInstructions:null,paymentPlan:'STAGES',finalPaymentDueAt:null,departureDatetime:'2099-06-01T00:00:00Z',returnDatetime:'2099-06-04T00:00:00Z',cancellationReason:cancelled?'Theo yêu cầu của khách':null,passengers:[],installments:[{sequenceNo:1,requiredAmount:1000000,currency:'VND',dueAt:'2099-01-01T00:00:00Z',status:cancelled?'Cancelled':'Scheduled',installmentType:'Deposit',description:'Đặt cọc theo hợp đồng',paid:cancelled||paid,paidAmount:cancelled||paid?1000000:0,outstandingAmount:cancelled||paid?0:1000000},{sequenceNo:4,requiredAmount:1000000,currency:'VND',dueAt:'2099-02-01T00:00:00Z',status:cancelled?'Cancelled':'Scheduled',installmentType:'FinalFare',description:'Thanh toán đợt cuối theo hợp đồng',paid,paidAmount:paid?1000000:0,outstandingAmount:paid?0:1000000}]}
if(mode==='mismatch'||mode==='matching')vietQrAttemptStorage.write('u1','b1',{bookingId:'b1',idempotencyKey:'original-key',paymentType:'STAGE',installmentId:'i1',sequenceNo:1,expectedAmountVnd:1000000,expectedOutstandingBalance:2000000})
function Fixture(){const [,refresh]=useState(0);return <main style={{maxWidth:1100,margin:'auto',padding:24}}><h1>Đặt chỗ của bạn · BP09-TEST</h1><PublicBookingRecord booking={booking} paymentAction={<BookingPaymentActionCard booking={booking} onBookingReload={()=>refresh(v=>v+1)}/>}/></main>}
createRoot(document.getElementById('root')!).render(<RouterProvider router={createMemoryRouter([{path:'*',element:<Fixture/>}])}/> )

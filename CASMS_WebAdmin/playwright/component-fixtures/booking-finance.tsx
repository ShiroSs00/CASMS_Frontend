import React from 'react'
import {createRoot} from 'react-dom/client'
import {createMemoryRouter,RouterProvider} from 'react-router'
import {setSessionAccess} from '../../src/shared/auth'
import {setApiAccessToken} from '../../src/shared/api'
import {BookingPaymentFacts} from '../../src/features/booking/components/BookingRecord'
import {BookingInstallments} from '../../src/features/booking/components/BookingInstallments'
import {PaymentLedger} from '../../src/features/booking/components/PaymentLedger'
import type {BookingDetail} from '../../src/features/booking/api/real-booking-api'
import '../../src/styles/fonts.css'
import '../../src/styles/tokens.css'
import '../../src/styles/reset.css'
import '../../src/styles/global.css'
setApiAccessToken('synthetic-test-token')
setSessionAccess({status:'ready',userId:'finance1',roles:['FINANCE_OFFICER'],permissions:['PAYMENT_READ'],error:''})
const booking={bookingId:'b1',bookingStatus:'Cancelled',agreedFareAmount:2000000,requiredDepositAmount:500000,currency:'VND',outstandingBalance:1500000,collectibleOutstanding:0,totalPaidAmount:500000,grossCollectedAmount:1000000,completedRefundAmount:500000,contractStatus:'Cancelled',paymentPlan:'STAGES',installments:[{sequenceNo:4,requiredAmount:1000000,currency:'VND',status:'Cancelled',description:'Đợt theo hợp đồng riêng',installmentType:'FinalFare',paid:true,paidAmount:1000000,outstandingAmount:0}]} as BookingDetail
const element=<main style={{padding:24,maxWidth:1100,margin:'auto'}}><h1>Đối chiếu tài chính đặt chỗ</h1><BookingPaymentFacts booking={booking}/><BookingInstallments booking={booking}/><PaymentLedger bookingId="b1" currency="VND" bookingStatus="Cancelled" bookingOutstanding={booking.collectibleOutstanding??booking.outstandingBalance} bookingTotalPaid={booking.totalPaidAmount} onChanged={()=>{}}/></main>
createRoot(document.getElementById('root')!).render(<RouterProvider router={createMemoryRouter([{path:'*',element}])}/>)

import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {BookingInstallments} from '../src/features/booking/components/BookingInstallments.tsx'
import {BookingPaymentFacts} from '../src/features/booking/components/BookingRecord.tsx'
const booking={bookingStatus:'Cancelled',currency:'VND',agreedFareAmount:2000000,requiredDepositAmount:500000,totalPaidAmount:500000,grossCollectedAmount:1000000,completedRefundAmount:500000,outstandingBalance:1500000,collectibleOutstanding:0,contractStatus:'Cancelled',paymentPlan:'STAGES',installments:[{sequenceNo:4,description:'Lịch thanh toán riêng trong hợp đồng',requiredAmount:1000000,paidAmount:1000000,outstandingAmount:0,paid:true,status:'Cancelled',currency:'VND',installmentType:'FinalFare'}]}
test('Admin preserves paid installment on cancelled booking and uses server description/sequence',()=>{
  const html=renderToStaticMarkup(createElement(BookingInstallments,{booking}))
  assert.match(html,/Đã thanh toán/)
  assert.match(html,/Lịch thanh toán riêng trong hợp đồng/)
  assert.match(html,/Đợt 4/)
  assert.doesNotMatch(html,/Chưa thanh toán|Chưa thể xác nhận đặt chỗ/)
})
test('Admin financial facts use collectible limit including zero and preserve gross/refund facts',()=>{
  const html=renderToStaticMarkup(createElement(BookingPaymentFacts,{booking:{...booking,bookingStatus:'Confirmed',collectibleOutstanding:100000}}))
  assert.match(html,/Số tiền còn được phép thu<\/dt><dd[^>]*>100.000 VND/)
  assert.match(html,/Tổng tiền đã thu/)
  assert.match(html,/Đã hoàn tiền/)
  assert.doesNotMatch(html,/1.500.000 VND/)
  const cancelled=renderToStaticMarkup(createElement(BookingPaymentFacts,{booking}))
  assert.match(cancelled,/Còn phải thu \(đã hủy\)<\/dt><dd[^>]*>0 VND/)
})

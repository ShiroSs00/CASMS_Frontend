import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {matchesPendingAttemptIntent, verifyCheckoutOrderIdentity, CheckoutOutcomeUncertainError, vietQrAttemptStorage} from '../../src/features/booking/api/sepay-payment-api.ts'
import {bookingNextAction,collectibleBalance} from '../../src/features/booking/model/booking-financials.ts'
import {BookingInstallments} from '../../src/features/booking/components/BookingInstallments.tsx'
import {PublicBookingRecord} from '../../src/features/booking/components/PublicBookingRecord.tsx'
import {decodePaymentHistory} from '../../src/features/booking/model/payment-history.ts'

const intent = {bookingId:'b1',idempotencyKey:'key1',paymentType:'STAGE',installmentId:'i1',sequenceNo:2,expectedAmountVnd:1000000,expectedOutstandingBalance:2000000}
const order = {bookingId:'b1',idempotencyKey:'key1',paymentType:'STAGE',installmentId:'i1',sequenceNo:2,amountVnd:1000000,paymentChannel:'VIETQR',paymentCurrency:'VND'}
test('QR recovery matches every aspect of the original attempt, including nulls and key',()=>{
  assert.equal(matchesPendingAttemptIntent(intent,order),true)
  for(const drift of [{bookingId:'b2'},{paymentType:'FULL'},{installmentId:null},{sequenceNo:null},{amountVnd:1},{idempotencyKey:'key2'}]){
    assert.equal(matchesPendingAttemptIntent(intent,{...order,...drift}),false)
    assert.throws(()=>verifyCheckoutOrderIdentity({...order,...drift},{...intent}),CheckoutOutcomeUncertainError)
  }
  const full={...intent,paymentType:'FULL',installmentId:null,sequenceNo:null}
  assert.equal(matchesPendingAttemptIntent(full,{...order,paymentType:'FULL',installmentId:null,sequenceNo:null}),true)
  assert.equal(matchesPendingAttemptIntent(intent,{...order,idempotencyKey:null}),true)
})
test('stored legacy attempt is scoped to account and booking; reload retains its key',()=>{
  const memory=new Map(); const old=globalThis.sessionStorage
  globalThis.sessionStorage={getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)}
  try{
    assert.equal(vietQrAttemptStorage.write('u1','b1',intent),true)
    assert.deepEqual(vietQrAttemptStorage.read('u1','b1'),intent)
    assert.equal(vietQrAttemptStorage.read('u2','b1'),null)
    assert.equal(vietQrAttemptStorage.read('u1','b2'),null)
  }finally{globalThis.sessionStorage=old}
})
test('collection cap wins over theoretical outstanding, without guessing fully-paid',()=>{
  assert.equal(collectibleBalance({bookingStatus:'Draft',outstandingBalance:1000,collectibleOutstanding:100}),100)
  assert.equal(collectibleBalance({bookingStatus:'Draft',outstandingBalance:1000,collectibleOutstanding:0}),0)
  assert.equal(collectibleBalance({bookingStatus:'Cancelled',outstandingBalance:1000}),0)
  assert.equal(collectibleBalance({bookingStatus:'Draft'}),null)
})
test('each booking state has an appropriate next action',()=>{
  const b={bookingStatus:'Draft',outstandingBalance:1000,fullyPaid:false,contractStatus:'Draft',holdExpiresAt:'2099-01-01T00:00:00Z'}
  assert.equal(bookingNextAction(b),'Tiếp tục thanh toán')
  assert.equal(bookingNextAction({...b,fullyPaid:true,outstandingBalance:0}),'Chấp nhận hợp đồng')
  assert.equal(bookingNextAction({...b,collectibleOutstanding:0}),'Xem chi tiết')
  assert.equal(bookingNextAction({...b,holdExpiresAt:'2000-01-01T00:00:00Z'}),'Xem chi tiết')
  assert.equal(bookingNextAction({...b,bookingStatus:'Cancelled'}),'Xem chi tiết')
  assert.equal(bookingNextAction({...b,bookingStatus:'Confirmed'}),'Quản lý chuyến đi')
})
const booking={bookingId:'b1',bookingReference:'BP09',cruiseName:'Hải trình kiểm thử',bookingStatus:'Cancelled',currency:'VND',agreedFareAmount:2000000,totalPaidAmount:500000,outstandingBalance:0,collectibleOutstanding:0,grossCollectedAmount:1000000,completedRefundAmount:500000,fullyPaid:false,requiredDepositAmount:300000,contractStatus:'Cancelled',paymentPlan:'STAGES',passengers:[],installments:[{sequenceNo:4,description:'Đợt theo hợp đồng riêng',requiredAmount:1000000,paidAmount:1000000,outstandingAmount:0,paid:true,status:'Cancelled',currency:'VND',installmentType:'FinalFare'}]}
test('cancelled paid installment retains payment history and server description',()=>{
  const html=renderToStaticMarkup(createElement(BookingInstallments,{booking}))
  assert.match(html,/Đã thanh toán/)
  assert.match(html,/Đợt theo hợp đồng riêng/)
  assert.match(html,/Đợt 4/)
  assert.doesNotMatch(html,/Cần thanh toán/)
})
test('cancelled booking exposes gross and completed refunds but no contract prompt',()=>{
  const html=renderToStaticMarkup(createElement(PublicBookingRecord,{booking}))
  for(const copy of ['Tổng tiền đã thu','Đã hoàn tiền','1.000.000 VND','500.000 VND','Đã dừng thu tiền'])assert.ok(html.includes(copy),copy)
  assert.doesNotMatch(html,/RG-11|sessionStorage|Chờ chấp nhận hợp đồng|Chấp nhận hợp đồng điện tử/)
})
test('history rejects another booking or duplicate transaction and accepts refunded state',()=>{
  const row={paymentId:'p1',bookingId:'b1',status:'PartiallyRefunded',currency:'VND',requestedAmount:1000000,confirmedAmount:1000000}
  assert.equal(decodePaymentHistory([row],'b1')[0].status,'PartiallyRefunded')
  assert.throws(()=>decodePaymentHistory([row],'b2'))
  assert.throws(()=>decodePaymentHistory([row,row],'b1'))
  assert.throws(()=>decodePaymentHistory([{...row,status:'???'}],'b1'))
})

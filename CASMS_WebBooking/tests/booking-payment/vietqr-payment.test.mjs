import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { decodeBookingDetail } from '../../src/features/booking/api/real-booking-api.ts'
import {
  decodeCheckoutOrder,
  decodePaymentOptions,
  decodePaymentStatus,
} from '../../src/features/booking/api/sepay-payment-api.ts'
import { PublicBookingRecord } from '../../src/features/booking/components/PublicBookingRecord.tsx'

const BOOKING_ID = '11111111-2222-3333-4444-555555555555'

test('FE-01: decodes VietQR options for STAGES VND booking including recommended option and resumable activePendingOrder', () => {
  const options = decodePaymentOptions({
    bookingId: BOOKING_ID,
    bookingReference: 'BK-8801',
    bookingStatus: 'Draft',
    contractStatus: 'Draft',
    holdExpiresAt: '2026-11-21T10:00:00Z',
    currency: 'VND',
    agreedFareAmountVnd: 10000000,
    totalPaidAmountVnd: 0,
    outstandingBalance: 10000000,
    outstandingBalanceVnd: 10000000,
    fullyPaid: false,
    vietQrEligible: true,
    configuredPaymentPlan: 'STAGES',
    recommendedOption: {
      paymentType: 'STAGE',
      installmentId: 'inst-1',
      sequenceNo: 1,
      label: 'Thanh toán đợt 1',
      description: 'Đợt 1: Đặt cọc 30%',
      amount: 3000000,
      amountVnd: 3000000,
      currency: 'VND',
      dueAt: '2026-11-22T10:00:00Z',
    },
    activePendingOrder: {
      paymentId: 'pay-1',
      bookingId: BOOKING_ID,
      bookingReference: 'BK-8801',
      paymentType: 'STAGE',
      installmentId: 'inst-1',
      sequenceNo: 1,
      stageDescription: 'Đợt 1: Đặt cọc 30%',
      amountVnd: 3000000,
      paymentCurrency: 'VND',
      chargedAmount: 3000000,
      paymentChannel: 'VIETQR',
      bankName: 'MBBank',
      accountNumber: '0901452366',
      accountHolderName: 'CASMS CRUISE',
      transferContent: 'CASMS BK8801S1',
      qrCodeUrl: 'https://qr.sepay.vn/img?acc=0901452366&bank=MBBank&amount=3000000&des=CASMS+BK8801S1',
      status: 'Pending',
      stale: false,
    },
    fullPaymentOption: { isAvailable: true, amountVnd: 10000000, dueAt: '2026-12-01T10:00:00Z' },
    stagePaymentOption: { isAvailable: true, totalStages: 3, stages: [] },
  }, BOOKING_ID)

  assert.equal(options.vietQrEligible, true)
  assert.equal(options.configuredPaymentPlan, 'STAGES')
  assert.equal(options.recommendedOption?.paymentType, 'STAGE')
  assert.equal(options.recommendedOption?.amountVnd, 3000000)
  assert.equal(options.activePendingOrder?.transferContent, 'CASMS BK8801S1')
  assert.equal(options.activePendingOrder?.stale, false)
})

test('FE-02: decodes checkout order and status responses without coercing missing fields', () => {
  const order = decodeCheckoutOrder({
    paymentId: 'pay-2',
    bookingId: BOOKING_ID,
    bookingReference: 'BK-8801',
    paymentType: 'DEPOSIT',
    amountVnd: 3000000,
    paymentCurrency: 'VND',
    paymentChannel: 'VIETQR',
    bankName: 'MBBank',
    accountNumber: '0901452366',
    accountHolderName: 'CASMS CRUISE',
    transferContent: 'CASMS BK8801S1',
    qrCodeUrl: 'https://qr.sepay.vn/img?acc=0901452366',
    status: 'Pending',
  })
  assert.equal(order.paymentId, 'pay-2')
  assert.equal(order.amountVnd, 3000000)

  const status = decodePaymentStatus({
    paymentId: 'pay-2',
    bookingId: BOOKING_ID,
    bookingReference: 'BK-8801',
    status: 'Confirmed',
    requestedAmount: 3000000,
    confirmedAmount: 3000000,
    currency: 'VND',
    bookingStatus: 'Draft',
    isBookingConfirmed: false,
    contractStatus: 'Draft',
    remainingBookingBalance: 7000000,
    fullyPaid: false,
  })
  assert.equal(status.status, 'Confirmed')
  assert.equal(status.bookingConfirmed, false)
  assert.equal(status.contractStatus, 'Draft')
  assert.equal(status.remainingBookingBalance, 7000000)
})

test('PAY-08: deposit paid while contract still Draft shows exact next step and distinct holdExpiresAt', () => {
  const booking = decodeBookingDetail({
    bookingId: BOOKING_ID,
    bookingReference: 'BK-8801',
    bookingStatus: 'Draft',
    cruiseId: 'cruise-1',
    cruiseName: 'Hạ Long 3N2Đ',
    agreedFareAmount: 10000000,
    currency: 'VND',
    requiredDepositAmount: 3000000,
    totalPaidAmount: 3000000,
    outstandingBalance: 7000000,
    fullyPaid: false,
    paymentPlan: 'DEPOSIT',
    contractStatus: 'Draft',
    holdExpiresAt: '2026-12-30T09:00:00Z',
    installments: [
      { sequenceNo: 1, requiredAmount: 3000000, paidAmount: 3000000, outstandingAmount: 0, paid: true, currency: 'VND', status: 'Scheduled', installmentType: 'Deposit', dueAt: '2026-11-22T10:00:00Z' },
      { sequenceNo: 2, requiredAmount: 7000000, paidAmount: 0, outstandingAmount: 7000000, paid: false, currency: 'VND', status: 'Scheduled', installmentType: 'FinalFare', dueAt: '2026-12-01T10:00:00Z' },
    ],
    passengers: [{ bookingPassengerId: 'bp-1', passengerId: 'p-1', fullName: 'Nguyễn Văn A', participationStatus: 'Active' }],
  })

  const html = renderToStaticMarkup(createElement(PublicBookingRecord, { booking }))
  assert.match(html, /Hạn giữ chỗ/)
  assert.match(html, /chấp nhận hợp đồng điện tử trực tuyến/)
  assert.match(html, /Đặt chỗ đang chờ xác nhận/)
})

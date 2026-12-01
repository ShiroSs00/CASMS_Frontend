import test from 'node:test'
import assert from 'node:assert/strict'
import { decodeBookingDetail } from '../src/features/booking/api/real-booking-api.ts'

function baseBooking(installments) {
  return {
    bookingId: 'bk-1',
    bookingReference: 'BK-0001',
    bookingStatus: 'Draft',
    cruiseId: 'cr-1',
    cruiseName: 'Ha Long Explorer',
    agreedFareAmount: 10_000_000,
    requiredDepositAmount: 3_000_000,
    currency: 'VND',
    paymentPlan: 'DEPOSIT',
    contractStatus: 'Draft',
    contractReference: 'CTR-BK-0001',
    contractSigningInstructions: 'Instructions',
    finalPaymentDueAt: '2026-12-20T09:00:00Z',
    departureDatetime: '2026-12-25T09:00:00Z',
    returnDatetime: '2026-12-27T12:00:00Z',
    cancellationReason: null,
    passengers: [
      {
        bookingPassengerId: 'bp-1',
        passengerId: 'p-1',
        fullName: 'Nguyen Van A',
        participationStatus: 'Active',
        cabinId: null,
        cabinNumber: null,
        cabinType: null,
        tourPackageId: null,
        tourPackageName: null,
      },
    ],
    installments,
  }
}

test('MF3-B02 Admin DTO: decodeBookingDetail preserves installmentId, paidAmount, outstandingAmount, paid without coercing null/missing to zero or false', () => {
  const decoded = decodeBookingDetail(
    baseBooking([
      {
        installmentId: 'inst-1',
        sequenceNo: 1,
        requiredAmount: 3_000_000,
        currency: 'VND',
        dueAt: '2026-12-01T15:00:00Z',
        status: 'Scheduled',
        installmentType: 'Deposit',
        description: 'Đợt 1: Đặt cọc giữ chỗ',
        paidAmount: 1_000_000,
        outstandingAmount: 2_000_000,
        paid: false,
      },
      {
        sequenceNo: 2,
        requiredAmount: 7_000_000,
        currency: 'VND',
        dueAt: '2026-12-20T09:00:00Z',
        status: 'Scheduled',
        installmentType: 'FinalFare',
        description: 'Đợt 2: Thanh toán phần còn lại',
        paidAmount: null,
        outstandingAmount: null,
        paid: null,
      },
      {
        installmentId: 'inst-3',
        sequenceNo: 3,
        requiredAmount: 0,
        currency: 'VND',
        dueAt: null,
        status: 'Scheduled',
        installmentType: 'FinalFare',
        description: null,
        paidAmount: 0,
        outstandingAmount: 0,
        paid: true,
      },
    ]),
  )

  assert.equal(decoded.installments[0].installmentId, 'inst-1')
  assert.equal(decoded.installments[0].paidAmount, 1_000_000)
  assert.equal(decoded.installments[0].outstandingAmount, 2_000_000)
  assert.equal(decoded.installments[0].paid, false)

  // Null / missing values remain strictly null (unknown), NEVER 0 or false
  assert.equal(decoded.installments[1].installmentId, null)
  assert.equal(decoded.installments[1].paidAmount, null)
  assert.equal(decoded.installments[1].outstandingAmount, null)
  assert.equal(decoded.installments[1].paid, null)

  assert.equal(decoded.installments[2].paid, true)
})

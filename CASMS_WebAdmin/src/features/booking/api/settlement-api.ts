import { ApiError, apiRequest } from '@/shared/api'

export type SettlementAccount = { onboardAccountId: string; bookingId: string; cruiseId: string; accountStatus: string; currency: string; settlementStatus: string | null }
export type Settlement = { settlementId: string; accountId: string; baseCurrency: string; totalCharges: number | string; totalRefunds: number | string; totalPayments: number | string; outstandingBalance: number | string; refundDue: number | string; settlementStatus: string; accountStatus: string; startedAt: string; completedAt: string | null; items: { settlementItemId: string; description: string; amount: number | string; currency: string; occurredAt: string; sourceTransactionId: string | null; sourcePaymentId: string | null; itemType: string }[] }

const accountStates = ['PENDING_ACTIVATION', 'ACTIVE', 'POSTING_BLOCKED', 'CLOSED', 'SUSPENDED']
const settlementStates = ['Pending', 'Processing', 'PaymentRequired', 'PartiallyPaid', 'Settled', 'Completed', 'Failed', 'Disputed']
const currency = (value: unknown) => typeof value === 'string' && ['USD', 'VND'].includes(value)
const timestamp = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value))

export function decodeSettlementAccount(value: unknown, bookingId: string): SettlementAccount {
  const account = value as SettlementAccount | null
  if (!account || account.bookingId !== bookingId || !account.onboardAccountId || !account.cruiseId
    || !currency(account.currency) || !accountStates.includes(account.accountStatus)
    || account.settlementStatus !== null && !settlementStates.includes(account.settlementStatus)) {
    throw new ApiError('Chưa xác định được tài khoản chi tiêu của đúng đặt chỗ. Hãy tải lại để đối chiếu.', 502)
  }
  return account
}

export function decodeSettlement(value: unknown, accountId: string): Settlement {
  const result = value as Settlement | null
  const decimal = (value: unknown) => typeof value === 'number' ? Number.isFinite(value) : typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value)
  if (!result || result.accountId !== accountId || !result.settlementId
    || !currency(result.baseCurrency) || !accountStates.includes(result.accountStatus)
    || !timestamp(result.startedAt) || result.completedAt != null && !timestamp(result.completedAt)
    || !['Pending', 'Processing', 'PaymentRequired', 'PartiallyPaid', 'Settled', 'Completed', 'Failed', 'Disputed'].includes(result.settlementStatus)
    || ![result.totalCharges, result.totalRefunds, result.totalPayments, result.outstandingBalance, result.refundDue].every(decimal)
    || !Array.isArray(result.items) || new Set(result.items.map(item => item?.settlementItemId)).size !== result.items.length
    || result.items.some(item => !item || !item.settlementItemId || !decimal(item.amount) || !currency(item.currency) || !timestamp(item.occurredAt))) {
    throw new ApiError('Bảng quyết toán không đầy đủ hoặc không khớp tài khoản chi tiêu. Hãy tải lại để đối chiếu.', 502)
  }
  return result
}

export type FolioBalance = { accountId: string; cruiseId: string; baseCurrency: string; accountStatus: string; totalCharges: number | string; totalRefunds: number | string; totalPayments: number | string; outstandingBalance: number | string }
export type FolioTransaction = { transactionId: string; accountId: string; amount: number | string; currency: string; description: string | null; transactionType: string; status: string; transactionTimestamp: string; originalTransactionId: string | null }
const decimal = (value: unknown) => typeof value === 'number' ? Number.isFinite(value) : typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value)

export function decodeFolioBalance(value: unknown, account: SettlementAccount): FolioBalance {
  const result = value as FolioBalance | null
  if (!result || result.accountId !== account.onboardAccountId || result.cruiseId !== account.cruiseId
    || result.baseCurrency !== account.currency || !accountStates.includes(result.accountStatus)
    || ![result.totalCharges, result.totalRefunds, result.totalPayments, result.outstandingBalance].every(decimal)) {
    throw new ApiError('Số dư chi tiêu chưa đầy đủ hoặc không khớp chuyến đi. Hãy tải lại để đối chiếu.', 502)
  }
  return result
}

export function decodeFolioTransactions(value: unknown, account: SettlementAccount): FolioTransaction[] {
  if (!Array.isArray(value) || new Set(value.map(item => item?.transactionId)).size !== value.length
    || value.some(item => !item || typeof item.transactionId !== 'string' || !item.transactionId
      || item.accountId !== account.onboardAccountId || item.currency !== account.currency || !decimal(item.amount)
      || !['CHARGE', 'PAYMENT', 'REFUND', 'VOID', 'ADJUSTMENT', 'REVERSAL'].includes(item.transactionType)
      || !['PENDING', 'POSTED', 'FAILED', 'VOIDED'].includes(item.status) || !timestamp(item.transactionTimestamp)
      || item.description != null && typeof item.description !== 'string'
      || item.originalTransactionId != null && typeof item.originalTransactionId !== 'string')) {
    throw new ApiError('Lịch sử chi tiêu chưa đầy đủ hoặc không khớp tài khoản. Hãy tải lại để đối chiếu.', 502)
  }
  return value as FolioTransaction[]
}

export const settlementApi = {
  async folio(account: SettlementAccount, signal?: AbortSignal) {
    const path = `/api/v1/onboard-accounts/${encodeURIComponent(account.onboardAccountId)}`
    const [balance, transactions] = await Promise.all([
      apiRequest<unknown>(path + '/balance', { signal }),
      apiRequest<unknown>(path + '/transactions', { signal }),
    ])
    return { balance: decodeFolioBalance(balance, account), transactions: decodeFolioTransactions(transactions, account) }
  },
  async account(bookingId: string, signal?: AbortSignal): Promise<SettlementAccount | null> {
    try {
      const account = await apiRequest<SettlementAccount>('/payment/guest/folio/account', { query: { bookingId }, signal })
      return decodeSettlementAccount(account, bookingId)
    } catch (error) { if (error instanceof ApiError && error.status === 404 && error.code === 'RESOURCE_NOT_FOUND'
      && error.serverMessage === 'Onboard account not available') return null; throw error }
  },
  async current(accountId: string, signal?: AbortSignal): Promise<Settlement | null> {
    try {
      const result = await apiRequest<Settlement>(`/api/v1/onboard-accounts/${encodeURIComponent(accountId)}/settlement`, { signal })
      return decodeSettlement(result, accountId)
    } catch (error) { if (error instanceof ApiError && error.status === 404 && error.code === 'RESOURCE_NOT_FOUND'
      && error.serverMessage === `FinalSettlement for account not found with id: ${accountId}`) return null; throw error }
  },
  async initiate(account: SettlementAccount): Promise<Settlement> {
    const result = await apiRequest<Settlement>('/api/v1/settlements', { method: 'POST', body: { accountId: account.onboardAccountId } })
    return decodeSettlement(result, account.onboardAccountId)
  },
}

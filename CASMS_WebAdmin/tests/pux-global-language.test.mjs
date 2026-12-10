import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { roleLabels } from '../src/shared/i18n/role-labels.ts'
import { STAFF_WORKSPACES } from '../src/shared/routing/workspace-registry.ts'
import { formatEconomicsBlocker } from '../src/features/cruises/model/crm-v3-economics.ts'
import { formatWorkforceBlocker } from '../src/features/cruises/model/supplier-workforce.ts'
import {
  formatAsmHandoffStatusLabel,
  formatInsuranceBlockerLabel,
} from '../src/features/cruises/model/insurance-contract.ts'

test('PUX-GLOBAL: canonical Vietnamese role and workspace labels contain no internal acronyms', () => {
  assert.equal(roleLabels.FINANCE_OFFICER, 'Chuyên viên tài chính')
  assert.equal(STAFF_WORKSPACES.finance.label, 'Chuyên viên tài chính')
  assert.equal(STAFF_WORKSPACES['customer-service'].shortLabel, 'Chăm sóc khách')

  for (const [key, label] of Object.entries(roleLabels)) {
    assert.doesNotMatch(label, /\b(ASM|OPS|CRM|HR|CSKH|POS|V3|V55)\b/, `Role ${key} leaked acronym: ${label}`)
  }
  for (const ws of Object.values(STAFF_WORKSPACES)) {
    assert.doesNotMatch(ws.label, /\b(ASM|OPS|CRM|HR|CSKH|POS|V3|V55)\b/, `Workspace ${ws.id} label leaked acronym`)
    assert.doesNotMatch(ws.shortLabel, /\b(ASM|OPS|CRM|HR|CSKH|POS|V3|V55)\b/, `Workspace ${ws.id} shortLabel leaked acronym`)
  }
})

test('PUX-GLOBAL: economics and workforce blocker formatters never leak raw backend enums', () => {
  const econCodes = [
    'ECONOMICS_FIXED_COST_REQUIRED',
    'ECONOMICS_COST_BASIS_INCOMPLETE',
    'ECONOMICS_CURRENCY_UNSUPPORTED',
    'ECONOMICS_SCOPE_UNSUPPORTED',
  ]
  for (const code of econCodes) {
    const label = formatEconomicsBlocker(code)
    assert.doesNotMatch(label, /ECONOMICS_[A-Z_]+/, `Raw economics enum leaked for ${code}: ${label}`)
  }

  const wfCodes = [
    'TEAM_STATUS_ESTIMATE',
    'TEAM_STATUS_ACTIVE',
    'ESTIMATE_NOT_OPERATIONAL',
    'TEAM_ESTIMATE_ONLY',
    'OFFERING_OR_CONTRACT_NOT_ACTIVE',
    'WORKFORCE_REQUIREMENT_MISSING',
    'CABIN_CAPACITY_MISMATCH:required=305,max=200',
    'UNKNOWN_FUTURE_WORKFORCE_CODE',
  ]
  for (const code of wfCodes) {
    const label = formatWorkforceBlocker(code)
    assert.doesNotMatch(label, /\b(ESTIMATE|ACTIVE|UNKNOWN_FUTURE_WORKFORCE_CODE)\b/, `Raw workforce enum leaked for ${code}: ${label}`)
  }
})

test('PUX-GLOBAL: insurance and handoff labels replace ASM acronym with natural Vietnamese', () => {
  const blocker = formatInsuranceBlockerLabel('INSURANCE_PROGRAM_NOT_READY')
  assert.match(blocker, /Quản lý dịch vụ/)
  assert.doesNotMatch(blocker, /\bASM\b/)

  for (const status of [null, 'COMPLETED', 'IN_PROGRESS', 'PENDING', 'RETURNED']) {
    const label = formatAsmHandoffStatusLabel(status)
    assert.match(label, /Quản lý dịch vụ/)
    assert.doesNotMatch(label, /\bASM\b/)
  }
})

test('PUX-GLOBAL DEF-05: OPS workforce status cell prevents mid-word badge wrapping', () => {
  const css = readFileSync(
    new URL('../src/features/suppliers/operations/components/SupplierOperations.module.css', import.meta.url),
    'utf8',
  )
  const page = readFileSync(
    new URL('../src/features/suppliers/operations/pages/WorkforceRequirementsPage.tsx', import.meta.url),
    'utf8',
  )
  assert.match(css, /\.requirementStatusCell\s*\{[^}]*white-space:\s*nowrap/)
  assert.match(page, /className=\{styles\.requirementStatusCell\}/)
})

test('PUX-GLOBAL WebBooking: customer-facing cabin price errors omit internal V3 suffix', () => {
  const previewApi = readFileSync(
    new URL('../../CASMS_WebBooking/src/features/booking/api/cabin-price-preview-api.ts', import.meta.url),
    'utf8',
  )
  const mutationModel = readFileSync(
    new URL('../../CASMS_WebBooking/src/features/booking/model/booking-mutation.ts', import.meta.url),
    'utf8',
  )
  assert.doesNotMatch(previewApi, /giá phòng V3/)
  assert.doesNotMatch(mutationModel, /giá VND V3/)
})

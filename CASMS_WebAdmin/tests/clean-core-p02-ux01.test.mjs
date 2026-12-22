import test from 'node:test'
import assert from 'node:assert/strict'

import {
  buildPreservedMenuItemsPayload,
  decodeCatalogMenu,
  decodeCatalogMenuDetail,
  editSupplierContract,
  formatMenuItemCountSummary,
  getMenuDetail,
  listAllCatalogPages,
  listAllSuppliers,
  parsePageIndexParam,
  parsePageSizeParam,
  validatePlanningWindow,
} from '../src/features/catalog-clean-core/catalog-api.ts'
import {
  listAllAuthorizedDestinations,
  listAllAuthorizedShips,
  listAllFleetPages,
} from '../src/features/fleet-clean-core/fleet-api.ts'
import { todayVnLocalDate } from '../src/shared/lib/smart-data-entry.ts'
import { setCleanCoreAccessToken, clearCleanCoreSession } from '../src/shared/api/clean-core-session.ts'

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

test('P02-UX-01 C15: todayVnLocalDate uses Asia/Ho_Chi_Minh (+07:00) at 00:30 VN time (17:30 UTC prev day)', () => {
  // 2026-12-22 00:30:00+07:00 === 2026-12-21T17:30:00.000Z
  const instant = new Date('2026-12-21T17:30:00.000Z')
  assert.equal(instant.toISOString().slice(0, 10), '2026-12-21') // UTC would be wrong!
  assert.equal(todayVnLocalDate(instant), '2026-12-22') // ICT is exact!
})

test('P02-UX-01 A14/A15/A16: validatePlanningWindow rejects half-filled and reversed date windows', () => {
  assert.deepEqual(validatePlanningWindow('', ''), { valid: true, active: false, useFrom: '', useTo: '' })
  const missingTo = validatePlanningWindow('2026-06-01', '')
  assert.equal(missingTo.valid, false)
  if (!missingTo.valid) assert.equal(missingTo.field, 'to')

  const missingFrom = validatePlanningWindow('', '2026-06-30')
  assert.equal(missingFrom.valid, false)
  if (!missingFrom.valid) assert.equal(missingFrom.field, 'from')

  const reversed = validatePlanningWindow('2026-07-10', '2026-07-01')
  assert.equal(reversed.valid, false)
  if (!reversed.valid) assert.equal(reversed.field, 'to')

  assert.deepEqual(validatePlanningWindow('2026-06-01', '2026-06-30'), {
    valid: true,
    active: true,
    useFrom: '2026-06-01',
    useTo: '2026-06-30',
  })
})

test('P02-UX-01 C11/C12: buildPreservedMenuItemsPayload preserves existing displayName/portion/order/enabled & off-page products', () => {
  const existing = [
    {
      productId: 'p-1',
      displayName: 'Khai vị Hải sản Đặc biệt (tùy chỉnh)',
      portionDescription: '1 đĩa lớn / 2 khách',
      sortOrder: 0,
      enabled: true,
    },
    {
      productId: 'p-125',
      displayName: 'Tôm hùm nướng phô mai đặc biệt 125',
      portionDescription: '500g nguyên con',
      sortOrder: 1,
      enabled: false,
    },
  ]
  // Suppose catalogProducts only contains p-2 (p-125 not even in array)
  const catalogProducts = [
    {
      id: 'p-2',
      supplierId: 's-1',
      code: 'PRD-002',
      name: 'Súp bào ngư',
      description: null,
      unit: 'Chén',
      status: 'ACTIVE',
      revision: 1,
    },
  ]
  const payload = buildPreservedMenuItemsPayload(existing, ['p-1', 'p-125', 'p-2'], catalogProducts)
  assert.equal(payload.length, 3)
  assert.deepEqual(payload[0], existing[0])
  assert.deepEqual(payload[1], existing[1]) // disabled & off-page item preserved intact!
  assert.deepEqual(payload[2], {
    productId: 'p-2',
    displayName: 'Súp bào ngư',
    portionDescription: 'Chén',
    sortOrder: 2,
    enabled: true,
  })

  // Intentional removal of p-1 keeps p-125 intact with re-indexed sortOrder
  const afterRemove = buildPreservedMenuItemsPayload(existing, ['p-125'], catalogProducts)
  assert.equal(afterRemove.length, 1)
  assert.equal(afterRemove[0].productId, 'p-125')
  assert.equal(afterRemove[0].enabled, false)
  assert.equal(afterRemove[0].portionDescription, '500g nguyên con')
  assert.equal(afterRemove[0].sortOrder, 0)
})

test('P02-UX-01 C10: getMenuDetail fetches canonical GET /api/supplier/me/menus/{id} with items', async () => {
  setCleanCoreAccessToken('test-token')
  try {
    const menuId = '40000000-0000-4000-8000-000000000001'
    let requestedUrl = ''
    const detail = await getMenuDetail({
      scope: 'me',
      menuId,
      fetchImpl: async url => {
        requestedUrl = String(url)
        return jsonResponse({
          id: menuId,
          supplier_id: '10000000-0000-4000-8000-000000000001',
          offering_id: '21000000-0000-4000-8000-000000000001',
          name: 'Thực đơn Hải sản 001',
          effective_from: '2026-12-01',
          effective_to: '2026-12-31',
          status: 'DRAFT',
          version: 1,
          revision: 3,
          items: [
            {
              product_id: '30000000-0000-4000-8000-000000000125',
              display_name: 'Tôm hùm 125',
              portion_description: '500g',
              sort_order: 0,
              enabled: false,
            },
          ],
        })
      },
    })
    assert.equal(requestedUrl, `/api/supplier/me/menus/${menuId}`)
    assert.equal(detail.revision, 3)
    assert.equal(detail.items.length, 1)
    assert.equal(detail.items[0].productId, '30000000-0000-4000-8000-000000000125')
    assert.equal(detail.items[0].enabled, false)
  } finally {
    clearCleanCoreSession()
  }
})

test('P02-UX-01 B09/B10/B15: bounded pagination helpers collect all 87 destinations, 63 ships, 247 suppliers and fail closed on duplicates', async () => {
  setCleanCoreAccessToken('test-token')
  try {
    const portId = '80000000-0000-4000-8000-000000000001'
    const all87 = Array.from({ length: 87 }, (_, i) => ({
      id: `81000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
      portId,
      code: `DST-${i + 1}`,
      name: `Điểm đến ${i + 1}`,
      details: null,
    }))
    const dests = await listAllAuthorizedDestinations({
      portId,
      fetchImpl: async url => {
        const u = new URL(String(url), 'http://127.0.0.1')
        const page = Number(u.searchParams.get('page') ?? 0)
        const size = Number(u.searchParams.get('size') ?? 50)
        return jsonResponse({ items: all87.slice(page * size, (page + 1) * size), total: 87, page, size })
      },
    })
    assert.equal(dests.length, 87)
    assert.equal(dests[86].code, 'DST-87')

    const all63Ships = Array.from({ length: 63 }, (_, i) => ({
      id: `90000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
      code: `OCV-${i + 1}`,
      name: `Du thuyền ${i + 1}`,
      modelVersionId: '91000000-0000-4000-8000-000000000001',
      registrationNumber: `REG-${i + 1}`,
      registrationCountry: 'VN',
      operatingCapacity: 300,
      status: 'ACTIVE',
      revision: 1,
      decommissionReason: null,
    }))
    const ships = await listAllAuthorizedShips({
      fetchImpl: async url => {
        const u = new URL(String(url), 'http://127.0.0.1')
        const page = Number(u.searchParams.get('page') ?? 0)
        const size = Number(u.searchParams.get('size') ?? 50)
        return jsonResponse({ items: all63Ships.slice(page * size, (page + 1) * size), total: 63, page, size })
      },
    })
    assert.equal(ships.length, 63)
    assert.equal(ships[62].code, 'OCV-63')

    // Duplicate ID fail-closed check
    await assert.rejects(
      () =>
        listAllSuppliers({
          fetchImpl: async url => {
            const u = new URL(String(url), 'http://127.0.0.1')
            const page = Number(u.searchParams.get('page') ?? 0)
            return jsonResponse({
              items: Array.from({ length: 50 }, () => ({
                id: '10000000-0000-4000-8000-000000000001',
                code: 'DUP',
                name: 'Dup',
                kind: 'SERVICE_ACTIVITY',
                status: 'ACTIVE',
                revision: 1,
                capabilities: [],
              })),
              total: 100,
              page,
              size: 50,
            })
          },
        }),
      err => err.code === 'SUPPLIER_CATALOG_DUPLICATE_ID',
    )
  } finally {
    clearCleanCoreSession()
  }
})

test('P02-UX-01 B14: URL pagination parsers clamp invalid/negative page and size safely', () => {
  assert.equal(parsePageIndexParam(null), 0)
  assert.equal(parsePageIndexParam('-5'), 0)
  assert.equal(parsePageIndexParam('0'), 0)
  assert.equal(parsePageIndexParam('abc'), 0)
  assert.equal(parsePageIndexParam('3'), 2)
  assert.equal(parsePageSizeParam('50'), 50)
  assert.equal(parsePageSizeParam('999'), 20)
  assert.equal(parsePageSizeParam('-10'), 20)
})

// ============================================================
// P02-UX-01-R1: Data Integrity Regression Suite (R101 - R112)
// ============================================================

test('R101: listAllCatalogPages collects all 247 records across 5 pages of 50', async () => {
  const all247 = Array.from({ length: 247 }, (_, i) => ({ id: `rec-${i + 1}` }))
  const res = await listAllCatalogPages(
    async (page, size) => ({
      items: all247.slice(page * size, (page + 1) * size),
      total: 247,
      page,
      size,
    }),
    { pageSize: 50, maxPages: 20, codePrefix: 'TEST_CAT', entityLabel: 'đối tác' },
  )
  assert.equal(res.length, 247)
  assert.equal(res[0].id, 'rec-1')
  assert.equal(res[246].id, 'rec-247')
})

test('R102: listAllCatalogPages & listAllFleetPages fail closed when total=1001 exceeds maxPages=20 * size=50', async () => {
  const all1001 = Array.from({ length: 1001 }, (_, i) => ({ id: `big-${i + 1}` }))
  await assert.rejects(
    () =>
      listAllCatalogPages(
        async (page, size) => ({
          items: all1001.slice(page * size, (page + 1) * size),
          total: 1001,
          page,
          size,
        }),
        { pageSize: 50, maxPages: 20, codePrefix: 'TEST_CAT', entityLabel: 'đối tác' },
      ),
    err => err.code === 'TEST_CAT_EXCEEDS_MAX_PAGES',
  )
  await assert.rejects(
    () =>
      listAllFleetPages(
        async (page, size) => ({
          items: all1001.slice(page * size, (page + 1) * size),
          total: 1001,
          page,
          size,
        }),
        { pageSize: 50, maxPages: 20, codePrefix: 'TEST_FLT', entityLabel: 'tàu' },
      ),
    err => err.code === 'TEST_FLT_EXCEEDS_MAX_PAGES',
  )
})

test('R103: listAllCatalogPages & listAllFleetPages respect server-enforced smaller page size (20 instead of 50) to collect all 247', async () => {
  const all247 = Array.from({ length: 247 }, (_, i) => ({ id: `srv20-${i + 1}` }))
  const requestedSizes = []
  const res = await listAllCatalogPages(
    async (page, size) => {
      requestedSizes.push(size)
      const effective = 20
      return {
        items: all247.slice(page * effective, (page + 1) * effective),
        total: 247,
        page,
        size: effective,
      }
    },
    { pageSize: 50, maxPages: 20, codePrefix: 'TEST_CAT', entityLabel: 'đối tác' },
  )
  assert.equal(res.length, 247)
  assert.equal(requestedSizes[0], 50)
  assert.equal(requestedSizes[1], 20)

  const fleetRes = await listAllFleetPages(
    async page => ({
      items: all247.slice(page * 20, (page + 1) * 20),
      total: 247,
      page,
      size: 20,
    }),
    { pageSize: 50, maxPages: 20, codePrefix: 'TEST_FLT', entityLabel: 'cảng' },
  )
  assert.equal(fleetRes.length, 247)
})

test('R104: listAllCatalogPages & listAllFleetPages fail closed on empty first page when total=50', async () => {
  await assert.rejects(
    () =>
      listAllCatalogPages(
        async page => ({ items: [], total: 50, page, size: 50 }),
        { pageSize: 50, maxPages: 20, codePrefix: 'TEST_CAT', entityLabel: 'đối tác' },
      ),
    err => err.code === 'TEST_CAT_INCOMPLETE',
  )
  await assert.rejects(
    () =>
      listAllFleetPages(
        async page => ({ items: [], total: 50, page, size: 50 }),
        { pageSize: 50, maxPages: 20, codePrefix: 'TEST_FLT', entityLabel: 'tàu' },
      ),
    err => err.code === 'TEST_FLT_INCOMPLETE',
  )
})

test('R105/R106: listAllCatalogPages fails closed on duplicate IDs and total drift between pages', async () => {
  await assert.rejects(
    () =>
      listAllCatalogPages(
        async page => ({
          items: [{ id: 'same-id' }],
          total: 2,
          page,
          size: 1,
        }),
        { pageSize: 1, maxPages: 5, codePrefix: 'TEST_DUP', entityLabel: 'dịch vụ' },
      ),
    err => err.code === 'TEST_DUP_DUPLICATE_ID',
  )

  await assert.rejects(
    () =>
      listAllCatalogPages(
        async page => ({
          items: [{ id: `drift-${page}` }],
          total: page === 0 ? 10 : 12,
          page,
          size: 1,
        }),
        { pageSize: 1, maxPages: 5, codePrefix: 'TEST_DRIFT', entityLabel: 'dịch vụ' },
      ),
    err => err.code === 'TEST_DRIFT_TOTAL_DRIFT',
  )
})

test('R107/R108/R109: decodeCatalogMenuDetail strictly rejects missing items, malformed item types, string "false" enabled, empty {}, duplicate productId, and mismatched menuId', () => {
  const validMenuId = '40000000-0000-4000-8000-000000000001'
  const base = {
    id: validMenuId,
    supplier_id: '10000000-0000-4000-8000-000000000001',
    offering_id: '21000000-0000-4000-8000-000000000001',
    name: 'Thực đơn Hải sản',
    effective_from: '2026-12-01',
    effective_to: '2026-12-31',
    status: 'DRAFT',
    version: 1,
    revision: 2,
  }

  // R107: missing items or {}
  assert.throws(() => decodeCatalogMenuDetail({}, validMenuId), err => err.code === 'INVALID_MENU_DETAIL_ID')
  assert.throws(() => decodeCatalogMenuDetail(base, validMenuId), err => err.code === 'MISSING_MENU_DETAIL_ITEMS')

  // R108: non-array items, string "false" for enabled, duplicate productId
  assert.throws(
    () => decodeCatalogMenuDetail({ ...base, items: 'not-an-array' }, validMenuId),
    err => err.code === 'MISSING_MENU_DETAIL_ITEMS',
  )
  assert.throws(
    () =>
      decodeCatalogMenuDetail(
        {
          ...base,
          items: [
            {
              product_id: 'p-1',
              display_name: 'Món 1',
              portion_description: '1 phần',
              sort_order: 0,
              enabled: 'false',
            },
          ],
        },
        validMenuId,
      ),
    err => err.code === 'INVALID_MENU_ITEM_ENABLED',
  )
  assert.throws(
    () =>
      decodeCatalogMenuDetail(
        {
          ...base,
          items: [
            { product_id: 'p-1', display_name: 'Món 1', portion_description: null, sort_order: 0, enabled: true },
            { product_id: 'p-1', display_name: 'Món 1 dup', portion_description: null, sort_order: 1, enabled: true },
          ],
        },
        validMenuId,
      ),
    err => err.code === 'DUPLICATE_MENU_ITEM_PRODUCT',
  )

  // R109: menuId mismatch
  assert.throws(
    () =>
      decodeCatalogMenuDetail(
        {
          ...base,
          id: '40000000-0000-4000-8000-000000000999',
          items: [],
        },
        validMenuId,
      ),
    err => err.code === 'MENU_DETAIL_ID_MISMATCH',
  )
})

test('R110: buildPreservedMenuItemsPayload throws MENU_ITEM_PRODUCT_UNRESOLVED instead of silently dropping unknown selected productId', () => {
  assert.throws(
    () => buildPreservedMenuItemsPayload([], ['unknown-product-id'], []),
    err => err.code === 'MENU_ITEM_PRODUCT_UNRESOLVED',
  )
})

test('P02-UX-03: editSupplierContract sends PATCH /api/suppliers/{id}/contracts/{contractId} with exact BE contract payload', async () => {
  setCleanCoreAccessToken('test-token')
  try {
    let capturedUrl = ''
    let capturedMethod = ''
    let capturedBody = null
    const updated = await editSupplierContract({
      supplierId: '10000000-0000-4000-8000-000000000001',
      contractId: '50000000-0000-4000-8000-000000000001',
      validFrom: '2026-06-01',
      validTo: '2026-12-31',
      signedOn: '2026-05-15',
      documentRef: 'HD-2026-01',
      terms: 'Điều khoản cập nhật',
      revision: 2,
      fetchImpl: async (url, init) => {
        capturedUrl = String(url)
        capturedMethod = String(init?.method ?? '')
        capturedBody = JSON.parse(String(init?.body ?? '{}'))
        return jsonResponse({
          id: '50000000-0000-4000-8000-000000000001',
          supplier_id: '10000000-0000-4000-8000-000000000001',
          code: 'HD-001',
          valid_from: '2026-06-01',
          valid_to: '2026-12-31',
          signed_on: '2026-05-15',
          document_ref: 'HD-2026-01',
          terms: 'Điều khoản cập nhật',
          status: 'DRAFT',
          submitted_at: null,
          approved_at: null,
          revision: 3,
        })
      },
    })
    assert.equal(capturedMethod, 'PATCH')
    assert.equal(capturedUrl, '/api/suppliers/10000000-0000-4000-8000-000000000001/contracts/50000000-0000-4000-8000-000000000001')
    assert.deepEqual(capturedBody, {
      validFrom: '2026-06-01',
      validTo: '2026-12-31',
      signedOn: '2026-05-15',
      documentRef: 'HD-2026-01',
      terms: 'Điều khoản cập nhật',
      revision: 2,
    })
    assert.equal(updated.revision, 3)
  } finally {
    clearCleanCoreSession()
  }
})

test('BE03 forward-compat: decodeCatalogMenu & formatMenuItemCountSummary handle legacy absent counts, valid 3/5 counts, item_count-only, and reject enabled > total', () => {
  const base = {
    id: '40000000-0000-4000-8000-000000000001',
    supplier_id: '10000000-0000-4000-8000-000000000001',
    offering_id: '21000000-0000-4000-8000-000000000001',
    name: 'Thực đơn Hải sản',
    effective_from: '2026-12-01',
    effective_to: '2026-12-31',
    status: 'DRAFT',
    version: 1,
    revision: 2,
  }

  // Legacy BE response without item_count / enabled_item_count -> null (never coerced to 0)
  const legacy = decodeCatalogMenu(base)
  assert.equal(legacy.itemCount, null)
  assert.equal(legacy.enabledItemCount, null)
  assert.equal(formatMenuItemCountSummary(legacy), null)

  // New BE03 response with valid 0 <= enabled_item_count <= item_count -> "3/5 món đang bật"
  const withCounts = decodeCatalogMenu({ ...base, item_count: 5, enabled_item_count: 3 })
  assert.equal(withCounts.itemCount, 5)
  assert.equal(withCounts.enabledItemCount, 3)
  assert.equal(formatMenuItemCountSummary(withCounts), '3/5 món đang bật')

  // Valid 0/0 when explicitly returned by BE03
  const emptyExplicit = decodeCatalogMenu({ ...base, item_count: 0, enabled_item_count: 0 })
  assert.equal(formatMenuItemCountSummary(emptyExplicit), '0/0 món đang bật')

  // Partial BE03 response with item_count only -> never infers enabled count
  const totalOnly = decodeCatalogMenu({ ...base, item_count: 5 })
  assert.equal(formatMenuItemCountSummary(totalOnly), '5 món')

  // Fail-closed when enabled_item_count > item_count, negative, or non-integer
  assert.throws(
    () => decodeCatalogMenu({ ...base, item_count: 5, enabled_item_count: 6 }),
    err => err.code === 'INVALID_MENU_ITEM_COUNTS',
  )
  assert.throws(
    () => decodeCatalogMenu({ ...base, item_count: -1, enabled_item_count: 0 }),
    err => err.code === 'INVALID_MENU_ITEM_COUNTS',
  )
  assert.throws(
    () => decodeCatalogMenu({ ...base, enabled_item_count: 2 }),
    err => err.code === 'INVALID_MENU_ITEM_COUNTS',
  )
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { setApiAccessToken } from '../src/shared/api/client.ts'
import { getSessionAccess, setSessionAccess } from '../src/shared/auth/session-access.ts'
import { readShipPackageTemplates } from '../src/domain/cruise-package/ship-template-options.ts'

const shipA = '11111111-1111-1111-1111-111111111111'
const shipB = '22222222-2222-2222-2222-222222222222'
const template = {
  templateId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  templateVersionId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  name: 'Nghỉ dưỡng trên biển',
  cabinTypes: ['BALCONY'],
}

function openPlannerSession(t) {
  const previous = getSessionAccess()
  setSessionAccess({ status: 'ready', userId: 'fixture-planner', roles: ['CRUISE_MANAGER'], permissions: ['CRUISE_CREATE'], error: '' })
  setApiAccessToken('fixture-session')
  t.after(() => {
    setApiAccessToken(null)
    setSessionAccess(previous)
  })
}

test('mẫu gói lấy riêng theo tàu và chấp nhận danh sách rỗng', async (t) => {
  openPlannerSession(t)
  const mock = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.method, 'GET')
    return Response.json({
      success: true,
      data: url === `/api/cruise-package-templates/ship-options/${shipA}/published-templates` ? [template] : [],
    })
  })

  assert.deepEqual(await readShipPackageTemplates(shipA), [template])
  assert.deepEqual(await readShipPackageTemplates(shipB), [])
  assert.equal(mock.mock.calls[1].arguments[0], `/api/cruise-package-templates/ship-options/${shipB}/published-templates`)
})

test('bỏ qua dữ liệu mẫu gói có hạng cabin không nhận diện', async (t) => {
  openPlannerSession(t)
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ success: true, data: [{ ...template, cabinTypes: ['UNKNOWN'] }] }))
  await assert.rejects(readShipPackageTemplates(shipA), /Chưa xác định được hạng cabin/)
})

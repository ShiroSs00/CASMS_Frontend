import assert from 'node:assert/strict'
import test from 'node:test'
import { roleNavigationGroups, canRoleOpenAdminPath } from '../src/shared/ui/admin-shell/admin-navigation.ts'
import { AUTH_ROLES } from '../src/features/auth/model/auth-types.ts'
import { resolveLegacyAdminPath } from '../src/shared/routing/legacy-resolver.ts'

const permissions=['TRIP_READ','CRUISE_READ','ITINERARY_APPROVE','SHIP_READ','BLE_TELEMETRY_READ','SHIP_MODEL_READ','USER_READ','CRUISE_STAFF_ASSIGN','CRUISE_PREPARATION_READ','CRUISE_VALIDATE','TOUR_PACKAGE_MANAGE','BOOKING_READ','DESTINATION_READ','PORT_READ','DECK_READ','CABIN_READ','ITINERARY_CHANGE_READ','REGULATION_READ','OPERATIONAL_ISSUE_READ','SUPPLIER_READ','EXCURSION_READ','TOUR_GROUP_READ','ACTIVITY_ATTENDANCE','ACTIVITY_REGISTRATION','ACTIVITY_READ','SERVICE_READ','PRODUCT_MANAGE','PACKAGE_COMPONENT_MANAGE','SERVICE_REQUEST_READ','SERVICE_REQUEST_CREATE','TOUR_PACKAGE_ASSIGN','CHECKIN_READ','PAYMENT_READ','PAYMENT_REPORT']
const access=roles=>({status:'ready',roles,permissions})

test('each role renders explicit semantic navigation icons and permission-safe destinations',()=>{
  for(const role of AUTH_ROLES.filter(value=>!['PASSENGER','POS'].includes(value))){
    const actor=access([role])
    for(const item of roleNavigationGroups([role],actor).flatMap(group=>group.items)){
      assert.equal(typeof item.icon,'string',`${role}: ${item.label}`)
      assert.notEqual(item.icon,'dashboard')
      const url=new URL(item.to,'https://ocevie.invalid')
      assert.equal(canRoleOpenAdminPath([role],url.pathname,url.search,actor),true,`${role}: ${item.to}`)
    }
  }
})

test('booking navigation uses common metadata for lookup, sale catalogue and detail parent',()=>{
  const roles=['BOOKING_AGENT']
  const items=roleNavigationGroups(roles,access(roles)).flatMap(group=>group.items)
  for(const route of ['/booking-agent/bookings','/booking-agent/bookings/cruises','/booking-agent/bookings/lookup'])assert(items.some(item=>item.to===route),route)
  assert.equal(items.find(item=>item.to==='/booking-agent/bookings').icon,'bookOpen')
  assert.equal(items.find(item=>item.to==='/booking-agent/bookings/lookup').icon,'search')
  assert.equal(resolveLegacyAdminPath('/admin/bookings/lookup','?reference=FIXTURE','',roles,access(roles)),'/booking-agent/bookings/lookup?reference=FIXTURE')
})

test('multi-role navigation retains semantic icons and fails closed while permissions load',()=>{
  const roles=['ACTIVITY_SERVICE_MANAGER','ONBOARD_STAFF','BOOKING_AGENT']
  const services=roleNavigationGroups(roles,access(roles),'asm').flatMap(group=>group.items)
  const booking=roleNavigationGroups(roles,access(roles),'booking-agent').flatMap(group=>group.items)
  assert(services.some(item=>item.to==='/asm/catalog/services'&&item.icon==='conciergeBell'))
  assert(booking.some(item=>item.to==='/booking-agent/bookings/lookup'&&item.icon==='search'))
  assert.equal(services.some(item=>item.to.startsWith('/booking-agent/')),false)
  assert.equal(booking.some(item=>item.to.startsWith('/asm/')),false)
  assert.deepEqual(roleNavigationGroups(roles,{...access(roles),status:'loading'}),[])
  assert.deepEqual(roleNavigationGroups(roles,{...access(roles),status:'loading'},'booking-agent'),[])
})
